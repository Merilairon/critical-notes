import type { ListItemDto } from '@cn/shared';
import { applyFilters, filterOptions, filtersFor, parseFilterParams, sortItems } from './list-filters';

const item = (name: string, source: string, summary: Record<string, unknown>): ListItemDto => ({
  uid: `spell:${name.toLowerCase()}|${source.toLowerCase()}`,
  name,
  source,
  page: null,
  edition: 'classic',
  badge: null,
  summary,
  hasImage: false,
  hasToken: false,
  origin: 'official',
  alsoPrintedAs: [],
});

const spells = [
  item('Fireball', 'PHB', { level: 3, school: 'Evocation', classes: ['Wizard', 'Sorcerer'] }),
  item('Light', 'PHB', { level: 0, school: 'Evocation', classes: ['Wizard', 'Cleric'] }),
  item('Bless', 'PHB', { level: 1, school: 'Enchantment', classes: ['Cleric'] }),
  item('Éclair', 'TST', { level: 1, school: 'Evocation', classes: [] }),
];

describe('reference list filters', () => {
  const defs = filtersFor('spell');

  it('parses {@filter}-style params case-insensitively, including ; separators', () => {
    const active = parseFilterParams({ level: '1;3', class: 'Wizard', unknown: 'x' }, defs);
    expect([...active['level']!]).toEqual(['1', '3']);
    expect([...active['class']!]).toEqual(['wizard']);
    expect(active['unknown']).toBeUndefined();
  });

  it('filters by facets (AND across facets, OR within) and diacritic-insensitive name search', () => {
    expect(applyFilters(spells, defs, parseFilterParams({ level: '1,3', class: 'wizard' }, defs), '').map((s) => s.name)).toEqual(['Fireball']);
    expect(applyFilters(spells, defs, {}, 'ecl').map((s) => s.name)).toEqual(['Éclair']);
    expect(applyFilters(spells, defs, parseFilterParams({ source: 'tst' }, defs), '').map((s) => s.name)).toEqual(['Éclair']);
  });

  it('builds sorted options with labels', () => {
    const level = defs.find((d) => d.key === 'level')!;
    expect(filterOptions(spells, level).map((o) => o.label)).toEqual(['Cantrip', 'Level 1', 'Level 3']);
  });

  it('sorts by level then name, both directions', () => {
    expect(sortItems(spells, 'level', 1).map((s) => s.name)).toEqual(['Light', 'Bless', 'Éclair', 'Fireball']);
    expect(sortItems(spells, 'name', -1)[0]!.name).toBe('Light');
  });
});

describe('loot and name table filters (N4.3)', () => {
  const loot = [
    item('Challenge 0-4', 'DMG', { family: 'hoard', crMin: 0, crMax: 4 }),
    item('Challenge 5-10', 'DMG', { family: 'hoard', crMin: 5, crMax: 10 }),
    item('10 gp Gemstones', 'DMG', { family: 'gems', type: 10 }),
    item('Magic Item Table A', 'DMG', { family: 'magicItems', type: 'A' }),
    item('Challenge 17+', 'DMG', { family: 'hoard', crMin: 17 }),
  ];
  const names = [item('Dragonborn', 'XGE', { options: ['Female', 'Male'] }), item('Dwarf', 'XGE', { options: [''] })];

  it('filters loot tables by family, CR band and type with honest labels', () => {
    const defs = filtersFor('loottable');
    expect(applyFilters(loot, defs, parseFilterParams({ family: 'hoard' }, defs), '').map((i) => i.name)).toEqual(['Challenge 0-4', 'Challenge 5-10', 'Challenge 17+']);
    expect(applyFilters(loot, defs, parseFilterParams({ cr: '5-10' }, defs), '').map((i) => i.name)).toEqual(['Challenge 5-10']);
    expect(applyFilters(loot, defs, parseFilterParams({ type: 'a' }, defs), '').map((i) => i.name)).toEqual(['Magic Item Table A']);
    const cr = defs.find((d) => d.key === 'cr')!;
    expect(filterOptions(loot, cr).map((o) => o.label)).toEqual(['CR 0-4', 'CR 5-10', 'CR 17+']);
    const type = defs.find((d) => d.key === 'type')!;
    expect(filterOptions(loot, type).map((o) => o.label)).toEqual(['10 gp', 'Table A']);
  });

  it('filters name tables by option', () => {
    const defs = filtersFor('nametable');
    expect(applyFilters(names, defs, parseFilterParams({ option: 'female' }, defs), '').map((i) => i.name)).toEqual(['Dragonborn']);
  });
});
