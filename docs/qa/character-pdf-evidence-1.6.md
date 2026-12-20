# Character-sheet PDF — release 1.6 golden-image evidence (P4.1)

| | |
|---|---|
| Task | P4.1 (plans/1.6.md §4) — golden-image evidence re-done against the re-specified grid ([design/character-sheet-pdf.md](../design/character-sheet-pdf.md)) |
| Owner / QA | Evidence Collector · QA: Game Designer (roles played in-session, 2026-12-20) |
| Depends on | P3.1 (committed `5b66f0f`) plus the P4.1 defect-round fixes (this record's commit) |
| Data rule | Golden characters are the C1.4 fixtures (`apps/server/test/fixtures/pdf-sheets.ts`) — choices and numbers only, no rules text. **All PDFs and images stay out of the repository** (rendered to `/tmp/cn-p41/` in-session; only the numbers and verdicts below are committed) |

## Render matrix (19 renders + 3 determinism re-renders)

Both rulesets × both paper sizes × both `descriptions` modes for the core golden pair, plus the
stress cases. Page counts match the plan; every file is far under the 1 MB budget (C0.4 §7).

| Fixture | Size | Mode | Pages | Bytes | Warnings |
|---|---|---|---|---|---|
| simple2014 (non-caster) | A4 / Letter | on / off | 2 | 32 227 / 31 897 | 0 |
| simple2024 (caster) | A4 / Letter | on / off | 3 | 35 881 / 35 532 | 0 |
| stress40 (40 features) | A4 | on / off | 5 / 4 | 43 986 / 40 059 | 0 |
| stress40 | Letter | on / off | 5 / 4 | 43 585 / 39 639 | 0 |
| longName2024 (80-char name) | Letter | on / off | 2 | 31 358 | 0 |
| pactMulticlass2024 (pact caster) | Letter | on / off | 3 | 35 511 | 0 |
| longClassLine2014 (truncated identity) | Letter | on / off | 3 | 33 596 | 0 |
| cjkAndUncovered2014 (coverage fallback) | Letter | off | 2 | 75 514 | 2 (the two drawn placeholder rectangles, §8.4 — expected) |

Byte determinism re-verified on real output: separate renders of simple2014 (Letter, on),
simple2024 (A4, off) and stress40 (Letter, on) are **byte-identical** (C5.2 §11).

## Host-tool contract checks (poppler 26.12.0, `env -u LD_LIBRARY_PATH`)

- **`pdffonts`:** only Source Sans 3 Semibold + Regular (CID TrueType, Identity-H, embedded,
  unicode-mapped); the CJK case adds Noto Sans SC Regular (CID Type 0C, embedded) — only the
  embedded OFL faces, as C0.2 §4 requires. Poppler emits "Embedded font file may be invalid"
  warnings for the subsets; the embedding code (`fonts.ts`) and font files are byte-unchanged
  since v1.5.3, so the warnings are pre-existing, and the Latin subsets rasterise correctly
  regardless.
- **`pdftotext`:** every fixed label of the new grid present on page 1 of both rulesets (identity
  incl. SIZE / EXPERIENCE POINTS; ABILITY SCORES + SAVING THROWS + PASSIVE SCORES + SKILLS on 2014;
  the six group headers + Save rows + passive strip on 2024; the combat row incl. INSPIRATION /
  HEROIC INSPIRATION; ATTACKS with BONUS / DC; the tracking band; proficiencies, equipment,
  features; the footer), in vertical section order. Page 2 carries PHYSICAL DESCRIPTION with
  AGE/HEIGHT/WEIGHT/EYES/SKIN/HAIR, TREASURE, ATTUNEMENT and EXTRA FEATURES on both rulesets and
  both sizes. One extraction artifact: pdftotext's geometric reading order merges the DEATH SAVES
  label with the snapshot note's tail ("DEATHare" / "SAVES") — the label is present in the text
  layer (the draw-order extractor in the unit tests reads it cleanly); the band geometry is
  unchanged from 1.5.
- **`pdftoppm`:** every page of the matrix rasterises with no parser errors and real ink
  (0.26–6.21 % dark pixels per page; page 1 now 4.0–4.4 % vs 1.5's 1.2–3.6 % — the new boxes and
  hairlines add ink; nothing blank, nothing overprinted).

## Visual inspection (images in `/tmp/cn-p41/`, not committed)

Page 1 of both rulesets on Letter and A4 (list layout and grouped layout), page 2 of both rulesets
(the §5.1 write-in row), the stress cases (overflow marker + continuation pages, descriptions-on
continuation, 80-char name wrap, truncated identity and hit-dice ellipses with the by-hand
marker), the pact-multiclass page 3, and the CJK case. Verdicts on the re-specified grid:

- Identity band with the ID-7/ID-8 write-in boxes: PASS (labels inside borders, hairlines per §4.1).
- Stats row, both layouts: PASS — list layout boxes/rows/legend per §4.2a; grouped layout headers,
  save rows with markers at x + 8, skill rows, passive strip per §4.2b; worst-case WIS/INT groups
  fit their 124 pt row with honest whitespace in shorter groups.
- Combat row incl. CB-5: PASS — INSPIRATION (2014) and HEROIC INSPIRATION (2024, one line at
  63.78 pt in the 64 pt box) with the write-in square centred beneath the label.
- Attacks with the BONUS / DC column: PASS.
- Page-2 write-in row (PD-1 two columns, TR-1 four lines, AT-3 three lines) and EF-1 at h 118: PASS.
- Overflow ladder and continuation pages (marker inside the box, CONTINUED header, continued
  section headings, footer on every page): PASS.
- D14 tracking band blank with its note; footer on every page with the page label: PASS.

## Defect round 1 (filed back to P3.1, fixed, re-verified PASS)

The evidence found three **pre-existing** code-vs-spec deviations in inherited regions (all
byte-identical code since v1.5.3; none caused by the 1.6 revision). All three fixed in `plan.ts`
to the signed grid, full gate green, evidence re-rendered and re-inspected:

1. **DEATH SAVES label overprinted the snapshot note's second line** on every page 1 — the label
   baseline was `at + 30` (y 496) against §4.5's label box y 494–502 (baseline at its bottom).
   Fixed to `at + 36`; zoomed re-inspection shows the label clear of the note and centred with
   its circles/squares. Recorded in the spec's §14.1.
2. **Continuation feature rows read "Lv 4Bonus…"** (no gap between the level tag and the name;
   page 1 uses a 4 pt advance). Fixed with a trailing space in the tag run; the text layer now
   extracts "Lv 4 Bonus…" and the gap renders. Recorded in §14.1.
3. **The combined-multiclass note overprinted the 8TH/9TH column heads** on page 3 — §6 SL-1
   places the note with the heading; the code drew it on the column-head row. Fixed to the
   heading baseline; zoomed re-inspection PASS. Recorded in §14.1.

## Known rendering-verification gap (pre-existing, flagged for P4.2 and the owner)

The CJK fixture's name rasterises as notdef boxes in **poppler** (pdftoppm) while the text layer
is correct and **Ghostscript renders the glyphs properly** (龍裔法師·稻妻の雷). The embedding code
and font files are unchanged since v1.5.3, so this is a poppler/CFF-subset limitation, not a 1.6
regression; the §8 no-tofu contract (text layer + coverage scan + drawn placeholders for
uncovered points) holds. P4.2's Chrome leg should include a CJK-name export to confirm pdf.js
renders it; the owner's real-viewer legs stay open as before.

## Done when

Every render PASS after defect round 1 (max 3 tries — one used). Evidence numbers above; images
in the session scratch area only, per the data rule.
