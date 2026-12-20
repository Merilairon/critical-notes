# Release 1.5.3 certification (task G5.3)

**Date:** 2026-12-20 · **Owner:** Reality Checker · **QA:** Owner (human)
**Tree certified:** `db1f09a` ("chore: release 1.5.3 — version 1.5.3 in the seven workspace package.json
files"), the direct parent of this record. All commits local; nothing pushed or tagged yet. Release per
`docs/plans/1.5.3.md` — tracking-band phone compaction (hybrid B, D28–D32): the C3.4 rest group moves behind
a phone-only disclosure, default collapsed, no stored preference; combat rows always visible; desktop
pixel-unchanged; presentation-only, no schema change, no write-path change.

Every item of the definition of done with its evidence. Logs and scripts are on the release machine under
`/tmp` (git-ignored, cited here — keep them).

## Definition of done — evidence

| Item | Evidence |
|---|---|
| Full gate | `pnpm -s typecheck && pnpm -s lint && pnpm -s test` on `db1f09a` (with `env -u LD_LIBRARY_PATH`): green, exit 0. Root vitest 75 files / **1597 tests**, web 61 files / **692 tests**, all workspaces green; `check-no-raw-html` ok. Includes the sentinel crawl (`visibility.test.ts`) — no route change this release, verified by the release diff below |
| Release diff scope | `git diff --stat v1.5.2..HEAD`: the only application-code change is `apps/web/src/app/campaign/character/tracking-band.ts` (+ its unit spec); `apps/server` carries only its `package.json` version bump — **no server source change, no new route, no schema change** (no migration). Everything else is docs, e2e specs, the changelog and the version files |
| `pnpm e2e` three consecutive runs without a flake | Three consecutive full runs (desktop + phone projects, the phone on its own server) on `db1f09a`: **237 passed, 9 skipped (the known phone-only skips), 0 failed, exit 0 each** — logs `/tmp/cn-e2e-r1.log`, `/tmp/cn-e2e-r2.log`, `/tmp/cn-e2e-r3.log` (RUN1/2/3_EXIT=0). Includes the rewritten phone leg (disclosure open/close by click and Enter, a write through a disclosed stepper, reload restores the collapsed default, targets and no-sideways-scroll green closed and open) and the new 200 %-text axe runs |
| e2e against the Docker image | Image `critical-notes:g53` built from `db1f09a`; two fresh containers (app :3410, phone :3411) with temp data dirs (`mktemp -d`, pre-created), the 5etools clones mounted read-only; `/api/health` → `{"ok":true,"version":"1.5.3"}` on **both**; full suite **237 passed, 9 skipped, 0 failed, exit 0** (script `/tmp/g53-image-e2e.sh`, log `/tmp/cn-g53-image-e2e.log`) |
| Restore drill | `pnpm gate:drill`: **2 passed, 0 failed** — the sources drill and the built-bundle drill both green (the drill seeds a slot spend before the backup and proves the sheet reads back byte-identical after the restore) |
| Upgrade from a populated 1.5.2 volume | Script `/tmp/g53-upgrade.mjs`: seeded on the certified 1.5.2 image (`critical-notes:g52`, from the 1.5.2 release tree) — campaign, pages, a sheet-backed character with death saves 2/1, a noted condition, exhaustion 2, concentration, GM notes, **rest state (a slot and a hit die spent)**, a property value — then `critical-notes:g53` on the SAME data dir: health `1.5.3`, login works, campaign/pages intact, **tracking state survived, GM notes survived, rest state survived byte-identical**, property value survived, and a long rest still recovers on the upgraded volume. `UPGRADE_DRILL_PASSED`. No migration ran (none exists in 1.5.3) — nothing lost |
| After-table measured and stated against the re-baselined target (D28) | `docs/qa/band-measurement-1.5.3.md` B4.1 section: every envelope character measured on the committed B3.1 build — clean characters all measure the same 428 px band / 1062 px editor top at 390×844 regardless of pool count; the loaded worst case stated with its seed named (1626 px with 10 noted conditions, 2166 px with 20, 3749 px at the 200-char note bound); 320×640 and 200 % text measured; both themes identical; no sideways scroll. §14.2 carries the final re-baselined figure |
| Desktop unchanged | Pixel-compare against `main` (B3.1): band screenshots at 1280×900 **byte-identical** (848×605, 0 differing pixels); 0 `details`/`summary` elements in the band on desktop |
| Changelog, version, docs confirmed (B5.1) | `CHANGELOG.md` `[1.5.3] - 2026-12-20` (Fixed + Upgrade notes: back up first, **no migration**); `node scripts/changelog-section.mjs 1.5.3` prints the section; version **1.5.3** in the seven workspace `package.json` files (commit `db1f09a`, baked into the bundle — both containers report it); `docs/STATUS.md` "Release 1.5.3" section carries every task's evidence; `docs/PROJECT.md` §1 status line and table row, §6i, §7 and §8 D28–D32 ticked with implementation references; README "Level up and play" carries the phone-disclosure sentence |
| 44 px floor and accessibility on the new disclosure | `smallTargets`/`smallFields` green on every phone leg, closed and open (the summary is a measured 44 px target); axe 0 violations at 1280/390/320 in both themes and at 200 % text (390, both themes) with the disclosure open; heading order untouched; focus never body (unit + e2e); keyboard operation (Enter toggles) covered in the phone leg; label-in-name by content-derived naming |

## Not done (owned by the owner)

- **Push and tag.** Per the plan's ground rules, nothing is pushed or tagged without the owner's go-ahead.
  On go-ahead: push `main`, confirm CI green, push the tag `v1.5.3`, watch the release workflow
  (verify → gate → publish), verify the image and the GitHub Release, and record the shipment in
  `docs/STATUS.md` as a docs commit afterwards.
- G4.3 (the three outside players) stays out of scope per D26, as in 1.5.2.

## Shipment record (appended after the owner's go-ahead, 2026-12-20)

- `main` pushed (`2c0e175..76e3ce9`); CI and CodeQL green on the push.
- Tag `v1.5.3` pushed (on `76e3ce9`); the release workflow green end to end (run `50659582777`: check tag/version/changelog → typecheck/lint/test/build → publish).
- GitHub Release `v1.5.3` published (not a draft) with the changelog notes.
- Image `ghcr.io/merilairon/critical-notes:1.5.3`: multi-arch OCI index (`linux/amd64`, `linux/arm64`), pulled without credentials, runs as `node`, `/api/health` → `{"ok":true,"version":"1.5.3"}`; `latest` and `1.5` point at the same digest (`sha256:980e95d1…`).
- Shipment recorded in `docs/STATUS.md` and `docs/PROJECT.md` (§1, §6i, §7) as a docs commit.
