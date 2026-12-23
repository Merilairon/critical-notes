/**
 * The typed options model of the rules content readers (C1.2): "what choices does this class offer at
 * level N", prerequisites, granted proficiencies, spellcasting progression, starting equipment, species,
 * backgrounds, feats, spells and items. Every type is produced by a pure reader in this folder from
 * already-loaded dataset objects (docs/design/character-sheet.md §1: no I/O; the server feeds these from
 * the index). Values the data does not carry become typed markers (C0.3 §14.3), never guesses.
 */
import type { ResolvedEntity } from '../dataset/build';
import type { CasterProgression, PreparedFormula } from '../ruleset/character';
import type { Marker } from './markers';

/** A resolved content reference: entity name, source and the app-wide uid. */
export interface UidRef {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
}

/*
 * C-item coverage map: C-1/2/3 (ability methods, PB, multiclass slot table) and C-12 (prepared-change
 * timing) are ruleset constants on `CharacterRules`; C-9 is typed data (`primaryAbilities` +
 * `prerequisiteScore`); C-13 is engine-side lists behind the typed `any`/`anyStandard` counts;
 * C-14 is out of build scope. C-10 (non-stacking Extra Attack / AC formulas) is deferred to the
 * C1.3 validator, which emits it as a validation warning on the sheet — the readers carry no marker
 * for it because the data never describes stacking.
 */
export type MarkerCode =
  /** A classFeature/subclassFeature/item/spell ref that does not resolve to a loaded entity. */
  | 'unresolved-ref'
  /** A malformed or unexpected entity shape (C1.2: markers, not exceptions). */
  | 'unknown-shape'
  /** C-4: a feature's internal choices and counters (expertise picks, rage uses, ki, superiority dice…). */
  | 'feature-internal'
  /** C-5: species trait effects beyond the structured fields. */
  | 'species-trait'
  /** C-6: the background feature's effect (only its name is modeled). */
  | 'background-feature'
  /** C-7: how many weapons a 2024 class may master (feature text only). */
  | 'weapon-mastery'
  /** C-11: a `special` starting-equipment entry that is not an item (typed free text, "not checked"). */
  | 'special-equipment'
  /** A structured choice in the data the reader cannot model; the sheet picks it by hand. */
  | 'unparsed-choice';

// region ability grants (species 2014, backgrounds 2024, feats)

export interface FixedAbilityBonus {
  readonly ability: string;
  readonly amount: number;
}

/** 5etools `choose.weighted`: assign the weights to abilities from `from` (e.g. [2, 1]). */
export interface WeightedAbilityChoice {
  readonly from: readonly string[];
  readonly weights: readonly number[];
}

/** 5etools `choose` with `count` picks and `amount` points each (e.g. two scores, +1 each). */
export interface CountedAbilityChoice {
  readonly from: readonly string[];
  readonly count: number;
  readonly amount: number;
}

export interface AbilityGrants {
  readonly fixed: readonly FixedAbilityBonus[];
  readonly weightedChoices: readonly WeightedAbilityChoice[];
  readonly countedChoices: readonly CountedAbilityChoice[];
  readonly markers: readonly Marker[];
}

// endregion

// region proficiencies

/** One "choose N from this list" grant (a skill/tool/language list entry). */
export interface ListChoice {
  readonly from: readonly string[];
  readonly count: number;
}

export interface SkillChoice {
  /** Fixed skill names, lower-cased (resolved against the `skill` entities). */
  readonly fixed: readonly string[];
  /** Choose this many from the full skill list (C-13: engine-side list). */
  readonly any: number;
  /** Each entry grants its own pick; entries are cumulative. */
  readonly choose: readonly ListChoice[];
  readonly markers: readonly Marker[];
}

export interface LanguageChoice {
  /** Fixed language names, lower-cased (resolved against the `language` entities). */
  readonly fixed: readonly string[];
  /** Choose this many standard languages (C-13: engine-side list from languages.json). */
  readonly anyStandard: number;
  /**
   * Choose this many of any language (C-15: the 2024 rules grant two free choices at the origin
   * step). Applies **once per character**: on 2024 data both the species and the background emit
   * `freeChoice: 2` because neither carries `languageProficiencies` — the engine (C1.3) must offer
   * the two picks once, never sum them.
   */
  readonly freeChoice: number;
  readonly choose: readonly ListChoice[];
  readonly markers: readonly Marker[];
}

export interface ArmorGrants {
  readonly light: boolean;
  readonly medium: boolean;
  readonly heavy: boolean;
  readonly shields: boolean;
  readonly markers: readonly Marker[];
}

export interface WeaponGrants {
  readonly categories: readonly ('simple' | 'martial')[];
  /** Individual weapon items (e.g. from `{@item}` tags in the 2014 string shape). */
  readonly items: readonly UidRef[];
  /**
   * Raw 5etools item filters from the 2024 structured `all: {fromFilter: …}` sub-grant (e.g.
   * `type=martial weapon|property=light;finesse`) — machine-resolvable against the item entities.
   */
  readonly fromFilters: readonly string[];
  readonly markers: readonly Marker[];
}

export interface ToolGrants {
  /** Tool item names (resolved against the `item` entities by the engine). */
  readonly items: readonly string[];
  readonly anyArtisansTool: number;
  readonly anyGamingSet: number;
  readonly anyMusicalInstrument: number;
  readonly choose: readonly ListChoice[];
  readonly markers: readonly Marker[];
}

export interface ProficiencyGrants {
  /** Saving throws the class is proficient in (ability codes: str, dex, con, int, wis, cha). */
  readonly saves: readonly string[];
  readonly skills: SkillChoice;
  readonly armor: ArmorGrants;
  readonly weapons: WeaponGrants;
  readonly tools: ToolGrants;
  readonly markers: readonly Marker[];
}

// endregion

// region spellcasting

/** One row of the Warlock pact table, either data shape (2014/2024; the reader detects the shape). */
export interface PactLevelRow {
  readonly cantrips: number | null;
  /** 2014 shape: warlock spells known. */
  readonly known: number | null;
  /** 2024 shape: warlock spells prepared. */
  readonly prepared: number | null;
  readonly slots: number | null;
  readonly slotLevel: number | null;
  readonly invocations: number | null;
}

/** Prepared-spell count: a fixed formula (2014), a per-level progression (2024), or neither. */
export interface PreparedSpellsInfo {
  readonly formula: PreparedFormula | null;
  /** The formula's casting-ability variable, when the formula names one (e.g. `<$wis_mod$>`). */
  readonly formulaAbility: string | null;
  /** 20 fixed counts, one per class level (2024 shape). */
  readonly progression: readonly number[] | null;
  /** When the prepared list may change: on a long rest or only on level-up. */
  readonly change: 'restLong' | 'level' | null;
  readonly markers: readonly Marker[];
}

export interface SpellcastingInfo {
  /** Engine `CasterProgression` (from the data's `casterProgression`: full, 1/2, 1/3, pact…). */
  readonly progression: CasterProgression;
  readonly ability: string | null;
  /** Spell slots per level (20 rows of up to 9 counts), from `classTableGroups[].rowsSpellProgression`. */
  readonly slotTable: readonly (readonly number[])[] | null;
  /** Cantrips known per level (20 counts). */
  readonly cantrips: readonly number[] | null;
  readonly prepared: PreparedSpellsInfo | null;
  /** Spells known per level (20 counts, 2014 known-spells casters). */
  readonly known: readonly number[] | null;
  /** Wizard-style fixed known counts (`spellsKnownProgressionFixed`). */
  readonly knownFixed: readonly number[] | null;
  /** The pact table (20 rows), when the class casts with Pact Magic. */
  readonly pactTable: readonly PactLevelRow[] | null;
  readonly markers: readonly Marker[];
}

/** The spellcasting values that apply at one class level. */
export interface SpellcastingLevel {
  readonly cantrips: number | null;
  readonly slots: readonly number[] | null;
  readonly known: number | null;
  readonly prepared: number | null;
  readonly pact: PactLevelRow | null;
}

// endregion

// region equipment

export type EquipmentEntry =
  | { readonly kind: 'item'; readonly item: UidRef; readonly quantity: number }
  | { readonly kind: 'equipmentType'; readonly type: string }
  | { readonly kind: 'value'; readonly valueCp: number }
  /** C-11: not an item entity; typed free text the sheet records with a "not checked" note. */
  | { readonly kind: 'special'; readonly text: string; readonly marker: Marker };

/** One "(a) … or (b) …" line of the 2014 starting equipment; the builder picks one option per line. */
export interface ClassicEquipmentLine {
  /** Option letter → its entries (letters as they appear in the data: a, b, c…). */
  readonly options: Readonly<Record<string, readonly EquipmentEntry[]>>;
  /** `_` entries: granted with every option of this line. */
  readonly fixed: readonly EquipmentEntry[];
}

/** One "A / B" kit of the 2024 starting equipment. */
export interface ModernEquipmentKit {
  readonly label: string;
  readonly entries: readonly EquipmentEntry[];
}

export interface StartingEquipment {
  /** Which data shape the class carries: 2014 (a)/(b) lines + gold, or 2024 A/B kits. */
  readonly shape: 'classic' | 'modern' | 'unknown';
  readonly lines: readonly ClassicEquipmentLine[];
  readonly kits: readonly ModernEquipmentKit[];
  /** The 2014 gold-alternative dice formula, as written in the data (e.g. `5d4 × 10`). */
  readonly goldAlternative: string | null;
  /** 2014: the background kit is added on top (data flag). */
  readonly additionalFromBackground: boolean;
  readonly markers: readonly Marker[];
}

// endregion

// region class features and the level plan

/** A parsed `classFeatures` reference (`Name|Class|ClassSrc|Level[|Src]`). */
export interface ClassFeatureRefInfo {
  readonly name: string;
  readonly className: string;
  readonly classSource: string;
  readonly level: number;
  readonly source: string;
  /** Expected `classFeature` entity uid (`classfeature:…`); resolved against the loaded entities. */
  readonly uid: string;
}

/** An optional-feature offer the C-8 offer map attaches to a feature (see offer-map.ts). */
export interface OptionalFeatureOffer {
  /** The hand-curated feature types this feature offers (FS:F, EI, MM…). */
  readonly featureTypes: readonly string[];
  /** The `optionalfeature` entities carrying one of those types (availability is the caller's policy). */
  readonly options: readonly UidRef[];
  /** Non-null when a mapped feature type resolved to no entity: the offer is by hand. */
  readonly marker: Marker | null;
}

export interface ClassFeatureGrant {
  readonly ref: ClassFeatureRefInfo;
  /** Whether the ref resolved to a loaded classFeature entity (else a `unresolved-ref` marker exists). */
  readonly resolved: boolean;
  /** The level grants a subclass feature (first one: the subclass choice itself). */
  readonly gainSubclassFeature: boolean;
  /** TCE-style optional class feature, offered behind a campaign switch (not part of the level plan). */
  readonly isVariant: boolean;
  /** C-4: the feature's internal choices/counters are not modeled; the sheet chooses them by hand. */
  readonly byHand: boolean;
  readonly offers: readonly OptionalFeatureOffer[];
}

/** A feat choice a level offers (2024 `featProgression`; ASI levels when ASI is a feat). */
export interface FeatOffer {
  readonly name: string;
  readonly categories: readonly string[];
  readonly count: number;
  readonly origin: 'featProgression' | 'asi';
}

/** Everything one class level grants or asks; the builder walks levels 1–20 in order. */
export interface LevelPlan {
  readonly level: number;
  /** The level's class features, in data order. */
  readonly features: readonly ClassFeatureGrant[];
  /** First `gainSubclassFeature` level: the subclass is chosen here. */
  readonly subclassChoice: boolean;
  /** Any `gainSubclassFeature` level (a subclass feature is granted). */
  readonly subclassFeatureLevel: boolean;
  /** The level has a class feature named "Ability Score Improvement". */
  readonly asi: boolean;
  readonly featOffers: readonly FeatOffer[];
  readonly spellcasting: SpellcastingLevel | null;
  readonly markers: readonly Marker[];
}

/** 2014 `multiclassing.requirements`: every `all` entry must hold; `anyOf` groups offer alternatives. */
export interface MulticlassRequirements {
  readonly all: readonly { ability: string; score: number }[];
  readonly anyOf: readonly { ability: string; score: number }[][];
  readonly markers: readonly Marker[];
}

export interface MulticlassInfo {
  /** 2014 data requirements; empty when the data carries none (2024 — the C-9 engine rule applies). */
  readonly requirements: MulticlassRequirements;
  /** The class's primary abilities (2024 `primaryAbility`, an any-of list; C-9 engine rule). */
  readonly primaryAbilities: readonly string[];
  /** The score the C-9 engine rule requires, from the ruleset (`multiclassPrerequisiteScore`). */
  readonly prerequisiteScore: number | null;
  readonly proficienciesGained: ProficiencyGrants;
  readonly markers: readonly Marker[];
}

/** One always-provided/known/innate spell list: class level (or `_`) → spell names. */
export interface AdditionalSpellGroup {
  /** Variant name when the data offers several alternative lists (e.g. a terrain list); null = the base list. */
  readonly name: string | null;
  readonly known: Readonly<Record<string, readonly string[]>>;
  readonly prepared: Readonly<Record<string, readonly string[]>>;
  readonly innate: Readonly<Record<string, readonly string[]>>;
  /** 2024 expanded lists: level → raw 5etools filters (`level=…;class=…`), resolved by the engine. */
  readonly expanded: Readonly<Record<string, readonly string[]>>;
  /** Choose-from-a-filter offers (the filter names the eligible spells; the pick is a validated choice). */
  readonly choices: readonly { level: string; filter: string }[];
  /** The resource these spells draw on, when the data names one (e.g. innate casting through Ki). */
  readonly resourceName: string | null;
  /** The casting ability the data names for these spells. */
  readonly ability: string | null;
  readonly markers: readonly Marker[];
}

/** Always-provided or innate spell lists granted by a class, subclass, species or feat. */
export interface AdditionalSpells {
  readonly groups: readonly AdditionalSpellGroup[];
  readonly markers: readonly Marker[];
}

/** 1.6.3 (D42 as amended by D45–D47): a surveyed TCE class feature that lets a 2014 character
 * replace one cantrip — the class-data marker of the `knownSpellSwapAtLevel` pattern. Read from the
 * class data's feature refs by the class reader; the ruleset flag (`cantripSwapAtLevel`) gates the
 * edition at use time, this marker scopes the class, the trigger and the D47 alternatives. */
export interface CantripSwapInfo {
  /** When the swap is offered: at levels granting an ASI ('asi'), at every level gained ('every' —
   * the Artificer's Spellcasting), or at a long rest ('longRest' — the Wizard's Cantrip Formulas,
   * D45: a rest write path, never a level-up step). */
  readonly trigger: 'asi' | 'every' | 'longRest';
  /** The feature's "one of the following" alternatives (D47): 'cantrip' always; 'known' where the
   * feature also offers a known/pact-spell swap (Bardic/Sorcerous/Eldritch Versatility). */
  readonly alternatives: readonly ('cantrip' | 'known')[];
  /** The surveyed feature's name — honest provenance for the D46 optional-feature warning. */
  readonly featureName: string;
  /** The class level the feature is gained at (the offer never precedes it). */
  readonly featureLevel: number;
  /** Whether the feature is an optional add-on whose taken-state the build does not record (D46 —
   * the five surveyed TCE optional features: true). The Artificer's Spellcasting is the core class
   * feature, not an optional add-on (false) — no optional-feature warning is owed there. */
  readonly optional: boolean;
}

/** The full options model of one class: identity, levels 1–20, proficiencies, equipment, multiclassing. */
export interface ClassOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  readonly hd: { readonly number: number; readonly faces: number } | null;
  readonly saves: readonly string[];
  readonly primaryAbilities: readonly string[];
  readonly subclassTitle: string | null;
  readonly spellcasting: SpellcastingInfo;
  /** Exactly 20 entries, levels 1–20, in order. */
  readonly levels: readonly LevelPlan[];
  readonly startingProficiencies: ProficiencyGrants;
  readonly startingEquipment: StartingEquipment;
  readonly multiclassing: MulticlassInfo;
  /** Optional class features (`isClassFeatureVariant`), offered behind a campaign switch. */
  readonly variantFeatures: readonly ClassFeatureGrant[];
  readonly additionalSpells: AdditionalSpells | null;
  /** 1.6.3 (D42 as amended by D45–D47): the surveyed TCE cantrip-replacement feature of this class,
   * when its data carries one (null for every other class). */
  readonly cantripSwap: CantripSwapInfo | null;
  /**
   * The integer columns of the class tables, normalized label → 20 per-level values (null cells for
   * non-numeric cells like dice objects or 'Unlimited'). Generic data shape, read for the rest resources
   * (C3.4): the ruleset names the column a resource's maximum comes from.
   */
  readonly resourceColumns: Readonly<Record<string, readonly (number | null)[]>>;
  readonly markers: readonly Marker[];
}

// endregion

// region subclass

/** A parsed `subclassFeatures` reference (`Name|Class|ClassSrc|SubShort|SubSrc|Level[|Src]`). */
export interface SubclassFeatureRefInfo {
  readonly name: string;
  readonly level: number;
  readonly source: string;
  readonly uid: string;
  readonly resolved: boolean;
}

export interface SubclassOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  readonly className: string;
  readonly classSource: string;
  readonly shortName: string;
  /** The subclass's features, ordered by level (levels without a subclass feature are absent). */
  readonly features: readonly SubclassFeatureRefInfo[];
  readonly additionalSpells: AdditionalSpells | null;
  readonly markers: readonly Marker[];
}

// endregion

// region species / background / feat / spell / item

export interface SpeciesOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  /** 2014 race + subrace merged by the dataset builder (e.g. "Elf (High)"). */
  readonly mergedSubrace: boolean;
  readonly baseRace: UidRef | null;
  readonly subraceName: string | null;
  readonly ability: AbilityGrants | null;
  readonly size: readonly string[];
  readonly speed: number | null;
  readonly darkvision: number | null;
  readonly creatureTypes: readonly string[];
  readonly skills: SkillChoice;
  /** Tool proficiencies the species grants (`toolProficiencies`; §3.1) — an allowance source for the engine. */
  readonly tools: ToolGrants;
  /** Weapon proficiencies the species grants (`weaponProficiencies`; §3.1), carried for the sheet's list. */
  readonly weapons: WeaponGrants;
  readonly languages: LanguageChoice;
  /** 2024 species origin feat offer (`feats: [{anyFromCategory: {category, count}}]`). */
  readonly originFeat: { readonly categories: readonly string[]; readonly count: number } | null;
  /** Trait names from `entries` (names only — the trait effects are the C-5 "by hand" marker). */
  readonly traitNames: readonly string[];
  readonly additionalSpells: AdditionalSpells | null;
  readonly markers: readonly Marker[];
}

export interface BackgroundOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  readonly skills: SkillChoice;
  readonly tools: ToolGrants;
  readonly languages: LanguageChoice;
  readonly ability: AbilityGrants | null;
  /** The 2024 origin feat the background grants (a feat entity uid). */
  readonly originFeat: UidRef | null;
  readonly equipment: StartingEquipment;
  /** The 2014 background feature's name (its effect is the C-6 "by hand" marker). */
  readonly featureNames: readonly string[];
  readonly markers: readonly Marker[];
}

export type FeatPrerequisite =
  | { readonly kind: 'level'; readonly level: number }
  | { readonly kind: 'ability'; readonly ability: string; readonly score: number }
  | { readonly kind: 'feature'; readonly names: readonly string[] }
  | { readonly kind: 'unparsed'; readonly marker: Marker };

/** One `prerequisite` array entry: its parts are cumulative (all must hold). */
export interface FeatAlternative {
  readonly parts: readonly FeatPrerequisite[];
}

export interface FeatOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  /** 2024 categories: O (origin), G (general), EB (epic boon), FS (fighting style); empty on 2014. */
  readonly categories: readonly string[];
  /** The `prerequisite` array; alternatives are entries (any one may satisfy). */
  readonly prerequisites: readonly FeatAlternative[];
  readonly ability: AbilityGrants | null;
  readonly repeatable: boolean;
  readonly additionalSpells: AdditionalSpells | null;
  readonly markers: readonly Marker[];
}

export interface SpellOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  readonly level: number | null;
  readonly school: string | null;
  readonly castingTime: string | null;
  readonly range: string | null;
  readonly components: { readonly verbal: boolean; readonly somatic: boolean; readonly material: boolean };
  readonly duration: string | null;
  readonly ritual: boolean;
  readonly concentration: boolean;
  /** Classes that may choose this spell (from spells/sources.json, attached by the dataset builder). */
  readonly classes: readonly UidRef[];
  readonly markers: readonly Marker[];
}

export interface ItemOptions {
  readonly name: string;
  readonly source: string;
  readonly uid: string;
  /** Value in copper pieces (5etools convention). */
  readonly valueCp: number | null;
  readonly weight: number | null;
  readonly ac: number | null;
  /** The damage dice (`dmg1`, tags stripped — no damage type; `damageTypeCode` carries that). */
  readonly damage: string | null;
  /** The damage type's 5etools letter code (`dmgType`: S/P/B/…), for the attack line's display name. */
  readonly damageTypeCode: string | null;
  readonly weaponCategory: string | null;
  /** The item type's 5etools letter code (`type`: M melee / R ranged / …), kept raw — data, not display. */
  readonly typeCode: string | null;
  readonly properties: readonly string[];
  /** 2024 weapon mastery properties (refs into the `itemMastery` entities). */
  readonly mastery: readonly UidRef[];
  readonly markers: readonly Marker[];
}

// endregion

/** The kinds the character readers consume, taken from resolved dataset entities. */
export type ContentEntity = ResolvedEntity;
