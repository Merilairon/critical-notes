import { describe, expect, it } from 'vitest';
import { buildDataset } from '../src/dataset/build';
import { buildSummary } from '../src/dataset/summary';
import { identityKey, isKind, kindForProp } from '../src/kinds';
import type { RawDataFile } from '../src/dataset/build';

/**
 * Synthetic loot/name data shaped like 5etools loot.json + names.json (1.7 N4.2). All content invented.
 * individual and hoard deliberately share name+source: the prop (table family) must part of the identity.
 */
const files: RawDataFile[] = [
  {
    path: 'loot.json',
    json: {
      individual: [{ name: 'Challenge 0-4', source: 'TST', crMin: 0, crMax: 4, table: [{ min: 1, max: 30, coins: { cp: '5d6' } }] }],
      hoard: [{ name: 'Challenge 0-4', source: 'TST', crMin: 0, crMax: 4, coins: { gp: '2d6' }, table: [{ min: 1, max: 6 }] }],
      gems: [{ name: '10 gp Gemstones', source: 'TST', type: 10, table: ['{@item Azurite}'] }],
      magicItems: [{ name: 'Magic Item Table A', source: 'TST', type: 'A', table: [{ min: 1, max: 50, item: '{@item Potion of Healing}' }] }],
      // Anonymous {min,max,item} rows: no name/source, so no honest entity identity — stays ignored (N4.2 notes).
      dragonMundaneItems: [{ min: 1, max: 4, item: 'A painting' }],
    },
  },
  {
    path: 'names.json',
    json: {
      name: [{ name: 'Dragonborn', source: 'TST', tables: [{ option: 'Female', diceExpression: 'd100', table: [{ min: 1, max: 2, result: 'Akra' }] }] }],
    },
  },
];

describe('loot/name kinds (1.7 N4.2)', () => {
  it('registers the kinds and resolves their props', () => {
    expect(isKind('loottable')).toBe(true);
    expect(isKind('nametable')).toBe(true);
    expect(kindForProp('individual')).toBe('loottable');
    expect(kindForProp('hoard')).toBe('loottable');
    expect(kindForProp('dragon')).toBe('loottable');
    expect(kindForProp('gems')).toBe('loottable');
    expect(kindForProp('artObjects')).toBe('loottable');
    expect(kindForProp('magicItems')).toBe('loottable');
    expect(kindForProp('name')).toBe('nametable');
    expect(kindForProp('dragonMundaneItems')).toBeUndefined();
  });

  it('parts the identity by prop: the same name+source in two families gives two entities', () => {
    const a = identityKey('individual', { name: 'Challenge 0-4', source: 'TST' });
    const b = identityKey('hoard', { name: 'Challenge 0-4', source: 'TST' });
    expect(a).not.toBe(b);
    const { entities, warnings, stats } = buildDataset(files);
    const uids = entities.map((e) => e.uid);
    expect(uids).toContain('loottable:individual|challenge 0-4|tst');
    expect(uids).toContain('loottable:hoard|challenge 0-4|tst');
    expect(uids).toContain('loottable:gems|10 gp gemstones|tst');
    expect(uids).toContain('loottable:magicitems|magic item table a|tst');
    expect(uids).toContain('nametable:name|dragonborn|tst');
    expect(warnings.filter((w) => w.includes('Duplicate'))).toEqual([]);
    expect(stats.byKind['loottable']).toBe(4);
    expect(stats.byKind['nametable']).toBe(1);
  });

  it('reads names.json (no longer FILE_SKIPped) and keeps the anonymous rows ignored', () => {
    const { stats } = buildDataset(files);
    expect(stats.ignoredProps['dragonMundaneItems']).toBe(1);
    expect(stats.ignoredProps['individual']).toBeUndefined();
    expect(stats.ignoredProps['hoard']).toBeUndefined();
    expect(stats.ignoredProps['name']).toBeUndefined();
  });

  it('summarizes what the generator UIs filter on, and keeps the roller data in the entity', () => {
    const { entities } = buildDataset(files);
    const individual = entities.find((e) => e.uid === 'loottable:individual|challenge 0-4|tst')!;
    expect(buildSummary('loottable', individual.data, individual.prop)).toMatchObject({ family: 'individual', crMin: 0, crMax: 4, type: null });
    const gems = entities.find((e) => e.uid === 'loottable:gems|10 gp gemstones|tst')!;
    expect(buildSummary('loottable', gems.data, gems.prop)).toMatchObject({ family: 'gems', type: 10 });
    const magic = entities.find((e) => e.uid === 'loottable:magicitems|magic item table a|tst')!;
    expect(buildSummary('loottable', magic.data, magic.prop)).toMatchObject({ family: 'magicItems', type: 'A' });
    const names = entities.find((e) => e.uid === 'nametable:name|dragonborn|tst')!;
    expect(buildSummary('nametable', names.data, names.prop)).toMatchObject({ options: ['Female'] });
    // The dice expressions and table rows stay in the entity data for the client-side roller
    expect(individual.data.table).toEqual([{ min: 1, max: 30, coins: { cp: '5d6' } }]);
    expect(names.data.tables).toHaveLength(1);
  });
});
