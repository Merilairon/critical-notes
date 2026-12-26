# Release 1.7.0-pre certification — books in the reference

| | |
|---|---|
| Release | 1.7.0-pre (release name: 1.7-pre) |
| Certified | 2026-12-26 |
| Tree | `81f3832` (commit on main; certified as the working tree at `2bcb450` + the 1.7-pre changes) |
| Plan | [docs/plans/1.7-pre.md](../plans/1.7-pre.md) |
| Owner decisions | OD1 full content scope · OD2 adventures DM-only · OD3 covers served · OD4 tags unchanged (signed 2026-12-26, plan §4) |

## Gate results

| Leg | Result |
|---|---|
| Full gate (typecheck + lint + test) | ✅ Green — 77 files / 1720 tests (root) + 62 files / 743 tests (web), 28 new tests (11 engine + 17 API) |
| e2e ×3 (default config, desktop + phone) | ✅ Pre-B1.6 tree: 258 passed / 9 skipped / 0 failed each run, no flakes. **Released tree (`81f3832`): 3× green — 268 passed / 11 skipped / 0 failed each run** (run 1 pre-commit, runs 2–3 post-tag on the unchanged tree; includes `e2e/reference-books.spec.ts` in both projects) |
| e2e against Docker image | ✅ Image `critical-notes:g91` built; two fresh containers (ports 3430/3431, temp data dirs, 5etools clones mounted read-only); health `{"ok":true}` on both; full suite via `E2E_BASE`/`E2E_PHONE_BASE`: 258 passed / 9 skipped / 0 failed. Note: this leg ran on the pre-B1.6 tree; the only app-code change after it was the BookBlock TOC `min-height: 44px` CSS (covered by the released-tree e2e ×3 above and by the release workflow's own typecheck/lint/test/build job on the tagged tree) |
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

All done 2026-12-26: Playwright e2e specs (B1.6 — `e2e/reference-books.spec.ts`, 7 tests; full suite 268 passed / 0 failed, desktop + phone) · Code Reviewer PASS on the cumulative diff · owner go-ahead received; commit `81f3832` + annotated tag `v1.7.0-pre` pushed.

## Shipment record

- **2026-12-26:** commit `81f3832` on main pushed; annotated tag `v1.7.0-pre` pushed (on `81f3832`). CI run `51946527868` success (3m30s), CodeQL run `51946526690` success (2m47s). Release workflow run `51946564738` green (7m50s; verify → gate → publish, all three jobs success). GitHub Release `Critical Notes 1.7.0-pre` published 2026-12-26T12:25:32Z. Image `ghcr.io/merilairon/critical-notes:1.7.0-pre` multi-arch (`linux/amd64`, `linux/arm64`, index digest `sha256:88e2b717…`) pulled without credentials and healthy (`{"ok":true,"version":"1.7.0-pre"}`); `latest` and `1.6` remain on the 1.6.3 digest `sha256:1ca4367b…` (the pre-release did not take `latest`). Shipment recorded in `docs/STATUS.md` and `docs/PROJECT.md`.
