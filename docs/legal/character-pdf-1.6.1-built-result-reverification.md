# Built-result re-verification — release 1.6.1 character sheet PDF (G7.1 LEG)

| | |
|---|---|
| Date | 2026-12-21 |
| Reviewer | Legal Compliance Checker — G7.1 LEG (`docs/plans/1.6.1.md` G7.1, the C0.2 §3 exit criterion) |
| Tree | main @ `a30d824` (1.6.1 version bump; renderer code identical to `67abbd3`) |
| Scope | The **built result** vs the amended spec (`docs/design/character-sheet-pdf.md` §16 + the signed D2 erratum) and the C0.2 §3 boundary (`docs/legal/character-sheet.md`) |
| Verdict | **SIGNED** — the built result conforms; no findings |

## Evidence and method

- Records reviewed: `docs/qa/character-pdf-1.6.1-s3.1-evidence.md` (final re-run section), `docs/qa/character-pdf-1.6.1-s3.2-check.md`, `docs/qa/character-pdf-1.6.1-s2-evidence.md` (errata pass).
- Evidence sets (session artifacts outside the repo): `/tmp/s3-evidence-final/` (32 PDFs) and `/tmp/s3-evidence-final-d5/` (4 CJK PDFs).
- **Independent re-verification, not reliance on the records:** fresh renders at HEAD via `renderSheetPdf` + `apps/server/test/fixtures/pdf-sheets.ts` (6 cells, 17 pages, scratch in `/tmp/g71-fresh/`) — every fresh render is **byte-identical** to its evidence counterpart (5 to `/tmp/s3-evidence-final/`, the CJK cell to `/tmp/s3-evidence-final-d5/`), proving the evidence PDFs correspond to HEAD code. Then content-stream, raster and text-layer scans over all 36 evidence PDFs (102 pages) plus the 6 fresh PDFs, and visual inspection of 7 freshly rendered pages (page 1 both rulesets, content pages 2–3, continuation pages).

## Checks against C0.2 §3

1. **Monochrome only — PASS.** Content-stream scan of all 102 evidence pages + 17 fresh pages: the only colour operators are `rg/RG` (0,0,0) K, (0.5,0.5,0.5) G50, (0.94,0.94,0.94) zebra, (1,1,1) knocked-out paper white. No CMYK ops, no `sc/scn`, no other values (G25 absent, per the signed §16.5 addendum). Pixel scan of all 102 evidence rasters: every pixel R=G=B. Zero image XObjects in any PDF (no raster art or watermark is possible).
2. **No ornament, corner art, decorative frames, watermarks, imitated colour scheme or copied pip graphics; circle markers, diamonds barred — PASS.** Diamond-path scan (closed 4-line paths with diamond vertex geometry, bbox 1–20 pt) over every page of all 42 PDFs: **zero**. No ◆◇♦ glyphs in any text layer. Filled d4 circle paths confirmed present on page 1 (`markerProficient` = circle d 4, `layout.ts`, the signed §3.3 idiom). Visual inspection shows only signed-idiom elements: inverted K masthead with knocked-out white name, tracked small-caps label + heavy/thin rule section headers, heavy-top plates with inverted modifier tabs, dotted leaders and dotted write-in baselines, light zebra banding, inverted table header rows, circle/square tracking markers. No corner art, frames, banners, shields or watermarks anywhere.
3. **Own wording, British spelling, no edition strings or year literals — PASS.** Text-layer scan of all pages: zero hits for American `armor`/`color`/`gray`, `\b2014\b`, `\b2024\b`, any `\b20\d\d\b` year literal, or `edition`. `ARMOUR CLASS` present on every page 1; British spelling present in payload prose ("Grey-eyed…"). All fixed strings route through `labels.ts` (the signed E3 list) — own wording throughout.
4. **Frozen footer on every page; no implication of official status — PASS.** `FOOTER_ATTRIBUTION` extracted from `labels.ts` at HEAD found (whitespace-normalized) on **all 102 evidence pages + all 17 fresh pages**. "Wizards" occurs only inside the footer's trademark/CC-BY disclaimer (0 occurrences outside it); "official" occurs only inside the footer's own disclaimer sentence ("the official D&D character sheet is its property") — no official-status claim anywhere else in any rendered output.
5. **Clearly distinguishable from the official forms — PASS.** The round-2 design sign-off criteria applied to the built rasters: full-width inverted masthead band with knocked-out white name (the official forms have no such band); rule-based section headers (vs the official boxed/banner headers); dotted leaders and dotted write-in baselines (vs solid line boxes); d4 filled circles (the 2024 form's diamond pips are barred and verified absent); monochrome throughout (vs the 2024 form's colour accents). No element mimics the official layout, ornament or pip graphics.
6. **D2 erratum geometry as built — PASS.** `plan.ts:720`: `const fracs = [0, 0.34, 0.49, 0.75, 1];` with the D2 erratum comment. Independently measured on built PDFs via `pdftotext -bbox` (4 cells, both paper sizes): attacks-table header column starts at zone fractions **0.0 / 0.34 / 0.49 / 0.75** exactly (labels at column x + 6). Damage strings print in full (S3.1 final re-run; visually spot-checked on the fresh page-1 render).
7. **Recorded errata acknowledged — both consistent with the signed spec idiom.**
   - **castingStats overflow marker baseline 174 → 168** (S2 errata pass, CR LOW-2; record: `docs/qa/character-pdf-1.6.1-s2-evidence.md` §QA verdicts; code: `plan.ts:1261` `y: 168` with the clearance comment citing CR S2 LOW-2 / legal O-2). This closes legal observation O-2 from the §16.7 re-sign; a marker-position change inside the signed idiom that increases clearance — no expression-boundary impact.
   - **D5 face-aware measurement fix (`cd18b6a`)**: `pieceWidth` now dispatches on glyph kind (new `measureNotoText`); touches `fonts.ts`/`text.ts`/tests only; 28/32 evidence cells byte-identical, only the 4 CJK cells change (right-margin overflow fix; right ink 19.2 → 35.5–36.5 pt). Measurement-only — no ink, geometry-idiom or wording change.
8. **D1 carried dependency patch changes glyph outlines only — confirmed.** Commit `16eed4a`: two hunks in `patches/@pdf-lib__fontkit@1.1.1.patch` (CFF header `offSize` → spec-valid 4; FDSelect/used-subr buckets keyed by each glyph's own FD) plus pnpm/Dockerfile wiring. No `apps/server` code; non-CJK fixtures byte-identical pre/post patch; embedded CFF stream sha256 `31465665…` → `59804a93…` (glyph outline/subr mapping only). Inks, geometry and wording untouched — no expression-boundary property changes.

## What the owner must accept in writing (unchanged from S3.2 §4–§5; not closable in this environment)

- **Real paper, both sizes (A4 + US Letter):** 6.5 pt G50 footer/small-print legibility, K masthead band toner coverage, nothing clipping at the physical margin (bottom ink 16.6–16.8 pt), and a **CJK-name export** whose footer page label prints flush (post-D5 right ink 35.76–36.24 pt).
- **Pen-writability** of the dotted write-in baselines (dash `[1 2]`, 0.7 pt K) on Size/XP, Inspiration/Current HP/Temp HP, Conditions/Concentration, and the page-2 physical-description/treasure/attunement lines.
- **Headed Chrome, Firefox and a system PDF viewer**, each including a CJK-name export.
- **Accessibility limit:** the export is not a tagged PDF (unchanged from 1.6.0/1.5); the web sheet remains the accessible surface; G50 grey small print is lower-contrast by signed design (§2.5/§9).

## Honest gaps

- Did not re-run the full gate, `e2e` ×3, Docker, the restore drill or the 1.6.0-volume upgrade (recorded green in the G7.1 evidence list); this reviewer's independent check is the fresh-render byte-identity plus the scans above.
- Host-renderer legs (real paper, headed browsers, system viewer) are impossible in this environment — listed above for the owner.
- Did not re-inspect `docs/sample/` official forms pixel-by-pixel this round; check 5 applies the signed round-2 criteria to the built output. The facts-only stance on the sample forms is maintained.

## Verdict

**SIGNED** — the built result at `a30d824` conforms to the amended spec and the C0.2 §3 boundary. No findings. The owner acceptances listed above are recorded for the G7.1 certification and remain open for the owner to close or accept in writing before tag.

— Legal Compliance Checker, 2026-12-21
