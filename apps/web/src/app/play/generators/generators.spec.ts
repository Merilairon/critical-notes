/**
 * Golden tests for the generator modules (N4.3). Every random input is seeded: the Roller fake keys on the
 * roll's label, the RNG fake returns a fixed sequence — the tests assert the data mapping, not chance.
 * Data shapes mirror loot.json / names.json as surveyed in docs/plans/notes/N4.3.md.
 */
import { describe, expect, it } from 'vitest';
import { classicEncounterRules, modernEncounterRules } from '@cn/fivetools';
import { drawEncounter } from './encounter';
import { bandForCr, rangeLabel, rollLoot, rowLabel, type LootEntryData, type LootSources } from './loot';
import { nameOptions, rollName, type NameTableData } from './names';
import type { Roller } from './roller';

/** A Roller fake keyed on the roll's label; unknown labels roll 1. */
const rollerFrom = (values: Record<string, number>): Roller => (expr, label) => values[label ?? expr] ?? 1;

const DMG_HOARD_5_10: LootEntryData = {
  name: 'Challenge 5-10',
  source: 'DMG',
  crMin: 5,
  crMax: 10,
  coins: { cp: '2d6*100', gp: '6d6*100' },
  table: [
    { min: 1, max: 4 },
    { min: 29, max: 32, artObjects: { type: 25, amount: '2d4' }, magicItems: [{ type: 'A', amount: '1d6' }] },
    { min: 45, max: 49, artObjects: { type: 25, amount: '2d4' }, magicItems: [{ type: 'B', amount: '1d4' }] },
  ],
};

const SOURCES: LootSources = {
  gems: [],
  artObjects: [
    { type: 25, source: 'DMG', table: ['{@item Silver ewer}', '{@item Carved bone statuette}'] },
    { type: 25, source: 'XDMG', table: ['{@item XDMG ewer}'] },
  ],
  magicItems: [
    {
      type: 'A',
      source: 'DMG',
      table: [
        { min: 1, max: 50, item: '{@item Potion of Healing}' },
        { min: 51, max: 60, item: '{@item Spell Scroll (Cantrip)}', spellLevel: 0 },
      ],
    },
    { type: 'B', source: 'DMG', table: [{ min: 1, max: 100, item: '{@item Bag of Holding}' }] },
    {
      type: 'byLevel.5-10',
      source: 'XDMG',
      table: [
        { min: 1, max: 30, choose: { fromMatching: { rarity: 'common' } } },
        { min: 31, max: 81, choose: { fromMatching: { rarity: 'uncommon' } } },
      ],
    },
  ],
  itemsByRarity: (rarity) => (rarity === 'uncommon' ? [{ uid: 'item:sword of swiftness|phb', name: 'Sword of Swiftness' }] : []),
};

describe('rollLoot (N4.3)', () => {
  it('rolls a DMG hoard: entry coins, the d100 row, art objects from the family table, magic items by letter', () => {
    const roller = rollerFrom({
      'Challenge 5-10 cp': 200,
      'Challenge 5-10 gp': 600,
      'Challenge 5-10 treasure row': 30, // row 29-32
      'Challenge 5-10 artObjects': 2, // 2d4 → 2
      'artObjects 25 gp': 1, // first item of the DMG 25 gp table
      'Challenge 5-10 magic items': 1, // 1d6 → 1
      'Magic item table A': 10, // row 1-50
    });
    const out = rollLoot(DMG_HOARD_5_10, SOURCES, roller, () => 0);
    expect(out.coins).toEqual([
      { denomination: 'cp', amount: 200, expr: '2d6*100' },
      { denomination: 'gp', amount: 600, expr: '6d6*100' },
    ]);
    // The DMG 25 gp table wins over the XDMG variant with the same gp value (source match)
    expect(out.artObjects).toEqual([{ gp: 25, items: ['{@item Silver ewer}', '{@item Silver ewer}'] }]);
    expect(out.magicItems).toEqual([{ table: 'A', ref: '{@item Potion of Healing}', spellLevel: null }]);
    expect(out.notes).toEqual([]);
  });

  it('carries the spellLevel of a spell-scroll row', () => {
    const roller = rollerFrom({ 'Challenge 5-10 treasure row': 30, 'Magic item table A': 55 });
    const out = rollLoot(DMG_HOARD_5_10, SOURCES, roller, () => 0);
    expect(out.magicItems).toEqual([{ table: 'A', ref: '{@item Spell Scroll (Cantrip)}', spellLevel: 0 }]);
  });

  it('resolves an XDMG randomByLevel ref through the byLevel table and a rarity pick', () => {
    const entry: LootEntryData = {
      name: 'Challenge 5-10',
      source: 'XDMG',
      crMin: 5,
      crMax: 10,
      coins: { gp: '8d10*100' },
      table: [{ min: 1, max: 100, magicItems: [{ type: 'randomByLevel', amount: '1d3' }] }],
    };
    const roller = rollerFrom({
      'Challenge 5-10 gp': 800,
      'Challenge 5-10 treasure row': 50,
      'Challenge 5-10 magic items': 1,
      'Magic item table byLevel.5-10': 50, // row 31-81 → uncommon
    });
    const out = rollLoot(entry, SOURCES, roller, () => 0, { characterLevel: 6 });
    expect(out.rarityPicks).toEqual([{ rarity: 'uncommon', uid: 'item:sword of swiftness|phb', name: 'Sword of Swiftness' }]);
    expect(out.magicItems).toEqual([]);
  });

  it('states the dragon mundane-items limit instead of fabricating it', () => {
    const entry: LootEntryData = { name: 'Wyrmling', source: 'FTD', coins: { gp: '4d6*10' }, dragonMundaneItems: { amount: '1d6' } };
    const out = rollLoot(entry, SOURCES, rollerFrom({}), () => 0);
    expect(out.notes.join(' ')).toContain('mundane items are not available');
  });

  it('states an unresolvable choose row (fromGeneric/fromGroup/fromItems) instead of dropping it silently (G10.1 review)', () => {
    const sources: LootSources = {
      ...SOURCES,
      magicItems: [...SOURCES.magicItems, { type: 'G', source: 'DMG', table: [{ min: 1, max: 100, choose: { fromGeneric: { group: 'major' } } }] }],
    };
    const entry: LootEntryData = {
      name: 'Challenge 5-10',
      source: 'DMG',
      crMin: 5,
      crMax: 10,
      table: [{ min: 1, max: 100, magicItems: [{ type: 'G', amount: '1d4' }] }],
    };
    const roller = rollerFrom({ 'Challenge 5-10 treasure row': 50, 'Challenge 5-10 magic items': 1, 'Magic item table G': 42 });
    const out = rollLoot(entry, sources, roller, () => 0);
    expect(out.magicItems).toEqual([]);
    expect(out.rarityPicks).toEqual([]);
    expect(out.notes.join(' ')).toContain('fromGeneric');
    expect(out.notes.join(' ')).toContain('cannot resolve');
  });

  it('notes when a family table is missing from the campaign sources', () => {
    const roller = rollerFrom({ 'Challenge 5-10 treasure row': 30, 'Challenge 5-10 artObjects': 1 });
    const out = rollLoot(DMG_HOARD_5_10, { ...SOURCES, artObjects: [] }, roller, () => 0);
    expect(out.notes.join(' ')).toContain('No artObjects table for 25 gp');
  });

    it('picks the CR band containing the CR', () => {
    const bands = [
      { uid: 'a', crMin: 0, crMax: 4 },
      { uid: 'b', crMin: 5, crMax: 10 },
      { uid: 'c', crMin: 11, crMax: 16 },
    ];
    expect(bandForCr(bands, 7)?.uid).toBe('b');
    expect(bandForCr(bands, 0)?.uid).toBe('a');
    expect(bandForCr(bands, 30)).toBeNull();
  });
});

describe('rollName (N4.3)', () => {
  const data: NameTableData = {
    name: 'Dragonborn',
    source: 'XGE',
    tables: [
      { option: 'Female', diceExpression: 'd100', table: [{ min: 1, max: 50, result: 'Arjhan' }, { min: 51, max: 100, result: 'Balasar' }] },
      { option: 'Male', diceExpression: 'd100', table: [{ min: 1, max: 100, result: 'Donovan' }] },
    ],
  };

  it('rolls the named option table and returns the result with the option label', () => {
    const out = rollName(data, rollerFrom({ 'Dragonborn names (Female)': 75 }), { option: 'Female' });
    expect(out).toEqual({ result: 'Balasar', option: 'Female', roll: 75, expression: '1d100' });
  });

  it('falls back to the first table for an unknown option and lists the options', () => {
    const out = rollName(data, rollerFrom({ 'Dragonborn names (Female)': 10 }), { option: 'Unknown' });
    expect(out?.result).toBe('Arjhan');
    expect(nameOptions(data)).toEqual(['Female', 'Male']);
  });
});

describe('drawEncounter (N4.3)', () => {
  const goblin = { uid: 'monster:goblin|mm', name: 'Goblin', cr: '1/4', environments: ['forest'] };
  const dragon = { uid: 'monster:ancient red dragon|mm', name: 'Ancient Red Dragon', cr: '24', environments: ['forest'] };

  it('draws within the tier budget and stops at the threshold (2014 math)', () => {
    // Party of one level-1: easy threshold 25 XP; one CR 1/8 monster (25 XP) reaches it exactly.
    const out = drawEncounter({
      partyLevels: [1],
      environment: 'forest',
      tierId: 'easy',
      monsters: [{ uid: 'monster:stirge|mm', name: 'Stirge', cr: '1/8', environments: ['forest'] }],
      rules: classicEncounterRules,
      rng: () => 0,
    });
    expect(out.creatures).toEqual([{ uid: 'monster:stirge|mm', name: 'Stirge', cr: '1/8', xp: 25, count: 1 }]);
    expect(out.result.totalXp).toBe(25);
    expect(out.result.difficulty).toBe('easy');
  });

  it('groups repeated draws of the same monster and recomputes difficulty through the ruleset', () => {
    const out = drawEncounter({
      partyLevels: [5, 5, 5, 5],
      environment: 'forest',
      tierId: 'medium',
      monsters: [goblin],
      rules: classicEncounterRules,
      rng: () => 0, // always the first pool entry
      maxCreatures: 10,
    });
    expect(out.creatures).toHaveLength(1);
    expect(out.creatures[0]!.uid).toBe('monster:goblin|mm');
    expect(out.creatures[0]!.count).toBeGreaterThan(1);
    expect(out.result.creatureCount).toBe(out.creatures[0]!.count);
    expect(classicEncounterRules.tierIds).toContain(out.result.difficulty);
  });

  it('excludes monsters whose single XP exceeds the budget and notes an empty pool', () => {
    const out = drawEncounter({
      partyLevels: [1],
      environment: 'forest',
      tierId: 'easy',
      monsters: [dragon], // 62,000 XP >> the 25 XP budget
      rules: classicEncounterRules,
      rng: () => 0,
    });
    expect(out.creatures).toEqual([]);
    expect(out.notes.join(' ')).toContain('No forest monsters');
  });

  it('filters by environment and states the coverage limit', () => {
    const out = drawEncounter({
      partyLevels: [1],
      environment: 'arctic',
      tierId: 'easy',
      monsters: [goblin],
      rules: modernEncounterRules,
      rng: () => 0,
      coverage: { tagged: 1456, total: 4571 },
    });
    expect(out.creatures).toEqual([]);
    expect(out.notes.join(' ')).toContain('1456 of 4571');
  });

  it('notes an unknown tier', () => {
    const out = drawEncounter({
      partyLevels: [1],
      environment: 'forest',
      tierId: 'novel',
      monsters: [goblin],
      rules: classicEncounterRules,
      rng: () => 0,
    });
    expect(out.notes.join(' ')).toContain('Unknown difficulty tier');
  });
});

describe('rowLabel / rangeLabel (N4.3 entity-page rendering)', () => {
  it('labels a coins row, a gems row and a magic-item row', () => {
    expect(rowLabel({ min: 1, max: 30, coins: { cp: '5d6' } })).toBe('5d6 cp');
    expect(rowLabel({ min: 7, max: 16, gems: { type: 10, amount: '2d6' } })).toBe('2d6 × 10 gp gems');
    expect(rowLabel({ min: 37, max: 44, magicItems: [{ type: 'A', amount: '1d6' }] })).toBe('magic item (table A) × 1d6');
  });

  it('labels an XDMG randomByLevel ref and a typeTable ref honestly', () => {
    expect(rowLabel({ min: 1, max: 100, magicItems: [{ type: 'randomByLevel', amount: '1d4-1' }] })).toBe('magic item (by character level) × 1d4-1');
    expect(rowLabel({ min: 1, max: 100, magicItems: [{ typeTable: [{ min: 1, max: 100, type: 'A' }] }] })).toBe('magic item (table rolled)');
  });

  it('labels an empty outcome row with a dash', () => {
    expect(rowLabel({ min: 1, max: 6 })).toBe('—');
  });

  it('formats d100 ranges', () => {
    expect(rangeLabel(1, 30)).toBe('1–30');
    expect(rangeLabel(42, 42)).toBe('42');
    expect(rangeLabel(7)).toBe('7');
  });
});
