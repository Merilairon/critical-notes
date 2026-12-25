# Critical Notes — Agent Instructions

This file is auto-loaded by Vibe at the start of every session in this project.
It encodes the optimized development pipeline from `docs/DEVELOPMENT-LIFECYCLE-ANALYSIS.md`.
The full process rules live in `docs/PROJECT.md` §3–§4; this file is the quick reference.

## Development pipeline (optimized cadence)

The project uses an agent-based pipeline: release → waves → tasks → slices.
Full details: `docs/PROJECT.md` §3 (How work flows) and §4 (Rules every agent follows).
Plan template: `docs/plans/TEMPLATE.md`.

### Testing cadence — do NOT run the full suite after every change

| Level | What to run | When |
|---|---|---|
| **Slice** (intermediate commit within a task) | Targeted tests only — the vitest files and e2e specs covering the area being changed | After each slice |
| **Task** (completion) | Full gate: `pnpm -s typecheck && pnpm -s lint && pnpm -s test` | After the task's code is complete |
| **Wave** (boundary) | Full e2e once: `pnpm e2e` (default config, desktop + phone) | After all tasks in the wave pass |
| **Release gate** | Full battery: e2e 3×, both configs, Docker, restore drill, upgrade, Reality Checker, pentest | Before tagging — unchanged |

- The second e2e configuration (`E2E_NO_ARTIFACTS=1`) runs **only** when the change touches artifact/download handling.
- Never run the full e2e suite after every slice. A 5-slice task should trigger at most 1–2 full e2e runs (task completion + wave boundary), not 5+

### QA matrix

Each task in the plan names one **primary QA agent**. Spawn only that agent.
Domain specialists join **only** when the task touches their area:
- UI changes → Accessibility Auditor, UI Designer
- Auth/visibility/MCP allowlist → Application Security Engineer
- D&D rules/numbers → Game Designer
- API endpoints → API Tester
- Browser/UI verification → Evidence Collector

### Code Reviewer

One pass per task diff. If only minors are found, the owner agent fixes them and
self-verifies against the reviewer's listed criteria — no full re-spawn.
Majors/blockers still go back for re-review.

### Parallel work

Tasks with disjoint file sets run in parallel worktrees (`vibe --worktree <name>`).
Only tasks touching `apps/server/src/db/schema*.ts`, `app.routes.ts`, or `app.ts`
serialize through the Git Workflow Master.

### Owner decisions

All anticipated owner decisions are batched at wave 0 for bulk sign-off.
Mid-wave decision requests are exceptional. Do not pause the pipeline for
decisions that were already covered by the wave-0 sign-off.

### Graphify

- Rebuilds are batched to **once per wave**. Never create standalone `chore: graphify rebuild` commits.
- A post-commit hook is installed (`.git/hooks/post-commit`) that auto-rebuilds on code changes.
- Before answering structural questions about the codebase, run `graphify query "<question>"` against `graphify-out/graph.json`.
- Run `graphify update .` after code edits (the hook handles this automatically on commit).

### Git rules

- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`).
- DCO sign-off required: use `git commit -s`.
- **Never** add `Co-Authored-By` lines or any AI attribution trailers.
- No commit or push without the owner's go-ahead for that release.
- Never commit `5etools-data/`, `var/`, test traces, or screenshots containing rules text.

### Documentation

- Detailed per-task implementation notes go in `docs/plans/notes/<task-id>.md`.
- Plan files (`docs/plans/*.md`) keep only 2–3 line summaries per task.
- Behavior changes update `docs/STATUS.md`.
- Departures from the PRD are logged in `docs/PLAN.md`.

### Project stack

pnpm 11 monorepo · TypeScript 6.0.3 · Node 24 · Hono + Drizzle/better-sqlite3 · Angular 22 (standalone, signals, zoneless) · Tailwind v4 · TipTap v3 · Vitest + Playwright · Docker.

Key commands:
- Gate: `pnpm -s typecheck && pnpm -s lint && pnpm -s test`
- E2E: `pnpm e2e` (needs `pnpm data:clone` first)
- Targeted vitest: `pnpm vitest run <path/to/spec.ts>`
- Targeted e2e: `pnpm exec playwright test <path/to/spec.ts>`
- Build: `pnpm build`
- Restore drill: `pnpm --filter @cn/server drill`
