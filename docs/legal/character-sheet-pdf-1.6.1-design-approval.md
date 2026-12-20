# Design approval and provenance — release 1.6.1 character-sheet styling (owner decision D35)

| | |
|---|---|
| Date | 2026-12-20 |
| Decision | D35 ([../PROJECT.md](../PROJECT.md) §8) — the owner approved the original "masthead-and-rule" design language for the 1.6.1 character-sheet styling release |
| Design artifact | `/home/baetensjan/cn-1.6.1-design-review/` (outside the repository): `mockup-page1-a4.pdf`, `page-1.png`, `DESIGN-NOTES.txt`, `mockup-script-reference.mts` |
| Standing boundary | Unchanged: C0.2 §3 ([character-sheet.md](character-sheet.md)) — the result must remain clearly distinguishable from the official form; no third-party expression may be derived into the sheet |

## 1. What was approved

The owner approved the original design idiom designed in-session from scratch for this project:

- **Masthead**: full-width inverted black band, character name knocked out white, class/level at the right, heavy + thin double rule beneath.
- **Section headers**: tracked small-caps label + heavy rule to the margin + thin rule beneath — no boxed section headers.
- **Ability plates**: heavy top rule, large score, modifier in an inverted black tab; **combat stat plates** invert the hierarchy (heavy bottom rule).
- **Proficiency marker**: the project's already-signed §3.3 idiom — **filled circle d 4** (`markerProficient` in `layout.ts`). *(Amendment 2026-12-20, round-1 legal review F1: the first mockup used filled diamonds, which the Legal Compliance Checker returned — the 2024 official form uses diamond pips in the same role, and the project's own binding decision L8 and P1.2 binding condition 2 classify diamond pips as not-allowed. The earlier "official forms use circles" justification was wrong for the 2024 form. Corrected to the signed circle idiom; see `character-sheet-pdf-1.6.1-design-review.md`.)*
- **Skill rows**: dotted leaders + light zebra banding; **attacks table**: inverted header row + zebra rows.
- **Write-in fields** (Size, XP, Inspiration, Equipment, Treasure): **dotted baselines**, visually distinct from solid borders and pen-writable.
- **Tracking squares** (death saves): simple squares, as C0.2 §3's allowed row permits, under the project's header idiom, with the frozen snapshot note.
- Monochrome throughout (black / G50 gray / light zebra) — print-safe per C0.2 §3's black-and-white print-oriented design row.
- The **frozen attribution footer** and the content contract are unchanged from 1.6.0.

## 2. Provenance

- **No reference file was used.** No WotC form, no Heroquill sheet, nothing from `docs/sample/` informed any element. Every element was drawn from scratch in this session for this project (the generating script is preserved at `mockup-script-reference.mts` in the design-review folder, outside the repository).
- Deliberate distinctions from the official forms are recorded in `DESIGN-NOTES.txt`: inverted masthead instead of name boxes; rule-based section headers instead of boxed headers; the signed §3.3 circle proficiency markers (the first mockup's diamonds were returned by the round-1 legal review as barred — F1); dotted write-in baselines instead of line boxes; no corner art, frames or ornament.
- Earlier candidate reference files in `docs/sample/` were examined and **rejected** during this session: the WotC forms (third-party expression, C0.2 §3 not-allowed), and files presented as the owner's own that metadata showed to be Heroquill (heroquill.app) documents with rewritten Title/Creator fields. They play no part in this design and must not be used as styling reference.

## 3. What this approval permits

- The approved idiom may be used as the **styling reference for release 1.6.1**: the spec (`docs/design/character-sheet-pdf.md`) may be amended to the new point grid and the renderer (`apps/server/src/pdf/`) implemented against it, through the normal release process in [../plans/1.6.1.md](../plans/1.6.1.md).
- It does **not** permit deriving any element from third-party sheets, and it does not amend C0.2 §3: the built result must remain clearly distinguishable from the official form, with the frozen footer, our own wording and the inherited contracts (determinism, glyph gate, byte budget, blank D14 band) intact.

## 4. Gate before spec work

The Legal Compliance Checker reviews this design against C0.2 §3 and signs it off in writing (filed in `docs/legal/`) before the spec amendment starts — the same gate pattern as P1.2/P2.1 in release 1.6. The sign-off is an acceptance criterion of the design task (C0.2 §3).
