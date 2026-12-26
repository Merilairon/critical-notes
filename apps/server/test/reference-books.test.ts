import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RawDataFile } from '@cn/fivetools';
import { createFixture, createSignedInApp, TestClient, type Fixture } from './helpers';

/** Book/adventure test data: metadata + content files + covers. All content invented. */
const bookAdventureFiles: RawDataFile[] = [
  {
    path: 'books.json',
    json: {
      book: [
        {
          name: 'Test Core Rulebook',
          id: 'TST',
          source: 'TST',
          group: 'core',
          cover: { type: 'internal', path: 'covers/TST.webp' },
          published: '2015-01-01',
          author: 'Test Author',
          contents: [{ name: 'Introduction', headers: ['Welcome'] }],
        },
      ],
    },
  },
  {
    path: 'adventures.json',
    json: {
      adventure: [
        {
          name: 'Test Adventure',
          id: 'TADV',
          source: 'TADV',
          group: 'supplement',
          cover: { type: 'internal', path: 'covers/TADV.webp' },
          published: '2016-06-01',
          author: 'Adventure Author',
          storyline: 'Test Storyline',
          level: { start: 1, end: 5 },
          contents: [{ name: 'Introduction', headers: ['Background'] }],
        },
      ],
    },
  },
  {
    path: 'book/book-tst.json',
    json: {
      bookData: [
        {
          id: 'TST',
          source: 'TST',
          data: [
            { type: 'section', name: 'Introduction', id: '000', page: 5, entries: ['Welcome to the test rulebook.'] },
          ],
        },
      ],
    },
  },
  {
    path: 'adventure/adventure-tadv.json',
    json: {
      adventureData: [
        {
          id: 'TADV',
          source: 'TADV',
          data: [
            { type: 'section', name: 'Introduction', id: '000', page: 2, entries: ['This adventure contains sentinel plot details.'] },
          ],
        },
      ],
    },
  },
];

let fx: Fixture;
let dm: TestClient;
let player: TestClient;
let campaignId: string;

beforeAll(async () => {
  fx = await createFixture({ extraFiles: bookAdventureFiles });
  // Write cover images
  mkdirSync(join(fx.imgPath, 'covers'), { recursive: true });
  writeFileSync(join(fx.imgPath, 'covers', 'TST.webp'), Buffer.from('RIFF0000WEBPVP8 fake book cover'));
  writeFileSync(join(fx.imgPath, 'covers', 'TADV.webp'), Buffer.from('RIFF0000WEBPVP8 fake adventure cover'));
  // Re-run the indexer to pick up the new files
  const { runIndexer } = await import('../src/reference/indexer');
  const { fixtureLists } = await import('./helpers');
  await runIndexer({ srcPath: fx.srcPath, db: fx.indexDb, editionLists: fixtureLists, force: true });

  const app = await createSignedInApp(fx);
  dm = app.client;
  campaignId = (await dm.post('/api/campaigns', { name: 'Book Test', ruleset: '2014' })).body.id;

  // Create a player via invite
  const invite = await dm.post(`/api/campaigns/${campaignId}/invites`, { role: 'player' });
  expect(invite.status).toBe(201);
  player = new TestClient(app.app);
  const reg = await player.post('/api/auth/register', {
    token: invite.body.token,
    username: 'bookplayer',
    displayName: 'Book Player',
    password: 'a long enough password',
  });
  expect(reg.status).toBe(201);
});

afterAll(() => fx.cleanup());

const enc = encodeURIComponent;

describe('book entities in the reference API', () => {
  it('lists books in the kinds panel', async () => {
    const { body } = await dm.get('/api/reference/kinds?ruleset=2014');
    const bookKind = body.kinds.find((k: { kind: string }) => k.kind === 'book');
    expect(bookKind).toBeDefined();
    expect(bookKind.count).toBeGreaterThan(0);
  });

  it('lists book entities', async () => {
    const { status, body } = await dm.get('/api/reference/kinds/book?ruleset=2014');
    expect(status).toBe(200);
    const names = body.items.map((i: { name: string }) => i.name);
    expect(names).toContain('Test Core Rulebook');
  });

  it('returns book detail with cover imagePath and sections', async () => {
    const { status, body } = await dm.get(`/api/reference/entities/${enc('book:tst|tst')}?ruleset=2014`);
    expect(status).toBe(200);
    expect(body.name).toBe('Test Core Rulebook');
    expect(body.kind).toBe('book');
    expect(body.imagePath).toBe('covers/TST.webp');
    expect(Array.isArray(body.data.sections)).toBe(true);
    expect(body.data.sections.length).toBeGreaterThan(0);
  });

  it('includes book summary fields', async () => {
    const { body } = await dm.get(`/api/reference/entities/${enc('book:tst|tst')}?ruleset=2014`);
    expect(body.summary.group).toBe('core');
    expect(body.summary.author).toBe('Test Author');
    expect(body.summary.published).toBe('2015-01-01');
  });

  it('finds books in search by name', async () => {
    const { body } = await dm.get('/api/reference/search?q=test+core&ruleset=2014');
    const bookHit = body.hits.find((h: { kind: string }) => h.kind === 'book');
    expect(bookHit).toBeDefined();
    expect(bookHit.name).toBe('Test Core Rulebook');
  });
});

describe('adventure DM-only filter', () => {
  it('hides adventures from preview mode (no campaignId)', async () => {
    // Preview mode: policyFromQuery without includeDmOnly
    const { body } = await dm.get('/api/reference/kinds?ruleset=2014');
    const advKind = body.kinds.find((k: { kind: string }) => k.kind === 'adventure');
    expect(advKind).toBeUndefined();
  });

  it('returns 404 for adventure entity detail in preview mode', async () => {
    const { status } = await dm.get(`/api/reference/entities/${enc('adventure:tadv|tadv')}?ruleset=2014`);
    expect(status).toBe(404);
  });

  it('hides adventures from adventure list in preview mode', async () => {
    const { status, body } = await dm.get('/api/reference/kinds/adventure?ruleset=2014');
    // The kind is valid but the list is empty (filtered by visibilitySql)
    expect(status).toBe(200);
    expect(body.items).toHaveLength(0);
  });

  it('hides adventures from search in preview mode', async () => {
    const { body } = await dm.get('/api/reference/search?q=test+adventure&ruleset=2014');
    const advHit = body.hits.find((h: { kind: string }) => h.kind === 'adventure');
    expect(advHit).toBeUndefined();
  });

  it('shows adventures to the DM in campaign context', async () => {
    const { body } = await dm.get(`/api/reference/kinds?campaignId=${campaignId}`);
    const advKind = body.kinds.find((k: { kind: string }) => k.kind === 'adventure');
    expect(advKind).toBeDefined();
    expect(advKind.count).toBeGreaterThan(0);
  });

  it('shows adventure detail to the DM in campaign context', async () => {
    const { status, body } = await dm.get(`/api/reference/entities/${enc('adventure:tadv|tadv')}?campaignId=${campaignId}`);
    expect(status).toBe(200);
    expect(body.name).toBe('Test Adventure');
    expect(body.kind).toBe('adventure');
  });

  it('hides adventures from the player in campaign context', async () => {
    const { body } = await player.get(`/api/reference/kinds?campaignId=${campaignId}`);
    const advKind = body.kinds.find((k: { kind: string }) => k.kind === 'adventure');
    expect(advKind).toBeUndefined();
  });

  it('returns 404 for adventure detail to the player in campaign context', async () => {
    const { status } = await player.get(`/api/reference/entities/${enc('adventure:tadv|tadv')}?campaignId=${campaignId}`);
    expect(status).toBe(404);
  });

  it('hides adventure list from the player in campaign context', async () => {
    const { body } = await player.get(`/api/reference/kinds/adventure?campaignId=${campaignId}`);
    expect(body.items).toHaveLength(0);
  });

  it('hides adventures from player search in campaign context', async () => {
    const { body } = await player.get(`/api/reference/search?q=test+adventure&campaignId=${campaignId}`);
    const advHit = body.hits.find((h: { kind: string }) => h.kind === 'adventure');
    expect(advHit).toBeUndefined();
  });

  it('still shows books to the player in campaign context', async () => {
    const { body } = await player.get(`/api/reference/kinds?campaignId=${campaignId}`);
    const bookKind = body.kinds.find((k: { kind: string }) => k.kind === 'book');
    expect(bookKind).toBeDefined();
    expect(bookKind.count).toBeGreaterThan(0);
  });

  it('still shows book detail to the player in campaign context', async () => {
    const { status, body } = await player.get(`/api/reference/entities/${enc('book:tst|tst')}?campaignId=${campaignId}`);
    expect(status).toBe(200);
    expect(body.name).toBe('Test Core Rulebook');
  });
});
