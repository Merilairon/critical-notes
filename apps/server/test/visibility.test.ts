import { eq } from 'drizzle-orm';
import { pageRevisions } from '../src/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFixture, createSignedInApp, characterFiles, TestClient, type Fixture, type TestApp } from './helpers';
import { openEvents } from './events-helpers';
import { extractPdfText } from './pdf-text';
import { callTool, makeToken, mcpClient } from './mcp-client';
import { contextFor } from '../src/services/revisions';
import { viewerOf } from '../src/services/visibility';
import { UNIDENTIFIED_ITEM_NAME, type InventoryDto } from '@cn/shared';
import { uid } from '../../../packages/fivetools/test/fixtures/character-engine';

/** The player's legal level-1 build against the synthetic character dataset (identifiers only, no rules text). */
const playerBuild = {
  abilityMethod: 'standard',
  baseAbilities: { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 },
  speciesUid: uid.species,
  backgroundUid: uid.background,
  classes: [{ classUid: uid.bladeslinger, level: 1 }],
  skills: ['acrobatics', 'stealth', 'insight'],
  languages: ['common', 'giant', 'ignan'],
  spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [], prepared: [uid.spell.riverLance, uid.spell.flare] },
};

/**
 * Players must never receive DM-only content. The sentinel crawl seeds a marker string into every place a DM
 * can hide something, then requests everything a player can reach and checks the marker never appears.
 */
const SENTINEL = /sentinel/i;

let fx: Fixture;
let app: TestApp;
let services: Awaited<ReturnType<typeof createSignedInApp>>['services'];
let dm: TestClient;
let player: TestClient;
let playerId: string;
let campaignId: string;
const base = () => `/api/campaigns/${campaignId}`;
const para = (text: string, attrs: Record<string, unknown> = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const ids: Record<string, string> = {};
let histoRevision = 0;
/** A query block whose columns and default sort name DM-only keys (the key names are secret too). */
const hiddenColumnsQuery = (id: string) => ({
  type: 'query',
  attrs: {
    id,
    title: 'Places',
    view: 'table',
    columns: ['prop.sentinel_stash', 'facet.statblockUid', 'prop.mood', 'prop.contact', 'updatedAt'],
    filter: { sort: { field: 'prop.sentinel_stash', dir: 'desc' } },
  },
});

async function join(token: string, username: string): Promise<{ client: TestClient; userId: string }> {
  const client = new TestClient(app);
  const res = await client.post('/api/auth/register', { token, username, displayName: username, password: 'a long enough password' });
  expect(res.status).toBe(201);
  const me = await client.get('/api/auth/me');
  return { client, userId: me.body.user.id };
}

async function invite(role: 'player' | 'codm' = 'player', extra: object = {}) {
  const res = await dm.post(`${base()}/invites`, { role, ...extra });
  expect(res.status).toBe(201);
  return res.body.token as string;
}

beforeAll(async () => {
  fx = await createFixture({ extraFiles: characterFiles });
  ({ app, services, client: dm } = await createSignedInApp(fx));
  campaignId = (await dm.post('/api/campaigns', { name: 'Secrets', ruleset: '2014' })).body.id;
  ({ client: player, userId: playerId } = await join(await invite(), 'pat'));

  const create = async (key: string, body: object) => {
    const res = await dm.post(`${base()}/pages`, body);
    expect(res.status).toBe(201);
    ids[key] = res.body.id;
    return res.body;
  };
  const patch = async (key: string, body: object) => {
    const page = (await dm.get(`${base()}/pages/${ids[key]}`)).body;
    const res = await dm.patch(`${base()}/pages/${ids[key]}`, { revision: page.revision, ...body });
    expect(res.status).toBe(200);
  };

  // Hidden pages of every kind
  await create('hidden', { title: 'SENTINEL hidden page', visibility: 'dm', body: doc(para('SENTINEL hidden body')) });
  await create('selectedOther', { title: 'SENTINEL selected for nobody', visibility: 'selected' });
  await create('selectedMe', { title: 'Letter for Pat', visibility: 'selected' });
  await patch('selectedMe', { viewers: [playerId] });
  await create('childOfHidden', { title: 'Cellar', visibility: 'all', parentId: ids['hidden'] });

  // A deleted page: the trash is GM only
  await create('trashed', { title: 'SENTINEL trashed page', visibility: 'all', body: doc(para('SENTINEL trashed body')) });
  expect((await dm.delete(`${base()}/pages/${ids['trashed']}`)).status).toBe(200);

  const enc = await dm.post(`${base()}/encounters`, { name: 'SENTINEL ambush', creatures: [{ id: 'a', kind: 'custom', name: 'SENTINEL brute', xp: 100 }] });

  // A shared page full of things players must not get
  await dm.post(`${base()}/properties`, { label: 'Secret motive', type: 'text', dmOnly: true });
  await dm.post(`${base()}/properties`, { label: 'Mood', type: 'text' });
  await dm.post(`${base()}/properties`, { label: 'Sentinel stash', type: 'text', dmOnly: true });
  await dm.post(`${base()}/properties`, { label: 'Contact', type: 'pageLink' });
  // A deleted property definition (S2.2): its value stays in the database but must be gone from every view, for players and GMs alike
  const goneLedger = await dm.post(`${base()}/properties`, { label: 'Gone ledger', type: 'text' });
  ids['goneLedger'] = goneLedger.body.id;
  await create('town', { title: 'Town', visibility: 'all' });
  await patch('town', {
    props: { secret_motive: 'SENTINEL motive', mood: 'calm', sentinel_stash: 'SENTINEL stash value', contact: ids['hidden'], gone_ledger: 'SENTINEL deleted property value' },
    body: doc(
      para('Welcome to town.'),
      para('SENTINEL dm paragraph', { visibility: 'dm' }),
      { type: 'secret', content: [para('SENTINEL unrevealed secret')] },
      { type: 'secret', attrs: { revealed: true }, content: [para('The mayor is kind')] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Behind ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'a door' } }] },
      { type: 'pageEmbed', attrs: { pageId: ids['hidden'] } },
      { type: 'encounter', attrs: { encounterId: enc.body.id } },
      { type: 'callout', content: [para('Visible tip'), para('SENTINEL nested dm', { visibility: 'dm' })] },
    ),
  });
  // Only now is the definition deleted: the value must vanish from every view while it stays in the database
  expect((await dm.delete(`${base()}/properties/${goneLedger.body.id}`)).status).toBe(200);

  // An NPC whose statblock is the DM's own homebrew
  await create('npc', { type: 'npc', title: 'Grik', visibility: 'all' });
  const clone = await dm.post(`${base()}/npc-statblocks`, { pageId: ids['npc'], baseUid: 'monster:gloomling|tst', name: 'Sentinel Grik' });
  expect(clone.status).toBe(201);

  // The player's character, with a DM note on it
  await create('pc', { type: 'pc', title: 'Pat the Brave', visibility: 'dm', facet: { playerUserId: playerId } });
  await patch('pc', { body: doc(para('My backstory'), para('SENTINEL dm note about Pat', { visibility: 'dm' }), hiddenColumnsQuery('qry_pc')) });
  await create('board', { title: 'Board', visibility: 'all', body: doc(hiddenColumnsQuery('qry_board')) });
  // … and a character sheet on it, with a sentinel in the GM-only notes (C2.2: every new sheet route joins the crawl)
  const pcPage = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
  const sheet = await dm.patch(`${base()}/pages/${ids['pc']}/sheet`, { revision: pcPage.revision, build: playerBuild, gmNotes: 'SENTINEL gm notes' });
  expect(sheet.status).toBe(200);
  const gmSheetView = await dm.get(`${base()}/pages/${ids['pc']}/sheet`);
  expect(JSON.stringify(gmSheetView.body)).toMatch(SENTINEL); // the GM sees it; the crawl checks the player does not
  ids['scout'] = (await dm.post(`${base()}/characters`, { title: 'SENTINEL unseen scout', visibility: 'dm', build: playerBuild, gmNotes: 'SENTINEL scout notes' })).body.page.id;

  // History: a visible page that once held a DM-only block and a DM-only property, then was edited so the live page no longer
  // contains the sentinel (the revision, not the live page, is what would leak). The first row is backdated so the second
  // save is not folded into it (2-minute coalescing).
  await create('histo', { title: 'Chronicle', visibility: 'all', body: doc(para('Public text'), para('SENTINEL old dm block', { visibility: 'dm' })), props: { sentinel_stash: 'SENTINEL old stash' } });
  fx.db.update(pageRevisions).set({ createdAt: Date.now() - 60 * 60_000 }).where(eq(pageRevisions.pageId, ids['histo']!)).run();
  await patch('histo', { body: doc(para('Public text')), props: { sentinel_stash: null } });
  histoRevision = (await dm.get(`${base()}/pages/${ids['histo']}`)).body.revision;

  // House rules, a campaign template, a tracker
  await dm.patch(base(), { houseRules: doc(para('Flanking is on.'), para('SENTINEL house secret', { visibility: 'dm' })) });
  await dm.post('/api/templates', { kind: 'block', scope: 'campaign', campaignId, name: 'SENTINEL template', definition: { content: [para('x')] } });
  const deletedTpl = await dm.post('/api/templates', { kind: 'block', scope: 'campaign', campaignId, name: 'SENTINEL deleted template', definition: { content: [para('x')] } });
  await dm.delete(`/api/templates/${deletedTpl.body.id}`);
  const tracker = await dm.post(`${base()}/trackers`, {
    name: 'Fight',
    combatants: [
      { kind: 'pc', ref: ids['pc'], name: 'Pat the Brave', hpMax: 20, notes: 'SENTINEL combat note' },
      { kind: 'monster', name: 'SENTINEL lurker', hpMax: 30, hidden: true, deathSaves: true },
      {
        kind: 'monster',
        name: 'Wyrm',
        hpMax: 100,
        deathSaves: true,
        legendary: { perRound: 3 },
        resistance: { max: 3 },
        recharge: [{ name: 'SENTINEL breath', min: 5 }],
      },
    ],
  });
  ids['tracker'] = tracker.body.id;
  // Tracker rules (I3): death saves, a readied action, recharge, a hidden lair row, the delay move
  const act = async (action: object) => expect((await dm.post(`${base()}/trackers/${ids['tracker']}/actions`, action)).status).toBe(200);
  const cs = (tracker.body.state.combatants as { id: string; name: string }[]);
  const idOf = (n: string) => cs.find((c) => c.name === n)!.id;
  await act({ type: 'hp', id: idOf('SENTINEL lurker'), change: -30 });
  await act({ type: 'deathSave', id: idOf('SENTINEL lurker'), roll: 3 });
  await act({ type: 'hp', id: idOf('Wyrm'), change: -100 });
  await act({ type: 'ready', id: idOf('Wyrm'), trigger: 'SENTINEL wyrm trigger' });
  await act({ type: 'ready', id: idOf('SENTINEL lurker'), trigger: 'SENTINEL lurker trigger' });
  await act({ type: 'legendarySpend', id: idOf('Wyrm') });
  await act({ type: 'legendaryResist', id: idOf('Wyrm') });
  await act({ type: 'rechargeUsed', id: idOf('Wyrm'), name: 'SENTINEL breath' });
  await act({ type: 'setInLair', id: idOf('Wyrm'), inLair: true });
  await act({ type: 'lairAdd', name: 'SENTINEL lair', ref: 'SENTINEL group', markInLair: [idOf('Wyrm')] });
  await act({ type: 'update', id: idOf('Pat the Brave'), patch: { initiative: 12 } });
  await act({ type: 'moveAfter', id: idOf('Wyrm'), afterId: idOf('Pat the Brave') });
  await act({ type: 'hp', id: idOf('Pat the Brave'), change: -20 });
  await act({ type: 'deathSave', id: idOf('Pat the Brave'), roll: 4 });

  // Belongings: an item nobody has identified yet, and a character the players don't know about
  const ring = await dm.post(`${base()}/inventory/items`, { ownerPageId: null, name: 'SENTINEL ring of lies', notes: 'SENTINEL cursed' });
  ids['ring'] = ring.body.id;
  expect((await dm.patch(`${base()}/inventory/items/${ids['ring']}`, { identified: false })).status).toBe(200);
  // (played by the DM, so the members list would name it)
  const dmId = (await dm.get('/api/auth/me')).body.user.id;
  await create('spy', { type: 'pc', title: 'SENTINEL spy', visibility: 'dm', facet: { playerUserId: dmId } });
  await dm.post(`${base()}/inventory/items`, { ownerPageId: ids['spy'], name: 'SENTINEL poison' });
  await dm.post(`${base()}/inventory/coins`, { ownerPageId: ids['spy'], change: { pp: 7 } });
}, 60_000);
afterAll(() => fx.cleanup());

describe('sentinel crawl: nothing DM-only reaches a player', () => {
  it('keeps the sentinel in history for the GM only', async () => {
    const list = await dm.get(`${base()}/pages/${ids['histo']}/history`);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toMatch(SENTINEL); // the list has no content
    const first = await dm.get(`${base()}/pages/${ids['histo']}/history/1`);
    expect(JSON.stringify(first.body)).toMatch(SENTINEL);
    expect(JSON.stringify((await player.get(`${base()}/pages/${ids['histo']}`)).body)).not.toMatch(SENTINEL);
  });

  it("gives a GM's AI assistant the same history as the GM: a list without content, a version with it", async () => {
    const gm = await mcpClient(app, await makeToken(dm, 'read'));
    const list = await callTool(gm, 'get_page_history', { campaignId, pageId: ids['histo'] });
    expect(list.isError).toBe(false);
    expect(list.text).not.toMatch(SENTINEL);
    const first = await callTool(gm, 'get_page_history', { campaignId, pageId: ids['histo'], revision: 1 });
    expect(first.text).toMatch(SENTINEL); // GM only: the GM sees what the web app shows
  });

  it('finds no marker in anything a player can request', async () => {
    const bodies: string[] = [];
    // Only what the server answers counts (the requests themselves may search for the marker)
    const paths: string[] = [];
    const get = async (path: string) => {
      const res = await player.get(path);
      paths.push(path);
      bodies.push(typeof res.body === 'string' ? res.body : JSON.stringify(res.body));
      return res;
    };
    const post = async (path: string, body: unknown) => {
      const res = await player.post(path, body);
      paths.push(path);
      bodies.push(JSON.stringify(res.body));
      return res;
    };
    const patch = async (path: string, body: unknown) => {
      const res = await player.patch(path, body);
      paths.push(path);
      bodies.push(JSON.stringify(res.body));
      return res;
    };
    const put = async (path: string, body: unknown) => {
      const res = await player.put(path, body);
      paths.push(path);
      bodies.push(JSON.stringify(res.body));
      return res;
    };

    await get('/api/campaigns');
    const campaign = await get(base());
    expect(campaign.body.role).toBe('player');
    const tree = (await get(`${base()}/pages`)).body.pages as { id: string; parentId: string | null }[];
    for (const p of tree) {
      await get(`${base()}/pages/${p.id}`);
      await get(`${base()}/pages/${p.id}/backlinks`);
    }
    for (const type of ['npc', 'pc', 'location', 'generic']) await get(`${base()}/pages?type=${type}`);
    // The trash is for the GM: players are refused, even for a page that was visible to them
    expect((await get(`${base()}/trash`)).status).toBe(403);
    expect((await player.delete(`${base()}/pages/${ids['trashed']}/purge`)).status).toBe(403);
    expect((await get(`${base()}/pages/${ids['trashed']}`)).status).toBe(404);
    // The property trash and its actions are GM-only too (S2.2)
    expect((await get(`${base()}/properties/trash`)).status).toBe(403);
    expect((await player.post(`${base()}/properties/${ids['goneLedger']}/restore`, {})).status).toBe(403);
    expect((await player.delete(`${base()}/properties/${ids['goneLedger']}/purge`)).status).toBe(403);
    // History holds what the live page no longer shows (task N1.3): the GM check comes first, so a player gets the same refusal
    // for a visible page, a hidden one, their own character and a page that does not exist, and never a body
    for (const key of ['histo', 'town', 'hidden', 'selectedOther', 'pc', 'trashed']) {
      for (const path of [`${base()}/pages/${ids[key]}/history`, `${base()}/pages/${ids[key]}/history?limit=1000&before=x`, `${base()}/pages/${ids[key]}/history/1`, `${base()}/pages/${ids[key]}/history/abc`]) {
        expect([path, (await get(path)).status]).toEqual([path, 403]);
      }
      const restore = await post(`${base()}/pages/${ids[key]}/history/1/restore`, { revision: 1 });
      expect([key, restore.status]).toEqual([key, 403]);
      expect((await post(`${base()}/pages/${ids[key]}/history/1/restore`, {})).status).toBe(403); // not a 400 that says what is wanted
    }
    expect((await get(`${base()}/pages/does-not-exist/history`)).status).toBe(403);
    // The page did not change
    expect((await dm.get(`${base()}/pages/${ids['histo']}`)).body.revision).toBe(histoRevision);
    // Pages a player cannot see answer like pages that do not exist
    for (const key of ['hidden', 'selectedOther']) {
      expect((await get(`${base()}/pages/${ids[key]}`)).status).toBe(404);
      expect((await get(`${base()}/pages/${ids[key]}/backlinks`)).status).toBe(404);
    }
    await post(`${base()}/query`, { filter: {} });
    await post(`${base()}/query`, { filter: { where: [{ field: 'facet.statblockUid', op: 'exists' }] } });
    await post(`${base()}/query`, { filter: { where: [{ field: 'props.secret_motive', op: 'exists' }] } });
    await post(`${base()}/query`, { filter: { sort: { field: 'prop.sentinel_stash', dir: 'desc' } } });
    // A deleted definition's values are gone from the query engine too
    await post(`${base()}/query`, { filter: { where: [{ field: 'props.gone_ledger', op: 'exists' }] } });
    for (const q of ['sentinel', 'door', 'town', 'secret', 'motive']) await get(`${base()}/search?q=${q}`);
    await get(`${base()}/properties`);
    await get(`${base()}/members`);
    await get(`${base()}/inventory`);
    const active = (await get(`${base()}/trackers/active`)).body.trackers as { id: string }[];
    for (const t of active) {
      await get(`${base()}/trackers/${t.id}/player`);
      const stream = await player.app.request(`http://localhost${base()}/trackers/${t.id}/events?view=player`, { headers: { cookie: player.cookie, origin: 'http://localhost', host: 'localhost' } });
      const reader = stream.body!.getReader();
      const first = await reader.read();
      await reader.cancel();
      paths.push('events');
      bodies.push(new TextDecoder().decode(first.value));
    }
    for (const q of ['sentinel', 'grik']) {
      await get(`/api/reference/search?q=${q}&campaignId=${campaignId}`);
      await get(`/api/reference/autocomplete/monster?q=${q}&campaignId=${campaignId}`);
    }
    await get(`/api/reference/kinds/monster?campaignId=${campaignId}`);
    await get(`/api/reference/sources?campaignId=${campaignId}`);
    // Character sheets (C2.2): the player's own character carries a sheet with a sentinel in the GM-only notes.
    // Every new route is crawled: read, create, the build/tracking edit (PATCH and PUT — the two registered
    // sheet-update verbs, G4.1), level-up preview/apply/undo, options, the PDF export (C5.3; the real byte check
    // is its own test below) — and the hidden scout's sheet answers like a page that does not exist.
    const mySheet = await get(`${base()}/pages/${ids['pc']}/sheet`);
    expect(mySheet.status).toBe(200);
    const born = await post(`${base()}/characters`, { build: playerBuild }); // the player creates their own second character
    ids['born'] = born.body.page.id;
    const tick = await patch(`${base()}/pages/${ids['pc']}/sheet`, { revision: mySheet.body.sheet.revision, tracking: { deathSaves: { successes: 1, failures: 1 } } });
    expect(tick.status).toBe(200); // the own-character tracking edit goes through the real route, projection and all
    const ticked = await get(`${base()}/pages/${ids['pc']}/sheet`);
    await post(`${base()}/pages/${ids['pc']}/level-up/preview`, { classUid: uid.bladeslinger });
    await post(`${base()}/pages/${ids['pc']}/level-up`, { revision: ticked.body.sheet.revision, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    // PUT is registered beside PATCH on the same update handler (routes/characters.ts): crawl it too, with the
    // same values the PATCH tick wrote (no new state for the tests below)
    const afterLevel = await get(`${base()}/pages/${ids['pc']}/sheet`);
    expect((await put(`${base()}/pages/${ids['pc']}/sheet`, { revision: afterLevel.body.sheet.revision, tracking: { deathSaves: { successes: 1, failures: 1 } } })).status).toBe(200);
    expect((await put(`${base()}/pages/${ids['scout']}/sheet`, { revision: 1, tracking: { deathSaves: { successes: 1, failures: 1 } } })).status).toBe(404);
    await get(`${base()}/options`);
    await get(`${base()}/options?classUid=${encodeURIComponent(uid.bladeslinger)}`);
    expect((await get(`${base()}/pages/${ids['scout']}/sheet`)).status).toBe(404);
    expect((await patch(`${base()}/pages/${ids['scout']}/sheet`, { revision: 1, tracking: { exhaustion: 1 } })).status).toBe(404);
    // The PDF export (C5.3): the player's own character exports, the hidden scout answers like a missing page
    expect((await get(`${base()}/pages/${ids['pc']}/sheet.pdf`)).status).toBe(200);
    expect((await get(`${base()}/pages/${ids['scout']}/sheet.pdf`)).status).toBe(404);
    // G4.1: the undo route joins the crawl too — the player undoes their own level-up (200, body crawled) and
    // the hidden scout answers like a missing page. Last in this section: the undo reverts the level-up.
    const beforeUndo = await get(`${base()}/pages/${ids['pc']}/sheet`);
    const log = (beforeUndo.body.sheet.levelUpLog as { revision: number }[]) ?? [];
    const luStamp = log.length ? log[log.length - 1]!.revision : 0;
    expect((await post(`${base()}/pages/${ids['pc']}/level-up/undo`, { revision: beforeUndo.body.sheet.revision, levelUpRevision: luStamp })).status).toBe(200);
    expect((await post(`${base()}/pages/${ids['scout']}/level-up/undo`, { revision: 1, levelUpRevision: 1 })).status).toBe(404);
    // 1.6.3 (D41/OD3): the standalone re-prepare route joins the crawl — the player re-prepares their own
    // character (200, body crawled), the hidden scout answers like a page that does not exist.
    const beforeReprepare = await get(`${base()}/pages/${ids['pc']}/sheet`);
    expect(
      (await post(`${base()}/pages/${ids['pc']}/reprepare`, { revision: beforeReprepare.body.sheet.revision, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] } })).status,
    ).toBe(200);
    expect((await post(`${base()}/pages/${ids['scout']}/reprepare`, { revision: 1, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).status).toBe(404);
    await get(`/api/templates?campaignId=${campaignId}`);
    await get('/api/templates/trash');
    await get(`/api/templates/trash?campaignId=${campaignId}`);
    await get('/api/homebrew/sources');
    // DM-only areas refuse
    for (const path of [`${base()}/encounters`, `${base()}/invites`, `${base()}/trackers/${ids['tracker']}`, `${base()}/template-defaults`, `${base()}/trackers/${ids['tracker']}/events?view=dm`]) {
      expect([path, (await get(path)).status]).toEqual([path, 403]);
    }

    const leaks = bodies.map((b, i) => `${paths[i]} → ${b}`.slice(0, 600)).filter((_, i) => SENTINEL.test(bodies[i]!));
    expect(leaks).toEqual([]);
    expect(bodies.length).toBeGreaterThan(40);
  });

  it('gives players snippets from the text they can see, and never from what they cannot (1.7 I5.1, D57)', async () => {
    // The route stopped nulling player snippets (routes/campaigns.ts): hits carry the snippet computed from
    // text_player — the projection docText(body, 'player') builds, which skips DM-only and unrevealed-secret
    // subtrees (extract.ts nodeText + project.ts isHiddenFromPlayers). The town page carries public text
    // ('Welcome to town.', the revealed secret 'The mayor is kind', the link label 'a door', 'Visible tip')
    // beside planted markers in every hidden shape.
    const asPages = (body: unknown) => (body as { pages: { pageId: string; title: string; snippet: string | null }[] }).pages;
    const welcome = await player.get(`${base()}/search?q=${encodeURIComponent('Welcome')}`);
    expect(welcome.status).toBe(200);
    const townHit = asPages(welcome.body).find((h) => h.pageId === ids['town']);
    expect(townHit).toBeDefined();
    expect(townHit!.snippet).toBeTruthy();
    expect(townHit!.snippet).toMatch(/welcome/i);
    // A revealed secret is player-visible on the page, so its text may appear in a player snippet
    const mayor = await player.get(`${base()}/search?q=${encodeURIComponent('mayor')}`);
    expect(asPages(mayor.body).find((h) => h.pageId === ids['town'])?.snippet).toMatch(/mayor/i);
    // Every hidden shape stays out of player snippets: the marker queries return no Town hit and no marker
    // in any snippet (the crawl above asserts the same over every response body)
    for (const q of ['SENTINEL', 'unrevealed', 'nested']) {
      const res = await player.get(`${base()}/search?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      const pages = asPages(res.body);
      expect(pages.find((h) => h.pageId === ids['town'])).toBeUndefined();
      for (const h of pages) expect(h.snippet ?? '').not.toMatch(SENTINEL);
    }
    // The DM branch is unchanged: the same marker query still finds the hidden pages for the GM
    const dmHits = await dm.get(`${base()}/search?q=${encodeURIComponent('SENTINEL')}`);
    expect(asPages(dmHits.body).map((h) => h.title).join(' ')).toMatch(SENTINEL);
  });

  it('exports the sheet as a PDF with no marker in the bytes (C5.3)', async () => {
    // The byte check is real: the request carries no Accept-Encoding, so the compress middleware hands
    // the PDF through uncompressed, and the pages are decoded through the embedded fonts' ToUnicode maps —
    // the same extractor the renderer tests use — so a marker that leaked into any drawn text would be
    // found. The fixed labels prove the decoder reads exactly these bytes. (The bytes are read straight
    // from the response: TestClient consumes the body itself when it parses.)
    const res = await player.app.request(`http://localhost${base()}/pages/${ids['pc']}/sheet.pdf`, {
      headers: { cookie: player.cookie, origin: 'http://localhost', host: 'localhost' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const bytes = new Uint8Array(await res.arrayBuffer());
    const text = (await extractPdfText(bytes)).join('').replace(/\s+/g, '');
    expect(text).toContain('CHARACTERSHEET'); // control: the drawn text of these bytes is readable (§16.4 masthead label)
    // The sentinel in the GM-only notes (and every other DM-only marker) never reaches a player's export
    expect(text).not.toMatch(SENTINEL);
    expect(Buffer.from(bytes).toString('latin1')).not.toMatch(SENTINEL); // and the raw file carries no plaintext marker
    // The GM side: the projection is for players, and the renderer draws GM notes for nobody (C0.6 §1:
    // `gm_notes` never reaches the PDF at all), so the GM's export is byte-identical to the player's —
    // the marker is absent there too, while the GM's sheet read still shows it (the control above, which
    // proves the sentinel really is planted in what the player must not receive)
    const gm = await dm.app.request(`http://localhost${base()}/pages/${ids['pc']}/sheet.pdf`, {
      headers: { cookie: dm.cookie, origin: 'http://localhost', host: 'localhost' },
    });
    expect(gm.status).toBe(200);
    expect(Buffer.compare(Buffer.from(bytes), Buffer.from(await gm.arrayBuffer()))).toBe(0);
  });

  it("finds no marker in anything a player's AI assistant can read", async () => {
    const mcp = await mcpClient(app, await makeToken(player, 'write'));
    const outputs: string[] = [];
    const read = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await callTool(mcp, name, args);
      outputs.push(`${name} ${JSON.stringify(args)} → ${res.text}`);
      return res;
    };
    await read('list_campaigns');
    const campaign = await read('get_campaign', { campaignId });
    expect(campaign.data.yourRole).toBe('player');
    for (const page of campaign.data.pages as { id: string }[]) await read('get_page', { campaignId, pageId: page.id });
    for (const key of ['hidden', 'selectedOther']) expect((await read('get_page', { campaignId, pageId: ids[key] })).isError).toBe(true);
    for (const query of ['sentinel', 'door', 'secret', 'motive']) await read('search_pages', { campaignId, query });
    for (const type of ['npc', 'pc', 'location', 'generic']) await read('search_pages', { campaignId, type });
    await read('get_inventory', { campaignId });
    // Characters (C6.1): the player's own sheet reads clean (the GM-notes sentinel is projected out), and the
    // DM-only characters' sheets are refused like any invisible page
    const ownSheet = await read('get_character_sheet', { campaignId, pageId: ids['pc'] });
    expect(ownSheet.isError).toBe(false);
    expect(ownSheet.text).not.toMatch(SENTINEL);
    for (const key of ['scout', 'spy']) expect([key, (await read('get_character_sheet', { campaignId, pageId: ids[key] })).isError]).toEqual([key, true]);
    for (const query of ['sentinel', 'grik']) await read('search_rules', { campaignId, query });
    const sources = await read('list_homebrew');
    for (const source of sources.data as { id: string }[]) await read('list_homebrew', { sourceId: source.id });
    const templates = await read('list_templates', { campaignId });
    for (const tpl of templates.data as { id: string }[]) await read('get_template', { templateId: tpl.id });
    expect((await read('list_encounters', { campaignId })).isError).toBe(true);
    // History (N1.5): the routes are on the allowlist, but the REST layer refuses a player's token, for every page (visible,
    // hidden, own character, missing) and every revision. The refusals are crawled like any other read.
    for (const key of ['histo', 'town', 'hidden', 'selectedOther', 'pc']) {
      expect([key, (await read('get_page_history', { campaignId, pageId: ids[key] })).isError]).toEqual([key, true]);
      expect([key, (await read('get_page_history', { campaignId, pageId: ids[key], revision: 1 })).isError]).toEqual([key, true]);
      const restore = await read('restore_page_version', { campaignId, pageId: ids[key], revision: 1, currentRevision: 1 });
      expect([key, restore.isError]).toEqual([key, true]);
    }
    expect((await read('get_page_history', { campaignId, pageId: 'does-not-exist' })).isError).toBe(true);
    expect((await dm.get(`${base()}/pages/${ids['histo']}`)).body.revision).toBe(histoRevision); // the refused restore wrote nothing
    const trash = await read('list_trash', { campaignId });
    expect(trash.isError).toBe(true);
    expect((await read('restore_property', { campaignId, key: 'gone_ledger' })).isError).toBe(true);
    const tools = (await mcp.listTools()).tools;
    outputs.push(JSON.stringify(tools));

    const leaks = outputs.filter((o) => SENTINEL.test(o.slice(o.indexOf('→'))));
    expect(leaks.map((l) => l.slice(0, 600))).toEqual([]);
    expect(outputs.length).toBeGreaterThan(20);
  });

  it('still shows players what is meant for them', async () => {
    const tree = (await player.get(`${base()}/pages`)).body.pages as { id: string; title: string; parentId: string | null }[];
    expect(tree.map((p) => p.title).sort()).toEqual(['Board', 'Cellar', 'Chronicle', 'Grik', 'Letter for Pat', 'New character', 'Pat the Brave', 'Town']);
    expect(tree.find((p) => p.title === 'Cellar')!.parentId).toBeNull(); // its parent is hidden
    const town = (await player.get(`${base()}/pages/${ids['town']}`)).body;
    const text = JSON.stringify(town.body);
    expect(text).toContain('Welcome to town.');
    expect(text).toContain('The mayor is kind');
    expect(text).toContain('Visible tip');
    expect(town.body.content.find((b: { content?: { text?: string }[] }) => b.content?.[0]?.text === 'Behind ').content).toEqual([
      { type: 'text', text: 'Behind ' },
      { type: 'text', text: 'a door' },
    ]);
    expect(town.props).toEqual({ mood: 'calm' });
    expect((await player.get(`${base()}/pages/${ids['npc']}`)).body.facet).not.toHaveProperty('statblockUid');
    expect((await player.get(`${base()}/properties`)).body.properties.map((p: { key: string }) => p.key)).toEqual(['mood', 'contact']);
    const view = (await player.get(`${base()}/trackers/${ids['tracker']}/player`)).body;
    expect(view.combatants.map((c: { name: string }) => c.name)).toEqual(['Pat the Brave', 'Wyrm']);
    // Death saves show for the player's character; a visible monster shows none of its tracker data
    const [pat, wyrm] = view.combatants;
    expect(pat.dying).toEqual({ successes: 0, failures: 1, status: 'dying' });
    expect(wyrm).toEqual({ id: wyrm.id, name: 'Wyrm', kind: 'monster', initiative: 12, hp: null, health: 'down', conditions: [], dying: null, readied: null });
    expect(JSON.stringify(view)).not.toMatch(/legendary|resistance|recharge|inLair|tieRank|SENTINEL|trigger/i);
  });

  it('keeps tracker rule data out of the player event stream and the DM-only rolls out of player events', async () => {
    const url = `http://localhost${base()}/trackers/${ids['tracker']}/events?view=player`;
    const stream = await player.app.request(url, { headers: { cookie: player.cookie, origin: 'http://localhost', host: 'localhost' } });
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    await reader.read(); // the snapshot
    const wyrm = (await dm.get(`${base()}/trackers/${ids['tracker']}`)).body.state.combatants.find((c: { name: string }) => c.name === 'Wyrm').id;
    // Heal the wyrm and cycle the turns until it acts, so its spent breath rolls
    const res = await dm.post(`${base()}/trackers/${ids['tracker']}/actions`, { type: 'legendaryResist', id: wyrm, undo: true });
    expect(res.status).toBe(200);
    const event = decoder.decode((await reader.read()).value);
    await reader.cancel();
    expect(event).toContain('event: state');
    expect(event).not.toMatch(SENTINEL);
    expect(event).not.toMatch(/legendary|resistance|recharge|rolls|inLair|tieRank/i);
  });

  it('sends recharge rolls to the DM only', async () => {
    const tid = ids['tracker'];
    const state = (await dm.get(`${base()}/trackers/${tid}`)).body.state as { combatants: { id: string; name: string }[] };
    const wyrm = state.combatants.find((c) => c.name === 'Wyrm')!.id;
    const stream = await player.app.request(`http://localhost${base()}/trackers/${tid}/events?view=player`, { headers: { cookie: player.cookie, origin: 'http://localhost', host: 'localhost' } });
    const reader = stream.body!.getReader();
    await reader.read(); // the snapshot
    // The breath is spent: the wyrm's turn rolls it, the DM response carries the roll
    const actions = [{ type: 'start' }, { type: 'next' }, { type: 'next' }, { type: 'next' }];
    const rolls: { combatantId: string; name: string; min: number }[] = [];
    const events: string[] = [];
    for (const action of actions) {
      const res = await dm.post(`${base()}/trackers/${tid}/actions`, action);
      expect(res.status).toBe(200);
      rolls.push(...(res.body.rolls ?? []));
      events.push(new TextDecoder().decode((await reader.read()).value));
    }
    await reader.cancel();
    expect(rolls).toHaveLength(1);
    expect(rolls[0]).toMatchObject({ combatantId: wyrm, name: 'SENTINEL breath', min: 5 });
    expect(events.join('')).not.toMatch(/SENTINEL|roll|breath/i);
    expect(JSON.stringify((await player.get(`${base()}/trackers/${tid}/player`)).body)).not.toMatch(/SENTINEL|roll/i);
  });

  it('counts only the pages the viewer may see in the campaign list and in list_campaigns', async () => {
    const countIn = (list: { id: string; pageCount: number }[]) => list.find((c) => c.id === campaignId)!.pageCount;
    const visibleToPlayer = (await player.get(`${base()}/pages`)).body.pages.length as number;
    const live = (await dm.get(`${base()}/pages`)).body.pages.length as number;
    expect(live).toBeGreaterThan(visibleToPlayer); // the sentinel hidden pages exist
    const playerList = (await player.get('/api/campaigns')).body.campaigns;
    const dmList = (await dm.get('/api/campaigns')).body.campaigns;
    expect(countIn(playerList)).toBe(visibleToPlayer);
    expect(countIn(dmList)).toBe(live);
    const pages = async (client: TestClient) => {
      const res = await callTool(await mcpClient(app, await makeToken(client, 'read')), 'list_campaigns');
      return (res.data as { id: string; pages: number }[]).find((c) => c.id === campaignId)!.pages;
    };
    expect(await pages(player)).toBe(visibleToPlayer);
    expect(await pages(dm)).toBe(live);
  });

  it('keeps DM-only columns, sort fields and linked page ids out of query blocks and rows', async () => {
    const queryBlock = (body: { content: { type: string; attrs: Record<string, unknown> }[] }) => body.content.find((b) => b.type === 'query')!.attrs;
    const board = (await player.get(`${base()}/pages/${ids['board']}`)).body;
    const attrs = queryBlock(board.body);
    // Visible keys stay, in order; the DM-only property, the DM-only facet field and the sort on them go
    expect(attrs['columns']).toEqual(['prop.mood', 'prop.contact', 'updatedAt']);
    expect(attrs['filter']).toMatchObject({ sort: { field: 'title', dir: 'asc' } });
    expect(attrs['view']).toBe('table');
    const raw = JSON.stringify(board);
    expect(raw).not.toMatch(SENTINEL);
    expect(raw).not.toContain('statblockUid');
    // The DM's own copy is untouched
    const asDm = queryBlock((await dm.get(`${base()}/pages/${ids['board']}`)).body.body);
    expect(asDm['columns']).toEqual(['prop.sentinel_stash', 'facet.statblockUid', 'prop.mood', 'prop.contact', 'updatedAt']);

    // The query response: no sentinel value, and the property link to the hidden page is cleared
    const res = await player.post(`${base()}/query`, { filter: { sort: { field: 'prop.sentinel_stash', dir: 'desc' } } });
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(SENTINEL);
    expect(text).not.toContain(ids['hidden']);
    const town = (res.body.rows as { id: string; props: Record<string, unknown> }[]).find((r) => r.id === ids['town'])!;
    expect(town.props).toEqual({ mood: 'calm' });
    // The same page link is still there for the DM
    const dmTown = ((await dm.post(`${base()}/query`, { filter: {} })).body.rows as { id: string; props: Record<string, unknown> }[]).find((r) => r.id === ids['town'])!;
    expect(dmTown.props['contact']).toBe(ids['hidden']);
  });

  it('shows the DM everything (the projection is for players only)', async () => {
    const town = (await dm.get(`${base()}/pages/${ids['town']}`)).body;
    expect(JSON.stringify(town)).toContain('SENTINEL dm paragraph');
    expect(town.props.secret_motive).toBe('SENTINEL motive');
    expect(town.props).not.toHaveProperty('gone_ledger'); // a deleted definition is gone for the DM too
  });
});

describe('sorting a query on a page link orders by the target title', () => {
  /** A fresh campaign (so the shared fixture and the sentinel crawl are untouched): a player, link rows and their targets. */
  async function world(targets: Record<string, { title: string; visibility?: 'all' | 'dm' }>, rows: Record<string, string | null>, who = 'sorter') {
    const cid = (await dm.post('/api/campaigns', { name: `Sort ${who}`, ruleset: '2014' })).body.id as string;
    const b = `/api/campaigns/${cid}`;
    const tok = (await dm.post(`${b}/invites`, { role: 'player' })).body.token as string;
    expect((await player.post(`/api/invites/${tok}/accept`)).status).toBe(200);
    const pl = player;
    const prop = await dm.post(`${b}/properties`, { label: 'Contact', type: 'pageLink' });
    expect(prop.status).toBe(201);
    const target: Record<string, string> = {};
    for (const [k, t] of Object.entries(targets)) target[k] = (await dm.post(`${b}/pages`, { title: t.title, visibility: t.visibility ?? 'all' })).body.id;
    for (const [title, t] of Object.entries(rows)) {
      const made = await dm.post(`${b}/pages`, { title, visibility: 'all', tags: ['row'] });
      expect(made.status).toBe(201);
      if (t) expect((await dm.patch(`${b}/pages/${made.body.id}`, { revision: made.body.revision, props: { contact: target[t] } })).status).toBe(200);
    }
    const sort = (c: TestClient, field: string, dir: 'asc' | 'desc') =>
      c.post(`${b}/query`, { filter: { tags: ['row'], sort: { field, dir } } }).then((r) => (r.body.rows as { title: string }[]).map((x) => x.title));
    return { b, target, pl, sort };
  }

  it('DM: target title asc and desc, accents and numbers, dead targets last both ways, ties by row title', async () => {
    const w = await world(
      { a: { title: 'Room 10' }, b: { title: 'Room 2' }, c: { title: 'Émile' }, d: { title: 'Zed' }, gone: { title: 'Aaa trashed' } },
      { r10: 'a', r2: 'b', rE: 'c', rZ: 'd', rTie: 'd', rGone: 'gone', rNone: null },
      'dmsort',
    );
    expect((await dm.delete(`${w.b}/pages/${w.target['gone']}`)).status).toBe(200);
    expect(await w.sort(dm, 'prop.contact', 'asc')).toEqual(['rE', 'r2', 'r10', 'rTie', 'rZ', 'rGone', 'rNone']);
    expect(await w.sort(dm, 'prop.contact', 'desc')).toEqual(['rTie', 'rZ', 'r10', 'r2', 'rE', 'rGone', 'rNone']);
  });

  it('DM: a facet page link (quest giver) sorts by the giver title too', async () => {
    const cid = (await dm.post('/api/campaigns', { name: 'Sort facet', ruleset: '2014' })).body.id as string;
    const b = `/api/campaigns/${cid}`;
    const npc = async (title: string) => (await dm.post(`${b}/pages`, { type: 'npc', title, visibility: 'all' })).body.id as string;
    const zed = await npc('Zed');
    const amy = await npc('Amy');
    for (const [title, giver] of [['Q first', zed], ['Q second', amy]] as const) {
      expect((await dm.post(`${b}/pages`, { type: 'quest', title, visibility: 'all', tags: ['row'], facet: { giverPageId: giver } })).status).toBe(201);
    }
    const rows = (await dm.post(`${b}/query`, { filter: { tags: ['row'], sort: { field: 'facet.giverPageId', dir: 'asc' } } })).body.rows as { title: string }[];
    expect(rows.map((r) => r.title)).toEqual(['Q second', 'Q first']);
  });

  const hiddenWorld = (hiddenA: string, hiddenB: string, who: string) =>
    world(
      { vis: { title: 'Middle' }, h1: { title: hiddenA, visibility: 'dm' }, h2: { title: hiddenB, visibility: 'dm' }, v2: { title: 'Alpha' } },
      { 'Row visible mid': 'vis', 'Row hidden one': 'h1', 'Row hidden two': 'h2', 'Row visible alpha': 'v2', 'Row empty': null },
      who,
    );

  it('player: rows with a hidden target sort last in both directions, in the order of their own titles', async () => {
    const w = await hiddenWorld('Aboleth', 'Zombie', 'hiddensort');
    expect(await w.sort(w.pl, 'prop.contact', 'asc')).toEqual(['Row visible alpha', 'Row visible mid', 'Row empty', 'Row hidden one', 'Row hidden two']);
    expect(await w.sort(w.pl, 'prop.contact', 'desc')).toEqual(['Row visible mid', 'Row visible alpha', 'Row empty', 'Row hidden one', 'Row hidden two']);
    // the DM sees the real order
    expect(await w.sort(dm, 'prop.contact', 'asc')).toEqual(['Row hidden one', 'Row visible alpha', 'Row visible mid', 'Row hidden two', 'Row empty']);
  });

  it('LEAK TEST: swapping the titles of hidden targets does not change the player order', async () => {
    const one = await hiddenWorld('Aboleth', 'Zombie', 'leakone');
    const two = await hiddenWorld('Zombie', 'Aboleth', 'leaktwo');
    for (const dir of ['asc', 'desc'] as const) {
      const a = await one.sort(one.pl, 'prop.contact', dir);
      expect(await two.sort(two.pl, 'prop.contact', dir)).toEqual(a);
    }
    // for the DM the same swap does change the order (so the fixtures are not trivially equal)
    expect(await one.sort(dm, 'prop.contact', 'asc')).not.toEqual(await two.sort(dm, 'prop.contact', 'asc'));
  });

  it('player: a quest-giver facet sorts the same way (swap, trashed target, selected viewer, co-DM sees the DM order)', async () => {
    const run = async (hiddenA: string, hiddenB: string, who: string) => {
      const cid = (await dm.post('/api/campaigns', { name: `Sort facet ${who}`, ruleset: '2014' })).body.id as string;
      const b = `/api/campaigns/${cid}`;
      expect((await player.post(`/api/invites/${(await dm.post(`${b}/invites`, { role: 'player' })).body.token}/accept`)).status).toBe(200);
      const codmTok = (await dm.post(`${b}/invites`, { role: 'codm' })).body.token as string;
      const coDm = (await join(codmTok, `co${who}`)).client;
      const npc = async (title: string, visibility: 'all' | 'dm' | 'selected') => {
        const made = (await dm.post(`${b}/pages`, { type: 'npc', title, visibility })).body;
        if (visibility === 'selected') expect((await dm.patch(`${b}/pages/${made.id}`, { revision: made.revision, viewers: [playerId] })).status).toBe(200);
        return made.id as string;
      };
      const g = {
        h1: await npc(hiddenA, 'dm'),
        h2: await npc(hiddenB, 'dm'),
        mid: await npc('Middle', 'all'),
        sel: await npc('Gnoll', 'selected'),
        gone: await npc('Aaa trashed', 'all'),
        other: await npc('Nobody sees me', 'dm'),
      };
      for (const [title, giver] of [['Q h1', g.h1], ['Q h2', g.h2], ['Q mid', g.mid], ['Q sel', g.sel], ['Q gone', g.gone], ['Q none', null]] as const) {
        expect((await dm.post(`${b}/pages`, { type: 'quest', title, visibility: 'all', tags: ['row'], facet: giver ? { giverPageId: giver } : {} })).status).toBe(201);
      }
      expect((await dm.delete(`${b}/pages/${g.gone}`)).status).toBe(200);
      const sort = (c: TestClient, dir: 'asc' | 'desc') =>
        c.post(`${b}/query`, { filter: { tags: ['row'], sort: { field: 'facet.giverPageId', dir } } }).then((r) => (r.body.rows as { title: string }[]).map((x) => x.title));
      return { sort, coDm };
    };
    const one = await run('Aboleth', 'Zombie', 'one');
    const two = await run('Zombie', 'Aboleth', 'two');
    // the selected-viewer target (Gnoll) is readable, so it sorts first; hidden and trashed targets sort as empty, by row title
    expect(await one.sort(player, 'asc')).toEqual(['Q sel', 'Q mid', 'Q gone', 'Q h1', 'Q h2', 'Q none']);
    expect(await one.sort(player, 'desc')).toEqual(['Q mid', 'Q sel', 'Q gone', 'Q h1', 'Q h2', 'Q none']);
    for (const dir of ['asc', 'desc'] as const) expect(await two.sort(player, dir)).toEqual(await one.sort(player, dir));
    // a co-DM sees the DM order, which does depend on the hidden titles
    expect(await one.sort(one.coDm, 'asc')).toEqual(await one.sort(dm, 'asc'));
    expect(await one.sort(dm, 'asc')).not.toEqual(await two.sort(dm, 'asc'));
  });

  it('player: a reveal changes the order', async () => {
    const w = await hiddenWorld('Aboleth', 'Zombie', 'revealsort');
    const before = await w.sort(w.pl, 'prop.contact', 'asc');
    const page = (await dm.get(`${w.b}/pages/${w.target['h1']}`)).body;
    expect((await dm.patch(`${w.b}/pages/${w.target['h1']}`, { revision: page.revision, visibility: 'all' })).status).toBe(200);
    const after = await w.sort(w.pl, 'prop.contact', 'asc');
    expect(after).not.toEqual(before);
    expect(after).toEqual(['Row hidden one', 'Row visible alpha', 'Row visible mid', 'Row empty', 'Row hidden two']);
  });
});

describe('what players may change', () => {
  it('edits their own character without losing the DM’s hidden notes', async () => {
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    expect(JSON.stringify(mine.body)).not.toMatch(SENTINEL);
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, {
      revision: mine.revision,
      body: { ...mine.body, content: [...mine.body.content, para('I found a sword.')] },
      facet: { hpCurrent: 9 },
    });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(SENTINEL);
    const asDm = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    const lines = JSON.stringify(asDm.body);
    expect(lines).toContain('SENTINEL dm note about Pat');
    expect(lines).toContain('I found a sword.');
    expect(asDm.facet.hpCurrent).toBe(9);
  });

  it('a stale player save gets a 409 whose current page is projected (F1.2)', async () => {
    // A fresh character page owned by the player, with a DM-only note the player must never receive
    const created = await dm.post(`${base()}/pages`, { type: 'pc', title: 'Stale', body: doc(para('Shared line'), para('sentinel stale note', { visibility: 'dm' })) });
    expect(created.status).toBe(201);
    const pageId = created.body.id as string;
    const asDm = (await dm.get(`${base()}/pages/${pageId}`)).body;
    expect((await dm.patch(`${base()}/pages/${pageId}`, { revision: asDm.revision, facet: { playerUserId: playerId } })).status).toBe(200);
    const mine = (await player.get(`${base()}/pages/${pageId}`)).body;
    expect(JSON.stringify(mine)).not.toMatch(SENTINEL);
    // A first save succeeds and raises the revision; the same save again with the old revision is a 409
    const first = await player.patch(`${base()}/pages/${pageId}`, { revision: mine.revision, facet: { hpCurrent: 5 } });
    expect(first.status).toBe(200);
    const stale = await player.patch(`${base()}/pages/${pageId}`, { revision: mine.revision, facet: { hpCurrent: 5 } });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('This page was changed by someone else');
    expect(JSON.stringify(stale.body)).not.toMatch(SENTINEL);
    // The DM's own stale save still answers with the full page (DMs may see everything)
    const dmStale = await dm.patch(`${base()}/pages/${pageId}`, { revision: mine.revision, facet: { hpCurrent: 5 } });
    expect(dmStale.status).toBe(409);
    expect(JSON.stringify(dmStale.body)).toMatch(SENTINEL);
    // Leave no live page behind: later tests assert exact owner and character lists
    expect((await dm.delete(`${base()}/pages/${pageId}`)).status).toBe(200);
  });

  it('keeps a DM-only child when the player saves its callout without content', async () => {
    const callout = { type: 'callout', content: [para('Shared tip'), para('SENTINEL callout dm child', { visibility: 'dm' })] };
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, callout] } })).status).toBe(200);
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const content = mine.body.content.map((b: { type: string }) => {
      if (b.type !== 'callout') return b;
      const { content: _gone, ...bare } = b as Record<string, unknown>;
      return bare;
    });
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(SENTINEL);
    expect(JSON.stringify((await dm.get(`${base()}/pages/${ids['pc']}`)).body.body)).toContain('SENTINEL callout dm child');
  });

  it('keeps the DM’s link to a hidden page when the player edits another paragraph', async () => {
    const link = { type: 'paragraph', content: [{ type: 'text', text: 'Owes a favour to ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'a stranger' } }] };
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, link, para('Second wind')] } })).status).toBe(200);

    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    expect(JSON.stringify(mine.body)).not.toContain(ids['hidden']);
    const content = mine.body.content.map((b: { content?: { text?: string }[] }) => (b.content?.[0]?.text === 'Second wind' ? para('Second wind (edited)') : b));
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(ids['hidden']);

    const asDm = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect(JSON.stringify(asDm.body)).toContain('Second wind (edited)');
    expect(JSON.stringify(asDm.body)).toContain(`"pageId":"${ids['hidden']}"`);
  });

  it('keeps the DM’s link to a hidden page when the player bolds its label', async () => {
    const link = { type: 'paragraph', content: [{ type: 'text', text: 'Fears ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'a rival' } }, { type: 'text', text: ' most' }] };
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, link] } })).status).toBe(200);

    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    expect(JSON.stringify(mine.body)).not.toContain(ids['hidden']);
    const bolded = { type: 'paragraph', content: [{ type: 'text', text: 'Fears ' }, { type: 'text', text: 'a rival', marks: [{ type: 'bold' }] }, { type: 'text', text: ' most' }] };
    const content = mine.body.content.map((b: { content?: { text?: string }[] }) => (b.content?.[0]?.text === 'Fears ' ? { ...b, content: bolded.content } : b));
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(ids['hidden']);

    const asDm = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect(JSON.stringify(asDm.body)).toContain(`"pageId":"${ids['hidden']}","label":"a rival"`);
  });

  it('keeps the DM’s link to a hidden page when the player moves its paragraph into a container and back out', async () => {
    const link = { type: 'paragraph', attrs: { id: 'mv-link' }, content: [{ type: 'text', text: 'Hates ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'the baron' } }] };
    const box = { type: 'callout', attrs: { id: 'mv-box' }, content: [para('Box tip')] };
    const dmBefore = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: dmBefore.revision, body: { ...dmBefore.body, content: [...dmBefore.body.content, link, box] } })).status).toBe(200);
    const move = async (edit: (content: { attrs?: { id?: string }; content?: unknown[] }[]) => unknown[]) => {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      expect(JSON.stringify(mine.body)).not.toContain(ids['hidden']);
      const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: edit(mine.body.content) } });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(ids['hidden']);
      return JSON.stringify((await dm.get(`${base()}/pages/${ids['pc']}`)).body.body);
    };
    const hiddenLink = `"pageId":"${ids['hidden']}","label":"the baron"`;
    const into = await move((content) => {
      const mover = content.find((b) => b.attrs?.id === 'mv-link')!;
      return content.filter((b) => b !== mover).map((b) => (b.attrs?.id === 'mv-box' ? { ...b, content: [...b.content!, mover] } : b));
    });
    expect(into.split(hiddenLink).length - 1).toBe(1);
    const out = await move((content) => {
      const boxNow = content.find((b) => b.attrs?.id === 'mv-box')!;
      const mover = boxNow.content!.find((b) => (b as { attrs?: { id?: string } }).attrs?.id === 'mv-link')!;
      return [...content.map((b) => (b === boxNow ? { ...b, content: boxNow.content!.filter((c) => c !== mover) } : b)), mover];
    });
    expect(out.split(hiddenLink).length - 1).toBe(1);
  });

  it('refuses malformed or absurdly deep bodies with the same 400 whether or not the page holds hidden data', async () => {
    const deep = `${'{"type":"callout","content":['.repeat(3000)}{"type":"paragraph"}${']}'.repeat(3000)}`;
    const shapes: unknown[] = [{ type: 'paragraph', content: [null] }, { type: 'paragraph', content: {} }, { type: 'callout', content: 'x' }, null, [], 'DEEP'];
    const submit = async (shape: unknown) => {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      const json = JSON.stringify({ revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, shape] } }).replace('"DEEP"', deep);
      const res = await player.app.request(`http://localhost${base()}/pages/${ids['pc']}`, { method: 'PATCH', headers: { origin: 'http://localhost', host: 'localhost', cookie: player.cookie, 'content-type': 'application/json' }, body: json });
      return { status: res.status, body: await res.json() };
    };
    const first = await Promise.all(shapes.map(submit));
    expect(first.map((r) => r.status)).toEqual(shapes.map(() => 400));
    const hasHidden = JSON.stringify((await dm.get(`${base()}/pages/${ids['pc']}`)).body.body);
    expect(hasHidden).toMatch(SENTINEL);
    const second = await Promise.all(shapes.map(submit));
    expect(second.map((r) => r.status)).toEqual(shapes.map(() => 400));
    expect(second.map((r) => r.body)).toEqual(first.map((r) => r.body));
    expect(new Set(first.map((r) => JSON.stringify(r.body))).size).toBe(1);
    expect(JSON.stringify(first.map((r) => r.body))).not.toMatch(SENTINEL);
  });

  it('does not graft the DM’s hidden children into a paragraph that reuses a container’s id', async () => {
    const box = { type: 'callout', attrs: { id: 'swap-box' }, content: [para('Shown line'), para('SENTINEL swap child', { visibility: 'dm' })] };
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, box] } })).status).toBe(200);
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const content = mine.body.content.map((b: { attrs?: { id?: string } }) => (b.attrs?.id === 'swap-box' ? { type: 'paragraph', attrs: { id: 'swap-box' }, content: [{ type: 'text', text: 'Now a paragraph' }] } : b));
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(SENTINEL);
    expect(JSON.stringify((await player.get(`${base()}/pages/${ids['pc']}`)).body)).not.toMatch(SENTINEL);
    expect(JSON.stringify((await dm.get(`${base()}/pages/${ids['pc']}`)).body.body)).toContain('SENTINEL swap child');
  });

  it('keeps the DM’s hidden child once and shows players nothing when a container’s id is forged inside another block', async () => {
    const wrappers: [string, (inner: unknown) => unknown][] = [
      ['paragraph', (inner) => ({ type: 'paragraph', content: [inner] })],
      ['heading', (inner) => ({ type: 'heading', attrs: { level: 2 }, content: [inner] })],
      ['bulletList', (inner) => ({ type: 'bulletList', content: [inner] })],
      ['listItem', (inner) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [inner] }] })],
      ['tableCell', (inner) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [inner] }] }] })],
    ];
    for (const [name, wrap] of wrappers) {
      const boxId = `fg-${name}`;
      const box = { type: 'callout', attrs: { id: boxId }, content: [para('Shown line'), para(`SENTINEL forged ${name}`, { visibility: 'dm' })] };
      const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
      expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, box] } })).status).toBe(200);
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      const forged = { type: 'callout', attrs: { id: boxId }, content: [] };
      const content = mine.body.content.map((b: { attrs?: { id?: string } }) => (b.attrs?.id === boxId ? wrap(forged) : b));
      const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content } });
      expect(res.status, name).toBe(200);
      expect(JSON.stringify(res.body), name).not.toMatch(SENTINEL);
      expect(JSON.stringify((await player.get(`${base()}/pages/${ids['pc']}`)).body), name).not.toMatch(SENTINEL);
      const stored = JSON.stringify((await dm.get(`${base()}/pages/${ids['pc']}`)).body.body);
      expect(stored.split(`SENTINEL forged ${name}`).length - 1, name).toBe(1);
    }
  });

  it('refuses a body whose hidden content would be cut off by the depth limit, with the same 400 at every depth over it', async () => {
    const hiddenChain = { type: 'callout', attrs: { id: 'dh' }, content: [{ type: 'callout', content: [{ type: 'callout', content: [{ type: 'callout', content: [para('SENTINEL deep child')] }] }] }] };
    const box = { type: 'callout', attrs: { id: 'dc', visibility: 'inherit' }, content: [para('Visible in dc'), { ...hiddenChain, attrs: { id: 'dh', visibility: 'dm' } }] };
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, box] } })).status).toBe(200);
    // The player moves dc under `levels` new callouts
    const nest = async (levels: number) => {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      const rest = mine.body.content.filter((b: { attrs?: { id?: string } }) => b.attrs?.id !== 'dc');
      const dc = mine.body.content.find((b: { attrs?: { id?: string } }) => b.attrs?.id === 'dc');
      const json = JSON.stringify({ revision: mine.revision, body: { ...mine.body, content: [...rest, 'DEEP'] } }).replace(
        '"DEEP"',
        `${'{"type":"callout","content":['.repeat(levels)}${JSON.stringify(dc)}${']}'.repeat(levels)}`,
      );
      const res = await player.app.request(`http://localhost${base()}/pages/${ids['pc']}`, { method: 'PATCH', headers: { origin: 'http://localhost', host: 'localhost', cookie: player.cookie, 'content-type': 'application/json' }, body: json });
      return { status: res.status, body: await res.json() };
    };
    const results = new Map<number, { status: number; body: unknown }>();
    // The one that is accepted goes last: it changes the page
    for (const levels of [35, 36, 38, 40, 41, 45, 90, 34]) results.set(levels, await nest(levels));
    // dc ends up `levels` deep and its hidden chain reaches 5 below it; a paragraph deeper than 39 would lose its text: 35 to 38 are refused only because of what the merge adds, 40 and over because of what the player sent
    expect([...results].map(([levels, r]) => [levels, r.status === 200])).toEqual([[35, false], [36, false], [38, false], [40, false], [41, false], [45, false], [90, false], [34, true]]);
    const refused = [...results.values()].filter((r) => r.status === 400);
    expect(new Set(refused.map((r) => JSON.stringify(r.body))).size).toBe(1);
    expect(JSON.stringify([...results.values()].map((r) => r.body))).not.toMatch(SENTINEL);
    expect(JSON.stringify((await dm.get(`${base()}/pages/${ids['pc']}`)).body.body)).toContain('SENTINEL deep child');
  });

  it('does not store a player’s forged pageEmbed to a hidden page', async () => {
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const forged = { type: 'pageEmbed', attrs: { pageId: ids['hidden'], mode: 'card' } };
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, forged] } });
    expect(res.status).toBe(200);
    const stored = (await dm.get(`${base()}/pages/${ids['pc']}`)).body.body.content as { type: string }[];
    expect(stored.some((b) => b.type === 'pageEmbed')).toBe(false);
    const backlinks = (await dm.get(`${base()}/pages/${ids['hidden']}/backlinks`)).body;
    const fromPc = (backlinks.backlinks as { id: string; kinds: string[] }[]).find((b) => b.id === ids['pc']);
    expect(fromPc?.kinds ?? []).not.toContain('embed');
  });

  it('answers a page-link property to a hidden, selected-other, missing, other-campaign or trashed page identically', async () => {
    const other = await dm.post('/api/campaigns', { name: 'Elsewhere', ruleset: '2014' });
    const foreign = (await dm.post(`/api/campaigns/${other.body.id}/pages`, { title: 'Foreign', visibility: 'all' })).body.id as string;
    const tries = [ids['hidden']!, ids['selectedOther']!, ids['trashed']!, foreign, 'no-such-page-id'];
    const results: { status: number; body: string }[] = [];
    for (const id of tries) {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, props: { contact: id } });
      results.push({ status: res.status, body: JSON.stringify(res.body).split(id).join('<id>') });
    }
    expect(results[0]!.status).toBe(400);
    for (const r of results) expect(r).toEqual(results[0]);
    // Nothing was stored: the DM sees no link on the character
    expect((await dm.get(`${base()}/pages/${ids['pc']}`)).body.props.contact ?? null).toBeNull();
    // A visible page still works, including one shared with this player alone
    for (const id of [ids['town']!, ids['selectedMe']!]) {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      const ok = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, props: { contact: id } });
      expect(ok.status).toBe(200);
      expect(ok.body.props.contact).toBe(id);
    }
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, props: { contact: null } })).status).toBe(200);
  });

  it('answers a hidden page of the wrong type for a facet link like a missing page (visibility is checked before type)', async () => {
    // No player-editable page has a facet pageLink field today (a PC has none), so this pins the order at the service
    // seam: a type check first would tell a player that a hidden faction exists
    const faction = (await dm.post(`${base()}/pages`, { type: 'faction', title: 'SENTINEL hidden faction', visibility: 'dm' })).body.id as string;
    const npc = (await dm.post(`${base()}/pages`, { type: 'npc', title: 'Facet probe', visibility: 'all' })).body;
    const visible = services.visibility.visiblePageIds(campaignId, viewerOf(playerId, 'player'));
    expect(visible.has(faction)).toBe(false);
    const ctx = contextFor(playerId, { source: 'web' }, 'edit');
    const answer = (id: string) => {
      try {
        services.pages.update(campaignId, npc.id, { revision: npc.revision, facet: { factionPageId: id } }, ctx, visible);
      } catch (err) {
        return `${(err as { status?: number }).status} ${(err as Error).message}`.split(id).join('<id>');
      }
      return 'stored';
    };
    const missing = answer('no-such-page-id');
    expect(missing).toMatch(/not found in this campaign/);
    expect(answer(faction)).toBe(missing);
    // A hidden page of the WRONG type is the case that pins the order: a type check first would answer "must be a faction"
    expect(answer(ids['hidden']!)).toBe(missing);
    // The DM's own write still gets the type error: the order only matters for players
    expect(() => services.pages.update(campaignId, npc.id, { revision: npc.revision, facet: { factionPageId: ids['town']! } }, contextFor(playerId, { source: 'web' }, 'edit'))).toThrow(/must be a faction/);
  });

  it('refuses an over-long paragraph the same way whether or not the page holds hidden links', async () => {
    const long = { type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(100_001) }] };
    const submit = async () => {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      return player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, long] } });
    };
    const first = await submit();
    expect(first.status).toBe(400);
    const links = Array.from({ length: 50 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'a' } }] }));
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, ...links] } })).status).toBe(200);
    const second = await submit();
    expect(second.status).toBe(400);
    expect(second.body).toEqual(first.body);
  });

  it('counts the labels of forged links, with the same 400 whether or not the page holds hidden links', async () => {
    const forged = Array.from({ length: 3 }, (_, i) => ({ type: 'pageLink', attrs: { pageId: `forged-${i}`, label: 'L'.repeat(40_000) } }));
    const submit = async () => {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      return player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, { type: 'paragraph', content: forged }] } });
    };
    const first = await submit();
    expect(first.status).toBe(400);
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    const links = Array.from({ length: 30 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'a' } }] }));
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, ...links] } })).status).toBe(200);
    const second = await submit();
    expect(second.status).toBe(400);
    expect(second.body).toEqual(first.body);
  });

  it('refuses text that is not a string with the same 400 whether or not the page holds hidden links', async () => {
    const submit = async (text: unknown) => {
      const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
      return player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, { type: 'paragraph', content: [{ type: 'text', text }] }] } });
    };
    const bad = [['b'.repeat(1000), 'a'], { x: 1 }];
    const first = await Promise.all(bad.map(submit));
    expect(first.map((r) => r.status)).toEqual([400, 400]);
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    const links = Array.from({ length: 30 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'pageLink', attrs: { pageId: ids['hidden'], label: 'a' } }] }));
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, ...links] } })).status).toBe(200);
    const second = await Promise.all(bad.map(submit));
    expect(second.map((r) => r.status)).toEqual([400, 400]);
    expect(second.map((r) => r.body)).toEqual(first.map((r) => r.body));
  });

  it('lets a player save an existing long paragraph unchanged, but not change it', async () => {
    const big = { type: 'paragraph', attrs: { id: 'bigpara' }, content: [{ type: 'text', text: 'a'.repeat(90_000) }, { type: 'text', text: 'b'.repeat(90_000), marks: [{ type: 'bold' }] }] };
    const before = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: before.revision, body: { ...before.body, content: [...before.body.content, big] } })).status).toBe(200);
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: mine.body })).status).toBe(200);
    const again = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const grown = again.body.content.map((b: { attrs?: { id?: string }; content: unknown[] }) => (b.attrs?.id === 'bigpara' ? { ...b, content: [...b.content, { type: 'text', text: 'c' }] } : b));
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: again.revision, body: { ...again.body, content: grown } })).status).toBe(400);
    // The same long text copied into another block is refused
    const copied = { type: 'paragraph', attrs: { id: 'copycat' }, content: again.body.content.find((b: { attrs?: { id?: string } }) => b.attrs?.id === 'bigpara').content };
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: again.revision, body: { ...again.body, content: [...again.body.content, copied] } })).status).toBe(400);
    const cleaned = (await dm.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await dm.patch(`${base()}/pages/${ids['pc']}`, { revision: cleaned.revision, body: { ...cleaned.body, content: cleaned.body.content.filter((b: { attrs?: { id?: string } }) => b.attrs?.id !== 'bigpara') } })).status).toBe(200);
  });

  it('refuses a player’s page save over the request size limit', async () => {
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const paragraphs = Array.from({ length: 30 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(90_000) }] }));
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, ...paragraphs] } });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('too large');
  });

  it('a player cannot reveal: a submitted new block with revealed:true is stored unrevealed', async () => {
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const forged = { type: 'secret', attrs: { id: 'forged1', revealed: true }, content: [para('Forged secret', { revealed: true })] };
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, body: { ...mine.body, content: [...mine.body.content, forged] } });
    expect(res.status).toBe(200);
    const stored = (await dm.get(`${base()}/pages/${ids['pc']}`)).body.body.content as { attrs?: { revealed?: boolean }; content?: { attrs?: { revealed?: boolean } }[] }[];
    const added = stored.find((b) => JSON.stringify(b).includes('Forged secret'))!;
    expect(added.attrs?.revealed).toBeFalsy();
    expect(added.content![0]!.attrs?.revealed).toBeFalsy();
  });

  it('does not strip the DM’s hidden columns when a player saves their page', async () => {
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    const res = await player.patch(`${base()}/pages/${ids['pc']}`, {
      revision: mine.revision,
      body: { ...mine.body, content: [...mine.body.content, para('Edited once more.')] },
    });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(SENTINEL);
    const stored = (await dm.get(`${base()}/pages/${ids['pc']}`)).body.body.content.find((b: { type: string }) => b.type === 'query').attrs;
    expect(stored.columns).toEqual(['prop.sentinel_stash', 'facet.statblockUid', 'prop.mood', 'prop.contact', 'updatedAt']);
    expect(stored.filter.sort).toEqual({ field: 'prop.sentinel_stash', dir: 'desc' });
  });

  it('cannot edit other pages, change visibility, or reassign characters', async () => {
    const town = (await player.get(`${base()}/pages/${ids['town']}`)).body;
    expect((await player.patch(`${base()}/pages/${ids['town']}`, { revision: town.revision, title: 'Mine' })).status).toBe(403);
    expect((await player.patch(`${base()}/pages/${ids['hidden']}`, { revision: 1, title: 'Mine' })).status).toBe(404);
    const mine = (await player.get(`${base()}/pages/${ids['pc']}`)).body;
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, visibility: 'all' })).status).toBe(400);
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, facet: { playerUserId: null } })).status).toBe(400);
    expect((await player.patch(`${base()}/pages/${ids['pc']}`, { revision: mine.revision, props: { secret_motive: 'x' } })).status).toBe(400);
    expect((await player.delete(`${base()}/pages/${ids['pc']}`)).status).toBe(403);
    expect((await player.post(`${base()}/pages/${ids['pc']}/move`, { parentId: null })).status).toBe(403);
    expect((await player.post(`${base()}/properties`, { label: 'X', type: 'text' })).status).toBe(403);
  });

  it('manages only their own character’s belongings', async () => {
    const own = await player.post(`${base()}/inventory/items`, { ownerPageId: ids['pc'], name: 'Lucky coin' });
    expect(own.status).toBe(201);
    expect((await player.post(`${base()}/inventory/items`, { ownerPageId: null, name: 'Party loot' })).status).toBe(403);
    expect((await player.post(`${base()}/inventory/coins`, { ownerPageId: ids['pc'], change: { gp: 5 } })).status).toBe(200);
    expect((await player.post(`${base()}/inventory/coins`, { ownerPageId: null, change: { gp: 5 } })).status).toBe(403);
    // Giving it to the party is fine; taking it back is not
    expect((await player.patch(`${base()}/inventory/items/${own.body.id}`, { ownerPageId: null })).status).toBe(200);
    expect((await player.patch(`${base()}/inventory/items/${own.body.id}`, { ownerPageId: ids['pc'] })).status).toBe(403);
  });

  it('sees unidentified items only as such, and cannot identify them', async () => {
    const inv = (await player.get(`${base()}/inventory`)).body as InventoryDto;
    expect(inv.items.find((i) => i.id === ids['ring'])).toMatchObject({ name: UNIDENTIFIED_ITEM_NAME, itemUid: null, notes: '' });
    expect(inv.owners.map((o) => o.pageId)).toEqual([null, ids['born'], ids['pc']]); // born: the crawl's player character
    expect(Object.keys(inv.coins)).not.toContain(ids['spy']);
    // Handed to the player's character, it is theirs to carry but still not theirs to identify or rename
    expect((await dm.patch(`${base()}/inventory/items/${ids['ring']}`, { ownerPageId: ids['pc'] })).status).toBe(200);
    const moved = await player.patch(`${base()}/inventory/items/${ids['ring']}`, { quantity: 1 });
    expect(moved.status).toBe(200);
    expect(moved.body.item.name).toBe(UNIDENTIFIED_ITEM_NAME);
    expect((await player.patch(`${base()}/inventory/items/${ids['ring']}`, { identified: true })).status).toBe(403);
    expect((await player.patch(`${base()}/inventory/items/${ids['ring']}`, { name: 'Plain ring' })).status).toBe(403);
    expect((await dm.get(`${base()}/inventory`)).body.items.find((i: { id: string }) => i.id === ids['ring']).name).toBe('SENTINEL ring of lies');
  });
});

describe('sentinel crawl: the event stream', () => {
  it('tells a player nothing about what stays hidden, and exactly what became visible to them', async () => {
    const dmId = (await dm.get('/api/auth/me')).body.user.id as string;
    /** Saves the DM's raw version of a page after `change` rewrote its blocks (block ids are kept). */
    const edit = async (key: string, change: (content: Record<string, unknown>[]) => Record<string, unknown>[] | void, extra: object = {}) => {
      const page = (await dm.get(`${base()}/pages/${ids[key]}`)).body;
      const content = structuredClone(page.body.content as Record<string, unknown>[]);
      const res = await dm.patch(`${base()}/pages/${ids[key]}`, { revision: page.revision, body: { type: 'doc', content: change(content) ?? content }, ...extra });
      expect(res.status).toBe(200);
    };
    const secretBlock = { type: 'secret', attrs: { id: 'crawl-secret' }, content: [para('SENTINEL text of the new secret', { id: 'crawl-secret-child' })] };

    const { res, reader } = await openEvents(app, player, campaignId);
    expect(res.status).toBe(200);
    await reader.until((f) => f.event === 'hello');

    // Writes on everything hidden: none of it may produce a frame for the player
    await edit('hidden', (c) => void c.push(para('SENTINEL more hidden text'), { type: 'secret', attrs: { id: 'hidden-secret', revealed: true }, content: [para('SENTINEL revealed on a hidden page')] }));
    await edit('selectedOther', (c) => void c.push(para('SENTINEL for somebody else')), { title: 'SENTINEL selected, retitled', viewers: [dmId] });
    await edit('spy', (c) => void c.push(para('SENTINEL spy notes')), { title: 'SENTINEL spy, retitled' });
    await edit('town', (c) => void c.push(para('SENTINEL fresh DM paragraph', { id: 'crawl-dm', visibility: 'dm' }), secretBlock));
    await edit('childOfHidden', (c) => void c.push(para('A visible edit')));
    const hiddenNew = (await dm.post(`${base()}/pages`, { title: 'SENTINEL brand new hidden page', visibility: 'dm', body: doc(para('SENTINEL body')) })).body.id as string;
    const nobody = (await dm.post(`${base()}/pages`, { title: 'SENTINEL for nobody', visibility: 'selected' })).body.id as string;
    expect(nobody).toBeTruthy();
    // Nothing yet
    expect((await reader.settle(300)).map((f) => f.event)).toEqual(['hello']);

    // What the player is entitled to: a page shared with everyone, and a block revealed on a page they can read
    const handout = (await dm.post(`${base()}/pages`, { title: 'SENTINEL handout title', visibility: 'dm' })).body.id as string;
    const shared = await dm.patch(`${base()}/pages/${handout}`, { revision: 1, visibility: 'all' });
    expect(shared.status).toBe(200);
    await edit('town', (c) => {
      const b = c.find((n) => (n['attrs'] as { id?: string }).id === 'crawl-secret') as { attrs: Record<string, unknown> };
      b.attrs['revealed'] = true;
    });

    const frames = await reader.settle(3000);
    await reader.cancel();
    const wire = frames.map((f) => f.raw).join('\n\n');
    expect(wire).not.toMatch(SENTINEL);
    // No hidden page id anywhere, not even without a marker string
    for (const key of ['hidden', 'selectedOther', 'trashed', 'spy', 'pc', 'ring']) if (ids[key]) expect(wire).not.toContain(ids[key]);
    for (const hiddenId of [hiddenNew, nobody]) expect(wire).not.toContain(hiddenId);
    expect(wire).not.toContain('hidden-secret');
    // Exactly the expected events, and an `id:` only on those
    expect(frames.map((f) => [f.event, JSON.parse(f.data)])).toEqual([
      ['hello', { replayed: false }],
      ['page-shared', { pageId: handout }],
      ['block-revealed', { pageId: ids['town'], blockIds: ['crawl-secret'] }],
    ]);
    expect(frames.filter((f) => f.id).map((f) => f.event)).toEqual(['page-shared', 'block-revealed']);
    expect(reader.frames.filter((f) => f.id === undefined).every((f) => ['hello', 'ping'].includes(f.event))).toBe(true);
  }, 20_000);

  it('regular edits on a page the player can see emit no page-updated to her stream (N2.4, D62)', async () => {
    // Fresh plants, so the leg is self-contained whatever earlier describes left behind
    const open = (await dm.post(`${base()}/pages`, { title: 'N2.4 open page', visibility: 'all', body: doc(para('hello')) })).body;
    const { res, reader } = await openEvents(app, player, campaignId);
    expect(res.status).toBe(200);
    await reader.until((f) => f.event === 'hello');
    // The DM makes a regular body edit and a title edit on a page the player can see
    const page = (await dm.get(`${base()}/pages/${open.id}`)).body;
    const content = structuredClone(page.body.content as Record<string, unknown>[]);
    content.push(para('N2.4 regular edit'));
    expect((await dm.patch(`${base()}/pages/${open.id}`, { revision: page.revision, body: { type: 'doc', content } })).status).toBe(200);
    const page2 = (await dm.get(`${base()}/pages/${open.id}`)).body;
    expect((await dm.patch(`${base()}/pages/${open.id}`, { revision: page2.revision, title: 'N2.4 open page retitled' })).status).toBe(200);
    // The player's stream gains nothing: regular edits are GM-only (D62), even on pages she can see
    expect((await reader.settle(300)).map((f) => f.event)).toEqual(['hello']);
    // Positive controls: the page really is visible to her, and the stream itself works
    expect((await player.get(`${base()}/pages/${open.id}`)).status).toBe(200);
    const handout = (await dm.post(`${base()}/pages`, { title: 'N2.4 handout', visibility: 'dm' })).body.id as string;
    expect((await dm.patch(`${base()}/pages/${handout}`, { revision: 1, visibility: 'all' })).status).toBe(200);
    const frames = await reader.settle(3000);
    await reader.cancel();
    expect(frames.map((f) => f.event)).toEqual(['hello', 'page-shared']);
    expect(JSON.parse(frames[1]!.data)).toEqual({ pageId: handout });
  });
});

describe('sentinel crawl: the activity feed (N2.2)', () => {
  it('player feed: only visible pages, titles included; a DM-only page and its edits never appear', async () => {
    // Fresh plants, so the leg is self-contained whatever earlier describes left visible.
    const hidden = (await dm.post(`${base()}/pages`, { title: 'SENTINEL feed hidden', visibility: 'dm', body: doc(para('SENTINEL feed hidden body')) })).body;
    const open = (await dm.post(`${base()}/pages`, { title: 'Feed handout', visibility: 'all', body: doc(para('hello')) })).body;
    const page = (await dm.get(`${base()}/pages/${hidden.id}`)).body;
    expect((await dm.patch(`${base()}/pages/${hidden.id}`, { revision: page.revision, title: 'SENTINEL feed hidden retitled' })).status).toBe(200);

    const res = await player.get(`${base()}/activity`);
    expect(res.status).toBe(200);
    const wire = JSON.stringify(res.body.entries);
    expect(wire).toContain(open.id); // positive control: a visible page IS in the feed
    expect(wire).not.toContain(hidden.id);
    expect(wire).not.toContain('SENTINEL feed hidden'); // neither title of the DM-only page (substring covers the retitle)
    expect(wire).not.toContain(ids['trashed']); // unconditional (G10.1 review): the fixture always plants it
    // G10.1 review: every branch of the player predicate, both directions — the characterFacets branch had no leg.
    expect(wire).toContain(ids['pc']); // own character (visibility dm, facet → player): the characterFacets branch
    expect(wire).toContain(ids['selectedMe']); // selected-for-me: the pageViewers branch
    for (const key of ['hidden', 'selectedOther', 'spy', 'scout', 'trashed']) expect(wire).not.toContain(ids[key]);
    expect(wire).not.toContain('SENTINEL spy'); // a character facet pointing at the DM, not the player
    expect(wire).not.toContain('SENTINEL unseen scout');
  });

  it('player feed: sharing a page never leaks its DM-era revision titles (G10.1 review blocker)', async () => {
    // Fresh plants, created after the leg above moved the player's marker, so their rows sit above it.
    const p = (await dm.post(`${base()}/pages`, { title: 'SENTINEL flip old title', visibility: 'dm' })).body;
    let cur = (await dm.get(`${base()}/pages/${p.id}`)).body;
    expect((await dm.patch(`${base()}/pages/${p.id}`, { revision: cur.revision, title: 'SENTINEL flip new title' })).status).toBe(200);
    cur = (await dm.get(`${base()}/pages/${p.id}`)).body;
    expect((await dm.patch(`${base()}/pages/${p.id}`, { revision: cur.revision, visibility: 'all' })).status).toBe(200);

    const playerWire = JSON.stringify((await player.get(`${base()}/activity`)).body.entries);
    expect(playerWire).toContain(p.id);
    expect(playerWire).toContain('SENTINEL flip new title'); // the live title
    expect(playerWire).not.toContain('SENTINEL flip old title'); // the DM-era revision title never reaches a player
    // The DM feed keeps the historical titles (game masters may see their own history)
    const dmWire = JSON.stringify((await dm.get(`${base()}/activity`)).body.entries);
    expect(dmWire).toContain('SENTINEL flip old title');
  });

  it('DM feed: trashed pages absent; MCP writes labelled with the token name; players never see the GM-only MCP page', async () => {
    const doomed = (await dm.post(`${base()}/pages`, { title: 'Feed doomed', visibility: 'all' })).body;
    expect((await dm.delete(`${base()}/pages/${doomed.id}`)).status).toBe(200);

    const mcp = await mcpClient(app, await makeToken(dm, 'write', 'Scribe'));
    const created = await callTool(mcp, 'create_page', { campaignId, title: 'Feed scribe page', markdown: 'Hi' });
    expect(created.isError).toBe(false);

    const res = await dm.get(`${base()}/activity`);
    expect(res.status).toBe(200);
    const wire = JSON.stringify(res.body.entries);
    expect(wire).not.toContain(doomed.id); // its create was the newest row before the trash: absent, not just old
    expect(res.body.entries[0]).toMatchObject({ pageId: created.data.id, source: 'mcp', tokenName: 'Scribe', cause: 'create' });

    const playerWire = JSON.stringify((await player.get(`${base()}/activity`)).body.entries);
    expect(playerWire).not.toContain(created.data.id); // GM-only unless visibility is set
  });
});

describe('invites and members', () => {
  it('refuses used up, expired and withdrawn invites, and only the owner invites co-DMs', async () => {
    const once = await invite('player', { maxUses: 1 });
    await join(once, 'quinn');
    const info = await new TestClient(app).get(`/api/invites/${once}`);
    expect(info.body).toMatchObject({ campaignName: 'Secrets', valid: false, reason: 'This invite has been used up' });
    const anon = new TestClient(app);
    expect((await anon.post('/api/auth/register', { token: once, username: 'robin', displayName: 'Robin', password: 'a long enough password' })).status).toBe(400);

    const count = (await dm.get(`${base()}/invites`)).body.invites.length;
    const created = (await dm.post(`${base()}/invites`, { role: 'player' })).body;
    expect((await dm.get(`${base()}/invites`)).body.invites).toHaveLength(count + 1);
    await dm.delete(`${base()}/invites/${created.invite.id}`);
    expect((await anon.get(`/api/invites/${created.token}`)).body.reason).toBe('This invite was withdrawn');
    expect((await anon.get('/api/invites/not-a-real-token-at-all')).status).toBe(404);

    expect((await player.post(`${base()}/invites`, { role: 'player' })).status).toBe(403);
    const coToken = await invite('codm');
    const { client: co } = await join(coToken, 'cody');
    expect((await co.get(`${base()}/encounters`)).status).toBe(200); // co-DMs are game masters
    expect((await co.post(`${base()}/invites`, { role: 'codm' })).status).toBe(403);
    expect((await co.post(`${base()}/invites`, { role: 'player' })).status).toBe(201);
  });

  it('lets an existing user join with a link, and the owner manage roles', async () => {
    const token = await invite();
    const other = (await join(await invite(), 'sam')).client;
    expect((await other.post(`/api/invites/${token}/accept`)).body.campaignId).toBe(campaignId);
    const members = (await dm.get(`${base()}/members`)).body.members as { userId: string; displayName: string; role: string; characters: { title: string }[] }[];
    expect(members[0]!.role).toBe('dm');
    expect(members.find((m) => m.displayName === 'pat')!.characters.map((c) => c.title)).toEqual(['Pat the Brave', 'New character']);
    const sam = members.find((m) => m.displayName === 'sam')!;
    expect((await player.patch(`${base()}/members/${sam.userId}`, { role: 'codm' })).status).toBe(403);
    expect((await dm.patch(`${base()}/members/${sam.userId}`, { role: 'codm' })).status).toBe(200);
    expect((await other.get(`${base()}/encounters`)).status).toBe(200);
    // Leaving unassigns characters; the owner cannot leave
    expect((await player.delete(`${base()}/members/${playerId}`)).status).toBe(204);
    expect((await dm.get(`${base()}/pages/${ids['pc']}`)).body.facet.playerUserId).toBeNull();
    expect((await player.get(base())).status).toBe(404);
    const me = (await dm.get('/api/auth/me')).body.user.id;
    expect((await dm.delete(`${base()}/members/${me}`)).status).toBe(400);
  });
});
