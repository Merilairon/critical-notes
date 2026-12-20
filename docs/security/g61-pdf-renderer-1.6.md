# G6.1 — Security review of the revised PDF renderer (release 1.6)

| | |
|---|---|
| Release | 1.6 — character-sheet PDF layout revision ([../plans/1.6.md](../plans/1.6.md) §4 G6.1) |
| Reviewer | Application Security Engineer (independent subagent) · QA: Penetration Tester |
| Date | 2026-12-20 |
| Repo state | `HEAD` (wave-5 docs commits) vs branch point `826e8d7` (v1.5.3) |
| Mode | READ-ONLY — no files edited, no commits; all commands run with `env -u LD_LIBRARY_PATH` |
| Verdict | **PASS — no open High or Medium finding.** The first pass found one blocking MED (F-1.6-1, pre-existing in inherited code, not introduced by the 1.6 diff); the owner decided 2026-12-20 to fix it in 1.6, the fix landed (`58704dd`) and this review re-verified it closed (see Disposition). No finding against the 1.6 changed code itself; the remaining LOW/INFO findings stay open as recorded backlog items and do not block the gate. |

## Step 1 — Route contract inherited and untouched: VERIFIED

| Command | Result |
|---|---|
| `git diff 826e8d7 HEAD -- apps/server/src/routes/characters.ts` | **empty** — route file untouched |
| `git diff 826e8d7 HEAD --stat -- apps/server/src/pdf/render.ts draw.ts layout.ts text.ts fonts.ts` | **empty** — all five inherited renderer modules untouched |
| `git diff 826e8d7 HEAD --name-only` (full) | changed code confined to `pdf/plan.ts`, `pdf/labels.ts`, `pdf/view.ts`, `packages/fivetools/src/ruleset/index.ts` + `pdf-render.test.ts`, `ruleset.test.ts`, docs, graphify-out. **No `routes/` file, no `pdf/index.ts`, no `pdf/fonts/*` changed** |

The route contract (auth, visibility-before-existence, projection before render, `sheetPdfFileName` header sanitisation, `EXPORT_LIMIT` 10/min, `renderWithDeadline` 5 s, `no-store`/`attachment`) is byte-identical to what G4.1 reviewed at 1.5. Reachability of the `pages` query confirmed at `routes/characters.ts:347`: `c.req.query('pages') ?? 'all'` passes raw into `renderSheetPdf`.

## Step 2 — Changed code vs the C5.2 threat set: CLEAN (no finding against the 1.6 diff)

**(a) Crafted names/field values → PDF text ops.** All payload strings flow through `classify()` (`text.ts:31`) into `Piece`s, then `drawOps` → `page.drawText`. Verified in the vendored `pdf-lib@1.17.1`: `PDFPage.drawText` (`PDFPage.js:830`) calls `font.encodeText` → `CustomFontEmbedder.encodeText` (`CustomFontEmbedder.js:49`) maps every character through `font.layout(text).glyphs` and emits **glyph-ID hex strings** (`PDFHexString`) — raw user bytes never appear as PDF syntax, so operator injection via `)`, `\`, `%`, `<` etc. is structurally impossible. Document metadata is also safe: `setTitle` uses `PDFHexString.fromText` (`PDFDocument.js:335`), not a literal string. `drawSvgPath` templates (`draw.ts`) interpolate only fixed numeric geometry. The new code adds no new draw path; every new string is a fixed label or static ruleset data.

**(b) Oversized fields vs the new grid.** Name cap `build.name: z.string().max(80)` enforced at the schema (`packages/shared/src/character-sheet.ts:93`); `fitName` (`plan.ts:596`) is a bounded ladder (11 size steps → wrap capped at 3 lines → binary-search truncate). The new functions iterate **fixed vocabularies only**: `planStatsList` (`plan.ts:388`) over SAVE_ROWS=6/PASSIVE_ROWS=3/SKILL_ROWS=18; `planStatsGrouped` (`:468`) and `planAbilityGroup` (`:494`) over the same fixed rows and `SKILLS_BY_ABILITY` (fixed arrays, ≤5); `planWriteInRow` (`:760`) prints **no payload data at all** (fixed loops of 6/4/3 hairlines). All numeric cells are `typeof === 'number'`-guarded and schema-bounded ints. CB-5's label (`plan.ts:293`) is `caps(ruleset.terminology.inspiration)` — static data through `boxLabel`, which emits at most 2 lines by construction. **No new wrap/fit call site on user data was added**; no unbounded loop exists in the changed hunks.

**(c) Render-time resource exhaustion in the new/changed code.** None — every new loop has a fixed iteration count independent of user input. (Two pre-existing issues in *inherited* code were found during this review — findings F-1.6-1/F-1.6-2 below; both verified byte-identical at `826e8d7` and **not** part of the 1.6 diff.)

**(d) Coverage fallback / glyph gate.** All new fixed labels joined `fixedLabelText()` (`labels.ts:160-198`: `SIZE`, `EXPERIENCE POINTS`, `Save`, `PASSIVE PERCEPTION/INVESTIGATION/INSIGHT`, `BONUS / DC`, `PHYSICAL DESCRIPTION`, `AGE`, `HEIGHT`, `WEIGHT`, `EYES`, `SKIN`, `HAIR`, `TREASURE`, `ATTUNEMENT`) and the gate test now also covers both rulesets' `terminology.inspiration` (`pdf-render.test.ts:49-52`) — **green** (see Step 3). Payload strings reach draw only via `log.pieces` → `classify` → uncovered code points become the §8.4 drawn rectangle + render-log warning (test "an uncovered code point draws the placeholder rectangle and logs a render warning (§8.4)" passes). Ruleset terminology values are static (Step 5), so they cannot carry uncovered code points into a render.

## Step 3 — Sentinel crawl and C5.3 route tests re-run unchanged: ALL GREEN

| Command | Result |
|---|---|
| `env -u LD_LIBRARY_PATH npx vitest run apps/server/test/visibility.test.ts` | **43 passed / 43** (incl. "exports the sheet as a PDF with no marker in the bytes (C5.3)") |
| `env -u LD_LIBRARY_PATH npx vitest run apps/server/test/characters.test.ts` (the C5.3 route test file — block `the PDF export (task C5.3)`, 9 tests: permission matrix, pages-clamp 400, byte-determinism + no GM notes in bytes, header sanitisation, **rate limit 10/min→429**, **20-parallel-renders loop check**, render-deadline mechanism, MCP-allowlist non-match) | **35 passed / 35** |
| `env -u LD_LIBRARY_PATH npx vitest run apps/server/test/mcp-characters.test.ts apps/server/test/pdf-render.test.ts` | **31 passed / 31** (pdf-render 26 incl. both §8.5 glyph-gate tests, §8.4 placeholder, five 1.6 layout tests, 80-char-name stress; mcp-characters 5) |
| `cd packages/fivetools && env -u LD_LIBRARY_PATH npx vitest run test/ruleset.test.ts` | **8 passed / 8** (incl. the `groupedStats`/`terminology.inspiration` invariant test) |

**Total: 117/117 passing, 0 failures.**

## Step 4 — PDF route off the MCP allowlist: VERIFIED

`apps/server/src/mcp/api.ts` `ROUTES` allows exactly `GET …/pages/:id/sheet$` and `POST …/pages/:id/level-up$` for characters; the `$` anchor excludes `sheet.pdf` (comment at `api.ts:20-24`). Tool registry: **37 tools** (14 `t.read` + 23 `t.write` across `apps/server/src/mcp/tools/*.ts` — matches "37 since 1.5.2's C6.1"); name list contains `get_character_sheet`, `level_up_character`, and **no pdf/export tool**. Asserted by test: `characters.test.ts:744-756` (`isAllowed('GET', '…/sheet.pdf') === false`) — passing. `grep -ri pdf apps/server/src/mcp/` matches only the excluding comment.

## Step 5 — New ruleset data keys not attacker-controlled: VERIFIED

`terminology.inspiration` and `features.groupedStats` are static literals on `RULESET_2014`/`RULESET_2024` (`packages/fivetools/src/ruleset/index.ts:100-153`). The renderer reaches them only via `getRuleset(sheet.ruleset)` → `RULESETS[id]` (static record, `ruleset/index.ts:162-166`). `sheet.ruleset` is written **only** at character create as `rulesetIdOf(campaign.ruleset)` (`services/characters.ts:466`; unknown values fall back to `'2014'`, `:54`) — campaign data, not user input; sheet updates (`sheetUpdateInput`) carry no ruleset field; campaign transfer re-validates with `characterSheetSchema` (`ruleset: z.enum(['2014','2024'])`, `campaign-transfer.ts:301`). No user input path reaches these keys.

## Findings

*(No High/Medium/Low finding against the 1.6 changed code. F-1.6-1/F-1.6-2 are pre-existing in inherited code — proven byte-identical at `826e8d7` and absent from the 1.6 diff — but they are open in the shipped renderer and are reported here with honest severities.)*

- **F-1.6-1 — `apps/server/src/pdf/plan.ts:1388`: MED (pre-existing, inherited — present at `826e8d7`:1243, NOT in the 1.6 diff): user-controlled loop iteration count in `parseSelection`.** `for (let n = lo; n <= hi; n++) selected.add(n)` materialises the entire `?pages=lo-hi` range before clamping to the real page count (the clamp is `available.filter((n) => selected.has(n))` at `:1393`, after the loop). Evidence: timed through the real `renderSheetPdf` — `pages=1-100000` → 311 ms, `pages=1-10000000` → 1 791 ms (~150 ns/iter); extrapolated `?pages=1-1000000000` ≈ **3 min** event-loop block, `?pages=1-10000000000` ≈ **25 min**, and `hi ≥ 2^53` makes `n++` a float64 no-op → non-terminating loop (the regex `^([0-9]+)-([0-9]+)$` accepts unbounded digit strings, so `Number(range[2])` can also be Infinity). Reachable by any authenticated user (self-service: create campaign → character → export; `routes/characters.ts:347` passes the raw query through); `EXPORT_LIMIT` 10/min does not prevent a single-request stall and `renderWithDeadline` cannot pre-empt synchronous work (documented at `routes/characters.ts:50-56`). This defeats the C5.3 time-limit contract's intent. **Fix:** iterate `available` and test range membership (or clamp `hi - lo` to `available.length`) instead of materialising the range — a one-line change; rendered output for every previously-terminating input is identical, so golden evidence stays valid.
- **F-1.6-2 — `apps/server/src/pdf/text.ts:121`: LOW (pre-existing, inherited — text.ts untouched since ≤1.5.3): superlinear hard-break in `wrapPieces`.** For a single word wider than the line, the inner `while (fit > 1 && measureOrRect(text.slice(0,fit)) > maxWidth) fit--` re-measures prefixes from full length down. Measured: 200 chars → 0.33 s, 500 → 3.8 s, 1 000 → 29 s, 2 000 → >200 s, at call sites without `maxLines` (`plan.ts:819, 835, 1103, 1114, 1142, 1162, 1191, 1197, 1210`). Reachable with user strings ≤200 chars (equipment/feat names flow verbatim into `derived` via `packages/fivetools/src/character/validate.ts:1449, 696`) → ~0.3 s per adversarial item, tens of items per sheet. Bounded by schema caps, the rate limit and the post-hoc deadline. **Fix:** binary-search the fitting prefix, as `fitOneLine` already does (`text.ts:178-190`).
- **F-1.6-3 — `apps/server/src/pdf/layout.ts:192`: INFO: `labelPieces` bypasses the §8 coverage scan** (marks every string `kind:'ss3'` blindly). Safe today only because every string reaching it is fixed-label/static-ruleset/bounded-number data covered by the build-time glyph gate (green). A future payload string reaching `labelPieces` would render silent notdef. **Fix:** route `labelPieces` through `classify()` or assert `coveredByBody`.
- **F-1.6-4 — `apps/server/src/pdf/view.ts:297`: INFO: `getRuleset(sheet.ruleset as RulesetId)` lacks the `rulesetIdOf` fallback** used at `services/characters.ts:54`; an invalid stored ruleset string would yield `undefined` and crash the render (500). No write path permits an invalid value (Step 5), so this is defense-in-depth only. **Fix:** use `rulesetIdOf`.

## Verdict

The 1.6 diff itself is clean: route contract untouched and verified, no injection path, no user-input-dependent loop in any changed hunk, glyph gate extended and green, MCP allowlist intact at 37 tools with `sheet.pdf` excluded, ruleset data keys unreachable by user input, and 117/117 tests passing. However, this review found one **open MED** in the shipped renderer (F-1.6-1, `plan.ts:1388` — pre-existing, inherited, outside the 1.6 diff, trivially fixable). Per the gate criterion "no open High or Medium finding" G6.1 cannot sign PASS while it is open; the owner may either land the one-line clamp before tagging or accept it in writing as a documented residual risk (the pentest-1.5 F19 precedent, `pentest-1.5.md:68`) and re-run G6.1.

**G6.1 first-pass VERDICT: FAIL** — blocking finding: F-1.6-1 MED (pre-existing/inherited, not introduced by the 1.6 diff): unbounded user-controlled range loop in `parseSelection` (`?pages=1-1000000000` ≈ 3 min event-loop block; `hi ≥ 2^53` non-terminating), reachable by any authenticated user on `GET …/sheet.pdf`; fix by clamping the range to the available page count before iterating. No finding against the 1.6 changed code itself. *(Superseded by the Disposition below: the owner ordered the fix, it landed, and the re-verification re-issued the verdict as PASS.)*

## Disposition (owner decision 2026-12-20, and the re-verification)

**Owner decision: fix in 1.6** (chosen over accepting F-1.6-1 in writing as a documented residual risk under the pentest-1.5 F19 precedent, and over a separate 1.5.4 hotfix first). The fix landed as commit `58704dd` ("fix(pdf): clamp the pages range while selecting, not after materialising it"): `parseSelection` now iterates the available pages and tests range membership — bounded work independent of the user-supplied range — with the oversized-range regression test added to `pdf-render.test.ts` and the reconciliation recorded in the spec's §14.1. Full gate green on the fix.

**Re-verification (this review, second pass, read-only, at HEAD):**

- The diff touches exactly one code line; old vs new logic run head-to-head over **50/50 input/sheet combinations identical** (`'all'`, singles, ranges, multi-token, whitespace, reversed, non-numeric, on 2- and 3-page sheets) — every previously-terminating input keeps its exact selection and error.
- Previously stalling/non-terminating inputs now terminate in microseconds in the selection logic; through the real `renderSheetPdf` on a 2-page sheet: `pages='1-1000000000'` → **169.9 ms**, 2 pages, **byte-identical to `'all'`** (old: ~3 min loop stall); `pages='1-999999999999999999999'` (hi past 2^53) → **183.9 ms**, byte-identical to `'all'` (old: never terminated). The regression test passes and would time out on the old code.
- Suites re-run with `env -u LD_LIBRARY_PATH`: visibility + characters + mcp-characters + pdf-render **110/110**, ruleset **8/8** — **118/118, 0 failures** (117 before the fix, +1 the regression test).
- No new finding introduced by the fix; `text.ts`/`layout.ts`/`view.ts`/`render.ts`/`draw.ts`/`fonts.ts`/`routes/` unchanged since the first pass, so **F-1.6-2 (LOW), F-1.6-3 (INFO), F-1.6-4 (INFO) are unchanged and remain open as recorded backlog items** — none High or Medium, none blocking.

**Final verdict: G6.1 PASS — no open High or Medium finding.** F-1.6-1 closed by `58704dd`; F-1.6-2/3/4 stay open as backlog items for a future release (they are pre-existing, inherited, and outside the 1.6 diff).
