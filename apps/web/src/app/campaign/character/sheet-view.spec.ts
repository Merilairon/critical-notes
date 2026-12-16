import { describe, expect, it } from 'vitest';
import {
  abilityRows,
  classLine,
  describeTrackingChanges,
  digestLine,
  exhaustionCapOf,
  hasSpells,
  pdfPageOptions,
  saveRows,
  skillRows,
  slotCells,
  spellName,
  warningsSummary,
  warningViews,
  type OptionsDto,
  type SheetDto,
} from './sheet-view';

/** A small legal-shaped sheet; every name and number invented for the test (no rules text). */
const sheet = (over: Record<string, unknown> = {}): SheetDto =>
  ({
    pageId: 'p1',
    revision: 3,
    ruleset: '2014',
    sheetVersion: 1,
    build: {
      classes: [{ classUid: 'class:wizard|phb', level: 1 }],
      speciesUid: 'race:human|phb',
      backgroundUid: 'background:acolyte|phb',
      spells: { cantrips: ['spell:fire bolt|phb'], known: [], prepared: ['spell:magic missile|phb'] },
    },
    derived: {
      level: 1,
      proficiencyBonus: 2,
      abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
      saves: { str: -1, dex: 2, con: 2, int: 5, wis: 3, cha: 0 },
      skills: { arcana: 5, perception: 1, 'sleight of hand': 6 },
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [{ classUid: 'class:wizard|phb', ability: 'int', saveDC: 13, attackBonus: 5 }],
      features: [{ name: 'A Test Feature', level: 1 }],
      tools: ['kit'],
      languages: ['common'],
      warnings: [
        { code: 'creation-step-missing', message: 'no species chosen', field: 'speciesUid' },
        { code: 'special-equipment', message: 'a typed item is not checked', field: 'equipment' },
      ],
    },
    deathSaves: { successes: 1, failures: 2 },
    conditions: [{ uid: 'condition:poisoned|phb' }],
    exhaustion: 0,
    concentration: 'a test spell',
    ...over,
  }) as SheetDto;

const options: OptionsDto = {
  ruleset: '2014',
  classes: [{ uid: 'class:wizard|phb', name: 'Wizard', source: 'phb', edition: 'classic' }],
  species: [{ uid: 'race:human|phb', name: 'Human', source: 'phb', edition: 'classic' }],
  backgrounds: [{ uid: 'background:acolyte|phb', name: 'Acolyte', source: 'phb', edition: 'classic' }],
  feats: [],
  spells: [{ uid: 'spell:fire bolt|phb', name: 'A Test Cantrip', source: 'phb', edition: 'classic' }],
  optionalFeatures: [],
  conditions: [{ uid: 'condition:poisoned|phb', name: 'Poisoned', source: 'phb', edition: 'classic' }],
};

describe('digestLine', () => {
  it('builds the collapsed-sheet digest from the facet values', () => {
    expect(digestLine({ hpCurrent: 24, hpMax: 31, ac: 16, classes: [{ level: 5 }] })).toBe('HP 24/31 · AC 16 · Level 5');
  });
  it('leaves out missing parts and sums multiclass levels', () => {
    expect(digestLine({ classes: [{ level: 2 }, { level: 3 }] })).toBe('Level 5');
    expect(digestLine(null)).toBe('');
  });
});

describe('exhaustionCapOf', () => {
  it('reads the cap through the ruleset abstraction', () => {
    expect(exhaustionCapOf('2014')).toBe(6);
    expect(exhaustionCapOf('2024')).toBe(10);
  });
});

describe('warningViews and warningsSummary', () => {
  it('splits △ warnings from ◇ not-checked entries and keeps the order', () => {
    const { warnings, notChecked } = warningViews(sheet().derived);
    expect(warnings.map((w) => w.message)).toEqual(['no species chosen']);
    expect(warnings[0]!.field).toBe('speciesUid');
    expect(notChecked.map((w) => w.message)).toEqual(['a typed item is not checked']);
  });
  it('summarises for the header line', () => {
    expect(warningsSummary(sheet().derived)).toBe('1 warning · 1 not checked');
    expect(warningsSummary({})).toBe('');
  });
});

describe('derived rows', () => {
  it('gives every ability its score, modifier and the arithmetic as title text', () => {
    const rows = abilityRows(sheet().derived);
    expect(rows.find((r) => r.key === 'int')!).toMatchObject({ score: 16, mod: 3 });
    expect(rows.find((r) => r.key === 'str')!.why).toContain('modifier -1');
  });
  it('marks the proficient saves from the totals', () => {
    const rows = saveRows(sheet().derived);
    expect(rows.filter((r) => r.proficient).map((r) => r.key)).toEqual(['int', 'wis']);
    expect(rows.find((r) => r.key === 'int')!.why).toContain('+ proficiency +2');
  });
  it('marks skills ●/◐/○ from the totals against the proficiency bonus', () => {
    const rows = skillRows(sheet().derived);
    expect(rows.find((r) => r.name === 'arcana')!.mark).toBe('proficient'); // 5 = int mod +3 + PB +2
    expect(rows.find((r) => r.name === 'perception')!.mark).toBe('none'); // 1 = wis mod +1, no proficiency
    expect(rows.find((r) => r.name === 'sleight of hand')!.mark).toBe('expertise'); // 6 = dex mod +2 + 2 × PB
  });
  it('lists only slot levels that have slots', () => {
    expect(slotCells([2, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual([{ label: '1st', n: 2 }]);
    expect(slotCells(undefined)).toEqual([]);
  });
});

describe('classLine and spellName', () => {
  it('names the classes, background and species from the options vocabulary', () => {
    expect(classLine(sheet(), options)).toBe('Wizard 1 · Acolyte · Human');
  });
  it('falls back to the raw uid when the options are missing (honest, never guessed)', () => {
    expect(classLine(sheet(), null)).toContain('class:wizard|phb');
    expect(spellName('spell:unknown|phb', options.spells)).toBe('spell:unknown|phb');
  });
});

describe('the PDF page list', () => {
  it('offers the spells page only to a character with spells or slots (C0.6 D6)', () => {
    expect(pdfPageOptions(sheet()).map((o) => o.value)).toEqual(['all', '1', '1-2', '3']);
    const nonCaster = sheet({
      build: { classes: [{ classUid: 'class:fighter|phb', level: 1 }] },
      derived: { level: 1, slots: [], spellcasting: [], warnings: [] },
    });
    expect(hasSpells(nonCaster)).toBe(false);
    expect(pdfPageOptions(nonCaster).map((o) => o.value)).toEqual(['all', '1', '1-2']);
  });
});

describe('describeTrackingChanges', () => {
  it('says only the diffs, never the whole sheet', () => {
    const prev = sheet();
    const next = sheet({ deathSaves: { successes: 2, failures: 2 }, revision: 4 });
    expect(describeTrackingChanges('Wren', prev, next)).toBe('Wren: 2 successes, 2 failures.');
  });
  it('covers conditions, exhaustion and concentration', () => {
    const prev = sheet({ conditions: [{ uid: 'condition:poisoned|phb' }], exhaustion: 1, concentration: '' });
    const next = sheet({ conditions: [], exhaustion: 0, concentration: 'a test spell' });
    const text = describeTrackingChanges('Wren', prev, next);
    expect(text).toContain('Wren is no longer poisoned');
    expect(text).toContain('Wren: exhaustion eased to 0');
    expect(text).toContain('Wren concentrates on a test spell');
  });
  it('is quiet when nothing changed', () => {
    expect(describeTrackingChanges('Wren', sheet(), sheet())).toBe('');
  });
  it('is quiet on the first load (no previous sheet)', () => {
    expect(describeTrackingChanges('Wren', null, sheet())).toBe('');
  });
});
