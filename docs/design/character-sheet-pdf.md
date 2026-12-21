# Character sheet PDF layout (Task C0.6)

| | |
|---|---|
| Task | C0.6 in [PROJECT.md §6c](../PROJECT.md); [1.5 plan §4 wave 2](../plans/1.5.md); **revised in place by P2.1 (release 1.6)** — [plans/1.6.md](../plans/1.6.md), owner decision D21; **amended by S1 (release 1.6.1)** — [plans/1.6.1.md](../plans/1.6.1.md), owner decision D35 |
| Date | 2026-12-17 (1.5); **revised 2026-12-20 (P2.1)**; **S1 amendment 2026-12-20 (1.6.1)**; inputs: [character-sheet.md](character-sheet.md) (C0.4), [character-rules.md](character-rules.md) (C0.3), [pdf-engine-spike.md](../qa/pdf-engine-spike.md) (C5.1), [character-sheet.md (legal)](../legal/character-sheet.md) (C0.2), [character-sheet-pdf-1.6.md](character-sheet-pdf-1.6.md) (the 1.6 direction), [character-sheet-pdf-1.6.1-design-approval.md](../legal/character-sheet-pdf-1.6.1-design-approval.md) (the D35 approved design + provenance) |
| Owner / QA | UI Designer / Legal Compliance Checker, Game Designer (1.5 and 1.6 alike) |
| Status | **Revision 1.6 (P2.1, 2026-12-20) — this document now specifies the 1.6 layout; the 1.5 text is in git history (D21).** Implements owner decisions D16–D22 + D33/D34 (PROJECT.md §8): two stats-row layouts behind `ruleset.features.groupedStats` (D16); Size and Experience-points blank write-in boxes (D17 as amended by D33); the page-2 physical-description band and treasure/attunement write-in areas (D18/D19); `terminology.inspiration` (D20); the combined Bonus / DC attacks column (direction L5); rest state stays printed blank (D34). Direction accepted at P1.1 and signed at P1.2 ([review note](../legal/character-sheet-pdf-1.6-direction-review.md)); this spec's legal re-sign and Game Designer check are recorded in §12 and §15. The 1.5 record is preserved: QA pass 1 applied 2026-12-17 (legal sign-off granted — the §9 footer wording is frozen); D8–D12 decided at C0.7 (2026-12-16): D10 confirms pdf-lib; D12 — **PDF descriptions default ON** (§1, §7.5). The C5.2/C5.3 contracts are inherited unchanged (§1, §9, §11). **Amended 2026-12-20 by S1 (release 1.6.1, owner decision D35):** §16 specifies the owner-approved original "masthead-and-rule" styling idiom (design signed by the Legal Compliance Checker, round 2 — [review record](../legal/character-sheet-pdf-1.6.1-design-review.md); spec in round-5 re-review after the round-4 rework, see §16.10). **Superseded where they conflict (identical list in §16.1):** §0 D1 in part (W = 520 pt both sizes → CW = pageWidth − 72, margins 36 pt both), D2 in part (6-column grid/spans → CW-fraction derivations), D3 in part (no-fill rule → zebra 0.94 grey and inverted K fills; G25 dropped); §2.1 in part (side margins, content width — page boxes/heights/T/F invariant); §2.2 (coordinate system → page-absolute top-down), §2.3, §2.4 (→ one identical vertical rhythm both sizes); §2.5 in part (no-fill rule, G25 usage); **§3.2 in part** (display sizes — the idiom's own scale tabulated in §16.3; box labels 7 pt and small print 6.5 pt conform to §3.2, 6.5 pt remains the smallest text on any page; §7.1 floors re-mapped per §16.3); the §4–§7 box geometry (capacities, inventory, order unchanged); the §9 footer geometry (rule line dropped — wording, every-page presence and the right-aligned page label invariant). **Invariant:** §1, §2.1 page boxes/heights/T/F, §3.1 font families and §3.3 markers, §7.1/§7.3 in principle (re-mapped per §16.3/§16.7), §7.4, §7.5, §8, §9 footer wording, §10, §11, and the content contract (payload, section inventory, section order, capacities). |
| Format | Follows [tracker-ui.md](tracker-ui.md) (decisions table, box inventory) and [phone-layout.md](phone-layout.md) (decision-table style) |

This document is the complete layout specification of the exported character-sheet PDF. It is an
**original design that follows the familiar arrangement** — abilities, skills, saves, combat numbers,
features, spells — in our own boxes, proportions, wording and typography. Nothing is copied from the
official WotC form: no art, no logos, no licensed fonts, no decorative frames, no distinctive wording
([C0.2 §3](../legal/character-sheet.md)). All dimensions are in **PostScript points (pt)**, all text is
black-and-white print-safe, and every box's coordinates are given so C5.2 can implement the grid without
further design work.

**Revision 1.6 (P2.1, 2026-12-20):** §4–§6 carry the revised grids; every new or changed box is marked with its owner decision, and §15 records the per-box provenance the P1.2 legal review requires. Everything not marked as revised is the 1.5 specification, unchanged.

## 0. Decisions in one page

| # | Decision | Why |
|---|---|---|
| D1 | **One content box for both paper sizes.** Content width W = 520 pt on A4 and US Letter; only the margins differ (A4 37.64 pt, Letter 46.00 pt side margins). **US Letter is the vertical envelope** (content height 722 pt); A4's extra 49.89 pt goes into the page's flex gaps by formula (§2.4). | One set of x/w coordinates; C5.2 implements the grid once, `options.size` only changes the page box, margins and gaps. |
| D2 | **A 6-column grid**: column width 80 pt, gutter 8 pt; spans 168 / 256 / 344 / 432 / 520. Origin at the content top-left, y grows downward; `pdfY = pageHeight − 36 − y`. | Whole-point arithmetic. The named section boxes sit on the column grid; the identity band, combat row and play-tracking band sit on the 8 pt gutter rhythm — their internal boxes sum to 520 pt exactly (§4.1, §4.3, §4.5), not to column spans. |
| D3 | **Plain boxes, three inks.** Box borders 0.75 pt black; fill-in hairlines 0.5 pt G50; table separators 0.5 pt G25. All character text 100 % black; the only grey text is structural: the attribution footer and the labels of empty slot columns (§2.5, §6). No art, no ornament, no second colour. | C0.2 §3 "plain black-and-white print-oriented design"; no dependence on colour or greys for meaning. |
| D4 | **Fonts:** Source Sans 3 static Regular + Semibold (SIL OFL 1.1), Noto Sans SC static Regular (SIL OFL 1.1) as the CJK fallback; subset per render; no italic face. | C5.1 measured both static TTFs; the variable-font/Thin-instance hazard is avoided. Notices in `THIRD_PARTY_NOTICES.md` (C5.2). |
| D5 | **Play tracking prints blank** (D14: death saves, conditions, exhaustion, concentration), and so do HP current/temp and inspiration — the tracker owns them. The tracking band carries the printed note that the PDF is a snapshot for the table. | PROJECT §6c C0.6; C0.4 §2 (field ownership); pages are handed out at the table and pencilled in. |
| D6 | **Page 3 (spellcasting) exists only when the character has any spells or slots** — class casting, pact magic, or feat/species-granted spells. A pure non-caster exports a 2-page PDF (+ any continuation pages). Known vs prepared is a payload label, never a layout branch. | No page of empty spell tables; the difference is data (C0.3 §7.2), not layout code. |
| D7 | **Overflow: shrink to a type floor, then continue on page 4+.** One continuation layout, sections in a fixed order, each headed "… (continued)", footer on every page. | Bounded, deterministic, and honest: nothing is silently cut (§7). |
| D8 | **Font coverage fallback per glyph run:** Source Sans 3 → Noto Sans SC → visible U+FFFD replacement (or a drawn rectangle) plus a render-log entry, and a build-time glyph gate over the fixed label set (§8). **No character may render as tofu or be silently dropped** — the C5.1 notdef hazard is closed by an explicit scan, not by the absence of errors. | C5.1 §5 proved both JS engines silently draw notdef boxes; C5.1 verified only Latin accents and punctuation, not the marker glyphs. |
| D9 | **The C0.2 attribution footer prints on every page**, 6.5 pt, in the bottom 34 pt band, with a right-aligned page label. | C0.2 §7: pages are printed and handed out separately. |
| D10 | **Determinism and budget:** creation and modification dates fixed to a constant; byte-identical output for the same payload; under 1 MB for the 40-feature stress case. | C5.1 §6; C0.4 §7. |
| D11 | **No edition string in the layout.** Ruleset differences arrive as `ruleset.terminology` / `ruleset.features` keys and as payload values (§10). The PDF folder is outside the lint guard's ignores and keeps the guard green. | PROJECT §4 lint rule; C0.4 §1. |

### 0.1 Revision decisions (1.6, P2.1 — keyed by owner decision, PROJECT.md §8)

| Owner decision | Revision | Why |
|---|---|---|
| **D16** (stats row) | **Two stats-row layouts behind one flag** (§4.2): 2014 keeps the 18-row skills list + separate saves box, re-proportioned into the shared slot; 2024 groups each ability's save and skills under its ability box. `ruleset.features.groupedStats` selects; the page stack is identical either way | Owner D16 (2026-12-20): per-ruleset familiarity; one page stack, flag-switched internals |
| **D17 as amended by D33** (identity) | **Identity band grows to h 104** with a full-width write-in row: Size and Experience points as blank write-in boxes (§4.1, ID-7/ID-8) — always printed, payload-independent | Owner D33 (2026-12-20): the payload carries neither value, so the boxes are blank write-in lines like D18/D19 — no derived fields, no `SHEET_VERSION` question |
| **D18 / D19** (page 2) | **Page 2 gains a write-in row** (§5.1): the physical-description band (six labelled hairlines) plus treasure and attunement write-in areas; EF-1 moves down and shrinks | Owner D18/D19: blank lines need no payload; the samples show players expect these areas |
| **L5** (attacks, direction) | **Attacks gain a combined Bonus / DC column** (§4.4): the payload's free-text bonus string prints as given | Direction L5; no schema change in 1.6 |
| **D20** (inspiration label) | **The CB-5 label is ruleset data** (§4.3, §10): `terminology.inspiration` ('Inspiration' / 'Heroic Inspiration'), wrapping inside the box by pure text fitting | Owner D20; no edition string in the PDF folder |
| **D34** (rest state) | **No layout change**: rest state stays printed blank under the inherited D14 contract (§4.5) | Owner D34 (2026-12-20): the revision re-arranges only |

## 1. Input contract (what the renderer may read)

The renderer is `renderSheetPdf(sheet, options)` in `apps/server/src/pdf/` (C0.4 §7) and reads **only the
structured sheet payload** (the stored `build` + `derived` snapshot, §2–§3 of C0.4), with the player
projection already applied (`gm_notes` never reaches the PDF). `options` is:

| Option | Values | Effect |
|---|---|---|
| `size` | `a4` \| `letter` | Page box, margins, flex gaps (§2). Nothing else. |
| `descriptions` | `on` (**default**, decided D12, 2026-12-16) \| `off` | On (the default): descriptions print in continuation sections per §7.5, never in page-1/2/3 boxes. Off: names-only — the opt-out variant. |
| `pages` | `all` (default) \| `1` \| `1–2` \| `3` | Which content pages render (C0.5's "which pages" PDF-button option, tasked to this options contract). The range is **clamped server-side** to the pages the payload dictates (e.g. a non-caster has no page 3, §6). A clamped-**empty** range (e.g. `3` on a character with no spellcasting of any kind) returns **`PdfPagesRangeError`** — never an empty or padded PDF. The footer prints on every rendered page (§9) and the page label counts the rendered subset (N of M) |

The owner decided D8–D12 at C0.7 on 2026-12-16 ([PROJECT.md §8](../PROJECT.md)): D10 confirms the
pdf-lib engine this document already assumes, and D12 keeps the brief's position (campaign sources,
original layout, accepted footer wording, OFL fonts) **with one change from the recommendation — PDF
descriptions default ON**; names-only is what the option turns OFF to.

Everything on the sheet is either a payload value (chosen names, typed free text), a derived number
(C0.3 §13 — computed by the engine, never typed), or a label from the fixed label set of §3.4 and §10.
The renderer adds nothing it was not given.

## 2. Page grid

### 2.1 Page constants

| Constant | A4 | US Letter |
|---|---|---|
| Page box | 595.28 × 841.89 pt | 612 × 792 pt |
| Side margins (left = right) | 37.64 pt | 46.00 pt |
| Top margin T | 36 pt | 36 pt |
| Footer band F (bottom) | 34 pt | 34 pt |
| **Content width W** | **520 pt** | **520 pt** |
| **Content height H** | **771.89 pt** | **722 pt** |

All box content sits inside ≥ 36 pt (0.5 in) margins. The footer band deliberately extends lower: its
lowest baseline is 10 pt above the page bottom (§9), still above the ~12.7 pt (0.18 in) unprintable
edge of common consumer printers — C5.4's print check verifies the footer on real hardware. All x/w
coordinates in this document are **relative to the content box top-left corner and identical for both
sizes**; only y placement differs by the flex-gap rule (§2.4).

### 2.2 Coordinate system

Origin (0, 0) = top-left of the content box. x grows right, **y grows downward**. The renderer converts
to PDF coordinates (origin bottom-left) with:

```
pdfX = leftMargin + x
pdfY = pageHeight − T − y
```

`pageHeight` is 841.89 (A4) or 792 (Letter). All box heights include their borders; borders are drawn
centred on the box edge.

### 2.3 Column grid

Six columns of 80 pt with 8 pt gutters. Column left edges: **0, 88, 176, 264, 352, 440**.

| Span (columns) | Width |
|---|---|
| 1 | 80 pt |
| 2 | 168 pt |
| 3 | 256 pt |
| 4 | 344 pt |
| 5 | 432 pt |
| 6 (full) | 520 pt |

### 2.4 Vertical layout and the A4 flex gaps

Each page is a **stack of full-width or multi-box rows** with a base inter-row gap of **8 pt**. The stack
heights below are given against **Letter (H = 722)**; Letter is the binding envelope. On **A4**, the extra
**Δ = 49.89 pt** is distributed **equally into that page's inter-row gaps**:

```
gap(A4) = 8 + Δ / n,  n = number of inter-row gaps on the page
```

Δ divides exactly: page 1 has 5 gaps (each becomes 17.978 pt), page 2 has **4** (20.47 pt — the 1.6 write-in row of §5.1 added one gap; 1.5 had 3 at 24.63 pt), page 3 has 2 (32.945 pt). Row heights never change; only the gaps grow, so a section's internal coordinates never
shift. Continuation pages absorb Δ into their body height (§7.3). The renderer walks each page's stack
in order and computes y cumulatively; the y values in §4–§6 are the Letter reference values.

### 2.5 Ink and structure tokens

| Token | Use |
|---|---|
| **K** (100 % black) | All text, all glyphs and markers, box borders (0.75 pt), the death-save circles/squares, proficiency dots, slot circles |
| **G50** (50 % grey) | Fill-in hairlines (0.5 pt), inner rules, the attribution footer text, labels of empty slot columns |
| **G25** (25 % grey) | Column separators inside the attacks and slot tables (**0.5 pt** stroke) |

No other value exists. Meaning is never carried by grey alone: every structural element is also a
line, a shape or a word. There is no fill, no artwork, no watermark, no decorative frame — boxes are
plain rectangles.

## 3. Fonts and type scale

### 3.1 Font families (embedded, OFL only)

| Role | Family / file | Licence |
|---|---|---|
| Body and labels | **Source Sans 3**, static TTFs, weights Regular (400) and Semibold (600) — the 3.052R release measured in C5.1 | SIL OFL 1.1 |
| CJK fallback | **Noto Sans SC**, static Regular weight (never the variable TTF — C5.1: the default instance embeds as Thin) | SIL OFL 1.1 |

Two static TTFs ship in the app (`apps/server/src/pdf/fonts/`), subset and embedded per render
(`embedFont(..., { subset: true })`); the CJK font is loaded and embedded only when a run needs it
(cache it — C5.1 measured ~50 ms / ~33 MB RSS per cold load of the full font). No italic face: emphasis
is weight, size and grey structure only. Notices go into `THIRD_PARTY_NOTICES.md` (C0.2 §6, C5.2).

### 3.2 Type scale

| Element | Font | Size pt | Leading pt |
|---|---|---|---|
| Character name (ID-1) | SS3 Regular | 20 (floor 10, §7.2) | 22 |
| Big numeric values (AC, initiative, speed, PB, ability scores) | SS3 Regular | 20 | — |
| Ability modifier | SS3 Regular | 13 | — |
| Class-triplet field values (DC, attack, ability) | SS3 Regular | 13 | — |
| Slot totals | SS3 Semibold | 12 | — |
| Save / skill / passive row totals | SS3 Semibold | 10 | — |
| Section and box headings | SS3 Semibold, caps, +0.4 tracking | 10 | 12 |
| Spell level headings | SS3 Semibold, caps | 9.5 | 14 |
| Body and free text | SS3 Regular | 9.5 (floor 7) | 12 |
| List rows (features, spells, equipment) | SS3 Regular | 9.5 (floor 7) | 11–13 |
| Attack rows | SS3 Regular | 9 (floor 9, §7.1) | 18 (row height; rows are single-line) |
| Row names (saves, skills, passive) | SS3 Regular | 8.5 | per row |
| Column heads, level tags, trait rows | SS3 Regular | 8 | — |
| Box labels | SS3 Semibold, caps | 7 | 8 |
| Small print: legend, overflow markers, snapshot note, slot notes | SS3 Regular | 6.5 | 8 |
| Footer attribution and page label | SS3 Regular / Semibold | 6.5 | 8 |

Base sizes: values and row names are ≥ 8 pt, box labels are 7 pt, and the shrink floor for text that
shrinks (§7.1) is 7 pt. 6.5 pt is the smallest text on any page and is used only for legal/structural
small print — the legend, overflow markers, the snapshot note, slot notes and the footer.

### 3.3 Markers (plain geometry, our own design)

| Marker | Meaning | Shape |
|---|---|---|
| Proficiency | Filled circle, d 4, black |
| Expertise | Filled circle d 3.5 inside a 6.5 pt ring, both black |
| Half proficiency | Circle d 5, left half filled |
| Overflow marker | A 4 pt filled vector triangle followed by "continued on page N" (SS3R 6.5) — the triangle is a drawn shape, not a text glyph |
| Death-save box | Circle (successes) / square 9 pt (failures), 0.75 pt black outline, **empty** |
| Exhaustion step | Square 9 pt, 0.75 pt outline, empty, numbered 1…N beneath at 6.5 pt (digits 0–9 only) |
| Slot circle | Circle d 9, 0.75 pt outline, empty (expended is pencilled at the table) |

A 6.5 pt legend under the skills box names the first three, drawn as the same vector shapes followed by
the words "proficient", "half", "expertise" — no dingbat or symbol glyphs anywhere (§8's glyph gate
covers the words; the shapes carry no font risk).

### 3.4 Label wording

Every label string is our own plain wording (listed in the box tables of §4–§6 and the ruleset table
§10). Game terms — ability names, skill names, "Armour class", "Hit dice", "Cantrips" — are rules
terminology, not the official form's wording; no slogan, tagline or distinctive instruction of the WotC
form appears anywhere. Labels are British spelling ("Armour class"), matching the app's copy.

## 4. Page 1 — the table sheet

Stack (Letter reference; gaps 8 pt, A4 per §2.4). **1.6 note:** the identity band grows +36 pt and the stats row shrinks −36 pt, so **every row from the combat row down keeps its exact 1.5 y value**:

| y | h | Row |
|---|---|---|
| 0 | 104 | Identity band — 1.6: + Size / Experience points write-in row (ID-7/ID-8, owner D33) |
| 112 | 260 | Stats row — two layouts behind `ruleset.features.groupedStats` (owner D16): 2014 list + separate saves · 2024 grouped (§4.2) |
| 380 | 78 | Combat row (unchanged position; CB-5 label is ruleset data per owner D20) |
| 466 | 104 | Attacks (left, combined Bonus / DC column per direction L5) · Play-tracking band (right) |
| 578 | 40 | Proficiencies & languages strip |
| 626 | 96 | Equipment (left) · Features & traits (right) |

### 4.1 Identity band (y 0, h 104 — 1.6: three rows, was h 68)

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| ID-1 Character name | 0 | 0 | 208 | 68 | SS3R | 20 | Label "CHARACTER NAME" (SS3SB 7 caps) at top; value centred; shrink rule §7.2 |
| ID-2 Classes & level | 216 | 0 | 176 | 32 | SS3R | 10 | e.g. "Fighter 5 (Champion)"; multiclass "Fighter 5 / Wizard 5"; subclass in brackets when chosen |
| ID-3 Player | 400 | 0 | 120 | 32 | SS3R | 10 | Player display name |
| ID-4 Species | 216 | 36 | 120 | 32 | SS3R | 10 | **Label = `ruleset.terminology.race`**, printed as given ('Race' on 2014, 'Species' on 2024 — §10); the value is the payload's display string — the merged "Elf (Drow)" on 2014, the species name on 2024 |
| ID-5 Background | 344 | 36 | 112 | 32 | SS3R | 10 | Background display name |
| ID-6 Alignment | 464 | 36 | 56 | 32 | SS3R | 10 | Alignment text |
| ID-7 Size | 0 | 72 | 256 | 32 | — | — | **Blank write-in (owner D17 as amended by D33):** label "SIZE" (SS3SB 7 caps) at top-left (x 6, y 76); one 0.5 pt G50 hairline at y 96 from x 6 to x 250. **Always printed empty** — the payload carries no size value (verified at v1.5.3); no ladder, no overflow |
| ID-8 Experience points | 264 | 72 | 256 | 32 | — | — | **Blank write-in (owner D17 as amended by D33):** label "EXPERIENCE POINTS" (SS3SB 7 caps) at top-left (x 270, y 76); one 0.5 pt G50 hairline at y 96 from x 270 to x 514. **Always printed empty** — the payload carries no XP value (verified at v1.5.3); no ladder, no overflow |

Rows 1–2 (y 0–68) are the unchanged 1.5 grid; row 3 (y 72–104) is the 1.6 full-width write-in row beneath them. Both new labels join the fixed label set (§3.4) and the glyph gate (§8).

**Identity overflow (ID-2…ID-6):** these fields overflow realistically — a multiclass string such as
"Fighter 5 (Champion) / Wizard 5 (Evocation)" (43 chars, ~195–215 pt at 10 pt) does not fit ID-2's
176 pt. All identity values follow the same ladder as the name (§7.2): shrink to an 8 pt floor, then
truncate with "…", with the full value printed in the full-values block on the first continuation page.

### 4.2 Stats row (y 112, h 260) — two layouts behind one flag (owner D16)

The slot is shared: **both layouts occupy y 112–372 (h 260)**; `ruleset.features.groupedStats` selects the internals (§10). Both real rulesets carry a definite value — 2014 `false`, 2024 `true` — asserted by a unit test like the SP-2/SP-3 invariant (§5). No edition string appears in the PDF folder; the flag is data.

**4.2a List layout (flag `false` — 2014): the 1.5 arrangement, re-proportioned into the shared slot.**

| Box | x | y | w | h | Content |
|---|---|---|---|---|---|
| ST-1 Ability scores | 0 | 112 | 168 | 260 | Heading "ABILITY SCORES" (SS3SB 10 caps, y 112–128). Six boxes 80 × 76 at x {0, 88}, y {132, 212, 292} (pitch 80): ability name (SS3SB 8 caps, centred, top), score (SS3R 20, centred), modifier (SS3R 13, centred, bottom). Box height tightened from the 1.5 84 pt to fit the shared slot; type sizes unchanged |
| ST-2 Saving throws | 176 | 112 | 168 | 164 | Heading "SAVING THROWS" y 112–128; six rows h 24 at y 130 (last ends 274): marker (§3.3) at x 184, save name (SS3R 8.5), total (SS3SB 10, right-aligned at x 336) |
| ST-3 Passive scores | 176 | 284 | 168 | 88 | Heading "PASSIVE SCORES" y 284–300; three rows h 22 at y 302 (Perception, Investigation, Insight): name SS3R 8.5, total SS3SB 10 right at x 336 |
| ST-4 Skills | 352 | 112 | 168 | 260 | Heading "SKILLS" y 112–128; eighteen rows h 12.5 at y 130 (last ends 355): marker at x 360, skill name (SS3R 8.5), total (SS3SB 10 right at x 512); legend line at y 357 (6.5 pt, ends 364). Row pitch tightened from the 1.5 15 pt; font sizes unchanged — legibility re-checked at P4.1/P4.2 |

**4.2b Grouped layout (flag `true` — 2024): each ability box carries its own save and skills.**

Six group boxes on the same 168 pt spans, in canonical ability order — two grid rows plus a passive strip:

| Box | x | y | w | h | Skills under the ability |
|---|---|---|---|---|---|
| GR-1 Strength | 0 | 112 | 168 | 96 | Athletics |
| GR-2 Dexterity | 176 | 112 | 168 | 96 | Acrobatics, Sleight of Hand, Stealth |
| GR-3 Constitution | 352 | 112 | 168 | 96 | none |
| GR-4 Intelligence | 0 | 216 | 168 | 124 | Arcana, History, Investigation, Nature, Religion |
| GR-5 Wisdom | 176 | 216 | 168 | 124 | Animal Handling, Insight, Medicine, Perception, Survival |
| GR-6 Charisma | 352 | 216 | 168 | 124 | Deception, Intimidation, Performance, Persuasion |
| PS-1…PS-3 Passive strip | 0 / 176 / 352 | 348 | 168 | 24 | Three boxes: label (SS3SB 7 caps, left, vertically centred) + total (SS3SB 10, right at x + 162) — "PASSIVE PERCEPTION", "PASSIVE INVESTIGATION", "PASSIVE INSIGHT"; the same three passives as the 1.5 ST-3, values unchanged |

**Group anatomy (all GR boxes, w 168):** header h 34 — ability name (SS3SB 8 caps, centred, top 12 pt), then score (SS3R 20) and modifier (SS3R 13) centred on one baseline; a 0.5 pt G50 hairline under the header; one **save row** h 16 — marker (§3.3) at x + 8, label "Save" (SS3R 8.5) at x + 18, total (SS3SB 10) right-aligned at x + 160; then one **skill row** h 13 per governing skill — marker at x + 8, skill name (SS3R 8.5) at x + 18, total (SS3SB 10) right at x + 160. Content is top-aligned; boxes in a grid row share the row height, so shorter groups (Constitution) keep honest whitespace at the bottom. Content heights (header 34 + save 16 + n × 13 + 4 pad): STR 67, DEX 93, CON 54, INT 119, WIS 119, CHA 106 — each inside its row height (96 / 124) with slack.

**The governing-ability map is mechanics data, identical for both real rulesets** (the eighteen skills and their abilities are the same in 2014 and 2024): STR — Athletics; DEX — Acrobatics, Sleight of Hand, Stealth; CON — none; INT — Arcana, History, Investigation, Nature, Religion; WIS — Animal Handling, Insight, Medicine, Perception, Survival; CHA — Deception, Intimidation, Performance, Persuasion. P3.1 places the map beside the existing skill vocabulary in `view.ts` (`SKILL_ROWS`/`SKILL_NAMES` — label data, not an edition string; the lint guard stays green). The Game Designer verifies the map at P2.1 QA; P3.1 spot-checks it against the golden characters.

The new fixed strings of §4.2 ("Save", the "PASSIVE …" strip labels; ability and skill names reuse the existing vocabulary) join the fixed label set (§3.4) and the glyph gate (§8).

### 4.3 Combat row (y 380, h 78)

Seven boxes, label (SS3SB 7 caps) at top, value centred below:

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| CB-1 Armour class | 0 | 380 | 64 | 78 | SS3R | 20 | Derived AC (C0.3 §13: item AC derived; feature formulas print with their warning marker) |
| CB-2 Initiative | 72 | 380 | 64 | 78 | SS3R | 20 | Derived (Dex); feat bonuses carry their by-hand marker (C14-C4) |
| CB-3 Speed | 144 | 380 | 64 | 78 | SS3R | 20 | Feet, from the species data |
| CB-4 Proficiency bonus | 216 | 380 | 64 | 78 | SS3R | 20 | Derived from total level (C0.3 §6) |
| CB-5 Inspiration | 288 | 380 | 64 | 78 | — | — | Label = **`ruleset.terminology.inspiration`** (owner D20: 'Inspiration' on 2014, 'Heroic Inspiration' on 2024 — §10), SS3SB 7 caps, **wrapping to at most two lines within the box by pure text fitting** (never an edition branch); **blank** 12 pt square, 0.75 pt outline, centred in the space beneath the label — tracker-owned (C0.4 §2), printed blank. Both label values join the glyph gate (§8) |
| CB-6 Hit points | 360 | 380 | 96 | 78 | — | — | "Max N" (SS3SB 10, N = derived hpMax); two write-in lines beneath: "Current ____", "Temp ____" (labels SS3SB 7, lines 0.5 pt G50) — hpCurrent/hpTemp are tracker-owned, printed blank |
| CB-7 Hit dice | 464 | 380 | 56 | 78 | SS3R | 13 | The hit-dice pool, e.g. "3d8"; mixed pools "3d8 + 2d6" shrink to floor 9, then continue (§7) |

### 4.4 Attacks and the play-tracking band (y 466, h 104)

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| AT-1 Attacks | 0 | 466 | 344 | 104 | — | — | Heading "ATTACKS" y 466–482; column heads y 482 (SS3SB 7 caps): Name x 4 w 112, **Bonus / DC** x 120 w 56 (direction L5 — the combined column: the payload's free-text bonus string prints as given), Damage x 180 w 90, Notes x 274 w 66; four rows h 18 at y 494 (SS3R 9): weapon name, bonus/DC string, damage string, property/notes. Attacks are a view over the inventory (C0.4 §4). A fifth+ entry stops at the box edge with the overflow marker at y 566. **Game Designer finding (P2.1 QA, 2026-12-20):** save-based DCs do **not** ride in the bonus string today — `validate.ts` builds `derived.attacks` from equipment weapons only, so the string is always a signed weapon bonus ("+5"). Per L5's own fallback the column prints what the payload gives and **no schema change is made in 1.6**; the head wording stands so a future payload carrying a DC entry prints it |
| AT-2 Play state | 352 | 466 | 168 | 104 | — | — | See §4.5; everything in it prints **blank** |

### 4.5 Play-tracking band (AT-2) — D14 fields, printed blank

Internal layout, absolute y, inner padding 6 pt (content spans x 358–514). Row budget:
12 + 16 + 22 + 16 + 18 + 16 = 100 of the 104 pt box (4 pt slack at the bottom):

| Element | y | h | Placement and content |
|---|---|---|---|
| Heading | 466 | 12 | "AT THE TABLE" (SS3SB 10 caps), x 358 |
| Snapshot note | 478 | 16 | "Printed blank: this PDF is a snapshot for the table. Live values are on the web sheet." (SS3R 6.5, **2 lines at leading 8** over x 358–514, y 478–494) |
| Death saves | 494 | 22 | Label "DEATH SAVES" (SS3SB 7 caps) x 358, w 52, y 494–502. **Success:** three empty circles d 9 at x 414, 426, 438 (y 494–503), the word "Success" (SS3R 6.5) centred beneath at y 505–511. **Failure:** three empty squares 9 pt at x 458, 470, 482 (y 494–503), "Failure" centred beneath at y 505–511. All shapes 0.75 pt outline, empty |
| Conditions | 516 | 16 | Label "CONDITIONS" (SS3SB 7) x 358, y 516–524; blank fill-in line at y 527 from x 412 to x 514 (0.5 pt G50) |
| Exhaustion | 532 | 18 | Label "EXHAUSTION" (SS3SB 7) x 358, y 532–540; **N empty squares 9 pt** at x 412, step 10 (N = 10 ends at x 511), y 532–541, each numbered 1…N beneath its square at 6.5 pt (y 542–549). **N = `ruleset.character.exhaustionCap`** (§10) — 6 or 10; the PDF reads the number, it never maps the model |
| Concentration | 550 | 16 | Label "CONCENTRATION" (SS3SB 7) x 358, y 550–558; blank fill-in line at y 561 from x 424 to x 514 (0.5 pt G50) |

The band carries the **printed note** (row 2) verbatim: the PDF is a snapshot for the table, not a live
tracker; the live death saves, conditions, exhaustion level and concentration are on the web sheet
(C0.5's sheet view), and a pencilled sheet never writes back.

### 4.6 Proficiencies & languages (y 578, h 40)

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| PL-1 | 0 | 578 | 520 | 40 | SS3R | 8.5 | Heading "PROFICIENCIES & LANGUAGES" y 578–592 (SS3SB 10 caps); two wrapped lines y 592 (leading 11): armour categories, weapon categories, tools, languages, comma-separated, from the payload. Overflow continues per §7 |

### 4.7 Equipment and features (y 626, h 96)

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| EQ-1 Equipment | 0 | 626 | 168 | 96 | — | — | Heading "EQUIPMENT" y 626–642; six item rows at y 642 (SS3R 8.5, leading 10): name + qty from the inventory view; coins summary line at y 702 ("CP/SP/EP/GP/PP amounts"), overflow marker at y 712 |
| FT-1 Features & traits | 176 | 626 | 344 | 96 | — | — | Heading "FEATURES & TRAITS" y 626–642; seven rows at y 642 (leading 11): level tag "Lv 3" (SS3SB 8) + feature or feat name (SS3R 9.5) from the payload list, in payload order. Row 7 is replaced by the overflow marker when the list is longer (§7) |

## 5. Page 2 — the character

Stack (Letter). **1.6 note:** rows above y 500 are unchanged; the new write-in row takes y 500–596 and EF-1 moves down — page 2 now has **4 gaps** (§2.4):

| y | h | Row |
|---|---|---|
| 0 | 132 | Species traits · Origin feat · Weapon mastery |
| 140 | 188 | Background · Personality |
| 336 | 156 | Appearance · Allies |
| 500 | 96 | **1.6 write-in row (owner D18/D19):** Physical description · Treasure · Attunement — all blank write-in (§5.1) |
| 604 | 118 | Extra features (1.5: y 500, h 222 — moved down and shrunk; see §13) |

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| SP-1 Species traits | 0 | 0 | 256 (**520** when neither SP-2 nor SP-3 prints, i.e. 2014) | 132 | SS3R 9.5 | — | Heading = **`ruleset.terminology.race` upper-cased + " TRAITS"** — the terminology value *is* the heading ("RACE TRAITS" on 2014, "SPECIES TRAITS" on 2024), no remap (§10); trait **names** only — in both descriptions modes (§7.5), one per row, with size/speed/darkvision lines where the payload carries them |
| SP-2 Origin feat | 264 | 0 | 120 | 132 | SS3R 9.5 | — | **Present only when `ruleset.features.backgroundFeat` is set (2024).** Heading "ORIGIN FEAT"; feat name + source line (SS3R 8). When absent the box is not printed at all — absent, not empty (tracker-ui D2 rule) |
| SP-3 Weapon mastery | 392 | 0 | 128 | 132 | SS3R 8.5 | — | **Present only when `ruleset.features.weaponMastery` is set (2024).** Heading "WEAPON MASTERY"; rows "weapon — mastery", from the payload's mastery picks; unpicked ("choose by hand") slots print the payload's hand marker (C0.3 C-7) |

**Row-1 presence invariant and fill rule:** the two real rulesets carry `backgroundFeat` and
`weaponMastery` **both false (2014) or both true (2024)**; a unit test asserts this. The general fill
rule covers any hypothetical mixed case: the row fills left to right — SP-1 at w 256, then each
**present** box in order (x 264 w 120, x 392 w 128); SP-1 widens to 520 only when neither prints.
| BG-1 Background | 0 | 140 | 256 | 188 | SS3R 9.5 | — | Heading "BACKGROUND"; background name (SS3SB 10); when the payload carries background ability increases (2024), a line "Ability increases: +2 Wis, +1 Cha"; then the free-text background field, wrapped (shrink rule §7.1) |
| PS-1 Personality | 264 | 140 | 256 | 188 | SS3R 9.5 | — | Heading "PERSONALITY"; four labelled blocks, each a label (SS3SB 7 caps: TRAITS, IDEALS, BONDS, FLAWS) + wrapped free text |
| AP-1 Appearance | 0 | 336 | 256 | 156 | SS3R 9.5 | — | Heading "APPEARANCE"; free-text field, wrapped |
| AL-1 Allies | 264 | 336 | 256 | 156 | SS3R 9.5 | — | Heading "ALLIES"; free-text field, wrapped |
| EF-1 Extra features | 0 | 604 | 520 | 118 | SS3R 9.5 | — | Heading "EXTRA FEATURES"; the payload's free-text extra-features field (typed by the player for anything outside the structured lists). Distinct from the overflow of FT-1, which goes to a continuation page (§7), never here. **1.6:** moved from y 500 h 222 to y 604 h 118 to make room for the write-in row — long free text continues to page 4+ earlier, same ladder (§7) |

### 5.1 The write-in row (y 500, h 96) — owner D18/D19, all blank write-in

Three plain boxes on the 1.5 grid rhythm (256 + 8 + 128 + 8 + 120 = 520). Every entry is a label plus a 0.5 pt G50 hairline — the same write-in idiom as the D14 band (§4.5). No payload field exists for any of these today (verified at v1.5.3), so every line prints empty; the boxes never overflow and never enter the continuation order (§7.3).

| Box | x | y | w | h | Content |
|---|---|---|---|---|---|
| PD-1 Physical description | 0 | 500 | 256 | 96 | Heading "PHYSICAL DESCRIPTION" (SS3SB 10 caps, y 500–514). Six entries in two columns — column 1 at x 8 (w 112): AGE, HEIGHT, WEIGHT; column 2 at x 136 (w 112): EYES, SKIN, HAIR. Each entry: label (SS3SB 7 caps, h 8) with its hairline beneath; entries at y 518, 542, 566 (pitch 24), hairlines at y 529, 553, 577 spanning the column width. **Owner D18, payload-permitting:** a payload value would print on the line (SS3R 9.5, ladder §7.1 — shrink to floor, then "…"); no payload field exists today, so all six print blank |
| TR-1 Treasure | 264 | 500 | 128 | 96 | Heading "TREASURE" (SS3SB 10 caps, y 500–514); four 0.5 pt G50 hairlines at y 522, 540, 558, 576 from x 272 to x 384. **Owner D19, payload-independent** — blank write-in lines like the D14 band |
| AT-3 Attunement | 400 | 500 | 120 | 96 | Heading "ATTUNEMENT" (SS3SB 10 caps, y 500–514); three 0.5 pt G50 hairlines at y 522, 540, 558 from x 408 to x 512 — three write-in lines matching the app's attunement limit (`MAX_ATTUNED = 3`, `packages/shared/src/inventory.ts`; the Game Designer verifies, no number is printed). **Owner D19, payload-independent** |

All new labels ("PHYSICAL DESCRIPTION", "AGE", "HEIGHT", "WEIGHT", "EYES", "SKIN", "HAIR", "TREASURE", "ATTUNEMENT") are our own plain wording (British spelling n/a — mechanics vocabulary), join the fixed label set (§3.4) and the glyph gate (§8).

## 6. Page 3 — spellcasting

**Existence rule (decided, D6):** page 3 is printed **if and only if the payload contains any spells or
slots of any origin** — class spellcasting, pact magic, or feat/species-granted spells. A character with
none of these (a pure non-caster) exports a **2-page** PDF plus any continuation pages; no empty spell
page is ever produced. A non-caster with granted spells (e.g. an origin feat's cantrips) **does** get a
page 3: the class-triplet row is replaced by a "GRANTED SPELLS" origin line when the payload carries
casting stats for the grant, and omitted otherwise; the level groups list the granted spells.

**Known vs prepared (decided):** the spell-list level headings carry a right-aligned 6.5 pt label from
the payload's change-timing data (C0.3 §7.2): "re-prepare after a long rest", "changes on level-up",
"always prepared", "spellbook". The layout prints the string it is given; it never decides and never
branches on an edition string.

Stack (Letter):

| y | h | Row |
|---|---|---|
| 0 | 88 | Spellcasting heading + per-class stat boxes |
| 96 | 120 | Slots |
| 224 | 498 | Spell list by level |

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| SC-1 Casting stats | 0 | 0 | 520 | 88 | — | — | Heading "SPELLCASTING" y 0–14 (SS3SB 10 caps). One stat box per casting class, w 168 at x {0, 176, 352} (up to three on the page; a fourth+ class continues per §7), y 14, h 62: class + ability label (SS3SB 8, e.g. "WIZARD · INT") at y 14–26; three fields at y 26, each w 48 with 12 pt gutters, label SS3SB 7 (ABILITY / SAVE DC / ATTACK), value SS3R 13, from the payload (C0.3 §7.2: DC 8 + PB + mod, attack PB + mod) |
| SL-1 Slots | 0 | 96 | variant-dependent (below) | 120 | — | — | Heading y 96–110. **Standard slots, single-class or multiclass-only caster (table w 520, x 0):** nine columns w 52 at x 0, 58.5, 117, … (6.5 pt gutters, G25 0.5 pt separators): level label (SS3SB 7 caps: "1ST"…"9TH", G50 when the total is 0), total (SS3SB 12), and that many empty slot circles d 9 (max 4 in one column; a larger total prints the number only — it cannot occur in tier A). Multiclass heading: "SPELL SLOTS — COMBINED" plus a 6.5 pt note that the pool is the multiclass pool (the payload's slot array; C0.3 §7.1). **Standard slots beside a pact box (multiclass warlock, table w 344, x 0):** the same nine columns at **w 34, gutters 4.5 pt** (9×34 + 8×4.5 = 342, 2 pt left pad), circles d 7 (max 4 at step 8), totals SS3SB 12. **Pact magic, single-class warlock:** a "PACT MAGIC" box at **x 0, w 256**, h 120 — the row's remaining 264 pt is empty. **Pact magic, multiclass:** the box at **x 352, w 168**, beside the 344 pt table. Pact box content: "N slots · level L" (SS3R 13), N empty circles d 11, and the payload's recovery label at 6.5 pt |
| SL-2 Spell list | 0 | 224 | 520 | 498 | SS3R 9.5 | — | **Grouped by level, sections per class.** One block per casting class in payload order (a "GRANTED SPELLS" block for feat/species grants), each block's level groups in order Cantrips, 1st–9th, only levels that have spells. Group: heading row h 14 — left "CANTRIPS (4)"-style level + count (SS3SB 9.5 caps), right the change-timing label (6.5 pt); then the spell **names**, comma-separated, wrapped at 9.5/13. Overflow continues per §7 |

A multiclass caster prints each class's own list under its own block (the payload's per-class
structure); the combined slot table is the only merged view, matching how the pool actually works.

## 7. Text overflow, shrink and continuation

### 7.1 The overflow ladder (every text region)

1. Render at the element's base size (§3.2), wrapped to the box's text width, using the embedded
   font metrics (never the renderer's guesses).
2. If the wrapped height exceeds the box's content height: **shrink in 0.5 pt steps down to the type
   floor** — 7 pt for body/list text, 9 pt for attack rows, 9 pt for hit-dice pools, 10 pt for the
   character name, **8 pt for the other identity values** (§7.2). Labels, headings, totals and big
   numerals never shrink (they are short by construction; a total that does not fit is a payload bug,
   not a layout event).
3. At the floor, fill the box with whole rows (list sections) or whole lines (free text) — never a
   half-cut row — and print the overflow marker (§3.3: a 4 pt vector triangle + "continued on page
   N", 6.5 pt) as the last line.
4. The remainder is queued for the continuation pages (§7.3), in the fixed section order.

Free-text sections (background, personality, appearance, allies, extra features) use the same ladder
with their box heights; the four personality blocks share one ladder (they shrink together, then
continue together, keeping the block order).

### 7.2 Identity fields and the long-name stress case

**All identity fields (ID-1…ID-6) follow the same ladder:** base size (20 pt for the name, 10 pt for
the rest) → shrink (1 pt steps for the name, 0.5 pt for the rest) to the floor — **10 pt for the name,
8 pt for the other identity values** — then truncate with "…". Every truncated value is printed in
full in a **full-values block** at the top of the first continuation page (labels SS3SB 7 caps +
value SS3R 9.5, wrapped); if the sheet would otherwise have no continuation page, one is added for the
full values alone. The full value always appears somewhere in the PDF, and the truncation is always
visibly marked.

**The 80-character name:** ID-1 holds a 208 × 68 pt area. The ladder for the name: 20 pt one line →
shrink in 1 pt steps → 10 pt (the name floor) → wrap to at most **3 lines** at 10/12. An 80-character
name fits there (measured against Source Sans 3 metrics: ~42 characters per 208 pt line at 10 pt → 3
lines ≈ 126 characters).

**The 200-character name:** beyond ~126 characters the name is truncated with "…" in ID-1. The
continuation **header row holds only ~90 characters**, so it truncates the name the same way
(~80 characters + "…"); the full name then prints in a **dedicated full-name block under the
header**: heading "FULL CHARACTER NAME" (SS3SB 7 caps) + the complete name wrapped at 10/12 across
the full 520 pt width, pushing the body start down by the block's measured height (deterministic:
the same payload always produces the same block height and body offset).

**Schema note (C5.2):** the shared payload schema caps `build.name` at **80 characters**, so the
200-character branch is **defensive dead code** today — the 80-character stress case of §7.2 is the
realistic worst case. The branch stays specified (and implemented) because the renderer must remain
bounded against any future schema change, not because a stored sheet can reach it.

### 7.3 Continuation pages (page 4+)

| Element | Spec |
|---|---|
| Header | y 0–36: "CONTINUED — {character name, truncated at ~80 chars + "…" as the page label is (§7.2)}" (SS3SB 9.5) left; "sheet page N of M" (SS3R 9.5) right, x 430 w 90 right-aligned |
| Body | y 44 to the content bottom (H − 44; on A4 the body grows by Δ — no flex gaps here) |
| Columns | Two text columns at x 0 w 256 and x 264 w 256 for list-type sections (features, attacks, proficiencies, equipment, spell list); one full-width column for prose sections (background, personality, appearance, allies, extra features) |
| Section headings | Each continued section prints "SECTION (continued)" (SS3SB 10 caps, h 16) in the fixed order: **Features & traits → Attacks → Proficiencies & languages → Equipment → Background → Personality → Appearance → Allies → Extra features → Casting stats → Spell list** |
| Content size | Base size (§3.2), never below the 7 pt floor — continuation is for volume, not density |
| Page overflow | A section that overflows its continuation page continues onto the next continuation page, same heading, same rules |
| Footer | On every continuation page (§9) |

**1.6 note:** the new write-in boxes (ID-7, ID-8, PD-1, TR-1, AT-3) carry no overflowing content — blank hairlines or single-line values — and never enter the continuation order; the fixed section order above is unchanged. EF-1's reduced height (§5) means long extra-features text reaches the continuation pages earlier, under the same ladder.

**The 40-feature stress case:** FT-1 shows the first 6 features (7th row becomes the marker); the
remaining 34 print on one continuation page (two columns × ~50 rows at 9.5/11 — ample). Total output:
4 pages (3 + 1), all golden-testable byte-for-byte (§11), comfortably inside the 1 MB budget.

### 7.4 What may never move

Section headings, labels, the grid, the footer band and the page count M are layout-owned. A section
box never grows, splits across pages, or overlaps a neighbour — the two states of every box are
"content fits (possibly shrunk)" and "content continues by marker".

### 7.5 Descriptions mode (default on — D12)

**D12 (owner, C0.7, 2026-12-16): descriptions are the default; the `descriptions` option turns them
off** — names-only is the opt-out variant, not the default. The layout scope is unchanged either way:

**Applies to structured lists only — features & traits (FT-1's overflow content) and the spell list
(SL-2).** Species traits (SP-1) stay names-only in both modes (C0.3 C-5: trait effects are not data),
and free-text sections are the player's own words already. Page 1/2/3 boxes keep the names-only layout
in both modes: descriptions render **only in continuation sections**, where each printed entry becomes:

| Element | Spec |
|---|---|
| Name line | SS3SB 9.5, h 14 (unchanged from the names-only continuation layout) |
| Description | SS3R 8.5, leading 10, wrapped to the column width (§7.3), indented 8 pt under the name |
| Counting | Descriptions count against the continuation budget exactly like any other text: a descriptions-on export of a 40-feature character simply has more continuation pages — the ladder of §7.1 and the section order of §7.3 are unchanged |

**Budget:** the < 1 MB gate (§11) runs on **both modes** — descriptions-on is now the measured default
and the names-only opt-out is measured alongside it; the gate is enforced for either. Text-only content
subsets cheaply (C5.1 measured 26 KB for three full pages), so the expectation is a wide margin; a
descriptions-on export that exceeds 1 MB fails the C5.2 gate like any other size regression.

## 8. Font-coverage fallback (the no-tofu rule)

C5.1 §5 proved the hazard: both JS engines **silently render notdef boxes and drop the characters from
the text layer** when a glyph is missing. The layout therefore mandates an explicit per-run coverage
scan — the absence of an error is never the signal:

1. **Scan:** every text run is checked code point by code point against the embedded body font's
   character map (fontkit's coverage query) before drawing.
2. **Fallback 1 — body font:** covered spans render in Source Sans 3.
3. **Fallback 2 — CJK font:** spans the body font does not cover render in **Noto Sans SC** (same pt
   size; embedded and subset only when a render needs it — the measured subset cost is ~4 KB).
4. **Fallback 3 — visible replacement:** a code point covered by neither font renders as
   **U+FFFD REPLACEMENT CHARACTER in the body font**, and the event is recorded in the render log
   (export warning list). If the shipped Source Sans 3 build does not carry U+FFFD (its coverage was
   not among the code points C5.1 verified — only accents, em dash, ellipsis and quotes were), the
   renderer draws a **7 pt empty vector rectangle** as the visible replacement instead; either way the
   character's absence is visible and logged, never a notdef box, never an omission, never an
   unembedded machine font substitution.
5. **Glyph gate for the fixed strings (C5.2 gate test):** every code point of the fixed label set
   (§3.2–§3.4, §4–§6, §10), the legend words, the marker words and U+FFFD is verified against the
   **shipped static TTFs** by a build-time test that runs before any render — a missing code point
   fails the gate, never a render. The legend markers and the continuation marker are **drawn vector
   shapes** (§3.3), so their geometry carries no font risk; digits 0–9 and the fixed words are the
   only font-dependent parts of the marker system.

The web sheet remains the surface where the character itself is always exact; the PDF is a print
artifact and says so honestly rather than lying with tofu. Names render as text, as given, with no
markup, no HTML and no evaluation (C0.4 §9).

## 9. Attribution footer (C0.2 §7) — every page

Printed on **every** page of every export (pages 1–3, every continuation page), fixed wording (finalised
here from C0.2 §7, all four elements kept):

> *Generated by Critical Notes, an unofficial fan project. Dungeons & Dragons and D&D are trademarks
> of Wizards of the Coast LLC; the official D&D character sheet is its property. Rules content on this
> sheet is read from your local data under its own terms. SRD portions: © Wizards of the Coast, licensed
> under CC-BY-4.0 (creativecommons.org/licenses/by/4.0).*

| Element | Spec |
|---|---|
| Zone | The bottom 34 pt of the page (inside F, §2.1), on both paper sizes |
| Attribution text | x 0, w 430, SS3R 6.5 pt, **G50** (structural legal text — one of the two grey-text uses, §2.5), leading 8, wrapped to **3 lines**; **baselines at 26, 18 and 10 pt above the page bottom** (the fixed 356-character wording is ~1030–1160 pt of text at 6.5 pt; three 430 pt lines give 1290 pt of capacity — two lines do not fit) |
| Page label | x 430, w 90, right-aligned, first baseline (26 pt above bottom): "“{name, ≤ 12 chars, …}” · p N of M" (SS3SB 6.5, black) — ~26 characters ≈ 85 pt at 6.5 pt Semibold, inside the 90 pt zone; N counts content pages, M is the total page count. The full name travels on ID-1 and every continuation header (§7.2–§7.3) |
| Rule line | 0.5 pt G50 hairline across the full content width, **30 pt above the page bottom** (above the first baseline) |

**Geometry verification (C5.2/C5.4):** the three-line wrap of the fixed wording and the page-label
width must be verified against the real Source Sans 3 metrics at C5.2 and on paper at C5.4. If the
metrics disagree, the fix is to widen the attribution zone and re-derive the page-label cap from the
arithmetic — **never to change the footer wording** (the C0.2 §7 wording is final; legal sign-off
granted).

The footer prints identically whether or not descriptions are included (D12, decided 2026-12-16:
descriptions on is the default, names-only the opt-out), so the CC-BY attribution
condition holds for the descriptions-on default and the names-only variant alike (C0.2 §4–§5). The wording
never claims the sheet is official, licensed or endorsed.

## 10. Ruleset differences (no edition string in the layout)

The renderer receives the ruleset object as **data** (its `terminology` and `features`, C0.4 §1) and
the derived payload; every difference below is keyed to a ruleset key or to payload presence. The PDF
code contains no `'2014'`/`'2024'` comparison and keeps the edition-string lint guard green.

| Field on the sheet | Key (ruleset data / payload) | 2014 rendering | 2024 rendering |
|---|---|---|---|
| ID-4 label + SP-1 heading | **`ruleset.terminology.race`** — the real Terminology key (values 'Race' / 'Species'); the value **is** the label, upper-cased for the heading, **no remap in the layout** | Data: value "Race", heading "RACE TRAITS" | Data: value "Species", heading "SPECIES TRAITS" |
| ID-4 value (subrace) | payload display name (merged upstream by `expand/races.ts`); `ruleset.terminology.subrace` ('Subrace' / 'Lineage') exists in the data but no layout element consumes it today | "Elf (Drow)" (race + subrace merge) | Species name only ("Goliath") |
| SP-2 Origin feat box | `ruleset.features.backgroundFeat` | **Box absent** (SP-1 spans the full row) | Box present; feat name + source |
| SP-3 Weapon mastery box | `ruleset.features.weaponMastery` | **Box absent** | Box present; weapon — mastery rows (payload picks, hand-markers kept) |
| Background ability line (BG-1) | payload presence (driven by `features.backgroundAbilityScores`) | Line absent | "Ability increases: +2 Wis, +1 Cha" |
| Exhaustion squares (AT-2) | **`ruleset.character.exhaustionCap`** — a numeric field C1.1 adds to the ruleset character section (`exhaustionModel` `'levels6'` → 6, `'d20Penalty'` → 10); the PDF reads the number and never maps the model inside `apps/server/src/pdf/` | **6** numbered squares | **10** numbered squares |
| Features rows (FT-1) | payload `features[].name` | Class feature "Ability Score Improvement" at ASI levels | The chosen feat's name (commonly the feat of the same name) — the label differs because the payload differs |
| Pact labels (SL-1, SL-2) | payload `spellcasting.pact.*` and change-timing labels | Slots box + "spells known" list label | Slots box + "prepared" list label; counts and slot level from the payload either way |
| Half-caster level-1 slots, multiclass rounding, prepared counts | payload numbers (derived upstream, C0.3 §7.1–7.2) | e.g. Paladin 1: no 1st-level slots | Paladin 1: two 1st-level slots; round-up multiclass pools |
| Languages (PL-1) | payload list | Species + background languages | The two origin-choice languages |
| CB-5 label (§4.3) | **`ruleset.terminology.inspiration`** — owner D20, a new Terminology key (values 'Inspiration' / 'Heroic Inspiration'); wraps inside the 64 pt box by pure text fitting | "INSPIRATION" | "HEROIC INSPIRATION" (two lines) |
| Stats-row arrangement (§4.2) | **`ruleset.features.groupedStats`** — owner D16, a new RulesetFeatures flag; both real rulesets definite (2014 `false`, 2024 `true`), unit-tested like the SP-2/SP-3 invariant | List layout: ST-1…ST-4 | Grouped layout: GR-1…GR-6 + passive strip |
| ID-7 / ID-8 (Size, Experience points) | payload-independent — owner D33 (no key; the payload carries neither value) | Blank write-in | Blank write-in |
| PD-1 / TR-1 / AT-3 (page-2 write-in row, §5.1) | PD-1 values payload-permitting (owner D18); TR-1/AT-3 payload-independent (owner D19); no payload fields exist today | Blank lines | Blank lines |

Rule for C5.2: if a future ruleset difference needs a new box or label, it arrives as a new
`RulesetFeatures` flag or `terminology` key plus a payload field — never as an edition comparison in
the PDF folder. **Owner D16 and D20 followed this rule in 1.6** (the flag and the key above); the
governing-ability map of §4.2b is mechanics data identical for both rulesets, placed beside the
existing skill vocabulary in `view.ts` — label data, not an edition comparison.

## 11. Determinism, budget, accessibility

| Requirement | Specification |
|---|---|
| Fixed dates | Creation **and** modification dates are set to the constant `2026-01-01T00:00:00Z` (`setCreationDate` / `setModificationDate`); the renderer never reads the clock. Same payload + same options → **byte-identical** output (C5.1 §6 proved pdf-lib byte-stability), so golden-file tests and caching work |
| Page count | Computed in a deterministic first pass (dry layout walk), then rendered with the correct "page N of M" labels in a second pass; both passes are pure functions of the payload |
| Size budget | **Under 1 MB for the 40-feature stress case, in both `descriptions` modes** (C0.4 §7; §7.5). Mechanism: subset embedding of two static weights (measured 26 KB for a 3-page sheet, C5.1 §4) + the CJK subset only when needed (~4 KB measured). A PDF above 1 MB fails the C5.2 gate |
| Glyph gate | A C5.2 build-time test verifies every code point of the fixed label set, the legend/marker words and U+FFFD against the shipped static TTFs before any render (§8); a missing code point fails the gate, never a render |
| Time / rate limits | Owned by C0.4 §7 and C5.3 (5 s render limit, per-user rate limit, the 20-parallel-renders loop check) — not by this layout |
| Accessibility | pdf-lib output is **not a tagged PDF** (C5.1 §11: none of the three candidates produces one without extra work). The text layer is real, selectable text in embedded fonts (the coverage scan keeps it complete); the README states the accessibility limit (C5.4, C7.2); the web sheet is the accessible surface. Print contrast is black-on-white only |
| Fonts notice | Source Sans 3 and Noto Sans SC entries in `THIRD_PARTY_NOTICES.md`: copyright line, SIL-OFL-1.1 name and version, reserved-font-names statement (C0.2 §6) |

## 12. Legal checklist — C0.2 §3 sign-off (acceptance criterion)

| C0.2 §3 row | This design |
|---|---|
| Allowed: original layout, familiar sections, own arrangement/boxes/proportions/typography | ✓ §2–§6: a point-grid form of plain rectangles on a 6-column grid; no ornament, corner art, frame, watermark or trade-dress element anywhere; the arrangement (identity → stats → combat → attacks+tracking → proficiencies → equipment/features; story page; spell page) is our own |
| Not allowed: reproducing the WotC form's layout/ornament/decoration closely enough to be mistaken for it | ✓ No WotC form element is reproduced; nothing in this document references the official form's expression; the Legal Compliance Checker verifies independence from §2–§9 of this spec. **1.6:** all new geometry derives from the existing grid (§2) and our content needs — the per-box provenance record (§15) states the informing sample fact and why each result is our own expression (P1.2 condition) |
| Allowed: our own wording for labels, headings, instructions | ✓ Every string is listed in §3.2–§3.4, §4–§6 and §10; game terms are uncopyrightable mechanics terminology; no slogan or distinctive instruction of the official form appears |
| Not allowed: WotC's distinctive wording and slogans | ✓ None present (§3.4 wording rule) |
| Allowed: plain black-and-white, A4 and US Letter | ✓ §2.1, §2.5: K/G50/G25 only, both page sizes, margins ≥ 36 pt |
| Not allowed: any WotC logo, wordmark, cover art, sheet artwork or licensed font | ✓ No logos or art exist in the design; fonts are Source Sans 3 + Noto Sans SC, both SIL OFL 1.1 (§3.1), notices per C0.2 §6 |
| Allowed: blank tracking boxes as simple squares and lines, printed empty | ✓ §4.5: circles, squares and hairlines only — no pip graphics, no distinctive death-save or pip-box styling; all printed blank with the snapshot note |
| Allowed (1.6 write-in boxes): blank write-in lines as plain hairlines | ✓ §4.1 ID-7/ID-8 and §5.1 PD-1/TR-1/AT-3 are plain rectangles with 0.5 pt G50 hairlines — the same idiom as the D14 band; no shaped boxes, no pips, no sample styling; every new label is our own mechanics vocabulary and joins the glyph gate |
| Not allowed: copying the official form's distinctive tracking graphics | ✓ §3.3 defines our own plain-geometry markers |
| Allowed: attribution + trademark footer | ✓ §9: the C0.2 §7 wording, finalised, on every page |
| Not allowed: any statement or implication the sheet is official, licensed or endorsed | ✓ The footer states "unofficial fan project"; the pipeline, file names and copy never imply otherwise |

The **Legal Compliance Checker signs off against this table**; the sign-off is an acceptance criterion of
C0.6. The C0.2 §9 checklist items for C5.2/C5.4 (footer on every rendered page, OFL-only embedding,
notices updated, no rules text in fixtures) carry forward unchanged.

**1.6 re-sign (P2.1 step 6, 2026-12-20) — SIGNED.** The Legal Compliance Checker re-checked the revised
§4–§6 and §15 against this table and the four P1.2 conditions: (1) every new box is a plain rectangle
with 0.5 pt G50 hairlines on the §2 grid — the allowed side; (2) the provenance record (§15) covers
every new and changed box; (3) no sample coordinates, recognisable proportions, shaped boxes, pips,
frames, artwork or sample wording anywhere in the revision — verified by diff inspection and by grep
(the 2024 sample's 603 × 774 pt page size appears nowhere in this spec; our A4/US-Letter constants are
the C0.2 §3-allowed standard sizes); (4) the footer (§9) is byte-untouched in the revision diff and
every new label is our own mechanics vocabulary, listed for the glyph gate. The built-result
re-verification at G6.2 remains an open exit criterion. QA challenge log: none outstanding.

## 13. Notes for the owner (C0.7)

**Awareness, not a defect (QA pass 1):** PROJECT.md §6c task C5.2 describes the renderer as producing
"one to three pages". This design's continuation pages supersede that phrase: the page count is what
the payload dictates — three pages for a typical caster, two for a non-caster, and **four or more for
the stress cases** (the 40-feature character: 3 + 1 continuation; a 200-character name adds a
full-name block). No layout change is needed; the owner decided D8–D12 at C0.7 (2026-12-16), so this
stands as a reading note for the C5.2 acceptance wording (or an amendment of PROJECT.md at its next
scheduled edit).

**1.6 note (P2.1, 2026-12-20):** page 2 trades on-page capacity for the owner-decided write-in row — EF-1 shrinks from 222 pt to 118 pt, so long extra-features text continues to page 4+ earlier (same ladder, §7); on page 1 the identity band's +36 pt and the stats row's −36 pt cancel, so every row from the combat row down keeps its exact 1.5 y value. No rules number changed anywhere in the revision; the Game Designer's checklist is recorded in §15.

## 14. Implementation notes (C5.2)

The renderer is implemented; this section records, for C5.4's print pass, the points where the
implementation and the letter of this spec were reconciled. The table below records the **1.5**
implementation; the 1.6 renderer revision (P3.1) appends its own rows. "Accepted deviation" means the renderer's
behaviour is the reference for C5.4 unless this spec is amended first; "as written" means the code was
brought back to the spec.

| Point | Status | Detail and reason |
|---|---|---|
| Ability-box pitch (§4.2) | **As written (fixed in the code)** | The ability boxes' vertical pitch deviated during implementation; corrected to the spec's 84 pt boxes at y 96 / 188 / 280 |
| SC-1 stat boxes (§6) | Accepted deviation | The class stat boxes sit at **y 16**, not the spec's y 14 (heading row h 18 instead of 14); two points of air under the heading, no knock-on effect |
| Death-save group labels (§4.5) | Accepted deviation | "Success" / "Failure" print **left-aligned at the group centre** rather than optically centred beneath each shape group; keeps the label column x-aligned with its shapes |
| Narrow slot circles (§6, the 344 pt table) | Accepted deviation | The d 7 circles in the 344 pt multiclass-warlock table sit at **step 9**, not step 8 (one extra pt of clearance inside the 34 pt columns; four circles at step 9 = 34 ≤ 34 pt column) |
| Pact circles (§6) | Accepted deviation | The pact box draws at most **5** slot circles; a pool larger than 5 prints the number only (tier A cannot exceed 4, so the cap is defensive) |
| Overflow attack rows (§4.4, §7.3) | Accepted deviation | Attack rows that continue print at **16 pt pitch** (not the 18 pt page-1 row height), so the continuation marker line clears row 4 within the 104 pt box |
| Coverage-fallback rectangle (§8.4) | Accepted deviation | The drawn replacement rectangle for an uncovered code point is **`clamp(0.75 × font size, 5..7)` pt** — a bounded size that stays inside the row leading at every type size |
| Change-timing label (§6, SL-2) | **As written (fixed in the code)** | The code initially printed the change-timing label inline with the spell names; fixed to match the spec — **right-aligned in the group heading row** |
| Footer width (§9) | Accepted deviation (estimate corrected) | The measured one-line width of the fixed footer wording is **952.6 pt**; this spec's 1030–1160 pt estimate was high. The **3-line conclusion stands** (two 430 pt lines = 860 pt still do not fit; three = 1290 pt of capacity) |

C5.4 checks the rendered golden characters against §4–§6 with this table in hand: the accepted
deviations are expected on paper and are not print-pass failures; anything outside this table is.

### 14.1 Release 1.6 reconciliation rows (P3.1, 2026-12-20)

| Point | Status | Detail and reason |
|---|---|---|
| ID-7/ID-8 label baseline (§4.1) | Accepted deviation (reading reconciled) | The spec's "label at y 76" (band-relative) is read as the label-box top, per the §4.5 convention; the baseline sits at **wr + 8** (band + 80), not band + 76 — a baseline at + 76 would put the 7 pt caps' ascender above the box border. Hairlines as written (band + 96 = wr + 24) |
| CB-5 write-in square (§4.3) | Accepted deviation (spec assumption corrected by measurement) | The spec assumed the 2024 label wraps to two lines. Measured at execution: `HEROIC INSPIRATION` = **63.78 pt** at SS3SB 7 pt ≤ the 64 pt box — **one line** (0.22 pt margin); `INSPIRATION` = 39.11 pt, also one line. The square is therefore **centred dynamically in the space beneath the label** (label-aware), replacing 1.5's fixed cb + 50; a future longer terminology value that wraps re-centres automatically |
| PD-1 entry rhythm (§5.1) | As written (reading reconciled) | "Entries at y 518/542/566, hairlines at 529/553/577" read with the §4.5 D14 convention (label box h 8, baseline at its bottom, hairline 3 pt beneath): label baseline at **entry + 8**, hairline at **entry + 11**, pitch 24. All six print blank — no payload field exists (D18 payload-permitting) |
| PD-1 payload-permitting value branch (§5.1) | **Not implemented — no payload field** | Owner D18's "a payload value would print on the line (SS3R 9.5)" has no field to read at v1.5.3. When a field is added, the branch needs its own spec row first: with the label baseline at entry + 8 and the hairline at entry + 11, a value whose baseline sits on the hairline would overlap the label box — the branch must choose the placement (e.g. value beside a shortened label, or the line lowered) |
| §4.2a list-layout pitches | As written (confirmed at execution) | Ability boxes 80 × 76 at y offsets 20/100/180 (pitch 80); save rows h 24 from st + 18; passive rows h 22 from st + 190; skill rows h 12.5 from st + 18; legend baseline **st + 250** |
| §4.2b group anatomy | As written (confirmed at execution) | Header h 34 (name baseline top + 12, score + modifier on one baseline top + 30), hairline top + 34, save row h 16 (marker centre x + 8, label baseline top + 46), skill rows h 13 from top + 50 (marker centre x + 8); worst case INT/WIS (5 skills) = 119 pt with pad per §4.2b ≤ the 124 pt row |
| AT-1 column geometry (§4.4) | As written | colX {4, 120, 180, 274}, colW {112, 56, 90, 66}, head "BONUS / DC" — implemented exactly as specced |
| EF-1 (§5) | As written | Row 5 at tops[4], h 118, prose availability 118 − 16 − 4; the continuation order and ladder unchanged |
| Skills without a payload total (§4.2a/b) | As written (1.5 behaviour preserved) | The payload's `derived.skills` record is partial; rows whose key the payload does not carry print the **name only, no total** — the renderer consumes the stored snapshot and never re-derives (C5.2). Unchanged from 1.5; verified in the P3.1 spot-check |
| Death-saves label baseline (§4.5) | **As written (fixed in the code — P4.1 defect round 1)** | 1.5 drew the label baseline at `at + 30` (y 496); §4.5 places the label box at y 494–502 (baseline at its bottom = 502, the row convention), and the 496 baseline overprinted the snapshot note's second line on every page 1. Found by the P4.1 golden-image evidence; fixed to `at + 36`. Pre-existing since 1.5 (byte-identical code, identical row tops) |
| Continuation feature-row tag gap (§7.3) | **As written (fixed in the code — P4.1 defect round 1)** | Page 1's `featureRow` advances 4 pt after the "Lv N" tag; the continuation section drew tag and name as adjacent runs, so the text layer read "Lv 4Bonus…". Fixed with a trailing space in the tag run — the gap now renders and extracts ("Lv 4 Bonus…") |
| Combined-pool note row (§6 SL-1) | **As written (fixed in the code — P4.1 defect round 1)** | §6 places the multiclass note with the heading ("SPELL SLOTS — COMBINED" plus the note); 1.5 drew it on the column-head row (`top + 22`), right-aligned into the 8TH/9TH heads. Fixed to the heading baseline. Pre-existing since 1.5; page 3 otherwise unchanged |
| `pages` range selection (`parseSelection`, the C0.5 §8 clamping) | **As written (fixed in the code — G6.1 F-1.6-1, owner decision 2026-12-20)** | The inherited `parseSelection` materialised the user-supplied `lo-hi` range before clamping to the available pages: `?pages=1-1000000000` stalled the event loop ~3 min and a `hi` past 2^53 never terminated — reachable by any authenticated user on the export route, and the 5 s render deadline cannot pre-empt synchronous work. Found by the G6.1 security review; pre-existing since 1.5 (byte-identical at v1.5.3), not part of the 1.6 layout diff. Fixed to select by testing the available pages against the range: every previously-terminating input keeps its exact selection and byte-identical output (the P4.1 golden evidence stays valid); regression test added in `pdf-render.test.ts` |

P3.1 evidence: full gate green (typecheck, lint, 692 tests incl. the five new §1.6 layout tests);
Game Designer spot-check — 37/37 payload-fidelity checks PASS on both rulesets (every ability score,
modifier, save total, passive and payload-carried skill total prints exactly as stored, in both the
list and the grouped layout); route file untouched (`git diff --stat` confined to `plan.ts`,
`labels.ts`, `view.ts`, `ruleset/index.ts`, `pdf-render.test.ts`).

P4.1 defect round 1 (2026-12-20): the re-done golden-image evidence ([docs/qa/character-pdf-evidence-1.6.md](../qa/character-pdf-evidence-1.6.md)) found the three pre-existing code-vs-spec deviations recorded in the rows above — all in inherited regions, all fixed in `plan.ts` to the signed grid, gate green, evidence re-rendered and re-inspected PASS.

G6.1 security fix (2026-12-20): the G6.1 review ([docs/security/g61-pdf-renderer-1.6.md](../security/g61-pdf-renderer-1.6.md)) found one pre-existing MED in inherited code — the `parseSelection` range materialisation recorded in the row above — which blocked the gate's no-open-High-or-Medium criterion. The owner decided 2026-12-20 to fix it in 1.6: the clamp landed in `plan.ts` with a regression test, the full gate green, and rendered output byte-identical for every previously-terminating input. The review's remaining findings (one LOW — superlinear hard-break in `wrapPieces`; two INFO — `labelPieces` bypassing the coverage scan, `getRuleset` without the `rulesetIdOf` fallback) stay recorded in the report as backlog items; none blocks the gate.

## 15. Provenance record (P1.2 binding condition 1) and 1.6 QA records

Per the P1.2 legal review ([character-sheet-pdf-1.6-direction-review.md](../legal/character-sheet-pdf-1.6-direction-review.md)): per box, which sample fact (if any) informed the arrangement, and why the result is our own expression. **No sample coordinates, recognisable proportions, shaped boxes, pips, frames, artwork or sample wording appear anywhere in this specification** (P1.2 conditions 2–3); all new geometry derives from the §2 grid and our content needs.

| Box / element | Informing sample fact (direction §4) | Why the result is our own expression |
|---|---|---|
| Stats row, grouped layout (GR-1…GR-6 + passive strip, §4.2b) | The 2024 form groups each ability's save and skills under the ability (direction §4 "Skills presentation"; owner D16) | Our 6-column grid and 168 pt spans; our group anatomy (header / save row / skill rows); our type scale; canonical ability order; shared row heights with honest whitespace. Derived from our eighteen-skill content — no sample coordinates or proportions copied |
| Stats row, list layout (ST-1…ST-4, §4.2a) | None new — inherited from our own 1.5 design, re-proportioned into the shared 260 pt slot (owner D16) | Our own 1.5 arrangement (C0.6, already signed against C0.2 §3); only row pitches tightened, font sizes unchanged |
| ID-7 Size, ID-8 Experience points (§4.1) | Both samples carry XP; the 2024 form carries Size (direction §4 "Identity fields" / "Size"; owner D17 as amended by D33) | A full-width write-in row beneath the unchanged 1.5 identity grid; our label style and hairline idiom; no sample box geometry |
| AT-1 Bonus / DC column (§4.4) | The 2024 form combines attack bonus and save DC in one column (direction §4 "Attacks"; direction L5) | Our column widths on the 344 pt box, our head wording "Bonus / DC", payload free text as the content — no schema change |
| PD-1 physical-description band (§5.1) | The 2014 form carries an age/height/weight/eyes/skin/hair band (direction §4 "Physical description"; owner D18) | Two-column label + hairline strip on our grid; our heading and label wording; blank lines per our D14 write-in philosophy |
| TR-1 Treasure, AT-3 Attunement (§5.1) | The 2014 form has a treasure box; the 2024 form has magic-item attunement slots (direction §4 "Treasure / attunement"; owner D19) | Plain hairline write-in areas with our headings; three attunement lines matching our own app rule (`MAX_ATTUNED = 3`); no box styling copied |
| CB-5 label (§4.3) | The 2024 rules term 'Heroic Inspiration' (direction §4 "Inspiration label"; owner D20) | The label arrives as ruleset terminology data; the box is our 1.5 plain box with its blank square; wrapping is pure text fitting |
| All other boxes | None — inherited unchanged from our own 1.5 specification | Our own 1.5 design (C0.6), already signed against C0.2 §3; the 1.5 text is in git history (D21) |

### 15.1 Game Designer checklist (P2.1 step 6, 2026-12-20) — PASSED

- **Every ruleset-conditional element has its data key:** ID-4/SP-1 `terminology.race`, SP-2 `features.backgroundFeat`, SP-3 `features.weaponMastery`, BG-1 payload presence, AT-2 `ruleset.character.exhaustionCap`, pact labels payload — all unchanged; **new:** CB-5 `terminology.inspiration` (D20) and the stats row `features.groupedStats` (D16), both specced in §10 with the invariant unit test required (both real rulesets definite, like SP-2/SP-3).
- **Governing-ability map verified:** 1 + 3 + 0 + 5 + 5 + 4 = 18 skills, matching the eighteen `SKILL_ROWS` keys in `view.ts`; standard 5e abilities, identical for 2014 and 2024; placement beside `SKILL_ROWS`/`SKILL_NAMES` confirmed as label data (no edition string).
- **No rules number changed:** exhaustion reference unchanged; passive scores unchanged (same three, payload values); proficiency markers, death saves, slot circles untouched; the new boxes print labels and hairlines only — no rules numbers. Attunement: three write-in lines match `MAX_ATTUNED = 3` (`packages/shared/src/inventory.ts:8`), verified in code; no number printed.
- **Payload-permitting claims verified at v1.5.3:** `sheetDerivedSchema` carries no size, XP or physical-description fields, so ID-7/ID-8/PD-1 print blank as specced.
- **L5 finding (recorded in §4.4):** save-based DCs do not ride in `derived.attacks[].bonus` today — `validate.ts` builds attacks from equipment weapons only, so the string is always a signed weapon bonus. Per L5's own fallback the combined column prints what the payload gives; **no schema change in 1.6**; the head wording stands for a future payload carrying a DC entry. Flagged to the Product Manager backlog as the data project that would make the DC half real.
- **D34 confirmed:** no rest-state content anywhere in the revision; §4.5 untouched.

## 16. Release 1.6.1 styling amendment (S1, 2026-12-20) — the masthead-and-rule point grid

> **S1 SIGNED (2026-12-20): Legal Compliance Checker round 5 SIGNED · Game Designer round 5 PASS.** S2 (renderer restyle) is unblocked; S3 evidence is additionally gated on the §16.7 S2 legal re-sign of the detailed page 2–3 coordinates. Residual non-blocking nits accepted for the S2 errata pass are listed in §16.10.

### 16.1 Status and supersession

This section is the S1 amendment of [plans/1.6.1.md](../plans/1.6.1.md), implementing owner decision **D35** (PROJECT.md §8): the owner-approved original design language, designed in-session from scratch with **no third-party reference files** (provenance and permission: [legal/character-sheet-pdf-1.6.1-design-approval.md](../legal/character-sheet-pdf-1.6.1-design-approval.md); design signed by the Legal Compliance Checker in round 2 — [review record](../legal/character-sheet-pdf-1.6.1-design-review.md)). Round-3 reviews (legal RETURNED F1–F3/E1–E3; Game Designer FAIL on content completeness) and round-4 reviews (legal SIGNED with observations O1–O8; Game Designer FAIL narrow on items B/A/i–iv) are disposed in §16.10; this revision is the rework.

**Superseded where they conflict (identical list in the revision-header Status row):**

- §0 **D1 in part** (W = 520 pt both sizes → CW = pageWidth − 72, margins 36 pt both sizes), **D2 in part** (the 6-column grid and its spans → CW-fraction derivations per §16.3), **D3 in part** (the no-fill rule → zebra 0.94 grey and inverted K fills; G25 separators dropped; the K/G50 token definitions themselves invariant).
- §2.1 **in part** (side margins 37.64/46.00 → 36/36; W = 520 → CW varies per size). Invariant within §2.1: the page boxes (595.28 × 841.89 / 612 × 792), top margin T = 36, footer band F = 34, content heights H = 771.89/722.
- §2.2 (the content-box-relative coordinate system → the page-absolute top-down system of §16.3), §2.3 (the column grid — re-derived per §16.3), §2.4 (the Letter-binding envelope and A4 flex gaps → one identical vertical rhythm on both sizes).
- §2.5 **in part** (the "no fill" rule and the G25 separator usage → fills introduced, G25 dropped).
- **§3.2 in part** (the display sizes — the idiom's own scale, tabulated in §16.3; box labels at 7 pt and small print at 6.5 pt conform to §3.2, and 6.5 pt remains the smallest text on any page; the §7.1 shrink floors are re-mapped to the idiom base sizes per §16.3).
- The **§4–§7 box geometry** (every box coordinate re-specified in §16.4/§16.7; capacities, inventory and order unchanged — §16.8).
- The **§9 footer geometry** (attribution position and wrap, the footer rule line — dropped, disposition stated in §16.4). Invariant within §9: the frozen **wording**, the every-page presence, and the right-aligned page label (D9).

**Invariant (unchanged):** §1 input contract; §2.1 page boxes/heights/T/F; **§3.1 font families and §3.3 markers** (the signed circle idiom — §16.6); §7.1 overflow ladder and §7.3 continuation order **in principle** (re-mapped per §16.3/§16.7); §7.4; §7.5 descriptions mode; §8 coverage fallback; §9 footer wording; §10 ruleset differences; §11 determinism/budget/accessibility; and the **content contract** — same payload, same section inventory, same section order, same per-section capacities (§16.8).

**Owner-visible dispositions of this amendment** (flagged per the round-3 legal review): the §9 footer rule line is dropped (the masthead double rule carries the rule idiom); the right-aligned page label is **retained** in the footer band; A4 carries its extra 49.89 pt as bottom whitespace above the footer band (one vertical rhythm, §16.3); treasure prints on **page 2 only** (the round-3 draft wrongly duplicated it on page 1); death saves follow §3.3 exactly (circle successes / square failures).

**Monochrome, print-safe** (C0.2 §3 allowed row): ink is K (black), G50 (grey), a light zebra fill (0.94 grey) and knocked-out paper-white on K fills only. No colour. (The op-model token set is fixed by the §16.5 addendum.)

### 16.2 The idiom (element inventory, all original expression)

| Element | Idiom |
|---|---|
| Masthead | Full-width inverted black band; character name knocked out white; class/level at the right; heavy + thin double rule beneath |
| Identity line | Label-over-value pairs separated by thin vertical rules |
| Section headers | Tracked small-caps label + heavy rule to the margin + thin rule beneath — **no boxed headers**; a lighter sub-header variant (grey label + thin rule) for zones within a section |
| Ability plates | Heavy **top** rule, thin sides/bottom, large score, modifier in an inverted black tab; in the grouped layout each plate carries its save line and skill rows beneath |
| Combat stat plates | Heavy **bottom** rule (inverted hierarchy vs ability plates) |
| Skills | List layout: three columns of dotted-leader rows; grouped layout: rows under each ability plate; light zebra banding, circle markers, values right-aligned |
| Write-in fields | **Dotted baselines** (Size, XP, Inspiration, HP current/temp, conditions, concentration, Equipment, Treasure, physical description) — distinct from solid borders, pen-writable |
| Tracking markers | The §3.3 idiom — circle successes / square failures (death saves), numbered squares (exhaustion), dotted write-in lines (conditions, concentration), with the frozen snapshot note |
| Attacks table | Inverted header row (black fill, white labels), zebra rows, thin separators |
| Proficiency marker | The signed §3.3 idiom — **filled circle d 4** (§16.6; diamonds are barred, round-1 F1) |
| Footer | The frozen §9 attribution, wrapped and centred, stacking downward; the right-aligned §9 page label retained |

### 16.3 Derivation rules and the idiom type scale (both paper sizes)

- Coordinates are **top-down y from the page top edge** and **x from the page left edge** — both **page-absolute** (round-3 F2: the 36 pt margin is a position, not an origin). The PDF conversion is `pdfY = pageHeight − y` (baselines) and `pdfRectY = pageHeight − y − h` (rectangles). This supersedes §2.2's content-box-relative system.
- Content margins are **36 pt** left, right and top, both sizes; the bottom **34 pt footer band** per §9 (F invariant). Content width **CW = pageWidth − 72** (A4: 523.28 pt, right edge 559.28; US Letter: 540 pt, right edge 576). Page heights per §2.1 (A4 841.89, Letter 792).
- **All horizontal extents derive from CW** (plate widths, column widths, rule extents to the right edge, table column fractions). **The vertical rhythm (every top-down y below) is identical on both paper sizes** — US Letter is the binding envelope (content ends ≤ 758 = 792 − 34); A4 carries its extra 49.89 pt as bottom whitespace above the footer band. This supersedes §2.4.
- Reference values below are A4 horizontals; Letter substitutes CW = 540 and right edge 576 in every horizontal derivation. All y values are exact for both sizes. Row heights given below are the binding rhythm. S2 implements these numbers exactly; any metric-driven deviation greater than 1 pt returns to S1 (no silent growth).

**The idiom type scale** (supersedes §3.2 in part — round-4 GD item A; §3.1 faces invariant):

| Element class | Size |
|---|---|
| Masthead name | 17 pt semibold white (floor 10 pt, §7.2 re-map) |
| Masthead right block | title 7 pt semibold white tracked 0.8 · class/level 8.5 pt white |
| Section headers | 7.5 pt semibold K, tracked 0.6 |
| Sub-headers and all box/field/plate labels | **7 pt semibold caps, tracked 0.4** (G50 on light grounds, white on K) — conforms to §3.2 box labels |
| Small print: snapshot note, marker legend, exhaustion numerals, tick note, attack header labels | **6.5 pt** — conforms to §3.2 small print; **6.5 pt remains the smallest text on any page** |
| Row names (saves, skills, passives) | 8 pt K |
| Row totals | 8 pt semibold K |
| Identity values | 8.5 pt K (floor 8 pt, §7.2) |
| Ability scores | 15 pt semibold K · modifier tab 7.5 pt semibold white |
| Combat plate values | 12.5 pt semibold K |
| Attack cells | 8 pt K (bonus/DC cell semibold) |
| Equipment items and coins line | 8 pt K |
| Feature rows | "Lv N" tag 7.5 pt semibold K · name 8.5 pt K |
| Proficiencies & languages lines | 8.5 pt K |
| Footer | 6.5 pt per §9 (invariant) |

The display sizes above are the idiom's own scale; the label and small-print classes conform to §3.2. **§7.1 shrink floors re-mapped to the idiom base sizes** (the ladder mechanism unchanged): list/body text floor 7 pt, attack-cell floor 7 pt, hit-dice pool floor 7 pt, character-name floor 10 pt, identity-value floor 8 pt.

### 16.4 Page 1 point grid (page-absolute y; A4 reference horizontals)

**Stack:** masthead 36–76 · double rule 80/84 · identity line 92–113 · Size/XP write-ins 122–131 · stats section header 139 (content 156–384) · combat section header 392 (plates 409–443, write-in row 453–462) · band headers 470 (attacks ∥ tracking content 487–592) · proficiencies & languages header 600 (content 617–641) · equipment ∥ features headers 649 (content 666–739.5) · footer band (bottom 34 pt). Content-section gaps are 8 pt throughout (the masthead-block transitions are 4/8/9 pt as listed); content ends 739.5 ≤ 758 (Letter binding) — equipment rows end 729 with the coins baseline at 739, features rows end 729.

| Element | Geometry (top-down y, pt) |
|---|---|
| Masthead band | Rect x 36, y 36, w CW, h 40, filled K. Name (ID-1) baseline y 63 (17 pt semibold, white, x 48); name area x 48 → 36 + CW × 0.58; ladder §7.2 re-mapped: shrink to the 10 pt floor, wrap to at most **2 lines** within the band (baselines 55/67 at floor — the 80-character stress case fits: ~58 characters per line at 10 pt over the name area), then truncate "…" with the full name in the §7.2 full-values block (defensive branch retained). Right block (right-aligned at right − 12): "CHARACTER SHEET" 7 pt semibold white tracked 0.8, baseline y 52; classes & level (ID-2) 8.5 pt white, baseline y 66, ladder §7.2 (floor 8 pt, truncate "…") |
| Double rule | Heavy 1.5 pt K at y 80, full CW; thin 0.5 pt G50 at y 84, full CW |
| Identity line | Four label-over-value pairs (ID-3…ID-6): pair w = (CW − 3×10)/4, gap 10, from x 36. Label baselines y 99 (**7 pt** semibold G50, tracked 0.4, upper-case): **PLAYER** (ID-3), **`terminology.race` upper-cased** (ID-4 — 'RACE' on 2014, 'SPECIES' on 2024; the value is the payload display string), **BACKGROUND** (ID-5), **ALIGNMENT** (ID-6). Value baselines y 111 (8.5 pt K), ladder §7.2 (floor 8 pt, truncate "…", full value in the continuation full-values block). 0.5 pt G50 vertical separators y 92–113 at pair boundaries (none after the last pair) |
| Size / XP write-ins | Two fields w = (CW − 20)/2, gap 20 (ID-7 SIZE at x 36; ID-8 EXPERIENCE POINTS at x 36 + (CW + 20)/2). Labels baseline y 122 (7 pt semibold G50 tracked 0.4); dotted baselines y 131 (0.7 pt K, dash [1,2] — §16.5) spanning each field. **Always blank** (owner D33 — the payload carries neither value) |
| Section header (idiom) | Label baseline y + 8 (7.5 pt semibold K, tracked 0.6); heavy 1.2 pt K rule at y + 5.5 from label end + 8 to the right edge (zone right for zone headers); thin 0.5 pt G50 rule at y + 11 full CW (zone width for zone headers); content starts y + 17. **Sub-header variant** (zones within a section): label baseline y + 6 (**7 pt** semibold G50, tracked 0.4); 0.5 pt G50 rule at y + 9 spanning the zone; rows start y + 13 |
| Stats section | Section header y 139, label **ABILITIES, SAVES & SKILLS**; shared content slot y 156–384 (h 228) for **both** D16 layouts behind `ruleset.features.groupedStats` (2014 `false`, 2024 `true` — unit-tested; no edition string, the flag is data) |
| — List layout (flag `false`) | Ability plates: six plates top y 160, h 48, w = (CW − 5×8)/6, gap 8; heavy 1.5 pt K top rule at y 160, 0.5 pt G50 border (sides + bottom); ability name (ABILITY_NAMES) baseline y 171 (**7 pt** semibold G50 centred); score baseline y 192 (15 pt semibold K centred); modifier tab rect w 30 h 11 centred, top y 196, filled K, text baseline y 204.5 (7.5 pt semibold white centred). Saves ∥ passives: two zones w = (CW − 16)/2, gap 16; sub-headers y 216 (**SAVING THROWS** left, **PASSIVE SCORES** right), rows from y 229, row h 11 — saves: 6 rows (SAVE_ROWS order) 229–295; passives: 3 rows (PASSIVE_ROWS: Perception, Investigation, Insight) 229–262. Row anatomy: marker centre (zone x + 5.5, row + 8) per §3.3; name baseline row + 9 (8 pt K) at zone x + 12; dotted leader 0.5 pt G50 dash [1,2] at row + 8.5 from name end + 4 to value x − 5; total baseline row + 9 (8 pt semibold K) right-aligned at zone right − 3. Marker legend beneath the passives, baseline y 274 (**6.5 pt** G50): "filled circle = proficient · half-filled circle = half · ringed circle = expertise". Skills: full-width zone, sub-header y **302** (**SKILLS**), rows from y 315, row h 11.5, **three columns × 6 rows = all 18 SKILL_ROWS** (column-major in SKILL_ROWS order), column w = (CW − 2×12)/3, gap 12; zebra fill 0.94 grey on odd rows (full column w, row h); name baseline row + 9 (8 pt K) at column x + 3 (+9 if marked); marker centre (column x + 5.5, row + 8.5) per §3.3; dotted leader at row + 8.5 from name end + 4 to value x − 5; value baseline row + 9 (8 pt semibold K) right-aligned at column right − 3. All 18 skills always print on page 1 — SKILL_ROWS is fixed label data, so skills never enter the continuation order (no silent cut, D7/§7.4). List content ends y 384 |
| — Grouped layout (flag `true`) | Six group plates in two rows of three, plate w = (CW − 2×10)/3, gap 10, in canonical ability order (STR/DEX/CON, then INT/WIS/CHA). Plate anatomy (top y0): heavy 1.5 pt K top rule at y0, 0.5 pt G50 border; ability name baseline y0 + 9 (**7 pt** semibold G50 centred); score baseline y0 + 24 (15 pt semibold K centred); modifier tab w 30 h 11 centred top y0 + 27, filled K, text baseline y0 + 35.5 (7.5 pt semibold white); 0.5 pt G50 hairline at y0 + 40; **save row** (y0 + 40 → y0 + 52): marker centre (plate x + 8, y0 + 48) per §3.3, label **Save** baseline y0 + 51 (8 pt K) at plate x + 14, dotted leader at y0 + 50.5 from label end + 4 to value x − 5, total baseline y0 + 51 (8 pt semibold K) right-aligned at plate right − 6; then **one skill row h 11 per governing skill** from y0 + 52 (same row anatomy, marker centre row + 8, name baseline row + 9 at plate x + 14, value right at plate right − 6); bottom pad 2. Skills under each ability per the §4.2b governing-ability map (`SKILL_ABILITY` in `view.ts` — mechanics data, identical for both rulesets): STR — Athletics (1); DEX — Acrobatics, Sleight of Hand, Stealth (3); CON — none (0); INT — Arcana, History, Investigation, Nature, Religion (5); WIS — Animal Handling, Insight, Medicine, Perception, Survival (5); CHA — Deception, Intimidation, Performance, Persuasion (4) — **18 skills in total, all printed**. Plate heights (header 40 + save row 12 + n × 11 + pad 2 = 54 + n × 11): STR 65, DEX 87, CON 54, INT 109, WIS 109, CHA 98. Row 1 top y 160, h 87 (ends 247); row 2 top y 255, h 109 (ends 364); passive strip top y **372**, h **12** (ends 384; gap 8 from row 2): three boxes w = (CW − 2×10)/3, 0.5 pt G50 border, label baseline box top + 8 = 380 (**7 pt** semibold G50 caps, left at box x + 6) — **PASSIVE PERCEPTION / PASSIVE INVESTIGATION / PASSIVE INSIGHT** — total baseline 380 (8 pt semibold K) right-aligned at box right − 6 (the same three passives as the list layout, values unchanged). The marker legend prints inside the Constitution plate's lower whitespace (its content is 54 of 87 pt), wrapped to the plate width at 6.5 pt G50. Grouped content ends y 384 |
| Combat section | Section header y 392, label **COMBAT**; plates top y 409, h 34, six plates w = (CW − 5×10)/6, gap 10: **Armour class** (CB-1, derived AC), **Initiative** (CB-2), **Speed** (CB-3), **Proficiency bonus** (CB-4, derived from total level), **Hit points** (CB-6, value "Max N", N = derived hpMax), **Hit dice** (CB-7, the pool string, ladder §7.1 floor 9 pt → re-mapped 7 pt per §16.3). 0.5 pt G50 rect border; heavy 1.5 pt K **bottom** rule at y 443 (inverted hierarchy vs ability plates); label first baseline y **418** (**7 pt** semibold G50 centred, upper-case, wraps to at most two lines within the plate by pure text fitting, leading 8); value baseline y **438** (12.5 pt semibold K centred) |
| Combat write-in row | Three fields, gaps 16, labels baseline y 453 (**7 pt** semibold G50 tracked 0.4), dotted baselines y 462 (0.7 pt K dash [1,2]) spanning each field — **all always blank** (D5/D33 pattern): (a) **Inspiration** (CB-5), field w = (CW − 32)/3 **+ 40** — label = **`terminology.inspiration` upper-cased** (owner D20: 'INSPIRATION' / 'HEROIC INSPIRATION', one line by pure text fitting, never an edition branch); the note "mark with a tick when gained" (**6.5 pt** G50, untracked) rides on the same baseline at field x + measured label width + 6 — it never wraps: the widened field guarantees the fit for both ruleset label values (worst case measures ≈ 157 pt label + note against the shipped Source Sans 3 fonts, inside ≈ 204 pt A4 / ≈ 209 pt Letter); (b) **CURRENT HP** (CB-6 current — tracker-owned), field w = (CW − 32)/3 **− 20**; (c) **TEMP HP** (CB-6 temp — tracker-owned), same width as (b) |
| Band: attacks ∥ tracking | Two zone headers y 470: **ATTACKS** (left zone x 36, w = (CW − 16) × 2/3) and **AT THE TABLE** (right zone, w = (CW − 16)/3, gap 16; §4.5 wording invariant); content from y 487. **Attacks table** (left zone): header row top y 487, h 14, filled K; labels baseline y 497 (6.5 pt semibold white, tracked 0.5) at column x + 6; columns at zone fractions 0 / 0.34 / 0.49 / 0.75 / 1 (Name, **Bonus / DC** — the L5 combined column, the payload's free-text string prints as given —, Damage, Notes — fractions per the D2 erratum, §16.10); data rows from y 501, row h 15, **four rows** (capacity unchanged) 501–561: zebra fill 0.94 grey on odd rows; cell baselines row + 10.5 (8 pt K; bonus/DC cell semibold); 0.5 pt G50 separator at each row bottom; a fifth+ entry stops at the zone bottom with the §3.3 overflow marker + "continued on page N" per §7.1. **Tracking band** (right zone, everything blank per D5/D14/D34): frozen §4.5 snapshot note, **6.5 pt** G50 wrapped to the zone width, baselines y 493/501 (leading 8, **at most 2 lines** — the wording fits in 2 lines at both sizes by pure text fitting); **death saves** per §3.3 exactly — label **DEATH SAVES** baseline y **512** (7 pt semibold G50 tracked 0.4) at zone x; successes: three empty **circles** d 9 (0.75 pt K stroke) centres y 520 at zone x + 8/+23/+38, sub-label **SUCCESSES** baseline y **533** (7 pt semibold G50 tracked 0.4) centred at zone x + 23; failures: three empty **squares** 9×9 (0.75 pt K stroke) tops y 515.5 at zone x + 68/+83/+98, sub-label **FAILURES** baseline y 533 centred at zone x **+ 87.5** (the true centre of the 68–107 span); **conditions**: label **CONDITIONS** baseline y 543 (7 pt) at zone x, dotted baseline y 551 from zone x + 58 → zone right; **exhaustion**: label **EXHAUSTION** baseline y 562 (7 pt) at zone x, N empty squares 9×9 (0.75 pt K stroke) tops y 556 at zone x + 58, step 10 — **N = `ruleset.character.exhaustionCap`** (6 on 2014, 10 on 2024; N = 10 puts the last square's right edge at zone x + 157, inside the zone) — each numbered 1…N beneath at baseline y 573 (**6.5 pt** G50 per §3.3, centred under its square); **concentration**: label **CONCENTRATION** baseline y 584 (7 pt) at zone x, dotted baseline y 592 from zone x + 72 → zone right. Band content ends y 592 |
| Proficiencies & languages | Section header y 600, label **PROFICIENCIES & LANGUAGES** (wording invariant); content from y 617: two wrapped lines (8.5 pt K, leading 10, baselines 628/638) over the full CW — armour categories, weapon categories, tools, languages, comma-separated, from the payload; overflow continues per §7.1 (capacity unchanged) |
| Equipment ∥ features & traits | Two zone headers y 649: **EQUIPMENT** (left zone x 36, w = (CW − 16)/3) and **FEATURES & TRAITS** (right zone, w = 2(CW − 16)/3, gap 16); content from y 666, row h 10.5. **Equipment**: six item rows (capacity unchanged) 666–729 — item baseline row + 9 (8 pt K) at zone x + 3 (name + qty from the inventory view), dotted baseline row + 11 (0.7 pt K dash [1,2]) from item end + 5 → zone right − 3; the **coins line** beneath the items, baseline y 739 (8 pt K) at zone x + 3 — the cp/sp/ep/gp/pp amounts from `view.coins`, the 1.6.0 wording stands. **Features & traits**: six feature rows (capacity unchanged; the seventh row is replaced by the overflow marker when the list is longer, §7.3) — "Lv N" tag (7.5 pt semibold K) at zone x + 3 + feature name (8.5 pt K) at zone x + 26, baseline row + 9, in payload order; descriptions mode per §7.5 unchanged. Content ends y 739.5 |
| Footer (every page) | The frozen §9 attribution **wording** at 6.5 pt G50 (§9 size retained), wrapped and centred within x 36 → right − 100 (leaving the page-label corner clear), baselines stacking **downward** toward the page bottom from 34 pt above the bottom at leading 8 (round-3 E1), capped so the lowest baseline stays **≥ 10 pt above the bottom**. The **right-aligned page label retained** (D9): 6.5 pt semibold black, baseline 26 pt above the bottom, right-aligned at the right edge, §9 wording `"{name ≤12 chars, …}" · p N of M`. The §9 footer **rule line is dropped** (disposition stated in §16.1; the masthead double rule carries the rule idiom) |

**New and changed fixed strings vs the 1.6.0 label set** (round-3 E3 — all own wording or mechanics terminology, no edition strings, no year literals; all route through `labels.ts` and the build-time glyph gate in S2): "CHARACTER SHEET", "SUCCESSES", "FAILURES", "Save", "mark with a tick when gained", "CURRENT HP", "TEMP HP", "ABILITIES, SAVES & SKILLS", "COMBAT", and the marker legend "filled circle = proficient · half-filled circle = half · ringed circle = expertise". Reused invariant strings (ATTACKS, AT THE TABLE, PROFICIENCIES & LANGUAGES, EQUIPMENT, FEATURES & TRAITS, SAVING THROWS, PASSIVE SCORES, SKILLS, DEATH SAVES, CONDITIONS, EXHAUSTION, CONCENTRATION, PASSIVE PERCEPTION/INVESTIGATION/INSIGHT, SIZE, EXPERIENCE POINTS, PLAYER, BACKGROUND, ALIGNMENT, the ability/skill/save vocabularies, the footer wording, the snapshot note) stay in the label set unchanged.

### 16.5 The dotted-line primitive (planned op-model extension)

The idiom's write-in baselines and row leaders are **dotted**, which the 1.6.0 op model cannot express (`LineOp` has no `dash` field — verified against `layout.ts`). S1 specifies the extension explicitly (planned, not silent growth — plans/1.6.1.md §1):

- The `line` op gains an optional `dash` field: a dash array in pt, e.g. `[1, 2]` (1 pt dash, 2 pt gap).
- Specified uses: write-in baselines **0.7 pt K, dash [1, 2]**; skill/save/equipment leaders **0.5 pt G50, dash [1, 2]**.
- `draw.ts` maps `dash` to pdf-lib's `dashArray`; absence of `dash` reproduces the 1.6.0 solid line byte-for-byte.
- No other op-model change is permitted by this amendment; any further primitive need returns to S1.

**Addendum (S1 erratum, 2026-12-20) — the complete op-model extension set.** S2 preparation surfaced knocked-out white on K fills and the zebra token gap; this addendum fixes the token set explicitly, so S2 implements exactly what is specified and nothing more:

- Two ink tokens join K/G50: **`paper`** (white, rgb 1,1,1) — used **only** for knocked-out text on K fills (e.g. the masthead name and right block, the modifier tabs, the attack header labels, and the page-2/continuation mastheads and page-3 inverted tabs), never for lines, borders or fills on white paper — and **`zebra`** (0.94 grey, rgb 0.94) — used **only** for zebra row fills (skills rows, attacks data rows and page-3 spell-list rows), never for text. G25 is dropped (§16.1).
- The dash primitive above and these two ink tokens are the **complete** op-model extension set of this amendment. The §16.3 page-absolute coordinate conversion (`pdfX = x`, `pdfY = pageHeight − y`, `pdfRectY = pageHeight − y − h`) and the §16.3 geometry (margins 36 pt both sizes, CW = pageWidth − 72, one identical vertical rhythm) are specification changes already stated in §16.1/§16.3 — S2 implements them in `draw.ts`/`layout.ts` as specified, and the S2 diff maps every changed file to its spec section. The §16.3 idiom type scale replaces the §3.2 display sizes in `layout.ts`'s scale constants as tabulated.
- Any further primitive or token need returns to S1.

### 16.6 Markers (signed §3.3 idiom retained)

Proficiency markers remain the **§3.3 signed idiom: filled circle d 4** (`markerProficient` in `layout.ts`; expertise = circle d 3.5 in a 6.5 pt ring; half = circle d 5 left-half-filled; overflow = 4 pt filled triangle + "continued on page N"). The first 1.6.1 mockup used filled diamonds; the round-1 legal review **returned** them (F1) — the 2024 official form uses diamond pips in the same role, and binding decision L8 plus P1.2 binding condition 2 classify diamond pips as not-allowed. Diamonds are barred from spec and renderer; the circle idiom is the signed marker. **Death saves follow §3.3 exactly: circle successes / square 9 pt failures** (0.75 pt outline, empty) — the round-2 mockup drew squares for both, a mockup deviation recorded here; the spec follows §3.3 (legal round-4 O6 noted the mockup/spec difference; the spec governs S2 and G7.1 verifies the built result). Exhaustion steps are numbered squares 9 pt (1…N, N = `exhaustionCap`, numerals at 6.5 pt per §3.3); slot circles keep their §6 counts. Record: [legal/character-sheet-pdf-1.6.1-design-review.md](../legal/character-sheet-pdf-1.6.1-design-review.md).

### 16.7 Pages 2–3 and continuation pages (explicit inventory + idiom application)

**Page 2 (the character) — section inventory, in order** (capacities and presence rules per §5 unchanged): SP-1 species traits (heading = **`terminology.race` upper-cased + " TRAITS"** — "RACE TRAITS" / "SPECIES TRAITS"; trait **names only** in both descriptions modes, **with size/speed/darkvision lines where the payload carries them** (the §5 content behaviour, carried per §16.8); **widens to full CW when neither SP-2 nor SP-3 prints**); SP-2 origin feat (**only when `ruleset.features.backgroundFeat`** — 2024); SP-3 weapon mastery (**only when `ruleset.features.weaponMastery`** — 2024; rows "weapon — mastery" from the payload's mastery picks, **unpicked slots print the payload's hand marker** (the §5/C0.3 C-7 behaviour, carried per §16.8); presence invariant: both flags false on 2014, both true on 2024, unit-tested; the fill rule of §5 covers any hypothetical mixed case); BG-1 background (background name + the ability-increases line **only when `ruleset.features.backgroundAbilityScores`** — 2024 — then the free-text field); PS-1 personality (TRAITS / IDEALS / BONDS / FLAWS blocks); AP-1 appearance; AL-1 allies; PD-1 physical description (owner D18 — six **blank** write-in entries AGE / HEIGHT / WEIGHT / EYES / SKIN / HAIR as dotted baselines); **TR-1 treasure (owner D19 — blank dotted write-in lines; page 2 ONLY** — the round-3 draft wrongly duplicated treasure on page 1, corrected here and in §16.4)**; AT-3 attunement (owner D19 — three blank dotted lines matching `MAX_ATTUNED = 3`); EF-1 extra features. Idiom application: the same masthead band (right block identical to page 1), section headers per §16.4 for every section, write-ins as dotted baselines per §16.5, free text per the §7.1 ladder in the idiom's text style.

**Page 3 (spellcasting) — inventory** (existence rule D6 unchanged — printed iff the payload carries any spells or slots): SC-1 casting stats (one stat box per casting class, up to three; the "GRANTED SPELLS" origin-line variant per §6); SL-1 slots (the standard nine-column table, the combined-pool heading, and the pact-magic box variants per §6 — slot circle counts unchanged); SL-2 spell list (per-class blocks in payload order, level groups Cantrips/1st–9th with the payload's change-timing labels). Idiom application: section headers per §16.4; the spell list uses the attacks-table idiom (inverted header row, zebra rows, thin separators); slot circles re-styled to the plate grammar (heavy top rule, inverted value tab).

**Continuation pages (page 4+):** masthead band with the §7.3 wording — "CONTINUED — {character name, truncated per §7.2}" knocked out white at the left, "sheet page N of M" in the right block; section headers "… (continued)" in the §7.3 fixed order (**Features & traits → Attacks → Proficiencies & languages → Equipment → Background → Personality → Appearance → Allies → Extra features → Casting stats → Spell list**); two text columns for list-type sections and one full-width column for prose sections per §7.3, re-mapped to CW fractions; the §7.1 overflow ladder unchanged; footer on every page.

**Binding gate (round-3 F3):** the detailed page 2–3 and continuation **point coordinates** are finalized in S2 and **re-signed by the Legal Compliance Checker before any S3 evidence** (the P2.1-step-6 pattern). S3.1 and S3.2 depend on that re-sign; G7.1 re-verifies all pages of the built result. Recorded here, in §16.10, and in [plans/1.6.1.md](../plans/1.6.1.md) (S2 steps, S3 depends-on). The round-2 legal sign-off covers the page-1 idiom; this rework's page-1 grid is submitted for round-5 sign with this document.

### 16.8 What does not change

- The **content contract** (§1): same payload, same sections, same order; `view.ts` unchanged.
- **Carry rule (round-4 GD item B):** box content behaviours of §4–§7 **not re-specified in §16.4/§16.7 remain in force unchanged** — including the CB-1/CB-2 by-hand markers (`acByHand` / `initiativeByHand` in `view.ts`: the value prints its marker), the SP-3 hand marker for unpicked mastery slots, and the SP-1 size/speed/darkvision lines. Silence in the re-specification is not a removal.
- **Capacities unchanged** (the restyle re-draws, it does not re-cut): 4 attack rows + overflow marker; 6 equipment rows + the coins line; 6 feature rows + marker row; all 18 skills, 6 saves, 3 passives on page 1 in both layouts; 3 + 3 death-save markers; N exhaustion squares; 2 proficiencies-&-languages lines; the page model (D6: page 3 iff spells/slots; L1: 3 content pages + continuation); the §7.3 continuation order.
- **D16** (two stats-row layouts behind `ruleset.features.groupedStats`) — both specified in §16.4, flag unchanged. **D20** (`terminology.inspiration`) — the combat write-in label, §16.4. **D33**: Size/XP still print blank (dotted baselines are the write-in idiom for the same blank fields). **D34**: rest state still prints blank. **D18/D19**: physical description, treasure, attunement still blank write-ins.
- The **ruleset data keys** — all already exist, none added by this amendment: `terminology.race` (ID-4, SP-1), `terminology.inspiration` (CB-5), `features.groupedStats` (stats layouts), `features.backgroundFeat` (SP-2), `features.weaponMastery` (SP-3), `features.backgroundAbilityScores` (BG-1), `ruleset.character.exhaustionCap` (exhaustion squares). No rules number changes; the Game Designer re-verifies every key at re-review.
- The **C5.2 renderer contract** (determinism, glyph gate, byte budget) and **C5.3 route contract** — inherited unchanged; the route file is not touched.
- The **frozen footer wording**, its every-page presence and the right-aligned page label (D9); the **blank D14 band** with its frozen snapshot note; the **no-edition-string / no-year-literal** rules for `apps/server/src/pdf/`; the **data rule** (no rules text in fixtures or evidence); §7.1/§7.2 ladders (re-mapped to the masthead, identity line and idiom base sizes per §16.3), §7.4, §7.5, §8, §10, §11.

### 16.9 Provenance and distinguishability (C0.2 §3)

- **No third-party reference file informed any element or coordinate** (D35 provenance rule): not the WotC forms, not the Heroquill sheets, not the relabeled copies verified in-session not to be the owner's work. The design was drawn from scratch in-session; the generating script is preserved outside the repository (`/home/baetensjan/cn-1.6.1-design-review/mockup-script-reference.mts`).
- **Deliberate distinctions from the official forms** (each verified in the round-2 legal review): inverted full-width masthead instead of name boxes/banner plates; rule-based section headers instead of boxed/chamfered headers; heavy-top vs heavy-bottom plate grammar; **circle markers per the signed §3.3 idiom** (diamonds barred, round-1 F1); dotted write-in baselines instead of the forms' line boxes; dotted-leader zebra skill rows; inverted table header rows; no corner art, frames, watermarks, banners or imitated colour scheme; monochrome only.
- The result must remain **clearly distinguishable from the official form** — this section's geometry is the specification of that distinguishability, and the G7.1 built-result re-verification checks it.

### 16.10 QA sign-off (S1)

**Round-3 disposition (rework applied, commit `cc1961d`):** legal F1–F3 and E1–E3 fixed (one accurate supersession list identical in §16.1 and the header; page-left-edge x; the binding S2 legal re-sign gate for page 2–3 coordinates before S3 evidence, in §16.7 + plan S2 step 2 + S3 depends-on; footer wrap downward with the ≥ 10 pt floor; leaders at value x − 5; the new-fixed-string list routed through `labels.ts` + glyph gate); Game Designer round-3 items all fixed (full page-1 inventory restored; both D16 layouts with all 18 skills; treasure page 2 only; data keys enumerated; death saves per §3.3; explicit page 2/3 inventories; British spelling).

**Round-4 disposition (this revision):**

| Finding | Disposition |
|---|---|
| Legal round 4: **SIGNED**, observations O1–O8 | O1 gaps wording → stack line reworded ("content-section gaps 8 pt; masthead-block transitions 4/8/9 as listed" — corrected in the round-5 recording pass after legal N1/GD nit v caught the stale 4/12/10); O2 skills rows 315 vs sub-header +13 → skills sub-header moved to y 302 (302 + 13 = 315); O3 grouped row2→strip gap 6 pt → strip top y 372, h 12 (gap 8, ends 384); O4 exhaustion right edge → "zone x + 157"; O5 739.5 derivation → stated in the stack line; O6 death-save mockup/spec difference → recorded in §16.6, spec governs; O7 header/§16.1 compression → accepted as a non-blocking wording nit (lists substantively identical); O8 footer first baseline at the band edge → noted, no overlap (Letter content ends 52.5 pt above the bottom) |
| GD round 4 item B (blocking): payload-conditional print behaviours with no spec home | Carry rule added to §16.8 (CB-1/CB-2 by-hand markers, SP-3 hand marker, SP-1 size/speed/darkvision lines remain in force); SP-1 and SP-3 behaviours also enumerated explicitly in §16.7 |
| GD round 4 item A (cross-flagged to legal): type-scale contradiction | §3.2 listed **superseded in part** in §16.1 + header; the idiom scale tabulated in §16.3 with **label-class text raised to 7 pt and small print to 6.5 pt — both conforming to §3.2 classes; 6.5 pt remains the smallest text on any page**; §7.1 floors re-mapped to the idiom base sizes; vertical clearances re-derived for the raised sizes (identity baselines 99/111, combat label/value 418/438, death-save label 512, sub-labels 533, snapshot note capped at 2 lines) |
| GD round 4 nits (i)–(iv) | (i) skills sub-header y 302; (ii) strip top 372 h 12 (gap 8); (iii) gaps wording fixed; (iv) FAILURES sub-label centred at zone x + 87.5 |

| Role | Verdict | Record |
|---|---|---|
| Legal Compliance Checker (C0.2 §3 re-sign of the amended spec) | Round 3: RETURNED (F1–F3, E1–E3) · Round 4: SIGNED (O1–O8) · **Round 5: SIGNED** — item A (type scale) and item B (carry rule) verified with real font-metric measurements against the shipped TTFs; nits N1–N5 recorded, none blocking | [legal/character-sheet-pdf-1.6.1-design-review.md](../legal/character-sheet-pdf-1.6.1-design-review.md) rounds 3–5 |
| Game Designer (ruleset keys, no rules number changed, content contract intact) | Round 3: FAIL (content completeness) · Round 4: FAIL narrow (item B blocking; item A cross-flagged; nits i–iv) · **Round 5: PASS** — item B disposed via the §16.8 carry rule (every payload-conditional behaviour `view.ts` exposes covered), item A disposed, nits (i)–(iv) verified fixed, full y-chain and stack arithmetic re-verified; residual nits (v)–(vii) non-blocking | recorded here; companion notes in the legal review file rounds 4–5 |

**Residual nits accepted for the S2 errata pass (non-blocking, recorded by both round-5 reviewers):** legal N1 / GD (v) stale "4/12/10" parenthetical — **fixed in this recording pass** (now 4/8/9, here and in the stack line); legal N3 combat-label baseline ambiguity — **fixed** ("first baseline y 418"); legal N4 tick-note figure — **fixed** (measured ≈ 157 pt against the shipped fonts); GD (vii) hit-dice floor missing from the §16.3 re-map list — **fixed**; legal N2 / GD (vi) the 7 pt gap before the SKILLS sub-header (saves end 295 → 302) vs the 8 pt intra-slot rhythm — accepted, within the §16.3 "> 1 pt returns to S1" tolerance and forced by the 384 slot end; legal N5 attack header labels 6.5 pt semibold vs the small-print Regular weight — accepted (size class conforms; §3.2 itself permits semibold 6.5 pt for the page label).

**Addendum sign-off (2026-12-20):** the §16.5 addendum (the complete op-model extension set: dash + `paper` + `zebra`) was signed narrow by both rows — legal SIGNED (monochrome-clean, exactly covers every white-text and zebra-fill usage, reconciles the §16.1 ink sentence with the signed §16.4) and Game Designer SIGNED (every usage covered, completeness verified against the op model). Their wording nits are applied in this errata pass (M1 attribution, M2/GD-1/GD-2 parenthetical lists extended, GD-3 grouped tab "filled K"). **Tracked for the S2 page-2/3 coordinate re-sign (GD addendum nit 4):** the page-3 slot-table separator ink — G25 is dropped amendment-wide, so the §16.7 finalization pins it (recommendation: G50, matching §16.4's attacks separators); the `g25` code token is removed at that point.

_S1 is signed by both rows (2026-12-20). S2 (renderer restyle) is unblocked; S3 evidence is additionally blocked until the S2 legal re-sign of the detailed page 2–3 coordinates (§16.7 gate). The three-try rule was reached exactly: round-3 draft returned, round-4 rework returned narrow by the Game Designer, round-5 revision signed by both._

**Erratum sign-off (2026-12-21) — S3.1 defect D2, the attacks-table Damage column (narrow; both rows SIGNED before any implementation).** S3.1 golden-image evidence found an S2-introduced regression: on A4 the Damage column (zone fraction 0.20, cell fit width colW − 12 ≈ 55.6 pt) truncated `1d6+2 bludgeoning` at the 7 pt floor (`1d6+2 bludgeoni…`), losing the damage type — rules content — with no recovery path (the attack-cell code discards `fitOneLine`'s `truncated` flag; §7.2 full-values covers identity fields only), where 1.6.0 printed the full string on both sizes — a content-contract regression. Owner decision 2026-12-21: widen the Damage column by narrow errata signed by both rows before implementation (the reduce-padding / lower-floor / full-values alternatives not chosen). **The attacks-table zone fractions change from 0 / 0.40 / 0.55 / 0.75 / 1 to 0 / 0.34 / 0.49 / 0.75 / 1** — Name 0.40 → 0.34, Bonus / DC 0.15 unchanged, **Damage 0.20 → 0.26**, Notes 0.25 unchanged; all other attacks-table geometry (header row y 487 h 14, labels baseline 497 at column x + 6, rows 501–561 h 15, zebra, G50 separators, capacity 4 + overflow marker) and the continuation-page attacks list (full-column wrapped rows) are unchanged. Measured against the shipped Source Sans 3 metrics with the project's own `text.ts`/`fitOneLine` (scripts outside the repo): A4 Damage fit width 55.6 → 75.9 pt (Letter 57.9 → 78.8 pt); all seven unique fixture damage strings print in full at the 8 pt base on both sizes (worst `1d6+0 bludgeoning` 64.2 pt at 8 pt, 11.8 pt A4 slack); a 62-string realistic battery (21 weapon names, 11 bonus/DC strings incl. future L5 DC entries, 16 damage strings, 14 property notes) plus the Game Designer's independent 66-string battery show **no new truncation and no ladder-size drop in any cell on either size** — the width is taken from Name (fit 123.3 → 103.0 pt A4, ≈ 2.6× the worst fixture name `Quarterstaff` 40.2 pt), not from Notes: Notes-taking alternatives (…/0.80/1, …/0.78/1) were measured and rejected for new property-note truncations (`two-handed, versatile`, `finesse, thrown 20/60`, `two-handed, heavy`, `ammunition 50/150`). The `BONUS / DC` head (37.4 pt tracked + 12 pt padding = 49.4 pt) still fits its unchanged 50.7 pt A4 column. Cell fit behaviour otherwise unchanged (§7.1 ladder as re-mapped by §16.3: 8 → 7 pt in 0.5 pt steps, then ellipsis); the discarded-`truncated`-flag recovery gap for cells that still overflow **is recorded here as a backlog item**. **Signed narrow:** Legal Compliance Checker **SIGNED** 2026-12-21 (fractions pinned 0 / 0.34 / 0.49 / 0.75 / 1; nits N1–N3 non-blocking — N1 the L5 parenthetical preserved in the §16.4 edit, applied; N2 name size-drop acceptability confirmed by the Game Designer at sign-off, no fixture or battery name regresses; N3 Bonus-column slack precision, immaterial) · Game Designer **SIGNED** 2026-12-21 (same fractions pinned; all seven fixture damage strings full at the 8 pt base on both sizes; zero new truncations, zero size drops, zero remaining truncations across 27 fixture cells + an independent 66-string battery; no rules number or data key changed; L5 semantics untouched; record nits applied — battery count 62, §7.1 ladder wording, backlog wording). Record: [legal/character-sheet-pdf-1.6.1-design-review.md](../legal/character-sheet-pdf-1.6.1-design-review.md) (D2 erratum review).
