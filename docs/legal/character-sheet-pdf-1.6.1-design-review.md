# Legal boundary review — release 1.6.1 character-sheet design, round 1 (D35 gate, C0.2 §3)

| | |
|---|---|
| Date | 2026-12-20 |
| Reviewer | Legal Compliance Checker (AI agent, executed in the owner's session) |
| Reviewed | `/home/baetensjan/cn-1.6.1-design-review/` — `mockup-page1-a4.pdf`, `mockup-script-reference.mts`, `DESIGN-NOTES.txt`; approval record `character-sheet-pdf-1.6.1-design-approval.md` (D35) |
| Boundary | C0.2 §3 (`character-sheet.md`), §6 fonts, §7 footer; binding conditions of the signed P1.2 review (`character-sheet-pdf-1.6-direction-review.md`) |
| Result | **RETURNED** — one finding (F1) drifts into the §3 not-allowed column; everything else passes. Re-sign after F1 is fixed. |

**This is not legal advice** — the same standing caveat as the C0.2 brief: a working review by a compliance checker (an AI agent), not reviewed by a lawyer.

## Finding F1 — diamond proficiency markers (blocking)

The mockup marks proficiency with **filled diamonds** beside saving throws and skills (script: `diamond()` drawn under `if (prof)`; visible in the render before "Save +4/+5/+3" and before Arcana, History, Investigation, Religion, Nature). This drifts into C0.2 §3's not-allowed row *"Copying the distinctive graphics of the official form's death-save or pip boxes"*. Evidence:

1. **The 2024 official form uses diamond pips in the same role.** Fact observed directly in `docs/sample/Character_Sheet_2024.pdf` page 1 (gitignored, inspected facts-only per standing rules): small diamond-shaped pips sit beside every skill and saving throw, beside Heroic Inspiration, and as the death-save Successes/Failures pips. The mockup's diamonds sit beside skills and saves — same shape, same role.
2. **The project's own records already classify diamond pips as not-allowed.** `docs/design/character-sheet-pdf-1.6.md` §3 records the 2024 sample's "death saves (diamond pips)"; its §5 must-not-adopt list names "diamond-shaped pips … distinctive tracking-graphic styling"; binding decision **L8: "no art, banner, shaped boxes, diamond pips, frames or textures"**. The signed P1.2 review maps "the shield-shaped AC box and **diamond pips** (→ 'the distinctive graphics of the official form's death-save or pip boxes')" onto §3's not-allowed column, and its binding condition 2 bars "pips" from spec and renderer.
3. **The approval's provenance premise is factually wrong.** D35 §1 and `DESIGN-NOTES.txt` justify the diamond with "the official forms use circle pips — deliberately avoided". True for the 2014 form (circles), false for the 2024 form (diamonds). A deliberate distinction that does not exist cannot carry the sign-off.

**Required change:** keep the project's existing, already-signed marker idiom — spec `docs/design/character-sheet-pdf.md` §3.3 (proficiency = filled circle d 4; expertise = circle in a ring; half = half-filled circle; implemented as `markerProficient` etc. in `apps/server/src/pdf/layout.ts`) — or any marker shape clearly distinct from both official forms' pips; and correct the provenance note in the D35 record/DESIGN-NOTES. The death-save **squares** in the mockup are fine: §3's allowed row permits "simple squares and lines, printed empty", and squares match neither official form's death-save graphic.

## Checks that passed

- **No WotC layout/ornament/art/fonts.** Monochrome verified two ways: PDF content stream uses only K / G50 / 0.94 zebra / white (no non-gray `rg`/`k` operators); rendered pixels 0 non-gray of 1,171,170. No corner art, frames, watermarks, banners, logos. `pdffonts`: only SourceSans3-Regular/Semibold, embedded — the project's OFL 1.1 faces (`fonts.ts`, `THIRD_PARTY_NOTICES.md` §Source Sans 3). `pdfinfo`: Creator/Producer pdf-lib only, A4.
- **Original idiom otherwise holds.** Inverted full-width masthead vs the forms' name boxes/banner plates; rule-based section headers vs boxed/chamfered headers; heavy-top vs heavy-bottom plate grammar; dotted write-in baselines; dotted-leader zebra skill rows; inverted attacks header row. Clearly distinguishable arrangement, proportions, typography.
- **Own wording.** British spelling confirmed in the text layer ("ARMOUR CLASS"); labels are the project's own (inherited from the signed 1.5 label set).
- **Footer.** The text layer contains the frozen `FOOTER_ATTRIBUTION` string from `apps/server/src/pdf/labels.ts` verbatim (programmatic string match: true) — all four §7 elements present.
- **Content rule (§4).** Text layer is choices and numbers only; feature/item **names** only ("Arcane Recovery", "Quarterstaff", …), which §4 allows; the gray annotations are the project's own placeholder/snapshot strings, not rules text.
- **Provenance of drawing.** The script uses only pdf-lib primitives plus the project's own font/footer imports; no reference file is read; the design-review folder contains no third-party file.

## Honest gaps

- The reviewer inspected `docs/sample/` (permitted): facts recorded above only; no expression copied into this note. The 2014 form was not pixel-compared; its circle pips are as recorded in the direction doc §2.
- Page 2/3 idioms (spellcasting, continuations) are not in the mockup and are not covered by this review.
- The mockup is one page; the §7 every-page footer rule binds the built renderer, not this artifact.

**Signed:** Legal Compliance Checker, 2026-12-20 — **RETURNED** pending F1. The spec amendment gate in D35 §4 stays closed until a corrected mockup is re-signed.

---

## Round 1 disposition (session record, 2026-12-20)

F1 accepted as correct: the diamond markers contradicted the project's own signed L8 decision and P1.2 binding condition 2, and the "official forms use circles" justification was wrong for the 2024 form. The mockup was corrected to the project's already-signed marker idiom (spec §3.3: proficiency = filled circle d 4 — `markerProficient` in `layout.ts`), the provenance notes in the D35 record and `DESIGN-NOTES.txt` were amended, and the corrected mockup was returned to the Legal Compliance Checker for re-sign (round 2, appended below when received). Everything else in the design was untouched.

---

# Round 2 — re-review of the corrected mockup (2026-12-20)

| | |
|---|---|
| Reviewed | corrected `mockup-page1-a4.pdf` (28,272 bytes, sha256 `feb9bbb9…f89cd`), `mockup-script-reference.mts`, `DESIGN-NOTES.txt`; amended records (D35 row, approval note, round-1 note) |
| Result | **SIGNED** — F1 verifiably fixed and all round-1 passes re-confirmed. One records condition (O1), since satisfied. |

**F1 disposition — fixed, verified three ways:** (1) script — `diamond()` gone, `profMarker()` calls `page.drawCircle({…, size: 2, color: K})`, identical to `markerProficient` in `layout.ts`; only the marker function, its two call sites and the header comment changed. (2) Content stream — exactly **8 filled circle paths, each 4.0 × 4.0 pt** (3 proficient saves DEX/INT/WIS + 5 proficient skills Arcana/History/Investigation/Religion/Nature); **zero diamond-shaped paths**. (3) Visual render — filled circles in place, no diamonds anywhere.

**Round-1 passes re-confirmed:** monochrome (0 non-gray pixels of 1,171,170; only black/G50/0.94-zebra/white operators); fonts only the embedded OFL Source Sans 3 faces; footer `FOOTER_ATTRIBUTION` verbatim in the text layer; content rule (choices and numbers only, names only, British spelling); the rest of the idiom unchanged; records amended accurately.

**Observation O1 (records condition, satisfied 2026-12-20):** five stale "diamond marker" passages in `docs/plans/1.6.1.md` (Theme, S1 step, S3.1 evidence) and `docs/PROJECT.md` (§1 release-table 1.6.1 row, §6j) were corrected to the §3.3 circle idiom before S1, so the spec amendment and evidence inherit the signed marker. (App-UI diamond pips in `tracker-ui.md`/`character-builder-ui.md` are outside this PDF-boundary review's scope.)

**Honest gaps (unchanged):** page 2/3 idioms (spellcasting, continuations) not covered by the mockup; the §7 every-page footer rule binds the built renderer, not this one-page artifact; the 2014 form not pixel-compared; the 2024 sample inspected facts-only in round 1.

**Signed:** Legal Compliance Checker, 2026-12-20 — **SIGNED**. The D35 §4 gate is satisfied for the corrected design; **S1 (spec amendment) may start.** The built-result re-verification against C0.2 §3 remains an exit criterion of the 1.6.1 release process (the G6.2 pattern).
