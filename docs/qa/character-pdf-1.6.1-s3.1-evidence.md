# S3.1 evidence — golden-image re-done (release 1.6.1, 2026-12-21)

Task S3.1 of [plans/1.6.1.md](../plans/1.6.1.md), on the S2 tree + fixture fix (`f1e6ae6`).
Evidence collector: in-session agent. All rendering/inspection ran with `env -u LD_LIBRARY_PATH`;
scripts and images live OUTSIDE the repository in `/tmp/s3-evidence/` (32 PDFs, 94 PNGs @150dpi,
per-page pdftotext, report.json) and `/tmp/s3-evidence-rerun/` (independent cross-process rerun).
Repo untouched by the evidence run (`git status` clean before/after).

## Verdict matrix (32 cells: 8 fixtures × 2 sizes × 2 descriptions modes)

| fixture | size | pages (off/on) | bytes (off/on) | determinism | fonts | warnings | visual |
|---|---|---|---|---|---|---|---|
| simple2014 | a4 / letter | 2 / 2 | 40342 / 40017 (mode-identical) | PASS (in-process + cross-process `cmp`) | SS3 subsets | [] | PASS |
| simple2024 | a4 / letter | 3 / 3 | 49522 / 49253 (mode-identical) | PASS | SS3 subsets | [] | PASS |
| pactMulticlass2024 | a4 / letter | 3 / 3 | 50564 / 50341 (mode-identical) | PASS | SS3 subsets | [] | PASS |
| stress40(false) | a4 / letter | 4 / 4 | 52611 / 52112 (mode-identical) | PASS | SS3 subsets | [] | PASS |
| stress40(true) | a4 / letter | off 4 / on 5 | off 52611·52112 / on 57962·57342 | PASS | SS3 subsets | [] | PASS |
| longName2024 | a4 / letter | 2 / 2 | 43630 / 43473 (mode-identical) | PASS | SS3 subsets | [] | PASS |
| longClassLine2014 | a4 / letter | 3 / 3 | 42610 / 42228 (mode-identical) | PASS | SS3 subsets | [] | PASS (D4 note) |
| cjkAndUncovered2014 | a4 / letter | 2 / 2 | 83635 / 83314 (mode-identical) | PASS | SS3 + NotoSansSC | 2 (the emoji) | **FAIL — D1** |

Page-count actuals match expectations (stress40(false) carries no descriptions so on≡off; only the
four stress40(true)-on cells have unique bytes). All PDFs < 1 MB (max 83,635 B). Determinism verified
both in-process (double render) and cross-process (independent rerun, `cmp` byte-identical, 32/32).
**Visual verdict arithmetic: 28/32 cells PASS; the 4 cjkAndUncovered2014 cells (2 sizes × 2 modes,
2 distinct byte-streams, off≡on per size) FAIL on D1.** (Cell arithmetic corrected per Game Designer
QA condition 2; the collector's report.json carries no visual/monochrome/grid verdict fields — those
claims live in this note only, minor auditability gap noted by QA.)

## Contract re-verification on real output
- **pdffonts**: every PDF shows only the embedded OFL subsets — SourceSans3-Regular-* +
  SourceSans3-Semibold-* (CID TrueType, Identity-H, emb=yes, uni=yes; `sub=no` matches the 1.6.0 QA
  baseline); the four cjk PDFs add NotoSansSC-Regular (CID Type 0C). No other faces anywhere.
- **pdftotext / extractPdfText**: 4612 label checks, 0 failures — page 1 of every render shows
  CHARACTER SHEET, the identity labels, ABILITIES, SAVES & SKILLS, COMBAT, AT THE TABLE and the frozen
  attribution; page 2 the section headings; page 3 SPELLCASTING / SPELL SLOTS / SPELL LIST when
  present; footer (frozen attribution centred + right-aligned page label, no rule line) on every page.
- **Warnings**: only the four cjk cells, exactly 2 each (U+1F642/U+1F643 drawn as §8.4 placeholder
  rectangles); the other 28 cells are [].
- **Monochrome scan**: 94/94 pages fully grey (#FFFFFF / #000000 / #F0F0F0 zebra / #808080 G50 +
  antialias blends only). Zebra phase objectively verified (#F0F0F0 on odd visual rows, all columns).
- **Grid conformance (visual, per §16.4)**: masthead + knocked-out name + right block (clean 2-line
  wrap on the 80-char name), double rule, identity pairs, blank Size/XP write-ins, 2014 list layout
  (six plates, inverted modifier tabs, 18 skills in 3 zebra-banded columns) vs 2024 grouped layout
  (2×3 plates, no zebra — matches the signed spec), combat plates with heavy bottom rules, blank
  tracking band (3 circles + 3 squares; 6/10 exhaustion squares), EQ∥FT zones, page-2 blank dotted
  write-ins, page-3 slot circles + inverted spell-list group headers, CONTINUED mastheads.
- **Coverage (honest)**: 55 distinct pages directly inspected in 7 batches; 73/94 pages covered
  visually (directly or via byte-identical siblings); all task-required coverage met (32/32 page-1s;
  simple2014 + simple2024 all pages both sizes; all named stress/continuation spot-checks). The
  remaining 21 letter-size continuation/character/spellcasting pages were verified programmatically
  (4612 label checks, pdffonts, monochrome scan, determinism) with their templates visually verified
  on A4/byte-identical siblings. Attacks-table and spell-list zebra are not exercised by any fixture
  (1 attack row; single-line spell rows) — verified in code + the owner-approved mockup only.

## Defects and observations (filed per plan: back to S2 / owner decision)

- **D1 — DEFECT, pre-existing (not an S2 regression): CJK glyphs render as tofu in real viewers.**
  `cjkAndUncovered2014` page 1: the masthead name 龍裔法師·稻妻の雷 renders as 8 tofu boxes in poppler
  (footer page label also tofu); Ghostscript renders 7/8 with the final 雷 as .notdef. Root cause —
  **attribution corrected 2026-12-21 by the fix investigation** (record correction below): the broken
  CFF is produced inside the installed dependency `@pdf-lib/fontkit@1.1.1` (`CFFSubset`, driven by
  pdf-lib's `CustomFontSubsetEmbedder` from `render.ts`'s `embedFont(..., { subset: true })`);
  `fonts.ts` only loads font bytes and contains no subsetting code. (A) `CFFSubset.encode` writes the
  header `offSize` from `this.cff.length` — a stray decode side effect equal to 24 (`0x18`) for this
  font, outside the spec's 1–4 — so poppler rejects the entire font (proven by patching the byte to
  `0x04` + rebuilding the xref: `/tmp/cjk-161-patched-header.pdf`, syntax errors gone, 7 glyphs
  render); (B) `subsetFontdict` attributes each glyph to the last pushed FD instead of its own (both
  `FDSelect.fds` and the used-subr buckets), so glyph cid00008 (雷) is mapped to a 207-subr FD
  (bias 107) instead of its own 22 387-subr FD (bias 1131) and its verbatim charstring's subr calls
  resolve to 11329/5123 — out of range, unrenderable in any renderer. The embedded Noto CFF stream is
  byte-identical to a v1.6.0-tag render (sha256 314656652dc1c0ea; the whole `apps/server/src/pdf/`
  tree is identical between the v1.6.0 tag `01ba876` and `840ca39`), so this shipped in 1.6.0. Text-extraction tests cannot catch it (the ToUnicode map is intact; the glyph
  outlines are broken) — poppler prints `Syntax Error: Embedded font file may be invalid` ×8 on these
  PDFs only. **Owner decision (2026-12-21, recorded below): fix before tag** — after the investigation
  corrected the diagnosis, the owner approved carrying a two-hunk `pnpm patchedDependencies` patch on
  `@pdf-lib/fontkit@1.1.1` (spec-valid header `offSize` + FD-keyed `subsetFontdict` bookkeeping),
  proven in-memory against the real renderer (8/8 glyphs render in poppler + Ghostscript with zero
  errors, double render byte-identical, +65 B, non-CJK fixtures byte-identical). **Game Designer QA
  confirmed at byte level** (Noto CFF stream byte-identical between a fresh 1.6.0-code render and the
  evidence PDF; viewed all three renders: unpatched 1.6.0 and 1.6.1 show 8 tofu boxes, the
  offSize→0x04 patched file renders real glyphs) and framed it as a **gate-scope gap** — the §8 gate
  is a per-run coverage scan, D1 is outline corruption in CFF subsetting — that does not block
  S3.1-done but must be an explicit owner decision before tag (QA recommends fix-before-tag if CJK
  names are exportable in the release window, plus a visual-render CI check either way). Note: 1.6.0's
  P4.2 owner-machine legs (headed Chrome incl. a CJK export) were still open at ship — that leg would
  have caught this. Suggested follow-up regardless: a visual-render CI check.
- **D2 — DEFECT, S2-introduced regression (Game Designer QA finding): A4 ATTACKS damage column loses
  the damage type with no recovery path.** Verified by QA against a 1.6.0 archive render (`840ca39`,
  identical fixture string): 1.6.0 printed `Mace +4 1d6+2 bludgeoning` **in full on both sizes**
  (fixed 90 pt damage column, 88 pt fit width at fixed 9 pt). S2 re-derived the column to the §16.4
  fraction 0.20 × left-zone width ≈ 67.6 pt on A4 with cell fit width colW − 12 ≈ 55.6 pt on an
  8→7 pt ladder → mid-word cut `1d6+2 bludgeoni…`. The earlier framing "full string present in the
  text layer" is **false for A4** (true only for Letter — no A4 page contains "bludgeoning", paper or
  text layer). No fallback exists: §7.2's full-values block covers identity fields only, and the S2
  attack-cell code discards `fitOneLine`'s `truncated` flag (plan.ts `planAttacksTracking`). The damage
  type is rules content; losing it on one paper size with no recovery path is a content-contract
  regression vs 1.6.0. **Game Designer recommendation: spec errata before tag** (widen the Damage
  fraction / reduce the 12 pt cell padding / lower the attack-cell floor toward the 6.5 pt global
  invariant, or feed attack-cell truncations into the full-values block) — not "accept as designed"
  without explicit owner sign-off. **Owner decision required before tag.**
- **D3 — observation, confirmed acceptable by QA:** feature entries split mid-entry across column/page
  breaks in stress40(true) on-mode (entry 22's name line orphaned at a column bottom with its
  description at the next column top; entry 37's description splits across pages at a **line
  boundary** — whole lines, no half-cut row, consistent with §7.1's letter). QA also found the
  `keepNext` flag is dead code in **both** 1.6.0 and 1.6.1 (declared and set, never read by
  `placeList`) — pre-existing, not an S2 regression; errata-pass note (honor keepNext or document
  the split).
- **D4 — confirmed intended by QA, no errata:** all continuation blockHeading-class labels use G50
  (personality labels, spell-list headings, full-values labels) while section headers are K and
  §16.4's own identity labels are G50 — idiom-consistent; the legal §16.7 re-sign signed the tree
  with inks K/G50/paper/zebra only.

## QA
**Game Designer: PASS-with-conditions (2026-12-21).** The evidence is sufficient and independently
reproducible — QA re-rendered three cells on HEAD (`f1e6ae6`) with `cmp`-byte-identical PDFs, and
independently re-verified monochrome on 7 sampled pages (max channel delta 0). Rules numbers: no
issues (spot-checks against payloads all match; post-`f1e6ae6` fixtures rules-consistent). D1
confirmed at byte level (Noto CFF stream byte-identical between a fresh 1.6.0-code render and the
evidence PDF; offSize 0x18 at header byte[3]; the PDF font path — `fonts.ts`/`render.ts` — is
content-identical between v1.6.0 and main, and the subsetting code lives in the installed
`@pdf-lib/fontkit@1.1.1`) — QA's view: a
gate-scope gap (the §8 gate is a per-run coverage scan; D1 is outline corruption in CFF subsetting),
**does not block S3.1-done, must be an explicit owner decision before tag** (QA recommends
fix-before-tag if CJK names are exportable in the release window, plus a visual-render CI check
either way). D2 re-framed as an S2-introduced regression per above — **owner decision before tag,
errata recommended**. D3 acceptable (whole-line splits; keepNext dead code in both versions).
D4 confirmed intended. Conditions applied to this note: (1) D2 parenthetical corrected and re-framed;
(2) cell arithmetic stated precisely (28/32 visual PASS, D1 = 4 cells). QA's non-blocking errata
notes: report.json verdict fields (auditability); the spec's "page 4+" continuation phrasing vs the
tested emit order (main → page-1-overflow continuation → bands → spellcasting, identical in 1.6.0
and 1.6.1 and golden-tested in both) — one-line errata candidate.

## Owner decisions (2026-12-21)

The owner ruled on the two gating defects and the two fixture caveats:

- **D1 — fix before tag.** The fix investigation (phase 1, read-only) corrected the diagnosis: the
  root cause lives in the installed `@pdf-lib/fontkit@1.1.1` dependency (`CFFSubset`), not in
  `fonts.ts` — the originally envisioned fonts.ts task was not executable as stated. The owner
  approved on 2026-12-21 carrying a minimal two-hunk `pnpm patchedDependencies` patch on
  `@pdf-lib/fontkit@1.1.1` (spec-valid header `offSize` + FD-keyed `subsetFontdict` bookkeeping),
  proven in-memory: 8/8 CJK glyphs render in poppler + Ghostscript with zero errors, double render
  byte-identical, size +65 B (83,700 B), `pdffonts` unchanged, all non-CJK fixtures byte-identical
  (zero blast radius). Implementation with the full test-evidence plan (in-test structural CFF gate,
  cjk fixture in the byte-determinism list, host-tool render checks, blast-radius re-proof) plus its
  own review cycle runs before `v1.6.1` is tagged; a visual-render CI check is to be added
  regardless. Full proposal: `/tmp/fonts-fix-proposal.md` (outside the repo).
- **D2 — widen the Damage column.** The owner approved a narrow §16.4 spec errata widening the
  ATTACKS Damage column fraction (currently 0.20) — signed by the Legal Compliance Checker and the
  Game Designer before implementation — over the reduce-padding / lower-floor / full-values
  alternatives.
- **Fixture expertise — intended.** `longClassLine2014`'s acrobatics/stealth revert to 13 (rogue
  Expertise: +3 dex + 2×5 proficiency); the rules-consistency guard test gains an explicit expertise
  carve-out, and the payload's inability to model expertise is recorded as a backlog item (modelling
  it would be a schema change, out of 1.6.1 scope).
- **Attack strings — corrected.** The fixture attack strings are corrected to their own rules math:
  stress40 Mace `+3` / `1d6+0 bludgeoning` (str +0, proficiency +3); `longClassLine2014` Shortsword
  `1d6+3 piercing` (finesse dex +3; its `+8` bonus was already correct).
- **Defect round 2 (2026-12-21, after the code review and the security review both returned FAIL).**
  The owner ruled on four further items: (1) expertise encoded via the `build.skills` ':expertise'
  suffix — `view.ts` already parses it and draws the §3.3 ring, so the marker matches the doubled
  total; the guard derives proficiency from the suffix and the per-fixture carve-out is removed
  (the earlier 'payload cannot model expertise' premise was wrong; the builder producing suffix
  strings is the backlog item); (2) `simple2024`'s Quarterstaff corrected to `+1` /
  `1d6-1 bludgeoning` (str 8, PB 2, strength-based); (3) the pre-existing superlinear `wrapPieces`
  hard-break (security MED F-1.6.1-1) fixed before tag via a binary-search prefix fit; (4) the
  restyle-introduced page-3 spell-list heading §8 scan bypass (security LOW F-1.6.1-2) fixed before
  tag by routing the heading through `log.pieces`. Implemented in `4379715`; the D1 gate walker
  rewrite (code-review MED) in `aca7cbc`.

**Record correction (2026-12-21).** The D1 root-cause attribution originally recorded in this note
(`fonts.ts`) was wrong: the CFF subsetting that produces the broken stream runs inside the installed
`@pdf-lib/fontkit@1.1.1` dependency (`CFFSubset`, via pdf-lib's `CustomFontSubsetEmbedder`); `fonts.ts`
only loads font bytes. Cause (B) was also refined: charstrings are copied verbatim and `subsetSubrs`
is index-preserving, so the defect is the FD misattribution in `subsetFontdict` (FDSelect + used-subr
buckets keyed to the last pushed FD), not a missing operand remap. Commit attributions of the form
'1.6.0 @ `840ca39`' were imprecise: `840ca39` is a post-tag graphify chore on main, not the v1.6.0 tag
(`01ba876`) — but `git diff v1.6.0 840ca39 -- apps/server/src/pdf/` is empty, so every 1.6.0
comparison in this note ran against genuine 1.6.0 PDF code and stands. The 'shipped in 1.6.0'
conclusion is confirmed (byte-identical embedded CFF stream in a v1.6.0-tag render).

**Resolution status (2026-12-21) — FINAL.** D2: erratum signed narrow by both rows (fractions pinned
0 / 0.34 / 0.49 / 0.75 / 1), implemented in `87fcf64` with a regression test that fails on the old
geometry; spec §16.4/§16.10 and the legal review record updated (`d5fb01b`). D1: owner approved the
carried `@pdf-lib/fontkit` patch; implemented in `16eed4a` + `71329d9` (structural gate + cjk in the
determinism list), gate walker rewritten to true Type2 semantics in `aca7cbc` after code review.
Defect round 2 (`4379715`): `wrapPieces` binary search (F-1.6.1-1), page-3 heading §8 scan
(F-1.6.1-2), expertise suffix encoding, Quarterstaff correction. D5 (filed by the S3.2 auditor,
owner decision fix-before-tag): face-aware measurement in `cd18b6a` — noto-kind pieces now measured
with the Noto face; the CJK footer label overflow (17.05 pt past the right margin) is closed.
Reviews: code reviewer **PASS** (re-review + D5 delta, tests proven non-vacuous pre-fix); security
S4.2 **PASS** (report + D5 addendum in [../security/g61-pdf-renderer-1.6.1.md](../security/g61-pdf-renderer-1.6.1.md)).

**Final evidence re-run (2026-12-21, on the D5-fixed tree `67abbd3`; renderer code unchanged at
`5cd1f07`).** All 32 cells PASS: page counts per expectations, determinism 32/32 in-process +
32/32 cross-process `cmp`, < 1 MB (max 83,699 B), pdffonts only the embedded OFL subsets with zero
poppler syntax errors, 4612 label checks 0 failures, warnings only the 4 cjk cells (2 emoji each),
monochrome 94/94 pages. Visual: every page-1 attacks table prints all damage strings in full at the
new fractions (D2 fixed); longClassLine2014 draws the §3.3 expertise rings next to totals 13;
simple2024 reads `+1` / `1d6-1 bludgeoning`; the cjk masthead renders 8/8 real glyphs in poppler and
Ghostscript with embedded CFF sha256 `59804a93d2bf…` exactly as simulated (D1 fixed); pixel-diff vs
the original matrix shows 0 unexplained regions. D5 re-verified: right ink margin 19.2 pt →
35.5–36.5 pt on all 8 cjk page-renders, footer label flush at the margin, masthead name at 17 pt
untruncated; 28/28 non-CJK cells byte-identical. Evidence outside the repo: `/tmp/s3-evidence-final/`
(full 32-cell matrix, pre-D5 tree) + `/tmp/s3-evidence-final-rerun/` (its cross-process rerun) +
`/tmp/s3-evidence-final-d5/` (the 4 cjk cells re-run on the D5-fixed tree) +
`/tmp/s3-evidence-final-d5-rerun/` (the post-D5 cross-process rerun; FINDINGS.md in each). Label
checks: 4,612 over the full pre-D5 matrix, plus 508 over the post-D5 cjk re-run, 0 failures in both.
Game Designer final QA: **PASS** (1,962 independent assertions, 0 failures; all attack strings
verified against each fixture's own rules math; expertise rings match the doubled totals; D1/D5
host-renderer proof independently replicated). The S3.2
print/accessibility record is [character-pdf-1.6.1-s3.2-check.md](character-pdf-1.6.1-s3.2-check.md).
