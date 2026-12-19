# Test health: the load-sensitive tests (H1.1)

Measured 2026-10-31 on a 16-core desktop with a steady unrelated load of about 2 to 5. "Quiet" = one `vitest run --project server` alone;
"loaded" = the same while a second full server run loops in the background (it was started by the owner of H1.1 and killed by pid afterwards).

## Causes

| Test | Cause | Evidence | Fix |
|---|---|---|---|
| `homebrew.test.ts` "keeps private sources private...", `mcp.test.ts` "writes homebrew, with validation", `transfer.test.ts` "imports as a new campaign..." (20 s timeouts) | The first homebrew entity save compiles the whole 5etools `brew-fast` JSON schema with ajv, lazily (`homebrewValidator()` in `src/homebrew/schema.ts`). That is CPU only: about 2.5 s alone, 6.6 s inside a quiet full run (16 test files compete), 14 to 19 s loaded. Each of the three files runs in its own fork, so each pays it, and it landed inside whichever test saved first. One slow `POST .../entities` of 16 s was seen in a loaded run, 4 s from the 20 s limit. | `SLOW 6611ms POST /api/homebrew/sources/.../entities` (quiet), tests 16.4 s, 15.7 s, 14.4 s (loaded) | `warmHomebrewValidator()` in `test/helpers.ts`, called in the `beforeAll` of the three files, hook budget `HOMEBREW_WARMUP_TIMEOUT` (90 s, reason: one-time compile that is 16 s under load; previously 30 s hook). The tests now take 0.1 to 0.6 s even loaded. No production change. |
| `backup-routes.test.ts` "a stalled reader is cut off after the idle time" | Was a real 200 ms idle timer firing while setup (a password hash per ticket) was still running. Already fixed before this task in 74cd422: the test records the watchdog callbacks and fires them itself. | 0.17 s quiet, 0.6 s loaded, 7 loaded and quiet runs, no failure | none needed; not reproducible |
| `restore-crash.test.ts` "resumes to a complete restore from every point" (22 s quiet, 45 to 48 s loaded) | Not a flake in the current code: it is 23 sequential points, each spawns a `node --import tsx` child that loads the whole admin CLI (about 0.5 s CPU alone, 1.5 s for `done:finish`). The test timeout is 240 s, so loaded it keeps a 5x margin. The slowness scales with CPU load only. | per-point laps: spawn 0.5 s, in-process rerun 0.03 s (quiet) | no change; margin recorded here. If it ever fails, the first thing to look at is the point that was running (`killed at <point>` is in the assertion message). |

## The `pnpm e2e` run that timed out (I3.3)

Cause not found. The run was not kept: `playwright-report/` and `test-results/` are overwritten by every run (the ones on disk are from 2026-10-27, passing),
and the config has `workers: 1` with a 60 s test timeout, so "many specs timing out after about a minute" means every spec in a row hit the 60 s limit, which points at
one shared stall (the bundled server or Chrome stopped answering, or the machine was suspended or starved) rather than at one spec.
Nothing in the repository tells which. Next time, keep `playwright-report/`, `test-results/*/trace.zip` and the server stdout (do not set `E2E_NO_ARTIFACTS`),
and check `dmesg`/`journalctl` for memory pressure at that time. Not guessed further.

Done in F1.3 (2026-12-19): `e2e/run-keep.sh <label>` keeps exactly those artifacts per run under `test-artifacts/<timestamp>-<label>/` (log, `test-results/`, `playwright-report/`, kernel tail).

## Rule

A test that needs a one-time expensive setup does it in `beforeAll` with a written budget; a test body never carries it.

## Verification (QA, 2026-10-31)

Run in `.wt/h1-1` at 6425e07, 16 cores, with a second `pnpm exec vitest run --project server` looping in the background for the whole time
(unrelated desktop load of about 9 at the start). `uptime` before: load 9.22, 20.76, 18.09; after: 25.23, 26.51, 21.98 (21:37 to 21:44).

| Run | `pnpm -s test` exit | Server project | Web project | Wall |
|---|---|---|---|---|
| 1 | 0 | 58 files, 1003 passed, 1 skipped, 54.3 s | 50 files, 550 passed, 12.1 s | 87 s |
| 2 | 0 | 58 files, 1003 passed, 1 skipped, 52.4 s | 50 files, 550 passed, 12.4 s | 72 s |
| 3 | 0 | 58 files, 1003 passed, 1 skipped, 54.4 s | 50 files, 550 passed, 12.3 s | 83 s |
| 4 | 0 | 58 files, 1003 passed, 1 skipped, 56.5 s | 50 files, 550 passed, 17.4 s | 81 s |
| 5 | 0 | 58 files, 1003 passed, 1 skipped, 50.9 s | 50 files, 550 passed, 11.3 s | 76 s |

Load average at the end of each run: 24.7, 22.8, 28.4, 27.3, 25.2. 5 of 5 green.

Negative control (the five files only, same machine, load about 20, run once each, sequentially): the tests of the old test tree (981b000) against the fixed tree (6425e07).

| Test | Old tests | Fixed tests |
|---|---|---|
| homebrew "keeps private sources private..." | 10.7 s | 0.33 s |
| transfer "imports as a new campaign..." | 10.5 s | 0.37 s |
| mcp "writes homebrew, with validation" | 11.0 s | 0.26 s |
| backup-routes "a stalled reader is cut off..." | 0.50 s | 0.30 s |
| restore-crash "resumes to a complete restore from every point" | 26.9 s | 25.9 s |

So the fix, not luck, removed the 10+ s homebrew/transfer/mcp cost from the test bodies (it moved to the 90 s `beforeAll`).

Caveat: H1.1 is only partly resolved.
- The three homebrew-schema flakes have a measured cause and a measured effect.
- The old tests also passed in the control (10 to 11 s is under the 20 s limit at this load), so the original failure itself was not reproduced here; the evidence is the margin, not a red run.
- `restore-crash` was never reproduced as a failure; no change was made, and it still takes 26 s under load (limit 240 s). The cause of any earlier failure is unknown.
- The I3.3 e2e timeout cause is not found, and `pnpm e2e` was not part of these five runs.
- The `backup-routes` "refuses to start on an invalid BACKUP_DIR" test takes 7 to 9 s under load in both trees; it is not a listed flake, but it uses a fraction of its margin worth watching.
- Five green runs on one machine and one afternoon show the margin, not that flakes are gone.

## F1.3 follow-up (2026-12-19, Test Automation Engineer; QA: Reality Checker)

The five H1.1 steps, measured. All e2e runs through `e2e/run-keep.sh <label>` (builds first, then keeps `test-artifacts/<timestamp>-<label>/` with the full log, `test-results/`, `playwright-report/` and a kernel tail; `/test-artifacts/` is git-ignored). All loads from `uptime` on the 16-core host. Every log cited below is preserved in `test-artifacts/2026-12-19T06-00-00-f13-evidence/` on the release machine (git-ignored, like all run artifacts).

**Step 1 — five full e2e runs, artifacts kept.** Five consecutive full-suite runs, quiet machine: four green (216 passed each, about 2.8 min), one red on the characters-builder keyboard test (`test-artifacts/2026-12-19T04-04-05-full-4/`). That red run was root-caused (below) and fixed; after the fix three more full runs were green (216 passed each, 2.8/2.9/2.8 min; `postfix-runs.log`). The kept artifacts made the red run diagnosable instead of retried blind.

**Step 2 — `restore-crash.test.ts` split per kill point.** The single "resumes from every point" test is now one `it.concurrent` per kill point: 23 forward + 10 rollback kill-point tests, 2 sync-guard tests and 5 behaviour tests (different-zip, server-refused, three start-guard) — 40 tests in all. Each test builds its own instance in a temp dir with `try/finally` cleanup. Quiet timing, preserved (`quiet-timings.log`, load 1.5–2): restore-crash + backup-routes together, 88 tests, 12.19 s. The guard tests compare the probed point sets with exact set equality, so a point drifting between the static list and the code fails the guard — mutation-checked and preserved (`mutation-check.log`): with a bogus entry planted in `FORWARD_POINTS` the forward guard failed (diff shows the bogus entry), the rollback guard passed; the entry was reverted afterwards. A failure now names the exact kill point instead of "somewhere in 33 points".

**Step 3 — the loaded re-run, regime stated.** `properties-keyboard` spec at 16 busy loops: 9/9 passed in 16.2 min (`step3-rerun.log`). The first attempt died at webServer startup inside the default 120 s budget (`measure-f13-step3.log` records the timeout; that attempt kept no server stdout). The re-run used `E2E_WEBSERVER_TIMEOUT_MS=300000` (the operator's setting for that run, not a log-preserved value; both re-run server startups exceeded the 120 s default and succeeded), and its kept server stdout shows why the first attempt died: "Reference index rebuilt (193647 ms)" and "(212016 ms)" against 7097 ms quiet. The spec carries `test.slow()` with the reason written; the default webServer budget is deliberately unchanged (the env var overrides it when a loaded run needs more). Conclusion: the suite tolerates the original H1.1 load regime; startup-heavy runs need an explicit budget, not a silent one.

**Step 4 — `backup-routes` startup cost.** The "refuses to start on an invalid BACKUP_DIR" matrix moved from 3 spawns of the real server to 1 spawn plus the value matrix against the already-tested helper. Behaviour unchanged; the route tests still cover the real startup path. Timing: the preserved quiet run (`quiet-timings.log`) has both changed files at 12.19 s together; loaded gate runs show the file at 2.2–2.9 s against 5.5–5.8 s for the old form.

**Step 5 — the suite under load, regime stated.** Five consecutive `pnpm -s test` runs under background load (`measure-f13-step5c.log`): 5/5 green, zero failures, walls 62/62/64/64/65 s. The 5-minute load average stayed at 21.0–22.0 and the 15-minute at 22.6–23.2 throughout (both ≥ 20, the criterion's window); the 1-minute average ranged 16.1–20.6. A separate confirmation run (`step5-confirm-run.log`): 1/1 green, wall 89 s, 1524 server + 660 web passed, 1-minute load average 23.49 after the run (≥ 20 on the 1-minute window too). A heavier capacity attempt (`measure-f13-step5b.log`, 5-minute load average 30.06 before the run, against the suite's own ~16 vitest workers on 16 cores) failed within its first run: 12 red tests, among them both 50 ms wall-clock ReDoS guards ("stays fast on a 30k digit run", 3548 ms and 1570 ms) and starvation timeouts of 25–226 s against 20–240 s budgets; the set was not continued. That is a capacity limit of the machine, beyond the regime H1.1 promised; the ReDoS guards are quiet-run guards, not loaded-run guarantees.

**The red run of step 1 was an app bug, not a test flake.** The characters-builder keyboard test failed because the abilities step emitted a whole `baseAbilities` map rebuilt from a lagging input; the builder's `patch()` replaced the map wholesale, so rapid change events wiped earlier keys while the DOM still showed the browser's selections. Fixed at the emitter: `builder-choices.ts` gains `applyPatch` with key-wise `baseAbility` deltas (`{key, score|null}`), `builder.ts` applies patches through it, and `builder-steps.ts` emits deltas. Six unit tests pin `applyPatch`; the e2e helper split into `chooseByArrows` (static lists) and `chooseByTyping` (dynamic lists, type-ahead with `expect.poll`, 3 attempts). Verification: 18/18 green after the fix (12 quiet + 6 under load; `kbd-verify2.log`) against 10/14 before it (6/10 quiet + 4/4 loaded with the new spec on the old app, `kbd-verify.log` — the mtimes prove the helper change alone did not mask the bug). The same latent pattern (whole-object emit from a lagging child) exists in the skills/invocations/languages/equipment steps; not fixed here (out of F1.3 scope) — filed as follow-up.

**Disk finding.** Each e2e run leaked its ~196 MB mkdtemp data dir in `/tmp` (32 GB tmpfs; the leak ended in ENOSPC that broke a server startup). `playwright.config.ts` now records which data dirs it created (`E2E_*_DIR_CREATED`) and `e2e/global-teardown.ts` removes exactly those — user-supplied dirs are never touched. `postfix-runs.log` ends "tmp dirs left: 36" — the after-count; the pre-run count was also 36 per the earlier ENOSPC cleanup (session record, not log-preserved) — so the three runs added no new leaks.

Updated caveats (supersede the list above where they overlap):
- `restore-crash` is now split per kill point with a mutation-checked guard; its old 26 s single-test form is gone.
- The I3.3 artifact gap is closed by `run-keep.sh`; the I3.3 timeout cause itself was never found and `pnpm e2e` still is not part of the five-file control.
- The keyboard flake attribution in `docs/STATUS.md` (pre-existing on the prec42 image) is resolved at the root: it was this app bug, reproducible on any build.
