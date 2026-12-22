/**
 * Character build rules for both editions: the derived numbers of the sheet (ability modifiers,
 * proficiency bonus, saves, skills, passive scores, initiative, hit points, spellcasting) and the
 * per-edition constants of the rules spec (docs/design/character-rules.md). Pure functions; invalid
 * input returns null, never throws.
 */

export type CreationStepId =
  | 'species'
  | 'class'
  | 'background'
  | 'equipment'
  | 'languages'
  | 'abilities'
  | 'spells'
  | 'alignment'
  | 'details';

export type SkillProficiency = 'none' | 'half' | 'proficient' | 'expertise';

export type HpMethod = 'average' | 'rolled' | 'manual';

export type CasterProgression = 'full' | 'half' | 'third' | 'pact' | 'none';

/** 2014 prepared-spell formulas: class level (Cleric/Druid/Wizard) or half the class level (Paladin). */
export type PreparedFormula = 'level' | 'halfLevel';

export interface HpLevelEntry {
  /** Hit-die faces of the class taken at this level. */
  faces: number;
  /** Method chosen for this level; the first level always takes the maximum die. */
  method: HpMethod;
  /** Die result for `rolled`; full gain for `manual`. */
  value?: number;
}

export interface MulticlassCasterEntry {
  levels: number;
  progression: CasterProgression;
}

export interface PactTableRow {
  slots: number;
  slotLevel: number;
}

/** The trackable class resources of the rest rules (C3.4), bounded by the owner's decision D23. */
export const RESOURCE_KEYS = ['rage', 'ki', 'sorcery', 'inspiration', 'channelDivinity'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];

/** What a short rest recovers of a resource: nothing, one use, or all spent uses. A long rest always recovers all. */
export type RestRecovery = 'none' | 'single' | 'all';

/**
 * One trackable class resource (C3.4). The association with a class is data-driven, never a class-name
 * comparison: a `column` maximum exists on the classes whose class table carries that column; a `feature`
 * maximum exists on the classes whose classFeatures reference that feature name. The book text behind each
 * rule is quoted on the ruleset's table below.
 */
export interface ClassResourceRule {
  readonly key: ResourceKey;
  /** The display label ('Ki Points' on 2014, 'Focus Points' on 2024). */
  readonly label: string;
  /** Short-rest recovery; a long rest always recovers all spent uses. */
  readonly short: RestRecovery;
  /** The short recovery becomes 'all' at this class level (Font of Inspiration, level 5 in both rulesets). */
  readonly shortAllFromLevel?: number;
  /** Where the per-class-level maximum comes from. */
  readonly max:
    | { readonly column: string }
    | { readonly feature: string; readonly chaMod: true }
    | { readonly feature: string; readonly byClass: Readonly<Record<string, readonly (number | null)[]>> };
}

export interface CharacterRules {
  /** Creation step order (the builder stepper follows it). */
  readonly creationSteps: readonly CreationStepId[];
  readonly standardArray: readonly number[];
  /** Point-buy budget, score range and per-score cost. */
  readonly pointBuy: { budget: number; min: number; max: number; costs: Readonly<Record<number, number>> };
  /** Ability score cap of the score methods. */
  readonly scoreCap: number;
  /** Where the multiclass prerequisite score comes from: the 2014 class data or the 2024 primary abilities. */
  readonly multiclassPrerequisites: 'classRequirements' | 'primaryAbilities';
  /** Score required by the 2024 primary-ability rule; null when the class data carries it. */
  readonly multiclassPrerequisiteScore: number | null;
  /** Spell-list change timing assumed for classes whose data carries none (2014). */
  readonly defaultPreparedChange: 'restLong' | 'level' | null;
  /** Whether a known-progression caster may replace one known spell when the known count grows on a level-up
   * (1.6.2, D39/C7.6): 2014 yes (Bard/Sorcerer/Ranger/Warlock), 2024 no (level-locked lists grow only). */
  readonly knownSpellSwapAtLevel: boolean;
  /** Whether the surveyed 2014 TCE optional features' cantrip replacement is modelled (1.6.3, D42 as
   * amended by D45–D47): 2014 yes, 2024 no. The class-data marker (`ClassOptions.cantripSwap`) scopes
   * the class, the trigger (ASI levels / every level / a long rest) and the D47 alternatives; this
   * flag is the edition rule's home, never an edition string elsewhere. */
  readonly cantripSwapAtLevel: boolean;
  /** Highest exhaustion level of the ruleset's exhaustion model. */
  readonly exhaustionCap: number;

  abilityModifier(score: number): number | null;
  proficiencyBonus(totalLevel: number): number | null;
  saveTotal(abilityMod: number, proficient: boolean, totalLevel: number): number | null;
  skillTotal(abilityMod: number, proficiency: SkillProficiency, totalLevel: number): number | null;
  passiveScore(checkTotal: number): number | null;
  initiative(dexMod: number): number | null;
  spellSaveDC(castingMod: number, totalLevel: number): number | null;
  spellAttackBonus(castingMod: number, totalLevel: number): number | null;
  maxHitPoints(levels: readonly HpLevelEntry[], conMod: number): number | null;
  classSpellSlots(table: readonly (readonly number[])[], classLevel: number): number[] | null;
  multiclassCasterLevel(classes: readonly MulticlassCasterEntry[]): number | null;
  multiclassSpellSlots(casterLevel: number): readonly number[] | null;
  pactMagic(table: readonly PactTableRow[], classLevel: number): { slots: number; slotLevel: number } | null;
  preparedSpells(progression: readonly number[], classLevel: number): number | null;
  preparedSpellsByFormula(formula: PreparedFormula, classLevel: number, castingMod: number): number | null;
  /** The rest resources (C3.4): what a short rest recovers per resource; a long rest always recovers all spent uses. */
  readonly resources: readonly ClassResourceRule[];
  /** Hit-dice recovery of a long rest: 2014 'half' (up to half of the total, minimum 1), 2024 'all' (all spent dice). */
  readonly longRestHitDice: 'half' | 'all';
  /** Whether pact-magic spell slots recover on a short rest (both rulesets: yes, the warlock's Pact Magic). */
  readonly shortRestPactSlots: boolean;
}

/** Highest exhaustion level per exhaustion model (`RulesetFeatures.exhaustionModel`). */
export const EXHAUSTION_CAPS: Readonly<Record<'levels6' | 'd20Penalty', number>> = { levels6: 6, d20Penalty: 10 };

const STANDARD_ARRAY: readonly number[] = [15, 14, 13, 12, 10, 8];
const POINT_BUY_COSTS: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

/** Combined-caster-level spell slots; the same table in both editions, half/third rounding differs. */
const MULTICLASS_SLOTS: readonly (readonly number[])[] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

const SKILL_BONUS: Record<SkillProficiency, (pb: number) => number> = {
  none: () => 0,
  half: (pb) => Math.floor(pb / 2),
  proficient: (pb) => pb,
  expertise: (pb) => pb * 2,
};

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const inRange = (v: number, min: number, max: number) => v >= min && v <= max;
const isMod = (v: unknown): v is number => isInt(v) && inRange(v, -5, 15);

const abilityModifier = (score: number): number | null =>
  isInt(score) && inRange(score, 1, 30) ? Math.floor((score - 10) / 2) : null;

const proficiencyBonus = (totalLevel: number): number | null =>
  isInt(totalLevel) && inRange(totalLevel, 1, 20) ? 2 + Math.floor((totalLevel - 1) / 4) : null;

const saveTotal = (abilityMod: number, proficient: boolean, totalLevel: number): number | null => {
  const pb = proficiencyBonus(totalLevel);
  if (pb === null || !isMod(abilityMod)) return null;
  return abilityMod + (proficient ? pb : 0);
};

const skillTotal = (abilityMod: number, proficiency: SkillProficiency, totalLevel: number): number | null => {
  const pb = proficiencyBonus(totalLevel);
  const bonus = SKILL_BONUS[proficiency];
  if (pb === null || !isMod(abilityMod) || !bonus) return null;
  return abilityMod + bonus(pb);
};

const passiveScore = (checkTotal: number): number | null =>
  isInt(checkTotal) && inRange(checkTotal, -20, 40) ? 10 + checkTotal : null;

const initiative = (dexMod: number): number | null => (isMod(dexMod) ? dexMod : null);

const spellSaveDC = (castingMod: number, totalLevel: number): number | null => {
  const pb = proficiencyBonus(totalLevel);
  if (pb === null || !isMod(castingMod)) return null;
  return 8 + pb + castingMod;
};

const spellAttackBonus = (castingMod: number, totalLevel: number): number | null => {
  const pb = proficiencyBonus(totalLevel);
  if (pb === null || !isMod(castingMod)) return null;
  return pb + castingMod;
};

/** Later levels add Con to the method's result; the rolled path has a per-level minimum of 1, the average path is unclamped. */
const maxHitPoints = (levels: readonly HpLevelEntry[], conMod: number): number | null => {
  if (!Array.isArray(levels) || levels.length === 0 || levels.length > 20 || !isMod(conMod)) return null;
  let hp = 0;
  for (let i = 0; i < levels.length; i++) {
    const entry = levels[i]!;
    if (!entry || !isInt(entry.faces) || !inRange(entry.faces, 2, 20)) return null;
    if (i === 0) {
      hp += entry.faces + conMod;
    } else if (entry.method === 'average') {
      hp += Math.floor(entry.faces / 2) + 1 + conMod;
    } else if (entry.method === 'rolled') {
      if (!isInt(entry.value) || !inRange(entry.value, 1, entry.faces)) return null;
      hp += Math.max(1, entry.value + conMod);
    } else if (entry.method === 'manual') {
      if (!isInt(entry.value) || !inRange(entry.value, 1, entry.faces + 5)) return null;
      hp += entry.value;
    } else {
      return null;
    }
  }
  return hp;
};

const classSpellSlots = (table: readonly (readonly number[])[], classLevel: number): number[] | null => {
  if (!Array.isArray(table) || !isInt(classLevel) || !inRange(classLevel, 1, 20)) return null;
  const row = table[classLevel - 1];
  if (!Array.isArray(row) || !row.every((n) => isInt(n) && n >= 0)) return null;
  return [...row];
};

const multiclassSpellSlots = (casterLevel: number): readonly number[] | null => {
  if (casterLevel === 0) return [];
  return isInt(casterLevel) && inRange(casterLevel, 1, 20) ? (MULTICLASS_SLOTS[casterLevel - 1] ?? null) : null;
};

const pactMagic = (table: readonly PactTableRow[], classLevel: number): { slots: number; slotLevel: number } | null => {
  if (!Array.isArray(table) || !isInt(classLevel) || !inRange(classLevel, 1, 20)) return null;
  const row = table[classLevel - 1];
  if (!row || !isInt(row.slots) || !inRange(row.slots, 0, 12) || !isInt(row.slotLevel) || !inRange(row.slotLevel, 1, 9)) return null;
  return { slots: row.slots, slotLevel: row.slotLevel };
};

const preparedSpells = (progression: readonly number[], classLevel: number): number | null => {
  if (!Array.isArray(progression) || !isInt(classLevel) || !inRange(classLevel, 1, 20)) return null;
  const count = progression[classLevel - 1];
  if (!isInt(count) || count < 0) return null;
  return count;
};

const preparedSpellsByFormula = (formula: PreparedFormula, classLevel: number, castingMod: number): number | null => {
  if (!isInt(classLevel) || !inRange(classLevel, 1, 20) || !isMod(castingMod)) return null;
  const base = formula === 'level' ? classLevel : formula === 'halfLevel' ? Math.floor(classLevel / 2) : null;
  if (base === null) return null;
  return Math.max(0, base + castingMod);
};

const makeMulticlassCasterLevel =
  (roundHalf: (levels: number) => number) =>
  (classes: readonly MulticlassCasterEntry[]): number | null => {
    if (!Array.isArray(classes) || classes.length === 0 || classes.length > 20) return null;
    let total = 0;
    for (const entry of classes) {
      if (!entry || !isInt(entry.levels) || !inRange(entry.levels, 1, 20)) return null;
      if (entry.progression === 'full') total += entry.levels;
      else if (entry.progression === 'half') total += roundHalf(entry.levels);
      else if (entry.progression === 'third') total += Math.floor(entry.levels / 3);
      else if (entry.progression !== 'pact' && entry.progression !== 'none') return null;
    }
    return total;
  };

// region 2014 (PHB)

/**
 * The 2014 rest resources (C3.4), from the PHB text as carried by the class data:
 * - Rage: uses from the barbarian table's Rages column; recovered on a long rest only (level 20 'Unlimited'
 *   is not tracked — a null cell).
 * - Ki: PHB Ki — "it is unavailable until you finish a short or long rest, at the end of which you draw all
 *   of your expended ki back into yourself"; maximum from the monk table's Ki Points column.
 * - Sorcery Points: PHB — "You regain all spent sorcery points when you finish a long rest" (the level-20
 *   Sorcerous Restoration short-rest trick is outside the bounded list); maximum from the table column.
 * - Bardic Inspiration: PHB "Number of Uses" — Charisma modifier (minimum once) per long rest; Font of
 *   Inspiration (bard level 5) — "you regain all of your expended uses … when you finish a short or long rest".
 * - Channel Divinity: PHB cleric — "When you finish a short or long rest, you regain your expended uses",
 *   once at levels 2–5, twice from 6, three times from 18; PHB paladin — "You must then finish a short or
 *   long rest to use your Channel Divinity again", one use from level 3. The 2014 class tables carry no
 *   Channel Divinity column, so the maxima are the per-class tables below, keyed by the feature ref's class
 *   name (null = not yet gained).
 */
const CLASSIC_REST_RESOURCES: readonly ClassResourceRule[] = [
  { key: 'rage', label: 'Rage', short: 'none', max: { column: 'Rages' } },
  { key: 'ki', label: 'Ki Points', short: 'all', max: { column: 'Ki Points' } },
  { key: 'sorcery', label: 'Sorcery Points', short: 'none', max: { column: 'Sorcery Points' } },
  { key: 'inspiration', label: 'Bardic Inspiration', short: 'none', shortAllFromLevel: 5, max: { feature: 'Bardic Inspiration', chaMod: true } },
  {
    key: 'channelDivinity',
    label: 'Channel Divinity',
    short: 'all',
    max: {
      feature: 'Channel Divinity',
      byClass: {
        cleric: [null, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3],
        paladin: [null, null, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      },
    },
  },
];

export const classicCharacterRules: CharacterRules = {
  // 1.6.2 (D36): the Spells step follows the scores step — the 2014 prepared formula needs the casting modifier.
  creationSteps: ['species', 'class', 'abilities', 'spells', 'background', 'equipment', 'alignment', 'details'],
  standardArray: STANDARD_ARRAY,
  pointBuy: { budget: 27, min: 8, max: 15, costs: POINT_BUY_COSTS },
  scoreCap: 20,
  multiclassPrerequisites: 'classRequirements',
  multiclassPrerequisiteScore: null,
  defaultPreparedChange: 'restLong',
  // PHB class spellcasting sections: a known caster may replace one known spell on a level-up.
  knownSpellSwapAtLevel: true,
  // 1.6.3 (D42): the surveyed TCE optional features' cantrip replacement is a 2014 rule.
  cantripSwapAtLevel: true,
  exhaustionCap: EXHAUSTION_CAPS.levels6,
  abilityModifier,
  proficiencyBonus,
  saveTotal,
  skillTotal,
  passiveScore,
  initiative,
  spellSaveDC,
  spellAttackBonus,
  maxHitPoints,
  classSpellSlots,
  multiclassCasterLevel: makeMulticlassCasterLevel((levels) => Math.floor(levels / 2)),
  multiclassSpellSlots,
  pactMagic,
  preparedSpells,
  preparedSpellsByFormula,
  resources: CLASSIC_REST_RESOURCES,
  // PHB Long Rest: "regains spent Hit Dice, up to a number of dice equal to half of the character's total
  // number of them. You regain at least 1 Hit Die"; PHB Pact Magic: slots return on a short or long rest.
  longRestHitDice: 'half',
  shortRestPactSlots: true,
};

// endregion

// region 2024 (XPHB)

/**
 * The 2024 rest resources (C3.4), from the XPHB text as carried by the class data:
 * - Rage: XPHB — "You regain one expended use when you finish a Short Rest, and you regain all expended
 *   uses when you finish a Long Rest"; maximum from the barbarian table's Rages column.
 * - Focus Points: XPHB Monk's Focus — "unavailable until you finish a Short Rest or Long Rest, at the end of
 *   which you regain all your expended points"; maximum from the monk table's Focus Points column.
 * - Sorcery Points: XPHB Font of Magic — regained on a long rest (the Sorcerous Restoration short-rest
 *   capstone is outside the bounded list); maximum from the table column.
 * - Bardic Inspiration: XPHB "Number of Uses" — Charisma modifier (minimum once) per long rest, as 2014;
 *   Font of Inspiration (level 5) upgrades to short or long rest.
 * - Channel Divinity: XPHB cleric and paladin — "You regain one of its expended uses when you finish a Short
 *   Rest, and you regain all expended uses when you finish a Long Rest"; the 2024 class tables carry a
 *   Channel Divinity column, so the maximum comes from the data.
 */
const MODERN_REST_RESOURCES: readonly ClassResourceRule[] = [
  { key: 'rage', label: 'Rage', short: 'single', max: { column: 'Rages' } },
  { key: 'ki', label: 'Focus Points', short: 'all', max: { column: 'Focus Points' } },
  { key: 'sorcery', label: 'Sorcery Points', short: 'none', max: { column: 'Sorcery Points' } },
  { key: 'inspiration', label: 'Bardic Inspiration', short: 'none', shortAllFromLevel: 5, max: { feature: 'Bardic Inspiration', chaMod: true } },
  { key: 'channelDivinity', label: 'Channel Divinity', short: 'single', max: { column: 'Channel Divinity' } },
];

export const modernCharacterRules: CharacterRules = {
  // 1.6.2 (D36): the Spells step follows the scores step, as in 2014.
  creationSteps: ['class', 'background', 'equipment', 'species', 'languages', 'abilities', 'spells', 'alignment', 'details'],
  standardArray: STANDARD_ARRAY,
  pointBuy: { budget: 27, min: 8, max: 15, costs: POINT_BUY_COSTS },
  scoreCap: 20,
  multiclassPrerequisites: 'primaryAbilities',
  multiclassPrerequisiteScore: 13,
  defaultPreparedChange: null,
  // XPHB: the level-locked lists grow on a level-up; no replace-one swap (D39 scopes the swap to 2014).
  knownSpellSwapAtLevel: false,
  // XPHB has no TCE optional-feature cantrip replacement (D42 scopes the rule to 2014).
  cantripSwapAtLevel: false,
  exhaustionCap: EXHAUSTION_CAPS.d20Penalty,
  abilityModifier,
  proficiencyBonus,
  saveTotal,
  skillTotal,
  passiveScore,
  initiative,
  spellSaveDC,
  spellAttackBonus,
  maxHitPoints,
  classSpellSlots,
  multiclassCasterLevel: makeMulticlassCasterLevel((levels) => Math.ceil(levels / 2)),
  multiclassSpellSlots,
  pactMagic,
  preparedSpells,
  preparedSpellsByFormula,
  resources: MODERN_REST_RESOURCES,
  // XPHB Long Rest "Regain All HP": "You regain all lost Hit Points and all spent Hit Point Dice"; XPHB Pact
  // Magic slots return on a short or long rest, as 2014.
  longRestHitDice: 'all',
  shortRestPactSlots: true,
};

// endregion
