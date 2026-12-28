/**
 * The campaign activity feed (task N2.2; design docs/design/activity-feed.md, decisions D53/D54). DM feed
 * shape, order and keyset pagination; cause/source labels incl. the MCP token name; folding honored; trashed
 * pages and system baselines absent; the player filter and the D54 marker round trip with its throttle.
 * The visibility sentinel legs live in visibility.test.ts.
 */
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { campaignMembers, pageRevisions } from '../src/db/schema';
import { createFixture, createSignedInApp, TestClient, type Fixture, type TestApp } from './helpers';
import { callTool, makeToken, mcpClient } from './mcp-client';

let fx: Fixture;
let app: TestApp;
let dm: TestClient;
let player: TestClient;
let playerId: string;
let dmId: string;
let campaignId: string;
const base = () => `/api/campaigns/${campaignId}`;
const feed = (who: TestClient, q = '') => who.get(`${base()}/activity${q}`);
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: unknown[]) => ({ type: 'doc', content });

async function newPage(body: Record<string, unknown> = {}, who: TestClient = dm) {
  const res = await who.post(`${base()}/pages`, { title: 'Page', ...body });
  expect(res.status).toBe(201);
  return res.body as { id: string; revision: number };
}
async function edit(id: string, patch: Record<string, unknown>, who: TestClient = dm) {
  const cur = (await who.get(`${base()}/pages/${id}`)).body;
  const res = await who.patch(`${base()}/pages/${id}`, { revision: cur.revision, ...patch });
  expect(res.status).toBe(200);
  return res.body as { id: string; revision: number };
}
const markerOf = (userId: string) =>
  fx.db.select({ lastSeenAt: campaignMembers.lastSeenAt }).from(campaignMembers).where(eq(campaignMembers.userId, userId)).get()?.lastSeenAt ?? null;

beforeAll(async () => {
  fx = await createFixture();
  ({ app, client: dm } = await createSignedInApp(fx));
  dmId = (await dm.get('/api/auth/me')).body.user.id;
  campaignId = (await dm.post('/api/campaigns', { name: 'Feed', ruleset: '2014' })).body.id;
  const inv = await dm.post(`${base()}/invites`, { role: 'player' });
  player = new TestClient(app);
  expect((await player.post('/api/auth/register', { token: inv.body.token, username: 'pat', displayName: 'Pat', password: 'a long enough password' })).status).toBe(201);
  playerId = (await player.get('/api/auth/me')).body.user.id;
}, 30_000);
afterAll(() => fx.cleanup());
afterEach(() => vi.restoreAllMocks());

describe('DM feed', () => {
  it('paginates with a unique keyset cursor, newest first, and validates input', async () => {
    // The feed starts empty: no page has been written yet in this file.
    expect((await feed(dm)).body.entries).toEqual([]);
    const created = [];
    for (let i = 1; i <= 5; i++) created.push((await newPage({ title: `P${i}` })).id);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await feed(dm, `?limit=2${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`);
      expect(res.status).toBe(200);
      expect(res.body.entries.length).toBeLessThanOrEqual(2);
      seen.push(...res.body.entries.map((e: { pageId: string }) => e.pageId));
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(seen).toEqual([...created].reverse()); // newest first, no duplicates, none skipped

    for (const bad of ['0', '01', '007', '51', '1e0', '+1', '0x1', '%201', '1.5', 'x']) expect([bad, (await feed(dm, `?limit=${bad}`)).status]).toEqual([bad, 400]);
    for (const bad of ['garbage', '1:2', '1::2', 'abc:def:1', '1:2:3:x', '1:2:3:4:5']) expect([bad, (await feed(dm, `?before=${bad}`)).status]).toEqual([bad, 400]);
  });

  it('carries the entry shape, cause and source labels, newest first', async () => {
    const p = await newPage({ title: 'Inn', body: doc(para('hello')) });
    await edit(p.id, { title: 'Inn 2' });
    const res = await feed(dm);
    expect(res.status).toBe(200);
    expect(res.body.since).toBeNull(); // DM mode carries no marker
    const mine = res.body.entries.filter((e: { pageId: string }) => e.pageId === p.id);
    expect(mine).toHaveLength(2); // create + edit: an edit never folds into a create
    expect(mine[0]).toMatchObject({
      pageId: p.id,
      pageTitle: 'Inn 2',
      pageType: 'generic',
      cause: 'edit',
      revision: 2,
      author: { id: dmId, displayName: 'The DM' },
      source: 'web',
      tokenName: null,
    });
    expect(mine[1]).toMatchObject({ cause: 'create', revision: 1, pageTitle: 'Inn' });
    expect(typeof mine[0].at).toBe('number');
    expect(res.body.entries[0].pageId).toBe(p.id); // the newest write overall leads the feed
  });

  it('honors folding: a run of saves is one entry carrying the latest save time (sliding window, G10.1 review)', async () => {
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    const p = await newPage({ title: 'Run' });
    await edit(p.id, { body: doc(para('one')) });
    now.mockReturnValue(t0 + 60_000);
    await edit(p.id, { body: doc(para('two')) });
    now.mockReturnValue(t0 + 119_000);
    await edit(p.id, { body: doc(para('three')) });

    let mine = (await feed(dm)).body.entries.filter((e: { pageId: string }) => e.pageId === p.id);
    expect(mine.map((e: { cause: string }) => e.cause)).toEqual(['edit', 'create']); // one edit row for revisions 2-4
    expect(mine[0]).toMatchObject({ revision: 4, at: t0 + 119_000 }); // the run carries its latest save's time

    now.mockReturnValue(t0 + 180_000);
    await edit(p.id, { body: doc(para('four')) }); // still inside the window: it slides (61 s since the last save)
    mine = (await feed(dm)).body.entries.filter((e: { pageId: string }) => e.pageId === p.id);
    expect(mine.map((e: { cause: string }) => e.cause)).toEqual(['edit', 'create']);
    expect(mine[0]).toMatchObject({ revision: 5, at: t0 + 180_000 });

    now.mockReturnValue(t0 + 301_000);
    await edit(p.id, { body: doc(para('five')) }); // window passed (121 s since the last save)
    mine = (await feed(dm)).body.entries.filter((e: { pageId: string }) => e.pageId === p.id);
    expect(mine.map((e: { cause: string }) => e.cause)).toEqual(['edit', 'edit', 'create']);
    expect(mine[0]).toMatchObject({ revision: 6, at: t0 + 301_000 });
  });

  it('labels MCP writes with the token name and never folds them', async () => {
    const mcp = await mcpClient(app, await makeToken(dm, 'write', 'Scribe'));
    const created = await callTool(mcp, 'create_page', { campaignId, title: 'By Scribe', markdown: 'Hi' });
    expect(created.isError).toBe(false);
    const pageId = created.data.id as string;
    expect((await callTool(mcp, 'update_page', { campaignId, pageId, appendMarkdown: ' more' })).isError).toBe(false);
    expect((await callTool(mcp, 'update_page', { campaignId, pageId, appendMarkdown: ' again' })).isError).toBe(false);

    const mine = (await feed(dm)).body.entries.filter((e: { pageId: string }) => e.pageId === pageId);
    expect(mine).toHaveLength(3); // MCP calls never fold
    for (const e of mine) expect(e).toMatchObject({ source: 'mcp', tokenName: 'Scribe', author: { id: dmId, displayName: 'The DM' } });
    expect(mine.map((e: { cause: string }) => e.cause)).toEqual(['edit', 'edit', 'create']);
  });

  it('excludes trashed pages and system baselines', async () => {
    const doomed = await newPage({ title: 'Doomed' });
    await edit(doomed.id, { title: 'Doomed 2' });
    expect((await dm.delete(`${base()}/pages/${doomed.id}`)).status).toBe(200);

    const live = await newPage({ title: 'Live' });
    fx.db.insert(pageRevisions).values({
      pageId: live.id,
      campaignId,
      revision: 999,
      title: 'SENTINEL baseline',
      type: 'generic',
      properties: {},
      authorUserId: null,
      source: 'system',
      tokenId: null,
      cause: 'baseline',
      restoredFrom: null,
      contentHash: 'x',
      bytes: 1,
      createdAt: Date.now(),
    }).run();

    const wire = JSON.stringify((await feed(dm)).body.entries);
    expect(wire).not.toContain(doomed.id);
    expect(wire).not.toContain('SENTINEL baseline');
    expect(wire).toContain(live.id); // positive control: the live page's own entries are there
  });
});

describe('player feed', () => {
  it('filters to visible pages and round-trips the D54 marker with its throttle', async () => {
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    const secret = await newPage({ title: 'Secret', visibility: 'dm' });
    const handout = await newPage({ title: 'Handout', visibility: 'all' });
    const letter = await newPage({ title: 'Letter', visibility: 'selected' }); // selected for nobody

    // First read: no marker yet, so everything retained is "new" — but only visible pages.
    const first = await feed(player);
    expect(first.status).toBe(200);
    expect(first.body.since).toBeNull();
    const firstWire = JSON.stringify(first.body.entries);
    expect(firstWire).toContain(handout.id);
    expect(firstWire).not.toContain(secret.id);
    expect(firstWire).not.toContain(letter.id);
    expect(markerOf(playerId)).toBe(t0); // the read moved the marker

    now.mockReturnValue(t0 + 1000);
    await edit(handout.id, { title: 'Handout 2' });

    // Second read: only what is new since the marker; the throttle holds the marker in place.
    now.mockReturnValue(t0 + 2000);
    const second = await feed(player);
    expect(second.body.since).toBe(t0);
    expect(second.body.entries).toHaveLength(1);
    expect(second.body.entries[0]).toMatchObject({ pageId: handout.id, cause: 'edit', pageTitle: 'Handout 2' });
    expect(markerOf(playerId)).toBe(t0); // throttled: no write within 5 minutes

    now.mockReturnValue(t0 + 3000);
    const third = await feed(player);
    expect(third.body.since).toBe(t0); // still the same window
    expect(third.body.entries).toHaveLength(1);

    // After the throttle window the marker moves again.
    now.mockReturnValue(t0 + 6 * 60_000);
    const fourth = await feed(player);
    expect(fourth.body.since).toBe(t0);
    expect(markerOf(playerId)).toBe(t0 + 6 * 60_000);

    expect((await feed(player, '?mode=dm')).status).toBe(403); // players never get the DM contract
  });

  it('answers 404 for a member of another campaign', async () => {
    const other = (await dm.post('/api/campaigns', { name: 'Other', ruleset: '2014' })).body.id;
    expect((await player.get(`/api/campaigns/${other}/activity`)).status).toBe(404);
  });

  it('paginates the player feed across the marker move (G10.1 review: page 2 must not come back empty)', async () => {
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    const camp = (await dm.post('/api/campaigns', { name: 'Paginated', ruleset: '2014' })).body.id;
    const inv = await dm.post(`/api/campaigns/${camp}/invites`, { role: 'player' });
    const pg = new TestClient(app);
    expect((await pg.post('/api/auth/register', { token: inv.body.token, username: 'pag', displayName: 'Pag', password: 'a long enough password' })).status).toBe(201);
    const pgId = (await pg.get('/api/auth/me')).body.user.id;
    const ids: string[] = [];
    for (let i = 1; i <= 5; i++) {
      now.mockReturnValue(t0 + i * 1000);
      ids.push((await dm.post(`/api/campaigns/${camp}/pages`, { title: `PG${i}`, visibility: 'all' })).body.id);
    }

    // Opening read: newest 2, marker moves to the read's start.
    now.mockReturnValue(t0 + 10_000);
    const p1 = await pg.get(`/api/campaigns/${camp}/activity?limit=2`);
    expect(p1.status).toBe(200);
    expect(p1.body.entries.map((e: { pageId: string }) => e.pageId)).toEqual([ids[4], ids[3]]);
    expect(p1.body.nextCursor).toBeTruthy();
    const markerAfterOpen = markerOf(pgId);
    expect(markerAfterOpen).toBe(t0 + 10_000);

    // Page 2 keeps the opening window from the cursor: the next 2, not an empty page.
    now.mockReturnValue(t0 + 11_000);
    const p2 = await pg.get(`/api/campaigns/${camp}/activity?limit=2&before=${encodeURIComponent(p1.body.nextCursor)}`);
    expect(p2.status).toBe(200);
    expect(p2.body.since).toBeNull(); // the opening read had no marker yet
    expect(p2.body.entries.map((e: { pageId: string }) => e.pageId)).toEqual([ids[2], ids[1]]);
    expect(markerOf(pgId)).toBe(markerAfterOpen); // paged reads never write the marker

    // Page 3: the last one, cursor exhausted.
    const p3 = await pg.get(`/api/campaigns/${camp}/activity?limit=2&before=${encodeURIComponent(p2.body.nextCursor)}`);
    expect(p3.body.entries.map((e: { pageId: string }) => e.pageId)).toEqual([ids[0]]);
    expect(p3.body.nextCursor).toBeNull();

    // A fresh read after the marker moved shows only what is newer than it.
    now.mockReturnValue(t0 + 12_000);
    const cur = (await dm.get(`/api/campaigns/${camp}/pages/${ids[0]}`)).body;
    await dm.patch(`/api/campaigns/${camp}/pages/${ids[0]}`, { revision: cur.revision, title: 'PG1 b' });
    now.mockReturnValue(t0 + 13_000);
    const fresh = await pg.get(`/api/campaigns/${camp}/activity`);
    expect(fresh.body.since).toBe(markerAfterOpen);
    expect(fresh.body.entries.map((e: { pageId: string }) => e.pageId)).toEqual([ids[0]]);
  });

  it('shows a save that folds into an older run once it is newer than the marker (G10.1 review)', async () => {
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    const camp = (await dm.post('/api/campaigns', { name: 'Folded', ruleset: '2014' })).body.id;
    const inv = await dm.post(`/api/campaigns/${camp}/invites`, { role: 'player' });
    const pg = new TestClient(app);
    expect((await pg.post('/api/auth/register', { token: inv.body.token, username: 'fol', displayName: 'Fol', password: 'a long enough password' })).status).toBe(201);
    const p = (await dm.post(`/api/campaigns/${camp}/pages`, { title: 'Folded', visibility: 'all' })).body;

    now.mockReturnValue(t0 + 10_000);
    await dm.patch(`/api/campaigns/${camp}/pages/${p.id}`, { revision: p.revision, body: doc(para('one')) });
    // Player opens at t0+30 s: sees both rows, marker moves to t0+30 s.
    now.mockReturnValue(t0 + 30_000);
    const first = await pg.get(`/api/campaigns/${camp}/activity`);
    expect(first.body.entries).toHaveLength(2);

    // DM saves again at t0+60 s: folds into the t0+10 s edit row, which now carries t0+60 s.
    now.mockReturnValue(t0 + 60_000);
    const cur = (await dm.get(`/api/campaigns/${camp}/pages/${p.id}`)).body;
    await dm.patch(`/api/campaigns/${camp}/pages/${p.id}`, { revision: cur.revision, body: doc(para('two')) });

    // The folded row is newer than the marker, so the player sees it (it carried t0+10 s before the fix).
    now.mockReturnValue(t0 + 70_000);
    const second = await pg.get(`/api/campaigns/${camp}/activity`);
    expect(second.body.since).toBe(t0 + 30_000);
    expect(second.body.entries).toHaveLength(1);
    expect(second.body.entries[0]).toMatchObject({ pageId: p.id, cause: 'edit', at: t0 + 60_000 });
  });

  it('never leaks a DM-era revision title after a page is shared (G10.1 blocker: live-title projection)', async () => {
    const camp = (await dm.post('/api/campaigns', { name: 'Flip', ruleset: '2014' })).body.id;
    const inv = await dm.post(`/api/campaigns/${camp}/invites`, { role: 'player' });
    const pg = new TestClient(app);
    expect((await pg.post('/api/auth/register', { token: inv.body.token, username: 'flip', displayName: 'Flip', password: 'a long enough password' })).status).toBe(201);

    // Written while DM-only: the title changes twice, then the page is shared (a visibility-only write
    // records no revision row, so nothing bounds the player feed to post-share rows).
    const p = (await dm.post(`/api/campaigns/${camp}/pages`, { title: 'Operation Blackstone', visibility: 'dm' })).body;
    await dm.patch(`/api/campaigns/${camp}/pages/${p.id}`, { revision: p.revision, title: 'Blackstone 2' });
    const cur = (await dm.get(`/api/campaigns/${camp}/pages/${p.id}`)).body;
    await dm.patch(`/api/campaigns/${camp}/pages/${p.id}`, { revision: cur.revision, visibility: 'all' });

    // Player first read (no marker): the page's rows are visible now, but only under its LIVE title.
    const playerWire = JSON.stringify((await pg.get(`/api/campaigns/${camp}/activity`)).body.entries);
    expect(playerWire).toContain(p.id);
    expect(playerWire).toContain('Blackstone 2');
    expect(playerWire).not.toContain('Operation Blackstone');

    // The DM feed keeps the historical titles — game masters may see their own history.
    const dmWire = JSON.stringify((await dm.get(`/api/campaigns/${camp}/activity`)).body.entries);
    expect(dmWire).toContain('Operation Blackstone');
    expect(dmWire).toContain('Blackstone 2');
  });
});
