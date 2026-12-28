# Campaign activity feed — design note (release 1.7, task N2.1)

Signed decisions: **D53** (feed source and DM scope, plan OD1(a)) and **D54** (the player last-seen marker, plan OD2(a)). Plan: `docs/plans/1.7.md`. PRD: §9 N2.

## 1. Data source (D53)

The feed is a **read over `page_revisions`**, not a new store. Every content write already records, in the same transaction: `campaignId`, `pageId`, `revision`, `title`, `cause` (`RevisionCause`), `authorUserId`, `source` (`web`/`player`/`mcp`/`system`), `tokenId`, `createdAt` (`apps/server/src/services/revisions.ts`). Author and token names come from the existing joins to `users` and `apiTokens` (the `PageHistoryService.columns()` pattern, `apps/server/src/services/page-history.ts`).

The console `audit()` log (`apps/server/src/lib/audit.ts`) is **not** a candidate: it is not queryable.

## 2. DM feed contract

`GET /api/campaigns/:cid/activity` (new route file `apps/server/src/routes/activity.ts`, registered in `app.ts`; DM/co-DM only — players get the player contract below, never this one).

- Query: `page_revisions` where `campaignId = :cid`, joined to `pages` (live only — `deletedAt` null — so trashed pages never appear) and to `users`/`apiTokens` for names; newest first; cursor pagination (`before=<createdAt>:<revision>`, limit ≤ 50).
- Entry shape: `{ at, pageId, pageTitle, pageType, cause, revision, author: { id, displayName } | null, source, tokenName }`.
- Cause labels: create / edit / restore / template sync / template apply / edition migration / import / tracker / character / level-up / tracking / baseline — the UI renders the existing `RevisionCause` vocabulary; `system` rows (lazy baselines) are excluded from the feed.
- MCP writes show as "via AI assistant (token name)" — the same label the history panel uses (N1).
- Live arrival: the client prepends entries when the existing `page-updated` / `page-shared` SSE events fire (`packages/shared/src/events.ts`; no new event kinds, no polling). Since N2.4 (D62) `page-updated` publishes for **every** committed page write — regular edits GM-only, sheet writes to their visible-player audience — so another GM's regular edit now arrives live; deletions/restores and details/properties-only writes still emit nothing (notes `docs/plans/notes/N2.4.md`).

## 3. Player "what's new" contract (D54)

`GET /api/campaigns/:cid/activity?mode=player` — same read, **filtered through the visible-page set by construction**: the query joins `pages` and applies the same visibility filter the search route uses (`apps/server/src/routes/campaigns.ts:370`), so a player only ever receives entries for pages they can see — titles included. Trashed pages excluded. DM-only causes on visible pages (e.g. a tracker sync) are included only if the page itself is visible; the filter is the page, never the cause.

The "since" cursor is the member's `last_seen_at` (D54): a new column on `campaign_members` (SQLite + Postgres migration pair, auto-run on start per PRD M5), **updated when the member opens the campaign, throttled to at most one write per 5 minutes per member** (a write per page load would amplify; the throttle bounds it). Response entries carry `at`; the client renders "new since your last visit" and the empty state when nothing is new.

## 4. Honest limits (stated in the UI copy)

- **Folding**: revisions fold within the 2-minute coalesce window (`mayFold`, revisions.ts:114) — a run of saves by one author shows as **one** feed entry, starting when the run began. Per-tick character-tracking entries are therefore not individually visible (backlog flag, plan §7).
- **Retention**: the `HistoryPruner` and `HISTORY_*` settings bound how far back `page_revisions` keeps rows; the feed reads only what history retains. A deeper feed than history keeps is a retention-settings decision, not this release (plan §7).

## 5. Safety

- The player feed never receives revision rows of pages outside the visible set — enforced in the query, proven by the sentinel crawl (`apps/server/test/visibility.test.ts`): a planted DM-only page edit must not appear, title included; a trashed page's entries must not appear.
- AppSec reviews the player-feed filter before the gate (plan N2.2).
- No content payloads: entries carry titles and metadata only, never bodies — same pointer discipline as the event stream.

## 6. Out of scope

Per-tick tracking entries; a feed deeper than history retention; a new event store; activity for non-page resources (campaign settings changes etc. — flag to the Product Manager if demanded).
