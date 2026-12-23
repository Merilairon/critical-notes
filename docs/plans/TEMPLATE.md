# Release <version> execution plan — <theme>

> **Template note:** This template encodes the optimized pipeline from `docs/DEVELOPMENT-LIFECYCLE-ANALYSIS.md`.
> Key changes from the old process:
> - **Wave 0**: all owner decisions batched for bulk sign-off; QA matrix assigned per task; parallelizable tasks identified
> - **Per slice**: targeted tests only (affected spec files), NOT the full suite
> - **Per task**: full gate + Code Reviewer (one pass) + primary QA agent (specialists only when their area is touched)
> - **Per wave**: full e2e once (default config) + graphify rebuild once
> - **Release gate**: unchanged (full certification battery)
> - Detailed implementation notes go in `docs/plans/notes/<task-id>.md`, not inline in this file

| | |
|---|---|
| Release | <version> — <one-line description> |
| Spec | Links to PRD sections, parent release, design docs |
| Plan written | <date> |
| Theme | <one paragraph> |
| Definition of done | <bulleted list> |

## 1. Ground rules

- Same flow as every release: owner, Code Reviewer, QA, three tries, then escalate (PROJECT.md §3); a diff beyond the task's scope is sent back (§4).
- Nothing is pushed or tagged without the owner's go-ahead. Commits carry a DCO `Signed-off-by` line, never a `Co-Authored-By` line.
- **Testing cadence (optimized):**
  - *Per slice:* targeted tests only — the vitest files and e2e specs covering the area being changed. NOT the full suite.
  - *Per task:* full gate (`pnpm -s typecheck && pnpm -s lint && pnpm -s test`). UI tasks also pass `pnpm e2e` (default config, desktop + phone) at task completion.
  - *Per wave:* full e2e once (default config, desktop + phone) + graphify rebuild once.
  - *Second e2e config* (`E2E_NO_ARTIFACTS=1`): only when the change touches artifact/download handling.
  - *Release gate:* unchanged — e2e 3×, both configs, Docker, restore drill, upgrade, Reality Checker, pentest.
- **QA matrix:** each task below names one **primary QA agent**. Domain specialists (Accessibility Auditor, AppSec, Game Designer, UI Designer) are listed only when the task touches their area.
- **Parallel worktrees:** tasks marked `[parallel]` have disjoint file sets and may run concurrently. Tasks touching `schema*.ts`, `app.routes.ts`, or `app.ts` are serialized through the Git Workflow Master.
- **Graphify:** rebuilt once per wave, not per commit. No standalone `chore: graphify rebuild` commits.
- **Docs:** detailed implementation notes go in `docs/plans/notes/<task-id>.md`. This file keeps only 2–3 line summaries per task.

## 2. Code map

| What | Where |
|---|---|
| <component> | <path> — <description> |

## 3. Findings

1. <finding>

## 4. Owner decisions — **signed <date>** (wave 0, bulk sign-off)

All decisions anticipated at plan time. The owner signed all recommended options unless noted.

| ID | Decision | Options (recommendation marked) | Signed |
|---|---|---|---|
| OD1 | <decision> | **(a) Recommended:** <option> · (b) <option> · (c) <option> | ✅ a |

## 5. Waves

| Wave | Tasks | How |
|---|---|---|
| 0 | OD1–ODn | Owner bulk sign-off |
| 1 | T1.1 `[parallel]` | <owner agent> — <description>. Primary QA: <agent>. Specialists: <none/list>. |
| 2 | T1.2 `[parallel]`, T1.3 | <details> |
| ... | ... | ... |
| N | G1 | Certification, owner QA, tag |

## 6. Task checklists

### T1.1 — <task name> (<owner agent>)
**Depends on**: <deps>. **Primary QA**: <agent>. **Specialists**: <none or list + reason>. **Parallel**: yes/no (file set: <paths>). **PRD**: <refs>.

1. <checklist item>
2. <checklist item>

**Implemented <date>:** <2–3 line summary. Details in `docs/plans/notes/T1.1.md`.>

### T1.2 — <task name> (<owner agent>)
...

## 7. Backlog flags (recorded, not scheduled here)

- <flag>
