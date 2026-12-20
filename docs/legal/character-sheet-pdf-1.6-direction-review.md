# Legal boundary review — release 1.6 direction (task P1.2)

| | |
|---|---|
| Date | 2026-12-20 |
| Task | P1.2 of [plans/1.6.md](../plans/1.6.md) — Legal Compliance Checker review of the direction; QA: Product Manager |
| Reviewed | [design/character-sheet-pdf-1.6.md](../design/character-sheet-pdf-1.6.md) (the QA-corrected direction, accepted by the owner at P1.1 step 3 the same day) against [character-sheet.md](character-sheet.md) (C0.2) §3, §6, §7 |
| Result | **SIGNED** — the direction stays on the allowed side of C0.2 §3; this gate unblocks P2.1. The point-grid spec re-sign (P2.1 step 6) and the built-result re-verification (G6.2) remain exit criteria per §6f |

**This is not legal advice** — the same standing caveat as the C0.2 brief itself: a working review by a compliance checker (an AI agent), not reviewed by a lawyer.

## 1. The §5 boundary table against C0.2 §3

Every "may be adopted" item in the direction's §5 is an idea, an inventory entry or mechanics terminology — the allowed side of C0.2 §3:

| Direction §5 item | C0.2 §3 basis | Verdict |
|---|---|---|
| The section inventory (what a sheet carries) | "An original layout with the familiar sections" — arrangement of section titles is an idea | allowed |
| Grouping ideas (skills under the governing ability; a combined attack-bonus/DC column; a physical-description band) | ideas about arrangement, to be expressed in our own boxes, proportions and typography | allowed |
| Mechanics terminology (ability/skill names, "armour class", "hit dice"; the D20 'Inspiration'/'Heroic Inspiration' labels as ruleset data) | C0.2 §2: game mechanics and terms are not copyrightable; §3 allows our own wording even where the meaning matches | allowed |
| A prominent identity band and write-in lines for table use | principle, not expression | allowed |

Every "must not be adopted" item maps onto C0.2 §3's not-allowed column one-for-one: banner/dragon/logo art, parchment textures, decorative frames and corner ornaments (→ "ornament, corner art, decorative frames… any WotC logo, wordmark, cover art, sheet artwork"); the shield-shaped AC box and diamond pips (→ "the distinctive graphics of the official form's death-save or pip boxes"); box arrangements and proportions reproduced closely enough to be mistaken (→ trade dress, C0.2 §2); the samples' footer wording and form-field names (→ "WotC's distinctive wording"); their page size (→ our A4/US-Letter stands, C0.2 §3 allows exactly those); any implication of officialness with the frozen C0.2 §7 footer on every page (→ "any statement or implication that the sheet is official"; §7's every-page rule).

## 2. The L-decisions against the allowed side

L1 (keep the 3-content-page model), L2/D16 (ruleset-dependent stats row — a grouping idea, geometry to be derived from our own content needs), L3/D17-as-amended-by-D33 (blank write-in Size/XP boxes — plain lines, no payload), L4/D20 (plain boxes, no shield field, no shaped boxes; the inspiration label as ruleset data), L5 (combined bonus/DC column — grouping idea, own column heads), L6 (keep our per-level spell lists; the flat table deferred), L7/D18/D19 (blank write-in bands — plain lines), L8 (unchanged K/G50/G25 ink model, plain rectangles, hairlines; explicitly no art, banners, shaped boxes, pips, frames or textures), L9 (footer frozen verbatim per C0.2 §7 on every page; own wording, British spelling), L10 (the inherited invariants, including no rules text in fixtures or evidence). **None crosses into expression.** D34 (rest state stays printed blank) adds no content and no risk.

## 3. Handling rules confirmed sufficient (direction §1)

Verified in this session, not assumed:

- `docs/sample/` is gitignored (`.gitignore:13`) and **zero sample files are tracked** (`git ls-files docs/sample/` empty) — reference-only holds.
- No tracing, no measuring-to-reproduce: the only point dimensions in the direction document are the samples' page-size metadata (recorded as facts and explicitly *not* adopted per §5) and our own type-scale floors; no sample box coordinates appear anywhere.
- No sample expression reproduced: the P1.1 QA pass found and removed the one verbatim footer quote (finding F3); a grep across the direction, the plan and the QA note confirms the sentence no longer appears in any repository document.
- Evidence renders never include the samples: P4.1 keeps images in the session scratchpad only, and the data rule keeps them out of the repository.

## 4. Conditions carried into P2.1 (binding on the re-spec)

1. Per-box provenance notes (P2.1 step 3): which sample fact, if any, informed each box, and why the result is our own expression — the legal re-sign at P2.1 step 6 checks these notes against this review.
2. No sample coordinates, proportions copied closely enough to be recognisable, shaped boxes, pips, frames, artwork or sample wording anywhere in the spec or the renderer.
3. The footer stays the frozen C0.2 §7 wording on every page; all new labels are our own wording (British spelling) and join the glyph-gate set.
4. The samples remain gitignored and out of every evidence artifact through G6.2.

**Signed:** Legal Compliance Checker, 2026-12-20 (executed in the owner's session; QA challenge by the Product Manager role recorded in the plan's P1.2 closure note). The direction is signed; P2.1 may start. The spec re-sign and the G6.2 built-result re-verification remain open exit criteria.
