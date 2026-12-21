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

---

# Round 3 — S1 spec amendment review (2026-12-20)

| | |
|---|---|
| Reviewed | `docs/design/character-sheet-pdf.md` §16 + revision-header rows at commit `151719a`; cross-checked against `apps/server/src/pdf/` (layout.ts, draw.ts, labels.ts), the signed round-2 mockup script, and git history |
| Boundary | C0.2 §3, §6, §7; binding L8 / P1.2 conditions; round-1 F1 and round-2 O1 records |
| Result | **RETURNED** — three blocking findings (F1–F3, spec-text and gate structure) plus three errata (E1–E3). **All C0.2 §3 expression checks PASS** — nothing in §16 drifts toward the not-allowed column. |

**Plain answer on §16.7 (asked directly):** the pages 2–3 gap must be closed before sign-off, as written. Idiom-level specification of pages 2–3 is acceptable for an S1 sign-off **only if** a binding legal re-sign of S2's detailed page 2–3/continuation coordinates is added as a gate before S3 evidence (the P2.1-step-6 pattern), with G7.1 re-verifying all pages. Neither §16.7, §16.10, nor `plans/1.6.1.md` recorded that gate. Close it either by adding the explicit S2 legal re-sign gate, or by putting the full page 2–3 coordinates in §16 now.

## Blocking findings

- **F1 — §16.1 (and the revision-header Status row) misstate what is superseded vs invariant.** Verified contradictions: "§2.1 page constants" listed invariant, but §16.3 changes side margins to 36 pt both sizes (§2.1: A4 37.64 / Letter 46.00) and content width to CW = pageWidth − 72 (A4 523.28 / Letter 540) vs §2.1/D1's W = 520 pt identical for both sizes — only page boxes/heights, top margin T and footer band F truly survive. "§2.2 coordinate system" listed invariant, but §16.3 uses page-absolute top-down coordinates while §2.2's origin is content-box-relative (`pdfX = leftMargin + x; pdfY = pageHeight − T − y`). §2.4 (A4 flex gaps, Letter binding envelope) is superseded by §16.3's identical-vertical-rhythm rule but appears in neither list. "§2.5 ink tokens" listed invariant, but §2.5 says "No other value exists… There is no fill" and defines G25 separators, while §16 introduces zebra fills (0.94) and inverted black fills and drops G25. "§9 frozen footer" listed invariant, but §16.4's footer row contradicts §9's geometry (§9: 6.5 pt, x 0 w 430, three lines at baselines 26/18/10 pt above bottom, plus the "p N of M" page label and the 30 pt rule line; §16.4: 5.8 pt centred at 34/26.5 pt, no page label, no rule line) — the frozen **wording** is invariant (legally required, present); the **geometry** is superseded and the page-label disposition must be stated. §0 D1–D3 (W = 520 both sizes; column spans; three inks/no fill) are superseded in part and unlisted. The header Status row and §16.1 also disagreed on §2.3. **Required:** one accurate superseded/invariant list, identical in §16.1 and the header.
- **F2 — §16.3 coordinate wording.** "x from the left margin" miswords the page-absolute x used throughout §16.4 (the signed mockup script draws at page-absolute M = 36). Must read "x from the page left edge" (or convert all x values to content-relative). As written, an implementer combining "invariant §2.2" with §16.4 would shift every element right by the side margin.
- **F3 — §16.7 gap ungated** (see plain answer above): add the explicit S2 legal re-sign gate for detailed page 2–3/continuation coordinates before S3 evidence, or include the coordinates now.

## Errata (same editing pass)

- **E1** §16.4 footer: "further lines 7.5 pt apart upward" — the signed mockup stacks wrap lines *downward* toward the page bottom (34, 26.5, 19… pt above bottom). Add the line cap so the lowest baseline respects the 10 pt print floor.
- **E2** §16.4 skills leader "to value x − 4" — the signed script ends the leader at value x − 5 (1 pt erratum).
- **E3** §16.4 fixed strings: beyond the correctly flagged "mark with a tick when gained", the idiom introduces **"CHARACTER SHEET", "SUCCESSES", "FAILURES", and the "Save " prefix**, none yet in `labels.ts` (grep-verified). Checked against the not-allowed column: all generic/functional words or mechanics terminology; none WotC-distinctive; no edition strings or year literals. **Allowed** — but all fixed strings must route through `labels.ts` and the glyph gate.

## Checks that passed (verified, not assumed)

- §16.2/§16.4 expression vs C0.2 §3: monochrome only; no ornament, frames, corner art, watermarks, banners or imitated color scheme; clearly distinguishable from both official forms; §16.4's point grid matches the signed round-2 mockup script element-by-element (only E1/E2 deviate).
- §16.5 dotted primitive: claim verified against code — `LineOp` has no `dash` field; the planned optional-`dash` extension is correctly scoped plain geometry.
- §16.6 markers: §3.3 circle idiom retained, diamonds barred with the F1 record.
- §16.8 content contract: git-verified — no 1.6.1 commit touches `apps/`; `view.ts`, route, `labels.ts` unchanged; no edition strings or year literals in `apps/server/src/pdf/`; D16/D20/D33/D34 stand **as claims** (but see the Game Designer checklist: the §16.4 grid itself drops live content — the claims and the grid disagree).
- §16.9 provenance: consistent with the D35 record and the round-2 verified distinctions.
- New label "mark with a tick when gained": own wording, British spelling, allowed; correctly flagged to join the glyph-gate set (E3 extends this to all new fixed strings).
- Footer wording frozen and present. Round-2 O1 follow-up verified resolved (commit `1b08908`). §16.10 QA block format proper; S2 correctly blocked until both sign-offs.

## Honest gaps

- Page 2–3 detailed coordinates not yet reviewable (F3). The 2014 form not pixel-compared; the 2024 sample inspected facts-only in round 1. Spec-internal arithmetic beyond the point grid belongs to the Game Designer QA row.

**Signed:** Legal Compliance Checker, 2026-12-20 — **RETURNED** pending F1–F3 (E1–E3 recommended in the same pass). The C0.2 §3 expression boundary itself is clean; re-sign expected on resubmission of the corrected text. S2 remains blocked per §16.10.

**Companion QA (same round):** the Game Designer checklist also returned **FAIL** — the §16.4 grid, derived from the one-page design mockup, drops live 1.6.0 content (proficiency-bonus plate, passive scores, conditions/exhaustion/concentration, proficiencies & languages, HP current/temp, coins, "Lv N" tags, identity-pair enumeration incl. `terminology.race`), cuts skills to 12 of 18, specifies a single stats arrangement where D16 requires both layouts behind `groupedStats`, omits the D20 data key restatement and `exhaustionCap`/`terminology.race`/`backgroundFeat`/`weaponMastery`/`backgroundAbilityScores`, duplicates treasure on pages 1 and 2, and deviates from §3.3 (death-save circles/squares) without recording it. Verdict and blocking items recorded in spec §16.10. **S1 is in rework; both reviews must pass on resubmission.**

---

# Round 4 — re-review of the S1 rework at `cc1961d` (2026-12-20)

| | |
|---|---|
| Reviewed | `docs/design/character-sheet-pdf.md` §16 + header Status row, `docs/plans/1.6.1.md`, at `cc1961d`; cross-checked against the real §0/§2.x/§3.2/§7.3/§9 text and `apps/server/src/pdf/` + `packages/` code |
| Result | **Legal: SIGNED** — all round-3 findings (F1–F3, E1–E3) verifiably fixed; all standing C0.2 §3 expression checks pass; eight non-blocking observations O1–O8 recorded. **Game Designer (companion row): FAIL (narrow)** — all eight round-3 blocking items verified fixed; one new blocking finding (item B) plus one cross-flagged finding (item A) and four arithmetic nits. |

**Legal round-4 summary (SIGNED):** F1's supersession lists verified element-by-element against the real §0/§2.x/§9 text (D9 confirmed at §0); F2's page-absolute wording fixed and consistent; F3's binding S2→S3 legal re-sign gate present in §16.7, plan S2 step 2, S3.1/S3.2 depends-on and G7.1; E1 footer stacks downward with the ≥ 10 pt floor and the D9 page label retained; E2 leaders end at value x − 5; E3 all new fixed strings listed, each clean against the not-allowed column, routed through `labels.ts` + glyph gate. Expression checks pass (monochrome K/G50/0.94 grey; circle markers, diamonds barred; no ornament/frames/watermarks; no edition strings or year literals; British spelling; all claimed data keys verified to exist in code; `LineOp` has no `dash`). Stack arithmetic verified: content ends 739.5 ≤ 758 (Letter binding); A4 Δ = 49.89 pt. **Observations O1–O8 (non-blocking):** O1 gaps wording vs masthead-block transitions; O2 skills rows 315 vs sub-header +13 (1 pt); O3 grouped row2→strip gap 6 pt; O4 exhaustion right edge +158 vs +157; O5 the 739.5 derivation unstated; O6 death saves follow §3.3, deviating from the round-2 mockup (squares for both) — recorded, spec governs; O7 header/§16.1 lists compressed differently (wording nit); O8 footer first baseline at the band top edge (no overlap). O1–O5 routed to the Game Designer row for the same editing pass.

**Game Designer round-4 summary (FAIL, narrow):** all eight round-3 blocking items verified fixed with quotes + code facts (full page-1 inventory; both D16 layouts with all 18 SKILL_ROWS and the SKILL_ABILITY map matching `view.ts`; treasure page 2 only; all seven data keys matching `ruleset/`; death saves per §3.3; explicit page 2/3 inventories; British spelling; capacities unchanged vs §4–§7). **New blocking item B:** payload-conditional print behaviours have no spec home — `view.ts` exposes `acByHand`/`initiativeByHand` (CB-1/CB-2 by-hand markers), the SP-3 hand marker and the SP-1 size/speed/darkvision lines, and §16.4/§16.7 re-specify content selectively, so under the round-3 precedent (silence = not preserved) the payload→print mapping is ambiguous. **Cross-flagged item A:** §16.1/header claim §3 type scale invariant while §16.4 sets 6 pt text against §3.2's 7 pt box labels and "6.5 pt is the smallest text on any page" — the F1 "one accurate list" fix is incomplete and S3.2's minimum-text-size check would fail. **Nits (i)–(iv):** skills rows 315 vs sub-header +13; grouped row2→strip gap 6 pt vs 8; "gaps 8 pt throughout" vs 4/12/10 masthead transitions; FAILURES sub-label centred at +83 vs true centre +87.5. Path to PASS stated: add the §16.8 carry sentence (B), dispose A with legal, fix the four nits.

**Dispositions applied in the next revision (round 5):** item B → carry rule in §16.8 plus explicit SP-1/SP-3 enumeration in §16.7; item A → §3.2 listed superseded in part, idiom scale tabulated in §16.3 with label-class text raised to 7 pt and small print to 6.5 pt (both conforming to §3.2 classes; 6.5 pt remains the smallest text on any page), §7.1 floors re-mapped, vertical clearances re-derived; nits (i)–(iv) and legal O1–O5 fixed in the same pass. Round-5 narrow re-verification requested from both reviewers.

---

# Round 5 — final narrow re-verification at `ba46fb3` (2026-12-20)

| | |
|---|---|
| Reviewed | diff `cc1961d..ba46fb3` (header Status row + §16), real §3.2 text, `apps/server/src/pdf/` code, and the shipped Source Sans 3 TTFs (fontTools measurements) |
| Result | **Legal: SIGNED (round 5)** — item A (type scale) and item B (carry rule) verify; O2–O5 fixed; five nits N1–N5, none blocking. **Game Designer (companion row): PASS** — item B disposed via the §16.8 carry rule (every payload-conditional behaviour `view.ts` exposes covered), item A disposed, nits (i)–(iv) verified fixed, full y-chain and stack arithmetic re-verified; residual nits (v)–(vii) non-blocking. **S1 is signed by both rows.** |

**Legal round-5 summary (SIGNED):** §3.2 accurately listed superseded in part (identical lists in §16.1 and the header; only display sizes superseded — label 7 pt / small-print 6.5 pt classes and the 6.5 pt floor conform verbatim); zero bare 6 pt usages remain in §16.4; every raised size matches the §16.3 table class-by-class; re-derived clearances hold; the snapshot note measures 225.0 pt at 6.5 pt → exactly 2 lines in both zones; the tick-note worst case measures 156.5 pt (label "HEROIC INSPIRATION" 71.1 pt + 6 + note 79.4 pt) inside the 203.76 pt A4 inspiration field — never wraps; combat write-in field arithmetic sums exactly to CW on both sizes; the §16.8 carry rule verifies against code (`acByHand`/`initiativeByHand` at view.ts:166/169) with no new fixed strings. Nits N1–N5 recorded (N1 stale "4/12/10" parenthetical — should be 4/8/9; N2 7 pt gap before the SKILLS sub-header; N3 combat-label baseline ambiguity; N4 tick-note figure overstated; N5 semibold weight on 6.5 pt attack header labels) — none blocking, none touching the C0.2 boundary or any binding coordinate.

**Game Designer round-5 summary (PASS):** carry-rule coverage check complete (every payload-conditional behaviour in `view.ts` either re-specified in §16.4/§16.7 or covered by the §16.8 general clause); item A disposed (zero 6 pt text remains; sizes match the §16.3 table); nits (i)–(iv) verified fixed; clearance ripples and the full y-chain verified consistent; both stats layouts end exactly at the shared slot end 384; content ends 739.5 ≤ 758; regression sweep clean (all round-3 restorations present, death saves per §3.3, treasure page 2 only, British spelling, no rules numbers changed). Residual nits (v)–(vii) non-blocking — (v) same stale parenthetical as legal N1 (factual error, fixed in the recording pass), (vi) the 7 pt SKILLS-sub-header gap (within the §16.3 tolerance), (vii) hit-dice floor missing from the §16.3 re-map list (fixed in the recording pass).

**Recording pass (this commit):** sign-offs recorded in spec §16.10; N1/(v) corrected to 4/8/9 in the stack line and the O1 disposition; N3 fixed ("first baseline y 418"); N4 fixed (measured ≈ 157 pt); (vii) fixed (hit-dice floor added to the §16.3 list); N2/(vi) and N5 accepted as non-blocking and listed in §16.10 for the S2 errata pass. S2 (renderer restyle) is unblocked; S3 evidence remains gated on the §16.7 S2 legal re-sign of the detailed page 2–3 coordinates.

---

# Addendum review — the complete op-model extension set at `68326ff` (2026-12-20)

| | |
|---|---|
| Reviewed | The §16.5 addendum + corrected §16.1 ink sentence (diff `dead71e..68326ff`); every white-text and zebra-fill usage in signed §16.4/§16.7; the op model (`layout.ts`/`draw.ts`); the round-2 signed mockup script |
| Result | **Legal: SIGNED (narrow)** · **Game Designer: SIGNED (narrow)**. The two ink tokens (`paper` white for knocked-out text on K fills only; `zebra` 0.94 grey for row fills only) exactly cover every usage in the signed idiom and nothing more; all four inks achromatic (monochrome print-safe holds — knocked-out white is paper, not a colour); the addendum reconciles the §16.1 ink sentence with the already-signed §16.4 and matches the round-2 mockup's actual usage; dash + the two tokens are the complete extension set. Wording nits (M1 attribution, M2/GD-1/GD-2 parenthetical lists, GD-3 grouped tab "filled K") applied in the S2 errata pass; GD-4 (page-3 slot-table separator ink, G25 dropped) tracked for the §16.7 page-2/3 coordinate re-sign. |

**Sign-off consequence:** S2 may implement the full extension set — dash (already in the working tree, verified conformant and byte-inert when absent), `paper`, `zebra` — plus the §16.3-specified coordinate conversion, geometry and type scale, each mapped to its spec section in the S2 diff.

---

# §16.7 binding-gate re-sign — detailed page 2–3 + continuation coordinates (S2, 2026-12-21)

| | |
|---|---|
| Reviewed | working-tree `apps/server/src/pdf/plan.ts` (the derivation authority), `layout.ts`, `draw.ts`; spec §16.3/§16.7; 1.6.0 committed plan.ts for invariance comparison |
| Gate | plan S2 step 2 + S3.1/S3.2 depends-on; round-3 F3; spec §16.7 — written re-sign required BEFORE any S3 evidence |
| Result | **SIGNED — the §16.7 written re-sign is granted. S3 evidence is unblocked.** Every derived coordinate recomputed exactly by the §16.3 rules on both paper sizes (page-2 fill rule sums to CW in all three presence cases; slot table 9 columns + 8 gutters fit the table width exactly, wide and narrow; continuation columns land exactly on R; all y-chain gaps 8 pt; content ends 739.5/758 within the Letter binding). Idiom application matches §16.2/§16.4; C0.2 §3 holds on pages 2–3/continuation (inks used: K/G50/paper/zebra only, zero g25; wording identical to 1.6.0 where compared); inherited contracts visible in code (frozen footer every page with the never-drop-line throw, blank D14 band, pure deterministic plan, capacities and continuation orders identical to 1.6.0, F-1.6-1 preserved). The G50 slot-separator pin is accepted and completes the amendment-wide G25 drop. |

**Observations (non-blocking):** O-1 pact-box value prints plain (1.6.0 also did) while §16.7's idiom sentence mentions an inverted value tab — spec clarification deferred to the errata pass, own-idiom either way. O-2 the SC-1 4th-class overflow marker near-touched the SL-1 header — **fixed in the S2 errata pass (baseline 174 → 168, inside the 165→173 gap)**; this post-re-sign errata is recorded here for acknowledgment at the G7.1 built-result re-verification. O-3 the deprecated `g25` token — **removed in the S2 errata pass** (zero usages after the G50 pin).

**Companion S2 reviews (same tree):** Code Reviewer **PASS** (no HIGH/MED; §16.4 page-1 grid verified exact against real font metrics; diff confined; inherited contracts intact; re-baseline exactly the signed consequences; LOW-1 footer page-label floor below the signed 6.5 pt invariant — **fixed** (name pre-shrinks, label never below TYPE.footer, page numbers never truncate); LOW-2 = O-2 above — **fixed**; LOW-3 test comment misstatement — **fixed**). Game Designer **PASS** (238+60 programmatic checks on the golden fixtures: every printed number == the payload snapshot, both D16 layouts with all 18 skills, capacities unchanged, carry rule verified, both paper sizes with identical rhythm; two fixture-data notes where the stored snapshot itself deviates from mod+PB — renderer correctly prints the snapshot per the C5.2 contract; flagged to the owner as fixture data, not a renderer defect).

---

# D2 erratum review — attacks-table Damage column (S3.1 defect, 2026-12-21)

| | |
|---|---|
| Reviewed | the exact proposal + draft spec text; spec §16.4 attacks row (line 783) and plan.ts `fracs` (line 718) at pre-edit HEAD `37ea88c`; S3.1 evidence D2 + owner decisions (`d3c549d`, `b4a3234`); the shipped Source Sans 3 TTFs (fontTools); both measurement scripts (`/tmp/d2-measure.mts`, `/tmp/d2-measure2.mts`) rerun with the project's own `text.ts`/`fitOneLine` |
| Gate | owner decision 2026-12-21 (widen the Damage column by narrow errata signed by both rows BEFORE implementation); §16.5 addendum precedent; §16.3 "> 1 pt returns to S1" |
| Result | **Legal: SIGNED (narrow)** — fractions pinned **0 / 0.34 / 0.49 / 0.75 / 1** (option H) · **Game Designer: SIGNED (narrow)** — same fractions pinned (G and I explicitly not signed). Both signatures precede any code or spec edit; the working tree was verified clean at review time. |

**Legal summary (SIGNED):** fractions only — no new ink, ornament, frame, marker or geometry idiom; monochrome untouched; distinguishability from the official form unaffected; the fix restores full printing of the payload's damage-type rules content (reduces content loss, distributes nothing new). Defect independently verified (A4 Damage fit 55.64 pt vs the 64.3 pt worst string at 8 pt — truncates even at the 7 pt floor; no recovery path in `planAttacksTracking`; 1.6.0 printed the full string on both sizes). Exact fractions verified (0.34 + 0.15 + 0.26 + 0.25 = 1.00; Name fit 123.27 → 102.98; Damage fit 55.64 → 75.93 A4 / 57.87 → 78.83 Letter; `BONUS / DC` head 37.47 pt tracked + 12 pt padding vs the unchanged 50.73 pt column). Both scripts rerun: under H (and G, I) no new truncations on either size with all D2 strings at the 8 pt base; under the Notes-taking alternatives (C, A) the named realistic property notes newly truncate — rejected. Process verified: no code or spec edits existed at review time. **Nits N1–N3 (non-blocking):** N1 preserve the L5 parenthetical in the §16.4 edit (applied); N2 name size-drop acceptability for payload names longer than the battery's longest — confirmed by the Game Designer at sign-off (no fixture or battery name regresses; worst fixture name retains 2.565× fit-width coverage); N3 the Bonus column has 1.26 pt of actual slack (immaterial — any real reduction breaks the header).

**Game Designer summary (SIGNED):** all seven unique fixture damage strings return full, untruncated text at the 8 pt base on both sizes under H (worst `1d6+0 bludgeoning` 64.176 pt at 8 pt, 11.753 pt A4 / 14.651 pt Letter slack). Across 27 non-empty fixture cells + an independent 66-string battery vs current behaviour: **zero new truncations, zero ladder-size drops, zero remaining truncations**; Bonus and Notes fit widths exactly unchanged (property notes `finesse`, `two-handed`, `finesse, thrown 20/60` identical behaviour); Name narrows 123.275 → 102.983 pt A4 with the worst fixture name `Quarterstaff` (40.152 pt) retaining 2.565× / 2.659× coverage. No rules number or ruleset data key changes; `view.ts` still copies `derived.attacks[]` strings as given; L5 combined Bonus / DC semantics untouched (fraction stays 0.15); the continuation attacks list is independent of these fractions. **Record nits (applied in the filing):** the cited script battery is 62 non-empty strings (21+11+16+14), not 66 — corrected in the spec erratum; the ladder citation corrected to "§7.1 ladder as re-mapped by §16.3: 8 → 7 pt in 0.5 pt steps, then ellipsis" (§7.2 is the identity-field/full-values contract); the discarded-`truncated`-flag gap reworded to "is recorded here as a backlog item" (no prior backlog record existed).

**Sign-off consequence:** the erratum may be implemented — spec §16.4 fraction sentence + §16.10 erratum paragraph, plan.ts `fracs = [0, 0.34, 0.49, 0.75, 1]`, and a regression test asserting every fixture damage string prints in full on page 1 on both paper sizes. S3.1 evidence cells are re-run after implementation (all cells: the page-1 attacks table geometry changed).
