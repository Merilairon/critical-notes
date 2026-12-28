/**
 * Character routes (task C2.2): the permission matrix, the D11 warn-only answer, the 409 stale flow, the D14
 * tracking edits (one route, `character_tracking` revisions that fold), the level-up round trip with the facet
 * write-through, the D9 player cap and switch, and the `page-updated` event. The synthetic dataset is the C1.3
 * engine's (`characterFiles` in helpers: all names and text invented for tests, no 5etools content).
 *
 * The PDF export (task C5.3) shares this file: its permission matrix, the `pages` clamping, the download
 * headers, byte-determinism, the per-user rate budget, the render deadline mechanism, the 20-parallel-renders
 * loop check (the I2.3 `monitorEventLoopDelay` method) and the MCP-allowlist exclusion. The per-user export
 * budget is 10 a minute: the tests below account every export against it, spreading the parallel renders
 * over the four members.
 */
import { eq } from 'drizzle-orm';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { campaigns as campaignsTable, pageRevisions } from '../src/db/schema';
import { createFixture, createSignedInApp, characterFiles, TestClient, type Fixture, type TestApp } from './helpers';
import { openEvents } from './events-helpers';
import { extractPdfText } from './pdf-text';
import { isAllowed } from '../src/mcp/api';
import { RENDER_BUDGET_MS, renderWithDeadline, sheetPdfFileName } from '../src/routes/characters';
import { uid } from '../../../packages/fivetools/test/fixtures/character-engine';

let fx: Fixture;
let app: TestApp;
let services: Awaited<ReturnType<typeof createSignedInApp>>['services'];
let dm: TestClient;
let pat: TestClient;
let patId: string;
let sam: TestClient;
let samId: string;
let codm: TestClient;
let outsider: TestClient;
let campaignId: string;
let charId: string;
let mysteryId: string;
const base = () => `/api/campaigns/${campaignId}`;
const sheetPath = (id = charId) => `${base()}/pages/${id}/sheet`;

/** The C1.3 baseline build against the synthetic dataset (a legal level-1 Bladeslinger). */
const stdBase = { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 };
const build = (overrides: Record<string, unknown> = {}) => ({
  abilityMethod: 'standard',
  baseAbilities: stdBase,
  speciesUid: uid.species,
  backgroundUid: uid.background,
  classes: [{ classUid: uid.bladeslinger, level: 1 }],
  skills: ['acrobatics', 'stealth', 'insight'],
  languages: ['common', 'giant', 'ignan'],
  equipment: [{ uid: uid.item.shortblade }],
  equipmentChoice: { lines: { '0': 'a' } },
  spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [], prepared: [uid.spell.riverLance, uid.spell.flare] },
  ...overrides,
});

const GM_NOTES = 'the villain behind this character';

async function join(role: 'player' | 'codm' = 'player', username: string = role): Promise<{ client: TestClient; userId: string }> {
  const invite = await dm.post(`${base()}/invites`, { role });
  expect(invite.status).toBe(201);
  const client = new TestClient(app);
  const res = await client.post('/api/auth/register', { token: invite.body.token, username, displayName: username, password: 'a long enough password' });
  expect(res.status).toBe(201);
  return { client, userId: (await client.get('/api/auth/me')).body.user.id };
}

/** The sheet DTO as the DM sees it (null while no write happened on it). */
const gmSheet = async (id = charId) => ((await dm.get(sheetPath(id))).body as { sheet: Record<string, unknown> | null }).sheet;
const gmPage = async (id = charId) => (await dm.get(`${base()}/pages/${id}`)).body as { revision: number; facet: Record<string, unknown> };

beforeAll(async () => {
  fx = await createFixture({ extraFiles: characterFiles });
  ({ app, client: dm, services } = await createSignedInApp(fx));
  campaignId = (await dm.post('/api/campaigns', { name: 'Party', ruleset: '2014' })).body.id;
  ({ client: pat, userId: patId } = await join('player', 'pat'));
  ({ client: sam, userId: samId } = await join('player', 'sam'));
  ({ client: codm } = await join('codm', 'codm'));
  // An outsider: signed in, but a member of another campaign (sign-ups are invite-only)
  const other = (await dm.post('/api/campaigns', { name: 'Elsewhere', ruleset: '2014' })).body.id;
  const otherInvite = await dm.post(`/api/campaigns/${other}/invites`, { role: 'player' });
  const outsiderClient = new TestClient(app);
  expect((await outsiderClient.post('/api/auth/register', { token: otherInvite.body.token, username: 'nosy', displayName: 'Nosy', password: 'a long enough password' })).status).toBe(201);
  outsider = outsiderClient;

  // The party's character: the DM builds it for pat, with a GM note on it
  const created = await dm.post(`${base()}/characters`, { title: 'Pat the Brave', playerUserId: patId, build: build(), gmNotes: GM_NOTES });
  expect(created.status).toBe(201);
  charId = created.body.page.id;
}, 60_000);
afterAll(() => fx.cleanup());

describe('create, read and the player projection', () => {
  it('creates the page and the sheet in one transaction and writes the pc facet fields', async () => {
    const sheet = (await gmSheet())!;
    expect(sheet.ruleset).toBe('2014');
    expect(sheet.revision).toBe(1);
    expect((sheet.build as { classes: { classUid: string; level: number }[] }).classes).toEqual([{ classUid: uid.bladeslinger, level: 1 }]);
    expect((sheet.derived as { level: number; hpMax: number }).level).toBe(1);
    expect(typeof (sheet.derived as { hpMax: number }).hpMax).toBe('number');
    expect(sheet.gmNotes).toBe(GM_NOTES);
    const page = await gmPage();
    expect(page.facet['classes']).toEqual([{ classUid: uid.bladeslinger, subclassUid: null, level: 1 }]);
    expect(page.facet['speciesUid']).toBe(uid.species);
    expect(page.facet['hpMax']).toBe((sheet.derived as { hpMax: number }).hpMax);
    expect(page.facet['playerUserId']).toBe(patId);
    // The creating revision carries the sheet payload (C0.4 §3)
    const row = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all();
    expect(row.map((r) => r.cause)).toEqual(['character']);
    expect((row[0]!.sheetPayload as { gmNotes: string }).gmNotes).toBe(GM_NOTES);
  });

  it('shows the owner and other players the sheet without the GM notes', async () => {
    for (const client of [pat, sam]) {
      const res = await client.get(sheetPath());
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(GM_NOTES);
      expect(res.body.sheet).not.toHaveProperty('gmNotes');
      expect(res.body.sheet.revision).toBe(1);
      expect(res.body.drift).toBe(false);
    }
    // The co-DM is a game master: full sheet
    expect(((await codm.get(sheetPath())).body.sheet as Record<string, unknown>)['gmNotes']).toBe(GM_NOTES);
  });

  it('refuses anonymous, outsiders and non-character pages like the other campaign routes', async () => {
    expect((await new TestClient(app).get(sheetPath())).status).toBe(401);
    expect((await outsider.get(sheetPath())).status).toBe(404);
    const npc = await dm.post(`${base()}/pages`, { type: 'npc', title: 'Grik' });
    expect((await dm.get(`${base()}/pages/${npc.body.id}/sheet`)).status).toBe(400);
    expect((await dm.get(`${base()}/pages/does-not-exist/sheet`)).status).toBe(404);
  });
});

describe('the D11 warn-only answer', () => {
  it('saves an illegal-by-rules build with visible warnings for the GM and for a player', async () => {
    for (const client of [dm, pat]) {
      const res = await client.post(`${base()}/characters`, { build: build({ speciesUid: null, backgroundUid: null }) });
      expect(res.status).toBe(201);
      const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
      expect(warnings.some((w) => w.code === 'creation-step-missing')).toBe(true);
    }
  });

  it('refuses only technical input, with a readable list', async () => {
    const res = await dm.post(`${base()}/characters`, { build: build({ classes: [{ classUid: 'class:nope|zzz', level: 1 }] }) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The character build cannot be saved');
    expect(res.body.details).toEqual([{ code: 'unknown-uid', field: 'classes[0].classUid', message: 'unknown class class:nope|zzz' }]);
    const empty = await dm.post(`${base()}/characters`, { build: { classes: [] } });
    expect(empty.status).toBe(400);
    expect((empty.body.details as { code: string }[]).some((d) => d.code === 'build-empty')).toBe(true);
  });

  it('refuses an oversized body before looking at it', async () => {
    const res = await dm.patch(sheetPath(), { revision: 1, gmNotes: 'x'.repeat(600_000) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('That character sheet is too large to save');
  });
});

describe('the D9 player creation rule', () => {
  it('lets a player create only for themselves, within the cap, and the GM assign anyone', async () => {
    // pat already owns two characters (Pat the Brave and the warn-only test's); the cap is 3
    const own = await pat.post(`${base()}/characters`, { build: build({}) });
    expect(own.status).toBe(201);
    expect(own.body.page.facet.playerUserId).toBe(patId);
    const forOther = await pat.post(`${base()}/characters`, { build: build({}), playerUserId: samId });
    expect(forOther.status).toBe(403);
    const fourth = await pat.post(`${base()}/characters`, { build: build({}) });
    expect(fourth.status).toBe(403);
    expect(fourth.body.error).toContain('at most 3 characters');
    // The cap holds for the GM's assigns too
    expect((await dm.post(`${base()}/characters`, { build: build({}), playerUserId: patId })).status).toBe(403);
    expect((await dm.post(`${base()}/characters`, { build: build({}), playerUserId: samId })).status).toBe(201);
  });

  it('refuses players while the campaign switch is off (the GM is unaffected)', async () => {
    fx.db.update(campaignsTable).set({ playersCanCreateCharacters: false }).where(eq(campaignsTable.id, campaignId)).run();
    expect((await pat.post(`${base()}/characters`, { build: build({}) })).status).toBe(403);
    expect((await dm.post(`${base()}/characters`, { build: build({}), playerUserId: samId })).status).toBe(201);
    fx.db.update(campaignsTable).set({ playersCanCreateCharacters: true }).where(eq(campaignsTable.id, campaignId)).run();
  });
});

describe('build updates, the 409 stale flow and history', () => {
  it('re-validates a build edit server-side and records a `character` revision with the sheet', async () => {
    const before = await gmPage();
    const res = await dm.patch(sheetPath(), { revision: (await gmSheet())!.revision, build: build({ languages: ['common', 'giant'] }) });
    expect(res.status).toBe(200);
    expect(res.body.sheet.revision).toBe(before.revision + 1);
    const rows = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all();
    expect(rows.some((r) => r.cause === 'character' && r.revision === before.revision + 1)).toBe(true);
    expect(rows.at(-1)!.sheetPayload).not.toBeNull();
  });

  it('answers a stale write with 409 and the current sheet', async () => {
    const stale = await dm.patch(sheetPath(), { revision: 1, build: build({}) });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('This character was changed by someone else');
    expect((stale.body.details.current as Record<string, unknown>)['gmNotes']).toBe(GM_NOTES);
    // A player's 409 carries the projected sheet
    const sheet = (await pat.get(sheetPath())).body.sheet;
    const asPlayer = await pat.patch(sheetPath(), { revision: sheet.revision - 1, build: build({}) });
    expect(asPlayer.status).toBe(409);
    expect(JSON.stringify(asPlayer.body)).not.toContain(GM_NOTES);
  });

  it('passes the player visible set into pages.update so a page-row 409 stays projected (F1.2 QA)', async () => {
    // The sheet write's pages.update 409 is not reachable over HTTP today (the read and the write are one synchronous
    // stretch), but the answer must be projected whenever it fires. No-op writes: the spy fires without changing any
    // state the later tests assert.
    const calls: unknown[][] = [];
    const original = services.pages.update;
    services.pages.update = function (this: unknown, ...args: unknown[]) {
      calls.push(args);
      return Reflect.apply(original, services.pages, args) as ReturnType<typeof original>;
    } as unknown as typeof services.pages.update;
    try {
      const mine = (await pat.get(sheetPath())).body.sheet as { revision: number; build: unknown };
      expect((await pat.patch(sheetPath(), { revision: mine.revision, build: mine.build })).status).toBe(200);
      const asDm = (await gmSheet()) as { revision: number; gmNotes?: string };
      expect((await dm.patch(sheetPath(), { revision: asDm.revision, gmNotes: asDm.gmNotes })).status).toBe(200);
    } finally {
      services.pages.update = original;
    }
    expect(calls).toHaveLength(2);
    expect(calls[0]![4]).toBeInstanceOf(Set); // the player's write carries the visible set for the 409 projection
    expect(calls[1]![4]).toBeUndefined(); // the DM's write does not
  });

  it('adopts a legacy character: no sheet reads as null, a build edit creates the row', async () => {
    const legacy = await dm.post(`${base()}/pages`, { type: 'pc', title: 'Old timer', visibility: 'all' });
    const id = legacy.body.id;
    expect((await dm.get(`${base()}/pages/${id}/sheet`)).body).toEqual({ sheet: null, drift: false });
    expect((await dm.post(`${base()}/pages/${id}/level-up/preview`, { classUid: uid.bladeslinger })).status).toBe(404);
    expect((await dm.patch(`${base()}/pages/${id}/sheet`, { revision: 1, tracking: { exhaustion: 1 } })).status).toBe(404);
    const page = (await dm.get(`${base()}/pages/${id}`)).body;
    const adopted = await dm.patch(`${base()}/pages/${id}/sheet`, { revision: page.revision, build: build({}) });
    expect(adopted.status).toBe(200);
    expect(adopted.body.sheet.ruleset).toBe('2014');
  });

  it('re-saving an unchanged build is a content-identical PATCH: no revision bump (D44, the :464 fix)', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Steady', build: build({}) });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    const firstRevision = (await gmSheet(id))!.revision as number;
    // The sheet editor's save with no edits — the same build again:
    const again = await dm.patch(sheetPath(id), { revision: firstRevision, build: build({}) });
    expect(again.status).toBe(200);
    expect(again.body.sheet.revision).toBe(firstRevision); // no bump
    // A real edit still bumps, from the revision the identical save left in place:
    const edited = await dm.patch(sheetPath(id), { revision: firstRevision, build: build({ skills: ['acrobatics'] }) });
    expect(edited.status).toBe(200);
    expect(edited.body.sheet.revision).toBe(firstRevision + 1);
  });
});

describe('the permission matrix over the sheet routes', () => {
  const patchBody = { build: build({}) };
  it('lets only the GM and the owning player edit, build and level', async () => {
    const revision = (await gmSheet())!.revision;
    // Another player on a visible character: reads the projected sheet, never writes
    expect((await sam.get(sheetPath())).status).toBe(200);
    for (const [label, res] of [
      ['patch', await sam.patch(sheetPath(), { revision, ...patchBody })],
      ['preview', await sam.post(`${base()}/pages/${charId}/level-up/preview`, { classUid: uid.bladeslinger })],
      ['level-up', await sam.post(`${base()}/pages/${charId}/level-up`, { revision, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } })],
    ] as const) {
      expect([label, res.status]).toEqual([label, 403]);
    }
    // The owner edits their own sheet; the GM notes stay GM-only even then
    const tick = await pat.patch(sheetPath(), { revision, tracking: { deathSaves: { successes: 1, failures: 0 } } });
    expect(tick.status).toBe(200);
    expect((await pat.patch(sheetPath(), { revision: tick.body.sheet.revision, gmNotes: 'no spying' })).status).toBe(403);
    // The co-DM shares the GM's powers
    expect((await codm.patch(sheetPath(), { revision: tick.body.sheet.revision, gmNotes: 'co-dm note' })).status).toBe(200);
    expect((await codm.patch(sheetPath(), { revision: (await gmSheet())!.revision, gmNotes: GM_NOTES })).status).toBe(200);
  });

  it('answers a player asking about a hidden character like one that does not exist', async () => {
    const hidden = await dm.post(`${base()}/characters`, { title: 'Mystery', visibility: 'dm', playerUserId: samId, build: build({}) });
    expect(hidden.status).toBe(201);
    const id = hidden.body.page.id;
    mysteryId = id;
    expect((await pat.get(`${base()}/pages/${id}/sheet`)).status).toBe(404);
    expect((await pat.patch(`${base()}/pages/${id}/sheet`, { revision: 1, ...patchBody })).status).toBe(404);
    expect((await pat.post(`${base()}/pages/${id}/level-up`, { revision: 1, choices: { classUid: uid.bladeslinger } })).status).toBe(404);
    // The owner still sees and edits it
    expect((await sam.get(`${base()}/pages/${id}/sheet`)).status).toBe(200);
  });

  it('refuses a player planting GM notes at creation, and answers a hidden parent like a missing one', async () => {
    // QA pass 1: the GM-only sheet field is guarded at creation exactly as at update (a fake note never lands)
    const fakeNote = await pat.post(`${base()}/characters`, { build: build({}), gmNotes: 'fake GM note' });
    expect(fakeNote.status).toBe(403);
    // No existence oracle: a parent the player cannot see is answered like one that does not exist — the same
    // status and shape, and a message naming only the id the caller themselves sent
    const hidden = await pat.post(`${base()}/characters`, { build: build({}), parentId: mysteryId });
    const bogus = await pat.post(`${base()}/characters`, { build: build({}), parentId: 'no-such-page' });
    expect([hidden.status, bogus.status]).toEqual([400, 400]);
    expect(hidden.body.error).toBe(`Linked page ${mysteryId} not found in this campaign`);
    expect(bogus.body.error).toBe('Linked page no-such-page not found in this campaign');
  });

  it('keeps outsiders and anonymous users out on every route', async () => {
    const revision = (await gmSheet())!.revision;
    for (const client of [outsider]) {
      expect((await client.get(sheetPath())).status).toBe(404);
      expect((await client.patch(sheetPath(), { revision, ...patchBody })).status).toBe(404);
      expect((await client.get(`${base()}/options`)).status).toBe(404);
      expect((await client.post(`${base()}/characters`, { build: build({}) })).status).toBe(404);
    }
    const anon = new TestClient(app);
    expect((await anon.get(sheetPath())).status).toBe(401);
    expect((await anon.post(`${base()}/characters`, { build: build({}) })).status).toBe(401);
    expect((await anon.get(`${base()}/options`)).status).toBe(401);
  });
});

describe('D14 tracking edits: one route, lighter audit line', () => {
  it('writes a full `character_tracking` revision without a body diff, and folds consecutive ticks', async () => {
    const page = await gmPage();
    const revisionBefore = page.revision; // pat's earlier tick already left one tracking row
    const bodyBefore = JSON.stringify((await dm.get(`${base()}/pages/${charId}`)).body.body);
    const first = await dm.patch(sheetPath(), { revision: (await gmSheet())!.revision, tracking: { deathSaves: { successes: 2, failures: 1 } } });
    expect(first.status).toBe(200);
    expect(first.body.sheet.deathSaves).toEqual({ successes: 2, failures: 1 });
    const second = await dm.patch(sheetPath(), { revision: first.body.sheet.revision, tracking: { deathSaves: { successes: 3, failures: 1 }, concentration: 'Gust' } });
    expect(second.status).toBe(200);
    expect(JSON.stringify((await dm.get(`${base()}/pages/${charId}`)).body.body)).toBe(bodyBefore); // no body diff
    const trackingRows = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all().filter((r) => r.cause === 'character_tracking' && r.revision > revisionBefore);
    // The two consecutive ticks fold into one row (mayFold's character_tracking extension)
    expect(trackingRows).toHaveLength(1);
    expect(trackingRows[0]!.revision).toBe(second.body.sheet.revision);
    // A build edit between ticks stops the folding: every sheet edit is its own row
    const buildEdit = await dm.patch(sheetPath(), { revision: second.body.sheet.revision, build: build({}) });
    expect(buildEdit.status).toBe(200);
    const third = await dm.patch(sheetPath(), { revision: buildEdit.body.sheet.revision, tracking: { exhaustion: 1 } });
    expect(third.status).toBe(200);
    expect(fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all().filter((r) => r.cause === 'character_tracking' && r.revision > revisionBefore)).toHaveLength(2);
    expect((await gmPage()).revision).toBe(third.body.sheet.revision);
  });

  it('validates the condition vocabulary, the exhaustion cap and the bounds', async () => {
    const revision = (await gmSheet())!.revision;
    const badCondition = await dm.patch(sheetPath(), { revision, tracking: { conditions: [{ uid: 'condition:nope|zzz' }] } });
    expect(badCondition.status).toBe(400);
    const overExhaustion = await dm.patch(sheetPath(), { revision, tracking: { exhaustion: 7 } });
    expect(overExhaustion.status).toBe(400); // the 2014 ruleset caps exhaustion at 6
    expect(overExhaustion.body.error).toContain('up to 6');
    const ok = await dm.patch(sheetPath(), {
      revision,
      tracking: { conditions: [{ uid: 'condition:dazed|tst', note: 'from the trap' }], exhaustion: 6, concentration: '' },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.sheet.conditions).toEqual([{ uid: 'condition:dazed|tst', note: 'from the trap' }]);
    expect(ok.body.sheet.exhaustion).toBe(6);
  });
});

describe('the level-up round trip', () => {
  it('plans (rate-limited), applies, logs and preserves the tracker-owned facet fields', async () => {
    const plan = await dm.post(`${base()}/pages/${charId}/level-up/preview`, { classUid: uid.bladeslinger });
    expect(plan.status).toBe(200);
    expect(plan.body.plan).toMatchObject({ level: 2, classLevel: 2, isNewClass: false, hpMethodRequired: true });
    expect(Array.isArray(plan.body.plan.features)).toBe(true); // level 2 grants no feature in the synthetic class

    // The tracker owns hpCurrent: the sheet write-through must preserve it
    await dm.patch(`${base()}/pages/${charId}`, { revision: (await gmPage()).revision, facet: { hpCurrent: 9 } });
    const hpBefore = ((await gmPage()).facet['hpMax']) as number;

    const revision = (await gmSheet())!.revision as number;
    const stale = await dm.post(`${base()}/pages/${charId}/level-up`, { revision: revision - 1, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    expect(stale.status).toBe(409);
    expect((stale.body.details.current as Record<string, unknown>)['gmNotes']).toBe(GM_NOTES);

    const applied = await dm.post(`${base()}/pages/${charId}/level-up`, { revision, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    expect(applied.status).toBe(200);
    const sheet = applied.body.sheet as Record<string, unknown>;
    expect((sheet.build as { classes: { level: number }[] }).classes[0]!.level).toBe(2);
    expect((sheet.derived as { hpMax: number }).hpMax).toBeGreaterThan(hpBefore);
    const log = sheet.levelUpLog as { level: number; classUid: string; revision?: number; hp: number | null }[];
    expect(log.at(-1)).toMatchObject({ level: 2, classUid: uid.bladeslinger, revision: sheet.revision });
    expect(log.at(-1)!.hp).toBeGreaterThan(0);
    // The facet write-through: hpMax moves, hpCurrent survives
    const page = await gmPage();
    expect(page.facet['hpMax']).toBe((sheet.derived as { hpMax: number }).hpMax);
    expect(page.facet['hpCurrent']).toBe(9);
    expect(fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all().some((r) => r.cause === 'level_up')).toBe(true);
  });

  it('refuses technical level-up input and rate-limits the preview', async () => {
    expect((await dm.post(`${base()}/pages/${charId}/level-up/preview`, { classUid: 'class:nope|zzz' })).status).toBe(400);
    const level20 = await dm.post(`${base()}/pages/${charId}/level-up`, { revision: (await gmSheet())!.revision, choices: { classUid: 'class:nope|zzz' } });
    expect(level20.status).toBe(400);
    // The preview budget: 30 per minute per user (sam owns the hidden Mystery character to plan with)
    let last = 200;
    for (let i = 0; i <= 30; i++) last = (await sam.post(`${base()}/pages/${mysteryId}/level-up/preview`, { classUid: uid.bladeslinger })).status;
    expect(last).toBe(429);
  });
});

describe('the level-up undo (C4.2)', () => {
  const newChar = async (title: string) => {
    const res = await dm.post(`${base()}/characters`, { title, build: build({}) });
    expect(res.status).toBe(201);
    return res.body.page.id as string;
  };
  const levelUp = async (id: string) => {
    const revision = (await gmSheet(id))!.revision as number;
    const res = await dm.post(`${base()}/pages/${id}/level-up`, { revision, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    expect(res.status).toBe(200);
    return res.body.sheet as Record<string, unknown>;
  };
  const logOf = (sheet: Record<string, unknown>) => sheet.levelUpLog as { level: number; revision?: number }[];

  it('restores the pre-level-up sheet and facets exactly, keeps play state, and writes a character_undo revision', async () => {
    const id = await newChar('Undo Adept');
    const before = (await gmSheet(id))!;
    const facetBefore = (await gmPage(id)).facet;
    const leveled = await levelUp(id);
    expect((leveled.build as { classes: { level: number }[] }).classes[0]!.level).toBe(2);
    const levelUpRevision = logOf(leveled).at(-1)!.revision!;

    // Play state after the level-up must survive the undo: a death-save tick and the tracker's hpCurrent
    const tick = await dm.patch(sheetPath(id), { revision: leveled.revision as number, tracking: { deathSaves: { successes: 0, failures: 1 } } });
    expect(tick.status).toBe(200);
    await dm.patch(`${base()}/pages/${id}`, { revision: (await gmPage(id)).revision, facet: { hpCurrent: 7 } });

    const undone = await dm.post(`${base()}/pages/${id}/level-up/undo`, { revision: (await gmSheet(id))!.revision, levelUpRevision });
    expect(undone.status).toBe(200);
    const sheet = undone.body.sheet as Record<string, unknown>;
    // The build, derived numbers and log are exactly the pre-level-up state
    expect(sheet.build).toEqual(before.build);
    expect(sheet.derived).toEqual(before.derived);
    expect(sheet.levelUpLog).toEqual(before.levelUpLog);
    // Play state kept as it is now, not rewound
    expect(sheet.deathSaves).toEqual({ successes: 0, failures: 1 });
    // The facet write-through followed: hpMax back, the tracker's hpCurrent untouched, and every other
    // facet field exactly as it was before the level-up (classes, species, abilities, ac, speed…)
    const page = await gmPage(id);
    expect(page.facet).toEqual({ ...facetBefore, hpCurrent: 7 });
    // A new history revision with the character_undo cause (never a rewrite)
    const causes = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, id)).all().map((r) => r.cause);
    expect(causes).toContain('character_undo');
    expect(causes.filter((c) => c === 'level_up')).toHaveLength(1);
  });

  it('refuses when there is no level-up, when the asked level-up is older, and when the sheet was edited after', async () => {
    const fresh = await newChar('Undo Fresh');
    const none = await dm.post(`${base()}/pages/${fresh}/level-up/undo`, { revision: (await gmSheet(fresh))!.revision, levelUpRevision: 1 });
    expect(none.status).toBe(400);
    expect(none.body.error).toMatch(/no level-up to undo/);

    const id = await newChar('Undo Twice');
    const first = await levelUp(id);
    const firstRevision = logOf(first).at(-1)!.revision!;
    const second = await levelUp(id);
    const secondRevision = logOf(second).at(-1)!.revision!;
    expect(secondRevision).toBeGreaterThan(firstRevision);
    // The older level-up is refused with a clear message
    const older = await dm.post(`${base()}/pages/${id}/level-up/undo`, { revision: second.revision as number, levelUpRevision: firstRevision });
    expect(older.status).toBe(400);
    expect(older.body.error).toMatch(/Only the latest level-up/);
    // The latest one still undoes
    expect((await dm.post(`${base()}/pages/${id}/level-up/undo`, { revision: second.revision as number, levelUpRevision: secondRevision })).status).toBe(200);

    const edited = await newChar('Undo Edited');
    const leveled = await levelUp(edited);
    const levelUpRevision = logOf(leveled).at(-1)!.revision!;
    // A build edit after the level-up refuses the undo...
    const currentBuild = (await gmSheet(edited))!.build as Record<string, unknown>;
    const edit = await dm.patch(sheetPath(edited), { revision: (await gmSheet(edited))!.revision, build: { ...currentBuild, name: 'Renamed After' } });
    expect(edit.status).toBe(200);
    const refused = await dm.post(`${base()}/pages/${edited}/level-up/undo`, { revision: (await gmSheet(edited))!.revision, levelUpRevision });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/edited after this level-up/);
  });

  it('answers a stale undo with 409 and the current sheet, and keeps the permission matrix', async () => {
    const id = await newChar('Undo Stale');
    const leveled = await levelUp(id);
    const levelUpRevision = logOf(leveled).at(-1)!.revision!;
    const revision = (await gmSheet(id))!.revision as number;
    const stale = await dm.post(`${base()}/pages/${id}/level-up/undo`, { revision: revision - 1, levelUpRevision });
    expect(stale.status).toBe(409);
    expect(stale.body.details.current).toMatchObject({ revision });
    // Another player on a visible character: 403; a non-member answers 404 like a missing one
    expect((await sam.post(`${base()}/pages/${id}/level-up/undo`, { revision, levelUpRevision })).status).toBe(403);
    expect((await outsider.post(`${base()}/pages/${id}/level-up/undo`, { revision, levelUpRevision })).status).toBe(404);
    // A player who is not the owner on a HIDDEN character: 404 at the visibility gate, like a missing page
    expect((await pat.post(`${base()}/pages/${mysteryId}/level-up/undo`, { revision: 1, levelUpRevision: 1 })).status).toBe(404);
    // The owning player may undo their own character (a fresh player: pat is at the D9 cap from earlier tests)
    const { client: owner, userId: ownerId } = await join('player', 'undo-owner');
    const owned = await dm.post(`${base()}/characters`, { title: 'Undo Owned', playerUserId: ownerId, build: build({}), gmNotes: GM_NOTES });
    expect(owned.status).toBe(201);
    const ownedId = owned.body.page.id as string;
    const ownedLeveled = await levelUp(ownedId);
    const ownedRevision = logOf(ownedLeveled).at(-1)!.revision!;
    // A player's stale undo answers 409 with the current sheet — projected: the GM notes never travel
    const ownStale = await owner.post(`${base()}/pages/${ownedId}/level-up/undo`, { revision: 1, levelUpRevision: ownedRevision });
    expect(ownStale.status).toBe(409);
    expect(JSON.stringify(ownStale.body)).not.toContain(GM_NOTES);
    expect(ownStale.body.details.current.gmNotes).toBeUndefined();
    const own = await owner.post(`${base()}/pages/${ownedId}/level-up/undo`, { revision: (await gmSheet(ownedId))!.revision, levelUpRevision: ownedRevision });
    expect(own.status).toBe(200);
    expect((own.body.sheet.build as { classes: { level: number }[] }).classes[0]!.level).toBe(1);
    // The owner's answer carries no GM notes (the projection holds on the undo too)
    expect(own.body.sheet.gmNotes).toBeUndefined();
  });

  it('flags a running combat on the preview, and clears it when the combat ends', async () => {
    const id = await newChar('Undo Combat');
    const quiet = await dm.post(`${base()}/pages/${id}/level-up/preview`, { classUid: uid.bladeslinger });
    expect(quiet.status).toBe(200);
    expect(quiet.body.inRunningCombat).toBe(false);
    // A tracker with this character as a pc combatant is a running combat (trackers start active)
    const tracker = await dm.post(`${base()}/trackers`, { name: 'Ambush', combatants: [{ kind: 'pc', ref: id, name: 'Undo Combat', initBonus: 2, hp: 12, hpMax: 12, ac: 15 }] });
    expect(tracker.status).toBe(201);
    const busy = await dm.post(`${base()}/pages/${id}/level-up/preview`, { classUid: uid.bladeslinger });
    expect(busy.body.inRunningCombat).toBe(true);
    // Ending the combat clears the flag
    const ended = await dm.post(`${base()}/trackers/${tracker.body.id}/actions`, { type: 'end' });
    expect(ended.status).toBe(200);
    const after = await dm.post(`${base()}/pages/${id}/level-up/preview`, { classUid: uid.bladeslinger });
    expect(after.body.inRunningCombat).toBe(false);
  });
});

describe('the builder options', () => {
  it("offers the campaign's enabled sources only, through the edition policy", async () => {
    const res = await dm.get(`${base()}/options`);
    expect(res.status).toBe(200);
    expect(res.body.ruleset).toBe('2014');
    expect(res.body.classes.map((c: { uid: string }) => c.uid)).toContain(uid.bladeslinger);
    expect(res.body.conditions.map((c: { uid: string }) => c.uid)).toEqual(['condition:dazed|tst']);
    expect(res.body.species.map((s: { uid: string }) => s.uid)).toContain(uid.species);
    // A 2014 campaign without cross-edition: no XTST (2024) content, no reprint duplicates
    expect(JSON.stringify(res.body)).not.toContain('|xtst');
    const subclasses = await dm.get(`${base()}/options?classUid=${encodeURIComponent(uid.bladeslinger)}`);
    expect(subclasses.body.subclasses.map((s: { uid: string }) => s.uid)).toEqual([uid.stormSubclass]);
    expect((await pat.get(`${base()}/options`)).status).toBe(200);
  });

  it('adds the class spell list with levels when classUid is given (1.6.2, C7.2)', async () => {
    const res = await dm.get(`${base()}/options?classUid=${encodeURIComponent(uid.bladeslinger)}`);
    expect(res.status).toBe(200);
    const classSpells = res.body.classSpells as { uid: string; name: string; level: number }[];
    expect(classSpells.map((s) => s.uid).sort()).toEqual(
      [uid.spell.gust, uid.spell.spark, uid.spell.riverLance, uid.spell.flare, uid.spell.deepSigil].sort(),
    );
    expect(classSpells.find((s) => s.uid === uid.spell.riverLance)?.level).toBe(1);
    expect(classSpells.find((s) => s.uid === uid.spell.gust)?.level).toBe(0);
    // names and numbers only (§4): no rules text rides the list
    expect(Object.keys(classSpells[0]!).sort()).toEqual(['level', 'name', 'uid']);
    // policy-filtered by construction: every class spell sits inside the campaign-visible spell list
    const all = await dm.get(`${base()}/options`);
    const visible = new Set((all.body.spells as { uid: string }[]).map((s) => s.uid));
    expect(classSpells.every((s) => visible.has(s.uid))).toBe(true);
    expect(all.body.classSpells).toBeUndefined(); // no classUid, no classSpells key
    // a player sees the same policy-filtered list
    const patRes = await pat.get(`${base()}/options?classUid=${encodeURIComponent(uid.bladeslinger)}`);
    expect(patRes.status).toBe(200);
    expect((patRes.body.classSpells as { uid: string }[]).map((s) => s.uid).sort()).toEqual(classSpells.map((s) => s.uid).sort());
  });
});

describe('the page-updated event', () => {
  it('publishes a sheet write to the page’s visible players and the GMs', async () => {
    const patStream = await openEvents(app, pat, campaignId);
    const dmStream = await openEvents(app, dm, campaignId);
    const samStream = await openEvents(app, sam, campaignId);
    try {
      const tick = await dm.patch(sheetPath(), { revision: (await gmSheet())!.revision, tracking: { deathSaves: { successes: 0, failures: 0 } } });
      expect(tick.status).toBe(200);
      const frame = await patStream.reader.until((f) => f.event === 'page-updated');
      expect(JSON.parse(frame.data)).toEqual({ pageId: charId });
      await dmStream.reader.until((f) => f.event === 'page-updated');
      // sam sees the character page too (visibility all): the event is for every visible player
      await samStream.reader.until((f) => f.event === 'page-updated');
    } finally {
      await Promise.all([patStream.reader.cancel(), dmStream.reader.cancel(), samStream.reader.cancel()]);
    }
  });

  it('publishes a regular body edit to the GMs only — players keep page-shared/block-revealed (N2.4, D62)', async () => {
    const patStream = await openEvents(app, pat, campaignId);
    const dmStream = await openEvents(app, dm, campaignId);
    const codmStream = await openEvents(app, codm, campaignId);
    try {
      const full = (await dm.get(`${base()}/pages/${charId}`)).body as { revision: number; body: { content: unknown[] } };
      const res = await dm.patch(`${base()}/pages/${charId}`, {
        revision: full.revision,
        body: { ...full.body, content: [...full.body.content, { type: 'paragraph', content: [{ type: 'text', text: 'N2.4 body note' }] }] },
      });
      expect(res.status).toBe(200);
      // Both game masters receive the pointer…
      const frame = await dmStream.reader.until((f) => f.event === 'page-updated');
      expect(JSON.parse(frame.data)).toEqual({ pageId: charId });
      await codmStream.reader.until((f) => f.event === 'page-updated');
      // …and no player does: the audience of a regular edit is empty (D62)
      const settled = await patStream.reader.settle(200);
      expect(settled.filter((f) => f.event === 'page-updated')).toHaveLength(0);
    } finally {
      await Promise.all([patStream.reader.cancel(), dmStream.reader.cancel(), codmStream.reader.cancel()]);
    }
  });

  it('publishes a title-only edit to the GMs only (N2.4)', async () => {
    const patStream = await openEvents(app, pat, campaignId);
    const dmStream = await openEvents(app, dm, campaignId);
    try {
      const res = await dm.patch(`${base()}/pages/${charId}`, { revision: (await gmPage()).revision, title: 'Pat the Bold' });
      expect(res.status).toBe(200);
      await dmStream.reader.until((f) => f.event === 'page-updated');
      const settled = await patStream.reader.settle(200);
      expect(settled.filter((f) => f.event === 'page-updated')).toHaveLength(0);
    } finally {
      await Promise.all([patStream.reader.cancel(), dmStream.reader.cancel()]);
    }
  });
});

describe('the PDF export (task C5.3)', () => {
  const pdfPath = (id = charId, query = '') => `${base()}/pages/${id}/sheet.pdf${query}`;
  /**
   * The export with its real bytes. TestClient parses non-JSON bodies as text, which consumes the
   * response, so this goes through `app.request` once and reads the body exactly once.
   */
  const exportPdf = async (client: TestClient, id = charId, query = '') => {
    const res = await app.request(`http://localhost${pdfPath(id, query)}`, {
      headers: { cookie: client.cookie, origin: 'http://localhost', host: 'localhost' },
    });
    return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
  };

  it('answers the sheet read permission matrix: whoever reads the sheet exports it, nobody else', async () => {
    // The owner, another player on a visible character, the co-DM and the GM all export (C5.3: a viewer
    // exports what they can see). Every response is a parseable PDF with the download headers.
    for (const [label, client] of [['owner', pat], ['viewer', sam], ['co-DM', codm], ['GM', dm]] as const) {
      const { status, bytes, headers } = await exportPdf(client);
      expect([label, status]).toEqual([label, 200]);
      expect(headers.get('content-type')).toBe('application/pdf');
      expect(headers.get('cache-control')).toBe('no-store');
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
      await PDFDocument.load(bytes, { updateMetadata: false }); // the validity gate of the C5.2 tests
    }
    // Anonymous, an outsider and a player asking about a hidden character: exactly the sheet read's refusals
    expect((await new TestClient(app).get(pdfPath())).status).toBe(401);
    expect((await outsider.get(pdfPath())).status).toBe(404);
    expect((await pat.get(pdfPath(mysteryId))).status).toBe(404);
    expect((await sam.get(pdfPath(mysteryId))).status).toBe(200); // the owner of the hidden character exports it
    // Not a character page, a page without a sheet (a legacy character) and a page that does not exist
    const npc = await dm.post(`${base()}/pages`, { type: 'npc', title: 'Grik the NPC' });
    expect((await codm.get(pdfPath(npc.body.id))).status).toBe(400);
    const legacy = await dm.post(`${base()}/pages`, { type: 'pc', title: 'Old timer', visibility: 'all' });
    const refused = await codm.get(pdfPath(legacy.body.id));
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe('This character has no sheet yet; build this character first');
    expect((await codm.get(pdfPath('does-not-exist'))).status).toBe(404);
  });

  it('clamps the pages range server-side: a range that selects nothing is a readable 400', async () => {
    // A genuinely spell-less character (a level-1 Riverwarden — no slots at class level 1, no spells
    // chosen — with no species at all) has no page 3; the Emberkin Riverwarden below shows the other
    // side of C0.6 D6: its species grants the at-will innate Ember Mark, so it genuinely HAS page 3.
    const spellless = await dm.post(`${base()}/characters`, {
      title: 'Slate',
      build: build({ speciesUid: null, baseAbilities: { ...stdBase, wis: 13 }, classes: [{ classUid: uid.riverwarden, level: 1 }], skills: ['insight', 'stealth', 'acrobatics'], spells: { cantrips: [], known: [], prepared: [] } }),
    });
    expect(spellless.status).toBe(201); // D11: the missing species warns, it never blocks
    const slate = spellless.body.page.id as string;
    const wren = (
      await dm.post(`${base()}/characters`, {
        title: 'Wren',
        build: build({ baseAbilities: { ...stdBase, wis: 13 }, classes: [{ classUid: uid.riverwarden, level: 1 }], skills: ['insight', 'stealth', 'acrobatics'], spells: { cantrips: [], known: [], prepared: [] } }),
      })
    ).body.page.id as string;
    // A fresh member spends this test's exports, so the members' budgets survive the parallel test below
    const { client: opal } = await join('player', 'opal');
    const plain = await exportPdf(opal, slate, '?pages=all');
    expect((await PDFDocument.load(plain.bytes, { updateMetadata: false })).getPageCount()).toBe(2); // D6: no spell page for a spell-less character
    const page3 = await opal.get(pdfPath(slate, '?pages=3'));
    expect(page3.status).toBe(400);
    expect(page3.body.error).toBe('None of the requested pages (3) exist for this sheet; it has content pages 1 and 2.');
    // The granted-spells side: the Emberkin's innate Ember Mark makes page 3 real (C0.6 D6: any spell of
    // any origin), so `pages=all` exports three pages and the spells page is selectable
    const granted = await exportPdf(opal, wren, '?pages=all');
    expect((await PDFDocument.load(granted.bytes, { updateMetadata: false })).getPageCount()).toBe(3);
    const spellsPage = await exportPdf(opal, wren, '?pages=3');
    expect(spellsPage.status).toBe(200);
    expect((await PDFDocument.load(spellsPage.bytes, { updateMetadata: false })).getPageCount()).toBe(1);
    expect((await extractPdfText(spellsPage.bytes)).join('')).toContain('Ember Mark');
    // The renderer's other range errors reach the client as the same readable 400
    expect((await opal.get(pdfPath(slate, '?pages=abc'))).body.error).toContain('is not a page range');
    expect((await opal.get(pdfPath(slate, '?pages=3-1'))).body.error).toContain('reversed range');
    // The other options are strict: garbage is refused, not silently coerced
    expect((await opal.get(pdfPath(slate, '?size=A4'))).status).toBe(400);
    expect((await opal.get(pdfPath(slate, '?descriptions=maybe'))).status).toBe(400);
    const letter = await exportPdf(opal, slate, '?size=letter&pages=1-2&descriptions=off');
    expect(letter.status).toBe(200);
    const box = (await PDFDocument.load(letter.bytes, { updateMetadata: false })).getPage(0)!.getSize();
    expect([box.width, box.height]).toEqual([612, 792]); // US Letter: the option travelled (C0.6 §1)
  });

  it('renders what the engine derived: a character created through the route exports its name and class line', async () => {
    // The end-to-end pipeline the fixture-based C5.2 tests cannot prove: the route's own creation
    // (validateBuild) → the stored zod payload → the renderer. A named caster exports three pages, and
    // the decoded text carries the character's name and the class display line — display fields the
    // engine's derived snapshot fills, not fixture-shaped data.
    const made = await dm.post(`${base()}/characters`, { title: 'Wandrick', build: build({ name: 'Wandrick' }) });
    expect(made.status).toBe(201);
    const { bytes } = await exportPdf(dm, made.body.page.id as string);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(3); // a full caster with chosen spells: the spells page exists
    const text = (await extractPdfText(bytes)).join('').replace(/\s+/g, '');
    expect(text).toContain('Wandrick'); // the identity band prints the build's name
    expect(text).toContain('Bladeslinger1'); // ID-2's class display line, from derived.classDisplays
    expect(text).toContain('RiverLance'); // a chosen spell's display name, resolved from its uid
  });

  it('sanitises the file name and the header, whatever the character is called', async () => {
    // The pure half first: ASCII folding, hostile paths, quotes, control characters, emoji, right-to-left
    // text and the length cap — every output is one header-safe token
    expect(sheetPdfFileName('../../etc/passwd')).toMatchObject({ ascii: 'etcpasswd.pdf', utf8: 'etcpasswd' });
    expect(sheetPdfFileName('"Quotes" McCann')).toMatchObject({ ascii: 'Quotes-McCann.pdf' });
    expect(sheetPdfFileName('Éowyn ✨ of Rhûn')).toMatchObject({ ascii: 'Eowyn-of-Rhun.pdf' });
    expect(sheetPdfFileName('شبح the ghost')).toMatchObject({ ascii: 'the-ghost.pdf' });
    expect(sheetPdfFileName('a\nb\r\tc')).toMatchObject({ ascii: 'abc.pdf' });
    expect(sheetPdfFileName('  ')).toMatchObject({ ascii: 'character.pdf' });
    expect(sheetPdfFileName('x'.repeat(200)).ascii.length).toBe(64); // 60 + '.pdf'
    expect(sheetPdfFileName('اسم\n"quotes"').utf8).not.toMatch(/["\r\n]/); // the filename* half carries no raw quote or newline
    // The route half: the header a client actually receives, on a hostile name
    const hostile = await dm.post(`${base()}/characters`, { title: '../../etc/passwd', build: build({}) });
    expect(hostile.status).toBe(201);
    const { status, headers } = await exportPdf(dm, hostile.body.page.id);
    expect(status).toBe(200);
    expect(headers.get('content-disposition')).toBe(`attachment; filename="etcpasswd.pdf"; filename*=UTF-8''etcpasswd`);
    expect(headers.get('content-disposition')).toMatch(/^attachment; filename="[A-Za-z0-9._-]+\.pdf"; filename\*=UTF-8''[!-~]+$/);
  });

  it('is byte-deterministic through the route, and the GM notes never reach the bytes', async () => {
    const started = performance.now();
    const first = await exportPdf(pat);
    const elapsed = performance.now() - started;
    const second = await exportPdf(pat);
    expect(Buffer.compare(Buffer.from(first.bytes), Buffer.from(second.bytes))).toBe(0);
    // A normal render is far under the budget (the C5.1 measurement: ~0.3 s for a level-1 sheet)
    expect(elapsed, `one export took ${Math.round(elapsed)} ms`).toBeLessThan(RENDER_BUDGET_MS);
    // The player projection is applied before the render: the GM notes are absent from the decoded text,
    // and — because the renderer never draws GM notes at all (C0.6 §1) — the GM's export is the same bytes
    const text = (await extractPdfText(first.bytes)).join('');
    expect(text).not.toContain(GM_NOTES);
    const gm = await exportPdf(dm);
    expect(Buffer.compare(Buffer.from(first.bytes), Buffer.from(gm.bytes))).toBe(0);
  });

  it('rate-limits: ten exports a minute per user, then 429 (another user is unaffected)', async () => {
    const { client: rat } = await join('player', 'rat');
    let last = 200;
    for (let i = 0; i <= 10; i++) last = (await rat.get(pdfPath())).status;
    expect(last).toBe(429);
    const refused = await rat.get(pdfPath());
    expect(refused.res.headers.get('retry-after')).toMatch(/^[0-9]+$/);
    expect((await pat.get(pdfPath())).status).toBe(200); // the budget is per user
  });

  it('keeps the event loop free: 20 parallel exports, no turn over 200 ms (the I2.3 method)', async () => {
    // The fonts are already warm (the tests above exported). 20 concurrent exports, five per member —
    // inside every member's rate budget, so none is refused with 429 — while the loop monitor watches
    // every turn this process takes. Under a starved CPU the render deadline may honestly refuse some
    // of the twenty with 503 (each render's wall time stretches past the 5 s budget when twenty share
    // the loop: the budget working as designed, `the PDF took too long`), and a full parallel test run
    // inflates the histogram with scheduler noise that is not the renderer — so the strict 200 ms budget
    // is asserted in the quiet run, behind the same CN_SLOW_TESTS gate the backups suite uses for its
    // event-loop check (the existing loop benchmark's method).
    const quiet = process.env.CN_SLOW_TESTS === '1';
    const histogram = monitorEventLoopDelay({ resolution: 5 });
    histogram.enable();
    const members = [dm, pat, sam, codm];
    const jobs = Array.from({ length: 20 }, (_, i) => members[i % 4]!.get(pdfPath()));
    const results = await Promise.all(jobs);
    await new Promise((r) => setTimeout(r, 100)); // let the histogram see the settling turns too
    histogram.disable();
    for (const r of results) expect([200, 503]).toContain(r.status);
    if (quiet) expect(histogram.max / 1e6, 'the longest event-loop turn during 20 parallel exports, in ms').toBeLessThan(200);
  });

  it('abandons a render that outruns the budget: the deadline mechanism answers 503', async () => {
    const fake = { bytes: new Uint8Array([37, 80, 68, 70]), pageCount: 1, warnings: [] };
    // A render that yields (the real one awaits inside pdf-lib): the marker fires mid-render → 503
    await expect(
      renderWithDeadline(async () => {
        await new Promise((r) => setTimeout(r, 80));
        return fake;
      }, 20),
    ).rejects.toMatchObject({ status: 503, message: expect.stringContaining('too long') });
    // A render that blocks the loop past the budget: the marker cannot fire mid-turn, the elapsed check
    // still refuses the result — the honest limit of a single-process synchronous renderer
    let sink = 0;
    await expect(
      renderWithDeadline(() => {
        const until = performance.now() + 60;
        while (performance.now() < until) sink = (sink + 1) | 0;
        return Promise.resolve(fake);
      }, 20),
    ).rejects.toMatchObject({ status: 503 });
    // A normal render passes untouched
    expect(await renderWithDeadline(async () => fake, RENDER_BUDGET_MS)).toBe(fake);
  });

  it('joins the MCP allowlist exactly for the sheet read, the level-up and the re-prepare, never for its neighbours', () => {
    // C6.1: the routes the character tools need; 1.6.3 (D41/OD3): the standalone re-prepare.
    expect(isAllowed('GET', '/api/campaigns/c1/pages/p1/sheet')).toBe(true);
    expect(isAllowed('POST', '/api/campaigns/c1/pages/p1/level-up')).toBe(true);
    expect(isAllowed('POST', '/api/campaigns/c1/pages/p1/reprepare')).toBe(true);
    // The PDF is a download, not a tool surface (C0.4 §8); the sheet writes, the level-up preview and undo
    // and the rest route (C3.4) stay off — an assistant never exports a PDF or writes around the validator
    for (const path of ['/api/campaigns/c1/pages/p1/sheet.pdf', '/api/campaigns/c1/pages/p1/sheet.pdf?size=letter'])
      expect(isAllowed('GET', path), path).toBe(false);
    for (const m of ['PATCH', 'PUT', 'DELETE']) expect(isAllowed(m, '/api/campaigns/c1/pages/p1/sheet'), m).toBe(false);
    for (const path of ['/api/campaigns/c1/pages/p1/level-up/preview', '/api/campaigns/c1/pages/p1/level-up/undo', '/api/campaigns/c1/pages/p1/rest'])
      expect(isAllowed('POST', path), path).toBe(false);
    // The re-prepare neighbours stay off: only the exact POST .../reprepare is allowlisted.
    expect(isAllowed('GET', '/api/campaigns/c1/pages/p1/reprepare')).toBe(false);
    for (const path of ['/api/campaigns/c1/pages/p1/reprepare/', '/api/campaigns/c1/pages/p1/reprepare/x', '/api/campaigns/c1/pages/p1/reprepare?confirm=1'])
      expect(isAllowed('POST', path), path).toBe(false);
  });
});
