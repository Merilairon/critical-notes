# Character rules specification (Task C0.3)

| | |
|---|---|
| Doc | `docs/design/character-rules.md` — the rules ground truth for the 1.5 character engine (C1.1–C1.3), the golden characters (C1.4) and the builder/level-up UI (C0.5) |
| Version | 1.1, 2026-12-16 · Owner: Game Designer · QA: Product Manager, Code Reviewer (pass 1 applied) · **Amendment 1.2, 2026-12-21 (release 1.6.2, owner decisions D36–D40, PROJECT.md §8):** §7.2 gains the creation-time selection rule (D36), the re-prepare write paths (D37) and the mixed-timing allow-with-warning rule (D38); the Swapping row records the "Replace one" swap joining 1.6.2 (D39); §12's spellcasting item points at the new rows; the golden table's R14-02/03/12 carry explicit creation picks · **Amendment 1.3, 2026-12-22 (release 1.6.3, owner decisions D41–D44, PROJECT.md §8):** §7.2 gains the per-class prepared-list model (D41) and the 2014 cantrip-replacement rule with the surveyed TCE feature list (D42); §12's spellcasting item points at the new rows |
| Rulesets | 2014 (PHB) and 2024 (XPHB); every rule is marked **same**, **2014 only** or **2024 only** |
| Scope | Tier A of the §6c boundary: the campaign ruleset's core book plus the SRD content inside it. Tier B/C consequences are stated where the data lacks a rule (§14.3) |
| Data | Every field named below was read from the local clone `5etools-data/5etools-src` (v2.37.0) with jq; shapes were verified for both editions, not assumed |
| Rules | PROJECT.md §4: no rules text is copied. Every rule below is a paraphrase of a few words. Only short field, entity and choice names are kept. No `5etools-data/` content is committed |
| Sources | Book + chapter/heading; a page number appears only when the entity's `page` field in the data states it, otherwise **owner to fill** (as in I3.1) |
| Consumers | C1.1 (ruleset character basics), C1.2 (content readers), C1.3 (validator/level-up), C1.4 (golden characters), C0.5/C0.6 (UI and PDF fields) |

## 0. Principles

1. **One ruleset per character**, recorded on the sheet and never rewritten by a campaign's later edition change. All edition differences live in `packages/fivetools/src/ruleset/` and the data's own fields; no edition-string comparison elsewhere (§4 lint guard).
2. **The server is the authority**; the same pure functions run in the browser for live feedback. Derived numbers are computed, never typed.
3. **The data is the option source.** Options offered to a player come from the 5etools content of the campaign's enabled sources (tier A: PHB or XPHB), through the existing `edition` visibility policy (`makePolicy`, `pickRepresentative` for reprints) and the `expand` loaders (`mergeRacesAndSubraces` for 2014 subraces, `expandVersions` for versioned entities such as Magic Initiate).
4. **Never guess.** A choice the data does not describe becomes a "choose by hand" step with a visible warning (tier B) or a typed "not checked" value (tier C). §14.3 lists them all.
5. **Warn only** (D11, decided (c) at C0.7 on 2026-12-16): a build that breaks a tier A rule is **never refused** — it saves with visible warnings, and the violation markers stay on the sheet. The page history records the choices. There is no GM-override mechanism (nothing is refused, so there is nothing to override); the DM referees at the table, as in the tracker rules.
6. Terminology follows the ruleset (`RulesetFeatures`/`Terminology`): 2014 says race/subrace, 2024 says species. This doc says species throughout for both.

## 1. Creation order and what each step grants

| Step | 2014 (PHB ch.1 > step-by-step, p. owner to fill) | 2024 (XPHB ch.2 > Make a Character: Step 1 p.33, Step 2 p.36, Step 3 p.38) |
|---|---|---|
| 1 | Choose a species; it grants ability score increases (race + subrace), size, speed, traits, languages | **Choose a class**; it grants hit die, saves, proficiencies, features, equipment options |
| 2 | Choose a class; it grants hit die, saves, proficiencies, features, equipment options | **Determine origin**: background (grants ability scores, origin feat, 2 skills, 1 tool), then starting equipment (§11), then species (grants size, speed, traits — **no** ability scores, **no** languages), then two languages of choice (§14.3 C-15) |
| 3 | Determine ability scores (§2); species increases apply on top | **Determine ability scores** (§2); the background increases chosen in step 2 apply on top |
| 4 | Describe the character: background grants 2 skills, tools, 2 languages, equipment | **Choose an alignment** |
| 5 | Choose equipment (class list or gold) | **Fill in details** (remaining sheet fields: hit points, attack rows, personality) |
| 6 | Come together: alignment, details | — |

Edition marks: order **2014 only** (species first) / **2024 only** (class first; origin before scores); what the species grants: ability scores **2014 only**, languages **2014 only** (no XPHB species carries `languageProficiencies`; 2024 languages are a free origin choice); what the background grants: ability scores + origin feat + one tool **2024 only**, otherwise **same**. Sources: PHB ch.1 > step-by-step (p. owner to fill); XPHB ch.2 > Make a Character (step pages from the book data: Step 1 p.33, Step 2 p.36, Step 3 p.38).

The builder stepper order follows the ruleset, not one fixed sequence (C0.5). Engine order: 2014 species → class → scores → background → equipment → alignment/details; 2024 class → origin (background, equipment, species, languages) → scores → alignment → details.

## 2. Ability score methods and caps

| Rule | Paraphrase | Edition | Source |
|---|---|---|---|
| Three methods | Standard array (15/14/13/12/10/8), point buy (27 points), or roll 4d6-drop-lowest six times | same | PHB ch.1 > Determining Ability Scores (p. owner to fill); XPHB ch.2 > Step 3 (p. 38) |
| Point costs | 8–15 cost 0/1/2/3/4/5/7/9 points; 27 points total; no score below 8 or above 15 from points | same (2024 wording and page owner to fill) | PHB ch.1 (p. owner to fill); XPHB ch.2 (p. 38) |
| Score cap | 20, unless a rule says otherwise | same | PHB ch.1 (p. owner to fill); XPHB Ability Scores and Modifiers (p. owner to fill) |
| Species increases | Add species (2014: race + subrace) increases after choosing scores | **2014 only** | PHB ch.2 Races (e.g. Elf PHB p.21, Human PHB p.29) |
| Background increases | Add +2/+1 or three +1s from the background's three-ability set | **2024 only** | XPHB ch.4 Backgrounds (e.g. Acolyte XPHB p.178) |
| TCE variant | "Customizing Your Origin" allows moving fixed 2014 increases anywhere (tier B, campaign switch) | **2014 only** | TCE variantrule, p. owner to fill |
| Assigned by | Player choice of placement; the engine validates range 8–20 and the method's totals | same | engine rule (spec) |

Data: the methods, the point table and the cap are **not in the data** (§14.3 C-1); they are engine constants in `ruleset/character`. Species/background increases **are** in the data (`race.ability`, `subrace.ability`, `background.ability` with `choose.weighted`).

## 3. Species and background effects

### 3.1 Species (2014 races.json: `race` + `subrace`; 2024: `race` with `edition: "one"`)

| Effect | Field (verified) | Edition |
|---|---|---|
| Ability increases | `race.ability` (e.g. Elf PHB `[{dex:2}]`) + merged `subrace.ability` (e.g. Drow `[{cha:1}]`) | **2014 only** |
| 2014 subrace merge | `subrace {raceName, raceSource}` merged by `expand/races.ts` (`mergeRacesAndSubraces`) into "Elf (Drow)" | **2014 only** |
| Size | `size` (`"M"`, `"S"`, or arrays like Human XPHB `["S","M"]` — a 2024 choice) | same |
| Speed | `speed` (number, feet) | same |
| Darkvision | `darkvision` (feet) | same |
| Skill/tool/weapon proficiencies | `skillProficiencies` (granted or `choose.from`), `weaponProficiencies`, `toolProficiencies` | same |
| Languages | `languageProficiencies` (named or `anyStandard: n`) — **2014 only**: no XPHB species carries this field; 2024 languages are a free origin choice (§14.3 C-15) | **2014 only** |
| Innate/extra spells | `additionalSpells` (e.g. Drow innate; `known`/`innate`/`prepared` maps) | same |
| Extra feat (2024 Human) | `feats: [{anyFromCategory: {category: ["O"], count: 1}}]` | **2024 only** |
| Creature type (2024) | `creatureTypes` | **2024 only** |
| Everything else (Lucky, Gnome Cunning, trance…) | `entries` text only → sheet lists the trait name; effects tracked by hand (§14.3 C-5) | same |

### 3.2 Background

| Effect | 2014 (PHB ch.4, e.g. Acolyte p.127) | 2024 (XPHB ch.4, e.g. Acolyte p.178) |
|---|---|---|
| Ability increases | none | `background.ability`: two weighted choices — one +2 plus one +1, or three +1s, from the background's 3-ability set (e.g. Acolyte: int/wis/cha) |
| Origin feat | none | `background.feats`: exactly one (e.g. Acolyte → Magic Initiate; Cleric) |
| Skills | `skillProficiencies` (2) | `skillProficiencies` (2) |
| Tools | `toolProficiencies` — carried by 11 of the 13 PHB samples (e.g. Charlatan: disguise kit + forgery kit; Acolyte and Sage have none) | `toolProficiencies` (always 1) |
| Languages | `languageProficiencies` (2) | not granted by backgrounds |
| Equipment | `startingEquipment` (fixed kit, `A/B` sub-options) | `startingEquipment` (one `A` kit; gold option comes from the class, §11) |
| Feature (e.g. Shelter of the Faithful) | text only → sheet shows the name | text only (§14.3 C-6) |

Marks: ability scores, origin feat **2024 only**; languages **2014 only** (backgrounds); the rest **same** (tools are a both-editions field; which samples carry them is per-background data).

## 4. Proficiencies, expertise and saving throws

| Rule | Paraphrase | Edition | Source / data |
|---|---|---|---|
| Saving throws | Each class gives two save proficiencies; a proficient save adds PB to the roll | same | class `proficiency` (e.g. Wizard `["int","wis"]`, both editions); PHB/XPHB per-class pages (e.g. Wizard PHB p.112, XPHB p.164) |
| Skills | Class list grants or `choose {from, count}`; background adds its two; 2014 subraces and 2024 species can add one | same | class `startingProficiencies.skills`, `background.skillProficiencies`, species `skillProficiencies` |
| Expertise | Double PB in one proficient skill (Rogue, Bard; feats and subclasses can add) — the **count and which skills** are feature text only | same | no field: classFeature `Expertise` entries text (§14.3 C-4) |
| Half proficiency | Some features add half PB to non-proficient checks — feature text only | same | no field (§14.3 C-4) |
| Tools | Class grants (e.g. three instruments, thieves' tools); 2024 backgrounds grant one tool set | same | `startingProficiencies.tools`/`toolProficiencies` (partially structured; free-form strings exist) |
| Weapons/armor | Categories (`simple`, `martial`) and specific items; 2024 also has a structured copy in `weaponProficiencies`/`armorProficiencies` | same | `startingProficiencies.weapons/armor` |
| Skill→ability | Each skill keys to one ability | same | `skills.json` `skill.ability` (36 entries) |
| Weapon mastery | 2024 classes grant mastery of N weapons (N is feature text); the 8 masteries and per-weapon mastery come from item data | **2024 only** | `itemMastery` (8, XPHB p.214), `baseitem.mastery` on 48 base items; count not carried (§14.3 C-7) |

## 5. Hit points

| Rule | Paraphrase | Edition | Source |
|---|---|---|---|
| Level 1 | Maximum hit die + Con modifier | same | PHB ch.3 > Beyond 1st Level (p. owner to fill); XPHB variantrule Hit Points (p. owner to fill) |
| Per level | Roll the class's hit die + Con, or take the average (die/2 + 1) + Con; or GM/player manual entry | same | same headings; `class.hd {number, faces}` carries the die |
| Minimum per level | On the rolled path, each level's gain (die result + Con) has a minimum of 1; the engine applies it to the rolled path only | same | PHB ch.1 > Beyond 1st Level (p. owner to fill); XPHB ch.2 > Gaining a Level (p. owner to fill) — the same sentence as the roll instruction |
| Retroactive Con | When the Con modifier changes, the hit point maximum is recalculated as though the current modifier had applied at every level. 2014 prints worked examples for an increase and an ability loss; 2024 states the increase side only (+1 Con modifier = +1 HP max per level attained), so the engine recomputes symmetrically on decreases, matching the 2014 text | same (settled 2026-12-16, checklist 4) | PHB ch.7 > Constitution (p. owner to fill); XPHB ch.2 > Gaining a Level (p. owner to fill) |
| Method choice per level | The level-up wizard asks roll/average/manual each level (the choice is stored) | same | engine rule (spec) |
| Hit dice | One die of the class's type per class level; mixed pools tracked by type | same | PHB ch.3; XPHB variantrule Hit Point Dice (pages owner to fill) |
| Loss at 0, death saves, exhaustion | Play tracking, not build rules — C0.5/C0.6, D14; exhaustion cap 6 (2014) / 10 (2024) via `RulesetFeatures.exhaustionModel` | same mechanic, different cap | existing flag; out of this doc's build scope |

## 6. Proficiency bonus

| Character level | 1–4 | 5–8 | 9–12 | 13–16 | 17–20 |
|---|---|---|---|---|---|
| Proficiency bonus | +2 | +3 | +4 | +5 | +6 |

**same in both.** Based on total character level, not class level (multiclassing sections of both books). Not in the data (§14.3 C-2): an engine constant. Source: PHB ch.1 > Proficiency Bonus (p. owner to fill); XPHB ch.2 / variantrule Proficiency (p. owner to fill).

## 7. Spellcasting

### 7.1 Slots

| Rule | Paraphrase | Edition | Source / data |
|---|---|---|---|
| Slot table | Each class's slots per level come from its printed table | same | `class.classTableGroups[].rowsSpellProgression` (full table per class, e.g. Wizard PHB p.113, XPHB p.166) |
| Pact magic | Warlock gets few slots, all of one level that rises (1st at class level 1 → 5th at 11), recovered on a short rest | same | `casterProgression: "pact"`; the slot level/slots come from the warlock table row (`classTableGroups[].rows`, cols: invocations, cantrips, prepared, slots, slot level) |
| Caster progressions | `full` (Bard, Cleric, Druid, Sorcerer, Wizard), half (2014 Paladin/Ranger `casterProgression: "1/2"`), 2024 half is `casterProgression: "artificer"` (same slots), `pact` | **2014** label only; tables same | class field |
| Half casters start | Paladin/Ranger cast from class level 2 (2014) vs class level 1 with two 1st-level slots (2024) | **differs** | PHB rowsSpellProgression level-1 row `[0,0,0,0,0]` vs XPHB `[2,0,0,0,0]` |
| Multiclass slots | Combined caster level on the multiclass table: full caster levels count whole; Paladin/Ranger half; Eldritch Knight/Arcane Trickster a third | **2014: round half down; 2024: round half up**; thirds round down in both | PHB ch.3 > Multiclassing (variantrule, p.163); XPHB ch.2 > Multiclassing > Spell Slots (p. owner to fill). The combined table is book text only in both editions (§14.3 C-3) |
| Pact vs Spellcasting | Slots are interchangeable between pact magic and spellcasting | same | PHB p.164 area; XPHB Multiclassing > Pact Magic (p. owner to fill) |

### 7.2 Cantrips, spells known, spells prepared

| Rule | Paraphrase | Edition | Data |
|---|---|---|---|
| Cantrips | A fixed per-level count per class | same | `cantripProgression` (20 entries), both editions |
| Prepared, 2014 formula | Cleric/Druid/Paladin/Wizard: level (+ half level for Paladin) + casting modifier | **2014 only** | `preparedSpells` formula string, e.g. Wizard PHB `"<$level$> + <$int_mod$>"`, Paladin `"<$level$> / 2 + <$cha_mod$>"`; safe evaluator, no `eval` (DATA_NOTES §3) |
| Prepared, 2024 progression | Fixed numbers per level for every caster including Paladin/Ranger (2 at class level 1) | **2024 only** | `preparedSpellsProgression` (e.g. Wizard XPHB `[4,5,6,7,9,…,25]`) |
| Spells known | Bard (2014), Sorcerer (2014), Ranger (2014), Warlock (2014): a fixed list per level; 2024 makes Bard/Sorcerer prepared-with-lock and Ranger/Warlock prepared | **differs** | 2014 `spellsKnownProgression`; 2024 `preparedSpellsProgression` + `preparedSpellsChange` |
| Spellbook | Wizard starts with 6 first-level spells in the book and adds 2 per level; lower-level choices allowed | same | `spellsKnownProgressionFixed` (starts 6, then 2/level) + `spellsKnownProgressionFixedAllowLowerLevel` |
| Creation (level 1) — **1.6.2, D36** | The builder's Spells step (after the scores step) offers the level-1 picks per the class model: cantrips and known from `spellcastingAtLevel(info, 1)`; prepared from `preparedSpellsByFormula` (2014 — needs the casting modifier, hence the step follows abilities) or the 2024 progression; a knownFixed caster picks the spellbook first and prepares **only from the book** (the `spell-prepared-not-in-book` warning) | same | engine readers; counts derived, never typed |
| When the list changes | `preparedSpellsChange`: `"restLong"` = re-prepare on a long rest (Cleric, Druid, Paladin, **Ranger**, Wizard); `"level"` = the list changes at level-up only (2024 Bard, Sorcerer, Warlock). 2014: prepared casters re-prepare on a long rest, known casters change on level-up — a ruleset constant, no 2014 field (absence of the key) | **field 2024 only** | class field; engine default for 2014 = restLong for formula casters |
| Swapping | 2014: prepared spells freely re-prepared at a long rest; known lists change only at level-up (bards/sorcerers may replace one on level). 2024: same for restLong; level-lock lists grow only on level-up | same in kind, wording differs [CHECK 5] | PHB class spellcasting sections; XPHB class sections (pages from class data); the "Replace one" swap is modeled from 1.6.2 (D39, task C7.6: an `applyLevelUp` removal path + the level-up sub-step) |
| Re-prepare write paths — **1.6.2, D37** | A restLong caster re-prepares through two paths sharing one engine gate: the sheet's Re-prepare edit (`PATCH .../sheet`, wholesale `build.spells.prepared`) and the long rest itself (`POST .../rest` with an optional `prepared` list, in the same transaction as the recovery). The gate refuses builds with no restLong-editable prepared caster (400 `invalid-field`); a short rest never changes spell lists | same | D37; plans/1.6.2.md C7.1/C7.2 |
| Mixed-timing multiclass — **1.6.2, D38** | One flat `build.spells.prepared` list serves every casting class; when timings mix (a restLong class beside a level-locked one), the edit is **allowed with a warning** that rides the sheet (D11) — validated against the summed prepared count. Owner decision against the plan's read-only recommendation: the owner accepted that a level-locked class's list can then change outside level-up. Per-class prepared lists are the backlog fix; the gate is tri-state (allowed / warned / refused) | same | D38; plans/1.6.2.md C7.1/C7.2/C7.4 |
| Per-class prepared lists — **1.6.3, D41** (supersedes D38's compromise for new writes) | Each prepared-casting class owns its prepared list: `build.spells` gains a per-class map keyed by class uid and the flat `prepared` becomes a legacy read. Migration rule: a single prepared-casting class inherits its stored flat list; a multiclass flat list maps to the first prepared-casting class with an honest warning. Each class's list follows its own timing (`preparedChange` per class), so mixed-timing builds need no compromise and the `spell-timing-mixed` warning retires for new writes. The gate answers per class from the fresh derivation (the `850c765` pattern) | same | D41; plans/1.6.3.md C8.2–C8.4 |
| Cantrip replacement — **1.6.3, D42 as amended by D45–D47** (D40's backlog, now modeled) | The 2014 granting rules are the **TCE optional class features**, surveyed 2026-12-22 against the clone: Bard "Bardic Versatility" (class level 4), Cleric and Druid "Cantrip Versatility" (4), Sorcerer "Sorcerous Versatility" (4), Warlock "Eldritch Versatility" (4) — all triggered **whenever the class reaches a level that grants Ability Score Improvement** (4/8/12/16/19); the Artificer (TCE) Spellcasting replaces one cantrip **at every level gained**; Wizard "Cantrip Formulas" (class level 3) replaces one cantrip **at a long rest** — **included in 1.6.3 per D45** as a rest write path through the shared gate (the D37 pattern), not a level-up step. Per **D47** the Bardic/Sorcerous/Eldritch Versatility "one of the following" lists are modelled in full: replace a cantrip **or** swap a known/pact spell at ASI-granting levels. Per **D46** no taken-state is modelled (the features are TCE **optional**): the swap is offered to every 2014 character of a granting class at the triggering levels **with an honest standing warning** that the feature is optional and unrecorded (D11 warn-only). Modeled as a ruleset flag + class-data markers (the `knownSpellSwapAtLevel` pattern); the level-up UI reuses the C7.6 "Replace one" sub-step | **2014 (TCE optional features)** | `classFeature` entries (source TCE) in the class files; plans/1.6.3.md C8.1/C8.5; PROJECT.md §8 D45–D47 |
| Cantrip scaling | Cantrip power rises at character levels 5/11/17 [CHECK 1] | same (basis to check) | spell `scalingLevelDice`/`scaleDistance`; no structured tie to level |
| DC and attack | 8 + PB + casting mod; PB + casting mod | same | derived from `spellcastingAbility` + PB |
| Always-prepared / bonus spells | Subclass lists (e.g. domain), species innates, feat grants | same | `additionalSpells` on class/subclass/species/feat: `{known | innate | prepared}` keyed by level or `_` |
| Choose-offers (`additionalSpells` `{choose}`) — **1.6.3, C8.1/C8.4** | Exactly one class feature in the 5etools data carries a `{choose}` offer (surveyed 2026-12-22): Bard **"Magical Secrets"** at class levels 10/14/18 — the character chooses spells from level-filtered lists (e.g. `level=0;1;2;3;4;5`). Today a typed by-hand marker; 1.6.3 renders the offer as **level-filtered pick-lists** per D16's patterns (the builder's spells step and the level-up spell step), count-validated live, names and numbers only | same (data shape) | `classFeature` `additionalSpells` with a `choose` filter; plans/1.6.3.md C8.1 item 4, C8.4 |
| Class spell lists | Which spells a class may choose | same | `spells/sources.json`: `{SRC: {SpellName: {class: [{name, source}]}}}` (e.g. `PHB.Fireball.class` = Sorcerer, Wizard); 2024 same shape with XPHB names. 5etools also ships `generated/gendata-spell-source-lookup.json` |
| Spell shape | Level, school, casting time, range, components, duration | same | `spell` entries (e.g. Fireball PHB `level: 3, school: "V"`); no rules text stored by us |

## 8. Feats, Ability Score Improvement and epic boons

| Rule | Paraphrase | Edition | Source / data |
|---|---|---|---|
| Feat at ASI levels | A character at an ASI level may take a feat instead of raising scores. **2014: a DM-approved optional variant** (PHB ch.4 Feats); 2024: the standard rule (every ASI level grants a feat) | **2014 optional, 2024 standard** | PHB ch.4 Feats (e.g. Grappler p.167); XPHB ch.5 Feats (e.g. Grappler p.204). Engine: 2014 campaigns ask for the campaign switch (DM approval) before offering the feat path |
| ASI, 2014 | +2 one score or +1/+1 two scores, as a class feature named "Ability Score Improvement" | **2014 only** | classFeature name (no structured choice: engine constant) |
| ASI, 2024 | The ASI level grants a **feat**, normally the "Ability Score Improvement" feat (itself a general feat granting the same +2/+1/+1+1 choice) | **2024 only** | feat `Ability Score Improvement` (XPHB p.202, `category: "G"`, `ability.choose {from, amount: 2}` or `{count: 2}`); classFeature of the same name still marks the level |
| Feat categories, 2024 | `O` origin (level-1 only, from backgrounds/Human), `G` general (ASI levels), `EB` epic boon (level 19), `FS:*` fighting styles | **2024 only** | feat `category`; optionalfeature `featureType` for the same lists before the reprint (cross-type reprints via `reprintedAs` with tag, DATA_NOTES §2) |
| Feat categories, 2014 | None — any feat without a prerequisite is legal at ASI levels | **2014 only** | no `category` on PHB feats (verified) |
| Prerequisites | Ability 13 (e.g. Grappler str 13; 2024 also dex 13 alternative), or level (e.g. 2024 Grappler level 4), any of the `prerequisite` array's entries | same | feat `prerequisite: [{ability | level | …}]` |
| Repeatable | A feat may be taken more than once if `repeatable` (2024 ASI feat, Magic Initiate) | **2024 only** | feat `repeatable`, `repeatableHidden` |
| Origin feat | Chosen only at level 1 from the background (and 2024 Human's extra choice) | **2024 only** | `background.feats`, `race.feats` (`anyFromCategory`) |
| Epic boon | One epic-boon feat at class level 19 for every class (instead of a 19th ASI); 12 EB feats exist in the data | **2024 only** | class `featProgression: [{name: "Epic Boon", category: ["EB"], progression: {"19": 1}}]` (all 12 XPHB classes) |
| Fighting styles | Chosen at the class's Fighting Style feature; a choice offer, not a slot cost | same | 2014 offer is in the classFeature text; the options are `optionalfeature.featureType` FS:B/F/P/R. 2024 carries the offer **structurally**: `featProgression: [{name: "Fighting Style", category: ["FS"(+":P"/":R")], progression: {…}}]` — Fighter at 1, Paladin and Ranger at 2 (verified on the class data) (§14.3 C-8) |
| Feat spells | Magic Initiate etc. grant cantrips known and an always-prepared level-1 spell with its own casting ability | **2024 wording** | feat `additionalSpells` + `_versions` (choose Cleric/Druid/Wizard at selection; `expandVersions`) |

## 9. Subclass levels

| Rule | Paraphrase | Edition | Source / data |
|---|---|---|---|
| 2014 start level | Varies by class: Cleric 1, Sorcerer 1, Warlock 1, Wizard 2, Druid 2, all others 3 | **2014 only** | first `classFeatures[]` ref with `gainSubclassFeature: true` (verified per class: Cleric `[1,2,6,8,17]`, Sorcerer `[1,6,14,18]`, Warlock `[1,6,10,14]`, Wizard `[2,6,10,14]`, Druid `[2,6,10,14]`, Barbarian/Bard/Fighter/Monk/Paladin/Ranger/Rogue start 3) |
| 2024 start level | Level 3 for every class; the feature list per subclass is identical in shape to 2014 | **2024 only** | same mechanism, every XPHB class first `gainSubclassFeature` at 3 |
| Subclass identity | Chosen at that level; later subclass feature levels follow the class's list | same | `subclass {name, className, classSource, shortName}`; the 48 XPHB-sourced subclasses are **direct** entries (no `_copy`, verified), and the reprint link is `reprintedAs` on the PHB side (resolved via `edition/reprints.ts`); the PHB-sourced `_copy` rows under an XPHB class represent the classic subclasses offered for the 2024 class |
| Title | "Arcane Tradition" etc. (2014) vs "Wizard Subclass" etc. (2024) | wording | class `subclassTitle` |

## 10. Multiclassing

| Rule | Paraphrase | Edition | Source / data |
|---|---|---|---|
| Prerequisites | 13 in the new class's key ability (2014) / 13 **in one of** the primary abilities of the new class **and one of each current class's** (2024; `primaryAbility` is an any-of array, e.g. Ranger dex/wis) | **differs** | 2014: class `multiclassing.requirements` (e.g. Wizard `{int: 13}`) — present on every PHB class; 2024: **absent** (`multiclassing` is `{}` or gains-only), the engine derives the prereq from `primaryAbility` (§14.3 C-9). PHB variantrule Multiclassing p.163; XPHB ch.2 > Multiclassing > Prerequisites (p. owner to fill). Example: R24-18 qualifies via Dex 17 (Ranger) and Cha 13 (Sorcerer) |
| Proficiencies gained | Only part of the class's kit: the class's `multiclassing.proficienciesGained` (armor, weapons, skills, tools). 2024 Monk/Sorcerer/Wizard gain nothing (empty or absent object) | same | the field, both editions (e.g. Bard MC skill + instrument; Artificer TCE tools) |
| Not gained | No new save proficiencies, no level-1 HP of the new class, no full starting equipment | same | PHB p.163-164; XPHB Multiclassing (p. owner to fill) |
| HP on MC levels | New-class levels use that class's die (roll/average/manual); only the first class ever grants the max-die level-1 HP | same | XPHB Multiclassing > Hit Points (p. owner to fill); 2014 same section |
| Saves | Only the first class's two saves | same | engine: first class's `proficiency` |
| Slots | §7.1 (rounding differs) | **differs** | engine constants (C-3) |
| Extra Attack, AC formulas | Do not stack; one AC formula at a time — engine shows a warning, not a block (book rules) | same | PHB/XPHB Multiclassing (p. owner to fill); no data field (§14.3 C-10) |

## 11. Starting equipment and starting gold

| Rule | Paraphrase | Edition | Source / data |
|---|---|---|---|
| 2014 equipment | Choose each (a)/(b) line of the class list; the background adds its own kit | **2014 only** | `startingEquipment.default` (text), `startingEquipment.defaultData` (`a`/`b`/`_` groups of item refs), `additionalFromBackground: true` |
| 2014 gold | Or roll the class's `goldAlternative` (e.g. Fighter `5d4 × 10` GP) and buy everything | **2014 only** | `startingEquipment.goldAlternative` dice tag; the engine rolls with recorded dice (server context), or the player types the result |
| 2024 equipment | Choose A (the full kit: class items, background items, and a few GP) or B (a fixed gold amount); no per-line choices | **2024 only** | `startingEquipment.defaultData: [{A: [items…, {value}], B: [{value}]}]` (e.g. Wizard XPHB A + 5 GP = `value: 500`, B 55 GP = `value: 5500`); `startingEquipment.entries` is display text. Values are in copper pieces |
| Background 2024 kit | Folded into the class's A option (data already merges it); background `startingEquipment` carries the same items for display | **2024 only** | `background.startingEquipment` (`A` kit) |
| Item identity | Items are `Name|SOURCE` refs into `items-base.json` (`baseitem`) / `items.json`; armor AC and weapon damage are item data | same | `baseitem` fields: `ac` (Chain Mail 16), `value` (copper), `weight`, `dmg1`, `property`, `weaponCategory`, `mastery` (2024) |
| Non-item entries | "Spellbook", "vestments" etc. appear as `{special: "…"}` — no item entity; the sheet records them as free text with a "not checked" note | same | `special` keys in `defaultData` (§14.3 C-11) |

## 12. Level-up checklist (per class level)

On taking level N in a class, the engine walks exactly this list; nothing can be skipped (C0.5 renders it):

1. Total character level → new PB (auto, §6).
2. HP method choice for this level: roll / average / manual → new `hpMax` (§5); +1 hit die of the class's type.
3. Class features at class level N: from `classFeatures` refs ending in `|N` (+ `isClassFeatureVariant` optional features offered behind a campaign switch).
4. If a `gainSubclassFeature` ref is at N: the first one asks for the subclass choice (§9); later ones grant the subclass's N-feature.
5. If the class's feature at N is named "Ability Score Improvement" (2014): the +2/+1+1 choice or a feat (§8). 2024: same named feature grants a feat choice (general category, usually the ASI feat).
6. 2024 epic boon: if `featProgression` places an EB feat at N (19), an epic-boon feat choice.
7. Spellcasting updates (auto where possible): slots (single or multiclass, §7.1), cantrips from `cantripProgression`, prepared/known count (formula or progression). If `preparedSpellsChange` is `level` (2024) or the class is a known-spells caster (2014), the spell-choice step runs now; if `restLong`, the new slot count applies at once and the sheet marks the list as re-preparable at the next long rest. The re-prepare itself is not a level-up step — it runs through the two write paths of §7.2 (D37), gated per D38; the 2014 known-caster swap runs inside this step from 1.6.2 (D39). **1.6.3:** prepared lists are per class (D41) — the step edits the advancing class's own list; the 2014 cantrip replacement (D42 as amended by D45–D47) runs inside this step for the surveyed TCE optional features at ASI-granting levels (the wizard's long-rest swap excepted — a rest write path per D45), offered with the D46 optional-feature warning and the D47 full Versatility choice, reusing the D39 swap pattern
8. `additionalSpells` from the new features/subclass (always-prepared or innate lists at this level) are added as read-only grants.
9. Multiclass level (new class): prerequisites check (§10), proficiencies gained applied, slots recomputed, no level-1 HP.
10. Choices this level but not this step (expertise skills, fighting style, weapon mastery, ranger favored enemy…) appear as "choose by hand" warnings (§14.3).
11. Facets written in the same transaction: `classes`, `hpMax`, `abilities`, `speed`, `passivePerception` into the `pc` facet (C0.4).

## 13. Derived vs chosen

| Derived (computed, never typed) | Chosen (stored from a validated option) | By hand (tier B/C, warned or "not checked") |
|---|---|---|
| Ability modifiers; save totals (proficient saves from class data); skill totals with proficiency/expertise/half; passive scores; initiative (Dex) | Ability scores + method; species; background; class(es) and order; subclass; skills; tool/language choices; spells known/prepared; feats; equipment; HP method per level | Species trait effects; background feature; expertise skill picks; weapon mastery picks; favored enemy; feature-internal counters (rage uses, ki, superiority dice) |
| Proficiency bonus (total level); HP from method + Con; hit dice pool | ASI/feat picks; 2014 (a)/(b) equipment lines or gold; 2024 A/B kit; HP roll results (typed or server-rolled) | Alert-style feat side effects (e.g. initiative bonus from a feat — the engine keeps the Dex value and shows a warning) |
| Spell slots (single, multiclass, pact); cantrip/known/prepared counts; spell DC/attack; spell list availability per class | Which cantrips/spells; pact choice; invocations; fighting style | Anything from feature `entries` text |
| Multiclass effective caster level; prereq satisfaction (2014 field / 2024 primary-ability rule) | rule-breaking choices (saved with visible violation warnings; the history records the choices — D11 (c), §0) | AC from features like Unarmored Defense (item armor AC is derived; feature formulas are book text — a warning, [CHECK 6]) |

## 14. Rule → 5etools field map

### 14.1 Where each rule lives (all shapes verified on the clone, both editions)

| Rule (§) | File / array | Field | 2014 shape | 2024 shape |
|---|---|---|---|---|
| Class identity, HD, saves | `class/class-<c>.json` `class` | `name, source, edition, hd, proficiency` | `edition: "classic"` | `edition: "one"`, plus `primaryAbility` |
| Slot table | same | `classTableGroups[].rowsSpellProgression` | present | present (half casters now start with slots) |
| Pact table | same (Warlock) | `classTableGroups[].rows` | cantrips, known, slots, slot level, invocations | invocations, cantrips, prepared, slots, slot level |
| Cantrips | same | `cantripProgression` | 20 numbers | same |
| Prepared count | same | `preparedSpells` / `preparedSpellsProgression` + `preparedSpellsChange` | formula string with `<$…$>` variables | fixed numbers + change timing (`restLong`/`level`) |
| Spells known | same | `spellsKnownProgression`; spellbook `spellsKnownProgressionFixed` | arrays | absent (prepared model) |
| Starting proficiencies | same | `startingProficiencies` (skills/weapons/armor [+ tools, 2024 structured `weaponProficiencies`]) | strings with `{@item}` tags | same, more structured |
| Starting equipment | same | `startingEquipment.default/defaultData/goldAlternative/additionalFromBackground` | (a)/(b) lines + gold dice | single A/B set, `value` in copper |
| Multiclass | same | `multiclassing.requirements`, `multiclassing.proficienciesGained` | both present | requirements **absent**; gains present (can be empty) |
| Epic boon | same | `featProgression` | absent | `[{name, category: ["EB"], progression: {"19": 1}}]` |
| Level feature list | same | `classFeatures` (refs `Name\|Class\|ClassSrc\|Level[|Src]`, `gainSubclassFeature`) | plain strings + objects | same; ASI refs at their levels |
| Feature bodies | same | `classFeature` (`name, className, classSource, level, entries`) | text + level | same |
| Subclass | same | `subclass` (`className, classSource, shortName`) and `subclassFeature` | direct | direct (48 XPHB-sourced entries, no `_copy`; PHB originals carry `reprintedAs`) |
| Subclass/domain spells | same | `subclass.additionalSpells` (`prepared/known/innate` by level) | e.g. Life Domain 1/3/5/7/9 | same (the 48 direct entries carry their own) |
| Species | `races.json` `race` | `ability, size, speed, darkvision, skillProficiencies, weaponProficiencies, languageProficiencies, additionalSpells, traitTags` | + `subrace` merge (`expand/races.ts`) | `edition: "one"`, `creatureTypes`, `feats` (Human origin feat) |
| Background | `backgrounds.json` `background` | 2014: `skillProficiencies, toolProficiencies (11 of 13 samples), languageProficiencies, startingEquipment` | as PHB Acolyte (p.127) | + `ability` (weighted choose), `feats`, and `toolProficiencies` always present (Acolyte p.178) |
| Feats | `feats.json` `feat` | `prerequisite, ability, category, repeatable, additionalSpells, _versions` | no category | categories EB/FS/G/O |
| Fighting styles, invocations | `optionalfeatures.json` `optionalfeature` | `featureType` (FS:B/F/P/R, EI, MM, …) | list source of FS choices | reprinted as `FS` feats |
| Skills | `skills.json` `skill` | `name, ability` | 36 entries incl. XPHB reprints | same |
| Spell lists | `spells/sources.json` | `{SRC: {Spell: {class: [{name, source}]}}}` | PHB lists | XPHB lists |
| Spell shape | `spells/spells-<src>.json` `spell` | `level, school, time, range, components, duration, scalingLevelDice` | as Fireball PHB | as Fireball XPHB |
| Items | `items-base.json` `baseitem` (+ `itemMastery`) | `value` (copper), `weight`, `ac`, `dmg1`, `property`, `weaponCategory`, `mastery` | 2014 rows | 2024 rows with `mastery`; 8 mastery definitions |
| Language choice lists | `languages.json` `language` | entries; "standard" grouping is engine-side | | |
| Optional rules | `variantrules.json` | Multiclassing (PHB p.163), Customizing Ability Scores (TCE), Hit Points / Hit Point Dice / Cantrip / Proficiency (XPHB) | | |
| Edition visibility / reprints | repo `packages/fivetools/src/edition/` | `makePolicy` (2014/2024 + cross-edition switch), `reprintEdges`/`pickRepresentative` (`reprintedAs`, cross-type tags) | | |
| Runtime expansion | repo `packages/fivetools/src/expand/` | `mergeRacesAndSubraces` (2014 subraces), `expandVersions` (versioned feats/species), item variants | | |

### 14.2 Tier A entity counts on the clone (for C1.2 test scope)

| Content | 2014 (PHB) | 2024 (XPHB) |
|---|---|---|
| Classes | 12 | 12 |
| Subclasses | in class files, per class (Battle Master, Champion, Eldritch Knight…) | 48 XPHB-sourced, all direct entries; PHB originals link via `reprintedAs` |
| Species | 9 races + 9 named subraces (Hill/Mountain Dwarf; High/Wood/Drow Elf; Forest/Rock Gnome; Lightfoot/Stout Halfling) + 5 empty placeholder subrace rows (Dragonborn, Half-Elf, Half-Orc, Human, Tiefling) + Variant Human (a PHB subrace entry named Variant) | 10 species |
| Backgrounds | 20: 13 samples + Custom Background + 6 variants | 16 |
| Feats | PHB chapter (no category) | O: 10, G: 43, EB: 12, FS: reprints |
| Spells | `spells-phb.json` 361 | `spells-xphb.json` 391 |
| Weapon masteries | — | 8 (`itemMastery`) |

### 14.3 What the data does NOT carry (→ tier B/C "choose by hand" or engine constants)

| # | Missing | Consequence |
|---|---|---|
| C-1 | Ability score methods, point costs, cap 20 | Engine constants in `ruleset/character`; the builder offers the three methods, validates totals |
| C-2 | Proficiency bonus table | Engine constant |
| C-3 | Multiclass spell slot table + rounding (both editions; the 2024 table lives only in `book-xphb.json` text) | Engine constant, edition-different rounding (2014 floor, 2024 ceil for halves) |
| C-4 | Feature-internal choices and counters: expertise skill picks and counts, half-proficiency, rage/ki/superiority-dice pools, favored enemy | The feature name and level are known (classFeatures); the choice is "choose by hand" with a warning; counters tracked on the sheet by hand |
| C-5 | Species trait effects beyond the structured fields (speed/size/darkvision/skills/languages/spells) | Trait names listed; effects by hand |
| C-6 | Background feature text | Name listed; effect by hand |
| C-7 | Weapon mastery: how many weapons a 2024 class may master (in feature text) | Count and picks by hand; chosen weapons validated against `baseitem.mastery` |
| C-8 | Which optional features a classFeature offers (the offer is prose; the options are entities) | Engine shows a hand-curated offer map (feature type → optionalfeature list) checked by C1.2 tests against the real data; unknown shapes → marker |
| C-9 | 2024 multiclass prerequisites (absent from `multiclassing`) | Engine rule: at least 13 in **one of** the new class's primary abilities (`primaryAbility` is an any-of array), and in one of each current class's primary abilities |
| C-10 | Non-stacking rules (Extra Attack, AC formulas) | Warning, not validation |
| C-11 | `special` equipment entries that are not items | Free text with "not checked" badge |
| C-12 | 2014 prepared/known change timing | Ruleset constant (restLong for formula casters) |
| C-13 | "anyStandard" language lists, "any" skills/tools | Engine-side lists (languages.json + code) |
| C-14 | XP thresholds / leveling method | Out of build scope (milestone/XP is a campaign setting; the level-up entry point is manual) |
| C-15 | 2024 species languages (no XPHB species carries `languageProficiencies`; the book grants two free language choices at the origin step) | A validated free-choice step at creation (options from `languages.json`); not a "by hand" warning |

## 15. Verification checklist (QA: Product Manager, Code Reviewer; gate for C1.1–C1.4)

| # | Check | Where | Blocks |
|---|---|---|---|
| 1 | Every tier A rule in §1–§11 has a source row; every uncertain page is "owner to fill" | this doc §1–§11, owner's books | C0.3 acceptance |
| 2 | No rules text appears in this doc, fixtures, traces or screenshots (only names, fields, numbers) | PROJECT §4 | hard fail |
| 3 | Golden characters (§16/§17) all pass C1.4; a planted wrong-slot bug, wrong PB and ASI at a wrong level each fail at least one character | C1.4 | C1.4 |
| 4 | Retroactive Con: does a Con change recalculate every level's HP in both books? **Settled 2026-12-16, ruling: retroactive** (PHB ch.7 Constitution, worked examples for an increase and an ability loss; XPHB Gaining a Level on the increase side) — the documented default (recalculate every level) passes | PHB/XPHB ability score sections | C1.1 (passing: recalculate every level, §5) |
| 5 | Prepared/known swap timing wording in both books matches §7.2 [CHECK 5] | class spellcasting sections | C1.1 |
| 6 | Cantrip scaling basis: character level vs class level in 2014 | PHB Spellcasting; XPHB variantrule Cantrip | C1.1 (display only) |
| 7 | Unarmored Defense / AC formulas: derived or manual | PHB/XPHB class features | C1.3 scope note |
| 8 | The 2024 round-up multiclass rounding (§7.1) against the printed XPHB table | XPHB Multiclassing | C1.1 (hard: a wrong rounding fails R24-18) |
| 9 | Half-caster first slots (2014 none at class level 1; 2024 two 1st-level slots) | class tables | C1.1 (fails R24-07/R24-08 if wrong) |
| 10 | All 12 XPHB classes place the epic boon at 19 and no ASI at 19 | class data | C1.2 test |
| 11 | Unknown data shapes produce markers, never exceptions | C1.2 tests | C1.2 |
| 12 | No edition-string comparison outside `ruleset/`/`edition/` (lint stays armed) | eslint guard | every code task |
| 13 | The choose-by-hand list (§14.3) is complete: every C1.2 option model row maps to a field here or to a marker | C1.2 vs this doc | C1.2 acceptance; Product Manager sign-off |

## 16. Reference characters, 2014 ruleset (20; feeds C1.4)

Conventions (fixture-safe, choices and numbers only): every 2014 character is **Human (PHB)** with the standard array placed as listed (Human adds +1 to all six: array 15/14/13/12/10/8 → 16/15/14/13/11/9) and background **Acolyte (PHB)** (skills Insight + Religion, 2 languages). Skills named as `first two/three/four of the class list` use the data's `choose.from` order (verified). HP uses the **average** method at every level after 1. Derived values listed are the engine's C1.1 outputs. PB column shows the value at the final level. Creation-time spell picks are made in the builder's Spells step (D36, after the scores step); the R14-02/03/12 rows name them explicitly.

| # | Build (level) | Key choices | Expected derived numbers |
|---|---|---|---|
| R14-01 | Barbarian 1 | Str 16, Dex 14, Con 15, Int 9, Wis 11, Cha 13; skills first 2 of class list; maul | HP 14; PB +2; saves Str/Con; speed 30; initiative +2; passive Perception 10 |
| R14-02 | Bard 1 | Cha 16, Dex 15, Con 14, Str 13, Wis 11, Int 9; 3 skills (any); lute/flute/drum; **Spells step: 2 cantrips + 4 known picked from the Bard list** (2014 known caster — the list changes only at level-up, with the D39 swap from 1.6.2) | HP 10; PB +2; saves Dex/Cha; slots 1st×2; cantrips 2; known 4; spell DC 13, attack +5 |
| R14-03 | Cleric 1, **subclass at level 1** (Life Domain) | Wis 16, Con 15, Str 14, Dex 11, Int 9, Cha 13; **Spells step: 3 cantrips + 4 prepared from the Cleric list** (Wis 16 → +3; level 1 + 3 = 4; restLong — re-preparable at a long rest, D37) + 2 domain always-prepared (read-only grant) | HP 10; PB +2; saves Wis/Cha; slots 1st×2; cantrips 3; prepared 4 + 2 domain = 6; DC 13, attack +5; PP 13 |
| R14-04 | Druid 1 | Wis 16, Con 15, Dex 14, Str 13, Int 9, Cha 11; 2 skills | HP 10; PB +2; saves Int/Wis; slots 1st×2; cantrips 2; prepared 4; DC 13, attack +5 |
| R14-05 | Fighter 1 | Str 16, Dex 14, Con 15, Cha 13, Wis 11, Int 9; Fighting Style Archery; equipment set (a): chain mail | HP 12; PB +2; saves Str/Con; AC 16 (item data); initiative +2; PP 10 |
| R14-06 | Monk 1 | Dex 16, Wis 15, Con 14, Str 13, Int 9, Cha 11; 2 skills; one artisan tool | HP 10; PB +2; saves Str/Dex; unarmored AC 15 (warning-checked, [CHECK 7]) — the sheet derives 10 + Dex = 13 and the 15 (Dex + Wis) rides as the by-hand AC entry per the settled Q4 policy; speed 30 |
| R14-07 | Paladin 1 | Str 16, Cha 15, Con 14, Wis 13, Dex 11, Int 9; 2 skills | HP 12; PB +2; saves Wis/Cha; **no spell slots** (2014); PP 11 |
| R14-08 | Ranger 1 | Dex 16, Wis 15, Con 14, Str 13, Int 11, Cha 9; 3 skills (Perception, Stealth, Survival); favored enemy by hand | HP 12; PB +2; saves Str/Dex; PP 14 (Perception proficient); no slots (2014) |
| R14-09 | Rogue 1 | Dex 16, Con 15, Cha 14, Wis 13, Str 11, Int 9; 4 skills (Acrobatics, Deception, Perception, Stealth); expertise Stealth + Perception | HP 10; PB +2; saves Dex/Int; Stealth +7, Perception +5, PP 15 |
| R14-10 | Sorcerer 1, **subclass at level 1** (Draconic Bloodline) | Cha 16, Con 15, Dex 14, Wis 13, Str 11, Int 9; 4 cantrips, 2 known | HP 8 (Draconic Resilience +1 → 9 by hand); PB +2; saves Con/Cha; slots 1st×2; cantrips 4; known 2; DC 13, attack +5 |
| R14-11 | Warlock 1, The Fiend (**pact caster, subclass at level 1**) | Cha 16, Con 15, Dex 14, Wis 13, Str 11, Int 9; 2 cantrips, 2 known | HP 10; PB +2; saves Wis/Cha; **1 pact slot, level 1** (short-rest recovery, tracked by hand); cantrips 2; known 2; 0 invocations; DC 13, attack +5 |
| R14-12 | Wizard 1 | Int 16, Con 15, Dex 14, Wis 13, Cha 11, Str 9; **Spells step: 3 cantrips + 6 first-level spellbook spells + 4 prepared from the book** (Int 16 → +3; level 1 + 3 = 4; prepared must come from the spellbook — the `spell-prepared-not-in-book` warning) | HP 8; PB +2; saves Int/Wis; slots 1st×2; cantrips 3; spellbook 6; prepared 4; DC 13, attack +5 |
| R14-13 | Fighter 5 (Battle Master at 3) | R14-05 + ASI 4: +2 Str (→18); maneuvers 3 + dice 4d8 **by hand** | HP 44 (12 + 4×8); PB +3; Str mod +4; Extra Attack (2 attacks); Second Wind 1d10+5; AC 16 |
| R14-14 | Wizard 5 (Evocation at 2) | R14-12 + ASI 4: +2 Int (→18) | HP 32 (8 + 4×6); PB +3; slots 4/3/2; cantrips 4; spellbook 14; prepared 9; DC 15, attack +7 |
| R14-15 | Wizard 20 | ASIs at 4, 8, 12, 16, 19: Int → 20, Con → 19, Dex → 16 | HP 162 (6 + 4 + 19×8; retroactive Con +4 at every level); PB +6; slots 4/3/3/3/3/2/2/1/1; cantrips 5; spellbook 44; prepared 25; DC 19, attack +11 |
| R14-16 | Fighter 20 (Champion) | ASIs at 4,6,8,12,14,16,19 (7 total): Str 20, Con 19, Dex 18, Cha 15 | HP 204 (10 + 4 + 19×10; retroactive Con +4 at every level); PB +6; **4 attacks** (Extra Attack at 5, Extra Attack (2) at 11, Extra Attack (3) at 20 — data: `Extra Attack (3)\|Fighter\|\|20`); initiative +4; AC 16 |
| R14-17 | **Multiclass caster 1**: Cleric 5 (Life) / Wizard 5 | Wis 16, Con 15, Int 14, Cha 13, Str 11, Dex 9; starts Cleric; prereqs Wis 13/Int 13 met | Character level 10, PB +4; saves Wis/Cha; HP 68 (10 + 4×7 + 5×6); multiclass slots (caster 10): 4/3/3/3/2; cleric prepared 5 + 3 (wis) + 6 domain always-prepared (2 at 1st, 2 at 3rd, 2 at 5th per the data), wizard prepared 5+2=7; cantrips 4 + 4; DC 15 (cleric), 14 (wizard) |
| R14-18 | **Multiclass caster 2**: Paladin 6 / Sorcerer 5 | Cha 16, Str 14, Con 15, Dex 13, Int 9, Wis 11; starts Paladin; prereqs Str 13/Cha 13 met | Character level 11, PB +4; saves Wis/Cha; HP 82 (12 + 5×8 + 5×6); **multiclass caster level 3+5=8 (floor of 6/2)** → slots 4/3/3/2; sorcerer known 6, cantrips 5, DC 15; paladin prepared 3+3=6 |
| R14-19 | Warlock 5, The Fiend (**pact caster scaling**) | R14-11 + ASI 4: +2 Cha (→18); Pact of the Tome at 3 | HP 38 (10 + 4×7); PB +3; **2 pact slots, level 3**; prepared/known 6; cantrips 3; invocations 3; DC 15, attack +7 |
| R14-20 | Rogue 4 **with a feat** (Alert, PHB) instead of the ASI | R14-09 kept; feat at 4 (no score change) | HP 31 (10 + 3×7); PB +2; Dex 16; initiative +3 from Dex (**Alert's +5 is feature text: engine shows +3 with a by-hand note**, §14.3 C-4); Stealth +7, PP 15 |

## 17. Reference characters, 2024 ruleset (20)

Conventions: standard array 15/14/13/12/10/8, then the **background's** ability increases (as listed; each set is the background's own 3-ability set from the data). Species, background and origin feat are named; the level-4 "Ability Score Improvement" feature is satisfied by the ASI feat unless a different feat is named. HP uses the average method after level 1. The same derived-value columns as §16.

| # | Build (level) | Key choices | Expected derived numbers |
|---|---|---|---|
| R24-01 | Barbarian 1, Goliath, Soldier | Str 17, Con 15, Dex 13, Wis 12, Int 10, Cha 8; origin feat Savage Attacker; skills first 2 + Soldier's | HP 14; PB +2; saves Str/Con; **speed 35** (Goliath data); no darkvision; PP 11 |
| R24-02 | Bard 1, Human, Entertainer | Cha 17, Dex 15, Con 13, Wis 12, Int 10, Str 8; 3 skills any + Entertainer's 2 + Human skill 1 + **Human origin feat (Lucky)**; Musician (Entertainer) | HP 9; PB +2; saves Dex/Cha; slots 1st×2; cantrips 2; **prepared 4** (2024 bard); swaps only on level-up; DC 13, attack +5 |
| R24-03 | Cleric 1, Dwarf, Acolyte | Wis 17, Cha 14, Con 14, Dex 12, Int 10, Str 8; origin feat Magic Initiate (Cleric); darkvision 120 | HP 10; PB +2; saves Wis/Cha; slots 1st×2; cantrips 3 + 2 (feat); prepared 4 + 1 feat spell always prepared; DC 13, attack +5 |
| R24-04 | Druid 1, Elf, Guide | Wis 17, Con 15, Dex 13, Int 12, Str 10, Cha 8; Guide skills + Elf skill (Insight); Magic Initiate (Druid) | HP 10; PB +2; saves Int/Wis; slots 1st×2; cantrips 2 + 2; prepared 4 + 1; DC 13, attack +5; darkvision 60 |
| R24-05 | Fighter 1, Human, Soldier | Str 17, Con 14, Dex 14, Cha 12, Wis 10, Int 8; Fighting Style (feat FS list) + Weapon Mastery 3 **by hand** (C-7); chain mail | HP 12; PB +2; saves Str/Con; AC 16; PP 10; Human origin feat (Skilled) + Soldier's (Savage Attacker) |
| R24-06 | Monk 1, Halfling, Entertainer | Dex 17, Wis 14, Con 13, Int 12, Str 11, Cha 8 (Entertainer's +1 on Str — its set is str/dex/cha); Musician | HP 9; PB +2; saves Str/Dex; unarmored AC 15 (warning-checked) — the sheet derives 10 + Dex = 13 and the 15 (Dex + Wis) rides as the by-hand AC entry per the settled Q4 policy; size Small; martial arts die d4 |
| R24-07 | Paladin 1, Dragonborn, Soldier | Str 17, Con 14, Cha 14, Wis 12, Dex 10, Int 8 (Soldier's +1 on Con — its set is str/dex/con); Savage Attacker | HP 12; PB +2; saves Wis/Cha; **slots 1st×2 at class level 1 (2024)**; prepared 2; no cantrips; DC 12, attack +4; darkvision 60 |
| R24-08 | Ranger 1, Elf, Guide | Dex 17, Wis 15, Con 13, Int 12, Str 10, Cha 8; Guide skills + Elf skill; Magic Initiate (Druid) | HP 11; PB +2; saves Str/Dex; **slots 1st×2 at class level 1 (2024)**; cantrips 0 + 2 (feat); prepared 2 + 1 (feat); DC 12, attack +4 |
| R24-09 | Rogue 1, Halfling, Criminal | Dex 17, Con 15, Int 13, Wis 12, Str 10, Cha 8; Criminal skills + 4 class skills; **expertise 2 by hand** (C-4); Alert (Criminal) | HP 10; PB +2; saves Dex/Int; PP 11; Sneak Attack 1d6 |
| R24-10 | Sorcerer 1, Human, Sage | Cha 15, Con 16, Dex 13, Int 13, Wis 10, Str 8; Magic Initiate (Wizard) + Human origin feat (Tough); human skill 1 | HP 9 (+ Tough by hand); PB +2; saves Con/Cha; slots 1st×2; cantrips 4; **prepared 2, level-locked**; DC 12, attack +4 |
| R24-11 | Warlock 1 (**pact caster**), Tiefling, Charlatan | Cha 17, Con 15, Dex 13, Wis 12, Int 10, Str 8; Skilled | HP 10; PB +2; saves Wis/Cha; 1 pact slot (level 1); prepared 2; cantrips 2; **1 invocation at level 1 (2024)**; DC 13, attack +5; darkvision 60; subclass at 3 |
| R24-12 | Wizard 1, Gnome, Sage | Int 17, Con 15, Dex 13, Wis 12, Str 10, Cha 8; Magic Initiate (Wizard); spellbook 6 | HP 8; PB +2; saves Int/Wis; slots 1st×2; cantrips 3 + 2; prepared 4 + 1; spellbook 6; DC 13, attack +5 |
| R24-13 | Fighter 5 (Champion at 3) | R24-05 + ASI feat at 4: +2 Str (→19) | HP 44 (12 + 4×8); PB +3; Str mod +4; Extra Attack; AC 16 |
| R24-14 | Wizard 5 (Evocation at 3) | R24-12 + ASI feat at 4: +2 Int (→19) | HP 32 (8 + 4×6); PB +3; slots 4/3/2; cantrips 4; spellbook 14; **prepared 9**; DC 15, attack +7; prepared list changes on long rest |
| R24-15 | Wizard 20 | ASI feats at 4,8,12,16: Int 20, Con 18, Dex 15; **epic boon at 19: Boon of Fate** | HP 162 (6 + 4 + 19×8; retroactive Con +4 at every level); PB +6; slots 4/3/3/3/3/2/2/1/1; cantrips 5; spellbook 44; prepared 25; DC 19, attack +11 |
| R24-16 | Fighter 20 (Champion) | ASI feats at 4,6,8,12,14,16 (all six): +2 Str (4), +1 Str +1 Con (6), +2 Con (8), +2 Con (12), +2 Dex (14), +2 Dex (16) → Str 20, Con 19, Dex 18; epic boon at 19: Boon of Combat Prowess | HP 204 (10 + 4 + 19×10; retroactive Con +4 at every level); PB +6; **4 attacks** (Extra Attack at 5, Two Extra Attacks at 11, Three Extra Attacks at 20); initiative +4; AC 16 |
| R24-17 | **Multiclass caster 1**: Cleric 5 (Life) / Wizard 5, Dwarf, Acolyte | Wis 17, Int 14, Con 14, Cha 12, Dex 10, Str 8; prereqs: Wis 13 (primary ability) and Int 13 both met | Character level 10, PB +4; saves Wis/Cha (first class); HP 68; multiclass slots (caster 10): 4/3/3/3/2; cleric prepared 9 + 6 domain always-prepared (2 at 1st, 2 at 3rd, 2 at 5th per the data) + 1 (feat), wizard prepared 9; cantrips 4 + 4 + 2 (feat); DC 15 (cleric), 14 (wizard) |
| R24-18 | **Multiclass caster 2**: Ranger 5 (Hunter) / Sorcerer 4, Elf, Guide | Dex 17, Con 15, Wis 12, Cha 13, Int 10, Str 8; prereqs met under the any-of rule: Ranger via **Dex 17** (its primary abilities are dex/wis), Sorcerer via **Cha 13**; Guide origin feat Magic Initiate (Druid) | Character level 9, PB +4; saves Str/Dex (first class); HP 68 (12 + 4×8 + 4×6); **multiclass caster level ceil(5/2)+4 = 7 (2024 round up)** → slots 4/3/3/1 — a 2014-style floor gives 6 (4/3/3) and must fail; ranger prepared 6 (restLong), sorcerer prepared 7 + 1 (feat); cantrips 5 + 2 (feat); DC 13 (each) |
| R24-19 | Warlock 5, The Fiend at 3 (**pact caster scaling**) | R24-11 + ASI feat at 4: +2 Cha (→19) | HP 38 (10 + 4×7); PB +3; 2 pact slots, level 3; prepared 6; cantrips 3; **invocations 5** (2024 table: 1 at level 1, +1 per level); DC 15, attack +7 |
| R24-20 | Rogue 4 **with a general feat** (Skill Expert) | R24-09 + feat at 4: Skill Expert (category G, level-4 prereq): +1 Dex (→18), +1 skill proficiency, +1 expertise **by hand** | HP 31 (10 + 3×7); PB +2; Dex mod +4; PP 11; skills 7 (4 class + 2 background + 1 feat) |

Coverage of the C0.3 required examples: all 12 core classes at level 1 (R14-01…12, R24-01…12); level 5 and 20 where the kind changes (fighters/wizards in both lists); two multiclass casters per ruleset (R14-17/18, R24-17/18 — one full+full, one half-caster rounding); a pact caster (R14-11/19, R24-11/19); a character with a feat (R14-20, R24-20); a 2014 subclass at level 1 (R14-03 Cleric, R14-10 Sorcerer, R14-11 Warlock — 2024 needs none, all at 3); 2024-only mechanics exercised: background scores (all), origin feats (all), epic boon (R24-15/16), round-up multiclass rounding (R24-18), half-caster level-1 slots (R24-07/08), level-locked prepared lists (R24-02/10/19), ranger prepared-on-long-rest (R24-08/18), warlock level-1 invocation (R24-11).

## 18. Open questions for the owner

**Decisions settled at C0.7 (2026-12-16; see PROJECT.md §8):** D8–D12 are decided, so the D-dependent items in this doc are no longer open — in particular **D11 (rule strictness) = (c) warn only**, which §0 principle 5 and §13 reflect: no build is refused, warnings stay on the sheet, no GM-override path is built. The questions below (Q1–Q11) are the remaining owner items and stay open as written.

| # | Question | Default taken here | Decider |
|---|---|---|---|
| Q1 | Confirm the multiclass rounding change (2014 floor vs 2024 ceil for half casters) and both tables against the printed books (§7.1, checklist 8) | 2024 round up, taken from the XPHB multiclassing section in the data | Owner |
| Q2 | Cantrip scaling basis in 2014 (character vs class level) — checklist 6 | Character level in both | Owner |
| Q3 | HP retroactivity on a Con change — checklist 4. **Settled 2026-12-16, ruling: retroactive** (PHB ch.7 Constitution; XPHB Gaining a Level); §5 carries the rule and checklist 4 passes | Recalculate all levels | Owner |
| Q4 | Unarmored Defense / feature AC formulas: does the engine compute AC, or only item AC with a warning? | Item AC derived; feature formulas a warning | Owner + C0.4 |
| Q5 | Point-buy costs and the 2024 method wording — checklist 1 pages | 2014 costs in both | Owner |
| Q6 | Are the 2024 "choose by hand" feature counts (weapon mastery N, maneuver dice) acceptable as tier B warnings, or does the owner want curated tables per class in tier A? | Warnings (C-4, C-7) | Owner + Product Manager |
| Q7 | Confirm the XPHB chapter/section pages still marked "owner to fill" (multiclassing, feats chapter, equipment); the creation step pages (33/36/38) now come from the book data | none guessed | Owner |
| Q8 | 2014 "additionalFromBackground": is the background kit always added on top of the class kit (data flag says yes on every PHB class)? | Yes, from the flag | Owner |
| Q9 | Level-locked prepared lists (2024 bard/sorcerer/warlock; ranger re-prepares on a long rest — QA pass 1): re-choosing at level-up only — confirm the long-rest prepared casters may also swap then | As stated (restLong vs level) | Owner |
| Q10 | Coverage reading of "all core classes at level 1, 5 and 20 where they differ in kind": only Fighter and Wizard currently appear at level 5 and 20. Accept the narrow reading, or name the classes whose kind changes at 5/20 (e.g. half casters at 5, full casters at 20) and the list grows within C1.4's budget | Narrow reading; the C0.3 acceptance criteria name the required shapes, and §16/§17 cover them | Owner + Product Manager |
| Q11 | Items from QA pass 1 the owner should settle: (a) the 2024 "one of the primary abilities" multiclass prerequisite reading (§10, C-9); (b) whether the 2014 feat-instead-of-ASI optional variant needs a campaign switch in the builder or is always offered (§8); (c) the two free 2024 language choices at the origin step — validated free choice, as designed (§1, C-15) | (a) any-of, from the book data; (b) campaign switch (DM approval), as designed; (c) free choice | Owner |
