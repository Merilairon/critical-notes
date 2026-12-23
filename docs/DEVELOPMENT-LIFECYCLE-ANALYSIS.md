# Development Lifecycle Analysis — Speeding Up Agentic Development

| | |
|---|---|
| Date | 2026-12-23 |
| Author | Mistral Vibe (analysis requested by owner) |
| Scope | The agent-based development pipeline defined in PROJECT.md §2–§4 and executed in `docs/plans/*.md` |
| Status | **Implemented 2026-12-23** — all 9 recommendations applied. See §7 for the changelog. |

---

## 1. Current state — the numbers

| Metric | Value | Source |
|---|---|---|
| Total commits (all time) | 461 | `git log` |
| Graphify rebuild commits (all time) | 32 (7%) | `git log --grep="graphify rebuild"` |
| Graphify rebuild commits (last 100) | **28 (28%)** | `git log -100` — the overhead is *growing* |
| Releases shipped | 19 tags (v1.0.0 → v1.6.2) in ~2 months | `git tag` |
| Agent definitions | 38 files in `.claude/agents/` | filesystem |
| Vitest test files | 75 server/package + 61 web (~2,400 tests) | `find` + plan records |
| E2E spec files | 21 (~250+ tests, desktop + phone projects) | `find e2e/` |
| Peak commit days | 56 (Dec 20), 50 (Dec 21), 38 (Dec 22) | `git log --date=short` |
| Test count growth during 1.6.3 alone | 1654 → 1692 vitest tests across 6 waves | `docs/plans/1.6.3.md` |

### The pipeline as documented (PROJECT.md §3)

```
PM breaks release into tasks
  → Architect design note per epic
    → Owner agent implements one task
      → Code Reviewer reviews the diff
        → QA agent(s) verify (Evidence Collector / API Tester / AppSec / a11y / Game Designer)
          → PASS → next task
          → FAIL → back to owner (max 3 tries, then escalate)
            → after all tasks: Release gate (Reality Checker + Penetration Tester)
              → owner go-ahead → tag → ship
```

### What actually happens per task (from `docs/plans/1.6.3.md`)

The plan records **9 mentions of "full gate"** and **6 mentions of "both configurations"** in a single patch release. Concretely, for each code task:

1. Owner agent implements (sometimes in multiple slices — C8.4 had **5 slices**).
2. **After every slice**: full gate (`typecheck` + `lint` + ~2,400 unit tests) **and** full e2e (~250 tests) **in both configurations** (default + `E2E_NO_ARTIFACTS=1`), desktop + phone.
3. Code Reviewer reviews the cumulative diff — sometimes multiple rounds (C8.5: NOT-PASS round 1 with 1 major + 7 minors → fix round → re-review PASS; C8.3: both Code Reviewer **and** AppSec NOT-PASS round 1 → fix → re-review both).
4. QA agents verify (1–3 agents per task depending on type).
5. A separate `chore: graphify rebuild` commit follows nearly every code commit.
6. At the release gate: e2e **3× without a flake**, both configurations, Docker image run, restore drill, upgrade from a populated previous-release volume, Reality Checker certification, penetration test.

---

## 2. Direct answer: is it always necessary to test so much after every wave?

**No. The current process tests at four levels of granularity simultaneously, and three of them are redundant for the majority of changes.**

The testing pyramid currently looks like this in practice:

| Level | When it runs today | Cost | Is it needed *that* often? |
|---|---|---|---|
| **Slice-level** | Full gate + full e2e × 2 configs after **every slice** within a task | Very high | **No** — a slice is an intermediate commit within a task. Targeted tests for the slice's own area suffice. |
| **Task-level** | Full gate + Code Reviewer + QA agents after **every task** | High | **Mostly yes** for the gate; **no** for always spawning 2–3 QA agents. Risk-based QA selection would cut most of this. |
| **Wave-level** | Full e2e × 2 configs after **every wave** | High | **No** — the wave-level e2e duplicates what task-level already covered. One e2e run per wave (not per slice, not per config) is enough. |
| **Release-gate** | e2e 3× + Docker + restore drill + upgrade + Reality Checker + pentest | Very high | **Yes** — this is the certification boundary and should stay thorough. |

The core inefficiency: **a 5-slice task like C8.4 triggers the full test battery 5 times** (once per slice), then the Code Reviewer reviews the cumulative diff, then QA re-verifies, then the wave-level run repeats the e2e again. The same ~250 e2e tests run 6–8 times for what is logically one feature.

---

## 3. Bottlenecks ranked by impact

### 3.1 Slice-level full e2e in both configurations — the biggest time sink

The 1.6.3 plan states: *"full gate + full e2e green in both configurations after each"* slice. For C8.4 (5 slices) that means 5 × (typecheck + lint + ~2,400 unit tests + ~250 e2e × 2 configs × desktop/phone). Each full e2e run takes minutes; multiplied by slices × configs × projects, this is likely the single largest time consumer in the pipeline.

**Recommendation:** Replace slice-level full e2e with **targeted spec runs** — only the spec files covering the area being changed (e.g. `characters-sheet.spec.ts` for a sheet edit). Reserve the full e2e suite for task completion and wave boundaries. Drop the second configuration (`E2E_NO_ARTIFACTS=1`) except when the change touches artifact/download handling — it exists to catch a specific race (`:464`), not as a general double-check.

### 3.2 Graphify rebuild after every commit — 28% pure overhead

28 of the last 100 commits are `chore: graphify rebuild`. Each is a separate commit, a separate push, and a separate CI run. The graph is a navigation aid, not a build artifact — it does not need to be rebuilt after every slice.

**Recommendation:** Batch graphify rebuilds to **once per wave** (or once per day). Better: install the `graphify hook` (post-commit) or run `graphify update .` only when the wave's docs are written. This alone removes ~25% of commit volume.

### 3.3 Code Reviewer multi-round on every task

C8.3 needed two full review rounds (Code Reviewer + AppSec both NOT-PASS round 1). C8.5 needed two rounds. Each round is a full agent spawn with full context load. The pattern shows reviewers catch real issues (the C8.3 map-replace blocker was a genuine data-loss bug), but the *second* round often re-verifies fixes that are straightforward.

**Recommendation:** Keep Code Reviewer mandatory for every task, but: (a) allow the owner agent to self-verify minor fixes against the reviewer's own listed criteria instead of a full re-spawn for rounds that only fixed minors; (b) batch AppSec review to tasks that touch auth/visibility/MCP allowlist (its actual mandate per PROJECT.md §2), not every server task.

### 3.4 Multiple QA agents per task — spawn overhead

Tasks routinely spawn 2–3 QA agents (API Tester + AppSec + Evidence Collector + Accessibility Auditor + Game Designer + UI Designer). Each spawn loads the full project context. Many of these roles have overlapping concerns.

**Recommendation:** Define a **QA matrix** in the plan: each task names exactly one primary QA agent, with secondary agents only when the task touches their specific domain (a11y → Accessibility Auditor; MCP tools → AppSec; rules numbers → Game Designer). The plan author (PM) should make this call at breakdown time, not the orchestrator at execution time.

### 3.5 Serialization — "one task at a time per agent"

PROJECT.md §3 rule 1 states: *"The Orchestrator gives the owner exactly one task."* The 1.6.3 plan notes: *"Waves 5–7 serialize on one Frontend Developer."* This is correct for tasks that touch the same files, but the rule is applied globally.

**Recommendation:** Allow **parallel worktrees** for tasks with disjoint file sets (the plan already identifies C8.2/C8.3 as parallelizable across worktrees). The Git Workflow Master already has a merge protocol for shared-file tasks (`schema*.ts`, `app.routes.ts`, `app.ts`). Extend this: tasks that don't touch shared files can run concurrently.

### 3.6 Owner decision bottleneck

Decisions OD1–OD4, D41–D51 were needed across 1.6.3 — sometimes mid-wave (D45–D47 at the C8.1 review, D48 at wave review, D49–D50 at slice reviews, D51 after wave 6). Each decision point pauses the pipeline.

**Recommendation:** Front-load decisions. The wave-0 owner decision session (OD1–OD4) worked well — extend it to cover *all* anticipated decision points at plan time, with default recommendations the owner can bulk-approve. Use a decision template: "Unless you object by [time], we proceed with the recommended option."

### 3.7 Documentation volume per task

The 1.6.3 plan is **51 KB** for a single patch release. Each task's "Implemented" note is a dense paragraph of 500–1500 words. This documentation is valuable for audit but enormous to produce and to read.

**Recommendation:** Move detailed implementation notes to a per-task file in `docs/qa/` or `docs/plans/notes/`, keeping only a 2–3 line summary in the plan itself. The plan should be a checklist, not a narrative.

---

## 4. Proposed optimized pipeline

```
┌─────────────────────────────────────────────────────────────┐
│  RELEASE PLANNING (front-loaded)                            │
│  · PM breaks release into tasks with QA matrix assigned     │
│  · ALL owner decisions batched at wave 0 (bulk sign-off)    │
│  · Parallelizable tasks identified (disjoint file sets)     │
└──────────────────────┬──────────────────────────────────────┘
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  TASK EXECUTION (per task)                                  │
│  · Owner agent implements (slices allowed)                  │
│  · After each slice: targeted tests only (affected specs)   │
│  · After task complete: full gate (typecheck+lint+unit)     │
│  · Code Reviewer: one pass; minor-fix rounds self-verified  │
│  · QA: ONE primary agent per the matrix (+domain specialists│
│    only when their area is touched)                         │
└──────────────────────┬──────────────────────────────────────┘
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  WAVE BOUNDARY                                              │
│  · Full e2e ONCE (default config, desktop+phone)            │
│  · Graphify rebuild ONCE (batched, not per-commit)          │
│  · Plan file updated with 2–3 line task summaries           │
└──────────────────────┬──────────────────────────────────────┘
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  RELEASE GATE (unchanged — this is the certification boundary)│
│  · Full gate + e2e 3× + both configs + Docker + restore     │
│    drill + upgrade + Reality Checker + pentest              │
│  · Owner go-ahead → tag → ship                              │
└─────────────────────────────────────────────────────────────┘
```

### Estimated impact

| Change | Effort | Estimated time saved per release |
|---|---|---|
| Slice-level targeted tests instead of full e2e | Low (plan template change) | **High** — removes 4–5× full e2e runs per multi-slice task |
| Batch graphify rebuilds per wave | Low (hook or convention) | **Medium** — removes ~25% of commits and CI runs |
| QA matrix (one primary QA per task) | Low (plan template change) | **Medium** — removes 1–2 agent spawns per task |
| Single e2e config except artifact-touching changes | Low (plan template change) | **Medium** — halves e2e time for most tasks |
| Parallel worktrees for disjoint tasks | Medium (orchestrator logic) | **High** — eliminates serialization on single-agent waves |
| Front-loaded owner decisions | Low (process change) | **Medium** — removes mid-wave pause points |
| Per-task notes files instead of plan narrative | Medium (docs restructure) | **Low** — reduces reading/writing overhead, not compute |

---

## 5. What should NOT change

These parts of the process exist because they caught real bugs and should stay:

- **The release gate** (Reality Checker + pentest + restore drill + upgrade test). The 1.6.1 certification caught the `:464` race; the 1.6.2 gate caught real issues. This is the certification boundary and its thoroughness is justified.
- **Code Reviewer on every task diff.** The C8.3 review caught a genuine data-loss blocker (map-replace deleting un-sent classes' lists). This is the highest-value review step.
- **The sentinel crawl / visibility tests.** Players-never-receive-DM-content is a hard invariant; the automated sentinel tests are cheap and catch regressions.
- **Schema parity tests** (SQLite + Postgres). Cheap, automated, catch real drift.
- **Owner go-ahead before tag/push.** Non-negotiable for a self-hosted product where the owner is the maintainer.
- **Warn-only classification for rules findings (D11).** Correct product decision; don't trade it for speed.

---

## 6. Summary of recommendations

| # | Recommendation | Type |
|---|---|---|
| 1 | Replace slice-level full e2e with targeted spec runs; full e2e at task and wave boundaries only | Process |
| 2 | Drop the second e2e configuration (`E2E_NO_ARTIFACTS=1`) except for artifact-handling changes | Process |
| 3 | Batch graphify rebuilds to once per wave (or install the post-commit hook) | Tooling |
| 4 | Assign a QA matrix at plan time: one primary QA agent per task, domain specialists only when their area is touched | Process |
| 5 | Allow Code Reviewer minor-fix rounds to be self-verified by the owner agent against the reviewer's listed criteria | Process |
| 6 | Batch AppSec review to tasks touching auth/visibility/MCP allowlist | Process |
| 7 | Allow parallel worktrees for tasks with disjoint file sets | Process |
| 8 | Front-load all owner decisions at wave 0 with bulk sign-off | Process |
| 9 | Move detailed implementation notes to per-task files; keep plan summaries to 2–3 lines | Docs |

Items 1–4 are low-effort, high-impact and can be adopted in the next release plan template without changing any agent definitions. Items 5–9 require owner sign-off as process changes.

---

## 7. Implementation changelog (2026-12-23)

All 9 recommendations from §6 have been implemented:

| # | Recommendation | What changed | Files modified |
|---|---|---|---|
| 1 | Targeted spec runs per slice | PROJECT.md §3 rule 3 + §4 Gate rule rewritten: slice = targeted tests, task = full gate, wave = full e2e once | `docs/PROJECT.md` |
| 2 | Drop second e2e config except artifact changes | PROJECT.md §4 Gate rule: `E2E_NO_ARTIFACTS=1` only for artifact/download changes | `docs/PROJECT.md` |
| 3 | Batch graphify rebuilds per wave | PROJECT.md §3 rule 7 + §4 Git rule: no standalone rebuild commits; post-commit hook confirmed installed | `docs/PROJECT.md`, `.git/hooks/post-commit` |
| 4 | QA matrix at plan time | PROJECT.md §3 rule 1 + §4 new QA matrix rule; orchestrator Phase 1 updated | `docs/PROJECT.md`, `.claude/agents/agents-orchestrator.md` |
| 5 | Code Reviewer minor-fix self-verification | PROJECT.md §3 rule 4; orchestrator Core Mission + Critical Rules updated | `docs/PROJECT.md`, `.claude/agents/agents-orchestrator.md` |
| 6 | Batch AppSec to auth/visibility/MCP tasks | PROJECT.md §4 QA matrix rule: specialists join only when their area is touched | `docs/PROJECT.md` |
| 7 | Parallel worktrees for disjoint tasks | PROJECT.md §3 rule 2 rewritten: parallel by default, serialize only shared-file tasks; orchestrator updated | `docs/PROJECT.md`, `.claude/agents/agents-orchestrator.md` |
| 8 | Front-load owner decisions at wave 0 | PROJECT.md §3 rule 1; orchestrator Phase 1 updated with bulk sign-off step | `docs/PROJECT.md`, `.claude/agents/agents-orchestrator.md` |
| 9 | Per-task notes files | PROJECT.md §3 rule 6 + §4 Docs rule; `docs/plans/notes/` directory created; `docs/plans/TEMPLATE.md` created | `docs/PROJECT.md`, `docs/plans/TEMPLATE.md`, `docs/plans/notes/.gitkeep` |

**New files created:**
- `docs/plans/TEMPLATE.md` — plan template encoding the optimized pipeline
- `docs/plans/notes/.gitkeep` — directory for per-task implementation notes

**Files modified:**
- `docs/PROJECT.md` — §3 (How work flows) and §4 (Rules every agent follows) rewritten
- `.claude/agents/agents-orchestrator.md` — Core Mission, Critical Rules, Phase 1, Phase 3 updated
- `docs/DEVELOPMENT-LIFECYCLE-ANALYSIS.md` — status updated, this changelog added

---

*This analysis is based on the git history, `docs/PROJECT.md`, `docs/plans/1.6.3.md`, `docs/RELEASE.md`, and the agent definitions in `.claude/agents/`. The recommendations have been implemented as documented in §7.*
