# Advisory triage — release 1.5.1 (2026-12-19)

Task V2.1 (PROJECT.md §6h). Owner: Application Security Engineer · QA: Security Architect.
Source of truth: the live lists, re-read 2026-12-19 — `gh api repos/Merilairon/critical-notes/dependabot/alerts`
and `.../code-scanning/alerts?state=open`. Open alerts: **Dependabot #28 and CodeQL #15–18**; every older
alert is fixed. `pnpm audit` and `pnpm audit --prod` before the fix: 1 moderate (semver via
`apps/server > sharp > semver`); after the fix: no findings.

## Alert inventory and routes

| Alert | What | Severity | Path (evidence) | Reachability | Route |
|---|---|---|---|---|---|
| Dependabot #28 | `semver` ReDoS in range parsing — CVE-2026-137201 / GHSA-rfgr-cjwv-66j6, CVSS 6.2, published 2026-12-15; vulnerable `>=7.0.0 <7.8.6`, patched 7.8.6 | moderate | `semver@7.8.5` via `sharp@0.35.5` (runtime dependency of `@cn/server`; sharp is in `EXTERNAL` in `apps/server/scripts/build.mjs`, so it ships in the image) and via `@angular/compiler-cli@22.2.1` / `@babel/core@8.0.1` (dev only) | Loaded at runtime by sharp (`dist/libvips.cjs` requires semver) but every string it parses is sharp's own: `semver.coerce` of a hardcoded label, `semver.satisfies(process.versions.node, pkg.engines.node)`, `semver.coerce` of sharp's own `optionalDependencies`, `semver.gte(globalVipsVersion, minimum)` — no attacker-controlled text reaches range parsing (grep of the installed package, 2026-12-19) | V2.2: lockfile update to 7.8.6 — every parent range accepts it (sharp `^7.8.5`, compiler-cli `^7.0.0`, babel `^7.7.3`), so no override |
| CodeQL #15 | `js/polynomial-redos` — `packages/fivetools/src/character/parse.ts:68` (`tagText`) | high | input is 5etools data and homebrew text (equipment item names, spell `dmg1`) | Reachable: a crafted homebrew string could stall parsing — old code 366 ms at N=20000 repeated `{@` | V2.3: linear scanner |
| CodeQL #16 | `js/polynomial-redos` — `parse.ts:77` (`tagTexts`) | high | proficiency strings, spellcasting table cells | Reachable, same class — old code 872 ms at N=20000 repeated `{@a ` | V2.3 |
| CodeQL #17 | `js/polynomial-redos` — `parse.ts:87` (`tagRefs`) | high | proficiency strings | Reachable, same class — old code 440 ms at N=20000 repeated `{@` | V2.3 |
| CodeQL #18 | `js/polynomial-redos` — `packages/fivetools/src/copy/apply.ts:423`, the `{@dc …}` regex of `scalarAddDc` | high | the `_copy` modifier engine over homebrew and 5etools entries | Reachable: repeated `{@dc 0|` with no closing brace stalled the rewrite — old code 329 ms at N=10000 through `applyCopy` | V2.3: source class `[^}|]` |

The CodeQL messages name the adversarial shapes: repeated `{@` / `{@! ` with space runs (parse.ts) and
repeated `{@dc 0|` (apply.ts). All four are quadratic because a greedy scan ran to the end of the
string at every start position.

## What the changelog may claim

- The semver advisory is fixed by the lockfile update to 7.8.6. The vulnerable copy shipped in the
  image via sharp and is loaded at startup, but no attacker-controlled input reached its range
  parsing (evidence above); the Angular/Babel copies are development-only. `pnpm audit` and
  `pnpm audit --prod` report no findings after the fix.
- The four regex findings are rewritten to linear time with identical results on real and edge
  shapes (golden tables captured on the old code first, passing unchanged after). The adversarial
  shapes took 329–872 ms at N=10000–20000 on the old code and finish in under 50 ms at N=100000 on
  the new. Degenerate inputs whose old output came from backtracking (a whitespace-only inner text,
  a brace inside a tag name, a `|` inside a dc source) change behaviour and are pinned as documented
  changes in `packages/fivetools/test/tag-scan-redos.test.ts`.
- Affected versions: the semver advisory is present in every release through 1.5.0; the three
  `parse.ts` findings shipped with the character content readers in 1.5.0 (commit `7e9bed4`, task
  C1.2); the `{@dc …}` finding sits in the `_copy` modifier engine (present since the pre-alpha
  import, commit `c817055`) and is present in every release through 1.5.0.
- No evidence any finding was exploited. A GitHub security advisory is not warranted: no
  attacker-controlled input reached the semver parsing, and the regex findings require a crafted
  homebrew document imported by a game master — a different impact profile from the 1.3.1 leak
  (GHSA-qm2w-fv23-vh3g).
- No database migrations; the upgrade note is the usual one (back up, then `docker compose pull`).
