/**
 * Character routes (task C2.2): the permission matrix, the D11 warn-only answer, the 409 stale flow, the D14
 * tracking edits (one route, `character_tracking` revisions that fold), the level-up round trip with the facet
 * write-through, the D9 player cap and switch, and the `page-updated` event. The synthetic dataset is the C1.3
 * engine's (`characterFiles` in helpers: all names and text invented for tests, no 5etools content).
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { campaigns as campaignsTable, pageRevisions } from '../src/db/schema';
import { createFixture, createSignedInApp, characterFiles, TestClient, type Fixture, type TestApp } from './helpers';
import { openEvents } from './events-helpers';
import { uid } from '../../../packages/fivetools/test/fixtures/character-engine';

let fx: Fixture;
let app: TestApp;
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
  ({ app, client: dm } = await createSignedInApp(fx));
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
});

describe('the page-updated event', () => {
  it('publishes a sheet write to the page\u2019s visible players and the GMs', async () => {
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
      // A page edit without a sheet change publishes nothing new
      await dm.patch(`${base()}/pages/${charId}`, { revision: (await gmPage()).revision, title: 'Pat the Bold' });
      const settled = await patStream.reader.settle(150);
      expect(settled.filter((f) => f.event === 'page-updated')).toHaveLength(1);
    } finally {
      await Promise.all([patStream.reader.cancel(), dmStream.reader.cancel(), samStream.reader.cancel()]);
    }
  });
});
