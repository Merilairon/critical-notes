/**
 * The campaign activity feed (release 1.7, task N2.2; design: docs/design/activity-feed.md, decisions D53/D54).
 * A read over `page_revisions` — no new store, no double write (D53). Entries carry titles and metadata only,
 * never bodies: the same pointer discipline as the event stream. The player feed applies the visible-page
 * filter in the query itself — the same predicate as `VisibilityService.visiblePageIds` — so a revision row
 * of a page the player cannot see never leaves the database, titles included.
 *
 * Two deviations from the design note, both flagged for the task review (docs/plans/notes/N2.2.md):
 * - The cursor is `before=<createdAt>:<pageId>:<revision>`, not `<createdAt>:<revision>`: revision numbers are
 *   per-page, so the design's cursor is not globally unique and a keyset on it can skip or duplicate entries.
 * - The D54 marker moves inside the player feed read (read marker → query → throttled write), not on the
 *   campaign GET: a write on open would set the marker to now before the feed read and zero the feed every time.
 */
import { and, desc, eq, exists, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { AppDb } from '../db';
import { apiTokens, campaignMembers, characterFacets, pageRevisions, pages, pageViewers, users } from '../db/schema';
import { badRequest } from '../lib/http';
import type { RevisionCause, RevisionSource } from './revisions';
import type { Viewer } from './visibility';

export const MAX_FEED_PAGE = 50;
/** D54: the marker moves at most once per 5 minutes per member (a write per page load would amplify). */
export const MARK_SEEN_THROTTLE_MS = 5 * 60 * 1000;

export interface ActivityEntry {
  /** Epoch ms of the revision. */
  at: number;
  pageId: string;
  /** The page's title as of this revision (page_revisions.title). */
  pageTitle: string;
  /** The live page's type. */
  pageType: string;
  cause: RevisionCause;
  revision: number;
  author: { id: string; displayName: string } | null;
  source: RevisionSource;
  /** The token's current name when `source` is `mcp`; null when it was deleted. */
  tokenName: string | null;
}

export interface ActivityFeed {
  entries: ActivityEntry[];
  /** Cursor for the next (older) page; null when this page reached the oldest retained entries. */
  nextCursor: string | null;
  /** Player mode only: the marker value the entries are "new since" (null when the feed was never read). */
  since: number | null;
}

export type FeedMode = 'dm' | 'player';

/** The cursor keyset. Unique because (pageId, revision) is unique per page. */
interface Cursor {
  at: number;
  pageId: string;
  revision: number;
}

const encodeCursor = (c: Cursor) => `${c.at}:${c.pageId}:${c.revision}`;

function decodeCursor(raw: string): Cursor {
  const parts = raw.split(':');
  const revisionRaw = parts.pop();
  const pageId = parts.pop();
  const atRaw = parts.join(':');
  if (!pageId || !/^\d+$/.test(atRaw) || !revisionRaw || !/^-?\d+$/.test(revisionRaw)) throw badRequest('Invalid cursor');
  const at = Number(atRaw);
  const revision = Number(revisionRaw);
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(revision)) throw badRequest('Invalid cursor');
  return { at, pageId, revision };
}

export class ActivityService {
  constructor(private readonly db: AppDb) {}

  /**
   * The visible-page predicate for a player, as SQL — the same answer as `VisibilityService.visiblePageIds`:
   * shared with all players, shared with them by name, or a character assigned to them.
   */
  private playerVisible(viewer: Viewer) {
    return or(
      eq(pages.visibility, 'all'),
      and(
        eq(pages.visibility, 'selected'),
        exists(
          this.db
            .select({ one: sql`1` })
            .from(pageViewers)
            .where(and(eq(pageViewers.pageId, pages.id), eq(pageViewers.userId, viewer.userId))),
        ),
      ),
      exists(
        this.db
          .select({ one: sql`1` })
          .from(characterFacets)
          .where(and(eq(characterFacets.pageId, pages.id), eq(characterFacets.playerUserId, viewer.userId))),
      ),
    );
  }

  /**
   * The feed, newest first. DM mode reads the whole campaign (live pages only); player mode reads only the
   * visible pages, newer than the member's D54 marker, and moves that marker (throttled) once the read is done.
   */
  feed(campaignId: string, viewer: Viewer, opts: { mode: FeedMode; before?: string; limit?: number }): ActivityFeed {
    const limit = Math.min(Math.max(opts.limit ?? MAX_FEED_PAGE, 1), MAX_FEED_PAGE);
    const before = opts.before === undefined ? undefined : decodeCursor(opts.before);
    const player = opts.mode === 'player';

    // The marker is read BEFORE this request moves it (markSeen below), so one open shows what is new since
    // the previous one. `since` is returned so the client can state the window honestly.
    let since: number | null = null;
    if (player) {
      const member = this.db
        .select({ lastSeenAt: campaignMembers.lastSeenAt })
        .from(campaignMembers)
        .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, viewer.userId)))
        .get();
      since = member?.lastSeenAt ?? null;
    }

    const rows = this.db
      .select({
        at: pageRevisions.createdAt,
        pageId: pageRevisions.pageId,
        pageTitle: pageRevisions.title,
        pageType: pages.type,
        cause: pageRevisions.cause,
        revision: pageRevisions.revision,
        authorId: users.id,
        authorName: users.displayName,
        source: pageRevisions.source,
        tokenName: apiTokens.name,
      })
      .from(pageRevisions)
      .innerJoin(pages, eq(pages.id, pageRevisions.pageId))
      .leftJoin(users, eq(users.id, pageRevisions.authorUserId))
      .leftJoin(apiTokens, eq(apiTokens.id, pageRevisions.tokenId))
      .where(
        and(
          eq(pageRevisions.campaignId, campaignId),
          isNull(pages.deletedAt),
          ne(pageRevisions.source, 'system'),
          player ? this.playerVisible(viewer) : undefined,
          since === null ? undefined : gt(pageRevisions.createdAt, since),
          before === undefined
            ? undefined
            : sql`(${pageRevisions.createdAt}, ${pageRevisions.pageId}, ${pageRevisions.revision}) < (${before.at}, ${before.pageId}, ${before.revision})`,
        ),
      )
      .orderBy(desc(pageRevisions.createdAt), desc(pageRevisions.pageId), desc(pageRevisions.revision))
      .limit(limit + 1)
      .all();

    if (player) this.markSeen(campaignId, viewer.userId);

    const hasMore = rows.length > limit;
    const entries: ActivityEntry[] = rows.slice(0, limit).map((r) => ({
      at: r.at,
      pageId: r.pageId,
      pageTitle: r.pageTitle,
      pageType: r.pageType,
      cause: r.cause as RevisionCause,
      revision: r.revision,
      author: r.authorId ? { id: r.authorId, displayName: r.authorName ?? '' } : null,
      source: r.source as RevisionSource,
      tokenName: r.tokenName,
    }));
    const last = entries[entries.length - 1];
    return {
      entries,
      nextCursor: hasMore && last ? encodeCursor({ at: last.at, pageId: last.pageId, revision: last.revision }) : null,
      since,
    };
  }

  /** D54: move the marker to now, at most once per throttle window — one guarded statement, no read needed. */
  private markSeen(campaignId: string, userId: string): void {
    const now = Date.now();
    this.db
      .update(campaignMembers)
      .set({ lastSeenAt: now })
      .where(
        and(
          eq(campaignMembers.campaignId, campaignId),
          eq(campaignMembers.userId, userId),
          or(isNull(campaignMembers.lastSeenAt), lt(campaignMembers.lastSeenAt, now - MARK_SEEN_THROTTLE_MS)),
        ),
      )
      .run();
  }
}
