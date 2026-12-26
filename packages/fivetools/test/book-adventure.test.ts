import { describe, expect, it } from 'vitest';
import { buildDataset } from '../src/dataset/build';
import { buildSummary } from '../src/dataset/summary';
import { entityText } from '../src/dataset/text';
import { identityKey, isKind, kindForProp } from '../src/kinds';
import type { RawDataFile } from '../src/dataset/build';

/** Synthetic book/adventure data shaped like 5etools books.json + book/*.json. All content invented. */
const bookFiles: RawDataFile[] = [
  {
    path: 'books.json',
    json: {
      book: [
        {
          name: 'Test Core Rulebook',
          id: 'TCR',
          source: 'TCR',
          group: 'core',
          cover: { type: 'internal', path: 'covers/TCR.webp' },
          published: '2015-01-01',
          author: 'Test Author',
          contents: [
            { name: 'Introduction', headers: ['Welcome', 'How to Play'] },
            { name: 'Chapter 1: Races', ordinal: { type: 'chapter', identifier: 1 }, headers: ['Dwarf', 'Elf'] },
          ],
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
          id: 'TA',
          source: 'TA',
          group: 'supplement',
          cover: { type: 'internal', path: 'covers/TA.webp' },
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
    path: 'book/book-tcr.json',
    json: {
      bookData: [
        {
          id: 'TCR',
          source: 'TCR',
          data: [
            {
              type: 'section',
              name: 'Introduction',
              id: '000',
              page: 5,
              entries: ['Welcome to the test rulebook.', { type: 'entries', name: 'How to Play', entries: ['Roll dice.'] }],
            },
            {
              type: 'section',
              name: 'Chapter 1: Races',
              id: '001',
              page: 17,
              entries: ['Choose a race.', { type: 'entries', name: 'Dwarf', entries: ['Short and sturdy.'] }],
            },
          ],
        },
      ],
    },
  },
  {
    path: 'adventure/adventure-ta.json',
    json: {
      adventureData: [
        {
          id: 'TA',
          source: 'TA',
          data: [
            {
              type: 'section',
              name: 'Introduction',
              id: '000',
              page: 2,
              entries: ['This adventure is for testing.'],
            },
          ],
        },
      ],
    },
  },
];

const result = buildDataset(bookFiles);
const byUid = new Map(result.entities.map((e) => [e.uid, e]));

describe('book/adventure kinds', () => {
  it('registers book and adventure as valid kinds', () => {
    expect(isKind('book')).toBe(true);
    expect(isKind('adventure')).toBe(true);
    expect(kindForProp('book')).toBe('book');
    expect(kindForProp('adventure')).toBe('adventure');
  });

  it('builds book entities from metadata + content merge', () => {
    const book = byUid.get('book:tcr|tcr');
    expect(book).toBeDefined();
    expect(book!.kind).toBe('book');
    expect(book!.name).toBe('Test Core Rulebook');
    expect(book!.source).toBe('TCR');
    // Full section tree merged from book/book-tcr.json
    const sections = book!.data.sections as unknown[];
    expect(Array.isArray(sections)).toBe(true);
    expect(sections).toHaveLength(2);
    expect((sections[0] as Record<string, unknown>).name).toBe('Introduction');
  });

  it('builds adventure entities from metadata + content merge', () => {
    const adv = byUid.get('adventure:ta|ta');
    expect(adv).toBeDefined();
    expect(adv!.kind).toBe('adventure');
    expect(adv!.name).toBe('Test Adventure');
    const sections = adv!.data.sections as unknown[];
    expect(Array.isArray(sections)).toBe(true);
    expect(sections).toHaveLength(1);
  });

  it('maps cover path to synthetic images array for the indexer', () => {
    const book = byUid.get('book:tcr|tcr');
    const images = book!.data.images as { href: { type: string; path: string } }[];
    expect(images).toBeDefined();
    expect(images[0]!.href.type).toBe('internal');
    expect(images[0]!.href.path).toBe('covers/TCR.webp');
  });

  it('does not duplicate entities when content file exists without metadata entry', () => {
    // Only entities with metadata entries are emitted; content-only sources are skipped.
    const bookEntities = result.entities.filter((e) => e.kind === 'book');
    expect(bookEntities).toHaveLength(1);
  });
});

describe('book/adventure identityKey', () => {
  it('uses id over name for stable identity', () => {
    const key = identityKey('book', { name: 'Test Core Rulebook', id: 'TCR', source: 'TCR' });
    expect(key).toBe('tcr|tcr');
  });

  it('falls back to name when id is absent', () => {
    const key = identityKey('book', { name: 'No Id Book', source: 'NIB' });
    expect(key).toBe('no id book|nib');
  });

  it('handles bookData wrapper entries', () => {
    const key = identityKey('bookData', { id: 'TCR', source: 'TCR', data: [] });
    expect(key).toBe('tcr|tcr');
  });
});

describe('book/adventure buildSummary', () => {
  it('summarizes books with group, published, author, contentsCount', () => {
    const summary = buildSummary('book', {
      group: 'core',
      published: '2015-01-01',
      author: 'Test Author',
      contents: [{ name: 'A' }, { name: 'B' }],
    });
    expect(summary).toEqual({
      group: 'core',
      published: '2015-01-01',
      author: 'Test Author',
      contentsCount: 2,
    });
  });

  it('summarizes adventures with storyline and level range', () => {
    const summary = buildSummary('adventure', {
      group: 'supplement',
      published: '2016-06-01',
      author: 'Adventure Author',
      storyline: 'Test Storyline',
      level: { start: 1, end: 5 },
    });
    expect(summary).toEqual({
      group: 'supplement',
      published: '2016-06-01',
      author: 'Adventure Author',
      storyline: 'Test Storyline',
      levelStart: 1,
      levelEnd: 5,
    });
  });
});

describe('book/adventure entityText', () => {
  it('extracts TOC headings from contents for search', () => {
    const text = entityText({
      contents: [
        { name: 'Introduction', headers: ['Welcome', 'How to Play'] },
        { name: 'Chapter 1', headers: ['Dwarf', 'Elf'] },
      ],
    });
    expect(text).toContain('Introduction');
    expect(text).toContain('Welcome');
    expect(text).toContain('Chapter 1');
    expect(text).toContain('Dwarf');
  });
});
