# Character-sheet PDF layout revision (release 1.6) — sample analysis and technical design

| | |
|---|---|
| Task | Release 1.6 in [PROJECT.md §6f](../PROJECT.md) (commissioned 2026-12-16, from the C5.4 print check); feeds task P2.1 of [plans/1.6.md](../plans/1.6.md) |
| Date | 2026-12-20; the owner's sample PDFs arrived 2026-12-18 in `docs/sample/` |
| Inputs | `docs/sample/Character_Sheet_2014.pdf`, `docs/sample/Character_Sheet_2024.pdf` (owner's reference copies — **gitignored, not in the repository**); [character-sheet-pdf.md](character-sheet-pdf.md) (the 1.5 as-built layout spec, C0.6); [../legal/character-sheet.md](../legal/character-sheet.md) (C0.2 brief); [../qa/character-pdf-check.md](../qa/character-pdf-check.md) (C5.4); the renderer in `apps/server/src/pdf/` |
| Owner / QA | Senior Project Manager (this analysis) · direction reviewed by Legal Compliance Checker and UI Designer; owner decisions OD1–OD7 decided 2026-12-20 (§7) |
| Status | **Direction decided by the owner 2026-12-20** (OD1–OD7 → [PROJECT.md §8](../PROJECT.md) D16–D22; §7 below records each answer; D17 amended by D33 and the rest-state question settled by D34, both 2026-12-20). **P1.1 accepted and P1.2 signed 2026-12-20** ([legal review](../legal/character-sheet-pdf-1.6-direction-review.md); QA verification in [../qa/sample-analysis-verification-1.6.md](../qa/sample-analysis-verification-1.6.md)). The detailed re-specification of [character-sheet-pdf.md](character-sheet-pdf.md) is task P2.1 (wave 2, next). Nothing here changes code. |

## 1. What the samples are, and how they may be handled

Both files are the **official Wizards of the Coast character forms**, provided by the owner as the
design reference for the 1.6 layout revision (§6f). Facts established by inspection (poppler
`pdfinfo`/`pdftotext`/`pdftoppm`, pypdf field enumeration):

| | `Character_Sheet_2014.pdf` | `Character_Sheet_2024.pdf` |
|---|---|---|
| What it is | The 2014 (5e) official character sheet | The 2024 official character sheet |
| Pages | 3 (table sheet · story · spellcasting) | 2 (table sheet · spells + story merged) |
| Page size | 612 × 792 pt (US Letter) | 603 × 774 pt (neither A4 nor Letter) |
| Creator / producer | Adobe InDesign CS6 (Macintosh) / Adobe PDF Library 10.0.1, created May 2014 | Adobe InDesign 19.3 (Macintosh) / Adobe PDF Library 17.0, created May 2024 |
| Interactivity | AcroForm with JavaScript: 334 form fields (212 named text/button fields + 122 checkboxes) — the fillable official form | None (print-only) |
| Tagged | Yes | No |
| Size | 356 KB | 16.4 MB (artwork-heavy) |
| Footer | WotC trademark/copyright line + a photocopy-permission sentence (paraphrased here; wording not reproduced), on all 3 pages | WotC trademark/copyright line + illustrator credit + a print code, on **page 2 only** — page 1 carries no footer (text extraction plus a 150-dpi bottom-strip render, 2026-12-20 QA pass) |

**Handling rules for 1.6 (binding on every task):**

1. The samples are **reference-only**. `docs/sample/` is listed in `.gitignore` (owner's change,
   2026-12-18); the files are never committed, embedded, shipped, or rendered into evidence.
2. **No tracing, no measuring-to-reproduce.** The revised grid is derived from our own content
   needs (§6); sample geometry may inform proportions as *facts about what players expect*, never
   as coordinates copied into the spec.
3. This document records **facts** (section inventories, field groupings, metadata). It
   deliberately reproduces no artwork, no distinctive arrangement drawing, and no footer wording
   of the samples.
4. The Legal Compliance Checker re-signs the result against [C0.2 §3](../legal/character-sheet.md)
   — twice: on this direction (task P1.2) and on the re-specified layout (task P2.1), per §6f.

## 2. The 2014 sample — section inventory

**Page 1 (the table sheet).** Header banner: character name (prominent, left) with class & level,
background, player name, race, alignment, experience points. Left column: the six ability scores
(score + modifier each), inspiration, proficiency bonus. Middle: saving throws (6 rows, proficiency
circles), skills (one list of 18, each tagged with its governing ability), passive Wisdom
(Perception); armour class / initiative / speed boxes; hit-point maximum, current and temporary
hit points; hit dice (total); death saves (success/failure circles); an attacks & spellcasting
table (name / attack bonus / damage-type). Right column: personality traits, ideals, bonds, flaws
(four boxes) and a large features & traits box. Bottom: other proficiencies & languages; equipment
with CP/SP/EP/GP/PP coin boxes.

**Page 2 (the story).** Character name header; a physical-description band (age, height, weight,
eyes, skin, hair); character appearance (with an image well); allies & organizations (with a
faction name and symbol well); character backstory; additional features & traits; treasure.

**Page 3 (spellcasting).** Spellcasting class, ability, save DC, attack bonus; a cantrips block;
spell levels 1–9 arranged in three columns, each level with slots-total / slots-expended and
spell-name write-in lines.

## 3. The 2024 sample — section inventory

**Page 1 (the table sheet).** Top identity band: character name, background, species, class,
subclass, level (in a circle), XP; armour class (in a shield-shaped box) with a separate shield
field; hit points (temp / current / max); hit dice (spent / max); death saves (diamond pips).
Proficiency bonus; the six abilities in a two-column arrangement, **each ability box carrying its
own saving throw and its governing skills** (e.g. Intelligence with Arcana, History, Investigation,
Nature, Religion; Strength with Athletics; Constitution with none); initiative, speed, size,
passive Perception boxes; a weapons & damage cantrips table (name / attack bonus **or** DC /
damage & type / notes); a large two-column class features box; heroic inspiration; equipment
training & proficiencies (armour categories, weapons, tools); species traits and feats boxes.

**Page 2 (spells + story merged).** Spellcasting ability/modifier, save DC, attack bonus; a spell
slots grid (levels 1–9, total/expended pips); a flat cantrips & prepared spells **table** (~30
rows: level / name / casting time / range / concentration-ritual-material flags / notes); and a
right column with appearance, backstory & personality (with an alignment line), languages,
equipment (with magic-item attunement slots) and coins.

## 4. Comparison: the samples against each other and against the shipped 1.5 layout

The 1.5 column summarises [character-sheet-pdf.md](character-sheet-pdf.md) as built (C5.2/C5.4).
The last column is the lesson 1.6 should take — detailed decisions in §6.

| Topic | 2014 sample | 2024 sample | Shipped 1.5 layout | Lesson for 1.6 |
|---|---|---|---|---|
| Page model | 3 pages | 2 pages (merged) | 3 content pages + continuation pages | Keep 3 + continuation (L1); the 2024 merge leaves no room for what our payload carries |
| Identity fields | name, class & level, background, player, race, alignment, **XP** | name, background, species, class, subclass, level, **XP** | name, classes & level (subclass in brackets), player, species/race, background, alignment | Both samples carry XP; ours does not — payload question, owner decision (L3) |
| Size | absent | own box | absent | Candidate addition; species data carries size (L3) |
| Armour class | single box | AC + separate shield field, shield-shaped box | single AC box | Keep a single plain AC box; no shaped box, no separate shield field (L4, legal) |
| Skills presentation | one list of 18 with ability tags | **grouped under each ability**, with that ability's save | one list of 18 (ST-4) + separate saves box (ST-2) | The main revision candidate (L2) |
| Passive scores | passive Wisdom only | passive Perception only | three passives (Perception, Investigation, Insight) | Ours is a superset; keep |
| Inspiration label | "Inspiration" | "Heroic Inspiration" | "Inspiration", printed blank | The 2024 label arrives as ruleset terminology data if wanted — no such key exists today (L4) |
| Features grouping | one features & traits box | class features + feats + species traits, separate | features & traits (p1) + species traits / origin feat / weapon mastery / extra features (p2) | Ours already separates by origin; the samples confirm players expect the separation — keep |
| Attacks | name / atk bonus / damage-type | name / atk bonus **or DC** / damage & type / notes; cantrips merged in | name / bonus / damage / notes (AT-1) | Adopt the combined "bonus / DC" column idea (L5); merging cantrips in needs payload data — out of scope |
| Hit dice | total | spent / max | pool string (max); spent stays blank (tracker-owned) | Keep; D14 ownership unchanged (L4) |
| Death saves | circles | diamond pips | plain circles + squares, printed blank | Styling stays plain geometry; blank printing unchanged (L4, L8) |
| Personality placement | four boxes on page 1 | merged into backstory & personality on page 2 | four labelled blocks on page 2 (PS-1) | Ours already matches the 2024 placement; no change |
| Physical description | age/height/weight/eyes/skin/hair band (p2) | appearance box (p2) | appearance free text only (AP-1) | Candidate compact write-in band (L7) |
| Treasure / attunement | treasure box (p2) | magic-item attunement slots (p2) | none | Deferred unless the payload carries them (L7) |
| Languages | inside proficiencies & languages (p1) | own box (p2) | combined strip on p1 (PL-1) | Keep the combined strip; no change |
| Equipment & coins | equipment + coin boxes (p1) | equipment + attunement + coins (p2) | equipment box with a coins summary line (p1) | Keep on p1; no change |
| Spell presentation | per-level lists with slot totals/expended, cantrips block (p3) | flat table with casting time / range / C-R-M flags + slot grid (p2) | per-level grouped names + slot circles + change-timing labels (p3) | Keep ours; the flat table needs derived-data enrichment the payload does not carry — backlog, not 1.6 (L6) |
| Footer | WotC photocopy-permission line | WotC © + illustrator credit + print code | our frozen C0.2 §7 attribution footer | Unchanged; their wording is never adopted (L9) |
| Interactivity | fillable AcroForm | none | none (rendered bytes) | Keep rendered-only; form fields would break the determinism contract (L10) |
| Tagging | tagged | untagged | untagged (pdf-lib) | Unchanged; the accessibility limit stands (C5.4 §3) |

**What the comparison says.** The two official forms disagree with each other on almost every
arrangement question (page count, skills, personality placement, spell presentation, equipment
placement) — which confirms that the *section inventory* and the *grouping ideas* are the
transferable knowledge, not any single arrangement. Our 1.5 layout already covers the full section
inventory of both samples except: XP, size, a physical-description band, treasure/attunement, and
the 2024 spell-table columns. The revision's real work is therefore **arrangement, proportion and
type hierarchy** — above all the stats row (L2) — not new content.

## 5. The legal boundary, applied to these samples

From [C0.2 §3](../legal/character-sheet.md) (the allowed / not-allowed table), applied to what the
samples show:

**May be adopted (ideas, inventory, mechanics terminology):**
- The section inventory itself — what a character sheet needs to carry (both samples agree on the
  core: identity, abilities, saves, skills, combat numbers, attacks, features, equipment, spells,
  story fields).
- Grouping ideas, e.g. skills presented under their governing ability; a combined attack-bonus/DC
  column; a physical-description band.
- Mechanics terminology (ability names, skill names, "armour class", "hit dice") — uncopyrightable
  game terms, already our labels.
- The principle of a prominent identity band and write-in lines for table use.

**Must not be adopted (expression):**
- The banner artwork, dragon/logo art, parchment textures, decorative frames and corner ornaments.
- The shield-shaped AC box, diamond-shaped pips, and any distinctive tracking-graphic styling.
- The samples' exact box arrangements and proportions reproduced closely enough to be mistaken for
  the official form (trade dress); their footer wording; their form-field names; their page size.
- Any implication of officialness; the footer stays our frozen C0.2 §7 wording on every page.

The samples stay reference-only (§1). The Legal Compliance Checker re-signs against this boundary
at P1.2 (direction) and P2.1 (point-grid spec); §6f makes the re-sign an exit criterion of the
release.

## 6. Design direction for 1.6 (decisions L1–L10)

Recommendations below; items marked **Owner** are open decisions (§7). Everything not listed here
is inherited unchanged (§6f: content contract, C5.2 renderer contract, C5.3 route contract).

| # | Decision | Recommendation | Why |
|---|---|---|---|
| L1 | **Page model** | Keep three content pages (table sheet · character/story · spellcasting) + continuation pages; do not merge to the 2024 two-page model | The C5.3 `pages` option contract (`1` / `1–2` / `3`, server-side clamping) is inherited unchanged; our payload carries what the 2024 merge has no room for (three passives, the D14 tracking band, ruleset-conditional page-2 boxes, per-class spell blocks) |
| L2 | **Stats row** — the centrepiece revision | **Decided (OD1 → D16): ruleset-dependent.** 2014 campaigns keep the 18-row skills list + separate saves box (re-proportioned); 2024 campaigns group each ability's save and skills under its ability box. The choice arrives as a `RulesetFeatures` flag in the ruleset data — never an edition string in the PDF folder. The owner accepted the consequence: two stats-row layouts and doubled golden evidence for that row | The samples disagree here; familiarity was the owner's call, and the owner chose per-ruleset familiarity over one code path |
| L3 | **Identity band** | Keep the six fields; **decided (OD2 → D17, amended by D33 2026-12-20): add Size and XP boxes as blank write-in boxes** — the payload carries neither value (verified at v1.5.3), so D17 is amended to the D18/D19 pattern: always printed, payload-independent, no derived fields, no `SHEET_VERSION` question, no Upgrade note | Both samples carry XP and the 2024 form carries size; our payload is the constraint, not the samples — and the owner chose the payload-independent pattern |
| L4 | **Combat row and tracking** | Keep AC / initiative / speed / proficiency bonus / inspiration / HP / hit dice as plain boxes; no shield field, no shaped boxes; hit-dice spent and all D14 tracking stay printed blank; **decided (OD5 → D20):** add `terminology.inspiration` ('Inspiration' / 'Heroic Inspiration') — the label arrives as ruleset data, never copied from the form | Legal boundary (§5); D14 field ownership (C0.4 §2) unchanged |
| L5 | **Attacks table** | Adopt a combined "bonus / DC" column and keep the notes column; verify with the Game Designer that save-based DCs ride in the payload's bonus string (it is free text) — if not, the column prints what the payload gives, no schema change in 1.6 | The 2024 form's combined column is a grouping idea (§5); merging cantrips into the attacks table needs per-spell attack data — out of scope |
| L6 | **Spell page** | Keep the per-level grouped lists, slot circles and change-timing labels; **do not** adopt the 2024 flat spell table (casting time / range / C-R-M per spell) in 1.6 — `ViewSpell` carries name + description only, so the table would print empty columns; file the enrichment (derived snapshot + `SHEET_VERSION` question) to the Product Manager backlog | §6f expects no database change; the flat table is a data project, not a layout project |
| L7 | **Page 2 story fields** | **Decided (OD3 → D18, OD4 → D19):** add the compact physical-description write-in band (age / height / weight / eyes / skin / hair as blank lines — consistent with the print-blank snapshot philosophy; payload fields used only if they exist) **and** blank treasure / magic-item attunement write-in areas (payload-independent, like the D14 blank lines; the defer recommendation was overridden) | The 2014 sample's band is a familiar, cheap addition; blank write-in lines need no payload |
| L8 | **Visual style** | Unchanged ink model: K/G50/G25, plain rectangles, hairlines, vector markers; no art, banner, shaped boxes, diamond pips, frames or textures; type hierarchy may be re-tuned within the existing scale floors (7 pt body floor, 6.5 pt small print) | Legal boundary (§5); the revision is arrangement and proportion, not ornament |
| L9 | **Labels and footer** | Footer frozen verbatim (C0.2 §7) on every page; all labels remain our own wording, British spelling; ruleset differences arrive as ruleset data (the §10 rule); the glyph gate re-runs over the changed fixed-label set | Inherited contracts; the label set lives in `labels.ts` so the gate covers every new string |
| L10 | **Invariants (inherited unchanged)** | Determinism (fixed `PDF_EPOCH`, byte-identical output); < 1 MB budget in both `descriptions` modes; the no-tofu glyph gate and coverage fallback; the blank D14 tracking band with its snapshot note; player projection applied before render; the C5.3 route contract (headers, rate and time limits, MCP exclusion, sentinel crawl); the continuation model principle (fixed section order, "continued on page N" markers); no edition strings in `apps/server/src/pdf/`; no rules text in fixtures or evidence | §6f inherits the C5.2 renderer contract and the C5.3 route contract unchanged |

## 7. Owner decisions OD1–OD7 (decided 2026-12-20)

All seven decided by the owner on 2026-12-20; recorded in [PROJECT.md §8](../PROJECT.md) as D16–D22.

| # | Decision | Answer (D ref) | Blocks |
|---|---|---|---|
| OD1 | Stats-row presentation (L2) | **Ruleset-dependent** (D16): 2014 keeps the 18-row list + separate saves; 2024 groups save + skills under each ability; a `RulesetFeatures` flag carries the choice. Two layouts and doubled golden evidence accepted | P2.1, P3.1 |
| OD2 | Size and XP boxes (L3) | **Add both** (D17), **amended 2026-12-20 by D33**: blank write-in boxes, always printed, payload-independent (the payload carries neither value — verified at v1.5.3) | P2.1 |
| OD3 | Physical-description band (L7) | **Add the band** (D18) — blank write-in lines | P2.1 |
| OD4 | Treasure / attunement areas (L7) | **Add write-in areas now** (D19) — the defer recommendation overridden | P2.1 |
| OD5 | Inspiration terminology key | **Add `terminology.inspiration`** (D20) — 'Inspiration' / 'Heroic Inspiration' | P2.1, P3.1 |
| OD6 | Where the re-spec lives | **Edit in place** (D21) — revision header; 1.5 text in git history; the C5.4 QA doc gets the note | P2.1 |
| OD7 | Release ordering | **After 1.5.2 ships** (D22) — refined by 1.5.3's OD5 → **D32: 1.5.3 first, then 1.6**; both shipped 2026-12-20, so the ordering is satisfied | wave 1 |

## 8. Renderer code impact (what the revision touches)

The renderer's split — `view.ts` (payload → `PdfView`) → `plan.ts` (view → pure draw-op plan,
pagination) → `render.ts` (plan → pdf-lib bytes) — means a layout revision is mostly **plan + labels
+ view**, not engine work:

| File | Expected change in 1.6 |
|---|---|
| `apps/server/src/pdf/plan.ts` (1360 lines) | **The bulk of the work**: new page stacks, box geometry and type sizes per the re-specified grid; the continuation section order re-mapped to the new page structure; the §7.1 overflow ladder unchanged in principle |
| `apps/server/src/pdf/labels.ts` | New/changed fixed strings (e.g. L2 row labels, L5 column head, D20 terminology consumption); every new string joins the glyph-gate set |
| `apps/server/src/pdf/view.ts` | **Unchanged** — D33 settled D17 as blank write-in lines (no payload fields needed, like D18/D19); `ViewSpell` and `ViewAttack` shapes unchanged (L5/L6) |
| `layout.ts`, `draw.ts`, `text.ts`, `fonts.ts`, `render.ts` | Expected **unchanged**: the op model (text/rect/hairline/circle ops, wrap/fit, font embedding, fixed dates) already covers everything §6 proposes; touched only if P2.1's spec needs a new primitive |
| `apps/server/src/routes/characters.ts` (`GET .../sheet.pdf`, line 331 at v1.5.3 — was 313 when this doc was written; 1.5.2's C3.4 rest route shifted it) | **Unchanged** — the C5.3 route contract is inherited |
| `apps/server/test/pdf-render.test.ts` (+ `pdf-text.ts` helper) | Re-baselined: golden/byte tests, page counts, determinism, glyph gate, size budget against the new layout |
| `e2e/characters-sheet.spec.ts` (PDF legs) | Updated where page-count or content expectations change (L1 keeps the model, so likely minor) |
| `docs/design/character-sheet-pdf.md` | Re-done by P2.1 (D21); this document is its input, not a replacement |
| `docs/STATUS.md`, `CHANGELOG.md`, README | Updated at release by P5.1; no Upgrade note expected — D33 settled D17 as payload-independent blank write-in lines, so no schema change is foreseen |

## 9. What the samples explicitly do not change

Per §6f, the content contract is inherited: the structured sheet payload as the only input; the
blank D14 tracking area with its snapshot note; the attribution footer on every page; descriptions
default ON (D12); the A4/US-Letter size option; the player projection before render; the route's
headers, rate and time limits and MCP exclusion. The samples inform **layout only**.
