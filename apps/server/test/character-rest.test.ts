/**
 * The rest routes (task C3.4): the derived rest view on every sheet read, spends through the sheet update
 * (partial semantics, validated against the derived maxima), the short/long rest recovery through
 * POST .../pages/:pageId/rest, the permission matrix, the stale 409 and the lighter `character_tracking`
 * history line (D24). The synthetic dataset is the C1.3 engine's (`characterFiles` in helpers: all names
 * and text invented for tests, no 5etools content); the Bladeslinger carries a Rages column so the column
 * association is exercised through the route, and the Tidecaller exercises pact magic.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageRevisions, characterSheets } from '../src/db/schema';
import { createFixture, createSignedInApp, characterFiles, TestClient, type Fixture, type TestApp } from './helpers';
import { uid } from '../../../packages/fivetools/test/fixtures/character-engine';

let fx: Fixture;
let app: TestApp;
let dm: TestClient;
let pat: TestClient;
let patId: string;
let sam: TestClient;
let codm: TestClient;
let outsider: TestClient;
let campaignId: string;
let modernId: string;
let charId: string;
let pactId: string;
let modernCharId: string;
const base = () => `/api/campaigns/${campaignId}`;
const sheetPath = (id: string) => `${base()}/pages/${id}/sheet`;
const restPath = (id: string) => `${base()}/pages/${id}/rest`;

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

/** A legal level-1 Tidecaller (pact magic): the same standard array with Charisma high, no spell picks (warn-only). */
const pactBuild = () =>
  build({
    baseAbilities: { str: 8, dex: 13, con: 14, int: 10, wis: 12, cha: 15 },
    classes: [{ classUid: uid.tidecaller, level: 1 }],
    spells: { cantrips: [], known: [], prepared: [] },
  });

/** A level-1 Bladeslinger/Riverwarden multiclass — two prepared casters (int 15 / wis 13 meet the
 * multiclass requirements); the legacy flat prepared list of build() rides along for the migration tests. */
const multiBuild = () =>
  build({
    baseAbilities: { str: 8, dex: 14, con: 12, int: 15, wis: 13, cha: 10 },
    classes: [
      { classUid: uid.bladeslinger, level: 1 },
      { classUid: uid.riverwarden, level: 1 },
    ],
  });

async function join(role: 'player' | 'codm' = 'player', username: string = role): Promise<{ client: TestClient; userId: string }> {
  const invite = await dm.post(`${base()}/invites`, { role });
  expect(invite.status).toBe(201);
  const client = new TestClient(app);
  const res = await client.post('/api/auth/register', { token: invite.body.token, username, displayName: username, password: 'a long enough password' });
  expect(res.status).toBe(201);
  return { client, userId: (await client.get('/api/auth/me')).body.user.id };
}

/** The sheet DTO as the DM sees it. */
const gmSheet = async (id: string, of: string = campaignId) =>
  ((await dm.get(`/api/campaigns/${of}/pages/${id}/sheet`)).body as { sheet: Record<string, unknown> | null }).sheet;

beforeAll(async () => {
  fx = await createFixture({ extraFiles: characterFiles });
  ({ app, client: dm } = await createSignedInApp(fx));
  campaignId = (await dm.post('/api/campaigns', { name: 'Party', ruleset: '2014' })).body.id;
  ({ client: pat, userId: patId } = await join('player', 'pat'));
  ({ client: sam } = await join('player', 'sam'));
  ({ client: codm } = await join('codm', 'codm'));
  // An outsider: signed in, but a member of another campaign (sign-ups are invite-only)
  const other = (await dm.post('/api/campaigns', { name: 'Elsewhere', ruleset: '2014' })).body.id;
  const otherInvite = await dm.post(`/api/campaigns/${other}/invites`, { role: 'player' });
  const outsiderClient = new TestClient(app);
  expect((await outsiderClient.post('/api/auth/register', { token: otherInvite.body.token, username: 'nosy', displayName: 'Nosy', password: 'a long enough password' })).status).toBe(201);
  outsider = outsiderClient;

  // The party's character: the DM builds it for pat
  const created = await dm.post(`${base()}/characters`, { title: 'Pat the Brave', playerUserId: patId, build: build() });
  expect(created.status).toBe(201);
  charId = created.body.page.id;
  // A pact caster for the pact-magic recovery
  const pact = await dm.post(`${base()}/characters`, { title: 'Tide Speaker', build: pactBuild() });
  expect(pact.status).toBe(201);
  pactId = pact.body.page.id;
  // A 2024-ruleset campaign (legacy content allowed) for the modern recovery table
  modernId = (await dm.post('/api/campaigns', { name: 'Modern', ruleset: '2024', crossEdition: true })).body.id;
  const modern = await dm.post(`/api/campaigns/${modernId}/characters`, { title: 'Modern Blade', build: build() });
  expect(modern.status).toBe(201);
  modernCharId = modern.body.page.id;
}, 60_000);
afterAll(() => fx.cleanup());

describe('the derived rest view on the sheet read (C3.4)', () => {
  it('derives the maxima from the build and the class data, with nothing spent', async () => {
    const sheet = (await gmSheet(charId))!;
    const rest = sheet.rest as {
      slots: { max: number[]; spent: number[] };
      pact: unknown;
      hitDice: { classUid: string; faces: number; max: number; spent: number }[];
      resources: { key: string; label: string; max: number; spent: number; short: string }[];
    };
    // A level-1 full caster: two 1st-level slots, no pact magic, one d10 hit die
    expect(rest.slots.max).toEqual([2]);
    expect(rest.slots.spent).toEqual([0]);
    expect(rest.pact).toBeNull();
    expect(rest.hitDice).toEqual([{ classUid: uid.bladeslinger, name: 'Bladeslinger', faces: 10, max: 1, spent: 0 }]);
    // The Rages column of the class table, read through the column association (never a class-name match)
    expect(rest.resources).toEqual([{ classUid: uid.bladeslinger, className: 'Bladeslinger', key: 'rage', label: 'Rage', max: 2, spent: 0, short: 'none' }]);
  });

  it('shows the pact pool of a pact caster and no slots of its own', async () => {
    const sheet = (await gmSheet(pactId))!;
    const rest = sheet.rest as { slots: { max: number[] }; pact: { max: number; slotLevel: number; spent: number } | null; resources: unknown[] };
    expect(rest.slots.max).toEqual([]);
    expect(rest.pact).toEqual({ max: 1, slotLevel: 1, spent: 0 });
    expect(rest.resources).toEqual([]);
  });

  it('reaches every player who may read the sheet, with no GM-only field in it', async () => {
    const res = await pat.get(sheetPath(charId));
    expect(res.status).toBe(200);
    expect(res.body.sheet.rest.slots.max).toEqual([2]);
    expect(JSON.stringify(res.body.sheet.rest)).not.toContain('gmNotes');
  });
});

describe('spends through the sheet update', () => {
  it('stores only what was spent, keeps the omitted fields, and rides the lighter history line', async () => {
    const before = (await gmSheet(charId))!.revision as number;
    const spent = await dm.patch(sheetPath(charId), {
      revision: before,
      rest: { slots: [1], hitDice: [{ classUid: uid.bladeslinger, spent: 1 }], resources: [{ classUid: uid.bladeslinger, key: 'rage', spent: 1 }] },
    });
    expect(spent.status).toBe(200);
    const rest = spent.body.sheet.rest as { slots: { spent: number[] }; hitDice: { spent: number }[]; resources: { spent: number }[] };
    expect(rest.slots.spent).toEqual([1]);
    expect(rest.hitDice[0]!.spent).toBe(1);
    expect(rest.resources[0]!.spent).toBe(1);
    // A partial input keeps the omitted fields (mergeSpent): the pact field is absent and changes nothing
    const partial = await dm.patch(sheetPath(charId), { revision: spent.body.sheet.revision, rest: { resources: [{ classUid: uid.bladeslinger, key: 'rage', spent: 2 }] } });
    expect(partial.status).toBe(200);
    expect(partial.body.sheet.rest.slots.spent).toEqual([1]);
    expect(partial.body.sheet.rest.resources[0]!.spent).toBe(2);
    // D24: spends take the lighter `character_tracking` line, not build revisions of their own
    const causes = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all().map((r) => r.cause);
    expect(causes.filter((c) => c === 'character_tracking').length).toBeGreaterThanOrEqual(1);
    expect(causes[causes.length - 1]).toBe('character_tracking');
  });

  it('refuses a spend beyond the derived maximum, an unknown class and a pool the character does not have', async () => {
    const revision = (await gmSheet(charId))!.revision as number;
    const tooMany = await dm.patch(sheetPath(charId), { revision, rest: { slots: [5] } });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain('exceeds the maximum');
    const tooMuchRage = await dm.patch(sheetPath(charId), { revision, rest: { resources: [{ classUid: uid.bladeslinger, key: 'rage', spent: 99 }] } });
    expect(tooMuchRage.status).toBe(400);
    const unknownClass = await dm.patch(sheetPath(charId), { revision, rest: { hitDice: [{ classUid: 'class:nope|tst', spent: 1 }] } });
    expect(unknownClass.status).toBe(400);
    const noPact = await dm.patch(sheetPath(charId), { revision, rest: { pact: 1 } });
    expect(noPact.status).toBe(400);
    expect(noPact.body.error).toContain('no pact-magic slots');
    // A resource the class does not carry (no Ki Points column on the Bladeslinger)
    const noKi = await dm.patch(sheetPath(charId), { revision, rest: { resources: [{ classUid: uid.bladeslinger, key: 'ki', spent: 1 }] } });
    expect(noKi.status).toBe(400);
    // Nothing was stored by the refused writes
    expect(((await gmSheet(charId))!.rest as { slots: { spent: number[] } }).slots.spent).toEqual([1]);
  });
});

describe('the rest route (2014 ruleset)', () => {
  it('recovers nothing on a short rest but the pact pool, and everything on a long rest', async () => {
    // The spends from the previous describe: slots [1], hit die 1, rage 2
    const before = (await gmSheet(charId))!;
    const short = await dm.post(restPath(charId), { type: 'short', revision: before.revision });
    expect(short.status).toBe(200);
    const shortRest = short.body.sheet.rest as { slots: { spent: number[] }; hitDice: { spent: number }[]; resources: { spent: number }[] };
    expect(shortRest.slots.spent).toEqual([1]); // non-pact slots never return on a short rest
    expect(shortRest.hitDice[0]!.spent).toBe(1); // hit dice are spent on a short rest, never regained
    expect(shortRest.resources[0]!.spent).toBe(2); // 2014 rage: no short-rest recovery
    const long = await dm.post(restPath(charId), { type: 'long', revision: short.body.sheet.revision });
    expect(long.status).toBe(200);
    const longRest = long.body.sheet.rest as { slots: { spent: number[] }; hitDice: { spent: number }[]; resources: { spent: number }[] };
    expect(longRest.slots.spent).toEqual([0]);
    expect(longRest.resources[0]!.spent).toBe(0);
    // 2014 long rest: up to half of the total hit dice, minimum 1 — the one spent die comes back
    expect(longRest.hitDice[0]!.spent).toBe(0);
    // The rest itself rode the lighter history line (D24)
    const causes = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, charId)).all().map((r) => r.cause);
    expect(causes[causes.length - 1]).toBe('character_tracking');
  });

  it('returns the pact slots on a short rest (both rulesets)', async () => {
    const spent = await dm.patch(sheetPath(pactId), { revision: (await gmSheet(pactId))!.revision, rest: { pact: 1 } });
    expect(spent.status).toBe(200);
    expect(spent.body.sheet.rest.pact.spent).toBe(1);
    const short = await dm.post(restPath(pactId), { type: 'short', revision: spent.body.sheet.revision });
    expect(short.status).toBe(200);
    expect(short.body.sheet.rest.pact.spent).toBe(0);
    expect(short.body.sheet.rest.pact.max).toBe(1);
  });

  it('answers a stale revision with 409 and the current sheet', async () => {
    const stale = await dm.post(restPath(charId), { type: 'long', revision: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.details.current.rest).toBeDefined();
  });

  it('lets only the GM, the co-DM and the owning player rest a character', async () => {
    const revision = (await gmSheet(charId))!.revision as number;
    expect((await sam.post(restPath(charId), { type: 'short', revision })).status).toBe(403);
    expect((await outsider.post(restPath(charId), { type: 'short', revision })).status).toBe(404);
    expect((await new TestClient(app).post(restPath(charId), { type: 'short', revision })).status).toBe(401);
    const owner = await pat.post(restPath(charId), { type: 'short', revision });
    expect(owner.status).toBe(200);
    expect((await codm.post(restPath(charId), { type: 'short', revision: owner.body.sheet.revision })).status).toBe(200);
  });

  it('refuses a rest on a page without a sheet and a malformed body', async () => {
    const page = await dm.post(`${base()}/pages`, { title: 'Plain', type: 'generic' });
    expect(page.status).toBe(201);
    expect((await dm.post(restPath(page.body.id), { type: 'short', revision: 1 })).status).toBe(400);
    expect((await dm.post(restPath(charId), { type: 'medium', revision: 1 })).status).toBe(400);
  });
});

describe('the rest route (2024 ruleset)', () => {
  it('recovers one rage on a short rest and all hit dice on a long rest', async () => {
    const sheet = (await gmSheet(modernCharId, modernId))!;
    expect(sheet.ruleset).toBe('2024');
    const rest = sheet.rest as { resources: { key: string; max: number; short: string }[] };
    expect(rest.resources).toEqual([{ classUid: uid.bladeslinger, className: 'Bladeslinger', key: 'rage', label: 'Rage', max: 2, spent: 0, short: 'single' }]);
    const spent = await dm.patch(`/api/campaigns/${modernId}/pages/${modernCharId}/sheet`, {
      revision: sheet.revision,
      rest: { resources: [{ classUid: uid.bladeslinger, key: 'rage', spent: 2 }], hitDice: [{ classUid: uid.bladeslinger, spent: 1 }] },
    });
    expect(spent.status).toBe(200);
    const short = await dm.post(`/api/campaigns/${modernId}/pages/${modernCharId}/rest`, { type: 'short', revision: spent.body.sheet.revision });
    expect(short.status).toBe(200);
    expect(short.body.sheet.rest.resources[0].spent).toBe(1); // 2024 rage: one use returns on a short rest
    expect(short.body.sheet.rest.hitDice[0].spent).toBe(1);
    const long = await dm.post(`/api/campaigns/${modernId}/pages/${modernCharId}/rest`, { type: 'long', revision: short.body.sheet.revision });
    expect(long.status).toBe(200);
    expect(long.body.sheet.rest.resources[0].spent).toBe(0);
    expect(long.body.sheet.rest.hitDice[0].spent).toBe(0); // 2024: all spent hit dice return
  });
});

describe('the long-rest re-prepare (1.6.2, D37/D38)', () => {
  it('stores a wholesale prepared list with the long rest in one transaction', async () => {
    // Spend a slot first, so the recovery is observable in the same answer.
    const before = (await gmSheet(charId))!;
    const spent = await dm.patch(sheetPath(charId), { revision: before.revision, rest: { slots: [1] } });
    expect(spent.status).toBe(200);
    expect(spent.body.sheet.rest.slots.spent).toEqual([1]);
    const res = await dm.post(restPath(charId), { type: 'long', revision: spent.body.sheet.revision, prepared: [uid.spell.riverLance] });
    expect(res.status).toBe(200);
    expect(res.body.sheet.rest.slots.spent).toEqual([0]); // the recovery rode along
    expect(res.body.sheet.revision).toBe(spent.body.sheet.revision + 1); // one revision for rest + re-prepare
    expect((res.body.sheet.build as { spells: { prepared: string[] } }).spells.prepared).toEqual([uid.spell.riverLance]);
    // The derived snapshot re-validated: the list changed and the honest gap rides (D11 warn-only).
    const derived = JSON.stringify(res.body.sheet.derived);
    expect(derived).toContain('River Lance');
    expect(derived).not.toContain('Sudden Flare');
    const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-prepared-missing')).toBe(true);
    // And it persisted.
    const stored = (await gmSheet(charId))!;
    expect((stored.build as { spells: { prepared: string[] } }).spells.prepared).toEqual([uid.spell.riverLance]);
  });

  it('saves an over-count list with the warning riding (D11)', async () => {
    const revision = (await gmSheet(charId))!.revision as number;
    const res = await dm.post(restPath(charId), {
      type: 'long',
      revision,
      prepared: [uid.spell.riverLance, uid.spell.flare, uid.spell.deepSigil],
    });
    expect(res.status).toBe(200);
    expect((res.body.sheet.build as { spells: { prepared: string[] } }).spells.prepared).toHaveLength(3);
    const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-prepared-over')).toBe(true);
  });

  it('refuses a short rest with a prepared list, a stale revision, an unknown uid, and casters that never re-prepare', async () => {
    const revision = (await gmSheet(charId))!.revision as number;
    // A short rest never changes spell lists.
    expect((await dm.post(restPath(charId), { type: 'short', revision, prepared: [uid.spell.riverLance] })).status).toBe(400);
    // A stale revision stays the 409 with the current sheet, prepared or not.
    const stale = await dm.post(restPath(charId), { type: 'long', revision: 1, prepared: [uid.spell.riverLance] });
    expect(stale.status).toBe(409);
    expect(stale.body.details.current.rest).toBeDefined();
    // An unknown spell uid is a technical error, not a warning.
    expect((await dm.post(restPath(charId), { type: 'long', revision, prepared: ['spell:nope|tst'] })).status).toBe(400);
    // The pact caster changes its prepared list only at level-up.
    const pactRevision = (await gmSheet(pactId))!.revision as number;
    expect((await dm.post(restPath(pactId), { type: 'long', revision: pactRevision, prepared: [uid.spell.emberMark] })).status).toBe(400);
    // The 2024 ruleset leaves the timing to the class data; this class carries none, so no re-prepare.
    const modernRevision = (await gmSheet(modernCharId, modernId))!.revision as number;
    expect(
      (await dm.post(`/api/campaigns/${modernId}/pages/${modernCharId}/rest`, { type: 'long', revision: modernRevision, prepared: [uid.spell.riverLance] })).status,
    ).toBe(400);
  });

  it('allows a mixed-timing multiclass re-prepare with the standing warning riding (D38)', async () => {
    const mixed = await dm.post(`${base()}/characters`, {
      title: 'Mixed Timing',
      build: build({
        classes: [
          { classUid: uid.bladeslinger, level: 1, order: 0 },
          { classUid: uid.tidecaller, level: 1, order: 1 },
        ],
      }),
    });
    expect(mixed.status).toBe(201);
    const mixedId = mixed.body.page.id as string;
    // The standing marker rides the sheet from creation.
    const created = (mixed.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(created.some((w) => w.code === 'spell-timing-mixed')).toBe(true);
    const res = await dm.post(restPath(mixedId), {
      type: 'long',
      revision: mixed.body.sheet.revision,
      prepared: [uid.spell.riverLance, uid.spell.flare, uid.spell.emberMark],
    });
    expect(res.status).toBe(200);
    expect((res.body.sheet.build as { spells: { prepared: string[] } }).spells.prepared).toEqual([
      uid.spell.riverLance,
      uid.spell.flare,
      uid.spell.emberMark,
    ]);
    const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-timing-mixed')).toBe(true);
  });

  it('keeps the write permission: the owning player may re-prepare, others may not', async () => {
    const revision = (await gmSheet(charId))!.revision as number;
    expect((await sam.post(restPath(charId), { type: 'long', revision, prepared: [uid.spell.riverLance] })).status).toBe(403);
    expect((await outsider.post(restPath(charId), { type: 'long', revision, prepared: [uid.spell.riverLance] })).status).toBe(404);
    const owner = await pat.post(restPath(charId), { type: 'long', revision, prepared: [uid.spell.riverLance, uid.spell.flare] });
    expect(owner.status).toBe(200);
    expect((owner.body.sheet.build as { spells: { prepared: string[] } }).spells.prepared).toEqual([uid.spell.riverLance, uid.spell.flare]);
  });

  it('answers the gate from the fresh derivation when the stored snapshot carries a legacy spellcasting shape', async () => {
    // A sheet stored before the spellcasting align fix carries derived.spellcasting as a plain array (the web
    // tolerates both shapes and offers the re-prepare); the gate must answer from the fresh derivation, not
    // read the stored shape and refuse (Code Reviewer finding, fixed 2026-12-22).
    const created = await dm.post(`${base()}/characters`, { title: 'Legacy Shape', build: build() });
    expect(created.status).toBe(201);
    const legacyId = created.body.page.id as string;
    const row = fx.db.select().from(characterSheets).where(eq(characterSheets.pageId, legacyId)).all()[0]!;
    const stored = row.derived as Record<string, unknown>;
    const view = stored['spellcasting'] as { classes: unknown[] };
    stored['spellcasting'] = view.classes; // the pre-align-fix plain-array shape, rows intact
    fx.db.update(characterSheets).set({ derived: stored }).where(eq(characterSheets.pageId, legacyId)).run();
    const res = await dm.post(restPath(legacyId), { type: 'long', revision: created.body.sheet.revision as number, prepared: [uid.spell.riverLance] });
    expect(res.status).toBe(200);
    expect((res.body.sheet.build as { spells: { prepared: string[] } }).spells.prepared).toEqual([uid.spell.riverLance]);
    // The write re-derives and stores the current snapshot shape.
    const after = fx.db.select().from(characterSheets).where(eq(characterSheets.pageId, legacyId)).all()[0]!;
    expect(Array.isArray((after.derived as Record<string, unknown>)['spellcasting'])).toBe(false);
  });
});

describe('the per-class re-prepare on the rest route (1.6.3, D41)', () => {
  const makeCaster = async (title: string, overrides: Record<string, unknown> = {}) =>
    (await dm.post(`${base()}/characters`, { title, build: build(), ...overrides })).body as { page: { id: string }; sheet: { revision: number } };

  it('stores per-class lists with the long rest in one transaction and clears the legacy flat key', async () => {
    const { page } = await makeCaster('PerClass Rest');
    const before = (await gmSheet(page.id))!;
    const spent = await dm.patch(sheetPath(page.id), { revision: before.revision, rest: { slots: [1] } });
    expect(spent.status).toBe(200);
    const res = await dm.post(restPath(page.id), {
      type: 'long',
      revision: spent.body.sheet.revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] },
    });
    expect(res.status).toBe(200);
    expect(res.body.sheet.rest.slots.spent).toEqual([0]); // the recovery rode along
    expect(res.body.sheet.revision).toBe(spent.body.sheet.revision + 1); // one revision for rest + re-prepare
    const spells = (res.body.sheet.build as { spells: { prepared?: string[]; preparedByClass?: Record<string, string[]> } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance] });
    expect(spells.prepared).toBeUndefined(); // the legacy flat key is cleared (healed, not warned)
    const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-prepared-missing')).toBe(true); // 1 of 2 — warn-only rides
    expect(warnings.some((w) => w.code === 'spell-prepared-legacy-map')).toBe(false);
    const stored = (await gmSheet(page.id))!;
    expect((stored.build as { spells: { preparedByClass?: unknown } }).spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance] });
  });

  it('refuses a short rest with per-class lists, both shapes at once, an empty map, and a flat list on a map build', async () => {
    const { page } = await makeCaster('PerClass Refusals');
    const revision = (await gmSheet(page.id))!.revision as number;
    expect((await dm.post(restPath(page.id), { type: 'short', revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).status).toBe(400);
    expect(
      (await dm.post(restPath(page.id), { type: 'long', revision, prepared: [uid.spell.riverLance], preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).status,
    ).toBe(400);
    // An empty map is refused honestly (not silently ignored), like the standalone route's schema bound.
    expect((await dm.post(restPath(page.id), { type: 'long', revision, preparedByClass: {} })).status).toBe(400);
    // Once the build stores per-class lists, the legacy flat input is refused honestly (not a silent no-op).
    const mapped = await dm.post(restPath(page.id), { type: 'long', revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] } });
    expect(mapped.status).toBe(200);
    const flat = await dm.post(restPath(page.id), { type: 'long', revision: mapped.body.sheet.revision, prepared: [uid.spell.riverLance] });
    expect(flat.status).toBe(400);
    expect(flat.body.error).toContain('per-class');
  });

  it('refuses a class that never re-prepares, a class the build does not have, an unknown uid, and a stale revision', async () => {
    const { page } = await makeCaster('PerClass Gate');
    const revision = (await gmSheet(page.id))!.revision as number;
    const pact = await dm.post(`${base()}/characters`, { title: 'PerClass Pact', build: pactBuild() });
    const pactRevision = (await gmSheet(pact.body.page.id))!.revision as number;
    // The pact caster changes its prepared list only at level-up.
    expect((await dm.post(restPath(pact.body.page.id), { type: 'long', revision: pactRevision, preparedByClass: { [uid.tidecaller]: [uid.spell.emberMark] } })).status).toBe(400);
    // A class the build does not have.
    expect((await dm.post(restPath(page.id), { type: 'long', revision, preparedByClass: { [uid.tidecaller]: [uid.spell.emberMark] } })).status).toBe(400);
    // An unknown spell uid is a technical error, not a warning.
    expect((await dm.post(restPath(page.id), { type: 'long', revision, preparedByClass: { [uid.bladeslinger]: ['spell:nope|tst'] } })).status).toBe(400);
    // A stale revision stays the 409 with the current sheet (999 is never current).
    const stale = await dm.post(restPath(page.id), { type: 'long', revision: 999, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } });
    expect(stale.status).toBe(409);
    expect(stale.body.details.current.rest).toBeDefined();
  });

  it('saves an over-count per-class list with the warning riding (D11)', async () => {
    const { page } = await makeCaster('PerClass Over');
    const revision = (await gmSheet(page.id))!.revision as number;
    const res = await dm.post(restPath(page.id), {
      type: 'long',
      revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare, uid.spell.deepSigil] },
    });
    expect(res.status).toBe(200);
    const warnings = (res.body.sheet.derived as { warnings: { code: string; field?: string }[] }).warnings;
    const over = warnings.find((w) => w.code === 'spell-prepared-over');
    expect(over).toBeDefined();
    expect(over!.field).toBe(`spells.preparedByClass.${uid.bladeslinger}`);
  });

  it('keeps the write permission on the per-class path', async () => {
    const { page } = await makeCaster('PerClass Permission', { playerUserId: patId });
    const revision = (await gmSheet(page.id))!.revision as number;
    const body = { type: 'long', revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } };
    expect((await sam.post(restPath(page.id), body)).status).toBe(403);
    expect((await outsider.post(restPath(page.id), body)).status).toBe(404);
    expect((await pat.post(restPath(page.id), body)).status).toBe(200);
  });
});

describe('the standalone re-prepare route (1.6.3, D41/OD3)', () => {
  const repreparePath = (id: string) => `${base()}/pages/${id}/reprepare`;

  it('replaces the per-class lists in one transaction, with no rest taken', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Standalone', build: build() });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    const before = (await gmSheet(id))!;
    // Spend a slot first: the standalone route must NOT recover it (no rest is taken).
    const spent = await dm.patch(sheetPath(id), { revision: before.revision, rest: { slots: [1] } });
    expect(spent.status).toBe(200);
    const res = await dm.post(repreparePath(id), { revision: spent.body.sheet.revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.flare] } });
    expect(res.status).toBe(200);
    expect(res.body.sheet.rest.slots.spent).toEqual([1]); // untouched — no rest rode along
    expect(res.body.sheet.revision).toBe(spent.body.sheet.revision + 1); // one revision
    const spells = (res.body.sheet.build as { spells: { prepared?: string[]; preparedByClass?: Record<string, string[]> } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.flare] });
    expect(spells.prepared).toBeUndefined(); // the legacy flat key is cleared
    // The history line is the build-write cause, not the lighter tracking line.
    const causes = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, id)).all().map((r) => r.cause);
    expect(causes[causes.length - 1]).toBe('character');
  });

  it('enforces the per-class gate, the input bounds, the stale check and the permission matrix', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Standalone Gate', build: build(), playerUserId: patId });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    const revision = (await gmSheet(id))!.revision as number;
    // The pact caster's list changes only at level-up.
    const pact = await dm.post(`${base()}/characters`, { title: 'Standalone Pact', build: pactBuild() });
    const pactRevision = (await gmSheet(pact.body.page.id))!.revision as number;
    expect((await dm.post(repreparePath(pact.body.page.id), { revision: pactRevision, preparedByClass: { [uid.tidecaller]: [uid.spell.emberMark] } })).status).toBe(400);
    // A class the build does not have; an empty input (the schema bounds it); a stale revision.
    expect((await dm.post(repreparePath(id), { revision, preparedByClass: { [uid.tidecaller]: [uid.spell.emberMark] } })).status).toBe(400);
    expect((await dm.post(repreparePath(id), { revision, preparedByClass: {} })).status).toBe(400);
    // The legacy flat key is declared in the schema so it is seen, never silently stripped: a flat-only
    // send is refused (preparedByClass is required on this route), and both shapes at once are refused
    // honestly exactly as the rest route refuses them.
    expect((await dm.post(repreparePath(id), { revision, prepared: [uid.spell.riverLance] })).status).toBe(400);
    expect((await dm.post(repreparePath(id), { revision, prepared: [uid.spell.riverLance], preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).status).toBe(400);
    expect((await dm.post(repreparePath(id), { revision: 999, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).status).toBe(409);
    // Permission: the owning player may, another player and an outsider may not.
    const body = { revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } };
    expect((await sam.post(repreparePath(id), body)).status).toBe(403);
    expect((await outsider.post(repreparePath(id), body)).status).toBe(404);
    expect((await pat.post(repreparePath(id), body)).status).toBe(200);
  });

  it('keeps a both-present build write honest through the sheet update (stored as-sent, the warning rides)', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Standalone Both', build: build() });
    const id = created.body.page.id as string;
    const before = (await gmSheet(id))!;
    const currentBuild = before.build as Record<string, unknown>;
    // The pre-C8.4 web editor round-trips the whole stored build and edits the flat list. The build
    // route stores what was sent — map and flat side by side — and the validator's both-present
    // warning rides (D11): no silent discard of the client's own input. The per-class write paths
    // (this route, the rest, level-up) are what heal the state, materialising before they clear.
    const res = await dm.patch(sheetPath(id), {
      revision: before.revision,
      build: {
        ...currentBuild,
        spells: {
          ...(currentBuild['spells'] as Record<string, unknown>),
          prepared: [uid.spell.flare],
          preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] },
        },
      },
    });
    expect(res.status).toBe(200);
    const spells = (res.body.sheet.build as { spells: { prepared?: string[]; preparedByClass?: unknown } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance] });
    expect(spells.prepared).toEqual([uid.spell.flare]); // kept as-sent, never deleted pre-validation
    const warnings = (res.body.sheet.derived as { warnings: { code: string; message: string }[] }).warnings;
    const both = warnings.find((w) => w.code === 'spell-prepared-legacy-map');
    expect(both).toBeDefined();
    expect(both!.message).toContain('the per-class lists win');
  });
});

describe('the per-class re-prepare on a multiclass character (1.6.3, D41 merge semantics)', () => {
  const repreparePath = (id: string) => `${base()}/pages/${id}/reprepare`;

  it('materialises a legacy flat multiclass list before applying sent keys, with the warning riding', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Multi Legacy', build: multiBuild() });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    const revision = (await gmSheet(id))!.revision as number;
    // The stored flat list reads as the FIRST prepared caster's (Bladeslinger) with the warning riding.
    const res = await dm.post(restPath(id), { type: 'long', revision, preparedByClass: { [uid.riverwarden]: [uid.spell.tidalWard] } });
    expect(res.status).toBe(200);
    const spells = (res.body.sheet.build as { spells: { prepared?: string[]; preparedByClass?: Record<string, string[]> } }).spells;
    // Nothing deleted unread: the flat list was copied into Bladeslinger's own list first, and the
    // sent key landed wholesale on Riverwarden.
    expect(spells.preparedByClass).toEqual({
      [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare],
      [uid.riverwarden]: [uid.spell.tidalWard],
    });
    expect(spells.prepared).toBeUndefined(); // cleared only because its content was just copied
    const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-prepared-legacy-map')).toBe(true); // the multiclass materialisation rides
  });

  it('merges per key: classes not sent keep their lists, and an empty list clears only its own class', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Multi Merge', build: multiBuild() });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    const revision = (await gmSheet(id))!.revision as number;
    const first = await dm.post(repreparePath(id), {
      revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance], [uid.riverwarden]: [uid.spell.tidalWard] },
    });
    expect(first.status).toBe(200);
    // Send only Riverwarden's key (emptied): Bladeslinger's stored list survives — the documented contract.
    const second = await dm.post(repreparePath(id), { revision: first.body.sheet.revision, preparedByClass: { [uid.riverwarden]: [] } });
    expect(second.status).toBe(200);
    const spells = (second.body.sheet.build as { spells: { preparedByClass?: Record<string, string[]> } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance], [uid.riverwarden]: [] });
  });

  it('never deletes a flat list stored beside a map on the per-class path (the both-present warning rides)', async () => {
    const created = await dm.post(`${base()}/characters`, { title: 'Multi Coexisting', build: build() });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    const revision = (await gmSheet(id))!.revision as number;
    const first = await dm.post(repreparePath(id), { revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } });
    expect(first.status).toBe(200);
    // A build write stores a flat list beside the map (as-sent, warned — the pre-C8.4 web editor shape).
    const before = first.body.sheet as { revision: number; build: Record<string, unknown> };
    const patched = await dm.patch(sheetPath(id), {
      revision: before.revision,
      build: { ...before.build, spells: { ...(before.build['spells'] as Record<string, unknown>), prepared: [uid.spell.flare] } },
    });
    expect(patched.status).toBe(200);
    // The per-class write keeps the coexisting flat list: never deleted unread; the warning rides.
    const second = await dm.post(repreparePath(id), {
      revision: patched.body.sheet.revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] },
    });
    expect(second.status).toBe(200);
    const spells = (second.body.sheet.build as { spells: { prepared?: string[]; preparedByClass?: Record<string, string[]> } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] });
    expect(spells.prepared).toEqual([uid.spell.flare]); // kept, not deleted unread
    const warnings = (second.body.sheet.derived as { warnings: { code: string; message: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-prepared-legacy-map' && w.message.includes('the per-class lists win'))).toBe(true);
  });
});

describe('the 2014 cantrip replacement routes (1.6.3, C8.5, D42 as amended by D45–D47)', () => {
  /** A level-1 Longform (the surveyed long-rest trigger at 3) / Verselist (the D47 versatility at 4). */
  const longformBuild = () =>
    build({
      baseAbilities: { str: 8, dex: 14, con: 15, int: 16, wis: 10, cha: 8 },
      classes: [{ classUid: uid.longform, level: 1 }],
      spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [], prepared: [] },
    });
  const verselistBuild = () =>
    build({
      baseAbilities: { str: 8, dex: 14, con: 15, int: 10, wis: 12, cha: 16 },
      classes: [{ classUid: uid.verselist, level: 1 }],
      spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [uid.spell.riverLance, uid.spell.flare], prepared: [] },
    });

  /** Creates the character and levels it to `targetLevel` through the level-up route. */
  const createLeveled = async (title: string, classUid: string, makeBuild: () => Record<string, unknown>, targetLevel: number): Promise<string> => {
    const created = await dm.post(`${base()}/characters`, { title, build: makeBuild() });
    expect(created.status).toBe(201);
    const id = created.body.page.id as string;
    let revision = (await gmSheet(id))!.revision as number;
    for (let level = 2; level <= targetLevel; level++) {
      const applied = await dm.post(`${base()}/pages/${id}/level-up`, { revision, choices: { classUid, hp: { method: 'average' } } });
      expect(applied.status).toBe(200);
      revision = applied.body.sheet.revision as number;
    }
    return id;
  };

  it('the long rest stores a wholesale cantrips list with the D46 warning riding (D45)', async () => {
    const id = await createLeveled('Longform Adept', uid.longform, longformBuild, 3);
    const revision = (await gmSheet(id))!.revision as number;
    const res = await dm.post(restPath(id), { type: 'long', revision, cantrips: [uid.spell.spark, uid.spell.mistVeil] });
    expect(res.status).toBe(200);
    expect((res.body.sheet.build as { spells: { cantrips: string[] } }).spells.cantrips).toEqual([uid.spell.spark, uid.spell.mistVeil]);
    const warnings = (res.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
    // Persisted.
    const stored = (await gmSheet(id))!;
    expect((stored.build as { spells: { cantrips: string[] } }).spells.cantrips).toEqual([uid.spell.spark, uid.spell.mistVeil]);
  });

  it('the long-rest cantrip write refuses a short rest, a class below the feature, a non-granting class, 2024, and a stale revision', async () => {
    const id = await createLeveled('Longform Initiate', uid.longform, longformBuild, 2); // below the feature's level 3
    const revision = (await gmSheet(id))!.revision as number;
    // A short rest never changes spell lists.
    expect((await dm.post(restPath(id), { type: 'short', revision, cantrips: [uid.spell.gust] })).status).toBe(400);
    // Level 2 is below the feature's level 3.
    expect((await dm.post(restPath(id), { type: 'long', revision, cantrips: [uid.spell.gust] })).status).toBe(400);
    // The party's Bladeslinger carries no surveyed feature.
    const charRevision = (await gmSheet(charId))!.revision as number;
    expect((await dm.post(restPath(charId), { type: 'long', revision: charRevision, cantrips: [uid.spell.gust] })).status).toBe(400);
    // The 2024 ruleset does not model the rule.
    const modernRevision = (await gmSheet(modernCharId, modernId))!.revision as number;
    expect(
      (await dm.post(`/api/campaigns/${modernId}/pages/${modernCharId}/rest`, { type: 'long', revision: modernRevision, cantrips: [uid.spell.gust] })).status,
    ).toBe(400);
    // A stale revision stays the 409 with the current sheet.
    const stale = await dm.post(restPath(id), { type: 'long', revision: 1, cantrips: [uid.spell.gust] });
    expect(stale.status).toBe(409);
    expect(stale.body.details.current).toBeDefined();
  });

  it('the level-up route applies the cantrip swap at an ASI level and refuses it elsewhere', async () => {
    const id = await createLeveled('Verselist Adept', uid.verselist, verselistBuild, 3);
    // The preview offers the swap at 3 → 4 (an ASI level at the feature's level).
    const plan = await dm.post(`${base()}/pages/${id}/level-up/preview`, { classUid: uid.verselist });
    expect(plan.status).toBe(200);
    expect(plan.body.plan.spellChoice.cantripReplace).toBe(true);
    expect(plan.body.plan.spellChoice.cantripReplaceKnownAlternative).toBe(true);
    // The apply stores the swapped list with the D46 warning riding.
    const revision = (await gmSheet(id))!.revision as number;
    const applied = await dm.post(`${base()}/pages/${id}/level-up`, {
      revision,
      choices: { classUid: uid.verselist, hp: { method: 'average' }, spellsCantripsRemove: [uid.spell.gust], cantrips: [uid.spell.mistVeil] },
    });
    expect(applied.status).toBe(200);
    expect((applied.body.sheet.build as { spells: { cantrips: string[] } }).spells.cantrips).toEqual([uid.spell.spark, uid.spell.mistVeil]);
    const warnings = (applied.body.sheet.derived as { warnings: { code: string }[] }).warnings;
    expect(warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
    // The next level (4 → 5) is not an ASI level: the same write is refused.
    const nextRevision = applied.body.sheet.revision as number;
    const refused = await dm.post(`${base()}/pages/${id}/level-up`, {
      revision: nextRevision,
      choices: { classUid: uid.verselist, hp: { method: 'average' }, spellsCantripsRemove: [uid.spell.spark] },
    });
    expect(refused.status).toBe(400);
  });

  it('a combined rest write (prepared lists + cantrips) is refused honestly (review round)', async () => {
    const id = await createLeveled('Longform Combine', uid.longform, longformBuild, 3);
    const revision = (await gmSheet(id))!.revision as number;
    // Both spell-list concerns in one POST: refused before either leg runs, nothing persisted.
    const combined = await dm.post(restPath(id), {
      type: 'long',
      revision,
      preparedByClass: { [uid.longform]: [uid.spell.riverLance] },
      cantrips: [uid.spell.spark, uid.spell.mistVeil],
    });
    expect(combined.status).toBe(400);
    expect(JSON.stringify(combined.body)).toContain('not both');
    // The flat prepared leg combined with cantrips is refused the same way.
    const combinedFlat = await dm.post(restPath(id), { type: 'long', revision, prepared: [uid.spell.riverLance], cantrips: [uid.spell.gust] });
    expect(combinedFlat.status).toBe(400);
    // Nothing was written: the stored build is untouched.
    const stored = (await gmSheet(id))!;
    expect((stored.build as { spells: { cantrips: string[] } }).spells.cantrips).toEqual([uid.spell.gust, uid.spell.spark]);
    // Two sequential rests express the intent: the cantrip swap alone still lands.
    const swap = await dm.post(restPath(id), { type: 'long', revision, cantrips: [uid.spell.spark, uid.spell.mistVeil] });
    expect(swap.status).toBe(200);
  });
});
