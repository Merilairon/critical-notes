# Release 1.6.3 — C8.8 §14.2 editor-distance re-measurement

**Date:** 2026-12-23 · **Owner:** Evidence Collector · **QA:** UX Architect (read and challenge; findings and
resolutions recorded at the end)
**Tree measured:** `main` at `9ed2c91` — the C8.6 code state (`bcdce66`, the last code commit) plus docs-only
commits (`git diff bcdce66..9ed2c91 -- apps packages` is empty); built bundle (`pnpm build`,
`node apps/server/dist/main.mjs`, `/api/health` → `1.6.2`) on a fresh temp data dir with the real 5etools clone,
repo-root cwd. **Before-build:** the B4.1 commit `2f884c2` (`/api/health` → `1.5.2`) in a git worktree, same harness,
same seeds. Task: `docs/plans/1.6.3.md` C8.8 — re-run the F2.3/1.5.3/B1.1 harness against the final stepper shape
after the 1.6.3 web waves (C8.4–C8.6: the per-class prepared UI, the cantrip-swap sub-step, the refactors), per the
§14.2 amendment of 2026-12-22.

## Method (held constant across both builds — the M6.3 pattern as executed in `docs/qa/band-measurement-1.5.3.md`)

- System Chrome through Playwright (`channel: 'chrome'`), contexts `390×844` and `320×640`, both `isMobile`,
  `hasTouch`, `deviceScaleFactor 2`, mobile UA (a Pixel 8 Chrome 130 string — this harness's addition; the 1.5.3
  record did not record a UA). All `<details>` forced collapsed before every measurement (asserted 0 open of 4 on
  the PC page in every run); `getBoundingClientRect().top + scrollY` at scroll 0; band =
  `section[aria-label="Play tracking"]`, editor = `cn-block-editor`; group heights per `[role=group]` inside the band
  filtered with `checkVisibility()` (rect queries force layout inside `content-visibility:hidden` subtrees), plus the
  disclosure summary (`details > summary`) as its own entry. Sideways scroll = `scrollWidth − clientWidth`.
- 200 % text emulated as root font-size `32px` (WCAG 1.4.4 text-resize semantics), as in the 1.5.3 note.
- Themes: light and dark `colorScheme` measured for the lvl1-clean and lvl20c-notebound seeds on both builds —
  identical in every figure (parity probe recorded below), matching B4.1's "both themes identical" claim for the
  measured seeds.
- Seed: one 2014 campaign with `crossEdition: true`; PC pages created through `POST /api/campaigns/:cid/characters`
  (identifiers only, no rules text), tracking state through `PATCH .../sheet`. Characters (builds stated exactly;
  all findings warn-only per D11 and ride the sheet — none block creation):
  - **lvl1 clean** — level-1 wizard, clean tracking (no death saves, exhaustion, concentration or conditions). Build:
    hand-set final scores `str 9 / dex 14 / con 15 / int 16 / wis 13 / cha 11` (the build's `abilityMethod` key says
    `standard`; the derivation warns `method-unchecked` — the base scores are not recorded), `race:human|phb`, `background:acolyte|phb`,
    `class:wizard|phb` level 1, skills `arcana, history`, languages `common`, spells: cantrips `fire bolt, mage hand,
    light` (3 — the derived count for a level-1 wizard), known `[]`, prepared `magic missile, shield, sleep,
    detect magic` (4 — wizard level 1 + Int mod +3). Count-legal; the after-build's derivation carries 6 warn-only
    findings, all standing by-hand markers (`feature-internal`, `species-trait`, `background-feature`,
    `method-unchecked`, `language-choices-missing`) plus `spellbook-missing` (the 6-spell spellbook unrecorded in
    `spells.known`) — no count warnings. The before-build predates character spells (1.6.2): its seed omits the
    `spells` key entirely and 1.5.2 had no spell validation.
  - **lvl1 loaded** — the same build, tracking: death saves 2/2, exhaustion 4, concentration `a test spell with a
    longer concentration name`, 3 noted conditions (the first 3 uids of the condition list below, notes
    `until the end of the fight 1..3`). New seed with no 1.5.3 comparable; recorded for the record.
  - **lvl20b** — sorcerer 17 / warlock 2 / barbarian 1, **loaded**: 10 noted conditions (the first 10 uids of the
    condition list below, notes `until the end of the fight 1..10`), death saves 2/2, exhaustion 4, concentration
    `a test spell with a longer concentration name`. Build: hand-set final scores `str 16 / dex 14 / con 15 / int 10 /
    wis 13 / cha 16`, `race:human|phb`, `background:acolyte|phb`, classes `sorcerer|phb` 17, `warlock|phb` 2,
    `barbarian|phb` 1 (all multiclass prerequisites met), skills `arcana, history, insight`, languages `common`,
    spells: cantrips `fire bolt, light`, known `shield, magic missile`, prepared `[]`. The after-build's derivation
    carries 36 warn-only findings — dominated by `hp-method-missing` ×19 (the API-creation HP-accrual gap the 1.5.3
    plan §2 documented as a side finding: HP accrual happens only through the level-up flow), `asi-unrecorded` ×4,
    `subclass-missing` ×2, `spell-known-missing` (16 known-spell choices, "the list changes only on level-up") —
    the same warning profile the 1.5.3-era seeds carried.
  - **lvl20c** — the same build and tracking as lvl20b with **20 noted conditions** (the schema maximum): the
    condition list is the 15 PHB uids (blinded, charmed, deafened, exhaustion, frightened, grappled, incapacitated,
    invisible, paralyzed, petrified, poisoned, prone, restrained, stunned, unconscious — the options route's order)
    plus 5 XPHB uids (`condition:blinded|xphb`, `charmed`, `deafened`, `frightened`, `grappled` — data order,
    exhaustion skipped as redundant with the exhaustion tracker), notes `until the end of the fight 1..20`.
  - **notebound** — lvl20c re-patched with all 20 notes at the 200-char schema maximum (`x` × 200).

**Seed reconstruction (recorded because the 1.5.3 harness was not committed).** The options route lists only the 15
PHB condition uids: `listAvailable` dedups each reprint group to its PHB representative in a 2014 campaign, so XPHB
uids never appear in the list. The tracking write still accepts them (`validateConditions` checks visibility, not
list membership — probed live), and the band renders an XPHB chip with the **raw uid as its name** (`conditionName`
falls back to the uid because the options list lacks it). The 1.5.3 figures were measured with that same rendering:
this harness reproduces every 100 %-text B4.1 stated figure for the measured seeds exactly (table below) — the
notebound seed especially, which matches at **both** widths (2731/3115/3749 @390 and 3365/3885/4627 @320 — the 3365 px
@320 conditions figure is B1.1's stated before-hybrid-B value; B4.1's after-note restates only band 3885 / editor 4627
@320, and the B4.1 build measures 3365 live) — and that
dual-width reproduction pins the original seed to this shape: 15 PHB + those 5 XPHB uids, the note strings
`until the end of the fight N` (28–29 chars — the "25-char notes" label in the 1.5.3 record and §14.2 is a shorthand
erratum; the exact strings are stated here), `x`×200 at the note
bound. (The raw-uid chip name is a pre-existing display quirk, identical on both builds and in the original 1.5.3
figures; see the observation at the end.)

**Spell-list independence (probed on the after-build).** A lvl1 page created with the spellbook filled (`known`
carrying all 6 spellbook spells, which also clears `spellbook-missing`) measures band 428 / editor 1062 @390 —
identical to lvl1 clean. The stored spell lists render inside the collapsed `<details>` and affect no measured
figure; the before-build measures the same figures with no `spells` key at all.

## Before / after (before = `2f884c2` B4.1 build, after = HEAD; every populated cell measured on both builds, "—" = not measured)

| Seed | Band before → after @390 | Editor before → after @390 | Band before → after @320 | Editor before → after @320 | Band @390 200 % | Editor @390 200 % |
|---|---|---|---|---|---|---|
| lvl1 clean | 428 → **428** | 1062 → **1062** | 548 → **548** | 1290 → **1290** | 1437 → **1437** | 2962 → **2962** |
| lvl1 loaded (3 noted) | 614 → **614** | 1248 → **1248** | 734 → **734** | 1476 → **1476** | — | — |
| lvl20b loaded (10 noted) | 992 → **992** | 1626 → **1626** | 1128 → **1128** | 1870 → **1870** | — | — |
| lvl20c envelope (20 noted) | 1532 → **1532** | 2166 → **2166** | 1668 → **1668** | 2410 → **2410** | — | — |
| lvl20c note bound (200-char notes) | 3115 → **3115** | 3749 → **3749** | 3885 → **3885** | 4627 → **4627** | — | — |

**Every populated delta is 0.** Band tops identical on both builds (424 px @390, 528 px @320, 1136 px @200 % — the
last is this harness's measurement; the 1.5.3 record states band tops only at 100 %). Group breakdowns identical
group-for-group on both builds. @390 / @320 per seed — death saves 116 / 172; conditions 44 / 44 (lvl1 clean),
230 / 230 (lvl1 loaded), 608 / 608 (lvl20b), 1148 / 1148 (lvl20c), **2731 / 3365 (notebound — the one seed whose
conditions group grows at the narrower width)**; exhaustion 96 / 96; concentration 44 / 96; disclosure summary
44 / 56–72 (272 at 200 %). Post-band region unchanged: 1062 − 424 − 428 = **210 px** @390 and
1290 − 528 − 548 = **214 px** @320, exactly the 1.5.3 frame. No sideways scroll in any run, either build, any
viewport including 200 % text and the note bound. Theme parity (probe): lvl1 clean and lvl20c notebound measure
identical band/editor in light and dark `colorScheme` on both builds (428/1062 and 3115/3749).

## Reproduction of the §14.2 / B4.1 stated figures (measured on the before-build; 100 %-text figures for the measured seeds, plus the two 200 %-text rows carried for the method note)

| Stated figure (`docs/design/character-builder-ui.md` §14.2, `docs/qa/band-measurement-1.5.3.md` B4.1) | Stated | Measured | Verdict |
|---|---|---|---|
| Clean level-1 editor top @390×844 (band 428, band top 424) | 1062 px | 1062 px | reproduces exactly |
| Clean level-1 editor top @320×640 | 1290 px | 1290 px | reproduces exactly |
| Clean level-1 band @200 % text | 1437 px | 1437 px | reproduces exactly |
| Clean level-1 editor top @200 % text | 3026 px | 2962 px | −64 px — method note below |
| Loaded worst case, 10 noted conditions, editor @390 / @320 | 1626 / 1870 px | 1626 / 1870 px | reproduces exactly |
| 20 noted conditions (schema max), editor @390 / @320 | 2166 / 2410 px | 2166 / 2410 px | reproduces exactly |
| 200-char note bound, editor @390 / @320 | 3749 / 4627 px | 3749 / 4627 px | reproduces exactly |
| Conditions groups 608 / 1148 / 2731 px (@390) | 608 / 1148 / 2731 | 608 / 1148 / 2731 | reproduces exactly |
| Post-band region 210 px @390 / 214 px @320 | 210 / 214 | 210 / 214 | reproduces exactly |

Not re-measured (outside C8.8's checklist scope, recorded so the claim above stays scoped): B4.1's lvl20a and lvl20d
rows (the clean-character pool-count invariance), the 200 %-text loaded rows (lvl20b 2785/4374, lvl20c 4197/5787),
and the 432 px end of B4.1's 200 % summary range.

**Method note — the −64 px at 200 % text.** The band reproduces exactly (1437 px) and the band top measures 1136 px
on both builds, but the editor top measures 2962 px on **both** builds against the stated 3026 px. Five injection
variants (root font-size 32 px with and without `!important`, inline style, `200%`) all agree at 2962 px, so the
offset is not an emulation choice; it is constant across builds. Where it sits — in the chrome above the band or in
the post-band region — cannot be determined: the original B4.1 run never recorded its 200 % band top (the 1.5.3
record states band tops only at 100 %). It cancels out of the before/after comparison — the delta is 0 — and is
recorded here the way the 1.5.3 note recorded its +16 px chrome offset (resolution 1): a rendering-environment
difference from the original B4.1 run, not a product change. The 200 % figure carries no budget (§14.2's distance
figure applies at 100 % text); if §14.2 is ever re-measured again, this harness's frame is the one to quote.

## Verdict

- **The 1.6.2/1.6.3 waves did not grow the always-visible phone flow on any measured seed.** The longer creation
  stepper (the Spells step), the per-class prepared UI (D41), the cantrip-swap sub-step (D42) and the C8.6 refactors
  leave every populated cell byte-identical before/after: band, band top, editor top, every group height, the
  disclosure summary, the post-band region, sideways scroll (none), details state (all collapsed), theme parity.
- **Every measured 100 %-text §14.2 figure stands unchanged**, with the seed named as §14.2 already states: clean
  level-1 editor top **1062 px** @390×844 (band 428) / **1290 px** @320×640; loaded worst case **1626 px** (10 noted
  conditions, notes `until the end of the fight N`) / **2166 px** (20 noted, the schema maximum) / **3749 px** (200-char note bound)
  @390×844 — 4627 px @320×640 at the note bound. The before-build reproduces every one of them exactly. The one
  stated figure this harness does not reproduce is the 200 %-text editor top (2962 vs 3026, both builds — method
  note above; delta 0). §14.2's pool-count invariance claim (lvl20a/lvl20d) was not re-measured.
- **No owner decision is needed.** The operative comparison is the D28 re-baselined §14.2 figure, not the literal
  700 px: §14.2's own measurement history voids the 700 px literal (it "needs band ≤ 82 px, impossible with any
  visible control"), and C8.8 item 2's "over the 700 px budget" wording reads through that re-baseline. Against the
  re-baselined figures nothing moved, so the escalation path (owner decision + release placement) is not triggered.
  The loaded worst case remains over any first-screen figure exactly as D28 accepted and §14.2 states.
- **Observation (pre-existing, identical on both builds, out of C8.8 scope):** an XPHB condition noted on a 2014
  campaign renders its chip with the raw uid (`condition:blinded|xphb`) as the name, because the options list dedups
  reprint groups to the PHB representative and `conditionName` falls back to the uid. It does not affect any measured
  figure (both builds and the original 1.5.3 figures share it), but it is user-visible; flag for the backlog if the
  owner wants it fixed.

## QA challenge notes (UX Architect) and resolutions

Round 1 (NEEDS WORK) — nine findings, all resolved in this revision:

1. **BLOCKER — the lvl1 seed description contradicted the class data** ("2 cantrips, 2 known spells" matched no
   derived value). Resolved: the description now states the actual seeded build (3 cantrips, 4 prepared, known `[]` —
   count-legal for a level-1 wizard with Int 16) and the exact warn-only findings each seed carries on the
   after-build; the earlier wording came from a stale note, not the harness.
2. **MAJOR — "reproduces every B4.1 stated figure exactly" contradicted the table** (the −64 row; lvl20a/lvl20d and
   200 % loaded rows omitted). Resolved: the claim is scoped to the measured seeds' 100 %-text figures, the
   seed-pinning inference is rested on the dual-width notebound reproduction, and the not-re-measured rows are
   listed explicitly.
3. **MAJOR — false arithmetic claim** ("the @320 conditions group measures the same heights as @390 in every seed").
   Resolved: per-seed @320 heights stated; the notebound seed is called out as the one that grows (2731 @390 →
   3365 @320).
4. **MAJOR — seed reconstruction incomplete** (lvl20b's uids/note string, concentration text, ability scores
   unstated). Resolved: every seed's build, uids, note strings and tracking state are now stated exactly.
5. **MAJOR — verdict overclaimed** (included the 200 % 3026 figure and the unmeasured pool-count invariance).
   Resolved: verdict scoped to measured figures; both carve-outs stated.
6. **MINOR — table header vs "—" cells.** Resolved: header reworded.
7. **MINOR — −64 note overclaimed its location** (post-band region) and cited 1136 px as "the 1.5.3 harness frame".
   Resolved: location stated as undeterminable (the original 200 % band top was never recorded); 1136 px attributed
   to this harness only.
8. **MINOR — method silently altered the M6.3 pattern** (themes dropped, mobile UA added). Resolved: dark-theme
   parity probed on both builds for two seeds (identical); the mobile UA is now stated as this harness's addition.
9. **MINOR — "nothing over budget" cited C8.8 item 2's literal 700 px.** Resolved: the verdict now states explicitly
   that the operative comparison is the D28 re-baseline and that §14.2's history voids the 700 px literal.

Round 2 (PASS) — the QA re-read the revision and independently re-measured live against the running after-build with
the harness's exact method (10 runs): every figure in the tables reproduced, the seed builds and warn-only findings
matched the doc verbatim, the theme-parity and spell-independence probes confirmed, and the notebound @320 arithmetic
closes exactly (172 + 3365 + 96 + 96 + 72 + 84 chrome = 3885). Four label-precision minors were folded in before
commit: the "25-char notes" shorthand (the exact strings are 28–29 chars — the erratum originates in the 1.5.3
record's resolution 2 and propagates into §14.2; flagged to the owner, §14.2 itself not edited here as out of C8.8
scope), the reproduction-table header carve-out for the two 200 % rows, the 3365 px @320 attribution (B1.1's stated
value, live-confirmed on the B4.1 build), and the "standard array" label (now "hand-set final scores" with the
`method-unchecked` warning disclosed). The before-build's figures rest on this harness's runs (no before-build server
was left running for the QA's live re-verification); they are consistent with B4.1's stated after-numbers, which the
before-build reproduces exactly.
