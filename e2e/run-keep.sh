#!/usr/bin/env bash
# F1.3 (H1.1 step 1): run the e2e suite and KEEP its artifacts in a dated folder outside the overwritten defaults
# (test-results/, playwright-report/), so the next unexplained minute-long timeout (I3.3) can be diagnosed afterwards
# instead of retried blind. The folder holds: run.log (the whole run incl. the bundled server's stdout, via
# DEBUG=pw:webserver), test-results/ (traces of failures), playwright-report/ (HTML report) and kernel-tail.txt
# (dmesg/journalctl tail, for memory pressure at the time). Folders are gitignored (/test-artifacts/).
#
# Usage: e2e/run-keep.sh [label] [playwright args...]
# The script builds first (pnpm -s build), exactly like `pnpm e2e` does — the suite serves the built bundle, and a
# stale dist/ silently tests old code (this hazard was demonstrated during F1.3 itself). Never run two e2e
# invocations concurrently (shared ports 3210/3211).
set -euo pipefail
cd "$(dirname "$0")/.."
label="run"
if [ $# -gt 0 ]; then label="$1"; shift; fi
dir="test-artifacts/$(date +%Y-%m-%dT%H-%M-%S)-${label}"
mkdir -p "$dir"
echo "artifacts: $dir"
echo "building first (pnpm -s build), like pnpm e2e does..."
set +e
env -u LD_LIBRARY_PATH pnpm -s build 2>&1 | tee "$dir/build.log"
build_code=${PIPESTATUS[0]}
set -e
if [ "$build_code" -ne 0 ]; then echo "build failed ($build_code); not running the suite against a stale bundle"; exit "$build_code"; fi
set +e
E2E_ARTIFACT_DIR="$dir" DEBUG=pw:webserver env -u LD_LIBRARY_PATH npx playwright test "$@" 2>&1 | tee "$dir/run.log"
code=${PIPESTATUS[0]}
set -e
# the kernel log tail, for memory pressure at the time of the run (best effort: dmesg may need permission)
{ dmesg 2>&1 | tail -50; echo "--- journalctl -k ---"; journalctl -k --no-pager -n 50 2>&1; } > "$dir/kernel-tail.txt" 2>/dev/null || true
echo "exit: $code (artifacts in $dir)"
exit "$code"
