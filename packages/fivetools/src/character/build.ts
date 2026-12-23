/**
 * The build and sheet shapes of the C1.3 engine (docs/design/character-sheet.md §1: the validator
 * "finalises the exact shapes of `build` and `derived`"). They are structurally compatible with the
 * shared zod schema of the stored sheet (C2.1, `packages/shared/src/character-sheet.ts`): every
 * modelled key matches its zod counterpart, and every extra key here (baseAbilities, expertise,
 * abilityPicks, equipmentChoice, preparedChange, …) is a bounded unknown key the shared schema's
 * catchall keeps — nothing the engine stores is dropped by the storage layer.
 *
 * Terminology follows the rules spec (docs/design/character-rules.md): `build` = the choices,
 * `derived` = the computed snapshot, warnings = rule violations and tier B/C markers (D11 warn
 * only), errors = technical/malformed input only.
 */
import type { Ruleset } from '../ruleset/index';
import type { CharacterContent } from './content';
import type { CantripSwapInfo, ProficiencyGrants, UidRef } from './types';
import type { Marker, MarkerCode } from './markers';

/** The six ability codes, the facet convention (`str`…`cha`). */
export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const ABILITY_KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const isAbility = (v: unknown): v is AbilityKey =>
  typeof v === 'string' && (ABILITY_KEYS as readonly string[]).includes(v);

/** Ability scores by code; missing entries are honest gaps, never guessed defaults. */
export type AbilityScores = Partial<Record<AbilityKey, number>>;

/** A technical error: the build could not be fully understood (malformed input, unknown uids, out-of-range numbers). */
export interface BuildError {
  /** Stable machine code (e.g. `unknown-uid`, `out-of-range`, `level-cap`). */
  readonly code: string;
  /** Human-facing message: names and numbers only, never rules text. */
  readonly message: string;
  /** Where in the build the problem sits (e.g. `classes[1].level`). */
  readonly field?: string;
}

/**
 * A warning that stays on the sheet (D11 warn only): a rule violation, or a tier B/C marker carried
 * from the readers. The `code` is a `MarkerCode` for carried markers and a rule code for the
 * validator's own checks (see `RULE_WARNING_CODES` in validate.ts).
 */
export interface SheetWarning {
  readonly code: string;
  readonly message: string;
  readonly field?: string;
}

/** Warning codes the validator itself emits (carried markers keep their `MarkerCode`). */
export type RuleWarningCode =
  | 'method-violation' // §2: the base scores do not match the chosen method
  | 'score-cap' // §2: a score above the ruleset's cap
  | 'abilities-inconsistent' // §2/§13: the stored scores differ from base + grants + picks (stored wins)
  | 'asi-unrecorded' // §8: an ASI level was reached with no ASI/feat recorded
  | 'asi-shape' // §8: a pick set that is not the ASI shape, or feat score picks above the feat's budget
  | 'epic-boon-unrecorded' // §8: the 2024 epic-boon level without an EB feat
  | 'feat-prerequisite' // §8: an unmet feat prerequisite
  | 'feat-repeat' // §8: a non-repeatable feat taken twice
  | 'feat-unexpected-level' // §8: a feat recorded at a character level that grants no feat
  | 'origin-feat-level' // §8: an origin feat taken above level 1
  | 'background-ability-missing' // §3.2: the 2024 background's ability increases are not recorded
  | 'background-ability-shape' // §3.2: the recorded increases do not match the background's set/shape
  | 'subclass-missing' // §9: the subclass level was reached with no subclass chosen
  | 'subclass-early' // §9: a subclass chosen before its level
  | 'multiclass-prerequisite' // §10: an unmet multiclass prerequisite (per the ruleset's rule)
  | 'multiclass-prerequisite-unknown' // §10/C-9: the prerequisite cannot be checked from the data
  | 'extra-attack-stack' // §10/C-10: two sources grant Extra Attack (it does not stack)
  | 'ac-formula-stack' // §10/C-10: several AC formulas apply; one at a time
  | 'ac-formula' // §10/C-10 + checklist 7/Q4: a feature AC formula is not computed; AC is by hand
  | 'hp-method-missing' // §5/§12: a level with no stored HP method choice
  | 'skill-over' // §4: more chosen skills than the grants allow
  | 'skill-offer' // §4: a chosen skill no grant offers
  | 'skill-choices-missing' // §4: an offered skill pool with picks not made
  | 'expertise-without-proficiency' // §4
  | 'language-over' // §3/§4: more chosen languages than the grants allow
  | 'language-choices-missing' // §3: an offered language grant with picks not made
  | 'language-unknown'
  | 'tool-over'
  | 'cantrip-over' // §7.2: more cantrips than the class grants
  | 'spell-known-over' // §7.2
  | 'spell-known-missing' // §7.2: a known-spells list below its count (lists are full)
  | 'spell-prepared-over' // §7.2
  | 'spell-prepared-missing' // §7.2: prepared below count, with the timing that governs the fix
  | 'spellbook-missing' // §7.2: a fixed known count (the wizard's spellbook) with spells not recorded
  | 'spell-prepared-not-in-book' // §7.2/1.6.2: a prepared spell outside the recorded spellbook (knownFixed caster)
  | 'spell-timing-mixed' // §7.2/1.6.2 (D38): prepared casters mix change timings; one shared list serves them all — legacy flat-list builds only since 1.6.3 (D41)
  | 'spell-prepared-legacy-map' // §7.2/1.6.3 (D41): a legacy flat prepared list is read through the migration rule (multiclass maps to the first prepared-casting class), or a flat list is stored beside the per-class map
  | 'spell-prepared-class-unknown' // §7.2/1.6.3 (D41): a per-class prepared list is keyed by a class uid that is not a prepared-casting class of the build
  | 'spell-not-on-list' // §7.2: a chosen spell no class of the build may take
  | 'spell-level-unavailable' // §7.2: a chosen spell above the build's highest slot
  | 'fighting-style-unoffered' // §8/C-8: a fighting style no gained feature offers
  | 'invocation-over' // §7.1: more invocations than the pact table grants
  | 'pact-unoffered' // §8/C-8: a pact choice no gained feature offers
  | 'equipment-line-missing' // §11
  | 'equipment-line-unknown'
  | 'equipment-kit-missing'
  | 'equipment-kit-unknown'
  | 'equipment-gold-unavailable'
  | 'creation-step-missing' // §1: a required creation choice absent (species/background/abilities)
  | 'ability-score-missing' // §2: one of the six scores is not set
  | 'method-unchecked'; // §2: the base scores are not recorded, so the method cannot be checked

// region build (the choices)

/** One class of the build: uid, subclass uid, level and the pick order (0 = the first class). */
export interface BuildClassEntry {
  readonly classUid: string;
  readonly subclassUid?: string | null;
  readonly level: number;
  readonly order?: number;
}

/** A feat the build took, with the level it was taken at and any score picks it recorded. */
export interface BuildFeatEntry {
  readonly uid?: string;
  readonly name?: string;
  /** The character level the feat was taken at (ASI/epic-boon/origin checks read it). */
  readonly level?: number;
  /** Ability-score picks recorded with the feat (the ASI feat's `+2 / +1+1` choice). */
  readonly scores?: readonly { ability: string; amount: number }[];
}

/** The build's spell choices: cantrips/known/prepared are uids; pact/invocations/fighting style are refs or names. */
export interface BuildSpells {
  readonly cantrips?: readonly string[];
  readonly known?: readonly string[];
  readonly prepared?: readonly string[];
  /** Per-class prepared lists (1.6.3, D41): each prepared-casting class owns its list, keyed by class
   *  uid. The flat `prepared` above is the legacy read — a stored flat list is migrated on read
   *  (validate.ts): a single prepared-casting class inherits it, a multiclass flat list maps to the
   *  first prepared-casting class with an honest warning. New writes travel in this map. */
  readonly preparedByClass?: Readonly<Record<string, readonly string[]>>;
  readonly pact?: string | null;
  readonly invocations?: readonly string[];
  readonly fightingStyle?: string;
}

/** One entry of the build's equipment list (an item uid, or free text the data did not model — C-11). */
export interface BuildEquipmentEntry {
  readonly uid?: string;
  readonly name?: string;
  readonly count?: number;
}

/** The starting-equipment choice structure (2014 line picks or the gold path; 2024 the A/B kit). */
export interface BuildEquipmentChoice {
  /** 2014: line index (as a string) → the chosen option letter of that line. */
  readonly lines?: Readonly<Record<string, string>>;
  /** 2024: the chosen kit label (`A`/`B`). */
  readonly kit?: string;
  /** 2014: the gold alternative was taken; the recorded gold result. */
  readonly gold?: number;
}

/** The HP method stored for one character level (§5: the choice is stored per level). */
export interface BuildHpChoice {
  readonly level: number;
  readonly method: 'average' | 'roll' | 'manual';
  /** The die result (`roll`) or the full gain (`manual`). */
  readonly hp?: number;
  /** Which class's hit die this level used (multiclass; absent = the block order of `classes`). */
  readonly classUid?: string;
}

/**
 * The choices: what `validateBuild` consumes and the sheet stores. `abilities` is the final scores
 * (the sheet's single truth); `baseAbilities` are the method-produced pre-grant scores; the
 * player's placement of choice grants (2024 background sets, feat picks) is `abilityPicks`.
 */
export interface CharacterBuild {
  readonly name?: string;
  readonly abilityMethod?: 'standard' | 'pointBuy' | 'roll' | 'manual';
  readonly abilities?: AbilityScores;
  readonly baseAbilities?: AbilityScores;
  /** Grants the player placed by hand (weighted/counted choices): {ability, amount} + the level it was taken at. */
  readonly abilityPicks?: readonly { ability: string; amount: number; level?: number }[];
  readonly speciesUid?: string | null;
  readonly backgroundUid?: string | null;
  readonly classes: readonly BuildClassEntry[];
  /** Proficient skill names. */
  readonly skills?: readonly string[];
  /** Expertise (C-4: usually by hand; when typed it is validated) and half-proficiency picks. */
  readonly expertise?: readonly string[];
  readonly halfProficiency?: readonly string[];
  readonly tools?: readonly string[];
  readonly languages?: readonly string[];
  readonly feats?: readonly BuildFeatEntry[];
  readonly spells?: BuildSpells;
  readonly equipment?: readonly BuildEquipmentEntry[];
  readonly equipmentChoice?: BuildEquipmentChoice;
  readonly hpMethod?: readonly BuildHpChoice[];
  /** Tier B choose-by-hand entries, kept as visible warnings. */
  readonly byHand?: readonly { key: string; note?: string }[];
}

// endregion

// region derived (the computed snapshot) and the sheet

/** The spellcasting values of one class entry of the build. */
/**
 * The per-class numeric casting progression (the engine's number-world view of one class entry).
 * The sheet's `spellcasting.classes` carries these counts beside the display strings.
 */
export interface DerivedSpellcasting {
  readonly classUid: string;
  readonly ability: string | null;
  readonly saveDC: number | null;
  readonly attackBonus: number | null;
  readonly cantrips: number | null;
  readonly prepared: number | null;
  readonly known: number | null;
  /** Wizard-style fixed known count (the spellbook), cumulative to the class level. */
  readonly knownFixed: number | null;
  /** When the prepared/known list may change: `restLong` or at `level`-up (C-12). */
  readonly preparedChange: 'restLong' | 'level' | null;
  readonly slots: readonly number[] | null;
  readonly pact: { readonly slots: number; readonly slotLevel: number } | null;
}

/**
 * One casting class's display stat box (§6 SC-1): the strings the sheet's consumers print, beside
 * the class's numeric counts. `saveDC`/`attackBonus` are DISPLAY STRINGS at these keys (the PDF
 * view reads them as strings); the numeric progressions stay the engine's internal values.
 */
export interface DerivedCastingClass {
  readonly classUid: string;
  /** The class's display name (e.g. 'Wizard'). */
  readonly name: string;
  /** The casting ability key (e.g. 'int'); the consumers upper-case it for the label. */
  readonly ability: string | null;
  /** The casting ability modifier as printed (e.g. '+3'); blank fields print blank. */
  readonly abilityMod: string;
  /** The save DC as printed (e.g. '13'). */
  readonly saveDC: string;
  /** The spell attack bonus as printed (e.g. '+5'). */
  readonly attackBonus: string;
  readonly cantrips: number | null;
  readonly prepared: number | null;
  /** The class's own prepared list after the migration read (1.6.3, D41): the uids `build.spells`
   *  stores for this class — from `preparedByClass`, or inherited from the legacy flat list. */
  readonly preparedUids: readonly string[];
  readonly known: number | null;
  /** Wizard-style fixed known count (the spellbook), cumulative to the class level. */
  readonly knownFixed: number | null;
  /** When the prepared/known list may change: `restLong` or at `level`-up (C-12). */
  readonly preparedChange: 'restLong' | 'level' | null;
  /** 1.6.3 (C8.5, D45): the surveyed cantrip-replacement marker of this class — null when the ruleset
   * does not model the rule or the class carries no surveyed feature. The tracking band's long-rest
   * offer reads it tolerantly (stored snapshots may predate the key). */
  readonly cantripSwap: CantripSwapInfo | null;
  readonly slots: readonly number[] | null;
  readonly pact: { readonly slots: number; readonly slotLevel: number } | null;
}

/** One per-class spell list, grouped by spell level with the spells' display names (§6 SL-2). */
export interface DerivedSpellList {
  /** The block heading (the class display name, or 'Granted spells' for a feat/species grant). */
  readonly heading: string;
  /** The change-timing label (C0.3 §7.2), when the class's model says one. */
  readonly changeTiming?: string;
  /** Only levels that have spells; 'Cantrips', then '1st'…'9th'. */
  readonly levels: readonly { readonly label: string; readonly spells: readonly { readonly name: string }[] }[];
}

/** The spellcasting block the consumers read (§6): stat boxes, the slot pool, the pact, the lists. */
export interface DerivedSpellcastingView {
  /** Per-class stat boxes, in the build's class order (up to three print on page 3). */
  readonly classes: readonly DerivedCastingClass[];
  /** The combined slot pool, index 0 = 1st level (§7.1; mirrors the top-level `slots`). */
  readonly slots: readonly number[];
  /** True when more than one casting class shares the pool. */
  readonly multiclass: boolean;
  /** The pact-magic pool, separate from `slots`; `level` is the slot level, `recovery` the label. */
  readonly pact: { readonly slots: number; readonly level: number; readonly recovery: string } | null;
  /** Casting stats of a feat/species grant (the GRANTED SPELLS origin line); null when none. */
  readonly granted: { readonly name: string; readonly ability: string; readonly abilityMod: string; readonly saveDC: string; readonly attackBonus: string } | null;
  /** The spell lists with spell names resolved from the chosen uids. */
  readonly lists: readonly DerivedSpellList[];
}

/** One attack line of the attacks box (§4.3 AT-1): name, bonus, damage and notes as printed. */
export interface DerivedAttack {
  readonly name: string;
  /** The attack bonus as printed (e.g. '+5'). */
  readonly bonus: string;
  /** The damage line as printed (e.g. '2d6+3 slashing'); the ability modifier applied to the dice. */
  readonly damage: string;
  /** The weapon's properties, printed as a short note (e.g. 'heavy, two-handed'). */
  readonly notes: string;
}

/** A feature granted to the character (name + source uid; no rules text). */
export interface DerivedFeature {
  readonly name: string;
  readonly sourceUid: string | null;
  readonly level: number;
  readonly classUid: string | null;
}

/** An always-provided/known/innate spell grant (names only; chosen lists are the build's spells). */
export interface DerivedGrantedSpell {
  readonly name: string;
  readonly from: 'class' | 'subclass' | 'species' | 'feat';
  readonly kind: 'known' | 'prepared' | 'innate';
}

/**
 * The computed snapshot: every number is derived, never typed (docs/design/character-rules.md §13).
 * Null/absent means "not derivable from this build" — an honest gap, not a default. The display
 * fields (names, attack lines, spell lists) are the sheet's canonical view of the character — the
 * payload the PDF view (C5.2) and the sheet UI read; they carry short entity names, never rules text.
 */
export interface DerivedSheet {
  readonly level: number;
  readonly proficiencyBonus: number | null;
  readonly hpMax: number | null;
  readonly ac: number | null;
  readonly speed: number | null;
  readonly darkvision: number | null;
  readonly size: readonly string[];
  readonly initiativeBonus: number | null;
  readonly passivePerception: number | null;
  /** The three passive scores (perception/investigation/insight) the identity boxes print. */
  readonly passives: { readonly perception: number | null; readonly investigation: number | null; readonly insight: number | null };
  readonly abilities: AbilityScores;
  /** Save totals by ability code (all six, proficient or not). */
  readonly saves: Readonly<Record<string, number>>;
  /** Which saves are proficient (the marker the consumers print). */
  readonly saveProficiency: Readonly<Partial<Record<AbilityKey, boolean>>>;
  /** Skill totals by skill name (chosen, expertise, half and Perception at minimum). */
  readonly skills: Readonly<Record<string, number>>;
  /** Spell slots by spell level (index 0 = 1st); pact slots are separate. */
  readonly slots: readonly number[];
  readonly pact: { readonly slots: number; readonly slotLevel: number } | null;
  /** The spellcasting block the consumers read: stat boxes, slots, the pact, the named lists. */
  readonly spellcasting: DerivedSpellcastingView;
  /** The hit dice as printed (e.g. '1d10', or '1d10 + 1d8' multiclass). */
  readonly hitDice: string;
  readonly features: readonly DerivedFeature[];
  readonly grantedSpells: readonly DerivedGrantedSpell[];
  /** The build's equipment choices with names resolved from the item uids where possible. */
  readonly equipment: readonly BuildEquipmentEntry[];
  /** The identity display names, resolved from the build's uids through the content. */
  readonly speciesName: string | null;
  readonly backgroundName: string | null;
  /** One display line per build class, in build order: 'Fighter' / 'Fighter' + subclass 'Champion'. */
  readonly classDisplays: readonly { readonly name: string; readonly subclass: string }[];
  /** The attack lines of the build's weapon choices (name, bonus, damage, notes — as printed). */
  readonly attacks: readonly DerivedAttack[];
  /** Armour and weapon proficiency display names (first class + species + background + multiclass). */
  readonly armorProficiencies: readonly string[];
  readonly weaponProficiencies: readonly string[];
  /** The species's trait names (names only — the effects are the C-5 "by hand" marker). */
  readonly speciesTraits: readonly string[];
  /** The origin feat (the level-1 category-O feat) with its origin's name; null when none. */
  readonly originFeat: { readonly name: string; readonly source: string } | null;
  /** The 2024 background's placed ability increases as printed (e.g. '+2 Int, +1 Con'); null outside 2024. */
  readonly backgroundAbilityIncreases: string | null;
  /** The by-hand keys (C0.3): which printed values involve a choice the engine does not compute. */
  readonly byHand: readonly string[];
  readonly languages: readonly string[];
  readonly tools: readonly string[];
  readonly warnings: readonly SheetWarning[];
}

/** One level-up log entry (C4.2's undo reads this): level, class, the choices made, the HP result. */
export interface LevelUpLogEntry {
  readonly level: number;
  readonly classUid: string;
  readonly hp: number | null;
  readonly method?: 'average' | 'roll' | 'manual';
  readonly choices?: Readonly<Record<string, unknown>>;
  /** Stamped by the server on the latest entry at write time: the page revision of that level-up (C4.2's
   * undo asks for it; the engine never sets it). */
  readonly revision?: number;
}

/** The sheet C1.3 produces and consumes: the build, the derived snapshot, the level-up log. */
export interface CharacterSheet {
  readonly build: CharacterBuild;
  readonly derived: DerivedSheet;
  readonly levelUpLog: readonly LevelUpLogEntry[];
}

// endregion

// region level-up plan and choices

/** The HP choice a level-up requires (§5/§12: roll / average / manual, the minimum-1 roll rule). */
export interface LevelUpHpChoice {
  readonly method: 'average' | 'roll' | 'manual';
  /** The die result for `roll`; the full gain for `manual`. */
  readonly value?: number;
}

/** The choices one level-up needs: everything `planLevelUp` listed, answered. */
export interface LevelUpChoices {
  readonly classUid: string;
  readonly hp?: LevelUpHpChoice;
  readonly subclassUid?: string;
  /** 2024: the feat taken at this level (an ASI level grants a feat; 19 an epic boon). */
  readonly feat?: { uid?: string; name?: string; scores?: readonly { ability: string; amount: number }[] };
  /** 2014: the ASI score picks, or the level-4 general pick under the optional variant. */
  readonly asi?: readonly { ability: string; amount: number }[];
  readonly cantrips?: readonly string[];
  /** The cantrip replacement (1.6.3, D42 as amended by D45–D47): one uid, the cantrip being replaced —
   * applied together with the `cantrips` adds; the engine gates it on the plan's offer (the surveyed
   * TCE optional feature's trigger at this class level) and warns (D11) when the removed uid is not in
   * the current cantrips list. */
  readonly spellsCantripsRemove?: readonly string[];
  readonly spellsKnown?: readonly string[];
  /** The "Replace one" swap (1.6.2, D39/C7.6): one uid, the known spell being replaced — applied together
   * with the `spellsKnown` adds; the engine gates it on the plan's offer and warns (D11) when the removed
   * uid is not in the current known list. */
  readonly spellsKnownRemove?: readonly string[];
  readonly spellsPrepared?: readonly string[];
  /** The WHOLESALE prepared list for a level-locked caster (C0.3 §7.2 `preparedSpellsChange: level`): the wizard's
   *  spell step edits the list in place (add and remove); the merge-style `spellsPrepared` stays for restLong casters. */
  readonly spellsPreparedSet?: readonly string[];
  readonly invocations?: readonly string[];
  readonly pact?: string;
  readonly fightingStyle?: string;
}

/** What the new class level grants and which choices it requires (the wizard cannot skip a step). */
export interface LevelUpPlan {
  /** Technical problems with the input (the sheet or the class uid); the plan is unusable then. */
  readonly errors: readonly BuildError[];
  /** Rule-level findings: unmet multiclass prerequisites, markers carried from the readers. */
  readonly warnings: readonly SheetWarning[];
  /** The new total character level (0 when the input was malformed). */
  readonly level: number;
  readonly classUid: string | null;
  /** The class's level after this level-up. */
  readonly classLevel: number;
  readonly isNewClass: boolean;
  readonly hitDieFaces: number | null;
  /** Always required (§12 step 2). */
  readonly hpMethodRequired: true;
  /** The class features this level grants (with their C-8 offers and by-hand markers). */
  readonly features: readonly {
    name: string;
    sourceUid: string | null;
    level: number;
    byHand: boolean;
    offers: readonly { featureTypes: readonly string[]; options: readonly UidRef[] }[];
  }[];
  readonly subclassChoice: { readonly required: boolean; readonly options: readonly UidRef[] };
  /** 2014 ASI levels: the +2/+1+1 pick, or a feat under the optional variant. */
  readonly asiChoice: boolean;
  /** 2024: the feat this level grants (general at ASI levels, epic boon at the ruleset's level). */
  readonly featChoice: { readonly required: boolean; readonly categories: readonly string[] } | null;
  /** The spellcasting steps this level needs (counts are the values after the level-up). */
  readonly spellChoice: {
    readonly classUid: string | null;
    readonly cantrips: number | null;
    readonly known: number | null;
    readonly prepared: number | null;
    readonly knownFixed: number | null;
    readonly newSlots: readonly number[] | null;
    readonly pact: { readonly slots: number; readonly slotLevel: number } | null;
    /** The pact table's invocation allowance at the new class level (a Warlock's count-driven step). */
    readonly invocations: number | null;
    readonly timing: 'restLong' | 'level' | null;
    /** The class's spell list (names and levels only, uids the wizard picks with) — campaign-visible through the caller's content. */
    readonly list: readonly { uid: string; name: string; level: number }[];
    /** True for a level-locked prepared list: the wizard's spell step sends the WHOLE new list (`spellsPreparedSet`). */
    readonly preparedSet: boolean;
    /** True when the "Replace one" swap sub-step is offered (1.6.2, D39/C7.6, widened 1.6.3 D47): a
     * known-progression caster whose known count grows, OR the surveyed Versatility feature's
     * known/pact-swap alternative at its triggering level, under a ruleset that allows the swap —
     * the wizard sends `spellsKnownRemove`. */
    readonly knownReplace: boolean;
    /** True when the cantrip replacement is offered (1.6.3, D42 as amended by D45–D47): the class data
     * marks a surveyed TCE optional feature whose trigger fires at this class level, under a ruleset
     * that models the rule — the wizard sends `spellsCantripsRemove`. The Wizard's long-rest trigger
     * (D45) is never offered here — it is a rest write path. */
    readonly cantripReplace: boolean;
    /** D47: the offered feature's "one of the following" also lists a known/pact-spell swap
     * (Bardic/Sorcerous/Eldritch Versatility) — the wizard presents the two swaps as one choice. */
    readonly cantripReplaceKnownAlternative: boolean;
    /** The surveyed feature's name (honest provenance for the D46 optional-feature wording), null when
     * no cantrip replacement is offered. */
    readonly cantripReplaceFeature: string | null;
    /** D46: whether the offered feature is an optional add-on whose taken-state the build does not
     * record — false for the Artificer's core Spellcasting, so the wizard's wording stays factual. */
    readonly cantripReplaceOptional: boolean;
  };
  /** Multiclass entry: the prerequisite check result and the proficiencies-gained preview. */
  readonly multiclass: {
    readonly required: boolean;
    readonly met: boolean | null;
    readonly requirements: readonly { ability: string; score: number }[];
    readonly primaryAbilities: readonly string[];
    readonly proficienciesGained: ProficiencyGrants | null;
  } | null;
  readonly markers: readonly Marker[];
}

// endregion

/** The shared inputs of the engine: the ruleset decides every edition difference, the content is already loaded. */
export interface EngineContext {
  readonly ruleset: Ruleset;
  readonly content: CharacterContent;
}

export { isAbility };
export type { MarkerCode, Marker };
