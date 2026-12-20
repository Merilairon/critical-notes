# Release 1.5.2 certification (task G5.2)

**Date:** 2026-12-20 · **Owner:** Reality Checker · **QA:** Owner (human)
**Tree certified:** `597d2a3` ("chore: release 1.5.2 — version, changelog section, task ticks"), the
direct parent of this record. All commits local; nothing pushed or tagged yet. Release per
`docs/plans/1.5.2.md` — character follow-ups: C3.4 rests and resources, C6.1 MCP character tools,
F2.1–F2.3, G4.3 re-accepted (D26).

Every item of the definition of done with its evidence. Logs and scripts are on the release machine
under `/tmp` (git-ignored, cited here — keep them).

## Definition of done — evidence

| Item | Evidence |
|---|---|
| Full gate | `pnpm -s typecheck && pnpm -s lint && pnpm -s test` on `597d2a3`: green, exit 0. Root vitest 75 files / **1597 tests** (fivetools 466, shared 48, server and the rest), web 61 files / **684 tests**, all workspaces green; `check-no-raw-html` ok. Includes the sentinel crawl (`visibility.test.ts`, now crawling `get_character_sheet`) and the MCP negative allowlist tests (`characters.test.ts` pins the rest route, the PDF and the sheet writes off the allowlist) |
| `pnpm build` | Server bundle written, externals unchanged (`better-sqlite3`, `@node-rs/argon2`, `sharp`, `5etools-utils`); web build done; the version is baked in at build time, so `/api/health` reports 1.5.2 |
| `pnpm e2e` three times without a flake | Three consecutive full runs (desktop + phone projects, the phone on its own server) on `597d2a3`: **235 passed, 9 skipped (the known phone-only skips), 0 failed, exit 0 each** — plus the wave gates' own runs (five consecutive green full runs on this tree shape in total) |
| e2e against the Docker image | Image `critical-notes:g52` built from `597d2a3`; two fresh containers (app :3410, phone :3411) with temp data dirs, the 5etools clones mounted read-only; `/api/health` → `{"ok":true,"version":"1.5.2"}` on **both**; full suite **235 passed, 9 skipped, 0 failed, exit 0** (script `/tmp/g52-image-e2e.sh`) |
| Restore drill with rest state | `pnpm gate:drill`: **2 passed, 0 skipped** — the sources drill and the built-bundle drill both green; the drill (extended in `f8c209f`) seeds a slot spend before the backup and verifies the sheet reads back **byte-identical** after the restore, proving the `rest_state` column survives |
| Upgrade from a populated 1.5.0 volume | `ghcr.io/merilairon/critical-notes:1.5.0` on a fresh volume, seeded over HTTP (admin, campaign, page, a sheet-backed character with tracking state and GM notes, a property + value); then `critical-notes:g52` on the **same** data dir: health `1.5.2`, login with the old password works, campaign/pages/sheet/tracking/GM notes/property value all intact, the rest view present with `rest_state` defaulted by migration `0010`, and **a rest spend and a long rest write and recover on the upgraded volume** (the new column is live). **UPGRADE_DRILL_PASSED** (script `/tmp/g52-upgrade.mjs`) |
| Version, changelog, docs | Version 1.5.2 in the seven workspace `package.json` files; CHANGELOG `[1.5.2] - 2026-12-20` with Upgrade notes (SQLite `0010` / PostgreSQL `0006`, additive, back up first), Added, Fixed and Known limits (no overclaiming: the PDF is still untagged, tracking fields print blank, the §14.2 figure is over budget with the fix filed, G4.3 re-accepted) — `node scripts/changelog-section.mjs 1.5.2` prints the section; PROJECT.md §6g and the status lines tick C3.4, C6.1, F2.1–F2.3 done and G4.3 re-accepted (D26); `docs/STATUS.md` "Release 1.5.2" records every wave |

## Task evidence (built in this session, all local commits on `main`)

- **C3.4 rests and resources** — `5b964cd` (ruleset recovery tables verified against the book text in the
  5etools clone + pure computation, 17 unit tests), `a2c9cd6` (schema commit alone: `rest_state` column,
  SQLite `0010` / PostgreSQL `0006`, parity 43 + allowlist 32 green), `f8c209f` (server: spends through the
  sheet update, `POST .../rest`, the derived rest view in the DTO, campaign export, restore drill;
  `character-rest.test.ts` 11 tests), `61257d5` (web: the rest group in the tracking band, unit specs,
  e2e spend → short rest → long rest on both rulesets incl. the 2014/2024 rage contrast).
- **C6.1 MCP character tools** — `d26f769`: `get_character_sheet` + `level_up_character`, 37 tools / 14 read,
  allowlist anchored, negative tests pinned.
- **F2.1 settings toggle** — `06d65c5`; **F2.2 phone targets** — `5f7f5cd` (skips removed, measured green).
- **F2.3 §14.2 re-measure** — `fff6476`: editor top **1148 px** at 390×844 against the 700 px budget (over;
  the band's wrapping rows cost 530 px, the rest group ≈ 154 px of it; the 1.5.1 shape was already over at
  ≈ 994 px). No sideways scroll at 390, 200 % text or 320 px. The fix is filed in `docs/PLAN.md`
  (2026-12-20) as a follow-up — recommended not blocking, **the owner decides**.
- **G4.3** — not run; the gap re-accepted by the owner in writing 2026-12-20 (decision D26, PROJECT.md §8);
  stays open as a follow-up (the owner arranges the three outside players).

## Not certified here

- Push, CI and the `v1.5.2` tag: **pending the owner's go-ahead** (nothing pushed or tagged).
- The F2.3 over-budget editor distance: measured and filed, not fixed in this release (owner decision pending).
- arm64 hardware: the arm64 image builds under emulation only (as with every previous release).
- G4.3 first-evening test: re-accepted gap (D26), not run.
