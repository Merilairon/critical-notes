/**
 * The rest computation (C3.4) unit tests: the recovery tables of both rulesets against the Game Designer's
 * numbers (the book text quoted in ruleset/character.ts), the data-driven association (columns and feature
 * refs), the honest gaps, and the spend validation. All content is synthetic and invented here.
 */
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../src/dataset/build';
import { indexCharacterContent, readClass, restViewOf, applyRest, validateSpent, mergeSpent, type CharacterContent, type ClassOptions, type RestSpent } from '../src/character/index';
import { RULESET_2014, RULESET_2024 } from '../src/ruleset/index';
import type { CharacterRules } from '../src/ruleset/character';
import type { CharacterBuild, DerivedSheet } from '../src/character/build';

/** Numeric-string cells, like the real Rages column; 'Unlimited' at level 20 like the 2014 barbarian. */
const RAGES = ['2', '2', '3', '3', '3', '4', '4', '4', '4', '4', '4', '5', '5', '5', '5', '5', '6', '6', '6', 'Unlimited'];
const KI = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const CD24 = [0, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4];

const warblade = {
  name: 'Warblade',
  source: 'TST',
  hd: { number: 1, faces: 10 },
  proficiency: ['str', 'con'],
  classTableGroups: [
    {
      title: 'Resources',
      colLabels: ['Rages', 'Ki Points', 'Focus Points', 'Sorcery Points', 'Channel Divinity', '{@filter Cantrips|spells|level=0}'],
      rows: Array.from({ length: 20 }, (_, i) => [RAGES[i], KI[i], KI[i], KI[i], CD24[i], 3]),
    },
  ],
  classFeatures: ['Bardic Inspiration|Warblade|TST|1', 'Channel Divinity|Warblade|TST|2', 'War Cry|Warblade|TST|1'],
};

/** No Channel Divinity column: the 2014 byClass table is the only maximum source for this class. */
const cleric = {
  name: 'Cleric',
  source: 'TST',
  hd: { number: 1, faces: 8 },
  proficiency: ['wis', 'cha'],
  classFeatures: ['Channel Divinity|Cleric|TST|2', 'Spellcasting|Cleric|TST|1'],
};

const paladin = {
  name: 'Paladin',
  source: 'TST',
  hd: { number: 1, faces: 10 },
  proficiency: ['wis', 'cha'],
  classFeatures: ['Channel Divinity|Paladin|TST|3'],
};

const files = [
  { path: 'class/class-warblade.json', json: { class: [warblade], classFeature: [{ name: 'Bardic Inspiration', className: 'Warblade', classSource: 'TST', level: 1, source: 'TST' }, { name: 'Channel Divinity', className: 'Warblade', classSource: 'TST', level: 2, source: 'TST' }, { name: 'War Cry', className: 'Warblade', classSource: 'TST', level: 1, source: 'TST' }] } },
  { path: 'class/class-cleric.json', json: { class: [cleric], classFeature: [{ name: 'Channel Divinity', className: 'Cleric', classSource: 'TST', level: 2, source: 'TST' }, { name: 'Spellcasting', className: 'Cleric', classSource: 'TST', level: 1, source: 'TST' }] } },
  { path: 'class/class-paladin.json', json: { class: [paladin], classFeature: [{ name: 'Channel Divinity', className: 'Paladin', classSource: 'TST', level: 3, source: 'TST' }] } },
];

interface Fixture {
  content: CharacterContent;
  options: (ruleset: '2014' | '2024') => Map<string, ClassOptions>;
  uid: (name: string) => string;
}

function buildFixture(): Fixture {
  const { entities } = buildDataset(files);
  const content = indexCharacterContent(entities);
  const uid = (name: string) => content.classes.find((c) => c.name === name)!.uid;
  const options = (ruleset: '2014' | '2024') => {
    const r = ruleset === '2014' ? RULESET_2014 : RULESET_2024;
    return new Map(content.classes.map((e) => [e.uid, readClass(e, content, r)]));
  };
  return { content, options, uid };
}

const fx = buildFixture();

/** A resolver over the fixture's class options for one ruleset. */
const resolver = (ruleset: '2014' | '2024') => {
  const map = fx.options(ruleset);
  return (uid: string) => map.get(uid) ?? null;
};

const build = (classes: { name: string; level: number }[]): CharacterBuild => ({
  classes: classes.map((c) => ({ classUid: fx.uid(c.name), level: c.level })),
});

const derived = (over: Partial<Pick<DerivedSheet, 'slots' | 'pact' | 'abilities'>> = {}): Pick<DerivedSheet, 'slots' | 'pact' | 'abilities'> => ({
  slots: [2, 1],
  pact: null,
  abilities: { cha: 16 },
  ...over,
});

const rulesOf = (ruleset: '2014' | '2024'): CharacterRules => (ruleset === '2014' ? RULESET_2014 : RULESET_2024).character;

describe('the class-table column reader (C3.4)', () => {
  it('reads int and numeric-string cells, nulls non-numeric cells, skips {@tag} labels', () => {
    const options = resolver('2014')(fx.uid('Warblade'))!;
    expect(options.resourceColumns['rages']?.[0]).toBe(2); // numeric string cell
    expect(options.resourceColumns['rages']?.[19]).toBeNull(); // 'Unlimited'
    expect(options.resourceColumns['ki points']?.[1]).toBe(2); // int cell
    expect(options.resourceColumns['channel divinity']?.[5]).toBe(3);
    expect(Object.keys(options.resourceColumns).some((k) => k.includes('cantrips'))).toBe(false); // {@filter} label skipped
  });
});

describe('restViewOf: the maxima (C3.4)', () => {
  it('derives slots, pact and hit dice, clamping spent into range', () => {
    const view = restViewOf({
      build: build([{ name: 'Warblade', level: 3 }]),
      derived: derived({ pact: { slots: 2, slotLevel: 2 } }),
      spent: { slots: [5, 0], pact: 9, hitDice: [{ classUid: fx.uid('Warblade'), spent: 99 }] },
      resolveClass: resolver('2014'),
      rules: rulesOf('2014'),
    });
    expect(view.slots).toEqual({ max: [2, 1], spent: [2, 0] }); // clamped to the maxima
    expect(view.pact).toEqual({ max: 2, slotLevel: 2, spent: 2 });
    expect(view.hitDice).toEqual([{ classUid: fx.uid('Warblade'), name: 'Warblade', faces: 10, max: 3, spent: 3 }]);
  });

  it('reads the rage maximum from the Rages column and skips the Unlimited level', () => {
    const at = (level: number) =>
      restViewOf({ build: build([{ name: 'Warblade', level }]), derived: derived(), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') }).resources.find((r) => r.key === 'rage');
    expect(at(1)).toMatchObject({ max: 2, label: 'Rage', short: 'none' });
    expect(at(6)).toMatchObject({ max: 4 });
    expect(at(20)).toBeUndefined(); // 'Unlimited' — not tracked, an honest gap
  });

  it('uses the ruleset\'s own column label for ki (Ki Points 2014, Focus Points 2024)', () => {
    const view14 = restViewOf({ build: build([{ name: 'Warblade', level: 2 }]), derived: derived(), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') });
    const view24 = restViewOf({ build: build([{ name: 'Warblade', level: 2 }]), derived: derived(), spent: {}, resolveClass: resolver('2024'), rules: rulesOf('2024') });
    expect(view14.resources.find((r) => r.key === 'ki')).toMatchObject({ label: 'Ki Points', max: 2, short: 'all' });
    expect(view24.resources.find((r) => r.key === 'ki')).toMatchObject({ label: 'Focus Points', max: 2, short: 'all' });
  });

  it('derives bardic inspiration from the feature and the Charisma modifier (minimum 1)', () => {
    const view = restViewOf({ build: build([{ name: 'Warblade', level: 3 }]), derived: derived({ abilities: { cha: 16 } }), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') });
    expect(view.resources.find((r) => r.key === 'inspiration')).toMatchObject({ max: 3, short: 'none' }); // Cha 16 → +3
    const low = restViewOf({ build: build([{ name: 'Warblade', level: 3 }]), derived: derived({ abilities: { cha: 8 } }), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') });
    expect(low.resources.find((r) => r.key === 'inspiration')).toMatchObject({ max: 1 }); // minimum once
    const gate3 = restViewOf({ build: build([{ name: 'Warblade', level: 3 }]), derived: derived(), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') });
    const gate5 = restViewOf({ build: build([{ name: 'Warblade', level: 5 }]), derived: derived(), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') });
    expect(gate3.resources.find((r) => r.key === 'inspiration')?.short).toBe('none');
    expect(gate5.resources.find((r) => r.key === 'inspiration')?.short).toBe('all'); // Font of Inspiration, level 5
  });

  it('tracks 2014 channel divinity from the feature ref\'s class table, and nowhere else', () => {
    const view = (name: string, level: number) =>
      restViewOf({ build: build([{ name, level }]), derived: derived(), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') }).resources.find((r) => r.key === 'channelDivinity');
    expect(view('Cleric', 1)).toBeUndefined(); // not yet gained
    expect(view('Cleric', 2)).toMatchObject({ max: 1, short: 'all' });
    expect(view('Cleric', 6)).toMatchObject({ max: 2 });
    expect(view('Cleric', 18)).toMatchObject({ max: 3 });
    expect(view('Paladin', 2)).toBeUndefined();
    expect(view('Paladin', 3)).toMatchObject({ max: 1 });
    expect(view('Warblade', 5)).toBeUndefined(); // no byClass table for Warblade — an honest gap
  });

  it('tracks 2024 channel divinity from the class-table column', () => {
    const view = (name: string, level: number) =>
      restViewOf({ build: build([{ name, level }]), derived: derived(), spent: {}, resolveClass: resolver('2024'), rules: rulesOf('2024') }).resources.find((r) => r.key === 'channelDivinity');
    expect(view('Warblade', 1)).toBeUndefined(); // column cell 0 — not yet gained
    expect(view('Warblade', 2)).toMatchObject({ max: 2, short: 'single' });
    expect(view('Warblade', 6)).toMatchObject({ max: 3 });
    expect(view('Cleric', 6)).toBeUndefined(); // no column on this class — an honest gap
  });

  it('tracks nothing for a class the data no longer has', () => {
    const view = restViewOf({ build: { classes: [{ classUid: 'class:gone|tst', level: 3 }] }, derived: derived(), spent: {}, resolveClass: resolver('2014'), rules: rulesOf('2014') });
    expect(view.hitDice).toEqual([]);
    expect(view.resources).toEqual([]);
  });
});

describe('applyRest: the recovery tables (C3.4)', () => {
  // Level 4: below the Font of Inspiration gate (level 5), so inspiration keeps its base short recovery.
  const spentView = (ruleset: '2014' | '2024', level = 4) =>
    restViewOf({
      build: build([{ name: 'Warblade', level }]),
      derived: derived({ pact: { slots: 2, slotLevel: 2 } }),
      spent: {
        slots: [2, 1],
        pact: 2,
        hitDice: [{ classUid: fx.uid('Warblade'), spent: level }],
        resources: [
          { classUid: fx.uid('Warblade'), key: 'rage', spent: 3 },
          { classUid: fx.uid('Warblade'), key: 'ki', spent: 4 },
          { classUid: fx.uid('Warblade'), key: 'sorcery', spent: 2 },
          { classUid: fx.uid('Warblade'), key: 'inspiration', spent: 2 },
          { classUid: fx.uid('Warblade'), key: 'channelDivinity', spent: 2 },
        ],
      },
      resolveClass: resolver(ruleset),
      rules: rulesOf(ruleset),
    });

  it('a long rest recovers everything in 2014, with half the hit-dice pool (minimum 1)', () => {
    const view = spentView('2014', 6);
    const after = applyRest(view, 'long', rulesOf('2014'));
    expect(after.slots).toEqual([0, 0]);
    expect(after.pact).toBe(0);
    expect(after.resources?.every((r) => r.spent === 0)).toBe(true);
    // 6 dice total, all 6 spent: half of the total is 3, so 3 come back in build order
    expect(after.hitDice).toEqual([{ classUid: fx.uid('Warblade'), spent: 3 }]);
  });

  it('a long rest recovers at least 1 hit die in 2014, and all spent dice in 2024', () => {
    const one = restViewOf({
      build: build([{ name: 'Warblade', level: 1 }]),
      derived: derived(),
      spent: { hitDice: [{ classUid: fx.uid('Warblade'), spent: 1 }] },
      resolveClass: resolver('2014'),
      rules: rulesOf('2014'),
    });
    expect(applyRest(one, 'long', rulesOf('2014')).hitDice).toEqual([{ classUid: fx.uid('Warblade'), spent: 0 }]); // floor(1/2)=0 → minimum 1
    const view24 = spentView('2024', 6);
    expect(applyRest(view24, 'long', rulesOf('2024')).hitDice).toEqual([{ classUid: fx.uid('Warblade'), spent: 0 }]); // all spent dice
  });

  it('a short rest in 2014 recovers pact slots and ki, and nothing else', () => {
    const after = applyRest(spentView('2014', 4), 'short', rulesOf('2014'));
    expect(after.slots).toEqual([2, 1]); // non-pact slots untouched
    expect(after.pact).toBe(0); // pact slots return on a short rest
    expect(after.hitDice).toEqual([{ classUid: fx.uid('Warblade'), spent: 4 }]); // hit dice are spent, not regained
    // Warblade has no 2014 channel-divinity table (an honest gap), so it is not in the list at all
    const res = Object.fromEntries(after.resources!.map((r) => [r.key, r.spent]));
    expect(res).toEqual({ rage: 3, ki: 0, sorcery: 2, inspiration: 2 });
  });

  it('a short rest in 2014 recovers all channel divinity uses (the cleric table)', () => {
    const view = restViewOf({
      build: build([{ name: 'Cleric', level: 6 }]),
      derived: derived(),
      spent: { resources: [{ classUid: fx.uid('Cleric'), key: 'channelDivinity', spent: 2 }] },
      resolveClass: resolver('2014'),
      rules: rulesOf('2014'),
    });
    expect(view.resources.find((r) => r.key === 'channelDivinity')).toMatchObject({ max: 2, short: 'all' });
    expect(applyRest(view, 'short', rulesOf('2014')).resources).toEqual([{ classUid: fx.uid('Cleric'), key: 'channelDivinity', spent: 0 }]);
  });

  it('a short rest in 2024 recovers one rage and one channel divinity use, all focus points', () => {
    const after = applyRest(spentView('2024', 4), 'short', rulesOf('2024'));
    const res = Object.fromEntries(after.resources!.map((r) => [r.key, r.spent]));
    expect(res).toEqual({ rage: 2, ki: 0, sorcery: 2, inspiration: 2, channelDivinity: 1 });
  });

  it('the Font of Inspiration gate: a level-5 bard recovers inspiration on a short rest', () => {
    const at = (level: number) => {
      const view = restViewOf({
        build: build([{ name: 'Warblade', level }]),
        derived: derived(),
        spent: { resources: [{ classUid: fx.uid('Warblade'), key: 'inspiration', spent: 2 }] },
        resolveClass: resolver('2014'),
        rules: rulesOf('2014'),
      });
      return applyRest(view, 'short', rulesOf('2014')).resources!.find((r) => r.key === 'inspiration')!.spent;
    };
    expect(at(4)).toBe(2); // before Font of Inspiration
    expect(at(5)).toBe(0); // from level 5
  });
});

describe('the pinned recovery tables (a planted wrong table fails)', () => {
  it('pins the ruleset numbers the owner confirmed', () => {
    const rule = (ruleset: CharacterRules, k: string) => ruleset.resources.find((r) => r.key === k)!;
    expect(rule(rulesOf('2014'), 'rage').short).toBe('none');
    expect(rule(rulesOf('2024'), 'rage').short).toBe('single');
    expect(rule(rulesOf('2014'), 'ki').short).toBe('all');
    expect(rule(rulesOf('2024'), 'ki').short).toBe('all');
    expect(rule(rulesOf('2014'), 'sorcery').short).toBe('none');
    expect(rule(rulesOf('2024'), 'sorcery').short).toBe('none');
    expect(rule(rulesOf('2014'), 'channelDivinity').short).toBe('all');
    expect(rule(rulesOf('2024'), 'channelDivinity').short).toBe('single');
    expect(rule(rulesOf('2014'), 'inspiration').shortAllFromLevel).toBe(5);
    expect(rulesOf('2014').longRestHitDice).toBe('half');
    expect(rulesOf('2024').longRestHitDice).toBe('all');
    expect(rulesOf('2014').shortRestPactSlots).toBe(true);
    expect(rulesOf('2024').shortRestPactSlots).toBe(true);
  });
});

describe('validateSpent and mergeSpent (the sheet-update path)', () => {
  const view = restViewOf({
    build: build([{ name: 'Warblade', level: 3 }]),
    derived: derived({ pact: { slots: 2, slotLevel: 2 } }),
    spent: {},
    resolveClass: resolver('2014'),
    rules: rulesOf('2014'),
  });

  it('accepts spends within the maxima and refuses the rest with a readable message', () => {
    expect(validateSpent(view, { slots: [2, 1], pact: 2, hitDice: [{ classUid: fx.uid('Warblade'), spent: 3 }], resources: [{ classUid: fx.uid('Warblade'), key: 'rage', spent: 2 }] })).toBeNull();
    expect(validateSpent(view, { slots: [3, 0] })).toContain('exceeds the maximum');
    expect(validateSpent(view, { pact: 3 })).toContain('Pact slots');
    expect(validateSpent(view, { hitDice: [{ classUid: fx.uid('Warblade'), spent: 4 }] })).toContain('Hit dice');
    expect(validateSpent(view, { hitDice: [{ classUid: 'class:gone|tst', spent: 1 }] })).toContain('Unknown class');
    expect(validateSpent(view, { resources: [{ classUid: fx.uid('Warblade'), key: 'rage', spent: 99 }] })).toContain('Rage');
    expect(validateSpent(view, { resources: [{ classUid: fx.uid('Cleric'), key: 'rage', spent: 1 }] })).toContain('no rage resource');
  });

  it('merges a partial input over the current state, keeping omitted fields', () => {
    const current: RestSpent = { slots: [1, 0], pact: 1, hitDice: [{ classUid: 'a', spent: 2 }], resources: [{ classUid: 'a', key: 'rage', spent: 1 }] };
    expect(mergeSpent(current, { pact: 0 })).toEqual({ slots: [1, 0], pact: 0, hitDice: [{ classUid: 'a', spent: 2 }], resources: [{ classUid: 'a', key: 'rage', spent: 1 }] });
    expect(mergeSpent({}, {})).toEqual({ slots: [], pact: 0, hitDice: [], resources: [] });
  });
});
