import { describe, expect, it } from 'vitest';
import { applyPatch, emptyChoices, readPreparedBack, type BuilderPatch } from './builder-choices';

/**
 * F1.3 regression: the keyboard-only e2e flake lost ability scores because a step emitted a whole baseAbilities map
 * rebuilt from its (lagging) input and the builder replaced the state with it. Score changes now travel as single-key
 * deltas applied against the latest state; these tests pin that applyPatch never drops a key a delta set.
 */
describe('applyPatch (F1.3: rapid successive score changes cannot wipe each other)', () => {
  const deltas = (scores: [string, number | null][]): BuilderPatch[] =>
    scores.map(([key, score]) => ({ baseAbility: { key: key as 'str', score } }));

  it('applies a delta key-wise against the latest state, leaving the other keys intact', () => {
    const c = { ...emptyChoices(), baseAbilities: { str: 15, dex: 14 } };
    const next = applyPatch(c, { baseAbility: { key: 'con', score: 13 } });
    expect(next.baseAbilities).toEqual({ str: 15, dex: 14, con: 13 });
  });

  it('keeps every key when six deltas arrive in rapid succession (the old whole-map emit lost the middle ones)', () => {
    let c = emptyChoices();
    for (const patch of deltas([
      ['str', 15],
      ['dex', 14],
      ['con', 13],
      ['int', 8],
      ['wis', 10],
      ['cha', 12],
    ])) {
      c = applyPatch(c, patch);
    }
    expect(c.baseAbilities).toEqual({ str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 });
  });

  it('applies each delta to the state the previous delta produced, never to a snapshot taken before them', () => {
    // The old failure shape: every emit rebuilt the map from a lagging input, so the last emit won and the middle
    // keys vanished. Deltas compose instead: each one sees the state the previous one produced.
    let c = emptyChoices();
    const seen: BuilderPatch[] = deltas([
      ['str', 15],
      ['dex', 14],
      ['con', 13],
    ]);
    for (const patch of seen) c = applyPatch(c, patch);
    expect(c.baseAbilities).toEqual({ str: 15, dex: 14, con: 13 });
    // and a later delta still sees all of them
    c = applyPatch(c, { baseAbility: { key: 'int', score: 8 } });
    expect(c.baseAbilities).toEqual({ str: 15, dex: 14, con: 13, int: 8 });
  });

  it('clears only the delta key when the score is null (the empty select option)', () => {
    const c = { ...emptyChoices(), baseAbilities: { str: 15, dex: 14, con: 13 } };
    const next = applyPatch(c, { baseAbility: { key: 'dex', score: null } });
    expect(next.baseAbilities).toEqual({ str: 15, con: 13 });
  });

  it('still honours a wholesale baseAbilities patch (the roll handler of the parent replaces all six)', () => {
    const c = { ...emptyChoices(), baseAbilities: { str: 15 } };
    const next = applyPatch(c, { abilityMethod: 'roll', baseAbilities: { str: 1, dex: 2, con: 3, int: 4, wis: 5, cha: 6 } });
    expect(next.abilityMethod).toBe('roll');
    expect(next.baseAbilities).toEqual({ str: 1, dex: 2, con: 3, int: 4, wis: 5, cha: 6 });
  });

  it('merges ordinary scalar patches shallowly as before', () => {
    const c = { ...emptyChoices(), classUid: 'class:fighter|xphb' };
    const next = applyPatch(c, { abilityMethod: 'standard' });
    expect(next.classUid).toBe('class:fighter|xphb');
    expect(next.abilityMethod).toBe('standard');
  });
});

describe('readPreparedBack (1.6.3, C8.4, D41: the draft round-trip reads the per-class list)', () => {
  it('reads the first class own entry from a stored map', () => {
    expect(readPreparedBack({ preparedByClass: { 'class:cleric|phb': ['spell:a|phb', 'spell:b|phb'] } }, 'class:cleric|phb')).toEqual([
      'spell:a|phb',
      'spell:b|phb',
    ]);
  });

  it('a class absent from a stored map reads empty — the map wins over any flat list beside it', () => {
    expect(readPreparedBack({ preparedByClass: { 'class:bard|phb': ['spell:c|phb'] }, prepared: ['spell:flat|phb'] }, 'class:cleric|phb')).toEqual([]);
  });

  it('no map falls back to the legacy flat list', () => {
    expect(readPreparedBack({ prepared: ['spell:flat|phb'] }, 'class:cleric|phb')).toEqual(['spell:flat|phb']);
  });

  it('an empty {} is no map (the same hasMap predicate the engine uses), so the flat list still reads', () => {
    expect(readPreparedBack({ preparedByClass: {}, prepared: ['spell:flat|phb'] }, 'class:cleric|phb')).toEqual(['spell:flat|phb']);
  });

  it('absent or malformed spells read empty, never a guess', () => {
    expect(readPreparedBack(undefined, 'class:cleric|phb')).toEqual([]);
    expect(readPreparedBack({ prepared: 'nope', preparedByClass: { 'class:cleric|phb': 'nope' } }, 'class:cleric|phb')).toEqual([]);
    expect(readPreparedBack({ preparedByClass: { 'class:cleric|phb': ['spell:a|phb'] } }, null)).toEqual([]);
  });
});
