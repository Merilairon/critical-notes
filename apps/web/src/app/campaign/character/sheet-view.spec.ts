import { describe, expect, it } from 'vitest';
import {
  abilityChips,
  abilityRows,
  abilitiesHeadingChips,
  castingRows,
  classLine,
  classSpellGateOf,
  describeRestChanges,
  describeTrackingChanges,
  digestLine,
  exhaustionCapOf,
  hasSpells,
  maxSlotLevelOf,
  pdfPageOptions,
  preparedMarkerForRow,
  preparedMarkerOf,
  preparedTotalOf,
  restViewOf,
  saveRows,
  sectionChips,
  shortRestHint,
  skillRows,
  slotCells,
  spellGateOf,
  spellName,
  storedPreparedByClassOf,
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
  it('uses the builder grammar, so a marker stays a marker on the saved sheet (D9)', () => {
    const derived = {
      warnings: [
        { code: 'weapon-mastery', message: 'a mastery entry is not checked', field: 'features' },
        { code: 'species-trait', message: 'a trait effect is not checked', field: 'features' },
      ],
    };
    const { warnings, notChecked } = warningViews(derived);
    expect(warnings).toEqual([]);
    expect(notChecked.map((w) => w.message)).toEqual(['a mastery entry is not checked', 'a trait effect is not checked']);
  });
});

describe('section chips (§6.1: the finding sits on its field)', () => {
  const derived = {
    warnings: [
      { code: 'creation-step-missing', message: 'no species chosen', field: 'speciesUid' },
      { code: 'skill-choices-missing', message: '2 skill choices not made', field: 'skills' },
      { code: 'special-equipment', message: 'a typed item is not checked', field: 'equipment[0].uid' },
      { code: 'method-violation', message: 'the base scores spend 30 points', field: 'baseAbilities' },
      { code: 'ability-score-missing', message: 'con is not set, so hp cannot be computed', field: 'baseAbilities.con' },
      { code: 'hp-method-missing', message: 'level 3 has no hp method choice', field: 'hpMethod' },
      { code: 'creation-step-missing', message: 'no species chosen again', field: null },
    ],
  };
  it('groups the findings of each section onto its heading', () => {
    expect(sectionChips(derived, 'identity').map((w) => w.message)).toEqual(['no species chosen']);
    expect(sectionChips(derived, 'skills').map((w) => w.message)).toEqual(['2 skill choices not made']);
    expect(sectionChips(derived, 'equipment').map((w) => w.notChecked)).toEqual([true]);
    expect(sectionChips(derived, 'spells')).toEqual([]);
  });
  it('puts an ability-score finding on its ability cell, the rest on the Abilities heading', () => {
    expect(abilityChips(derived, 'con').map((w) => w.message)).toEqual(['con is not set, so hp cannot be computed']);
    expect(abilityChips(derived, 'str')).toEqual([]);
    expect(abilitiesHeadingChips(derived).map((w) => w.message)).toEqual(['the base scores spend 30 points']);
  });
  it('leaves findings without a section (hp, ac) to the complete bottom list only', () => {
    const all = [...warningViews(derived).warnings, ...warningViews(derived).notChecked];
    const chipped = [
      ...sectionChips(derived, 'identity'),
      ...sectionChips(derived, 'skills'),
      ...sectionChips(derived, 'equipment'),
      ...abilityChips(derived, 'con'),
      ...abilitiesHeadingChips(derived),
    ];
    const messages = new Set(chipped.map((w) => w.message));
    expect(all.filter((w) => !messages.has(w.message)).map((w) => w.message)).toEqual([
      'level 3 has no hp method choice',
      'no species chosen again',
    ]);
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

describe('the rest view (C3.4)', () => {
  const REST = {
    slots: { max: [2, 1], spent: [1, 0] },
    pact: { max: 2, slotLevel: 1, spent: 1 },
    hitDice: [{ classUid: 'class:bladeslinger|tst', name: 'Bladeslinger', faces: 10, max: 3, spent: 1 }],
    resources: [{ classUid: 'class:bladeslinger|tst', className: 'Bladeslinger', key: 'rage', label: 'Rage', max: 2, spent: 1, short: 'none' }],
  };

  it('reads the stored view tolerantly: absent means the empty view, never a guess', () => {
    expect(restViewOf(sheet()).slots.max).toEqual([]);
    expect(restViewOf(sheet({ rest: REST }))).toBe(REST);
  });

  it('hints the short-rest recovery of a resource', () => {
    expect(shortRestHint('all')).toBe('all uses return on a short rest');
    expect(shortRestHint('single')).toBe('one use returns on a short rest');
    expect(shortRestHint('none')).toBe('returns on a long rest only');
  });

  it('says only the pools whose spent count moved', () => {
    const prev = sheet({ rest: REST });
    const next = sheet({
      rest: {
        ...REST,
        slots: { max: [2, 1], spent: [0, 0] },
        resources: [{ ...REST.resources[0]!, spent: 0 }],
      },
    });
    const text = describeRestChanges('Wren', prev, next);
    expect(text).toBe('Wren: 1st-level slots 0 of 2 spent. Wren: Rage 0 of 2 spent.');
  });

  it('covers pact slots and hit dice', () => {
    const prev = sheet({ rest: REST });
    const next = sheet({ rest: { ...REST, pact: { ...REST.pact, spent: 0 }, hitDice: [{ ...REST.hitDice[0]!, spent: 0 }] } });
    const text = describeRestChanges('Wren', prev, next);
    expect(text).toContain('Wren: pact slots 0 of 2 spent.');
    expect(text).toContain('Wren: Bladeslinger hit dice 0 of 3 spent.');
  });

  it('is quiet when nothing changed, and on the first load', () => {
    expect(describeRestChanges('Wren', sheet({ rest: REST }), sheet({ rest: REST }))).toBe('');
    expect(describeRestChanges('Wren', null, sheet({ rest: REST }))).toBe('');
    expect(describeRestChanges('Wren', sheet(), sheet())).toBe('');
  });
});

describe('the spells section timing markers and the re-prepare gate (1.6.2, C7.4)', () => {
  const rows = (spellcasting: unknown) => castingRows({ spellcasting });

  it('castingRows reads both snapshot shapes and stays tolerant of absent fields', () => {
    // The object-with-classes shape (current) and the plain list (a sheet stored before the align fix)
    const current = rows({ classes: [{ classUid: 'class:wizard|phb', ability: 'int', saveDC: '13', attackBonus: '+5', prepared: 4, preparedChange: 'restLong', knownFixed: 6 }] });
    expect(current).toHaveLength(1);
    expect(current[0]).toMatchObject({ classUid: 'class:wizard|phb', saveDC: 13, attackBonus: 5, prepared: 4, preparedChange: 'restLong', knownFixed: 6 });
    const legacy = rows([{ classUid: 'class:wizard|phb', ability: 'int', saveDC: 13, attackBonus: 5 }]);
    expect(legacy[0]).toMatchObject({ prepared: null, preparedChange: null, known: null });
    expect(rows({ classes: [{ ability: 'int' }] })).toEqual([]); // no classUid, no row
    expect(rows(undefined)).toEqual([]);
  });

  it('spellGateOf shares the engine gate: allowed, warned (mixed timing, D38), refused', () => {
    expect(spellGateOf(rows({ classes: [{ classUid: 'a', prepared: 4, preparedChange: 'restLong' }] }))).toBe('allowed');
    expect(
      spellGateOf(
        rows({
          classes: [
            { classUid: 'a', prepared: 4, preparedChange: 'restLong' },
            { classUid: 'b', prepared: 2, preparedChange: 'level' },
          ],
        }),
      ),
    ).toBe('warned');
    expect(spellGateOf(rows({ classes: [{ classUid: 'a', prepared: 4, preparedChange: 'level' }] }))).toBe('refused');
    expect(spellGateOf(rows({ classes: [{ classUid: 'a', prepared: null, preparedChange: null }] }))).toBe('refused'); // a non-caster
    expect(spellGateOf([])).toBe('refused');
  });

  it('preparedTotalOf sums the flat list count (D38) and maxSlotLevelOf reads slots and pact', () => {
    const mixed = rows({
      classes: [
        { classUid: 'a', prepared: 4, preparedChange: 'restLong' },
        { classUid: 'b', prepared: 2, preparedChange: 'level' },
        { classUid: 'c', prepared: null, preparedChange: null },
      ],
    });
    expect(preparedTotalOf(mixed)).toBe(6);
    expect(maxSlotLevelOf({ slots: [2, 1, 0, 0, 0, 0, 0, 0, 0] })).toBe(2);
    expect(maxSlotLevelOf({ slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pact: { slots: 1, level: 3 } })).toBe(3);
    expect(maxSlotLevelOf({})).toBe(0);
  });

  it('preparedMarkerOf is honest per gate (design lines 205/206)', () => {
    expect(preparedMarkerOf('allowed', true)).toBe('Prepared spells re-prepare on a long rest.');
    expect(preparedMarkerOf('warned', true)).toContain('Mixed timing');
    expect(preparedMarkerOf('refused', true)).toBe('Prepared spells change only at level-up.');
    expect(preparedMarkerOf('refused', false)).toBeNull(); // a non-caster: no marker at all
  });
});

describe('the per-class prepared reads (1.6.3, C8.4, D41)', () => {
  const rows = (spellcasting: unknown) => castingRows({ spellcasting });
  const sheetWith = (spells: unknown) => ({ build: { spells } }) as SheetDto;

  it('classSpellGateOf answers per row: allowed only for a restLong prepared caster', () => {
    const [restLong, level, nonCaster] = rows({
      classes: [
        { classUid: 'a', prepared: 4, preparedChange: 'restLong' },
        { classUid: 'b', prepared: 2, preparedChange: 'level' },
        { classUid: 'c', prepared: null, preparedChange: null },
      ],
    });
    expect(classSpellGateOf(restLong!)).toBe('allowed');
    expect(classSpellGateOf(level!)).toBe('refused');
    expect(classSpellGateOf(nonCaster!)).toBe('refused');
  });

  it('preparedMarkerForRow carries each class its own timing and none for a non-caster', () => {
    const [restLong, level, nonCaster] = rows({
      classes: [
        { classUid: 'a', prepared: 4, preparedChange: 'restLong' },
        { classUid: 'b', prepared: 2, preparedChange: 'level' },
        { classUid: 'c', prepared: null, preparedChange: null },
      ],
    });
    expect(preparedMarkerForRow(restLong!)).toBe('Prepared spells re-prepare on a long rest.');
    expect(preparedMarkerForRow(level!)).toBe('Prepared spells change only at level-up.');
    expect(preparedMarkerForRow(nonCaster!)).toBeNull();
  });

  it('castingRows carries preparedUids tolerantly (absent on old snapshots reads empty)', () => {
    const withUids = rows({ classes: [{ classUid: 'a', prepared: 2, preparedChange: 'restLong', preparedUids: ['spell:x|phb'] }] });
    expect(withUids[0]!.preparedUids).toEqual(['spell:x|phb']);
    const without = rows({ classes: [{ classUid: 'a', prepared: 2, preparedChange: 'restLong' }] });
    expect(without[0]!.preparedUids).toEqual([]);
  });

  it('storedPreparedByClassOf mirrors the engine migration read exactly', () => {
    const casters = rows({
      classes: [
        { classUid: 'class:a|phb', prepared: 4, preparedChange: 'restLong' },
        { classUid: 'class:b|phb', prepared: 2, preparedChange: 'restLong' },
      ],
    });
    // A stored map wins; a prepared caster absent from it reads empty
    expect(
      storedPreparedByClassOf(sheetWith({ preparedByClass: { 'class:a|phb': ['spell:x|phb'] }, prepared: ['spell:flat|phb'] }), casters),
    ).toEqual({ 'class:a|phb': ['spell:x|phb'], 'class:b|phb': [] });
    // No map + a flat list: a single prepared caster inherits it silently
    const single = rows({ classes: [{ classUid: 'class:a|phb', prepared: 4, preparedChange: 'restLong' }] });
    expect(storedPreparedByClassOf(sheetWith({ prepared: ['spell:flat|phb'] }), single)).toEqual({ 'class:a|phb': ['spell:flat|phb'] });
    // No map + a flat list on a multiclass build: the FIRST prepared caster inherits (the server's
    // spell-prepared-legacy-map warning rides the stored sheet; this read never migrates silently)
    expect(storedPreparedByClassOf(sheetWith({ prepared: ['spell:flat|phb'] }), casters)).toEqual({
      'class:a|phb': ['spell:flat|phb'],
      'class:b|phb': [],
    });
    // An empty {} is no map (the same hasMap predicate the validator and the write paths use)
    expect(storedPreparedByClassOf(sheetWith({ preparedByClass: {}, prepared: ['spell:flat|phb'] }), casters)).toEqual({
      'class:a|phb': ['spell:flat|phb'],
      'class:b|phb': [],
    });
    // No prepared casters: no entries, whatever is stored
    expect(storedPreparedByClassOf(sheetWith({ prepared: ['spell:flat|phb'] }), rows({ classes: [] }))).toEqual({});
    // A legacy build without the spells key reads empty lists, never a guess
    expect(storedPreparedByClassOf(sheetWith(undefined), casters)).toEqual({ 'class:a|phb': [], 'class:b|phb': [] });
  });
});
