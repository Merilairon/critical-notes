# Character PDF print and accessibility re-check — release 1.6 (task P4.2)

| | |
|---|---|
| Task | P4.2 in [plans/1.6.md](../plans/1.6.md) §4 — re-runs the C5.4 method ([character-pdf-check.md](character-pdf-check.md)) against the revised grid ([design/character-sheet-pdf.md](../design/character-sheet-pdf.md)); the D21 note in the 1.5 record points here |
| Date | 2026-12-20, on the P3.1 tree plus the P4.1 defect-round fixes (`493a608`) |
| Owner / QA | Accessibility Auditor (task owner) · QA: Evidence Collector (roles played in-session) |
| Method | The P4.1 render matrix (19 exports of the C1.4 golden fixtures, both rulesets × both paper sizes × both `descriptions` modes + stress cases — [character-pdf-evidence-1.6.md](character-pdf-evidence-1.6.md)) plus host-tool checks (poppler `pdfinfo`/`pdffonts`/`pdftotext`/`pdffonts`, pypdf, PIL ink scans). The route/download contract is inherited unchanged and is re-run at G6.1/G6.2; the e2e PDF legs mock the route |
| Status | Host-tool legs checked in this environment; the browser/viewer/paper legs need the owner's machine — **not** checked off here (§4) |

## 1. Checks that passed (this environment)

- **Geometry and media boxes:** A4 exports are 595.28 × 841.89 pt, US Letter 612 × 792 pt (`pdfinfo`);
  page counts follow the layout rules (non-caster 2 pages, caster 3, stress 4–5 with continuations).
- **Document title and language:** title "`<name>` — character sheet", catalog `/Lang` = **en-GB**
  (pypdf) on both rulesets and both sizes — unchanged from 1.5.
- **Selectable text:** `pdftotext` extracts the full fixed label set of the new grid on both
  rulesets and both sizes (P4.1 record) — a real text layer in the embedded fonts.
- **Minimum text size vs the new type scale:** a scan of every `Tf` operand in the content streams
  shows sizes **6.5 / 7 / 8 / 8.5 / 9 / 9.5 / 10 / 12 / 13 / 20 pt** — nothing below the §3 floor
  (6.5 pt small print, unchanged from 1.5); the new elements sit inside the scale (7 pt box labels,
  8 pt group headers, 8.5 pt row names, 10 pt totals).
- **Black-and-white legibility:** the renderer emits black-on-white only (K ink for text, G50/G25
  for secondary marks — the same tokens as 1.5); the grayscale rasterisations carry no colour to
  lose on a mono printer, and the 6.5 pt G50 combined-pool note remains legible in the zoomed
  raster. Ink coverage 0.26–6.21 % dark per page (P4.1) — nothing blank, nothing overprinted.
- **Physical margins (ink bounding boxes, 80 DPI rasters):** left/right 36.9 pt (A4) and 45–46 pt
  (Letter), top 36 pt on every page of the matrix. **Bottom ink margin 9.9 pt** — that is the
  frozen footer's last line (§9); the footer geometry lives in `layout.ts`/`render.ts`, byte-unchanged
  since v1.5.3, and the owner's 1.5 real-paper leg passed it. The 1.6 real-paper leg (§4) re-checks
  it on paper.
- **Fonts:** only the embedded OFL faces (P4.1 record); the poppler "Embedded font file may be
  invalid" warnings are pre-existing (embedding code untouched since v1.5.3).
- **Byte determinism:** separate renders byte-identical (P4.1 record).

## 2. Accessibility limit (unchanged, stated plainly)

The export is **not a tagged PDF** (`pdfinfo`: `Tagged: no`) — pdf-lib produces no tags (C5.1 §11).
The text layer is real and selectable, but reading order and table semantics are not marked up.
The **web sheet remains the accessible surface** (axe-checked in `e2e/characters-a11y.spec.ts`).
The README's character-PDF paragraph was re-read against the revised layout: every statement
(paper sizes, up to three content pages, blank tracking fields, embedded OFL fonts, attribution
footer, not tagged) still holds, so **no README wording change is needed** from this task.

## 3. Known rendering-verification gap carried from P4.1

CJK names rasterise as notdef boxes in **poppler** but render correctly in **Ghostscript**; the
embedding code and font files are unchanged since v1.5.3 (pre-existing, not a 1.6 regression) and
the §8 text-layer contract holds. The Chrome/pdf.js leg below should include a CJK-name export.

## 4. What this environment could not check (the honest gaps — owner's machine)

| Planned leg | Why not here | What would settle it |
|---|---|---|
| Firefox (pdf.js) rendering | no Firefox/pdf.js in this environment | open the same exports in Firefox on the owner's machine |
| Headed Chrome preview (incl. a CJK-name export, §3) | no Chrome/Chromium here; headless Chrome does not render the PDF viewer | open `file://…sheet.pdf` in desktop Chrome |
| A system PDF viewer | no GUI viewers installed | open the exports in the host's viewer (Evince/Preview) |
| Real paper | no printer | print one A4 and one Letter export; check the footer legibility at 6.5–8 pt, the 9.9 pt bottom ink margin (§1), and that nothing clips at the physical margin; check the write-in rows (ID-7/ID-8, PD-1/TR-1/AT-3) are writable with a pen |

The owner closes these legs or accepts the gap in writing, as with the 1.5 record (§4 there).

**Review set generated 2026-12-20 (G6.2, at the owner's request):** 14 PDFs rendered from the certified tree `83499a4` into `/home/baetensjan/cn-1.6-pdf-review/` (outside the repository, per the data rule) with a `REVIEW-README.txt` checklist — both rulesets × both sizes × both descriptions modes, the stress40 continuations in both modes and both layouts, the 80-char name, the pact multiclass on Letter, and the CJK-name export for the Chrome leg. Byte sizes match the P4.1 certified evidence exactly (determinism). The legs above await the owner's report; the push and the `v1.6.0` tag wait for the owner's go-ahead after this review.

## 5. Artifacts

Per the data rule, no screenshots or rendered pages are kept in the repository; the exports and
images were throwaway (`/tmp/cn-p41/`, session only). This document and
[character-pdf-evidence-1.6.md](character-pdf-evidence-1.6.md) record the checks and numbers only.
