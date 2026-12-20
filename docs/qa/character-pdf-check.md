# Character PDF print and accessibility check (task C5.4)

| | |
|---|---|
| Task | C5.4 in [PROJECT.md §6c](../PROJECT.md); [1.5 plan §4 wave 8](../plans/1.5.md); the layout contract is [docs/design/character-sheet-pdf.md](../design/character-sheet-pdf.md) (§12–§13: the C0.2 sign-off items and the deviations table) |
| Date | 2026-12-16, on the wave-8 tree (C5.2 renderer, C5.3 route) |
| Owner / QA | Accessibility Auditor (task owner) · executed by the Frontend Developer / QA Automator in this environment |
| Method | Live exports against the bundled server (`apps/server/dist/main.mjs`, a throwaway data folder) with real 5etools content, then host-tool checks (poppler: `pdfinfo`, `pdffonts`, `pdftotext`, `pdftoppm`) plus the browser-side contract already pinned in `e2e/characters-sheet.spec.ts` (the PDF popover's dynamic page list and the download headers) |
| Status | Checked in this environment, with the environment limits named in §4 — three legs of the plan's check list (Firefox/pdf.js, a system viewer, real paper) need the owner's machine or a person; they are **not** checked off here |

**D21 note (added 2026-12-20, P2.1):** the layout contract [character-sheet-pdf.md](../design/character-sheet-pdf.md) was revised in place for release 1.6 — **the §-references in this document (§2, §5, §9, §12–§13) describe the 1.5 layout**, preserved in git history. The 1.6 re-check is task P4.2 of [plans/1.6.md](../plans/1.6.md), which re-runs this method against the revised grid and updates this document (or files a 1.6 sibling).

## 1. What was exported

Two legal level-1 characters (identifiers only, no rules text): a 2014 Wizard with spells and a 2024 Fighter, each through `GET .../pages/:pid/sheet.pdf` in **both paper sizes**:

| Export | Pages | Media box | Size |
|---|---|---|---|
| 2014 Wizard, `size=a4` | 3 (core, story, spellcasting) | 595.28 × 841.89 pt (A4) | 33 KB |
| 2014 Wizard, `size=letter` | 3 | 612 × 792 pt (US Letter) | 33 KB |
| 2024 Fighter, `size=a4` | 2 | 595.28 × 841.89 pt (A4) | 30 KB |
| 2024 Fighter, `size=letter` | 2 | 612 × 792 pt (US Letter) | 30 KB |

Page counts follow the layout rules (§5: the spellcasting page exists only when the character casts); both sizes are well under the 1 MB budget; both are unencrypted pdf-lib output.

## 2. Checks that passed

- **Download contract (C5.3):** `content-type: application/pdf`, `content-disposition: attachment` with an ASCII-safe file name plus the `filename*=UTF-8''` form for the real title, `cache-control: no-store`, `x-content-type-options: nosniff`. Each export writes its `character.sheet_exported` audit line (seen in the server log, one per request).
- **Byte determinism:** the same character exported twice in separate requests is **byte-identical** (`cmp` clean), for both a 2014 and a 2024 sheet — the fixed PDF epoch of C5.2 holds on the real route, not only in the unit tests.
- **Geometry (§2, §13):** the point grid lands on the right media box per size option; every page of all four exports renders through `pdftoppm` with no parser errors and with real ink (1.2–3.6 % dark pixels per page — not blank, not overprinted).
- **Text layer:** `pdftotext` extracts the fixed labels in order on every page (name block, classes & level, ability boxes with modifiers, saving throws, skills with proficiency numbers, passive scores, the per-ruleset pages). The D14 play-tracking area prints on page 1 with **blank values** and its labels present (death saves, conditions, exhaustion, concentration) — the C0.6 rule that a PDF is a snapshot for the table, not a live tracker.
- **Attribution footer (C0.2 §9):** the three-line footer appears on **every** page of every export, exactly the fixed wording recorded in C0.2.
- **Fonts (C0.2 §4, §8):** `pdffonts` shows only Source Sans 3 (Semibold + Regular), **embedded**, Identity-H CID, unicode-mapped, subset off — the OFL notices in `THIRD_PARTY_NOTICES.md` cover exactly these.
- **Black-and-white print (§9):** the renderer emits black-on-white only; the rendered pages carry no colour to lose on a mono printer.
- **The deviations table (§13):** nothing outside it was observed in the extracts; the accepted deviations (stat boxes at y 16, left-aligned death-save group labels, 16 pt continuation pitch, 5-circle pact cap) are expected on paper and were not counted as failures.

## 3. Accessibility limit (the C7.2 note, stated here)

The export is **not a tagged PDF** — pdf-lib produces no tags without work none of the C5.1 candidates offered (C5.1 §11). The text layer is real, selectable text in the embedded fonts, so screen readers can read the extraction; but reading order and table semantics are not marked up. The **web sheet is the accessible surface** (axe-checked in `e2e/characters-a11y.spec.ts`); the README states this limit in C7.2, and this document is the QA record behind that sentence.

## 4. What this environment could not check (the honest gaps)

| Planned leg | Why not here | What would settle it |
|---|---|---|
| Firefox (pdf.js) rendering | no Firefox/pdf.js in this environment (Playwright's system-Chrome setup only) | open the same four exports in Firefox on the owner's machine |
| A system PDF viewer | no GUI viewers installed | open the exports in the host's viewer (Evince/Preview) |
| Real paper | no printer | print one A4 and one Letter export on paper; check the footer legibility at the 8 pt size and that nothing clips at the physical margin |
| Headed Chrome preview | headless Chrome does not render the PDF viewer; the e2e suite covers the route and download UI, not the in-browser preview | open `file://…sheet.pdf` in desktop Chrome |

**Closed by the owner, 2026-12-16:** the regenerated sample exports (the same two characters in both paper sizes) were viewed and printed on the owner's machine — "PDFs look fine." The task is ticked. The owner also commissioned a layout revision as a separate minor version (see docs/plans/ for the release that carries it).

## 5. Artifacts

Per the data rule (§4), no screenshots or rendered pages are kept in the repository. The exports above were throwaway (a temp data folder, deleted after the check); this document records the checks and the numbers only.
