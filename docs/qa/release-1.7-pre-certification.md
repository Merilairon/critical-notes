# Release 1.7.0-pre certification — books in the reference

| | |
|---|---|
| Release | 1.7.0-pre (release name: 1.7-pre) |
| Certified | 2026-12-26 |
| Tree | working tree at `2bcb450` + uncommitted 1.7-pre changes |
| Plan | [docs/plans/1.7-pre.md](../plans/1.7-pre.md) |
| Owner decisions | OD1 full content scope · OD2 adventures DM-only · OD3 covers served · OD4 tags unchanged (signed 2026-12-26, plan §4) |

## Gate results

| Leg | Result |
|---|---|
| Full gate (typecheck + lint + test) | ✅ Green — 77 files / 1720 tests (root) + 62 files / 743 tests (web), 28 new tests (11 engine + 17 API) |
| e2e ×3 (default config, desktop + phone) | ✅ 258 passed / 9 skipped / 0 failed each run, no flakes |
| e2e against Docker image | ✅ Image `critical-notes:g91` built; two fresh containers (ports 3430/3431, temp data dirs, 5etools clones mounted read-only); health `{"ok":true}` on both; full suite via `E2E_BASE`/`E2E_PHONE_BASE`: 258 passed / 9 skipped / 0 failed |
| Restore drill | ✅ `pnpm --filter @cn/server drill` PASSED (all 19 checks) |
| Upgrade / index rebuild | ✅ Container restart on same volume: campaign + page data intact, login works, 50 books visible. Index rebuild after `index.sqlite` deletion: rebuilt in 6859 ms, PHB book detail returns 16 sections + `covers/PHB.webp` imagePath. No app-schema migration. |
| `INDEXER_VERSION` | 6 → 7 (index rebuild on first start, not a schema migration) |

## What shipped

- **`book` and `adventure` entity kinds** — 66 books + 101 adventures indexed from `books.json`/`adventures.json` merged with full section trees from `book/`/`adventure/` data directories
- **Cover images** — served via existing `/img/` route from synthetic `images` array mapped from `cover.path`
- **DM-only adventure filter** — `includeDmOnly` policy flag set from campaign role; adventures hidden from players and preview mode (404 on detail, filtered from list/search/kinds)
- **Web UI** — `BookBlock` component (cover, metadata, TOC, section tree), kind labels, list filters (group/author for books; group/storyline/level for adventures)
- **Version** — `1.7.0-pre` in all 7 workspace `package.json` files (fits release workflow `vX.Y.Z-prerelease` regex)

## Known limitations (recorded in plan §7)

- Full-text FTS indexes metadata + TOC headings only, not complete section text (indexer 20K char limit)
- `{@book}`/`{@adventure}` inline tags remain navigation tags (not entity links)
- Books/adventures not boosted in search ranking above game entities

## Remaining before tag

- [ ] Playwright e2e specs for book/adventure browsing (B1.6)
- [ ] Code Reviewer PASS on the cumulative diff
- [ ] Owner go-ahead for commit + tag `v1.7.0-pre`
