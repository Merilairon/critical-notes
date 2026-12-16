import { RULESET_2014, RULESET_2024, indexCharacterContent, type ResolvedEntity } from '@cn/fivetools';
import { featOptions, parseGoldFormula, planSteps, pointBuySpent, poolOffering, standardLeftovers, stepOfField, methodRules } from './builder-plan';

const ent = (kind: string, uid: string, name: string): ResolvedEntity =>
  ({ kind, prop: kind, identity: uid, uid, name, source: 'phb', data: {}, raw: {}, file: null }) as unknown as ResolvedEntity;

describe('planSteps (D1: the step list is data from the ruleset)', () => {
  it('2014: species first, seven steps, one per engine step (alignment included, C0.3 §1)', () => {
    const steps = planSteps('2014');
    expect(steps.map((s) => s.id)).toEqual(['species', 'class', 'abilities', 'background', 'equipment', 'alignment', 'details']);
    expect(steps.map((s) => s.label)).toEqual(['Species', 'Class', 'Ability scores', 'Background', 'Equipment', 'Alignment', 'Details']);
    expect(steps.every((s) => s.engine.length === 1)).toBe(true);
  });

  it('2024: class first, the background/equipment/species/languages run is ONE Origin step (§2.1)', () => {
    const steps = planSteps('2024');
    expect(steps.map((s) => s.id)).toEqual(['class', 'origin', 'abilities', 'alignment', 'details']);
    expect(steps[1]!.engine).toEqual(['background', 'equipment', 'species', 'languages']);
  });

  it('the rulesets disagree on the order — no edition strings were harmed', () => {
    expect(planSteps('2014')[0]!.id).toBe('species');
    expect(planSteps('2024')[0]!.id).toBe('class');
  });
});

describe('stepOfField (the panel navigates to the field\u2019s step)', () => {
  const steps = planSteps('2024');
  it('maps a warning\u2019s field onto the step that owns it', () => {
    expect(stepOfField(steps, 'speciesUid')?.id).toBe('origin');
    expect(stepOfField(steps, 'backgroundUid')?.id).toBe('origin');
    expect(stepOfField(steps, 'baseAbilities.str')?.id).toBe('abilities');
    expect(stepOfField(steps, 'classes')?.id).toBe('class');
    expect(stepOfField(steps, 'equipmentChoice')?.id).toBe('origin');
    expect(stepOfField(steps, 'name')?.id).toBe('details');
    expect(stepOfField(steps, 'unknown-field')).toBeNull();
  });

  it('2014: the same fields land on the standalone steps', () => {
    const classic = planSteps('2014');
    expect(stepOfField(classic, 'speciesUid')?.id).toBe('species');
    expect(stepOfField(classic, 'backgroundUid')?.id).toBe('background');
    expect(stepOfField(classic, 'equipmentChoice')?.id).toBe('equipment');
  });
});

describe('the ability methods (D5, the ruleset\u2019s constants)', () => {
  const rules = methodRules('2024');
  it('the point-buy counter sums the ruleset\u2019s costs', () => {
    expect(pointBuySpent({ str: 15, dex: 15, con: 15, int: 8, wis: 10, cha: 8 }, rules)).toBe(9 + 9 + 9 + 0 + 2 + 0);
    expect(pointBuySpent({ str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 }, rules)).toBe(27);
  });

  it('the standard-array selects offer only the unused values (the current value included)', () => {
    const base = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
    // Every array value is assigned elsewhere, so str's select sees only its own current value
    expect(standardLeftovers(base, rules, 'str')).toEqual([15]);
    // With str unassigned, the 15 is the one array value left
    expect(standardLeftovers({ ...base, str: undefined }, rules, 'str')).toEqual([15]);
    // With two abilities open, their selects share the leftover pool
    expect(standardLeftovers({ ...base, str: undefined, cha: undefined }, rules, 'cha')).toEqual([15, 8]);
  });
});

describe('the 2014 gold formula', () => {
  it('parses the data\u2019s dice notation', () => {
    expect(parseGoldFormula('5d4 × 10')).toEqual({ count: 5, faces: 4, times: 10 });
    expect(parseGoldFormula('3d4')).toEqual({ count: 3, faces: 4, times: 1 });
    expect(parseGoldFormula('by decree')).toBeNull();
    expect(parseGoldFormula(null)).toBeNull();
  });
});

describe('the dependent-choice helpers (D2)', () => {
  it('poolOffering removes the background\u2019s already-granted skills (the engine\u2019s rule, never the UI\u2019s)', () => {
    const pool = { from: ['athletics', 'arcana', 'history'], count: 2, label: 'Choose 2' };
    expect(poolOffering(pool, ['athletics'])).toEqual(['arcana', 'history']);
  });

  it('featOptions filters by the offer\u2019s categories over the fetched feats', () => {
    const feats = [
      { uid: 'feat:a|xphb', name: 'A', categories: ['FS'] },
      { uid: 'feat:b|xphb', name: 'B', categories: ['O'] },
      { uid: 'feat:c|xphb', name: 'C', categories: ['FS', 'G'] },
    ];
    expect(featOptions(feats, ['FS']).map((f) => f.name)).toEqual(['A', 'C']);
    expect(featOptions(feats, ['O']).map((f) => f.name)).toEqual(['B']);
    expect(featOptions(feats, ['EB'])).toEqual([]);
  });
});

describe('methodRules and the engine readers over identifier-only content', () => {
  it('the ruleset decides the standard array and the point-buy budget', () => {
    expect(methodRules('2014').standardArray).toEqual([...RULESET_2014.character.standardArray]);
    expect(methodRules('2024').pointBuy.budget).toBe(RULESET_2024.character.pointBuy.budget);
  });

  it('the class step model is honest about an unfetched class (nothing offered, no exception)', () => {
    // indexCharacterContent over stub entities is the browser's world; the readers stay total
    const content = indexCharacterContent([ent('class', 'class:wizard|phb', 'Wizard')]);
    expect(content.classes.length).toBe(1);
  });
});
