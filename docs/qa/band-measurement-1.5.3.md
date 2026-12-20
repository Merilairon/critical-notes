# Release 1.5.3 — B1.1 worst-case measurement envelope

**Date:** 2026-12-20 · **Owner:** Evidence Collector · **QA:** Frontend Developer (read and challenge, no gate run)
**Tree measured:** `main` at `2c0e175` (the plan's verified baseline `82f45f8` plus the two docs commits), built bundle
(`pnpm build`, `node apps/server/dist/main.mjs`, `/api/health` → `1.5.2`) on a fresh `mktemp -d` data dir with the real
5etools clone, repo-root cwd. Task: `docs/plans/1.5.3.md` B1.1 — reproduce the plan's §2 baseline independently and extend
it to the full envelope. This note is the table OD1–OD3 were decided against (D28–D32, closed 2026-12-20) and the
before-picture B4.1 re-measures against.

## Method (the M6.3 pattern, as executed)

- System Chrome through Playwright (`channel: 'chrome'`), contexts `390×844` and `320×640`, both `isMobile`, `hasTouch`,
  `deviceScaleFactor 2`; themes via `colorScheme` light/dark with the app's default `system` theme mode.
- Seed: one 2014 campaign with `crossEdition: true` (so both PHB and XPHB condition uids are visible — 30 in the data),
  five PC pages created through `POST /api/campaigns/:cid/characters` (identifiers only, no rules text), tracking state
  through `PATCH .../sheet`. All `<details>` forced collapsed before every measurement;
  `getBoundingClientRect().top + scrollY` at scroll 0; band = `section[aria-label="Play tracking"]`, editor =
  `cn-block-editor`; group heights per `[role=group]` inside the band.
- 200 % text emulated as root font-size `32px` (200 % of the 16 px default; rem-based layout scales, the px-based 44 px
  minimums do not — WCAG 1.4.4 text-resize semantics). Recorded here because §2 did not record its emulation method.
- Characters (all level-appropriate tracking state):
  - **lvl1** — level-1 wizard, clean tracking (the F2.3 seed shape).
  - **lvl20a** — wizard 17 / barbarian 3, clean (derived: 9 slot levels, 2 hit-dice pools, Rage ×3).
  - **lvl20b** — sorcerer 17 / warlock 2 / barbarian 1, **loaded**: 10 noted conditions, death saves 2/2, exhaustion 4,
    concentration text (derived: 9 slot levels, pact ×2, 3 hit-dice pools, Sorcery Points ×17 + Rage ×2).
  - **lvl20c** — same build as lvl20b with **20 noted conditions** (the schema maximum; 15 PHB + 5 XPHB uids).
  - **lvl20d** — **every D23 resource on one legal build** plus pact magic: cleric 13 / sorcerer 2 / bard 1 / monk 2 /
    barbarian 1 / warlock 1 (derived: Channel Divinity ×2, Sorcery Points ×2, Bardic Inspiration ×1, Ki Points ×2,
    Rage ×2, pact ×1, 6 hit-dice pools, 8 slot levels).

## §2 reproduction — verdicts

| §2 figure (390×844 unless noted) | §2 | B1.1 | Verdict |
|---|---|---|---|
| lvl1 band | 530 px | **530 px** | reproduces exactly |
| lvl1 editor top | 1148 px | 1164 px | +16 px — resolved below |
| lvl20a band | 870 px | **870 px** | reproduces exactly |
| lvl20a editor top | 1488 px | 1504 px | +16 px — resolved below |
| lvl20b (loaded) band | 1606 px | **1606 px** | reproduces exactly with §2-equivalent note lengths (see resolution 2) |
| lvl20b editor top | 2224 px | 2240 px | +16 px — resolved below |
| lvl20b group breakdown | DS 116, conditions 608, exhaustion 96, concentration 44, rest 44, slots 260, pact 44, hit dice 164, resources 116 | **identical, group for group** | reproduces exactly |
| 320×640 bands (lvl1 / lvl20a / lvl20b) | 662 / 1194 / 1930 px | **662 / 1194 / 1930 px** | reproduce exactly |
| 320×640 editor tops | 1388 / 1920 / 2656 px | 1404 / 1936 / 2672 px | +16 px each — resolved below |
| lvl1 @ 200 % text band | 1665 px | **1665 px** | reproduces exactly |
| lvl1 @ 200 % editor top | 3223 px | 3255 px | +32 px (= 16 px × 2) — resolved below |
| App header | 56 px | 56 px | reproduces exactly |
| Post-band region @390 | ≈ 210 px | 210 px (214 px @320) | reproduces exactly |
| Sideways scroll | none in any run | none in any run (incl. 200 % and the 200-char bound below) | reproduces exactly |
| Both themes | — | dark = light in every figure | recorded |

**Resolution 1 — the constant +16 px on editor tops.** The band top measures 424 px here vs §2's 408 px; the difference
sits entirely in the page-editor chrome above the band (article padding plus the editor header/toolbar rows — the
wrapped save-indicator row alone accounts for 20 px when present), not in the band or the post-band region. It is
constant across all five characters and both widths, and this release does not touch that chrome. It cancels out of any
before/after comparison made with one held-constant method: B4.1 re-measures with this note's harness, so the
re-baselined §14.2 figure must be written from **this** note's numbers (band top 424 px at 390×844), not §2's.

**Resolution 2 — conditions-group seed sensitivity.** The conditions group's height scales with the note text length
(the schema allows 200 chars per note). §2's 608 px reproduced exactly with 25-char notes ("until the end of the fight
N"); an initial run with 7-char notes measured 452 px (band 1450 px). The envelope below therefore states its seed, and
the schema-maximum bound is measured separately (last table).

## The extended envelope (this note's method; editor top = 424 + band + 210 at 390×844, 528 + band + 214 at 320×640)

| Character | Band @390 | Editor @390 | Band @320 | Editor @320 | Band @390 200 % | Editor @390 200 % |
|---|---|---|---|---|---|---|
| lvl1 clean | 530 | 1164 | 662 | 1404 | 1665 | 3255 |
| lvl20a clean | 870 | 1504 | 1194 | 1936 | — | — |
| lvl20b loaded (10 noted) | 1606 | 2240 | 1930 | 2672 | 4106 | 5696 |
| lvl20c envelope (20 noted) | **2146** | **2780** | **2470** | **3212** | **5518** | **7108** |
| lvl20d all D23 resources + pact | 1234 | 1868 | 1606 | 2348 | 3357 | 4947 |

Group-level breakdown (px, `[role=group]` heights; @390×844 / @320×640):

| Group | lvl1 | lvl20a | lvl20b | lvl20c | lvl20d |
|---|---|---|---|---|---|
| Death saves | 116 / 172 | 116 / 172 | 116 / 172 | 116 / 172 | 116 / 172 |
| Conditions | 44 / 44 | 44 / 44 | 608 / 608 | 1148 / 1148 | 44 / 44 |
| Exhaustion | 96 / 96 | 96 / 96 | 96 / 96 | 96 / 96 | 96 / 96 |
| Concentration | 44 / 96 | 44 / 96 | 44 / 96 | 44 / 96 | 44 / 96 |
| Rest | 44 / 68 | 44 / 68 | 44 / 68 | 44 / 68 | 44 / 68 |
| Spell slots | 44 / 44 | 260 / 452 | 260 / 452 | 260 / 452 | 212 / 404 |
| Pact magic | — | — | 44 / 44 | 44 / 44 | 44 / 44 |
| Hit dice | 44 / 44 | 116 / 116 | 164 / 164 | 164 / 164 | 260 / 308 |
| Class resources | — | 44 / 44 | 116 / 116 | 116 / 116 | 260 / 260 |

**Schema-maximum note bound** (lvl20c re-patched with all 20 notes at the 200-char schema maximum): conditions group
2731 px, band **3729 px**, editor top **4363 px** @390×844; conditions 3365 px, band **4687 px**, editor top **5429 px**
@320×640; no sideways scroll in either. This is the honest absolute worst case the schema allows; the re-baselined
§14.2 figure should state which seed it quotes.

## QA challenge notes (Frontend Developer)

1. **The re-baselined figure must name its seed.** "Worst case" is not a single number: it ranges from 2146 px (20
   noted conditions, 25-char notes) to 3729 px (200-char notes) at 390×844. B2.2 must write §14.2 with the seed stated,
   or the figure is not reproducible and B4.1 cannot verify it.
2. **Use this note's chrome offset.** §2's editor tops are not exactly reproducible (+16 px constant, resolution 1).
   B2.2's re-baselined target and B4.1's after-numbers must both come from this harness (band top 424 px @390, 528 px
   @320) so the comparison is like with like.
3. **200 % method recorded.** Root font-size 32 px; if §2 used a different emulation its 200 % figures are not
   comparable — but the lvl1 @200 % band reproduced exactly (1665 px), so the methods agree on the band.
4. **The rest group is the compaction target and it is state-independent in height terms only per pool count**: lvl20d
   (6 hit-dice pools, 5 resources, pact, 8 slot levels) measures 1234 px @390 vs lvl20b's 1606 px — the difference is
   entirely the conditions group. Hybrid B (D29) removes the rest-group rows from the always-visible flow on phone; the
   combat rows that remain (death saves + conditions + exhaustion + concentration) are 864 px of lvl20b's band at 390
   (116 + 608 + 96 + 44) and 1404 px of lvl20c's — the disclosure cannot make a loaded character's editor reach the
   first screen, which is exactly what D28 accepted.

**Done when:** the envelope is pinned (tables above) and QA-signed — signed with challenges 1–4 recorded for B2.2/B4.1.
Every §2 band number confirmed; the two deltas resolved and recorded.

---

## B4.1 after-measurement (2026-12-20, the committed B3.1 build `2f884c2`)

Same harness, same seeds, same method — re-run against the implemented hybrid B. The default phone state now
includes the collapsed rest disclosure; group heights list **visible** groups only (rect queries force layout
inside `content-visibility:hidden` subtrees, so the harness filters with `checkVisibility()`), plus the
disclosure summary as its own entry. Both themes identical in every figure; no sideways scroll in any run.

| Character | Band before → after @390 | Editor before → after @390 | Band after @320 | Editor after @320 | Band after @390 200 % | Editor after @390 200 % |
|---|---|---|---|---|---|---|
| lvl1 clean | 530 → **428** | 1164 → **1062** | 548 | 1290 | 1437 | 3026 |
| lvl20a clean | 870 → **428** | 1504 → **1062** | 564 | 1306 | — | — |
| lvl20b loaded (10 noted) | 1606 → **992** | 2240 → **1626** | 1128 | 1870 | 2785 | 4374 |
| lvl20c envelope (20 noted) | 2146 → **1532** | 2780 → **2166** | 1668 | 2410 | 4197 | 5787 |
| lvl20d all D23 resources + pact | 1234 → **428** | 1868 → **1062** | 564 | 1306 | 1597 | 3186 |

Group breakdown after (@390×844, visible groups + the disclosure summary): lvl1/lvl20a/lvl20d — death saves 116,
conditions 44, exhaustion 96, concentration 44, **rest disclosure summary 44** (band 428: the rest pools no
longer contribute — clean characters measure the same band regardless of pool count). lvl20b — death saves 116,
conditions 608, exhaustion 96, concentration 44, summary 44 (band 992). lvl20c — conditions 1148, summary 44
(band 1532). At 320×640 the summary measures 56–72 px (the digest wraps); at 200 % text 272–432 px.

**200-char note bound, after** (lvl20c re-patched, all 20 notes at the schema maximum): conditions group 2731 px
(unchanged — a combat row, still always visible), band 3729 → **3115 px**, editor top 4363 → **3749 px** @390×844;
@320×640 band 4687 → **3885 px**, editor 5429 → **4627 px**. No sideways scroll.

**What the after-numbers show.** The disclosure removes the rest group from the always-visible flow exactly as
commissioned: every clean character — level-1, 9-slot-level multiclass, or all five D23 resources plus pact on
one build — measures the same 428 px band at 390×844, and the editor top drops by 102 px (lvl1) to 842 px
(lvl20d). The remaining variance is the combat rows only, dominated by the conditions group (44 px clean →
608 px loaded → 1148 px at the 20-condition schema maximum → 2731 px at the 200-char note bound). The loaded
worst case remains over any first-screen figure — 1626 px with 10 noted conditions, 2166 px with 20, 3749 px at
the note bound, editor tops at 390×844 — which is what D28 accepted and what §14.2 now states.

**QA (Frontend Developer) sign-off:** every envelope character measured and stated against the re-baselined
target; the before/after comparison uses one held-constant method (this harness), so the +16 px chrome offset
cancels; no defect filed back to B3.1.
