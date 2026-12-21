# S2 evidence — renderer restyle (release 1.6.1, 2026-12-21)

Task S2 of [plans/1.6.1.md](../plans/1.6.1.md). The renderer implements the signed §16 grid
([design/character-sheet-pdf.md](../design/character-sheet-pdf.md) §16 + the §16.5 addendum).

## Diff confinement
`apps/server/src/pdf/plan.ts` (layout-pass rewrite), `layout.ts` (geometry/TYPE per §16.3, g25 removed),
`draw.ts` (page-absolute conversion per §16.3), `test/pdf-render.test.ts` + `test/visibility.test.ts`
(re-baseline: 6 label/control assertions updated for the signed §16.4 consequences). `view.ts`,
`render.ts`, `text.ts`, `fonts.ts`, `labels.ts`, `index.ts`, `routes/characters.ts` untouched
(`git diff --stat` verified). No edition strings or year literals in `apps/server/src/pdf/`.

## Gate output (env -u LD_LIBRARY_PATH)
- `pnpm -s typecheck`: PASS (all workspaces)
- `pnpm -s lint`: PASS
- `pnpm -s test`: PASS — 75/75 server test files (1604 tests) + 61/61 web test files (692 tests),
  incl. pdf-render 27/27 (glyph gate over the extended label set, byte determinism, < 1 MB both
  descriptions modes, blank D14 + footer every page, pages clamping incl. the G6.1 F-1.6-1 regression)
  and visibility 43/43 (sentinel crawl).

## QA verdicts
- **Code Reviewer: PASS** — no HIGH/MED findings; the §16.4 page-1 grid verifies exact against real
  font metrics; inherited contracts intact; re-baseline exactly the signed consequences. Three LOW
  findings fixed in the errata pass (footer page-label floor raised to the signed 6.5 pt invariant with
  name pre-shrink; castingStats overflow marker baseline 174 → 168; test comment reworded).
- **Game Designer: PASS** — 238+60 programmatic checks on the golden fixtures: every printed number
  equals the payload snapshot; both D16 layouts with all 18 skills; capacities unchanged; carry rule
  verified (by-hand markers, SP-3 hand marker, level:null no tag); both paper sizes with identical
  vertical rhythm. Two fixture-data notes (2014 CON save, 2024 WIS save snapshot vs mod+PB) flagged to
  the owner — the renderer correctly prints the stored snapshot per the C5.2 contract.
- **Legal Compliance Checker: §16.7 re-sign SIGNED** ([review record](../legal/character-sheet-pdf-1.6.1-design-review.md))
  — the detailed page 2–3/continuation coordinates derive exactly by the §16.3 rules and hold the
  C0.2 §3 boundary. **S3 evidence unblocked.**

## Errata applied in this pass (post-review)
Footer page-label floor (CR LOW-1); castingStats marker baseline (CR LOW-2 / legal O-2, recorded for
acknowledgment at G7.1); test comment (CR LOW-3); deprecated `g25` token removed (legal O-3, zero
usages after the G50 slot-separator pin).

## Deferred to the errata/backlog (non-blocking)
Legal O-1 (pact-box value tab wording clarification); render.ts `size` option comment still says
"margins and flex gaps" (file intentionally untouched in S2); pre-existing tracked-run kerning
subtlety (unchanged from 1.6.0); empty attack rows emit no zebra/separator ops (spec sentence
question); attack bonus/damage free-text strings in some fixtures deviate from strict rules math
(left as payload-given per direction L5 — flagged to the owner).

## Resolved after this note (2026-12-21)
The GD fixture-data notes (snapshot values vs mod+PB) were fixed comprehensively: every golden
fixture's saves, carried skill totals and passives now match strict rules math given its own
proficiency flags, verified by a new guard test in `test/pdf-render.test.ts` ("golden fixtures are
rules-consistent") that fails on any future drift. One dependent assertion chain updated
(WISDOM save total). Full gate re-run green (1605 + 692 tests).
