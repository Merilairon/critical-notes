import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getMeta, openIndexDb, setMeta, type IndexDb } from '../src/reference/index-db';
import { ensurePageSearchIndex, PAGE_REBUILD_KEY } from '../src/reference/page-rebuild';

describe('ensurePageSearchIndex (the boot rebuild gate, 1.7.1 T4)', () => {
  let db: IndexDb;
  beforeEach(() => {
    db = openIndexDb(':memory:');
  });
  afterEach(() => {
    db.close();
  });

  it('rebuilds an empty index and clears the flag after success', () => {
    const logs: string[] = [];
    const n = ensurePageSearchIndex(db, { count: () => 0 }, () => 5, (m) => logs.push(m));
    expect(n).toBe(5);
    expect(logs).toEqual(['Page index rebuilt for 5 pages']);
    expect(getMeta(db, PAGE_REBUILD_KEY)).toBe('0');
  });

  it('skips the rebuild when the index is populated and no rebuild is pending', () => {
    let called = false;
    const n = ensurePageSearchIndex(db, { count: () => 12 }, () => {
      called = true;
      return 12;
    });
    expect(n).toBeNull();
    expect(called).toBe(false);
    expect(getMeta(db, PAGE_REBUILD_KEY)).toBeNull();
  });

  it('retries when the flag is set even though rows exist (a crash midway left a partial index)', () => {
    setMeta(db, PAGE_REBUILD_KEY, '1');
    const n = ensurePageSearchIndex(db, { count: () => 12 }, () => 12, () => {});
    expect(n).toBe(12);
    expect(getMeta(db, PAGE_REBUILD_KEY)).toBe('0');
  });

  it('a rebuild that throws leaves the flag set, and the next call retries and clears it', () => {
    setMeta(db, PAGE_REBUILD_KEY, '1');
    expect(() =>
      ensurePageSearchIndex(
        db,
        { count: () => 3 },
        () => {
          throw new Error('disk full');
        },
        () => {},
      ),
    ).toThrow('disk full');
    // The crash left the flag set — the gate reads the flag, not the row count
    expect(getMeta(db, PAGE_REBUILD_KEY)).toBe('1');
    // The next boot retries: reindexAll upserts per page, so the retry is idempotent
    const n = ensurePageSearchIndex(db, { count: () => 3 }, () => 3, () => {});
    expect(n).toBe(3);
    expect(getMeta(db, PAGE_REBUILD_KEY)).toBe('0');
  });
});
