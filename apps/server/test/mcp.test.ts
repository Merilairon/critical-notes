import { eq } from 'drizzle-orm';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiTokens } from '../src/db/schema';
import { hashToken, internalAuth } from '../src/auth/session';
import { Api, __setApiTestHook } from '../src/mcp/api';
import { HOMEBREW_WARMUP_TIMEOUT, warmHomebrewValidator, createFixture, createSignedInApp, TestClient, type Fixture, type TestApp } from './helpers';
import { callTool, makeToken, mcpClient } from './mcp-client';

let fx: Fixture;
let app: TestApp;
let dm: TestClient;
let services: Awaited<ReturnType<typeof createSignedInApp>>['services'];
let mcp: Client;
let campaignId: string;
const base = () => `/api/campaigns/${campaignId}`;

beforeAll(async () => {
  fx = await createFixture();
  ({ app, client: dm, services } = await createSignedInApp(fx));
  services.templates.upsertBuiltins();
  campaignId = ((await dm.post('/api/campaigns', { name: 'Phandalin', ruleset: '2014' })).body as { id: string }).id;
  mcp = await mcpClient(app, await makeToken(dm));
  warmHomebrewValidator();
}, HOMEBREW_WARMUP_TIMEOUT);
afterAll(() => fx.cleanup());

describe('API tokens', () => {
  it('are shown once, stored as a hash, listed and revoked', async () => {
    const res = await dm.post('/api/auth/tokens', { name: 'Claude', scope: 'read', expiresInDays: null });
    expect(res.status).toBe(201);
    const { token, id } = res.body as { token: string; id: string };
    expect(token).toMatch(/^cn_[\w-]{43}$/);
    const row = fx.db.select().from(apiTokens).where(eq(apiTokens.id, id)).get()!;
    expect(row.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const list = (await dm.get('/api/auth/tokens')).body as { tokens: { id: string; token?: string; expiresAt: number | null }[] };
    expect(list.tokens.find((t) => t.id === id)).toMatchObject({ expiresAt: null });
    expect(JSON.stringify(list)).not.toContain(token);
    expect((await dm.delete(`/api/auth/tokens/${id}`)).status).toBe(204);
    expect((await dm.get('/api/auth/tokens')).body).not.toMatchObject({ tokens: [expect.objectContaining({ id })] });
    await expect(mcpClient(app, token)).rejects.toThrow();
  });

  it('only open /mcp, never the REST API', async () => {
    const token = await makeToken(dm);
    const viaApi = await app.request('http://localhost/api/campaigns', { headers: { authorization: `Bearer ${token}` } });
    expect(viaApi.status).toBe(401);
    const noToken = await app.request('http://localhost/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(noToken.status).toBe(401);
    expect(noToken.headers.get('www-authenticate')).toContain('Bearer');
    const crossSite = await app.request('http://localhost/mcp', { method: 'POST', headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(crossSite.status).toBe(403);
  });

  it('stop working when they expire', async () => {
    const token = await makeToken(dm);
    fx.db.update(apiTokens).set({ expiresAt: Date.now() - 1 }).where(eq(apiTokens.tokenHash, hashToken(token))).run();
    await expect(mcpClient(app, token)).rejects.toThrow();
  });

  it('cannot manage tokens, and read tokens cannot write', async () => {
    const userId = ((await dm.get('/api/auth/me')).body as { user: { id: string } }).user.id;
    const reader = new Api(app, { userId, scope: 'read' });
    await expect(reader.post(`${base()}/pages`, { title: 'X' })).rejects.toMatchObject({ status: 403 });
    await expect(reader.get('/api/auth/tokens' as never)).rejects.toMatchObject({ status: 403, message: expect.stringContaining('Not available') });
    // Even a write token's own calls cannot reach the token routes
    const res = await app.request('http://internal/api/auth/tokens', {}, internalAuth({ userId, scope: 'write' }));
    expect(res.status).toBe(403);
  });

  it('read tokens get the read tools only', async () => {
    const reader = await mcpClient(app, await makeToken(dm, 'read'));
    const names = (await reader.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['list_campaigns', 'get_campaign', 'get_page', 'search_rules', 'get_inventory', 'list_templates', 'list_trash', 'get_page_history', 'get_character_sheet']));
    expect(names).not.toContain('restore_page_version');
    expect(names).not.toContain('level_up_character');
    expect(names.some((n) => /^(create|update|delete|save|add|remove|change|restore)_/.test(n))).toBe(false);
    const writer = (await mcp.listTools()).tools;
    expect(writer.find((t) => t.name === 'delete_page')?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    expect(writer.find((t) => t.name === 'list_trash')?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(writer.find((t) => t.name === 'get_page')?.annotations).toMatchObject({ readOnlyHint: true });
    expect(writer.find((t) => t.name === 'get_page_history')?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(writer.find((t) => t.name === 'restore_page_version')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(writer.find((t) => t.name === 'get_character_sheet')?.annotations).toMatchObject({ readOnlyHint: true });
    expect(writer.find((t) => t.name === 'level_up_character')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(writer.find((t) => t.name === 'reprepare_character')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    // 38 tools: 14 read, 24 write; a read token gets the 14 (C6.1 added get_character_sheet and level_up_character;
    // 1.6.3 C8.3 added reprepare_character — a write tool, not destructive: a re-prepare is reversible)
    expect([writer.length, writer.filter((t) => t.annotations?.readOnlyHint).length, names.length]).toEqual([38, 14, 14]);
  });
});

describe('pages through MCP', () => {
  let tavernId: string;
  let npcId: string;

  it('finds the campaign and the rules', async () => {
    const campaigns = await callTool(mcp, 'list_campaigns');
    expect(campaigns.data).toEqual([expect.objectContaining({ id: campaignId, name: 'Phandalin', role: 'dm' })]);
    const rules = await callTool(mcp, 'search_rules', { campaignId, query: 'gloomling' });
    expect(rules.data[0]).toMatchObject({ uid: 'monster:gloomling|tst', tag: '{@creature Gloomling|TST}' });
    const campaign = await callTool(mcp, 'get_campaign', { campaignId });
    expect(campaign.data.pageTypes.npc.details).toMatchObject({ status: 'one of: alive, dead, missing, unknown', factionPageId: 'Faction page: id or exact title' });
  });

  it('creates pages from Markdown, with details and properties', async () => {
    await dm.post(`${base()}/properties`, { label: 'Mood', type: 'select', options: ['calm', 'tense'] });
    const tavern = await callTool(mcp, 'create_page', { campaignId, title: 'Stonehill Inn', type: 'location', visibility: 'all', details: { kind: 'site' } });
    expect(tavern.isError).toBe(false);
    tavernId = tavern.data.id;
    const npc = await callTool(mcp, 'create_page', {
      campaignId,
      title: 'Toblen',
      type: 'npc',
      parent: 'Stonehill Inn',
      details: { status: 'alive', locationPageId: 'Stonehill Inn' },
      properties: { mood: 'tense' },
      markdown: 'Runs [[Stonehill Inn]]. Fears {@creature Gloomling|TST}.\n\n:::secret\nHe pays the **Redbrands**.\n:::\n\n[[Nowhere]]',
    });
    expect(npc.data.warnings).toEqual(['No page "Nowhere" to link; it was kept as text']);
    npcId = npc.data.id;
    const page = (await dm.get(`${base()}/pages/${npcId}`)).body as { parentId: string; facet: Record<string, unknown>; props: Record<string, unknown>; body: { content: { type: string }[] } };
    expect(page.parentId).toBe(tavernId);
    expect(page.facet).toMatchObject({ status: 'alive', locationPageId: tavernId });
    expect(page.props).toEqual({ mood: 'tense' });
    expect(page.body.content.map((b) => b.type)).toEqual(['paragraph', 'secret', 'paragraph']);
    expect(JSON.stringify(page.body)).toContain('"type":"pageLink"');
    expect(JSON.stringify(page.body)).toContain('{@creature Gloomling|TST}');
  });

  it('reads a page as Markdown and edits it without losing what Markdown cannot show', async () => {
    // An encounter block (shown as a placeholder line) added in the editor
    const stored = (await dm.get(`${base()}/pages/${npcId}`)).body as { revision: number; body: { content: unknown[] } };
    await dm.patch(`${base()}/pages/${npcId}`, { revision: stored.revision, body: { type: 'doc', content: [...stored.body.content, { type: 'encounter', attrs: { id: 'enc1', encounterId: null } }] } });
    const page = await callTool(mcp, 'get_page', { campaignId, pageId: npcId });
    expect(page.data).toMatchObject({ title: 'Toblen', type: 'npc', parent: 'Stonehill Inn', properties: { mood: 'tense' } });
    expect(page.markdown).toContain('Runs [[Stonehill Inn]]. Fears {@creature Gloomling|TST}.');
    expect(page.markdown).toContain(':::secret\nHe pays the **Redbrands**.\n:::');
    expect(page.markdown).toContain('<!-- cn:block enc1 encounter');

    const edited = await callTool(mcp, 'update_page', { campaignId, pageId: npcId, edits: [{ find: 'the **Redbrands**', replace: 'the **Zhentarim**' }], title: 'Toblen Stonehill' });
    expect(edited.isError).toBe(false);
    const after = (await dm.get(`${base()}/pages/${npcId}`)).body as { title: string; body: { content: { type: string; attrs?: { id?: string } }[] } };
    expect(after.title).toBe('Toblen Stonehill');
    expect(JSON.stringify(after.body)).toContain('Zhentarim');
    expect(after.body.content.find((b) => b.type === 'encounter')?.attrs?.id).toBe('enc1');

    // A whole new text against an old revision is refused
    const stale = await callTool(mcp, 'update_page', { campaignId, pageId: npcId, revision: page.data.revision, markdown: 'Gone' });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain('read it again');
    const ambiguous = await callTool(mcp, 'update_page', { campaignId, pageId: npcId, edits: [{ find: 'e', replace: 'E' }] });
    expect(ambiguous.text).toContain('more than once');
  });

  it('a revision-less write that hits a 409 re-applies once onto the newer version and says so in warnings (1.7.1 T3)', async () => {
    const created = await callTool(mcp, 'create_page', { campaignId, title: 'Race page', type: 'npc', markdown: 'Original text.' });
    const pageId = created.data.id as string;
    // Stage a concurrent save between the tool's refetch and its patch, through the api test hook — deterministic, no timing race
    let staged = false;
    __setApiTestHook(async (method, url) => {
      if (staged || method !== 'PATCH' || !url.endsWith(`/pages/${pageId}`)) return;
      staged = true;
      const current = (await dm.get(`${base()}/pages/${pageId}`)).body as { revision: number; body: { content: unknown[] } };
      const res = await dm.patch(`${base()}/pages/${pageId}`, {
        revision: current.revision,
        title: 'Saved in between',
        body: { type: 'doc', content: [...current.body.content, { type: 'paragraph', attrs: { id: 'staged1' }, content: [{ type: 'text', text: 'Staged paragraph' }] }] },
      });
      expect(res.status).toBe(200);
    });
    try {
      const res = await callTool(mcp, 'update_page', { campaignId, pageId, edits: [{ find: 'Original', replace: 'Edited' }] });
      expect(staged).toBe(true);
      expect(res.isError).toBe(false);
      expect(res.data.warnings).toEqual([expect.stringContaining('re-applied once onto the newer version')]);
      const after = (await dm.get(`${base()}/pages/${pageId}`)).body as { title: string; revision: number; body: unknown };
      expect(after.title).toBe('Saved in between'); // the concurrent save survived the retry
      expect(after.revision).toBe(res.data.revision);
      expect(JSON.stringify(after.body)).toContain('Staged paragraph'); // the retry read the newer version…
      expect(JSON.stringify(after.body)).toContain('Edited'); // …and re-applied the edit onto it
    } finally {
      __setApiTestHook(null);
    }
  });

  it('moves, deletes and restores pages', async () => {
    const moved = await callTool(mcp, 'update_page', { campaignId, pageId: npcId, parent: '' });
    expect(moved.isError).toBe(false);
    expect(((await dm.get(`${base()}/pages/${npcId}`)).body as { parentId: string | null }).parentId).toBeNull();
    const child = await callTool(mcp, 'create_page', { campaignId, title: 'Cellar', parent: tavernId });
    const deleted = await callTool(mcp, 'delete_page', { campaignId, pageId: tavernId });
    expect(deleted.data.deleted).toEqual([tavernId, child.data.id]);
    const trash = await callTool(mcp, 'list_trash', { campaignId });
    expect(trash.data.pages).toEqual([expect.objectContaining({ id: tavernId, title: 'Stonehill Inn', subpageCount: 1 })]);
    expect(JSON.stringify(trash.data)).not.toContain('body');
    expect((await dm.get(`${base()}/pages/${child.data.id}`)).status).toBe(404);
    const restored = await callTool(mcp, 'restore_page', { campaignId, pageId: tavernId });
    expect(restored.data.restored).toEqual([tavernId, child.data.id]);
    expect(((await dm.get(`${base()}/pages/${child.data.id}`)).body as { parentId: string }).parentId).toBe(tavernId);
    expect((await callTool(mcp, 'list_trash', { campaignId })).data).toEqual({ pages: [], properties: [] });
  });

  it('creates a page from a template', async () => {
    const templates = await callTool(mcp, 'list_templates', { campaignId, kind: 'page' });
    const settlement = templates.data.find((t: { name: string }) => t.name === 'Settlement');
    const page = await callTool(mcp, 'create_page', { campaignId, title: 'Phandalin', templateId: settlement.id, templateValues: { population: '500' }, markdown: 'Added by the assistant.' });
    expect(page.isError).toBe(false);
    const body = JSON.stringify(((await dm.get(`${base()}/pages/${page.data.id}`)).body as { body: unknown }).body);
    expect(body).toContain('500');
    expect(body).toContain('Added by the assistant.');
  });
});

describe('encounters, inventory, homebrew and templates through MCP', () => {
  it('plans an encounter with its difficulty', async () => {
    await dm.post(`${base()}/pages`, { type: 'pc', title: 'Aria', facet: { classes: [{ classUid: 'class:fighter|tst', level: 2 }] } });
    const created = await callTool(mcp, 'create_encounter', {
      campaignId,
      name: 'Ambush',
      creatures: [{ kind: 'monster', uid: 'monster:gloomling|tst', count: 3 }, { kind: 'custom', name: 'Shadow', xp: 200, hidden: true }],
      party: { mode: 'custom', levels: [3, 3] },
    });
    expect(created.isError).toBe(false);
    expect(created.data.creatures).toEqual([expect.objectContaining({ name: 'Gloomling', count: 3 }), expect.objectContaining({ name: 'Shadow', hidden: true })]);
    expect(typeof created.data.difficulty).toBe('string');
    const updated = await callTool(mcp, 'update_encounter', { campaignId, encounterId: created.data.id, name: 'Night ambush' });
    expect(updated.data.creatures).toHaveLength(2);
    const list = await callTool(mcp, 'list_encounters', { campaignId });
    // 3 gloomlings and the shadow
    expect(list.data).toEqual([expect.objectContaining({ name: 'Night ambush', creatures: 4 })]);
    expect((await callTool(mcp, 'delete_encounter', { campaignId, encounterId: created.data.id, confirm: true })).isError).toBe(false);
  });

  it('manages the inventory', async () => {
    const item = await callTool(mcp, 'add_inventory_item', { campaignId, name: 'Rope', quantity: 2 });
    await callTool(mcp, 'update_inventory_item', { campaignId, itemId: item.data.id, quantity: 5, owner: 'Aria' });
    await callTool(mcp, 'change_coins', { campaignId, owner: 'Aria', gp: 12 });
    const spend = await callTool(mcp, 'change_coins', { campaignId, owner: 'Aria', gp: -20 });
    expect(spend.isError).toBe(true);
    const inv = await callTool(mcp, 'get_inventory', { campaignId });
    const aria = inv.data.find((o: { owner: { name?: string } }) => o.owner.name === 'Aria');
    expect(aria).toMatchObject({ coins: { gp: 12 }, items: [expect.objectContaining({ name: 'Rope', quantity: 5 })] });
    expect((await callTool(mcp, 'remove_inventory_item', { campaignId, itemId: item.data.id, confirm: true })).isError).toBe(false);
  });

  it('writes homebrew, with validation', async () => {
    const source = await callTool(mcp, 'save_homebrew_source', { fullName: 'Misty Vale', abbreviation: 'MV', edition: 'any', shareWith: [campaignId] });
    expect(source.data).toMatchObject({ name: 'Misty Vale', sharedWith: ['Phandalin'] });
    const bad = await callTool(mcp, 'create_homebrew_entry', { sourceId: source.data.id, type: 'monster', data: { name: '' } });
    expect(bad.isError).toBe(true);
    const entry = await callTool(mcp, 'create_homebrew_entry', { sourceId: source.data.id, type: 'condition', data: { name: 'Mossy', entries: ['Covered in moss.'] } });
    expect(entry.data).toMatchObject({ name: 'Mossy', type: 'condition', revision: 1 });
    const read = await callTool(mcp, 'get_homebrew_entry', { entryId: entry.data.id });
    expect(read.data.data).toMatchObject({ name: 'Mossy', source: 'MistyVale' });
    const updated = await callTool(mcp, 'update_homebrew_entry', { entryId: entry.data.id, revision: 1, data: { name: 'Mossy', entries: ['Thick moss.'] } });
    expect(updated.data.revision).toBe(2);
    const stale = await callTool(mcp, 'update_homebrew_entry', { entryId: entry.data.id, revision: 1, data: { name: 'Mossy', entries: ['Old.'] } });
    expect(stale.text).toContain('revision 2');
    // It is in the campaign's rules now
    const rules = await callTool(mcp, 'search_rules', { campaignId, query: 'mossy' });
    expect(rules.data[0]).toMatchObject({ name: 'Mossy', tag: '{@condition Mossy|MistyVale}' });
    expect((await callTool(mcp, 'delete_homebrew_entry', { entryId: entry.data.id })).isError).toBe(false);
    expect((await callTool(mcp, 'restore_homebrew_entry', { entryId: entry.data.id })).data).toMatchObject({ name: 'Mossy' });
  });

  it('writes templates in Markdown', async () => {
    const created = await callTool(mcp, 'save_template', { kind: 'block', scope: 'user', name: 'Trap', markdown: 'A trap: DC {{dc: number = 12}}.\n\n:::secret\nDisarm with {{tool}}.\n:::' });
    expect(created.data.variables.map((v: { name: string }) => v.name)).toEqual(['dc', 'tool']);
    const read = await callTool(mcp, 'get_template', { templateId: created.data.id });
    expect(read.markdown).toBe('A trap: DC {{dc: number = 12}}.\n\n:::secret\nDisarm with {{tool}}.\n:::\n');
    const updated = await callTool(mcp, 'save_template', { templateId: created.data.id, version: read.data.version, markdown: read.markdown!.replace('12', '14') });
    expect(updated.data.version).toBe(read.data.version + 1);
    const builtin = (await callTool(mcp, 'list_templates', { kind: 'block' })).data.find((t: { scope: string }) => t.scope === 'global');
    expect((await callTool(mcp, 'save_template', { templateId: builtin.id, version: builtin.version, name: 'Mine' })).text).toContain('read-only');
    expect((await callTool(mcp, 'delete_template', { templateId: created.data.id, confirm: true })).isError).toBe(false);
  });
});

describe('players through MCP', () => {
  let player: Client;
  let pcId: string;

  beforeAll(async () => {
    const invite = (await dm.post(`${base()}/invites`, { role: 'player' })).body as { token: string };
    const client = new TestClient(app);
    await client.post('/api/auth/register', { token: invite.token, username: 'pia', displayName: 'Pia', password: 'a long enough password' });
    const userId = ((await client.get('/api/auth/me')).body as { user: { id: string } }).user.id;
    const pc = (await dm.post(`${base()}/pages`, {
      type: 'pc',
      title: 'Wren',
      facet: { playerUserId: userId },
      body: { type: 'doc', content: [{ type: 'paragraph', attrs: { id: 'w1' }, content: [{ type: 'text', text: 'A bard.' }] }, { type: 'paragraph', attrs: { id: 'w2', visibility: 'dm' }, content: [{ type: 'text', text: 'Her sister lives.' }] }] },
    })).body as { id: string };
    pcId = pc.id;
    player = await mcpClient(app, await makeToken(client));
  });

  it('see only what is shared, and edit only their own character', async () => {
    const campaign = await callTool(player, 'get_campaign', { campaignId });
    const titles = campaign.data.pages.map((p: { title: string }) => p.title);
    expect(titles).toContain('Wren');
    expect(titles).not.toContain('Toblen Stonehill');
    const own = await callTool(player, 'get_page', { campaignId, pageId: pcId });
    expect(own.markdown).not.toContain('sister');
    const edit = await callTool(player, 'update_page', { campaignId, pageId: pcId, appendMarkdown: 'Owes the guild 40 gp.' });
    expect(edit.isError).toBe(false);
    const stored = (await dm.get(`${base()}/pages/${pcId}`)).body as { body: { content: { attrs: { id: string } }[] } };
    expect(stored.body.content.slice(0, 2).map((b) => b.attrs.id)).toEqual(['w1', 'w2']);
    expect(JSON.stringify(stored.body)).toContain('Owes the guild');
    expect((await callTool(player, 'create_page', { campaignId, title: 'Mine' })).isError).toBe(true);
    expect((await callTool(player, 'list_encounters', { campaignId })).isError).toBe(true);
  });
});

describe('delete_property asks for a confirmation', () => {
  const keys = async () => ((await dm.get(`${base()}/properties`)).body as { properties: { key: string }[] }).properties.map((p) => p.key);
  const make = async (label: string) => ((await dm.post(`${base()}/properties`, { label, type: 'text' })).body as { key: string }).key;
  const refused = (text: string, label: string) => {
    expect(text).toContain(`"${label}"`);
    expect(text).toContain('every page');
    expect(text).toContain('restore_property');
    expect(text).toContain('confirm: true');
  };

  it('lists confirm in the schema and keeps the destructive hint', async () => {
    const tool = (await mcp.listTools()).tools.find((t) => t.name === 'delete_property')!;
    const confirm = (tool.inputSchema.properties as Record<string, { type?: string; description?: string }>).confirm!;
    expect(confirm).toMatchObject({ type: 'boolean' });
    expect(confirm.description).toContain('Ask the user first');
    expect(tool.inputSchema.required ?? []).not.toContain('confirm');
    expect(tool.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    expect(tool.description).toContain('confirm: true');
  });

  it('deletes nothing when confirm is missing, false or a string', async () => {
    const key = await make('Weather');
    for (const args of [{}, { confirm: false }]) {
      const res = await callTool(mcp, 'delete_property', { campaignId, key, ...args });
      expect(res.isError).toBe(true);
      refused(res.text, 'Weather');
      expect(await keys()).toContain(key);
    }
    // The schema rejects the string 'true' (isError result or protocol error); either way nothing is deleted
    const str = await mcp.callTool({ name: 'delete_property', arguments: { campaignId, key, confirm: 'true' } }).then(
      (r) => r.isError,
      () => true,
    );
    expect(str).toBe(true);
    expect(await keys()).toContain(key);
  });

  it('deletes with confirm true', async () => {
    const key = await make('Doomed');
    const res = await callTool(mcp, 'delete_property', { campaignId, key, confirm: true });
    expect(res.isError).toBe(false);
    expect(res.data).toEqual({ deleted: key, restoreWith: `restore_property with key "${key}"` });
    expect(await keys()).not.toContain(key);
  });

  it('still says when the property does not exist', async () => {
    const res = await callTool(mcp, 'delete_property', { campaignId, key: 'nope' });
    expect(res.isError).toBe(true);
    expect(res.text).toBe('No property "nope"');
  });

  it('gives players and outsiders the same refusal whatever confirm says', async () => {
    const key = await make('Shared');
    const hidden = ((await dm.post(`${base()}/properties`, { label: 'Secret', type: 'text', dmOnly: true })).body as { key: string }).key;
    const join = async (campaign: string, username: string) => {
      const invite = (await dm.post(`/api/campaigns/${campaign}/invites`, { role: 'player' })).body as { token: string };
      const client = new TestClient(app);
      await client.post('/api/auth/register', { token: invite.token, username, displayName: username, password: 'a long enough password' });
      return mcpClient(app, await makeToken(client));
    };
    const other = ((await dm.post('/api/campaigns', { name: 'Elsewhere', ruleset: '2014' })).body as { id: string }).id;
    const member = await join(campaignId, 'mina');
    const outsider = await join(other, 'otto');
    for (const [who, client] of [['player', member], ['outsider', outsider]] as const) {
      for (const confirm of [undefined, false, true]) {
        const res = await callTool(client, 'delete_property', { campaignId, key, ...(confirm === undefined ? {} : { confirm }) });
        expect(res.isError, who).toBe(true);
        expect(res.text, who).not.toContain('permanently');
        expect(res.text, who).not.toContain('Shared');
      }
    }
    // A player does not learn a DM-only property exists
    expect((await callTool(member, 'delete_property', { campaignId, key: hidden })).text).toBe(`No property "${hidden}"`);
    expect(await keys()).toEqual(expect.arrayContaining([key, hidden]));
  });
});

describe('the other destructive tools ask for a confirmation', () => {
  const makeEncounter = async (name: string) => ((await dm.post(`${base()}/encounters`, { name })).body as { id: string }).id;
  const makeTemplate = async (name: string) => ((await callTool(mcp, 'save_template', { kind: 'block', scope: 'user', name })).data as { id: string }).id;
  const makeItem = async (name: string) => ((await dm.post(`${base()}/inventory/items`, { ownerPageId: null, itemUid: null, name, quantity: 2, notes: '' })).body as { id: string }).id;
  const encounterIds = async () => ((await dm.get(`${base()}/encounters`)).body as { encounters: { id: string }[] }).encounters.map((e) => e.id);
  const templateIds = async () => ((await callTool(mcp, 'list_templates')).data as { id: string }[]).map((t) => t.id);
  const itemIds = async () => ((await dm.get(`${base()}/inventory`)).body as { items: { id: string }[] }).items.map((i) => i.id);

  it('lists confirm in the schema and keeps the destructive hint', async () => {
    for (const name of ['remove_inventory_item', 'delete_encounter', 'delete_template']) {
      const tool = (await mcp.listTools()).tools.find((t) => t.name === name)!;
      const confirm = (tool.inputSchema.properties as Record<string, { type?: string; description?: string }>).confirm!;
      expect(confirm, name).toMatchObject({ type: 'boolean' });
      expect(confirm.description, name).toContain('Ask the user first');
      expect(tool.inputSchema.required ?? [], name).not.toContain('confirm');
      expect(tool.annotations, name).toMatchObject({ destructiveHint: true, readOnlyHint: false });
      expect(tool.description, name).toContain('confirm: true');
    }
  });

  it('deletes nothing when confirm is missing, false or a string', async () => {
    const encounterId = await makeEncounter('Ambush at the well');
    const templateId = await makeTemplate('Coin purse');
    const itemId = await makeItem('Hempen rope');
    const cases: [string, Record<string, string>, string][] = [
      ['delete_encounter', { campaignId, encounterId }, 'Ambush at the well'],
      ['delete_template', { templateId }, 'Coin purse'],
      ['remove_inventory_item', { campaignId, itemId }, 'Hempen rope'],
    ];
    for (const [name, ids, label] of cases) {
      for (const args of [{}, { confirm: false }]) {
        const res = await callTool(mcp, name, { ...ids, ...args });
        expect(res.isError, name).toBe(true);
        expect(res.text, name).toContain(label);
        expect(res.text, name).toContain('confirm: true');
        expect(res.text, name).toMatch(/no undo|cannot be undone/);
      }
      // The schema rejects the string 'true' (isError result or protocol error); either way nothing is deleted
      const str = await mcp.callTool({ name, arguments: { ...ids, confirm: 'true' } }).then(
        (r) => r.isError,
        () => true,
      );
      expect(str, name).toBe(true);
    }
    expect(await encounterIds()).toContain(encounterId);
    expect(await templateIds()).toContain(templateId);
    expect(await itemIds()).toContain(itemId);
  });

  it('deletes with confirm true', async () => {
    const encounterId = await makeEncounter('The ruined tower');
    const templateId = await makeTemplate('Rumour table');
    const itemId = await makeItem('Crowbar');
    expect((await callTool(mcp, 'delete_encounter', { campaignId, encounterId, confirm: true })).data).toEqual({ deleted: encounterId });
    expect((await callTool(mcp, 'delete_template', { templateId, confirm: true })).data).toEqual({ deleted: templateId });
    expect((await callTool(mcp, 'remove_inventory_item', { campaignId, itemId, confirm: true })).data).toEqual({ removed: itemId });
    expect(await encounterIds()).not.toContain(encounterId);
    expect(await templateIds()).not.toContain(templateId);
    expect(await itemIds()).not.toContain(itemId);
  });

  it('still answers as before when the target does not exist', async () => {
    for (const [name, args] of [
      ['delete_encounter', { campaignId, encounterId: 'nope' }],
      ['delete_template', { templateId: 'nope' }],
      ['remove_inventory_item', { campaignId, itemId: 'nope' }],
    ] as const) {
      const res = await callTool(mcp, name, { ...args });
      expect(res.isError, name).toBe(true);
      expect(res.text, name).not.toContain('confirm: true');
    }
  });

  it('gives players and outsiders the old answers whatever confirm says', async () => {
    const join = async (campaign: string, username: string) => {
      const invite = (await dm.post(`/api/campaigns/${campaign}/invites`, { role: 'player' })).body as { token: string };
      const client = new TestClient(app);
      await client.post('/api/auth/register', { token: invite.token, username, displayName: username, password: 'a long enough password' });
      return { client: await mcpClient(app, await makeToken(client)), userId: ((await client.get('/api/auth/me')).body as { user: { id: string } }).user.id };
    };
    const other = ((await dm.post('/api/campaigns', { name: 'Elsewhere 2', ruleset: '2014' })).body as { id: string }).id;
    const member = await join(campaignId, 'quinn');
    const outsider = await join(other, 'ora');
    const encounterId = await makeEncounter('Cragmaw ambush');
    const templateId = await makeTemplate('Goblin stats');
    const itemId = await makeItem('Party treasure');
    for (const [who, client] of [['player', member.client], ['outsider', outsider.client]] as const) {
      for (const confirm of [undefined, false, true]) {
        const extra = confirm === undefined ? {} : { confirm };
        const enc = await callTool(client, 'delete_encounter', { campaignId, encounterId, ...extra });
        expect(enc.isError, who).toBe(true);
        expect(enc.text, who).not.toContain('confirm: true');
        expect(enc.text, who).not.toContain('Cragmaw ambush');
        const item = await callTool(client, 'remove_inventory_item', { campaignId, itemId, ...extra });
        expect(item.isError, who).toBe(true);
        expect(item.text, who).not.toContain('confirm: true');
        const tpl = await callTool(client, 'delete_template', { templateId, ...extra });
        expect(tpl.isError, who).toBe(true);
        expect(tpl.text, who).not.toContain('confirm: true');
        expect(tpl.text, who).not.toContain('Goblin stats');
      }
    }
    // A player removing their own character's item keeps the old behaviour: no confirm needed
    const pc = (await dm.post(`${base()}/pages`, {
      type: 'pc',
      title: 'Rook',
      facet: { playerUserId: member.userId },
      body: { type: 'doc', content: [] },
    })).body as { id: string };
    const own = (await dm.post(`${base()}/inventory/items`, { ownerPageId: pc.id, itemUid: null, name: 'Lute', quantity: 1, notes: '' })).body as { id: string };
    expect((await callTool(member.client, 'remove_inventory_item', { campaignId, itemId: own.id })).data).toEqual({ removed: own.id });
    // Nothing above was deleted by the refusals
    expect(await encounterIds()).toContain(encounterId);
    expect(await templateIds()).toContain(templateId);
    expect(await itemIds()).toContain(itemId);
  });

  it('keeps the tools away from read-only tokens', async () => {
    const reader = await mcpClient(app, await makeToken(dm, 'read'));
    const names = (await reader.listTools()).tools.map((t) => t.name);
    for (const name of ['remove_inventory_item', 'delete_encounter', 'delete_template']) expect(names).not.toContain(name);
  });
});
