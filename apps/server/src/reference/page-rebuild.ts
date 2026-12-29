/**
 * The boot-time page search index rebuild, extracted from main.ts so the pending-flag gate is testable
 * (1.7.1 T4). The index is derived and rebuildable; the flag lives in its meta table (no app-schema
 * migration).
 */
import { getMeta, setMeta, type IndexDb } from './index-db';

/** The meta key recording that a rebuild started but has not finished. */
export const PAGE_REBUILD_KEY = 'page_search_rebuild_pending';

/**
 * Rebuilds the page search index when one is pending or missing, and reports how many pages were
 * reindexed (null when no rebuild ran). The flag is set before the rebuild and cleared only after it
 * succeeds: a rebuild that throws leaves the flag set, so the next boot retries — reindexAll upserts
 * per page, so a retry is idempotent. Gated on the flag, not the row count: a rebuild that crashed
 * midway left count > 0 and every later boot skipped it forever (a permanently partial index).
 */
export function ensurePageSearchIndex(
  indexDb: IndexDb,
  pageSearch: { count(): number },
  reindexAll: () => number,
  log: (message: string) => void = console.log,
): number | null {
  if (getMeta(indexDb, PAGE_REBUILD_KEY) !== '1' && pageSearch.count() > 0) return null;
  setMeta(indexDb, PAGE_REBUILD_KEY, '1');
  const n = reindexAll();
  if (n) log(`Page index rebuilt for ${n} pages`);
  setMeta(indexDb, PAGE_REBUILD_KEY, '0');
  return n;
}
