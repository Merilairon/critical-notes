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

export const classicCharacterRules: CharacterRules = {
  creationSteps: ['species', 'class', 'abilities', 'background', 'equipment', 'alignment', 'details'],
  standardArray: STANDARD_ARRAY,
  pointBuy: { budget: 27, min: 8, max: 15, costs: POINT_BUY_COSTS },
  scoreCap: 20,
  multiclassPrerequisites: 'classRequirements',
  multiclassPrerequisiteScore: null,
  defaultPreparedChange: 'restLong',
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
};

// endregion

// region 2024 (XPHB)

export const modernCharacterRules: CharacterRules = {
  creationSteps: ['class', 'background', 'equipment', 'species', 'languages', 'abilities', 'alignment', 'details'],
  standardArray: STANDARD_ARRAY,
  pointBuy: { budget: 27, min: 8, max: 15, costs: POINT_BUY_COSTS },
  scoreCap: 20,
  multiclassPrerequisites: 'primaryAbilities',
  multiclassPrerequisiteScore: 13,
  defaultPreparedChange: null,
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
};

// endregion
