# Release 1.7.0 certification — Stay in sync

| | |
|---|---|
| Release | 1.7.0 (release name: 1.7 — Stay in sync) |
| Certified | 2026-12-28 |
| Tree | `9c1f0eb` (version bump + CHANGELOG) + the certification docs commit on top of it — **no app-code change between the tested tree and the tagged tree**; every gate leg below ran on `9c1f0eb` |
| Plan | [docs/plans/1.7.md](../plans/1.7.md) |
| Owner decisions | D53–D59 signed at wave 0 (2026-12-26) · D60/D61 confirmed at the wave-1 review · D62 (N2.4 emission extension) decided 2026-12-27 · gate prep, all drill legs, skip G4.3 re-run, local tag approved by the owner 2026-12-28 |

## Gate results

| Leg | Result |
|---|---|
| Full gate (typecheck + lint + test) on `9c1f0eb` | ✅ Green — root 79 files / 1740 tests + web 69 files / 808 tests, exit 0 (log `/tmp/n24-gate.log`). The sentinel crawl (`apps/server/test/visibility.test.ts`, incl. the new feed and snippet legs) runs inside this gate and is green |
| e2e ×3 on `9c1f0eb` (default config, desktop + phone) | ✅ 3× green — **311 passed / 11 skipped / 0 failed each run**, exit 0, no flakes (logs `/tmp/g10-e2e1.log`, `/tmp/g10-e2e2.log`, `/tmp/g10-e2e3.log`) |
| e2e against Docker image | ✅ Image `critical-notes:g10` built from `9c1f0eb`; two fresh containers (ports 3430/3431, temp data dirs, 5etools clones mounted read-only); health `{"ok":true,"version":"1.7.0"}` on both; full suite via `E2E_BASE`/`E2E_PHONE_BASE`: **311 passed / 11 skipped / 0 failed**, exit 0 (log `/tmp/g10-docker-e2e.log`) |
| Restore drill | ✅ `pnpm --filter @cn/server drill` PASSED (all checks, exit 0; log `/tmp/g10-drill.log`) — backup, wipe, restore, login, campaign/page/sheet byte-identical, search index rebuilt with no hit for rolled-back work |
| Upgrade from a populated **1.7.0-pre** volume | ✅ Drilled 2026-12-28 (owner: "create one" — the volume was created for this leg). A `v1.7.0-pre` worktree server populated a fresh data dir over HTTP (admin setup, campaign, 5 pages of 5 types incl. one DM-only, an edit, an invite accepted by a second member); the 1.7.0 server then started on the same volume. **All three expected changes applied and nothing was lost:** (1) app-schema migration SQLite `0011_bored_bloodstorm` applied (migration count 11 → 12; `campaign_members` gained `last_seen_at INTEGER`, existing member rows intact with NULL); (2) reference index rebuilt (`INDEXER_VERSION` 7→8, 6632 ms) — `loottable`/`nametable`/`table` kinds serve data via the API (nametable 10, table 13, loottable 32 within the 2014 campaign's source policy); (3) page-search index rebuilt (`INDEX_SCHEMA_VERSION` 5→6, "Page index rebuilt for 5 pages") — snippets now return real body text (planted term found with its snippet). Data intact: admin login with the old password, campaign, all 5 pages, both members, all 6 pre-upgrade revisions. New features work on the upgraded data: the DM feed reads the pre-upgrade revisions (7 entries incl. the DM-only page), the player feed shows only the 6 visible-page entries (DM-only title absent — marker reset and re-read to prove it), a second player read returns empty (the D54 marker moved on the first read), player `mode=dm` → 403 |
| `INDEXER_VERSION` / `INDEX_SCHEMA_VERSION` | 7 → 8 and 5 → 6 (both derived-index rebuilds on first start, not app-schema migrations; `index.sqlite` is excluded from backups) |
| App-schema migration | D54 `last_seen_at` on `campaign_members` — SQLite `0011` + Postgres `0007` pair, auto-run on start; proven on the stored members rows by the upgrade drill above (Postgres pair proven at task time by pg-parity, N2.2) |

## Reviews and security evidence

- **Sentinel crawl** — green inside the full gate, including the N2.2 feed legs (player feed contains only visible pages' entries, titles included; trashed pages absent; MCP-token writes labelled) and the I5.1 snippet legs (player snippets from public text incl. revealed secrets; marker queries clean), each with its planted-bug proof recorded in the task notes.
- **AppSec PASS on the snippet projection** (I5.1) — verdict PASS recorded in `docs/plans/notes/I5.1.md`, with a planted-bug mutation caught by 3 sentinel tests and reverted clean.
- **Player-feed filter** (N2.2) — enforced as a SQL predicate mirroring `visiblePageIds` (invisible rows never leave the database), sentinel-proven with a planted-bug proof (predicate removed → exactly the 3 player-filter tests fail, reverted clean). A separate AppSec sign-off on the feed filter is **not recorded in the task notes** — flagged here rather than claimed.
- **AppSec review of the I4.3 MCP `update_page` wording** — **still owed** (description text only, no behavior change; recorded in `docs/plans/notes/I4.3.md`).
- **Code Reviewer PASS per task diff** — not recorded in the 1.7 task notes; flagged here rather than claimed. (The 1.7-pre release recorded one explicitly; the 1.7 tasks recorded QA evidence per task instead.)

## What shipped

- **The campaign activity feed (N2, D53/D54/D62)** — DM "Activity" panel and player "What's new since your last visit" on the campaign overview, read over `page_revisions` (no new store); player filter by construction (SQL predicate); the D54 `last_seen_at` marker; live arrival via `page-updated` now published for every committed page write (N2.4); folding/retention limits stated in the copy
- **Generators from the 5etools data (N4, D58)** — the panel at `/c/:id/generators`: loot roller, name roller, random-encounter draw (both editions' math), roll-on-click on the new `loottable`/`nametable` reference kinds, kind labels and list filters; all rolls client-side through the dice service into the per-browser log
- **Merge on edit conflict (I4, D55/D56)** — a conflicting autosave rebases inline for every editor; the per-block yours/theirs view with choose-mine/choose-theirs; MCP writes keep the honest 409; the false-conflict fix (null-valued attrs dropped from the rebase diff, pre-existing since F1.2)
- **Snippets in players' search (I5, D57)** — player hits render the snippet from the player-projected text column; the pre-existing contentless-`page_fts` bug fixed (every snippet was always empty, DM included)
- **The guided first campaign (I10, D59/D61)** — the first-run checklist (create a session / an NPC / invite a player, progress derived from real state) and the confirmed empty states across the views
- **Version** — `1.7.0` in all 7 workspace `package.json` files; CHANGELOG `[1.7.0]` states the three start-up changes plainly

## Known limitations (recorded in plan §7)

- `dragonMundaneItems` is not indexed (25 anonymous rows, no honest identity) — dragon-hoard mundane-item sub-rolls are unavailable and the roller says so
- Reference-search snippets are equally dead (`entity_fts` contentless) — scheduled as its own task, not smuggled into I5.1
- Shared dice log (N9) stays a separate release; generator rolls land in the per-browser log
- 3115 of 4571 bestiary monsters carry no environment tag and never appear in environment-filtered draws
- The feed reads what page history retains (folding + `HistoryPruner`); per-tick character tracking folds by design
- Non-body fields in a conflict ride as wholesale pending changes (no per-field three-way merge)
- N2.4 honest limits: deletions/restores and details/properties-only writes emit no live event; sheet writes on player-invisible pages emit GM-only events; role promotion takes effect on open streams per event
- Pre-existing: the reference entity page's back link and "Copy to homebrew" button are under 44×44 px on phone (owner call, N4.3)
- From 1.7-pre §7 and 1.6.3 §7: book/adventure section full-text, `{@book}`/`{@adventure}` tag resolution, search boost ordering; Magical Secrets choose-offers; XPHB condition-chip fallback; prepared membership ruling; `__proto__` hardening
- G4.3 first-evening re-run: **owner declined 2026-12-28** — stays a backlog flag

## Remaining before tag

All local legs done 2026-12-28 (gate, e2e ×3, Docker e2e, restore drill, upgrade drill). Owner approved the local tag. **Not done, because they need the owner's go-ahead beyond this session: push, CI/CodeQL, the release workflow, the GitHub Release and the multi-arch image.** Open review items recorded above (AppSec feed-filter sign-off not recorded, AppSec I4.3 wording owed, Code Reviewer passes not recorded) are documentation-level gaps — the technical controls they cover are test-proven.

## Shipment record

- **2026-12-28:** certified tree committed on **local** `main` (the certification docs commit on top of `9c1f0eb`, no app-code change); annotated tag `v1.7.0` created on that commit. **Nothing pushed** — no CI, no release workflow, no GitHub Release, no image publish. `v1.7.0-pre` remains the last pushed tag.
