import { RULESET_2014, RULESET_2024, getRuleset, indexCharacterContent, type ResolvedEntity } from '@cn/fivetools';
import { featOptions, parseGoldFormula, planSteps, pointBuySpent, poolOffering, standardLeftovers, stepOfField, methodRules, spellsStepModel } from './builder-plan';

const ent = (kind: string, uid: string, name: string): ResolvedEntity =>
  ({ kind, prop: kind, identity: uid, uid, name, source: 'phb', data: {}, raw: {}, file: null }) as unknown as ResolvedEntity;

describe('planSteps (D1: the step list is data from the ruleset)', () => {
  it('2014: species first, eight steps, one per engine step (the spells step after abilities, D36)', () => {
    const steps = planSteps('2014');
    expect(steps.map((s) => s.id)).toEqual(['species', 'class', 'abilities', 'spells', 'background', 'equipment', 'alignment', 'details']);
    expect(steps.map((s) => s.label)).toEqual(['Species', 'Class', 'Ability scores', 'Spells', 'Background', 'Equipment', 'Alignment', 'Details']);
    expect(steps.every((s) => s.engine.length === 1)).toBe(true);
  });

  it('2024: class first, the background/equipment/species/languages run is ONE Origin step (§2.1)', () => {
    const steps = planSteps('2024');
    expect(steps.map((s) => s.id)).toEqual(['class', 'origin', 'abilities', 'spells', 'alignment', 'details']);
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
    // 1.6.2 (C7.3): the creation spell lists land on the spells step; the class step keeps the rest
    expect(stepOfField(steps, 'spells.cantrips')?.id).toBe('spells');
    expect(stepOfField(steps, 'spells.known')?.id).toBe('spells');
    expect(stepOfField(steps, 'spells.prepared')?.id).toBe('spells');
    // 1.6.3 (C8.4): the per-class prepared fields land on the spells step too
    expect(stepOfField(steps, 'spells.preparedByClass')?.id).toBe('spells');
    expect(stepOfField(steps, 'spells.preparedByClass.class:cleric|phb')?.id).toBe('spells');
    expect(stepOfField(steps, 'spells.fightingStyle')?.id).toBe('class');
    expect(stepOfField(steps, 'spells.invocations')?.id).toBe('class');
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

describe('spellsStepModel (1.6.2, C7.3: the level-1 counts, read as the validator reads them)', () => {
  const scores = { str: 8, dex: 14, con: 15, int: 12, wis: 10, cha: 8 };
  const repeat = (n: number, v: number) => Array.from({ length: n }, () => v);
  /** A minimal class entity whose data carries only the spellcasting fields under test. */
  const caster = (data: Record<string, unknown>): ResolvedEntity =>
    ({
      ...ent('class', 'class:testcaster|tst', 'Testcaster'),
      data: { name: 'Testcaster', source: 'TST', hd: { number: 1, faces: 6 }, proficiency: ['int', 'wis'], ...data },
    }) as unknown as ResolvedEntity;
  const model = (e: ResolvedEntity, ruleset: '2014' | '2024' = '2014') =>
    spellsStepModel(indexCharacterContent([e]), getRuleset(ruleset), 'class:testcaster|tst', scores);

  it('a 2014 formula caster: cantrips, prepared = level + Int mod, restLong timing, maxSlot from the slot row', () => {
    const m = model(
      caster({
        spellcastingAbility: 'int',
        casterProgression: 'full',
        cantripProgression: repeat(20, 2),
        preparedSpells: '<$level$> + <$int_mod$>',
        classTableGroups: [{ title: 'Slots', rowsSpellProgression: [[2, 0, 0, 0, 0, 0, 0, 0, 0]] }],
      }),
    );
    expect(m.cantrips).toBe(2);
    expect(m.prepared).toBe(2); // level 1 + Int mod (+1) — the same formula the validator applies
    expect(m.preparedChange).toBe('restLong'); // the 2014 default (D36's timing rule)
    expect(m.maxSlot).toBe(1);
    expect(m.known).toBeNull();
    expect(m.knownFixed).toBeNull();
    expect(m.pact).toBeNull();
  });

  it('a knownFixed caster: the spellbook count beside the prepared formula', () => {
    const m = model(
      caster({
        spellcastingAbility: 'int',
        casterProgression: 'full',
        cantripProgression: repeat(20, 3),
        spellsKnownProgressionFixed: [6, ...repeat(19, 8)],
        preparedSpells: '<$level$> + <$int_mod$>',
        classTableGroups: [{ title: 'Slots', rowsSpellProgression: [[2, 0, 0, 0, 0, 0, 0, 0, 0]] }],
      }),
    );
    expect(m.knownFixed).toBe(6); // the book at level 1
    expect(m.prepared).toBe(2);
    expect(m.cantrips).toBe(3);
  });

  it('a pact caster: cantrips from the pact row, prepared from the progression, level timing', () => {
    const m = model(
      caster({
        spellcastingAbility: 'cha',
        casterProgression: 'pact',
        preparedSpellsProgression: [2, ...repeat(19, 2)],
        preparedSpellsChange: 'level',
        // The 2024 pact row shape: invocations, cantrips, prepared, slots, slot level
        classTableGroups: [{ title: 'Pact', rows: [[0, 2, 0, 1, 1]] }],
      }),
    );
    expect(m.cantrips).toBe(2); // the pact row, not cantripProgression (levelup.ts spellChoice)
    expect(m.prepared).toBe(2);
    expect(m.preparedChange).toBe('level');
    expect(m.maxSlot).toBe(1); // the pact slot level
    expect(m.pact).toEqual({ slots: 1, slotLevel: 1 });
  });

  it('a known-spells caster: the known count and the level-up timing', () => {
    const m = model(
      caster({
        spellcastingAbility: 'cha',
        casterProgression: 'full',
        cantripProgression: repeat(20, 2),
        spellsKnownProgression: [4, ...repeat(19, 4)],
        classTableGroups: [{ title: 'Slots', rowsSpellProgression: [[2, 0, 0, 0, 0, 0, 0, 0, 0]] }],
      }),
    );
    expect(m.known).toBe(4);
    expect(m.prepared).toBeNull();
    expect(m.preparedChange).toBe('level'); // a known-spells caster changes on level-up
  });

  it('no class, an unfetched class and a non-caster stay honest empties', () => {
    const e = caster({ casterProgression: 'full' });
    const content = indexCharacterContent([e]);
    expect(spellsStepModel(content, getRuleset('2014'), null, scores).options).toBeNull();
    expect(spellsStepModel(indexCharacterContent([]), getRuleset('2014'), 'class:testcaster|tst', scores).options).toBeNull();
    const nonCaster = model(caster({}));
    expect(nonCaster.cantrips).toBe(0);
    expect(nonCaster.prepared).toBeNull();
    expect(nonCaster.known).toBeNull();
    expect(nonCaster.maxSlot).toBe(0);
  });
});
