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

    for (const bad of ['0', '51', '1e0', '+1', '0x1', '%201', '1.5', 'x']) expect([bad, (await feed(dm, `?limit=${bad}`)).status]).toEqual([bad, 400]);
    for (const bad of ['garbage', '1:2', '1::2', 'abc:def:1']) expect([bad, (await feed(dm, `?before=${bad}`)).status]).toEqual([bad, 400]);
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

  it('honors folding: a run of saves is one entry starting when the run began', async () => {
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
    expect(mine[0]).toMatchObject({ revision: 4, at: t0 }); // the run keeps its first time

    now.mockReturnValue(t0 + 3 * 60_000);
    await edit(p.id, { body: doc(para('four')) }); // window passed, measured from the run's first save
    mine = (await feed(dm)).body.entries.filter((e: { pageId: string }) => e.pageId === p.id);
    expect(mine.map((e: { cause: string }) => e.cause)).toEqual(['edit', 'edit', 'create']);
    expect(mine[0]).toMatchObject({ revision: 5, at: t0 + 3 * 60_000 });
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
});
