# Character sheet PDF layout (Task C0.6)

| | |
|---|---|
| Task | C0.6 in [PROJECT.md §6c](../PROJECT.md); [1.5 plan §4 wave 2](../plans/1.5.md) |
| Date | 2026-12-17; inputs: [character-sheet.md](character-sheet.md) (C0.4), [character-rules.md](character-rules.md) (C0.3), [pdf-engine-spike.md](../qa/pdf-engine-spike.md) (C5.1), [character-sheet.md (legal)](../legal/character-sheet.md) (C0.2) |
| Owner / QA | UI Designer / Legal Compliance Checker, Game Designer |
| Status | Design for C5.2 (renderer) and C5.3 (endpoint). No code in this task. QA pass 1 applied 2026-12-17 (verdict: acceptable as wave-2 evidence): legal sign-off granted — the §9 footer wording is frozen — and the pass's findings were applied as specification corrections. D8–D12 decided by the owner at C0.7 (2026-12-16, PROJECT.md §8): D10 confirms pdf-lib; D12 accepts the brief's position with one change — **PDF descriptions default ON** (§1, §7.5). The sign-off of the Legal Compliance Checker against §12 is an acceptance criterion. |
| Format | Follows [tracker-ui.md](tracker-ui.md) (decisions table, box inventory) and [phone-layout.md](phone-layout.md) (decision-table style) |

This document is the complete layout specification of the exported character-sheet PDF. It is an
**original design that follows the familiar arrangement** — abilities, skills, saves, combat numbers,
features, spells — in our own boxes, proportions, wording and typography. Nothing is copied from the
official WotC form: no art, no logos, no licensed fonts, no decorative frames, no distinctive wording
([C0.2 §3](../legal/character-sheet.md)). All dimensions are in **PostScript points (pt)**, all text is
black-and-white print-safe, and every box's coordinates are given so C5.2 can implement the grid without
further design work.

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

Δ divides exactly: page 1 has 5 gaps (each becomes 17.978 pt), page 2 has 3 (24.63 pt), page 3 has 2
(32.945 pt). Row heights never change; only the gaps grow, so a section's internal coordinates never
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

Stack (Letter reference; gaps 8 pt, A4 per §2.4):

| y | h | Row |
|---|---|---|
| 0 | 68 | Identity band |
| 76 | 296 | Stats row: abilities / saves + passive / skills |
| 380 | 78 | Combat row |
| 466 | 104 | Attacks (left) · Play-tracking band (right) |
| 578 | 40 | Proficiencies & languages strip |
| 626 | 96 | Equipment (left) · Features & traits (right) |

### 4.1 Identity band

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| ID-1 Character name | 0 | 0 | 208 | 68 | SS3R | 20 | Label "CHARACTER NAME" (SS3SB 7 caps) at top; value centred; shrink rule §7.2 |
| ID-2 Classes & level | 216 | 0 | 176 | 32 | SS3R | 10 | e.g. "Fighter 5 (Champion)"; multiclass "Fighter 5 / Wizard 5"; subclass in brackets when chosen |
| ID-3 Player | 400 | 0 | 120 | 32 | SS3R | 10 | Player display name |
| ID-4 Species | 216 | 36 | 120 | 32 | SS3R | 10 | **Label = `ruleset.terminology.race`**, printed as given ('Race' on 2014, 'Species' on 2024 — §10); the value is the payload's display string — the merged "Elf (Drow)" on 2014, the species name on 2024 |
| ID-5 Background | 344 | 36 | 112 | 32 | SS3R | 10 | Background display name |
| ID-6 Alignment | 464 | 36 | 56 | 32 | SS3R | 10 | Alignment text |

**Identity overflow (ID-2…ID-6):** these fields overflow realistically — a multiclass string such as
"Fighter 5 (Champion) / Wizard 5 (Evocation)" (43 chars, ~195–215 pt at 10 pt) does not fit ID-2's
176 pt. All identity values follow the same ladder as the name (§7.2): shrink to an 8 pt floor, then
truncate with "…", with the full value printed in the full-values block on the first continuation page.

### 4.2 Stats row (y 76, h 296)

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| ST-1 Ability scores | 0 | 76 | 168 | 296 | — | — | Heading "ABILITY SCORES" (SS3SB 10 caps, y 76–92). Six boxes 80 × 84 at x {0, 88}, y {96, 188, 280}: ability name (SS3SB 8 caps, centred, top), score (SS3R 20, centred), modifier (SS3R 13, centred, bottom) |
| ST-2 Saving throws | 176 | 76 | 168 | 172 | — | — | Heading "SAVING THROWS" y 76–92; six rows h 25 at y 96: marker (§3.3) at x 184, save name (SS3R 8.5), total (SS3SB 10, right-aligned at x 336) |
| ST-3 Passive scores | 176 | 256 | 168 | 116 | — | — | Heading "PASSIVE SCORES" y 256–272; three rows h 30 at y 276 (Perception, Investigation, Insight): name SS3R 8.5, total SS3SB 10 right |
| ST-4 Skills | 352 | 76 | 168 | 296 | — | — | Heading "SKILLS" y 76–92; eighteen rows h 15 at y 94 (last ends 364): marker, skill name (SS3R 8.5), total (SS3SB 10 right at x 512); legend line at y 365 (6.5 pt, ends 372 at the box edge) |

### 4.3 Combat row (y 380, h 78)

Seven boxes, label (SS3SB 7 caps) at top, value centred below:

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| CB-1 Armour class | 0 | 380 | 64 | 78 | SS3R | 20 | Derived AC (C0.3 §13: item AC derived; feature formulas print with their warning marker) |
| CB-2 Initiative | 72 | 380 | 64 | 78 | SS3R | 20 | Derived (Dex); feat bonuses carry their by-hand marker (C14-C4) |
| CB-3 Speed | 144 | 380 | 64 | 78 | SS3R | 20 | Feet, from the species data |
| CB-4 Proficiency bonus | 216 | 380 | 64 | 78 | SS3R | 20 | Derived from total level (C0.3 §6) |
| CB-5 Inspiration | 288 | 380 | 64 | 78 | — | — | **Blank** 12 pt square, 0.75 pt outline, centred — tracker-owned (C0.4 §2), printed blank |
| CB-6 Hit points | 360 | 380 | 96 | 78 | — | — | "Max N" (SS3SB 10, N = derived hpMax); two write-in lines beneath: "Current ____", "Temp ____" (labels SS3SB 7, lines 0.5 pt G50) — hpCurrent/hpTemp are tracker-owned, printed blank |
| CB-7 Hit dice | 464 | 380 | 56 | 78 | SS3R | 13 | The hit-dice pool, e.g. "3d8"; mixed pools "3d8 + 2d6" shrink to floor 9, then continue (§7) |

### 4.4 Attacks and the play-tracking band (y 466, h 104)

| Box | x | y | w | h | Font | Size | Content |
|---|---|---|---|---|---|---|---|
| AT-1 Attacks | 0 | 466 | 344 | 104 | — | — | Heading "ATTACKS" y 466–482; column heads y 482 (SS3SB 7 caps): Name x 4 w 124, Bonus x 132 w 40, Damage x 176 w 90, Notes x 270 w 70; four rows h 18 at y 494 (SS3R 9): weapon name, attack bonus, damage string, property/notes. Attacks are a view over the inventory (C0.4 §4). A fifth+ entry stops at the box edge with the overflow marker at y 566 |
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

Stack (Letter):

| y | h | Row |
|---|---|---|
| 0 | 132 | Species traits · Origin feat · Weapon mastery |
| 140 | 188 | Background · Personality |
| 336 | 156 | Appearance · Allies |
| 500 | 222 | Extra features |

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
| EF-1 Extra features | 0 | 500 | 520 | 222 | SS3R 9.5 | — | Heading "EXTRA FEATURES"; the payload's free-text extra-features field (typed by the player for anything outside the structured lists). Distinct from the overflow of FT-1, which goes to a continuation page (§7), never here |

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

Rule for C5.2: if a future ruleset difference needs a new box or label, it arrives as a new
`RulesetFeatures` flag or `terminology` key plus a payload field — never as an edition comparison in
the PDF folder.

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
| Not allowed: reproducing the WotC form's layout/ornament/decoration closely enough to be mistaken for it | ✓ No WotC form element is reproduced; nothing in this document references the official form's expression; the Legal Compliance Checker verifies independence from §2–§9 of this spec |
| Allowed: our own wording for labels, headings, instructions | ✓ Every string is listed in §3.2–§3.4, §4–§6 and §10; game terms are uncopyrightable mechanics terminology; no slogan or distinctive instruction of the official form appears |
| Not allowed: WotC's distinctive wording and slogans | ✓ None present (§3.4 wording rule) |
| Allowed: plain black-and-white, A4 and US Letter | ✓ §2.1, §2.5: K/G50/G25 only, both page sizes, margins ≥ 36 pt |
| Not allowed: any WotC logo, wordmark, cover art, sheet artwork or licensed font | ✓ No logos or art exist in the design; fonts are Source Sans 3 + Noto Sans SC, both SIL OFL 1.1 (§3.1), notices per C0.2 §6 |
| Allowed: blank tracking boxes as simple squares and lines, printed empty | ✓ §4.5: circles, squares and hairlines only — no pip graphics, no distinctive death-save or pip-box styling; all printed blank with the snapshot note |
| Not allowed: copying the official form's distinctive tracking graphics | ✓ §3.3 defines our own plain-geometry markers |
| Allowed: attribution + trademark footer | ✓ §9: the C0.2 §7 wording, finalised, on every page |
| Not allowed: any statement or implication the sheet is official, licensed or endorsed | ✓ The footer states "unofficial fan project"; the pipeline, file names and copy never imply otherwise |

The **Legal Compliance Checker signs off against this table**; the sign-off is an acceptance criterion of
C0.6. The C0.2 §9 checklist items for C5.2/C5.4 (footer on every rendered page, OFL-only embedding,
notices updated, no rules text in fixtures) carry forward unchanged.

## 13. Notes for the owner (C0.7)

**Awareness, not a defect (QA pass 1):** PROJECT.md §6c task C5.2 describes the renderer as producing
"one to three pages". This design's continuation pages supersede that phrase: the page count is what
the payload dictates — three pages for a typical caster, two for a non-caster, and **four or more for
the stress cases** (the 40-feature character: 3 + 1 continuation; a 200-character name adds a
full-name block). No layout change is needed; the owner decided D8–D12 at C0.7 (2026-12-16), so this
stands as a reading note for the C5.2 acceptance wording (or an amendment of PROJECT.md at its next
scheduled edit).

## 14. Implementation notes (C5.2)

The renderer is implemented; this section records, for C5.4's print pass, the points where the
implementation and the letter of this spec were reconciled. "Accepted deviation" means the renderer's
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
