import { describe, expect, it } from 'vitest';
import type { CharacterRules, HpLevelEntry, PactTableRow, SkillProficiency } from '../src/ruleset/character';
import { EXHAUSTION_CAPS, RULESET_2014, RULESET_2024 } from '../src/ruleset/index';

const classic = RULESET_2014.character;
const modern = RULESET_2024.character;
const both: [string, CharacterRules][] = [
  ['2014', classic],
  ['2024', modern],
];

const PROFICIENCY_BONUS = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6];

/** Full-caster slot table (also the multiclass table; rows 1, 3, 5, 8, 10, 20 match the rules spec). */
const FULL_CASTER_SLOTS: (readonly number[])[] = [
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

const PACT_TABLE: PactTableRow[] = [
  { slots: 1, slotLevel: 1 },
  { slots: 2, slotLevel: 1 },
  { slots: 2, slotLevel: 2 },
  { slots: 2, slotLevel: 2 },
  { slots: 2, slotLevel: 3 },
  { slots: 2, slotLevel: 3 },
  { slots: 2, slotLevel: 4 },
  { slots: 2, slotLevel: 4 },
  { slots: 2, slotLevel: 5 },
  { slots: 2, slotLevel: 5 },
  { slots: 3, slotLevel: 5 },
  { slots: 3, slotLevel: 5 },
  { slots: 3, slotLevel: 5 },
  { slots: 3, slotLevel: 5 },
  { slots: 3, slotLevel: 5 },
  { slots: 3, slotLevel: 5 },
  { slots: 4, slotLevel: 5 },
  { slots: 4, slotLevel: 5 },
  { slots: 4, slotLevel: 5 },
  { slots: 4, slotLevel: 5 },
];

const averageLevels = (faces: number, count: number): HpLevelEntry[] =>
  Array.from({ length: count }, () => ({ faces, method: 'average' as const }));

describe('ability modifier and proficiency bonus', () => {
  it.each(both)('%s: modifier for scores 1 to 30', (_edition, r) => {
    for (let score = 1; score <= 30; score++) expect(r.abilityModifier(score)).toBe(Math.floor((score - 10) / 2));
    expect(r.abilityModifier(10)).toBe(0);
    expect(r.abilityModifier(20)).toBe(5);
  });

  it.each(both)('%s: proficiency bonus for levels 1 to 20', (_edition, r) => {
    for (let level = 1; level <= 20; level++) expect(r.proficiencyBonus(level)).toBe(PROFICIENCY_BONUS[level - 1]);
    for (const level of [1, 5, 9, 13, 17]) expect(r.proficiencyBonus(level)).toBe(PROFICIENCY_BONUS[level - 1]!);
  });

  it.each(both)('%s: rejects out-of-range input', (_edition, r) => {
    expect(r.abilityModifier(0)).toBeNull();
    expect(r.abilityModifier(31)).toBeNull();
    expect(r.abilityModifier(10.5)).toBeNull();
    expect(r.abilityModifier(NaN)).toBeNull();
    for (const level of [0, 21, -3, 2.5, NaN]) expect(r.proficiencyBonus(level)).toBeNull();
  });
});

describe('saves, skills, passive scores and initiative', () => {
  it.each(both)('%s: saves add the proficiency bonus when proficient', (_edition, r) => {
    expect(r.saveTotal(3, true, 1)).toBe(5);
    expect(r.saveTotal(3, false, 1)).toBe(3);
    expect(r.saveTotal(5, true, 20)).toBe(11);
    expect(r.saveTotal(-1, true, 9)).toBe(3);
  });

  it.each(both)('%s: skill totals for every proficiency at every level', (_edition, r) => {
    for (let level = 1; level <= 20; level++) {
      const pb = PROFICIENCY_BONUS[level - 1]!;
      expect(r.skillTotal(3, 'none', level)).toBe(3);
      expect(r.skillTotal(3, 'half', level)).toBe(3 + Math.floor(pb / 2));
      expect(r.skillTotal(3, 'proficient', level)).toBe(3 + pb);
      expect(r.skillTotal(3, 'expertise', level)).toBe(3 + 2 * pb);
    }
  });

  it.each(both)('%s: rules-spec reference numbers', (_edition, r) => {
    expect(r.skillTotal(3, 'expertise', 1)).toBe(7);
    expect(r.skillTotal(1, 'expertise', 1)).toBe(5);
    expect(r.passiveScore(2 + 2)).toBe(14);
    expect(r.passiveScore(1 + 2 * 2)).toBe(15);
    expect(r.passiveScore(0)).toBe(10);
    expect(r.initiative(2)).toBe(2);
    expect(r.initiative(4)).toBe(4);
  });

  it.each(both)('%s: rejects out-of-range input', (_edition, r) => {
    expect(r.saveTotal(3, true, 0)).toBeNull();
    expect(r.saveTotal(NaN, true, 5)).toBeNull();
    expect(r.skillTotal(3, 'double' as SkillProficiency, 1)).toBeNull();
    expect(r.skillTotal(20, 'proficient', 1)).toBeNull();
    expect(r.passiveScore(1.5)).toBeNull();
    expect(r.passiveScore(41)).toBeNull();
    expect(r.initiative(16)).toBeNull();
  });
});

describe('hit points', () => {
  it.each(both)('%s: d8 class at levels 1 and 20, average after level 1', (_edition, r) => {
    expect(r.maxHitPoints(averageLevels(8, 1), 2)).toBe(10);
    expect(r.maxHitPoints(averageLevels(8, 20), 2)).toBe(143);
    expect(r.maxHitPoints(averageLevels(8, 1), 3)).toBe(11);
    expect(r.maxHitPoints(averageLevels(8, 20), 3)).toBe(163);
  });

  it.each(both)('%s: rules-spec reference characters', (_edition, r) => {
    expect(r.maxHitPoints(averageLevels(10, 5), 2)).toBe(44);
    expect(r.maxHitPoints(averageLevels(6, 20), 4)).toBe(162);
    expect(r.maxHitPoints(averageLevels(10, 20), 4)).toBe(204);
    expect(r.maxHitPoints([...averageLevels(8, 5), ...averageLevels(6, 5)], 2)).toBe(68);
  });

  it.each(both)('%s: rolled and manual levels', (_edition, r) => {
    const rolled: HpLevelEntry[] = [
      { faces: 8, method: 'average' },
      { faces: 8, method: 'rolled', value: 1 },
      { faces: 8, method: 'rolled', value: 8 },
    ];
    expect(r.maxHitPoints(rolled, 2)).toBe(10 + 3 + 10);
    const manual: HpLevelEntry[] = [
      { faces: 8, method: 'average' },
      { faces: 8, method: 'manual', value: 13 },
    ];
    expect(r.maxHitPoints(manual, 2)).toBe(23);
  });

  it.each(both)('%s: rolled levels gain at least 1 HP; manual gains are used as typed', (_edition, r) => {
    const rolled: HpLevelEntry[] = [
      { faces: 8, method: 'average' },
      { faces: 8, method: 'rolled', value: 1 },
      { faces: 8, method: 'rolled', value: 3 },
    ];
    expect(r.maxHitPoints(rolled, -5)).toBe(3 + 1 + 1);
    const manual: HpLevelEntry[] = [
      { faces: 8, method: 'average' },
      { faces: 8, method: 'manual', value: 1 },
    ];
    expect(r.maxHitPoints(manual, -5)).toBe(3 + 1);
  });

  it.each(both)('%s: rejects invalid input', (_edition, r) => {
    expect(r.maxHitPoints([], 2)).toBeNull();
    expect(r.maxHitPoints(averageLevels(8, 21), 2)).toBeNull();
    expect(r.maxHitPoints(averageLevels(8, 1), 16)).toBeNull();
    expect(r.maxHitPoints([{ faces: 1, method: 'average' }], 2)).toBeNull();
    expect(r.maxHitPoints([{ faces: 8, method: 'average' }, { faces: 8, method: 'rolled' }], 2)).toBeNull();
    expect(r.maxHitPoints([{ faces: 8, method: 'average' }, { faces: 8, method: 'rolled', value: 9 }], 2)).toBeNull();
    expect(r.maxHitPoints([{ faces: 8, method: 'average' }, { faces: 8, method: 'manual', value: 0 }], 2)).toBeNull();
    expect(r.maxHitPoints([{ faces: 8, method: 'average' }, { faces: 8, method: 'manual', value: 14 }], 2)).toBeNull();
    expect(r.maxHitPoints([{ faces: 8, method: 'average' }, { faces: 8, method: 'bogus' as never }], 2)).toBeNull();
  });
});

describe('spell save DC and attack bonus', () => {
  it.each(both)('%s: casting ability 16/18/20 at levels 1 and 20', (_edition, r) => {
    expect(r.spellSaveDC(3, 1)).toBe(13);
    expect(r.spellSaveDC(4, 1)).toBe(14);
    expect(r.spellSaveDC(5, 1)).toBe(15);
    expect(r.spellSaveDC(5, 20)).toBe(19);
    expect(r.spellAttackBonus(3, 1)).toBe(5);
    expect(r.spellAttackBonus(4, 1)).toBe(6);
    expect(r.spellAttackBonus(5, 1)).toBe(7);
    expect(r.spellAttackBonus(5, 20)).toBe(11);
    expect(r.spellSaveDC(2, 1)).toBe(12);
    expect(r.spellAttackBonus(2, 1)).toBe(4);
  });

  it.each(both)('%s: rejects invalid input', (_edition, r) => {
    expect(r.spellSaveDC(3, 0)).toBeNull();
    expect(r.spellSaveDC(16, 5)).toBeNull();
    expect(r.spellAttackBonus(NaN, 5)).toBeNull();
    expect(r.spellAttackBonus(5, 21)).toBeNull();
  });
});

describe('single-class spell slots', () => {
  it.each(both)('%s: full-caster table for levels 1 to 20', (_edition, r) => {
    for (let level = 1; level <= 20; level++) expect(r.classSpellSlots(FULL_CASTER_SLOTS, level)).toEqual(FULL_CASTER_SLOTS[level - 1]);
    expect(r.classSpellSlots(FULL_CASTER_SLOTS, 20)).toEqual([4, 3, 3, 3, 3, 2, 2, 1, 1]);
    expect(r.classSpellSlots(FULL_CASTER_SLOTS, 5)).toEqual([4, 3, 2]);
  });

  it('2014: half casters start with no slots at class level 1', () => {
    const paladin2014: (readonly number[])[] = [[0, 0, 0, 0, 0], [2, 0, 0, 0, 0], ...Array.from({ length: 18 }, () => [0, 0, 0, 0, 0])];
    expect(classic.classSpellSlots(paladin2014, 1)).toEqual([0, 0, 0, 0, 0]);
    expect(classic.classSpellSlots(paladin2014, 2)).toEqual([2, 0, 0, 0, 0]);
  });

  it('2024: half casters start with two 1st-level slots at class level 1', () => {
    const paladin2024: (readonly number[])[] = [[2, 0, 0, 0, 0], [3, 0, 0, 0, 0], ...Array.from({ length: 18 }, () => [0, 0, 0, 0, 0])];
    expect(modern.classSpellSlots(paladin2024, 1)).toEqual([2, 0, 0, 0, 0]);
    expect(modern.classSpellSlots(paladin2024, 2)).toEqual([3, 0, 0, 0, 0]);
  });

  it.each(both)('%s: rejects invalid input', (_edition, r) => {
    expect(r.classSpellSlots([], 1)).toBeNull();
    expect(r.classSpellSlots([[2]], 2)).toBeNull();
    expect(r.classSpellSlots(FULL_CASTER_SLOTS, 0)).toBeNull();
    expect(r.classSpellSlots(FULL_CASTER_SLOTS, 21)).toBeNull();
    expect(r.classSpellSlots(FULL_CASTER_SLOTS, 1.5)).toBeNull();
    expect(r.classSpellSlots([[2, -1]] as never, 1)).toBeNull();
    expect(r.classSpellSlots([[2, 'x']] as never, 1)).toBeNull();
  });
});

describe('multiclass caster level and slots', () => {
  it('2014: half-caster levels round down (Paladin 6 / Sorcerer 5 -> 8)', () => {
    const casterLevel = classic.multiclassCasterLevel([
      { levels: 6, progression: 'half' },
      { levels: 5, progression: 'full' },
    ]);
    expect(casterLevel).toBe(8);
    expect(classic.multiclassSpellSlots(casterLevel!)).toEqual([4, 3, 3, 2]);
  });

  it('2024: half-caster levels round up (Ranger 5 / Sorcerer 4 -> 7)', () => {
    const casterLevel = modern.multiclassCasterLevel([
      { levels: 5, progression: 'half' },
      { levels: 4, progression: 'full' },
    ]);
    expect(casterLevel).toBe(7);
    expect(modern.multiclassSpellSlots(casterLevel!)).toEqual([4, 3, 3, 1]);
    expect(modern.multiclassSpellSlots(6)).toEqual([4, 3, 3]);
  });

  it('the same pair under 2014 rounding gives 6, not 7', () => {
    expect(
      classic.multiclassCasterLevel([
        { levels: 5, progression: 'half' },
        { levels: 4, progression: 'full' },
      ]),
    ).toBe(6);
  });

  it.each(both)('%s: full levels count whole; pact and non-casters add nothing', (_edition, r) => {
    expect(
      r.multiclassCasterLevel([
        { levels: 5, progression: 'full' },
        { levels: 5, progression: 'full' },
      ]),
    ).toBe(10);
    expect(r.multiclassSpellSlots(10)).toEqual([4, 3, 3, 3, 2]);
    expect(
      r.multiclassCasterLevel([
        { levels: 5, progression: 'pact' },
        { levels: 5, progression: 'full' },
      ]),
    ).toBe(5);
    expect(
      r.multiclassCasterLevel([
        { levels: 5, progression: 'pact' },
        { levels: 5, progression: 'pact' },
      ]),
    ).toBe(0);
    expect(r.multiclassSpellSlots(0)).toEqual([]);
    expect(
      r.multiclassCasterLevel([
        { levels: 5, progression: 'none' },
        { levels: 5, progression: 'full' },
      ]),
    ).toBe(5);
  });

  it.each(both)('%s: third-caster levels round down in both rulesets', (_edition, r) => {
    expect(
      r.multiclassCasterLevel([
        { levels: 17, progression: 'full' },
        { levels: 3, progression: 'third' },
      ]),
    ).toBe(18);
    expect(
      r.multiclassCasterLevel([
        { levels: 16, progression: 'full' },
        { levels: 2, progression: 'third' },
      ]),
    ).toBe(16);
    expect(r.multiclassSpellSlots(18)).toEqual([4, 3, 3, 3, 3, 1, 1, 1, 1]);
  });

  it('the multiclassSlotRounding flag matches the caster-level rounding', () => {
    expect(RULESET_2014.features.multiclassSlotRounding).toBe('down');
    expect(classic.multiclassCasterLevel([{ levels: 2, progression: 'half' }])).toBe(1);
    expect(classic.multiclassCasterLevel([{ levels: 1, progression: 'half' }])).toBe(0);
    expect(RULESET_2024.features.multiclassSlotRounding).toBe('up');
    expect(modern.multiclassCasterLevel([{ levels: 1, progression: 'half' }])).toBe(1);
    expect(modern.multiclassCasterLevel([{ levels: 3, progression: 'half' }])).toBe(2);
    for (const r of [classic, modern]) {
      expect(r.multiclassCasterLevel([{ levels: 2, progression: 'third' }])).toBe(0);
      expect(r.multiclassCasterLevel([{ levels: 3, progression: 'third' }])).toBe(1);
    }
  });

  it.each(both)('%s: multiclass slots for every caster level', (_edition, r) => {
    for (let level = 1; level <= 20; level++) expect(r.multiclassSpellSlots(level)).toEqual(FULL_CASTER_SLOTS[level - 1]);
  });

  it.each(both)('%s: rejects invalid input', (_edition, r) => {
    expect(r.multiclassCasterLevel([])).toBeNull();
    expect(r.multiclassCasterLevel([{ levels: 0, progression: 'full' }])).toBeNull();
    expect(r.multiclassCasterLevel([{ levels: 21, progression: 'full' }])).toBeNull();
    expect(r.multiclassCasterLevel([{ levels: 5, progression: 'quarter' as never }])).toBeNull();
    expect(r.multiclassSpellSlots(-1)).toBeNull();
    expect(r.multiclassSpellSlots(21)).toBeNull();
    expect(r.multiclassSpellSlots(NaN)).toBeNull();
  });
});

describe('pact magic', () => {
  it.each(both)('%s: pact slots and slot level for class levels 1 to 20', (_edition, r) => {
    for (let level = 1; level <= 20; level++) expect(r.pactMagic(PACT_TABLE, level)).toEqual(PACT_TABLE[level - 1]);
    expect(r.pactMagic(PACT_TABLE, 1)).toEqual({ slots: 1, slotLevel: 1 });
    expect(r.pactMagic(PACT_TABLE, 5)).toEqual({ slots: 2, slotLevel: 3 });
    expect(r.pactMagic(PACT_TABLE, 11)).toEqual({ slots: 3, slotLevel: 5 });
    expect(r.pactMagic(PACT_TABLE, 20)).toEqual({ slots: 4, slotLevel: 5 });
  });

  it.each(both)('%s: rejects invalid input', (_edition, r) => {
    expect(r.pactMagic([], 1)).toBeNull();
    expect(r.pactMagic(PACT_TABLE, 0)).toBeNull();
    expect(r.pactMagic(PACT_TABLE, 21)).toBeNull();
    expect(r.pactMagic(PACT_TABLE.slice(0, 2), 3)).toBeNull();
    expect(r.pactMagic([{ slots: 1, slotLevel: 10 }], 1)).toBeNull();
    expect(r.pactMagic([{ slots: -1, slotLevel: 1 }], 1)).toBeNull();
    expect(r.pactMagic([{} as never], 1)).toBeNull();
  });
});

describe('prepared spells', () => {
  it.each(both)('%s: 2014 formulas (level or half level, plus casting modifier)', (_edition, r) => {
    expect(r.preparedSpellsByFormula('level', 1, 3)).toBe(4);
    expect(r.preparedSpellsByFormula('level', 5, 4)).toBe(9);
    expect(r.preparedSpellsByFormula('level', 20, 5)).toBe(25);
    expect(r.preparedSpellsByFormula('halfLevel', 6, 3)).toBe(6);
    expect(r.preparedSpellsByFormula('halfLevel', 5, 3)).toBe(5);
    expect(r.preparedSpellsByFormula('level', 1, -1)).toBe(0);
  });

  it.each(both)('%s: 2024 progression table input', (_edition, r) => {
    const progression = [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 17, 19, 20, 21, 22, 24, 25, 25, 25];
    for (let level = 1; level <= 20; level++) expect(r.preparedSpells(progression, level)).toBe(progression[level - 1]);
    expect(r.preparedSpells(progression, 1)).toBe(4);
    expect(r.preparedSpells(progression, 5)).toBe(9);
    expect(r.preparedSpells(progression, 20)).toBe(25);
  });

  it.each(both)('%s: rejects invalid input', (_edition, r) => {
    expect(r.preparedSpellsByFormula('bogus' as never, 1, 3)).toBeNull();
    expect(r.preparedSpellsByFormula('level', 0, 3)).toBeNull();
    expect(r.preparedSpellsByFormula('level', 21, 3)).toBeNull();
    expect(r.preparedSpellsByFormula('level', 5, NaN)).toBeNull();
    expect(r.preparedSpells([], 1)).toBeNull();
    expect(r.preparedSpells([4], 2)).toBeNull();
    expect(r.preparedSpells([4, -1], 2)).toBeNull();
    expect(r.preparedSpells([4, 1.5], 2)).toBeNull();
  });
});

describe('per-ruleset constants', () => {
  it('creation step order', () => {
    expect(classic.creationSteps).toEqual(['species', 'class', 'abilities', 'spells', 'background', 'equipment', 'alignment', 'details']);
    expect(modern.creationSteps).toEqual(['class', 'background', 'equipment', 'species', 'languages', 'abilities', 'spells', 'alignment', 'details']);
  });

  it.each(both)('%s: ability score methods', (_edition, r) => {
    expect(r.standardArray).toEqual([15, 14, 13, 12, 10, 8]);
    expect(r.pointBuy).toEqual({ budget: 27, min: 8, max: 15, costs: { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 } });
    expect(r.scoreCap).toBe(20);
  });

  it('multiclass prerequisites and prepared-change default', () => {
    expect(classic.multiclassPrerequisites).toBe('classRequirements');
    expect(classic.multiclassPrerequisiteScore).toBeNull();
    expect(modern.multiclassPrerequisites).toBe('primaryAbilities');
    expect(modern.multiclassPrerequisiteScore).toBe(13);
    expect(classic.defaultPreparedChange).toBe('restLong');
    expect(modern.defaultPreparedChange).toBeNull();
  });

  it('exhaustion cap follows the exhaustion model', () => {
    expect(EXHAUSTION_CAPS).toEqual({ levels6: 6, d20Penalty: 10 });
    expect(classic.exhaustionCap).toBe(EXHAUSTION_CAPS[RULESET_2014.features.exhaustionModel]);
    expect(modern.exhaustionCap).toBe(EXHAUSTION_CAPS[RULESET_2024.features.exhaustionModel]);
  });

  it('RulesetFeatures additions', () => {
    expect(RULESET_2014.features.multiclassSlotRounding).toBe('down');
    expect(RULESET_2024.features.multiclassSlotRounding).toBe('up');
    expect(RULESET_2014.features.asiIsFeat).toBe(false);
    expect(RULESET_2024.features.asiIsFeat).toBe(true);
    expect(RULESET_2014.features.epicBoonLevel).toBeNull();
    expect(RULESET_2024.features.epicBoonLevel).toBe(19);
    expect(RULESET_2014.features.featsOptionalVariant).toBe(true);
    expect(RULESET_2024.features.featsOptionalVariant).toBe(false);
  });
});

describe('invalid input never throws', () => {
  it.each(both)('%s: garbage returns null', (_edition, r) => {
    expect(r.abilityModifier(null as never)).toBeNull();
    expect(r.proficiencyBonus('5' as never)).toBeNull();
    expect(r.saveTotal(undefined as never, true, 1)).toBeNull();
    expect(r.maxHitPoints(null as never, 2)).toBeNull();
    expect(r.classSpellSlots('table' as never, 1)).toBeNull();
    expect(r.multiclassCasterLevel(null as never)).toBeNull();
    expect(r.pactMagic(null as never, 1)).toBeNull();
    expect(r.preparedSpells(null as never, 1)).toBeNull();
  });
});
