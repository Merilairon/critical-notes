# Release 1.6 certification (task G6.2)

**Date:** 2026-12-20 · **Owner:** Reality Checker · **QA:** Owner (human)
**Tree certified:** `83499a4` ("chore: release 1.6.0 — version 1.6.0 in the seven workspace package.json
files"), the release commit; the only commits after it are docs-only (the G6.2 legal re-verification note,
this record). All commits local; nothing pushed or tagged yet. Release per `docs/plans/1.6.md` — the
character-sheet PDF layout revision (P1.1–P5.1, G6.1): the layout re-done against the owner's sample PDFs
under the C0.2 boundary, the content contract, the C5.2 renderer contract and the C5.3 route contract
inherited unchanged; presentation-only, no schema change, no `SHEET_VERSION` bump, no Upgrade note.

Every item of the definition of done with its evidence. Logs and scripts are on the release machine under
`/tmp` (git-ignored, cited here — keep them).

## Definition of done — evidence

| Item | Evidence |
|---|---|
| Full gate | `pnpm -s typecheck && pnpm -s lint && pnpm -s test` on `83499a4` (with `env -u LD_LIBRARY_PATH`): green, exit 0 — log `/tmp/g62-gate.log`. Root vitest 75 files / **1604 tests**, web 61 files / **692 tests**, all workspaces green; `check-no-raw-html` ok. Includes the sentinel crawl (`visibility.test.ts`, 43 tests) — no route change this release, verified by the release diff below and by G6.1 |
| Release diff scope | `git diff --stat v1.5.3..HEAD` over `apps/server/src`, `apps/web/src`, `packages/*/src`: the only application-code changes are `apps/server/src/pdf/plan.ts`, `pdf/labels.ts`, `pdf/view.ts` and `packages/fivetools/src/ruleset/index.ts` (+ their tests) — **no route change, no web source change, no schema change**. `git diff v1.5.3..HEAD -- packages/shared/src/ apps/server/src/db/` empty; `SHEET_VERSION` untouched in `character-sheet.ts`; no migration files |
| `pnpm e2e` three consecutive runs without a flake | Three consecutive full runs (desktop + phone projects, the phone on its own server) on `83499a4`: **237 passed, 9 skipped (the known phone-only skips), 0 failed, exit 0 each** — logs `/tmp/cn-e2e-16-r1.log`, `r2`, `r3` (RUN1/2/3_EXIT=0 in `/tmp/g62-e2e3.log`). The PDF legs green in every run: the popover leg (`characters-sheet.spec.ts:254`, the dynamic page list + the C5.3 download contract) and the real-download leg (`characters.spec.ts:278`, a valid header, the expected pages, the character name in the text layer) on both the app and phone projects |
| e2e against the Docker image | Image `critical-notes:g60` built from `83499a4`; two fresh containers (app :3410, phone :3411) with temp data dirs (`mktemp -d`), the 5etools clones mounted read-only; `/api/health` → `{"ok":true,"version":"1.6.0"}` on **both**; full suite **237 passed, 9 skipped, 0 failed, exit 0** (script `/tmp/g62-image-e2e.sh`, log `/tmp/cn-g62-image-e2e.log`, run log `/tmp/g62-image-e2e-run.log` with IMAGE_E2E_EXIT:0) |
| Restore drill | `pnpm gate:drill`: **2 passed, 0 failed**, exit 0 — the sources drill and the built-bundle drill both green (log `/tmp/g62-drill.log`) |
| Upgrade from a populated 1.5.3 volume | Script `/tmp/g62-upgrade.mjs`: seeded on the certified 1.5.3 image (`critical-notes:g53`, built from the `v1.5.3` tag tree) — campaign, pages, a sheet-backed character with death saves 2/1, a noted condition, exhaustion 2, concentration, GM notes, **rest state (a slot and a hit die spent)**, a property value — then `critical-notes:g60` on the SAME data dir: health `1.6.0`, login works, campaign/pages intact, **tracking state survived, GM notes survived, rest state survived byte-identical, the whole stored sheet snapshot survived byte-identical** (no re-derivation, no migration), property value survived, **the 1.6 renderer exports the 1.5.3-stored snapshot as a valid 34 382-byte PDF** (under the 1 MB budget), and a long rest still recovers on the upgraded volume. `UPGRADE_DRILL_PASSED`. No migration ran (none exists in 1.6) — nothing lost |
| Legal re-verification of the built result (the §6f exit criterion) | **PASS** — `docs/legal/character-sheet-pdf-1.6-g62-reverification.md`: footer byte-identical on 28/28 pages; the 168-string fixed label set on the allowed side of C0.2 §3 (British spelling, own wording, zero image XObjects, only the K/G50/G25 inks and the embedded OFL faces); 99/99 geometry checks against our own §2 grid (the 2024 sample's 603×774 pt appears nowhere); 12/12 write-in regions blank (D33/D34); the P4.1 fixes and the G6.1 `parseSelection` fix introduced no expression drift; the samples stay untracked and unembedded |
| G6.1 security review | **PASS** — `docs/security/g61-pdf-renderer-1.6.md`: the route contract verified untouched, the 1.6 diff clean against the C5.2 threat set, 118/118 tests green; one pre-existing MED (F-1.6-1, the `parseSelection` range materialisation) fixed in 1.6 per the owner's decision (`58704dd`, with a regression test and a spec §14.1 row) and re-verified closed; the remaining LOW/INFO findings recorded as non-blocking backlog |
| Changelog, version, docs confirmed (P5.1) | `CHANGELOG.md` `[1.6.0] - 2026-12-20` (Changed section, honest-unchanged paragraph, **no Upgrade note** — D33/D34 added no payload fields); `node scripts/changelog-section.mjs 1.6.0` prints the section (30 lines); the `[Unreleased]` compare link at `v1.6.0...HEAD`; version **1.6.0** in the seven workspace `package.json` files (commit `83499a4`, baked into the bundle — both containers report it); `docs/STATUS.md` "Release 1.6" section; `docs/PROJECT.md` §1 status line and table row, §6f, §8 D16–D22/D33–D34; README re-checked end to end, no wording change |
| Golden-image evidence and print/accessibility re-check (P4.1/P4.2) | `docs/qa/character-pdf-evidence-1.6.md` (19 renders + determinism re-renders, all contracts re-verified; one defect round fixed three pre-existing deviations) and `docs/qa/character-pdf-check-1.6.md` (host-tool legs PASS; owner-machine legs open — below) |

## Not done (owned by the owner)

- **Push and tag.** Per the plan's ground rules, nothing is pushed or tagged without the owner's go-ahead.
  On go-ahead: push `main`, confirm CI green, push the tag `v1.6.0`, watch the release workflow
  (verify → gate → publish), verify the image and the GitHub Release, and record the shipment in
  `docs/STATUS.md` as a docs commit afterwards.
- **The P4.2 owner-machine legs** (from `docs/qa/character-pdf-check-1.6.md` §4): Firefox/pdf.js, headed
  Chrome preview incl. a CJK-name export (the P4.1 poppler/Ghostscript rasterisation gap), a system
  viewer, and real paper (footer legibility, the 9.9 pt bottom ink margin, writability of the new
  write-in rows). The owner closes them or accepts the gap in writing.

## Shipment record (appended after the owner's go-ahead, 2026-12-20)

- `main` pushed (`826e8d7..01ba876`); CI and CodeQL green on the push (runs `50679817081`, `50679814557`).
- Tag `v1.6.0` pushed (annotated, on `01ba876`); the release workflow green end to end (run `50680293805`: check tag/version/changelog → typecheck/lint/test/build → publish image and release).
- GitHub Release `Critical Notes 1.6.0` published (not a draft, not a prerelease) at 2026-12-20T21:17:20Z with the changelog notes.
- Image `ghcr.io/merilairon/critical-notes:1.6.0`: multi-arch OCI index (`linux/amd64`, `linux/arm64`), index digest `sha256:01ff3918…`; pulled without credentials, runs as `node`, `/api/health` → `{"ok":true,"version":"1.6.0"}`; `latest` and `1.6` point at the same digest.
- Shipment recorded in `docs/STATUS.md` (snapshot line + Release 1.6 section) and `docs/PROJECT.md` (§1, §6f) as this docs commit.
- **Still open (owner):** the P4.2 owner-machine legs (Firefox/pdf.js, headed Chrome incl. a CJK-name export, a system viewer, real paper). The review set (14 PDFs + checklist) was delivered at `/home/baetensjan/cn-1.6-pdf-review/`; the owner gave the push/tag go-ahead on 2026-12-20 without reporting leg results, so the legs remain open for the owner to close post-release.
