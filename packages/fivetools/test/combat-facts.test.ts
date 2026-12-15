import { describe, expect, it } from 'vitest';
import { parseStatblockCombatFacts } from '../src';

describe('statblock combat facts', () => {
  it('reads legendary action counts, defaulting to 3', () => {
    expect(parseStatblockCombatFacts({ legendary: [{ name: 'Tail Attack' }] }).legendary).toEqual({ perRound: 3 });
    expect(parseStatblockCombatFacts({ legendary: [{ name: 'x' }], legendaryActions: 2 }).legendary).toEqual({ perRound: 2 });
    expect(parseStatblockCombatFacts({ legendary: [{ name: 'x' }], legendaryActions: 3, legendaryActionsLair: 4 }).legendary).toEqual({ perRound: 3, perRoundLair: 4 });
    expect(parseStatblockCombatFacts({ legendary: [] }).legendary).toBeNull();
    expect(parseStatblockCombatFacts({ legendaryActions: 3 }).legendary).toBeNull();
  });

  it('parses Legendary Resistance from the trait name only', () => {
    const facts = (name: string) => parseStatblockCombatFacts({ trait: [{ name }] }).resistance;
    expect(facts('Legendary Resistance (3/Day)')).toEqual({ max: 3 });
    expect(facts('Legendary Resistance (3/Day, or 4/Day in Lair)')).toEqual({ max: 3, maxLair: 4 });
    expect(facts('Legendary Resistance (2/Day, or 3/Day in Domain)')).toEqual({ max: 2, maxLair: 3 });
    expect(facts('Legendary Resistance (3/Day in This Form)')).toEqual({ max: 3 });
    expect(facts('Legendary Resistance (3/Day or 4/Day in lair)')).toEqual({ max: 3, maxLair: 4 });
    expect(facts('Legendary Resistance')).toBeNull();
    expect(facts('Magic Resistance')).toBeNull();
    expect(parseStatblockCombatFacts({}).resistance).toBeNull();
  });

  it('collects recharge tags from actions, bonus actions, reactions and traits (not legendary options)', () => {
    const facts = parseStatblockCombatFacts({
      action: [{ name: 'Fire Breath {@recharge 5}' }, { name: 'Bite' }, { name: 'Frost Breath {@recharge}' }],
      bonus: [{ name: 'Spit {@recharge 4}' }],
      reaction: [{ name: 'Lash (Recharge {@recharge 6})' }],
      trait: [{ name: 'Surge {@recharge 3}' }],
      legendary: [{ name: 'Breath {@recharge 5}' }],
    });
    expect(facts.recharge).toEqual([
      { name: 'Fire Breath', min: 5 },
      { name: 'Frost Breath', min: 6 },
      { name: 'Spit', min: 4 },
      { name: 'Lash', min: 6 },
      { name: 'Surge', min: 3 },
    ]);
  });

  it('drops out-of-range numbers so odd data cannot break a tracker', () => {
    expect(parseStatblockCombatFacts({ legendary: [{ name: 'x' }], legendaryActions: 0, legendaryActionsLair: 99 }).legendary).toEqual({ perRound: 3 });
    expect(parseStatblockCombatFacts({ trait: [{ name: 'Legendary Resistance (0/Day)' }] }).resistance).toBeNull();
    expect(parseStatblockCombatFacts({ trait: [{ name: 'Legendary Resistance (3/Day, or 50/Day in Lair)' }] }).resistance).toEqual({ max: 3 });
    expect(parseStatblockCombatFacts({ action: [{ name: `${'x'.repeat(300)} {@recharge 5}` }] }).recharge[0]!.name).toHaveLength(120);
  });

  it('copes with empty and odd data', () => {
    expect(parseStatblockCombatFacts({ action: 'x', trait: [1, null, { name: 5 }] })).toEqual({ legendary: null, resistance: null, recharge: [] });
  });

  it('matches the resistance and recharge table exactly', () => {
    const resistance: [string, { max: number; maxLair?: number } | null][] = [
      ['Legendary Resistance (3/Day)', { max: 3 }],
      ['Legendary Resistance (4/Day in Lair)', { max: 4 }],
      ['Legendary Resistance (2/Day in Domain)', { max: 2 }],
      ['Legendary Resistance (3/Day, or 4/Day in Lair)', { max: 3, maxLair: 4 }],
      ['Legendary Resistance (2/Day, or 3/Day in domain)', { max: 2, maxLair: 3 }],
      ['Legendary Resistance (3/Day in This Form)', { max: 3 }],
      ['Legendary Resistance (0/Day)', null],
      ['Legendary Resistance (21/Day)', null],
      ['Legendary Resistance', null],
      ['Magic Resistance (3/Day)', null],
    ];
    for (const [name, expected] of resistance)
      expect(parseStatblockCombatFacts({ trait: [{ name }] }).resistance, name).toEqual(expected);

    const recharge: [string, { name: string; min: number }[]][] = [
      ['Fire Breath {@recharge 5}', [{ name: 'Fire Breath', min: 5 }]],
      ['Frost Breath {@recharge}', [{ name: 'Frost Breath', min: 6 }]],
      ['Lash (Recharge {@recharge 6})', [{ name: 'Lash', min: 6 }]],
      ['Beam ({@recharge 5} )', [{ name: 'Beam', min: 5 }]],
      ['Spit ( {@recharge} )', [{ name: 'Spit', min: 6 }]],
      ['Bite', []],
    ];
    for (const [name, expected] of recharge)
      expect(parseStatblockCombatFacts({ action: [{ name }] }).recharge, name).toEqual(expected);
  });

  it('stays fast on a 30k digit run after 3/Day', () => {
    const t0 = performance.now();
    expect(parseStatblockCombatFacts({ trait: [{ name: 'Legendary Resistance (' + '1'.repeat(30_000) }] }).resistance).toBeNull();
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('stays fast on a 30k digit run after 4/', () => {
    const t0 = performance.now();
    expect(parseStatblockCombatFacts({ trait: [{ name: 'Legendary Resistance (3/Day or 4/' + '1'.repeat(30_000) }] }).resistance).toEqual({ max: 3 });
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('stays fast on 30k spaces after an open paren in a recharge name', () => {
    const t0 = performance.now();
    expect(parseStatblockCombatFacts({ action: [{ name: '(' + ' '.repeat(30_000) + ' {@recharge 5}' }] }).recharge).toEqual([{ name: '(', min: 5 }]);
    expect(performance.now() - t0).toBeLessThan(50);
  });
});
