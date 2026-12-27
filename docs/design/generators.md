# Generators from the 5etools data — design note (release 1.7, task N4.1)

Signed decision: **D58** (generator set and data path, plan OD6(a)) — all four PRD generators, `loot.json`/`names.json` as new reference kinds (`INDEXER_VERSION` 7→8), rolls client-side. Plan: `docs/plans/1.7.md`. PRD: §9 N4. Rules ground truth: `packages/fivetools/src/ruleset/encounter.ts` and `DATA_NOTES.md` §8.

## 1. Data (surveyed 2026-12-26 against the local clone)

- `loot.json` — top-level arrays: `individual` (8), `hoard` (8), `dragon` (4), `gems` (12), `artObjects` (10), `magicItems` (33), `dragonMundaneItems` (25). CR-banded entries (`crMin`/`crMax`) whose `table` rows are d100 min/max ranges carrying coins (`"5d6"`, `"6d6*100"`), gems/art objects (`{type, amount}`), item references (`{@item …}`, magic-item rows carry `spellLevel`).
- `names.json` — `name` (10 race tables): `{ name: "Dragonborn", source, tables: [{ option: "Female", diceExpression: "d100", table: [{min,max,result}] }] }`.
- `tables.json` — `table` (13): already indexed as the `table` kind (`kinds.ts:154`); its detail rendering already rolls on click (`entry.html:77`, the standalone `cn-roll`).
- **DATA_NOTES.md §1 currently lists `names.json` under "Not relevant to us"** — this release reverses that (a `Name tables` row joins the layout table; the departure is recorded here and in the plan). `encounterbuilder.json` stays unused: the encounter generator builds from bestiary monsters + `ruleset/encounter.ts` math, not from 5etools' encounter shapes.

## 2. New reference kinds (N4.2)

- `loottable` — props `individual`, `hoard`, `dragon`, `gems`, `artObjects`, `magicItems`, `dragonMundaneItems`; label "Loot table"; browsable.
- `nametable` — prop `name`; label "Name table"; browsable.
- **Identity key (verified against the data)**: `[prop, name, source]` — NOT `[name, source]`. `individual[0]` and `hoard[0]` are both `{name: "Challenge 0-4", source: "DMG"}` (pages 136/137); the prop (table family) must be part of the identity or the two collide.
- Summaries carry what the UIs filter on: CR band (`crMin`/`crMax`), family (prop), type (gems/artObjects `type`, magicItems `type` letter), race + options (nametable). Dice expressions and table rows stay in the entity data for the client-side roller.
- `INDEXER_VERSION` 7→8 — index rebuild on first start, not an app-schema migration. Reference service/routes are kind-agnostic; kind labels and list filters join in N4.3.

## 3. The four generators (N4.3)

All rolls execute **client-side** through the shipped engine (`parseDice`/`rollDice`, `packages/fivetools/src/render/dice.ts`) and land in the per-browser `DiceService` log. The roller takes an injectable RNG so tests seed it (golden examples assert mappings, not random faces). Generator data reads through the reference API under the **campaign policy** (enabled sources apply, exactly like every other kind). The UIs are DM prep tools.

1. **Loot roller** — input: encounter CR (or party levels → expected CR via the encounter math). Picks the matching `individual`/`hoard` row by `crMin`/`crMax`, rolls d100 on its table, resolves the outcome: coins (dice expressions rolled), gems/art objects (type + amount rolled, item name from the family table), magic items (table letter row → `{@item}` reference rendered as a reference link; `spellLevel` rows noted). *Confirmed by the owner at the wave-1 review 2026-12-26 (D60):* the magic-item table letter follows the DMG's own party-level mapping (tables A–I); the exact letter-by-level table is recorded in the implementation notes before N4.3 codes it.
2. **Name roller** — input: race (the 10 `name` tables) + option row (e.g. Female/Male where present); rolls the table's `diceExpression` (d100) and returns the `result` string with the option label.
3. **Roll tables that roll on click** — extend the shipped standalone `cn-roll` pattern (`entry.html:77`) to the new kinds' detail rendering; the indexed `table` kind keeps working unchanged.
4. **Encounter generator** — inputs: party levels, environment, target difficulty tier. Algorithm (confirmed by the owner at the wave-1 review 2026-12-26, D60): compute the party's tier thresholds through `ruleset/encounter.ts` (2014: per-character XP thresholds × count multiplier, fewer/more PCs shift the multiplier; 2024: XP budgets, no multiplier — both already encoded and checked against 5etools' own builder, DATA_NOTES §8); filter monsters by environment tag **and campaign policy**; draw creatures within a CR budget until the adjusted XP reaches the target tier; output a creature list with the computed difficulty, sendable to the existing `EncounterBuilder` as a starting point. **Coverage limit stated in the UI**: 1456 of 4571 bestiary monsters carry environment tags (32 distinct values) — untagged monsters never appear in environment-filtered draws (plan §7 flags the owner decision if that proves too thin).

## 4. Safety and scope

- Names and numbers only (§4 data rule): outputs are dice results, coin amounts and reference uids/links — no rules text beyond what the reference already serves.
- No new MCP tools (D58): rolls are client-side; any future server-side roll endpoint is a separate decision with AppSec review.
- Out of scope: the shared dice log (N9 — client-side rolls land in the per-browser log), server-side roll endpoints, VTT export.
