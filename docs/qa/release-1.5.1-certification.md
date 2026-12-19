# Release 1.5.1 certification (task G5.1)

**Date:** 2026-12-19 · **Owner:** Reality Checker · **QA:** Owner (human)
**Tree certified:** `975e96d` ("chore: release 1.5.1 — version, changelog section, advisory triage"), the
direct parent of this record. All commits local; nothing pushed yet. Emergency release per
`docs/plans/1.5.1.md` — no product change, no migrations.

Every item of the definition of done with its evidence. Logs are on the release machine under `/tmp`
(git-ignored, cited here — keep them).

## Definition of done — evidence

| Item | Evidence |
|---|---|
| Full gate | `pnpm -s typecheck && pnpm -s lint && pnpm -s test` on `975e96d`: green, exit 0 (`/tmp/cn-gate-e2e.log`). Server side 72 files / **1562 tests** (1528 at 1.5.0 + the 34 new regression tests), web 60 files / **666 tests**, all workspaces green; `check-no-raw-html` ok |
| `pnpm build` | Server bundle written, externals unchanged (`better-sqlite3`, `@node-rs/argon2`, `sharp`, `5etools-utils` — sharp still external, so the semver fix reaches the image through the lockfile); web build done |
| Restore drill + bundle drill | `pnpm --filter @cn/server drill` PASSED; `pnpm gate:drill`: **2 passed, 0 skipped** — the sources drill and "the same drill passes against the built bundle (dist/)" both green |
| `pnpm e2e` | Full suite (desktop + phone projects, the phone on its own server): **231 passed, 9 skipped (the known phone-only skips), 0 failed, exit 0** (`/tmp/cn-gate-e2e.log`) — identical to the 1.5.0 baseline. One run (emergency release; 1.5.0 required three) |
| e2e against the Docker image | Image `cn-1.5.1-local` built from `975e96d` (`/tmp/cn-docker-build.log`, EXIT:0); two fresh containers (app :3310, phone :3311) with temp data dirs, the 5etools clones mounted read-only; `/api/health` → `{"ok":true,"version":"1.5.1"}` on both; full suite **231 passed, 9 skipped, 0 failed, EXIT:0** (`/tmp/cn-e2e-image.log`) |
| Upgrade from the published 1.5.0 image | `ghcr.io/merilairon/critical-notes:1.5.0` on a fresh volume, seeded over HTTP (admin `jan`, campaign "Upgrade Keep"); then `cn-1.5.1-local` on the **same** data dir: health `{"ok":true,"version":"1.5.1"}`, login works, the campaign reads back with the same id. No migrations in this release, nothing lost |
| Dependency advisories | `pnpm audit` and `pnpm audit --prod` **before**: 1 moderate (semver via `apps/server > sharp > semver`, GHSA-rfgr-cjwv-66j6); **after** the lockfile update to 7.8.6: no findings. `pnpm why semver`: one version (7.8.6); the lockfile diff moves only semver copies (commit `20414e2`) |
| CodeQL findings | Golden tables captured on the old code pass unchanged after the rewrite; the adversarial shapes CodeQL named took **329–872 ms at N=10000–20000** on the old code and finish **under 50 ms at N=100000** (`packages/fivetools/test/tag-scan-redos.test.ts`, 34 tests, commit `058833a`); degenerate-input behaviour changes pinned as documented changes in the same file |
| Version, changelog, docs | Version 1.5.1 in the seven workspace `package.json` files (one line each); CHANGELOG `[1.5.1] - 2026-12-19` under an empty `[Unreleased]`, extracts cleanly with `scripts/changelog-section.mjs 1.5.1` (the workflow's own check); `docs/security/advisories-1.5.1.md` (V2.1); PROJECT.md §6h ticks V2.1–V2.4, Status line and §1 row updated; the character follow-ups release renumbered to 1.5.2 (commit `f09744f`) |

## Verified after push, before the tag

- CI green on `main` and every alert closed on the live lists: Dependabot #28 auto-closes on the
  lockfile merge; CodeQL #15–18 close on the re-analysis of the rewritten parsers. The tag is not
  pushed until both are true (recorded in the shipment commit).

## Not certified here

- arm64 hardware: the arm64 image builds under emulation only (as with every previous release).
- Push, CI and the `v1.5.1` tag: pending at the time of this record; the owner's go-ahead for fix
  and release was given 2026-12-19.
- A second and third consecutive e2e run (1.5.0 required three; this emergency release ran one
  local + one against the image, both green).
