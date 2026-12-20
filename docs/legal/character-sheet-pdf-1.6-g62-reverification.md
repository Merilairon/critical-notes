# Legal re-verification of the built result — release 1.6 (task G6.2)

| | |
|---|---|
| Date | 2026-12-20 |
| Task | G6.2 of [plans/1.6.md](../plans/1.6.md) — the §6f exit criterion: the Legal Compliance Checker re-verifies the **built** result against the signed spec; QA: Owner (human) |
| Reviewed | the certified tree `83499a4` (1.6.0) against [design/character-sheet-pdf.md](../design/character-sheet-pdf.md) (the P2.1 point-grid spec, legal re-sign in its §12) and [character-sheet.md](character-sheet.md) (C0.2) §3, §7; the P1.2 binding conditions in [character-sheet-pdf-1.6-direction-review.md](character-sheet-pdf-1.6-direction-review.md) |
| Result | **PASS — no drift found on any of the seven verification tasks.** The built 1.6 result stays on the allowed side of C0.2 §3 and matches the signed point-grid spec |
| Method | fresh renders from the certified tree (throwaway scripts, deleted after use; outputs only in session scratch `/tmp/cn-g62-legal/`, never committed); 10 renders — both rulesets × both sizes × both descriptions modes, plus the stress40 and pact-multiclass cases to exercise the P4.1 fix paths; poppler/pypdf with `env -u LD_LIBRARY_PATH`; working tree clean before and after |

**This is not legal advice** — the same standing caveat as the C0.2 brief itself: a working review by a compliance checker (an AI agent), not reviewed by a lawyer.

## 1. Footer on every page (C0.2 §7, spec §9)

`FOOTER_ATTRIBUTION` (`apps/server/src/pdf/labels.ts:12-16`, 356 chars) extracts byte-identical on **every page of every render: 28/28 pages** (20 core + 5 stress40 + 3 pact, continuation pages included), whitespace-normalized per page. The wording is frozen: introduced at C5.2, `git diff v1.5.3 HEAD -- labels.ts` shows no footer change. The footer rule line sits 30 pt above the page bottom on pages 1–2.

## 2. Own wording; plain primitives

The full fixed label set (168 strings: `fixedLabelText()` + the skill/save/passive/ability vocabulary + all ruleset `terminology` values) checked against the C0.2 §3 not-allowed column: British spelling holds (renders show `ARMOUR CLASS`, never `ARMOR`); verbatim overlap with the samples is limited to single common words and standard mechanics terminology (ability/skill names, "Saving Throws", "Hit Points", "Death Saves", "Experience Points", "Age/Height/Weight/Eyes/Skin/Hair", "Treasure", "Attunement", "Size", "Passive Perception") — the allowed side per C0.2 §2/§3 as signed at P1.2/P2.1, recorded here as facts. Our distinctive labels differ from the forms' ("ARMOUR CLASS" vs "ARMOR CLASS"; "ATTACKS"/"BONUS / DC"/"DAMAGE"/"NOTES" vs "ATTACKS & SPELLCASTING"; "PROFICIENCIES & LANGUAGES" vs "OTHER PROFICIENCIES & LANGUAGES"; "PLAYER" vs "PLAYER NAME"). The sample footer expression (photocopy-permission sentence, © line, print code) appears in **no tracked file and no render**. Primitives: only `text`/`rect`/`circle`/`line`/`triangle` ops; renders contain **zero image XObjects** and only the §2.5 inks K/G50/G25; `pdffonts` shows only the embedded Source Sans 3 Regular+Semibold (OFL). No edition strings in `apps/server/src/pdf/*.ts` or in render text.

## 3. No sample expression

- The 2024 sample's 603 × 774 pt page size appears **nowhere** in `apps/server/src/pdf/` nor in the spec's geometry (§2.1: 595.28 × 841.89 A4 / 612 × 792 Letter); renders measure exactly those own sizes.
- Built geometry matches the spec's **own** grid: **99/99 coordinate checks PASS** (pypdf content-stream parse, ±0.05 pt) — the §4.1 identity band and ID-7/ID-8 row, the §4.2 stats row (six 80 × 76 ability boxes; the grouped layout's GR-1…GR-6 + passive strip), the combat row, AT-1/AT-2, page 2 incl. PD-1/TR-1/AT-3 at y 500 h 96 with all 13 hairlines at the §5.1 coordinates, EF-1 (0,604,520,118), the A4 flex gaps per §2.4.
- The §15 provenance record is consistent with what is built: every new/changed box is a plain rectangle + 0.5 pt G50 hairline on the §2 grid; AT-3 carries exactly three hairlines matching `MAX_ATTUNED = 3`; CB-5's label is ruleset data (`INSPIRATION` / `HEROIC INSPIRATION`, one line); ID-4/SP-1 follow `terminology.race`; exhaustion squares 6/10 per `ruleset.character.exhaustionCap`.

## 4. Write-in rows blank

**12/12 region checks PASS** (`pdftotext -bbox` word extraction inside the ID-7/ID-8 and PD-1/TR-1/AT-3 boxes, both rulesets × both sizes × both modes): only the fixed labels appear — no payload value on any line (D33/D34 as decided). The arrangement is our own label + hairline idiom, not the forms' field layout.

## 5. The P4.1 defect round and the G6.1 fix introduced no expression drift

All four fixes present in the built output: the death-saves label baseline `at + 36` (clear of the snapshot note), the continuation tag trailing space (extracts "Lv 4 Bonus …", never "Lv 4Bonus…"), the combined-pool note on the heading baseline (clear of the 8TH/9TH heads), and the `parseSelection` clamp-while-selecting (`58704dd`; `pages=1-1000000000` now terminates in ~190 ms, byte-identical to `all`). Render sizes identical to the P4.1 certified evidence; determinism re-verified (re-render byte-identical).

## 6. Handling rules

`docs/sample/` gitignored (`.gitignore:13`), zero tracked files, `git status --short docs/sample/` empty. No tracked file embeds sample content; references to `docs/sample/` exist only in `.gitignore`, `PROJECT.md`, `plans/1.6.md`, the direction doc and the P1.2 review — handling rules and metadata facts (page sizes, page counts, section inventories), no expression. Sample inspection extracts stayed in session scratch and were deleted.

## Facts noted for the file (not findings)

- "BONUS / DC" occurs as a substring of the 2024 form's "Atk Bonus / DC Damage & Type" head — the combined column is direction L5, signed at P1.2 as a grouping idea with our own column geometry, and the built head matches signed spec §4.4/§15.
- Descriptions on/off renders are byte-identical for the core fixtures because no fixture overflows into a continuation section (spec §7.5); the descriptions-on path was exercised via stress40 (5 pages, matches P4.1).
- Owner-machine legs (real paper, pdf.js/Chrome CJK) remain open per P4.2 and are outside this leg — listed in the certification record's owner section.

**Signed:** Legal Compliance Checker, 2026-12-20 — G6.2 legal re-verification **PASS**.
