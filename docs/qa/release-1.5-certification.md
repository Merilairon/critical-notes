# Release 1.5 certification (task G4.4)

**Date:** 2026-12-19 · **Owner:** Reality Checker · **QA:** Owner (human)
**Tree certified:** `fa2bcbe` ("chore: release 1.5.0 — version, changelog section, restore drill with a populated
sheet table"), the direct parent of the certification-record commit. All commits local; nothing pushed yet.

Every item of the definition of done (docs/plans/1.5.md) with its evidence. Logs are on the release machine
under `/tmp` and `test-artifacts/` (git-ignored, cited here — keep them).

## The four success measures of C0.1

| # | Measure | Disposition |
|---|---|---|
| 1 | A new player builds a legal level-1 character in under 15 minutes without outside help | **Gap accepted by the owner in writing (2026-12-19)** — the G4.3 first-evening test was not run (no three outside players available); the acceptance is recorded on the G4.3 task in PROJECT.md §6c, in docs/plans/1.5.md and in docs/STATUS.md; the follow-up is filed in PROJECT.md §7 |
| 2 | Every golden character (C1.4) matches the books in both rulesets | **Met** — `packages/fivetools/test/golden-characters.test.ts` 64/64 green in the gate on `fa2bcbe`, including "2014: every golden character reaches level 20 through plan/apply" and the 2024 equivalent (`/tmp/gate-g44.log`) |
| 3 | The PDF opens and prints cleanly on A4 and US Letter in Chrome, Firefox and a system viewer | **Met** — C5.4 closed with the owner's print confirmation (commit `57a668e`, `docs/qa/character-pdf-check.md`); the renderer and export suites are green in the gate (`apps/server/test/pdf-render.test.ts` 21/21, the visibility PDF byte check, web `sheet-pdf.spec.ts` 5/5) |
| 4 | No DM-only content in any sheet response or PDF | **Met** — the sentinel crawl `apps/server/test/visibility.test.ts` 43/43 green in the gate (including "exports the sheet as a PDF with no marker in the bytes"); G4.1's live projection probes (`docs/security/pentest-1.5.md`) re-run on the final bundle (below) |

## Definition of done — evidence

| Item | Evidence |
|---|---|
| Full gate | `pnpm -s typecheck && pnpm -s lint && pnpm -s test && pnpm -s build` on `fa2bcbe`: **GATE_EXIT:0** (`/tmp/gate-g44.log`). Server 71 files / 1528 tests, web 60 files / 666 tests, all workspaces green; `check-no-raw-html` ok; both builds done |
| `pnpm e2e` three times without a flake | Three consecutive full runs (desktop + phone projects, the phone on its own server): **231 passed, 9 skipped (the known phone-only skips), 0 failed, exit 0 each** (`/tmp/e2e-g44-1.log`, `-2.log`, `-3.log`; artifacts kept in `test-artifacts/2026-12-19T12-04-08-g44-run1`, `…12-07-35-g44-run2`, `…12-11-04-g44-run3`) |
| e2e against the Docker image | Image `critical-notes:g44` built from `fa2bcbe`; two fresh containers (app :3410, phone :3411) with temp data dirs, the 5etools clones mounted read-only; `/api/health` → `{"ok":true,"version":"1.5.0"}` on both; full suite **231 passed, 9 skipped, 0 failed, IMAGE_E2E_EXIT:0** (`/tmp/g44-image-e2e.log`, script `/tmp/g44-image-e2e.sh`) |
| Phone project | Included in every run above (47 `[phone]` tests green per run; `phone-setup` green) |
| Restore drill with a populated sheet table | `apps/server/scripts/restore-drill.mjs` extended for G4.4 (commit `fa2bcbe`): seeds a character sheet before the backup when the real 5etools clone is present and verifies it reads back **byte-identical** after the restore. `pnpm gate:drill`: **2 passed, 0 skipped** (sources + built bundle) (`/tmp/gate-drill-g44.log`); direct runs with the sheet steps visible: src `/tmp/drill-g44-src.log`, dist `/tmp/drill-g44-dist.log`, both PASSED |
| Upgrade from a populated 1.3.x/1.4 volume | Published `ghcr.io/merilairon/critical-notes:1.3.3` seeded over HTTP (admin, campaign, page, legacy pc page, property + value, upload), then the new image on the **same** data dir: health `1.5.0`, login works, campaign/page/legacy-pc/property-value intact, upload byte-identical (95 vs 95 bytes), legacy pc page still reads, and a **new sheet-backed character is creatable and reads back** (migration 0009 ran). **UPGRADE_DRILL_PASSED** (`/tmp/g44-upgrade6.log`, script `/tmp/g44-upgrade.py`) |
| All golden characters | See success measure 2 above |
| PDF checks | See success measure 3 above |
| Sentinel crawl | See success measure 4 above (43/43 in the gate) |
| Live visibility checks | G4.1's three live-probe rounds re-run against the final bundle (`/tmp/pentest15-g44a.log`, `-g44b.log`, `-g44c.log`): round 3 **16/16 clean**; rounds 1–2 failures all re-verified as probe-expectation bugs, not app behaviour — the header-injection probe re-checked at byte level (one `content-disposition` line, zero lines starting `X-Injected`, the string only inside the sanitized/percent-encoded filename value, `/tmp/pentest15/hdr`), the stale-PATCH and PUT probes disproven by round 2's own passing checks (409 with `details.current` and no sentinel; fresh-revision PUT 200), the body-limit probe expected 413 where the app answers the documented by-design readable 400, and the export-rate probe's own `tr`/`wc` check miscounts while the raw codes show the documented 10×200 then 429. No new finding; consistent with `docs/security/pentest-1.5.md` |
| Stretch tasks not built moved to §7 | Done in the wave-9 wrap-up (commit `2f319a3`): C3.4 and C6.1 in PROJECT.md §7 with notes |
| Version, changelog, docs | Version 1.5.0 in the seven workspace `package.json` files (root is the single source `appVersion()` bakes into the bundle); CHANGELOG `[1.5.0] - 2026-12-19` section under an empty `[Unreleased]` (extracts cleanly with `scripts/changelog-section.mjs 1.5.0`, which the release workflow uses); README, STATUS.md, in-app help and font notices from C7.2 |

## Not certified here

- The G4.3 first-evening test (success measure 1) — accepted gap, see above.
- arm64 hardware: the arm64 image builds under emulation only (as with every previous release).
- Push, CI and the `v1.5.0` tag: pending the owner's go-ahead.
