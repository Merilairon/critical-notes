/** MCP character tools (task C6.1): get_character_sheet and level_up_character, through the real /mcp with real tokens. */
import type { Client } from '@modelcontextprotocol/client';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageRevisions } from '../src/db/schema';
import { Api } from '../src/mcp/api';
import { createFixture, createSignedInApp, characterFiles, TestClient, type Fixture, type TestApp } from './helpers';
import { callTool, makeToken, mcpClient } from './mcp-client';
import { uid } from '../../../packages/fivetools/test/fixtures/character-engine';

let fx: Fixture;
let app: TestApp;
let dm: TestClient;
let dmId: string;
let mcp: Client;
let campaignId: string;
let tokenId: string;
const base = () => `/api/campaigns/${campaignId}`;

/** The C1.3 baseline build against the synthetic dataset (a legal level-1 Bladeslinger; identifiers only). */
const build = () => ({
  abilityMethod: 'standard',
  baseAbilities: { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 },
  speciesUid: uid.species,
  backgroundUid: uid.background,
  classes: [{ classUid: uid.bladeslinger, level: 1 }],
  skills: ['acrobatics', 'stealth', 'insight'],
  languages: ['common', 'giant', 'ignan'],
  equipment: [{ uid: uid.item.shortblade }],
  equipmentChoice: { lines: { '0': 'a' } },
  spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [], prepared: [uid.spell.riverLance, uid.spell.flare] },
});

const GM_NOTES = 'SENTINEL the villain behind this character';

beforeAll(async () => {
  fx = await createFixture({ extraFiles: characterFiles });
  ({ app, client: dm } = await createSignedInApp(fx));
  campaignId = (await dm.post('/api/campaigns', { name: 'Party', ruleset: '2014' })).body.id;
  dmId = (await dm.get('/api/auth/me')).body.user.id;
  mcp = await mcpClient(app, await makeToken(dm, 'write', 'assistant'));
  tokenId = ((await dm.get('/api/auth/tokens')).body as { tokens: { id: string; name: string }[] }).tokens.find((t) => t.name === 'assistant')!.id;
}, 60_000);
afterAll(() => fx.cleanup());

async function join(role: 'player' | 'codm', username: string) {
  const invite = (await dm.post(`${base()}/invites`, { role })).body as { token: string };
  const client = new TestClient(app);
  await client.post('/api/auth/register', { token: invite.token, username, displayName: username, password: 'a long enough password' });
  return { client, userId: ((await client.get('/api/auth/me')).body as { user: { id: string } }).user.id };
}

const makeCharacter = async (title: string, extra: Record<string, unknown> = {}) =>
  (await dm.post(`${base()}/characters`, { title, build: build(), ...extra })).body as { page: { id: string }; sheet: { revision: number } };

const rowsOf = (pageId: string) => fx.db.select().from(pageRevisions).where(eq(pageRevisions.pageId, pageId)).all().sort((a, b) => a.revision - b.revision);

describe('characters through MCP (task C6.1)', () => {
  it('re-prepares per class through the standalone route, gated, with nothing written on a refusal', async () => {
    const { page } = await makeCharacter('Mira');
    const read = await callTool(mcp, 'get_character_sheet', { campaignId, pageId: page.id });
    const res = await callTool(mcp, 'reprepare_character', {
      campaignId,
      pageId: page.id,
      revision: read.data.sheet.revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] },
    });
    expect(res.isError).toBe(false);
    const spells = (res.data.sheet.build as { spells: { preparedByClass?: Record<string, string[]>; prepared?: string[] } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance] });
    expect(spells.prepared).toBeUndefined(); // the legacy flat key is cleared
    // No rest rode along: the slot spend state is untouched by a re-prepare.
    expect((res.data.sheet.rest as { slots: { spent: number[] } }).slots.spent).toEqual([0]);

    // The gate: a pact caster's list changes only at level-up — refused, and nothing is written.
    const pactBuild = { ...build(), classes: [{ classUid: uid.tidecaller, level: 1 }], spells: { cantrips: [], known: [], prepared: [] } };
    const pact = await makeCharacter('Pact Mira', { build: pactBuild });
    const pactRead = await callTool(mcp, 'get_character_sheet', { campaignId, pageId: pact.page.id });
    const refused = await callTool(mcp, 'reprepare_character', {
      campaignId,
      pageId: pact.page.id,
      revision: pactRead.data.sheet.revision,
      preparedByClass: { [uid.tidecaller]: [uid.spell.emberMark] },
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('level-up');
    const after = await callTool(mcp, 'get_character_sheet', { campaignId, pageId: pact.page.id });
    expect(after.data.sheet.revision).toBe(pactRead.data.sheet.revision); // nothing was written
    // A class the build does not have is refused too.
    const stranger = await callTool(mcp, 'reprepare_character', {
      campaignId,
      pageId: page.id,
      revision: res.data.sheet.revision,
      preparedByClass: { [uid.tidecaller]: [uid.spell.emberMark] },
    });
    expect(stranger.isError).toBe(true);
  });

  it('keeps the lists of classes not sent on a multiclass character (the documented merge)', async () => {
    const multiBuild = {
      ...build(),
      baseAbilities: { str: 8, dex: 14, con: 12, int: 15, wis: 13, cha: 10 },
      classes: [
        { classUid: uid.bladeslinger, level: 1 },
        { classUid: uid.riverwarden, level: 1 },
      ],
    };
    const { page } = await makeCharacter('Multi Mira', { build: multiBuild });
    const read = await callTool(mcp, 'get_character_sheet', { campaignId, pageId: page.id });
    const first = await callTool(mcp, 'reprepare_character', {
      campaignId,
      pageId: page.id,
      revision: read.data.sheet.revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance], [uid.riverwarden]: [uid.spell.tidalWard] },
    });
    expect(first.isError).toBe(false);
    // Only Riverwarden's key is sent now: Bladeslinger's stored list must survive (the tool contract).
    const second = await callTool(mcp, 'reprepare_character', {
      campaignId,
      pageId: page.id,
      revision: first.data.sheet.revision,
      preparedByClass: { [uid.riverwarden]: [uid.spell.tidalWard] },
    });
    expect(second.isError).toBe(false);
    const spells = (second.data.sheet.build as { spells: { preparedByClass?: Record<string, string[]> } }).spells;
    expect(spells.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance], [uid.riverwarden]: [uid.spell.tidalWard] });
  });

  it('lets the GM read a sheet and level the character, recorded as an MCP write with the token', async () => {
    const { page } = await makeCharacter('Wren', { gmNotes: GM_NOTES });
    const read = await callTool(mcp, 'get_character_sheet', { campaignId, pageId: page.id });
    expect(read.isError).toBe(false);
    expect(read.data.sheet.pageId).toBe(page.id);
    expect(read.data.sheet.gmNotes).toBe(GM_NOTES); // the GM's projection carries the notes
    expect((read.data.sheet.build as { classes: { classUid: string; level: number }[] }).classes).toEqual([{ classUid: uid.bladeslinger, level: 1 }]);
    expect(read.data.drift).toBe(false);

    const leveled = await callTool(mcp, 'level_up_character', {
      campaignId,
      pageId: page.id,
      revision: read.data.sheet.revision,
      choices: { classUid: uid.bladeslinger, hp: { method: 'average' } },
    });
    expect(leveled.isError).toBe(false);
    expect((leveled.data.sheet.derived as { level: number }).level).toBe(2);
    const log = leveled.data.sheet.levelUpLog as { level: number; classUid: string; revision?: number }[];
    expect(log.at(-1)).toMatchObject({ level: 2, classUid: uid.bladeslinger });
    // The REST layer sees the same write, and the history row is attributed to the assistant and its token
    const sheet = (await dm.get(`${base()}/pages/${page.id}/sheet`)).body as { sheet: { derived: { level: number } } };
    expect(sheet.sheet.derived.level).toBe(2);
    expect(rowsOf(page.id).at(-1)).toMatchObject({ cause: 'level_up', source: 'mcp', tokenId, authorUserId: dmId });
  });

  it("returns the validator's error list on an illegal write and changes nothing", async () => {
    const { page } = await makeCharacter('Tam');
    const before = (await dm.get(`${base()}/pages/${page.id}/sheet`)).body as { sheet: { revision: number; derived: { level: number } } };
    const bad = await callTool(mcp, 'level_up_character', {
      campaignId,
      pageId: page.id,
      revision: before.sheet.revision,
      choices: { classUid: 'class:nope|tst', hp: { method: 'average' } },
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('The character build cannot be saved');
    expect(bad.text).toContain('classUid'); // the error list travels, not just the headline
    const after = (await dm.get(`${base()}/pages/${page.id}/sheet`)).body as { sheet: { revision: number; derived: { level: number } } };
    expect(after.sheet.revision).toBe(before.sheet.revision);
    expect(after.sheet.derived.level).toBe(1);
    expect(rowsOf(page.id)).toHaveLength(1); // nothing was written
  });

  it('refuses a stale revision with the read-it-again answer, and bad ids', async () => {
    const { page } = await makeCharacter('Rosa');
    const read = await callTool(mcp, 'get_character_sheet', { campaignId, pageId: page.id });
    const revision = read.data.sheet.revision as number;
    // Someone else levels the character first
    await callTool(mcp, 'level_up_character', { campaignId, pageId: page.id, revision, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    const stale = await callTool(mcp, 'level_up_character', { campaignId, pageId: page.id, revision, choices: { classUid: uid.bladeslinger, hp: { method: 'average' } } });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain('read it again');
    expect((await callTool(mcp, 'get_character_sheet', { campaignId, pageId: 'nope' })).isError).toBe(true);
    expect((await callTool(mcp, 'get_character_sheet', { campaignId: 'nope', pageId: page.id })).isError).toBe(true);
    expect((await callTool(mcp, 'level_up_character', { campaignId, pageId: 'nope', revision: 1, choices: { classUid: uid.bladeslinger } })).isError).toBe(true);
    // An id that tries to change the path is encoded and finds no page
    expect((await callTool(mcp, 'get_character_sheet', { campaignId, pageId: `${page.id}/../${page.id}` })).isError).toBe(true);
    // The API client behind the tools refuses the neighbouring routes outright
    const api = new Api(app, { userId: dmId, scope: 'write' });
    for (const [m, u] of [
      ['GET', `${base()}/pages/${page.id}/sheet.pdf`],
      ['PATCH', `${base()}/pages/${page.id}/sheet`],
      ['PUT', `${base()}/pages/${page.id}/sheet`],
      ['POST', `${base()}/pages/${page.id}/level-up/preview`],
      ['POST', `${base()}/pages/${page.id}/level-up/undo`],
      ['POST', `${base()}/pages/${page.id}/rest`],
    ] as const)
      await expect(api.request(m, u, m === 'POST' ? {} : undefined)).rejects.toMatchObject({ status: 403, message: expect.stringContaining('Not available') });
  });

  it('keeps a read token to the read tool, and refuses its write at the REST layer too', async () => {
    const { page } = await makeCharacter('Bert');
    const reader = await mcpClient(app, await makeToken(dm, 'read'));
    const names = (await reader.listTools()).tools.map((t) => t.name);
    expect(names).toContain('get_character_sheet');
    expect(names).not.toContain('level_up_character');
    expect(names).not.toContain('reprepare_character');
    expect((await callTool(reader, 'get_character_sheet', { campaignId, pageId: page.id })).isError).toBe(false);
    await expect(new Api(app, { userId: dmId, scope: 'read' }).post(`${base()}/pages/${page.id}/level-up`, { revision: 1, choices: { classUid: uid.bladeslinger } })).rejects.toMatchObject({ status: 403 });
  });

  it("lets a player read and level their own character, never another's, and never leaks the GM notes", async () => {
    const { client: patClient, userId: patId } = await join('player', 'pat');
    const { client: samClient } = await join('player', 'sam');
    const own = await makeCharacter('Pat the Brave', { playerUserId: patId, gmNotes: GM_NOTES });
    const pat = await mcpClient(app, await makeToken(patClient));
    const sam = await mcpClient(app, await makeToken(samClient));

    // The player reads their own sheet: the projection drops the GM notes
    const read = await callTool(pat, 'get_character_sheet', { campaignId, pageId: own.page.id });
    expect(read.isError).toBe(false);
    expect(read.text).not.toContain('SENTINEL');
    expect(read.data.sheet.gmNotes).toBeUndefined();
    // … and levels it through the same validator
    const leveled = await callTool(pat, 'level_up_character', {
      campaignId,
      pageId: own.page.id,
      revision: read.data.sheet.revision,
      choices: { classUid: uid.bladeslinger, hp: { method: 'average' } },
    });
    expect(leveled.isError).toBe(false);
    expect((leveled.data.sheet.derived as { level: number }).level).toBe(2);
    expect(leveled.text).not.toContain('SENTINEL');

    // Another member reads the shared character (visibility 'all' is the creation default): the projection
    // still drops the GM notes
    const sharedRead = await callTool(sam, 'get_character_sheet', { campaignId, pageId: own.page.id });
    expect(sharedRead.isError).toBe(false);
    expect(sharedRead.text).not.toContain('SENTINEL');
    expect(sharedRead.data.sheet.gmNotes).toBeUndefined();
    // … but only the GM or the character's own player levels it or re-prepares it
    expect((await callTool(sam, 'level_up_character', { campaignId, pageId: own.page.id, revision: 1, choices: { classUid: uid.bladeslinger } })).isError).toBe(true);
    const ownRead = await callTool(pat, 'get_character_sheet', { campaignId, pageId: own.page.id });
    const repared = await callTool(pat, 'reprepare_character', {
      campaignId,
      pageId: own.page.id,
      revision: ownRead.data.sheet.revision,
      preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] },
    });
    expect(repared.isError).toBe(false);
    expect(repared.text).not.toContain('SENTINEL'); // the player projection still drops the GM notes
    expect((await callTool(sam, 'reprepare_character', { campaignId, pageId: own.page.id, revision: 1, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).isError).toBe(true);
    // A DM-only character is invisible to players on both tools (404 like the web)
    const hidden = await makeCharacter('Hidden Hero', { visibility: 'dm', gmNotes: GM_NOTES });
    expect((await callTool(pat, 'get_character_sheet', { campaignId, pageId: hidden.page.id })).isError).toBe(true);
    expect((await callTool(pat, 'level_up_character', { campaignId, pageId: hidden.page.id, revision: 1, choices: { classUid: uid.bladeslinger } })).isError).toBe(true);

    // An outsider (a member of another campaign only) is refused as well
    const elsewhere = (await dm.post('/api/campaigns', { name: 'Elsewhere', ruleset: '2014' })).body as { id: string };
    const invite = (await dm.post(`/api/campaigns/${elsewhere.id}/invites`, { role: 'player' })).body as { token: string };
    const outsiderClient = new TestClient(app);
    await outsiderClient.post('/api/auth/register', { token: invite.token, username: 'nosy', displayName: 'Nosy', password: 'a long enough password' });
    const outsider = await mcpClient(app, await makeToken(outsiderClient));
    expect((await callTool(outsider, 'get_character_sheet', { campaignId, pageId: own.page.id })).isError).toBe(true);
    expect((await callTool(outsider, 'level_up_character', { campaignId, pageId: own.page.id, revision: 1, choices: { classUid: uid.bladeslinger } })).isError).toBe(true);
    expect((await callTool(outsider, 'reprepare_character', { campaignId, pageId: own.page.id, revision: 1, preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } })).isError).toBe(true);
  });
});
