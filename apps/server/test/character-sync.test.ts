/**
 * Task C2.3 — the rest of the app in step with the character sheet (PROJECT.md §6c, docs/design/character-sheet.md
 * §2, §4, §5): every consumer flows through a sheet-backed AND a legacy character; the chosen starting equipment
 * and gold go into the inventory at creation (one source); campaign export/import carries the sheet row with its
 * character (export then import gives an identical sheet, level-up log and tracking state included); ownership
 * transfer keeps the sheet with the page and degrades tracking permission to GM-only until the character is
 * reassigned; the "edited by the tracker and the sheet at once" case is defined (disjoint facet fields, the sheet's
 * write-through merges over the live facet) and tested; and the `players_can_create_characters` switch is wired as
 * a GM-only campaign setting. The synthetic dataset is the C1.3 engine's (`characterFiles` in helpers).
 */
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CharacterBuild } from '@cn/fivetools';
import { characterSheets, pageRevisions } from '../src/db/schema';
import { EQUIPMENT_UNRESOLVED_MARKER } from '../src/services/characters';
import { uid } from '../../../packages/fivetools/test/fixtures/character-engine';
import { createFixture, createSignedInApp, characterFiles, HOMEBREW_WARMUP_TIMEOUT, warmHomebrewValidator, TestClient, type Fixture, type TestApp } from './helpers';

let fx: Fixture;
let app: TestApp;
let services: Awaited<ReturnType<typeof createSignedInApp>>['services'];
let dm: TestClient;
let dmId: string;
let patId: string;
let sam: TestClient;
let samId: string;
let campaignId: string;
let wrenId: string; // sheet-backed, its player's
let alderId: string; // sheet-backed, unassigned, created over the gold path
let bramId: string; // legacy (facet only), sam's
const base = () => `/api/campaigns/${campaignId}`;
const sheetPath = (id: string) => `${base()}/pages/${id}/sheet`;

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

/** The sheet DTO as the DM sees it. */
const gmSheet = async (id: string) => ((await dm.get(sheetPath(id))).body as { sheet: Record<string, unknown> | null }).sheet;
const gmPage = async (id: string) => (await dm.get(`${base()}/pages/${id}`)).body as { revision: number; facet: Record<string, unknown> };
const sheetRev = async (id: string) => Number((await gmSheet(id))!['revision']);
const inventory = async () => (await dm.get(`${base()}/inventory`)).body as { items: { ownerPageId: string; itemUid: string | null; name: string; quantity: number; notes: string }[]; coins: Record<string, Record<string, number>>; owners: { pageId: string | null }[] };

async function joinCampaign(cid: string, username: string, role: 'player' | 'codm' = 'player'): Promise<{ client: TestClient; userId: string }> {
  const invite = await dm.post(`/api/campaigns/${cid}/invites`, { role });
  expect(invite.status).toBe(201);
  const client = new TestClient(app);
  const res = await client.post('/api/auth/register', { token: invite.body.token, username, displayName: username, password: 'a long enough password' });
  expect(res.status).toBe(201);
  return { client, userId: (await client.get('/api/auth/me')).body.user.id };
}

/** The campaign export zip's bytes, as the transfer route returns them (a binary body: ask the app directly). */
const exportZip = async (cid = campaignId) =>
  new Uint8Array(
    await (
      await app.request(`http://localhost/api/campaigns/${cid}/export`, { headers: { cookie: dm.cookie, origin: 'http://localhost', host: 'localhost' } })
    ).arrayBuffer(),
  );

/** Imports an export zip as the DM (multipart, like the transfer route takes it). */
async function importZip(bytes: Uint8Array) {
  const form = new FormData();
  form.append('file', new File([bytes], 'campaign.zip', { type: 'application/zip' }));
  const res = await app.request('http://localhost/api/campaigns/import', { method: 'POST', headers: { cookie: dm.cookie, origin: 'http://localhost', host: 'localhost' }, body: form });
  return { status: res.status, body: (await res.json()) as { campaignId: string; warnings: string[] } };
}

beforeAll(async () => {
  fx = await createFixture({ extraFiles: characterFiles });
  ({ app, services, client: dm } = await createSignedInApp(fx));
  warmHomebrewValidator();
  dmId = (await dm.get('/api/auth/me')).body.user.id;
  campaignId = (await dm.post('/api/campaigns', { name: 'In Step', ruleset: '2014' })).body.id;
  const pat = await joinCampaign(campaignId, 'pat');
  patId = pat.userId;
  ({ client: sam, userId: samId } = await joinCampaign(campaignId, 'sam'));

  // The party: a sheet-backed character (chosen starting equipment), one created over the gold path, and a legacy one
  wrenId = (await dm.post(`${base()}/characters`, { title: 'Wren', playerUserId: pat.userId, build: build(), gmNotes: GM_NOTES })).body.page.id;
  alderId = (await dm.post(`${base()}/characters`, { title: 'Alder', build: build({ equipment: [], equipmentChoice: { gold: 40 } }) })).body.page.id;
  bramId = (
    await dm.post(`${base()}/pages`, {
      type: 'pc',
      title: 'Bram',
      facet: { playerUserId: samId, classes: [{ classUid: uid.bladeslinger, level: 3 }], hpMax: 28, hpCurrent: 20, hpTemp: 5, inspiration: true, ac: 15, abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 } },
    })
  ).body.id;
}, HOMEBREW_WARMUP_TIMEOUT);
afterAll(() => fx.cleanup());

describe('starting equipment and gold: the inventory is the one source', () => {
  it('grants the chosen equipment and gold into the inventory at creation, through the loot structures', async () => {
    const inv = await inventory();
    expect(inv.items.find((i) => i.ownerPageId === wrenId)).toMatchObject({ itemUid: uid.item.shortblade, name: 'Shortblade', quantity: 1, identified: true });
    expect(inv.coins[alderId]).toEqual({ cp: 0, sp: 0, ep: 0, gp: 40, pp: 0 });
    expect(inv.coins[wrenId]).toBeUndefined(); // equipment chosen, not gold
    expect(inv.owners.map((o) => o.pageId)).toEqual(expect.arrayContaining([null, wrenId, alderId, bramId]));
  });

  it('grants nothing on a re-save and only new entries on a build edit (no second source can drift)', async () => {
    const before = (await inventory()).items.filter((i) => i.ownerPageId === wrenId);
    const resaved = await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), build: build() });
    expect(resaved.status).toBe(200);
    expect((await inventory()).items.filter((i) => i.ownerPageId === wrenId)).toEqual(before); // the same build grants nothing twice
    // A build edit that adds a choice grants exactly the new entry
    const edited = await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), build: build({ equipment: [{ uid: uid.item.shortblade }, { uid: uid.item.pouch, count: 2 }] }) });
    expect(edited.status).toBe(200);
    expect((await inventory()).items.filter((i) => i.ownerPageId === wrenId).map((i) => [i.name, i.quantity])).toEqual([['Pouch', 2], ['Shortblade', 1]]);
  });

  it('marks, never throws, when a granted item uid does not resolve in the data', async () => {
    // Defensive by design: the validator refuses unknown uids, so the routes cannot reach it — drive the grant directly
    services.characters.grantEquipment(campaignId, wrenId, { equipment: [{ uid: 'item:lost relic|tst', count: 2 }] } as unknown as CharacterBuild);
    const item = (await inventory()).items.find((i) => i.ownerPageId === wrenId && i.itemUid === 'item:lost relic|tst');
    expect(item).toMatchObject({ name: 'Item', quantity: 2, notes: EQUIPMENT_UNRESOLVED_MARKER });
    expect(await gmSheet(wrenId)).toBeDefined(); // the sheet is untouched by the marker
  });

  it('never deletes on a removed choice, and re-adding it grants nothing while the character holds it', async () => {
    const withPouch = (await inventory()).items.filter((i) => i.ownerPageId === wrenId);
    // The choice goes; the item stays (the inventory is the source)
    const removed = await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), build: build({ equipment: [{ uid: uid.item.shortblade }] }) });
    expect(removed.status).toBe(200);
    expect((await inventory()).items.filter((i) => i.ownerPageId === wrenId)).toEqual(withPouch);
    // The choice comes back; nothing is granted again while the Pouch is held
    const readded = await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), build: build({ equipment: [{ uid: uid.item.shortblade }, { uid: uid.item.pouch, count: 2 }] }) });
    expect(readded.status).toBe(200);
    expect((await inventory()).items.filter((i) => i.ownerPageId === wrenId)).toEqual(withPouch);
    // A count change on an existing key grants nothing either
    const recounted = await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), build: build({ equipment: [{ uid: uid.item.shortblade }, { uid: uid.item.pouch, count: 5 }] }) });
    expect(recounted.status).toBe(200);
    expect((await inventory()).items.filter((i) => i.ownerPageId === wrenId)).toEqual(withPouch);
  });
});

describe('the party view, encounter difficulty and the tracker read the facets (sheet-backed and legacy alike)', () => {
  let encounterId: string;
  let trackerId: string;

  it('feeds party members and levels from the facet write-through, exactly as before', async () => {
    // The tracker's "current HP" read: the facet, which the sheet wrote through at creation
    const facet = await dm.patch(`${base()}/pages/${wrenId}`, { revision: (await gmPage(wrenId)).revision, facet: { hpCurrent: 7 } });
    expect(facet.status).toBe(200);
    const enc = await dm.post(`${base()}/encounters`, { name: 'Ford', creatures: [{ id: 'a', kind: 'monster', uid: 'monster:gloomling|tst', count: 1 }] });
    expect(enc.status).toBe(201);
    encounterId = enc.body.id;
    const members = enc.body.partyMembers as { pageId: string; name: string; level: number; hpMax: number | null; ac: number | null; initBonus: number }[];
    expect(members.find((m) => m.pageId === wrenId)).toMatchObject({ name: 'Wren', level: 1, ac: 12, initBonus: 2 }); // the write-through's AC (10 + dex) // level from the write-through's classes, initiative from abilities.dex
    expect(members.find((m) => m.pageId === bramId)).toMatchObject({ level: 3, hpMax: 28, ac: 15, initBonus: 2 }); // the legacy character: its facet, unchanged
    expect(enc.body.partyLevels).toEqual(expect.arrayContaining([1, 3]));
  });

  it('starts the party from the facets: current HP, AC, initiative bonus — both kinds of character', async () => {
    const started = await dm.post(`${base()}/encounters/${encounterId}/start`, {});
    expect(started.status).toBe(201);
    trackerId = started.body.id;
    const combatants = started.body.state.combatants as { kind: string; ref: string | null; name: string; hp: number | null; hpMax: number | null; ac: number | null }[];
    expect(combatants.find((c) => c.ref === wrenId)).toMatchObject({ kind: 'pc', hp: 7, ac: 12 }); // the facet's current HP, the write-through's AC
    expect(combatants.find((c) => c.ref === bramId)).toMatchObject({ kind: 'pc', hp: 20, hpMax: 28, ac: 15 });
    expect(combatants.find((c) => c.kind === 'monster')).toMatchObject({ name: 'Gloomling' });
  });

  it('writes combat HP back at the end and never touches the sheet row', async () => {
    const sheetBefore = await gmSheet(wrenId);
    const pageBefore = await gmPage(wrenId);
    const state = (await dm.get(`${base()}/trackers/${trackerId}`)).body.state;
    const id = (state.combatants as { id: string; ref: string | null }[]).find((c) => c.ref === wrenId)!.id;
    expect((await dm.post(`${base()}/trackers/${trackerId}/actions`, { type: 'hp', id, change: -4 })).status).toBe(200);
    const ended = await dm.post(`${base()}/trackers/${trackerId}/actions`, { type: 'end' });
    expect(ended.body.status).toBe('ended');
    const page = await gmPage(wrenId);
    expect(page.facet['hpCurrent']).toBe(3); // 7 - 4, written back through the existing path
    expect(page.revision).toBeGreaterThan(pageBefore.revision);
    expect(fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, wrenId)).all().some((r) => r.cause === 'tracker')).toBe(true);
    // The sheet row is untouched by the HP write: same payload, same row revision
    expect(await gmSheet(wrenId)).toEqual(sheetBefore);
  });
});

describe('the inventory reads a PC page the same way for both kinds of character', () => {
  it('lists items and coins of a sheet-backed and a legacy character identically', async () => {
    const added = await dm.post(`${base()}/inventory/items`, { ownerPageId: bramId, name: 'Old map', quantity: 1 });
    expect(added.status).toBe(201);
    const view = await inventory();
    expect(view.owners.map((o) => o.pageId)).toEqual(expect.arrayContaining([wrenId, alderId, bramId]));
    const owned = (owner: string) => view.items.filter((i) => i.ownerPageId === owner).map((i) => i.name).sort();
    expect(owned(bramId)).toEqual(['Old map']); // legacy: read exactly as before
    expect(owned(wrenId)).toEqual(['Item', 'Pouch', 'Shortblade']); // sheet-backed: the grants, plus the marker row
    expect(view.coins[alderId]).toMatchObject({ gp: 40 });
    // The owner's player view: the same rows through the player projection
    const memberView = (await sam.get(`${base()}/inventory`)).body as { items: { name: string; ownerPageId: string }[] };
    expect(memberView.items.find((i) => i.name === 'Old map')).toMatchObject({ ownerPageId: bramId });
  });
});

describe('campaign export/import: the sheet travels with its character', () => {
  let exported: { sheet: Record<string, unknown> | null; facet: Record<string, unknown> | null };
  let original: Record<string, unknown>;
  let newCampaignId: string;
  let importedWrenId: string;

  it('levels the character, tracks it, and exports the sheet row alongside the facet', async () => {
    // A level-up log entry and tracking state, so the round trip proves they survive
    const inventoryBefore = await inventory();
    const levelUp = await dm.post(`${base()}/pages/${wrenId}/level-up`, { revision: await sheetRev(wrenId), choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    expect(levelUp.status).toBe(200);
    expect(await inventory()).toEqual(inventoryBefore); // the level-up grant is a structural no-op today (the kit/line step is C4.1's)
    const tracked = await dm.patch(sheetPath(wrenId), {
      revision: await sheetRev(wrenId),
      tracking: { conditions: [{ uid: 'condition:dazed|tst', note: 'from the ford' }], exhaustion: 2, deathSaves: { successes: 1, failures: 2 }, concentration: 'Gust' },
    });
    expect(tracked.status).toBe(200);
    const noted = await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), gmNotes: GM_NOTES });
    expect(noted.status).toBe(200);
    original = (await gmSheet(wrenId))!;

    const doc = JSON.parse(strFromU8(unzipSync(await exportZip())['campaign.json']!)) as { pages: { title: string; sheet: Record<string, unknown> | null; facet: Record<string, unknown> | null }[] };
    exported = doc.pages.find((p) => p.title === 'Wren')!;
    expect(exported.sheet).toMatchObject({ ruleset: '2014', sheetVersion: 1, gmNotes: GM_NOTES });
    expect(exported.sheet!['levelUpLog'] as unknown[]).toHaveLength(1);
    expect(exported.sheet!['conditions'] as unknown[]).toEqual([{ uid: 'condition:dazed|tst', note: 'from the ford' }]);
    // Ownership does not travel: the facet carries no playerUserId, and the sheet row never had a user id
    expect(exported.facet).not.toHaveProperty('playerUserId');
    expect(JSON.stringify(doc)).not.toContain('playerUserId');
  });

  it('imports an identical sheet: same payload, same sheet version, level-up log and tracking intact', async () => {
    const imported = await importZip(await exportZip());
    expect(imported.status).toBe(201);
    expect(imported.body.warnings).toEqual([]); // the sheet never degrades the import report
    newCampaignId = imported.body.campaignId;
    const pages = (await dm.get(`/api/campaigns/${newCampaignId}/pages?type=pc`)).body.pages as { id: string; title: string }[];
    importedWrenId = pages.find((p) => p.title === 'Wren')!.id;

    const round = await dm.get(`/api/campaigns/${newCampaignId}/pages/${importedWrenId}/sheet`);
    expect(round.status).toBe(200);
    expect(round.body.drift).toBe(false);
    // The full row, modulo the ids and page state that are remade on import
    const strip = (sheet: Record<string, unknown>) => { const { pageId: _p, revision: _r, ...rest } = sheet; return rest; };
    expect(strip(round.body.sheet as Record<string, unknown>)).toEqual(strip(original));
    expect(JSON.stringify(strip(round.body.sheet as Record<string, unknown>))).toBe(JSON.stringify(strip(original))); // identical, key for key
    expect((round.body.sheet as Record<string, unknown>)['levelUpLog']).toEqual(original['levelUpLog']); // the log survives verbatim, its revision stamps included
    expect(Number((round.body.sheet as Record<string, unknown>)['revision'])).toBe(2); // the sheet row sits at its imported page's revision
    // The imported character is ownerless until reassigned; its facet kept the tracker's HP
    const page = (await dm.get(`/api/campaigns/${newCampaignId}/pages/${importedWrenId}`)).body as { facet: Record<string, unknown> };
    expect(page.facet['playerUserId']).toBeNull();
    expect(page.facet['hpCurrent']).toBe(3);
  });

  it('carries the character-creation switch: an imported campaign keeps the GM’s off setting', async () => {
    expect((await dm.patch(base(), { playersCanCreateCharacters: false })).status).toBe(200);
    const imported = await importZip(await exportZip());
    expect(imported.status).toBe(201);
    expect((await dm.get(`/api/campaigns/${imported.body.campaignId}`)).body.playersCanCreateCharacters).toBe(false);
    // The original keeps its own value; both are restored for the later describes
    expect((await dm.patch(base(), { playersCanCreateCharacters: true })).status).toBe(200);
  });

  it('round-trips a homebrew-backed sheet: the uids remap and the drift check stays quiet', async () => {
    const campaign = (await dm.get(base())).body;
    const sources = (await dm.get('/api/homebrew/sources')).body.sources as { id: string; jsonId: string }[];
    const own = sources.find((src) => src.jsonId === campaign.campaignSourceId)!;
    const saved = await dm.post(`/api/homebrew/sources/${own.id}/entities`, {
      entityType: 'item',
      data: { name: 'Ford Lantern', value: 100, weight: 1, type: 'W' },
      force: true,
    });
    expect(saved.status).toBe(201);
    const lantern = saved.body.entity.uid as string;
    expect(lantern.endsWith(`|${campaign.campaignSourceId.toLowerCase()}`)).toBe(true);
    const heronId = (await dm.post(`${base()}/characters`, { title: 'Heron', build: build({ equipment: [{ uid: lantern }] }) })).body.page.id;
    expect((await inventory()).items.find((i) => i.itemUid === lantern && i.ownerPageId === heronId)).toMatchObject({ name: 'Ford Lantern' });

    const imported = await importZip(await exportZip());
    expect(imported.status).toBe(201);
    const newCampaign = (await dm.get(`/api/campaigns/${imported.body.campaignId}`)).body;
    const pages = (await dm.get(`/api/campaigns/${imported.body.campaignId}/pages?type=pc`)).body.pages as { id: string; title: string }[];
    const heron = pages.find((pg) => pg.title === 'Heron')!.id;
    const sheet = (await dm.get(`/api/campaigns/${imported.body.campaignId}/pages/${heron}/sheet`)).body as {
      sheet: { build: { equipment: { uid: string }[] } };
      drift: boolean;
    };
    const newUid = sheet.sheet.build.equipment[0]!.uid;
    expect(newUid).not.toBe(lantern); // the homebrew suffix moved to the new campaign's own source
    expect(newUid.endsWith(`|${newCampaign.campaignSourceId.toLowerCase()}`)).toBe(true);
    expect(sheet.drift).toBe(false); // the remapped uid resolves in the new campaign: no false drift
    // The grant followed into the new campaign's inventory, remapped the same way
    const item = (await dm.get(`/api/campaigns/${imported.body.campaignId}/inventory`)).body.items.find((i: { name: string }) => i.name === 'Ford Lantern');
    expect(item).toMatchObject({ itemUid: newUid, ownerPageId: heron });
  });
});

describe('the sheet and the page’s type (C0.4 §2)', () => {
  it('keeps the sheet row inert through a type change away from pc, and reactivates it on the way back', async () => {
    const mothId = (await dm.post(`${base()}/characters`, { title: 'Moth', build: build({ equipment: [] }) })).body.page.id;
    const sheet = await gmSheet(mothId);
    const changed = await dm.patch(`${base()}/pages/${mothId}`, { revision: (await gmPage(mothId)).revision, type: 'location', title: "Moth's Hollow" });
    expect(changed.status).toBe(200);
    expect((await dm.get(sheetPath(mothId))).status).toBe(400); // only a character page has a sheet
    expect(fx.db.select().from(characterSheets).where(eq(characterSheets.pageId, mothId)).all()).toHaveLength(1); // the row stays, inert
    const page = await gmPage(mothId);
    expect(page.facet).not.toHaveProperty('classes'); // the pc facet row went with the type
    const back = await dm.patch(`${base()}/pages/${mothId}`, { revision: page.revision, type: 'pc', title: 'Moth' });
    expect(back.status).toBe(200);
    expect(await gmSheet(mothId)).toEqual(sheet); // changing back reactivates the row with its content
  });

  it('drops the sheet from a restored state that is not a pc page; the inert row is untouched', async () => {
    const placeId = (await dm.post(`${base()}/pages`, { type: 'location', title: 'Ford Tower' })).body.id; // revision 1
    expect((await dm.patch(`${base()}/pages/${placeId}`, { revision: 1, type: 'pc', title: 'Ferry Watcher' })).status).toBe(200); // revision 2
    const adopted = await dm.patch(`${base()}/pages/${placeId}/sheet`, { revision: 2, build: build({ equipment: [] }) });
    expect(adopted.status).toBe(200); // revision 3: the sheet row is born
    const restored = await dm.post(`${base()}/pages/${placeId}/history/1/restore`, { revision: 3 });
    expect(restored.status).toBe(200);
    expect(restored.body.restored).toBe(true);
    // C4.2: the restore strands the stored sheet (the page is a location again) — the warning says so
    expect(restored.body.warnings).toEqual([
      'This page has a character sheet, and a history restore does not carry it: the sheet stays stored, but the page is no longer a character page',
    ]);
    const page = await gmPage(placeId);
    expect(page.facet).not.toHaveProperty('classes'); // a location page again: the pc facet went with the type
    expect(fx.db.select().from(characterSheets).where(eq(characterSheets.pageId, placeId)).all()).toHaveLength(1); // the inert row is untouched
    const rows = fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, placeId)).all();
    expect(rows.at(-1)!.sheetPayload).toBeNull(); // the restored state drops the sheet (restore maps by type, like facets)
    expect((await dm.get(sheetPath(placeId))).status).toBe(400);
  });
});

describe('ownership: the sheet follows the page; tracking degrades to GM-only until reassigned', () => {
  let importedCampaignId: string;
  let importedWrenId: string;
  let quinn: TestClient;
  let quinnId: string;

  it('an imported character is GM-only to track and build until the GM assigns it', async () => {
    const imported = await importZip(await exportZip());
    expect(imported.status).toBe(201);
    importedCampaignId = imported.body.campaignId;
    const pages = (await dm.get(`/api/campaigns/${importedCampaignId}/pages?type=pc`)).body.pages as { id: string; title: string }[];
    importedWrenId = pages.find((p) => p.title === 'Wren')!.id;
    ({ client: quinn, userId: quinnId } = await joinCampaign(importedCampaignId, 'quinn'));

    const path = `/api/campaigns/${importedCampaignId}/pages/${importedWrenId}/sheet`;
    const read = await quinn.get(path);
    expect(read.status).toBe(200); // readable (the page is shared), without the GM notes
    expect(JSON.stringify(read.body)).not.toContain(GM_NOTES);
    // The build/tracking routes enforce the degraded permission
    expect((await quinn.patch(path, { revision: read.body.sheet.revision, tracking: { exhaustion: 1 } })).status).toBe(403);
    expect((await quinn.patch(path, { revision: read.body.sheet.revision, build: build() })).status).toBe(403);
    expect((await quinn.post(`/api/campaigns/${importedCampaignId}/pages/${importedWrenId}/level-up`, { revision: read.body.sheet.revision, choices: { classUid: uid.bladeslinger } })).status).toBe(403);
    // Reassignment restores the owner's rights
    const page = (await dm.get(`/api/campaigns/${importedCampaignId}/pages/${importedWrenId}`)).body;
    expect((await dm.patch(`/api/campaigns/${importedCampaignId}/pages/${importedWrenId}`, { revision: page.revision, facet: { playerUserId: quinnId } })).status).toBe(200);
    expect((await quinn.patch(path, { revision: read.body.sheet.revision, tracking: { exhaustion: 1 } })).status).toBe(200);
  });

  it('keeps the sheet with the page when its player leaves the campaign', async () => {
    expect((await dm.delete(`${base()}/members/${patId}`)).status).toBe(204);
    const page = await gmPage(wrenId);
    expect(page.facet['playerUserId']).toBeNull(); // their characters stay, unassigned
    expect(await gmSheet(wrenId)).toMatchObject({ ruleset: '2014', concentration: 'Gust' }); // the row is untouched by the transfer
    // Another player cannot pick up the tracking; the GM still can
    const samRead = await sam.get(sheetPath(wrenId));
    expect((await sam.patch(sheetPath(wrenId), { revision: samRead.body.sheet.revision, tracking: { deathSaves: { successes: 2, failures: 2 } } })).status).toBe(403);
    expect((await dm.patch(sheetPath(wrenId), { revision: await sheetRev(wrenId), tracking: { deathSaves: { successes: 2, failures: 2 } } })).status).toBe(200);
  });

  it('survives account deletion: the page, its facets and its sheet row stay together', async () => {
    const vicId = (await joinCampaign(campaignId, 'vic')).userId;
    const vicaryId = (await dm.post(`${base()}/characters`, { title: 'Vicary', playerUserId: vicId, build: build() })).body.page.id;
    services.userAdmin.remove(dmId, vicId, []); // the account goes; its character pages do not move
    expect(await gmSheet(vicaryId)).toMatchObject({ ruleset: '2014' }); // the sheet row followed the page
    expect((await gmPage(vicaryId)).facet['playerUserId']).toBeNull(); // ownerless: the FK lets go, the sheet stays
    expect(fx.db.select().from(characterSheets).where(eq(characterSheets.pageId, vicaryId)).all()).toHaveLength(1);
    const samRead = await sam.get(sheetPath(vicaryId));
    expect((await sam.patch(sheetPath(vicaryId), { revision: samRead.body.sheet.revision, tracking: { exhaustion: 1 } })).status).toBe(403); // GM-only until reassigned
  });
});

describe('the "edited by the tracker and the sheet at once" case', () => {
  let kestrelId: string;

  beforeAll(async () => {
    kestrelId = (await dm.post(`${base()}/characters`, { title: 'Kestrel', playerUserId: samId, build: build({ equipment: [] }) })).body.page.id;
  });

  it('the PC form and every sheet write preserve each other: disjoint facet fields', async () => {
    // The form's fields (the tracker family: hpCurrent, hpTemp, inspiration) …
    const page = await gmPage(kestrelId);
    const formed = await dm.patch(`${base()}/pages/${kestrelId}`, { revision: page.revision, facet: { hpCurrent: 12, hpTemp: 4, inspiration: true } });
    expect(formed.status).toBe(200);
    // … survive a sheet build edit: the write-through merges over the live facet, it never replaces it
    const built = await dm.patch(sheetPath(kestrelId), { revision: await sheetRev(kestrelId), build: build({ languages: ['common', 'giant'] }) });
    expect(built.status).toBe(200);
    expect((await gmPage(kestrelId)).facet).toMatchObject({ hpCurrent: 12, hpTemp: 4, inspiration: true, classes: [{ classUid: uid.bladeslinger, subclassUid: null, level: 1 }] });
  });

  it('a tracker HP write never conflicts with a concurrent sheet write: both survive', async () => {
    const tracker = (
      await dm.post(`${base()}/trackers`, { name: 'Skirmish', combatants: [{ kind: 'pc', ref: kestrelId, name: 'Kestrel', hpMax: 12, hp: 12, initiative: 15 }] })
    ).body;
    const sheetBefore = await gmSheet(kestrelId);
    const staleRevision = Number(sheetBefore!['revision']); // a client that read the sheet before the combat
    expect((await dm.post(`${base()}/trackers/${tracker.id}/actions`, { type: 'hp', id: tracker.state.combatants[0].id, change: -5 })).status).toBe(200);
    expect((await dm.post(`${base()}/trackers/${tracker.id}/actions`, { type: 'end' })).body.status).toBe('ended');
    // The tracker's write touched only hpCurrent: the sheet row is untouched …
    expect(await gmSheet(kestrelId)).toEqual(sheetBefore);
    // … so the sheet write that was interleaved with the combat still succeeds (no false conflict) and keeps the HP
    const interleaved = await dm.patch(sheetPath(kestrelId), { revision: staleRevision, build: build({ skills: ['acrobatics', 'stealth', 'perception'] }) });
    expect(interleaved.status).toBe(200);
    expect((await gmPage(kestrelId)).facet).toMatchObject({ hpCurrent: 7, hpTemp: 4, inspiration: true });
  });

  it('two sheet writes at once: the 409 does its job on the true conflict', async () => {
    const stale = await sheetRev(kestrelId);
    const first = await dm.patch(sheetPath(kestrelId), { revision: stale, tracking: { concentration: 'Gust' } });
    expect(first.status).toBe(200);
    const second = await dm.patch(sheetPath(kestrelId), { revision: stale, build: build({}) });
    expect(second.status).toBe(409); // the second editor is told, with the current sheet in hand
    expect((second.body.details.current as Record<string, unknown>)['concentration']).toBe('Gust');
    // … and the tracker's HP survives the conflict and the retry
    const retry = await dm.patch(sheetPath(kestrelId), { revision: Number((second.body.details.current as Record<string, unknown>)['revision']), build: build({}) });
    expect(retry.status).toBe(200);
    expect((await gmPage(kestrelId)).facet).toMatchObject({ hpCurrent: 7 });
    expect((await gmSheet(kestrelId))!['concentration']).toBe('Gust');
  });
});

describe('the players_can_create_characters setting (the C2.2 exposure)', () => {
  it('is a GM-only write on the campaign, shown to every member', async () => {
    expect((await sam.patch(base(), { playersCanCreateCharacters: false })).status).toBe(403); // a player cannot flip the switch
    const off = await dm.patch(base(), { playersCanCreateCharacters: false });
    expect(off.status).toBe(200);
    expect(off.body.playersCanCreateCharacters).toBe(false);
    expect((await sam.get(base())).body.playersCanCreateCharacters).toBe(false); // the DTO carries it to players too
    expect((await sam.post(`${base()}/characters`, { build: build({}) })).status).toBe(403); // the switch the routes enforce
    expect((await dm.post(`${base()}/characters`, { build: build({}) })).status).toBe(201); // the GM is unaffected
    expect((await dm.patch(base(), { playersCanCreateCharacters: true })).body.playersCanCreateCharacters).toBe(true);
    expect((await sam.post(`${base()}/characters`, { build: build({}) })).status).toBe(201);
  });
});
