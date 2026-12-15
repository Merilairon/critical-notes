# Release 1.3.2 advisory triage and reachability brief

**Date:** 2026-12-15 · **Owner:** Application Security Engineer (Task V1.1) · **QA:** Security Architect
**Scope:** every open GitHub alert on `main` at 1.3.1 (PROJECT.md §6e.0: 21 Dependabot, 6 CodeQL) plus every extra `pnpm audit` finding, re-read live on 2026-12-15.

## 1. Method and sources

Read in this order; every claim below names its evidence.

- `gh api repos/Merilairon/critical-notes/dependabot/alerts` and `.../code-scanning/alerts` — 21 open Dependabot (2 critical, 7 high, 9 moderate, 3 low), 6 open CodeQL, unchanged from §6e.0.
- The four auto-dismissed Dependabot alerts re-checked: **#13 `zod`, #18, #19, #21 `undici` — still closed** (state `auto_dismissed`). Note: zod *has* a new high advisory again (row Z below) — the auto-dismissed #13 covered an older advisory; the current finding is open in `pnpm audit`.
- `pnpm audit` (40 findings) and `pnpm audit --prod` (22 findings; see the caveat in 3.3).
- `pnpm why <pkg>` for every vulnerable package (paths in §3).
- `pnpm --filter @cn/server build`, then `grep` of `apps/server/dist/*.mjs`: **`simple-git`, `sanitize-html`, `cross-spawn`, `deepmerge`: 0 hits in any bundle. `fast-uri`: 6 hits in `main.mjs`.** The build output confirms `5etools-utils` is an esbuild **external**.
- Import analysis of `5etools-utils`: the app imports it in exactly two places — `apps/server/src/homebrew/schema.ts` (reads the `schema/brew-fast` **JSON files**; validated by the app's own bundled `ajv`) and `packages/fivetools/src/node/loader.ts` (reads `schema/site/sources-5etools.json`). **No app code imports `5etools-utils/lib` or its CLI.** Inside that package, `simple-git` is used only by `lib/UtilGit.js` (its CLI's git helper) and `sanitize-html` only by `lib/BrewCleanerHtml.js`; its `eslint` dependency serves its own CLI/lint tooling. All three are dead code for this app.
- `scripts/data-clone.sh` / `data-update.sh` call the `git` CLI directly (no `simple-git`).
- `grep -rn 'css`' apps/server/src apps/web/src` — the app never calls hono's `css` helper.

## 2. Reachability verdicts

| Verdict | Packages | Evidence |
|---|---|---|
| **Reachable at runtime** | `fast-uri` (through the bundled `ajv` that validates user-supplied homebrew), `zod` (request and entity validation everywhere), `hono` and `@hono/node-server` (the HTTP layer itself; the app uses `@hono/zod-validator`, i.e. hono's `validator()` machinery named in one advisory), the four CodeQL regexes and `setPath` (homebrew is user-supplied text) | bundle grep; direct dependencies in `apps/server/package.json` |
| **In the image but not reachable** | `simple-git` + `@simple-git/argv-parser`, `sanitize-html` (both inside `5etools-utils`, whose code the app never imports; not in the bundle; its CLI is never invoked) | import analysis §1; bundle grep |
| **Development only** | `vite`/`launch-editor`, `undici` (jsdom), `esbuild` 0.18.20 (`@esbuild-kit` under drizzle-kit), `minimatch` (eslint), `cross-spawn` (eslint, dev MCP client), `css-what` (beasties) | not in the image; `pnpm why` §3 |

## 3. Findings and chosen routes

### 3.1 Runtime (V1.2 scope)

| ID | Package | Severity | Finding (short) | Reachable? | Route |
|---|---|---|---|---|---|
| D#5 / D#4 / D#3 / D#2 | simple-git, @simple-git/argv-parser | 2 critical, 2 high | unsafe editor detection, trailer command config, git config includes, long-option abbreviation — command execution when *the library's own CLI callers* pass hostile config | No (dead code in `5etools-utils`) | **Scoped override** `5etools-utils>simple-git: ^4.0.1` (brings `@simple-git/argv-parser` 2.x through simple-git 4's own range). Proof: after the override, `node -e "require('5etools-utils')"` must still load (its lib imports simple-git eagerly); homebrew and source-list tests stay green. The 3.x line tops out at 3.36.0, so there is no in-range bump; upgrading `5etools-utils` to 0.17.46 (which uses simple-git ^4.1.0) is **rejected**: it changes the brew-fast schemas and source lists the app validates against — a product change, out of scope. Fallback if the require-proof fails: dismissal with this section as reason. |
| D#12 | sanitize-html | moderate | unbounded recursion re-sanitizing a discarded iframe fallback | No (dead code) | **Bump** 2.18.0 → 2.18.2 (in range `^2.17.1`; lockfile update only) |
| D#14, D#15, D#16, D#17 | fast-uri | 2 moderate, 2 low | scheme spoofing, host confusion, path equivalence, scheme injection | **Yes** (bundled ajv, homebrew JSON) | **Bump** 3.1.8 → 3.1.9 (in range; lockfile update only) |
| Z | zod (audit-only; Dependabot #13 covered an older advisory) | high | memory exhaustion validating oversized constrained collections | **Yes** (request validation) | **Bump** 4.6.5 → 4.6.7 (in range `^4.6.5`; lockfile update only) |
| H1–H4 | hono (4 advisories, audit-only) | 3 moderate, 1 low | `csrf()` text/ping, `mount()` middleware bypass, RegExpRouter wildcard skip, `validator('form')` multipart skip, `css` helper injection | **Yes** (HTTP layer; `css` itself unused) | **Bump** 4.13.13 → 4.13.27 (in range `^4.13.13`; lockfile update only) |
| N1–N2 | @hono/node-server (2 advisories, audit-only) | 2 moderate | backslash parsed as path separator; ECONNRESET during WebSocket upgrade | **Yes** (the server adapter) | **Bump** 2.1.4 → 2.1.13 (in range `^2.1.4`; lockfile update only) |

### 3.2 Development only (V1.3 scope)

| ID | Package | Severity | Finding (short) | Route |
|---|---|---|---|---|
| D#9, D#10, D#11 | vite | 2 moderate, 1 low | custom middleware cross-origin script execution, `server.fs` exposure (`fs.allow` match, `?vite-wasm-instance`), cross-origin script execution | **Bump the parent**: `@angular/build` (and `@angular/cli`) 22.2.2 → 22.2.8, which pins vite 8.3.5 (>= 8.3.3). An override is not needed: the pin is exact and moves with the parent. |
| D#6, D#7, D#8 | launch-editor (vite advisories) | 1 high, 2 moderate | editor CLI flag misinterpretation, `fs.existsSync` bypass, `%` escaping (all Windows, dev-server triggered) | Same: vite 8.3.5 carries the fixed launch-editor. |
| D#20, D#22–D#25 | undici | 3 high, 2 moderate | cache poisoning, TLS validation bypass, renegotiation DoS, PONG buffering DoS, content-encoding DoS | **Bump** 8.11.2 → 8.14.1 (in range through jsdom `^8.11.2`; lockfile update only) |
| D#1 | esbuild 0.18.20 | moderate | the dev server accepts cross-website requests (`@esbuild-kit` under drizzle-kit; the loader only transforms, it never starts the dev server) | **Scoped override** `"@esbuild-kit/core-utils>esbuild": "^0.25.0"`, proven by running `pnpm --filter @cn/server db:generate` (and `drizzle-kit --version`) after the change. Fallback if drizzle-kit breaks: dismissal — dev-only and the vulnerable feature (the dev server) is never started by the loader. |
| M1, M2 | minimatch 10.2.6 | 2 moderate | globparts amplification DoS; `escape()` over-matching | **Bump the parent**: eslint 10.12.0 → 10.17.0 (root devDep `^10.12.0`, and `5etools-utils`'s `^10.10.0` takes the same resolution), which depends on minimatch `^11.0.5` → resolves 11.0.13 (fixes both). |
| C1 | cross-spawn 7.0.6 | 1 critical, 2 high | command/argument injection on Windows when spawning batch files | **Bump** 7.0.6 → 7.1.2 (in range `^7.0.x` under eslint and the dev MCP client; lockfile update only). Not reachable in this app (Windows-only, CLI tooling), but the bump is in range and free. |
| W1–W3 | css-what | 3 moderate | selector-parser stack overflow and re-emission | **Bump the parent**: the `@angular/build` 22.2.8 bump brings beasties 0.5.4, whose css-what range resolves >= 8.1.0; verify after the update, override `css-what: ^8.1.0` only if needed. |

### 3.3 CodeQL (V1.4 and V1.5 scope)

| ID | Rule | Location | Verdict | Route |
|---|---|---|---|---|
| C#11 | `js/polynomial-redos` | `render/dice.ts:73` (the dice-expression regex) | Reachable: dice text comes from 5etools data and homebrew | V1.4 rewrite (linear), table test first |
| C#12, C#13, C#14 | `js/polynomial-redos` | `render/combat.ts:64, 66, 89` (Legendary Resistance `/day` and `/day in lair|domain` matches, `{@recharge}` name cleanup) | Reachable: statblock trait/action names come from data and homebrew | V1.4 rewrite (linear), table test first |
| C#3, C#4 | `js/prototype-polluting-assignment` | `util/object.ts:30, 33` (`setPath`) | Reachable: `applyCopy` builds paths from `_copy._mod` keys in homebrew/5etools JSON | V1.5: write through `Object.defineProperty`, own-property reads; the existing key guard stays |

### 3.4 Caveat on `pnpm audit --prod`

`pnpm audit --prod` counts `eslint` (and its `cross-spawn`/`minimatch`) as production dependencies because `5etools-utils` declares `eslint` as a regular dependency — while the app never imports that package's code (§1). Those rows are therefore development-only in practice; the runtime verdict in §2 is based on the bundle, not on pnpm's scope classification.

## 4. What V1.2 and V1.3 must do

V1.2 (runtime, after this brief):
1. Lockfile-only updates, all in range: `zod` 4.6.7, `hono` 4.13.27, `@hono/node-server` 2.1.13, `sanitize-html` 2.18.2, `fast-uri` 3.1.9.
2. Scoped override in `pnpm-workspace.yaml`: `5etools-utils>simple-git: ^4.0.1`, with the require-proof of §3.1 and the homebrew/source-list/`data:` tests green.
3. `pnpm install --lockfile-only`, then read `git diff pnpm-lock.yaml`: no unrelated movement.

V1.3 (development, after V1.2):
1. `@angular/build` and `@angular/cli` → 22.2.8 (vite 8.3.5, launch-editor fixed, beasties 0.5.4 → css-what >= 8.1.0; verify, override css-what only if the resolution lags).
2. Lockfile-only: `undici` 8.14.1 (jsdom), `cross-spawn` 7.1.2, `eslint` 10.17.0 (brings minimatch 11.0.13; keep `@eslint/js` in step).
3. Scoped override `"@esbuild-kit/core-utils>esbuild": "^0.25.0"`, proven by `pnpm --filter @cn/server db:generate`.
4. No test is skipped, deleted or loosened.

## 5. What the changelog may claim

- **May claim, with user impact:** fixed a high-severity zod issue (request validation), moderate hono and `@hono/node-server` issues (the HTTP layer), and the moderate `fast-uri` issue reachable through homebrew validation; fixed the two CodeQL prototype-pollution and four ReDoS findings in the 5etools/homebrew parsers. All by dependency updates and the regex/`setPath` rewrites; **no database migrations**; the upgrade note is the usual one (back up, then `docker compose pull`).
- **Must not claim user impact for:** the simple-git criticals (dead code inside `5etools-utils`, never imported or bundled — present in the image's `node_modules`, never called), sanitize-html (same), or any dev-only alert (vite/launch-editor, undici, esbuild, minimatch, cross-spawn, css-what: none of these ship in the Docker image's runtime path). Do not call a dev-only alert "critical for users".
- **Dismissals:** none required if the two scoped overrides hold; if the esbuild override breaks drizzle-kit, dismiss D#1 as dev-only with the loader evidence of §3.2. Any GitHub dismissal happens only with the owner's go-ahead (§4).
- **Affected versions:** every shipped version through 1.3.1 carries the reachable findings above; there is no evidence any of them was exploited, and none of the reachable ones allows remote code execution (memory-exhaustion, request-validation bypass and parser DoS at worst). If the owner wants a GitHub security advisory anyway, the 1.3.1 model (GHSA-qm2w-fv23-vh3g) applies; the Technical Writer does not publish it.
