# Release 1.7.0 certification — Stay in sync

| | |
|---|---|
| Release | 1.7.0 (release name: 1.7 — Stay in sync) |
| Certified | 2026-12-28 |
| Tree | the records commit on top of `9c1f0eb` (version bump + CHANGELOG) — **no app-code change between the tested tree and the tagged tree**; every gate leg below ran on that code state |
| Plan | [docs/plans/1.7.md](../plans/1.7.md) · review fixes: [docs/plans/notes/G10.1-review-fixes.md](../plans/notes/G10.1-review-fixes.md) |
| Owner decisions | D53–D59 signed at wave 0 (2026-12-26) · D60/D61 confirmed at the wave-1 review · D62 (N2.4) decided 2026-12-27 · gate prep, all drill legs, skip G4.3, local tag approved 2026-12-28 · **pre-push reviews ordered, then push if green** · review-fix dispositions: current-title projection for the feed blocker, fix all majors, bump `createdAt` on fold (sliding window accepted after the side effect was surfaced) · push + publish approved after the re-reviews passed |

## Gate results (final tree, after the review fixes)

| Leg | Result |
|---|---|
| Full gate (typecheck + lint + test) | ✅ Green — root 79 files / **1749** tests + web 69 files / **810** tests, exit 0 (was 1740/808 before the review fixes; +9 server, +2 web new tests). The sentinel crawl (`apps/server/test/visibility.test.ts`, incl. the feed and snippet legs) runs inside this gate and is green |
| e2e ×3 (default config, desktop + phone) | ✅ 3× green on the final tree — **311 passed / 11 skipped / 0 failed each run**, exit 0, no flakes (logs `/tmp/g10b-e2e1..3.log`) |
| e2e against Docker image | ✅ Image `critical-notes:g10b` built from the final tree; two fresh containers (ports 3430/3431, temp data dirs, 5etools clones mounted read-only); health `{"ok":true,"version":"1.7.0"}` on both; full suite via `E2E_BASE`/`E2E_PHONE_BASE`: **311 passed / 11 skipped / 0 failed**, exit 0 |
| Restore drill | ✅ `pnpm --filter @cn/server drill` PASSED (all checks, exit 0) — backup, wipe, restore, login, campaign/page/sheet byte-identical, search index rebuilt with no hit for rolled-back work |
| Upgrade from a populated **1.7.0-pre** volume | ✅ Re-run on the final tree (volume created for the leg). A `v1.7.0-pre` worktree server populated a fresh data dir over HTTP (admin, campaign, 5 pages incl. one DM-only, an edit, a second member via a real invite); the 1.7.0 server then started on the same volume. **All three expected changes applied and nothing was lost:** (1) migration SQLite `0011_bored_bloodstorm` applied (11 → 12; `last_seen_at` added, member rows intact); (2) reference index rebuilt (7→8) — `loottable`/`nametable`/`table` kinds serve data (10 / 32-in-policy / 13); (3) page-search index rebuilt (5→6) — snippets return real body text. Data intact: old-password logins, campaign, all pages, both members, all revisions. **The review-fixed behavior verified on the upgraded data:** the player feed shows only live titles (the DM-era `Session One` create title no longer appears; the DM feed keeps it), only visible pages (DM-only absent), paginates across the marker move (page 2 non-empty, `since` preserved from the cursor), moves the marker on the opening read only, and player `mode=dm` → 403 |
| `INDEXER_VERSION` / `INDEX_SCHEMA_VERSION` | 7 → 8 and 5 → 6 (derived-index rebuilds on first start, not app-schema migrations) |
| App-schema migration | D54 `last_seen_at` on `campaign_members` — SQLite `0011` + Postgres `0007` pair, auto-run on start; proven on the stored members rows by the upgrade drill (Postgres pair proven at task time by pg-parity, N2.2) |

## Reviews (the pre-push gate the owner ordered)

Four read-only reviews ran over the release diff before push; **all four initially returned FAIL** (1 blocker, 7 majors, ~20 minors). The owner dispositioned them (current-title projection; fix all majors; fold bump with the sliding-window side effect accepted). All fixes landed with regression tests, and **all four re-reviews returned PASS**:

| Review | First verdict | Re-review | Scope |
|---|---|---|---|
| AppSec — player-feed filter (N2.2/N2.4) | FAIL (blocker: DM-era titles after a share; major: characterFacets branch untested) | **PASS** | live-title projection, branch-complete sentinel legs, marker/pagination fixes, crafted-cursor adversarial re-check |
| AppSec — MCP `update_page` wording (I4.3) | FAIL (major: description claimed a warning that did not exist) | **PASS** | warning now emitted; description matches the code claim-by-claim; no leaks, schema unchanged |
| Code review — server diff | FAIL (3 majors: pagination, fold-straddle, title leak) | **PASS** | all verified with the original proof scripts re-run against the fixed tree |
| Code review — client diff | FAIL (3 majors: reorder loss, baseline poisoning, loot silent drops) | **PASS** | all verified with edge-case probes; regression specs fail on the old code |

Full findings and dispositions: [docs/plans/notes/G10.1-review-fixes.md](../plans/notes/G10.1-review-fixes.md). The blocker fix (player entries carry the live title) was proven by two reviewers' original exploit scripts re-run against the fixed tree.

## What shipped

- **The campaign activity feed (N2, D53/D54/D62)** — DM "Activity" panel and player "What's new since your last visit" on the campaign overview, read over `page_revisions`; player filter by construction (SQL predicate, branch-complete sentinel proof); the D54 `last_seen_at` marker; live arrival via `page-updated` for every committed page write (N2.4). Review-fixed: player entries carry the **live** page title (DM-era titles never reach a player after a share), pagination keeps one window across the marker move, and the marker writes only on opening reads at the read's start time
- **Generators from the 5etools data (N4, D58)** — the panel at `/c/:id/generators`: loot roller, name roller, random-encounter draw (both editions' math), roll-on-click on the new `loottable`/`nametable` kinds, kind labels and list filters; all rolls client-side through the dice service. Review-fixed: unresolvable `choose.fromGeneric/fromGroup/fromItems` rows produce an honest note instead of a silent drop
- **Merge on edit conflict (I4, D55/D56)** — a conflicting autosave rebases inline for every editor; the per-block yours/theirs view with choose-mine/choose-theirs; MCP writes keep the honest 409 (description now matches the code exactly, warning emitted). Review-fixed: a same-level block reorder parks under the banner instead of being silently dropped; a late save answer can no longer poison the next page's rebase baseline
- **Snippets in players' search (I5, D57)** — player hits render the snippet from the player-projected text column; the pre-existing contentless-`page_fts` bug fixed
- **The guided first campaign (I10, D59/D61)** — the first-run checklist (progress derived from real state) and the confirmed empty states
- **Folding (review fix, owner-accepted):** a folded history entry carries the latest save's time; the fold window slides (a continuous typing session folds into one row)
- **Version** — `1.7.0` in all 7 workspace `package.json` files; CHANGELOG `[1.7.0]` states the three start-up changes plainly

## Known limitations (plan §7 + review deferrals)

- Accepted residual (owner decision): pre-share author/cause/timestamp/source metadata still appears in the player feed for newly shared pages — only titles are projected live
- Folding slides: a continuous typing session folds into one history row (owner-accepted side effect of the feed fix)
- `dragonMundaneItems` not indexed; `choose.fromGeneric/fromGroup/fromItems` rows noted, not resolved; reference-search snippets dead (`entity_fts` contentless); 3115/4571 monsters untagged; shared dice log is N9; feed depth bounded by history retention; per-tick tracking folds; non-body conflict fields ride wholesale
- N2.4 limits: deletions/restores/moves and details-only writes emit no live event; sheet writes on player-invisible pages emit GM-only events
- Deferred to a 1.7.1 task list (recorded in the review-fixes note): the `(campaign_id, created_at)` feed index (needs a migration); chooseConflict-mid-rebase race; choose-theirs against the re-fetched body; `reinsert()` server-owned attrs; subtree-resurrection copy; the feed's `since` display and `MAX_HELD` gap; invite-step semantics; parked-banner copy offer; full `fromGeneric` resolution; tests for the MCP re-apply warning and the boot-time rebuild retry
- Pre-existing: entity-page back link and "Copy to homebrew" under 44×44 on phone; the 1.7-pre/1.6.3 backlog items
- G4.3 first-evening re-run: **owner declined** — stays a backlog flag

## Remaining before tag

All legs done 2026-12-28 on the final tree (gate, e2e ×3, Docker e2e, restore drill, upgrade drill) and all four re-reviews PASS. Owner approved push + publish after the re-reviews passed.

## Shipment record

- **2026-12-28:** certified tree `39d2766` committed on `main`; annotated tag `v1.7.0` on `39d2766`; both pushed (`main` ec82400..39d2766 — all of release 1.7's work; tag new). CI run `52403090131` success (4m25s), CodeQL run `52403086572` success (2m42s). Release workflow run `52403092728` success (8m7s; jobs: Check tag/version/changelog, Typecheck/lint/test/build, Publish image and release — all success). GitHub Release **Critical Notes 1.7.0** published 2026-12-28T23:01:05Z (not draft, not prerelease). Image `ghcr.io/merilairon/critical-notes:1.7.0` multi-arch (`linux/amd64`, `linux/arm64`; index digest `sha256:b93d59e7…`) pulled without credentials and healthy (`{"ok":true,"version":"1.7.0"}`); `latest` moved to the same digest `sha256:b93d59e7…` (the full release took `latest`, unlike the pre-release). Shipment recorded in `docs/STATUS.md`.
