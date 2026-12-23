/**
 * Synthetic character-content dataset for the C1.3 engine tests. All names and text are invented —
 * no 5etools/WotC content, no rules text (names, uids and numbers only). Source: TST (a classic-
 * shaped test book). The engine only reads the data shapes; the ruleset carries the edition rules,
 * so one dataset exercises both rulesets (the multiclass rounding and timing constants live in
 * `ruleset/character`).
 *
 * Classes: Bladeslinger (d10 full caster, subclass at 3), Riverwarden (d8 half caster, requirements
 * wis 13), Tidecaller (d8 pact caster, requirements cha 13, prepared progression with level change),
 * Scriptorium (d6 spellbook caster, 1.6.2 C7.1: fixed known counts + a prepared formula).
 */
import type { RawDataFile } from '../../src/dataset/build';

/** A full caster's slot table (the shared shape of both editions' tables). */
const FULL_SLOTS: unknown[] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** A half caster's slot table: no slots at class level 1, two 1st-level slots at 2. */
const HALF_SLOTS: unknown[] = [
  [0, 0, 0, 0, 0], [2, 0, 0, 0, 0], [3, 0, 0, 0, 0], [3, 0, 0, 0, 0], [4, 2, 0, 0, 0], [4, 2, 0, 0, 0], [4, 3, 0, 0, 0],
  [4, 3, 0, 0, 0], [4, 3, 0, 0, 0], [4, 3, 0, 0, 0], [4, 3, 2, 0, 0], [4, 3, 2, 0, 0], [4, 3, 3, 0, 0], [4, 3, 3, 0, 0],
  [4, 3, 3, 0, 0], [4, 3, 3, 0, 0], [4, 3, 3, 1, 0], [4, 3, 3, 1, 0], [4, 3, 3, 2, 0], [4, 3, 3, 2, 1],
];

/** The pact table (numeric shape): invocations, cantrips, prepared, slots, slot level. */
const PACT_ROWS: unknown[] = [
  [1, 2, 2, 1, 1], [2, 2, 3, 1, 1], [2, 2, 3, 2, 2], [3, 2, 4, 2, 2], [3, 3, 6, 2, 3], [3, 3, 7, 2, 3],
  [4, 3, 8, 2, 4], [4, 3, 9, 2, 4], [5, 3, 10, 2, 5], [5, 3, 10, 2, 5], [5, 3, 11, 3, 5], [6, 3, 11, 3, 5],
  [6, 3, 12, 3, 5], [6, 3, 12, 3, 5], [6, 3, 13, 3, 5], [7, 3, 13, 3, 5], [7, 3, 14, 4, 5], [8, 3, 14, 4, 5],
  [8, 3, 15, 4, 5], [8, 3, 15, 4, 5],
];

const repeat = (n: number, make: (i: number) => unknown): unknown[] => Array.from({ length: n }, (_, i) => make(i));
const CANTRIPS = repeat(10, () => 3).concat(repeat(10, () => 4));

/** classFeature entities for a ref list; one {name, level} per feature. */
const features = (className: string, entries: [string, number][]): unknown[] =>
  entries.map(([name, level]) => ({ name, className, classSource: 'TST', level, source: 'TST' }));

/** The `Name|Class|ClassSrc|Level` ref list; `subclassNames` mark the refs that gain a subclass feature. */
const refs = (className: string, entries: [string, number][], subclassNames: string[] = []): unknown[] =>
  entries.map(([name, level]) =>
    subclassNames.includes(name)
      ? { classFeature: `${name}|${className}|TST|${level}`, gainSubclassFeature: true }
      : `${name}|${className}|TST|${level}`,
  );

const bladeslingerFeatures: [string, number][] = [
  ['Riposte', 1], ['Dueling Arts', 1], ['Blade Path', 3], ['Ability Score Improvement', 4], ['Extra Attack', 5],
  ['Blade Path feature', 7], ['Ability Score Improvement', 8], ['Storm Arts', 9],
];

const riverwardenFeatures: [string, number][] = [
  ['Unarmored Defense', 1], ['Ford Oath', 3], ['Ability Score Improvement', 4], ['Extra Attack', 5], ['River Veil', 6],
];

const tidecallerFeatures: [string, number][] = [
  ['Tide Sense', 1], ['Deep Pact', 3], ['Ability Score Improvement', 4], ['Undertow', 6],
]

const bladeslinger = {
  name: 'Bladeslinger', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 10 },
  proficiency: ['dex', 'int'],
  primaryAbility: [{ int: true }],
  subclassTitle: 'Blade Path',
  casterProgression: 'full',
  spellcastingAbility: 'int',
  cantripProgression: CANTRIPS,
  preparedSpells: '<$level$> + <$int_mod$>',
  classTableGroups: [
    { title: 'Slots', rowsSpellProgression: FULL_SLOTS },
    // C3.4: a resource column, so the rest tests exercise the column association (a real class table's shape)
    { title: 'Resources', colLabels: ['Rages'], rows: [[2], [2], [2], [2], [3], [3], [3], [3], [3], [4], [4], [4], [4], [4], [4], [4], [4], [4], [4], [4]] },
  ],
  classFeatures: refs('Bladeslinger', bladeslingerFeatures, ['Blade Path', 'Blade Path feature']),
  startingProficiencies: {
    skills: [{ any: 2 }],
    weapons: ['simple'],
    armor: ['light'],
    toolProficiencies: [{ anyArtisansTool: 1 }],
  },
  multiclassing: {
    requirements: { int: 13 },
    proficienciesGained: { armor: ['light'], skills: [{ choose: { from: ['acrobatics', 'perception'], count: 1 } }] },
  },
  startingEquipment: {
    default: ['(a) a shortblade or (b) any simple weapon'],
    defaultData: [
      { a: ['shortblade|tst'], b: [{ equipmentType: 'weaponSimple' }] },
      { _: ['pouch|tst'] },
    ],
    goldAlternative: '{@dice 4d4 × 10|4d4 × 10|Starting Gold}',
    additionalFromBackground: true,
  },
};

const riverwarden = {
  name: 'Riverwarden', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 8 },
  proficiency: ['wis', 'cha'],
  primaryAbility: [{ wis: true }],
  subclassTitle: 'Ford Oath',
  casterProgression: '1/2',
  spellcastingAbility: 'wis',
  cantripProgression: null,
  preparedSpellsProgression: [2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  preparedSpellsChange: 'restLong',
  classTableGroups: [{ title: 'Slots', rowsSpellProgression: HALF_SLOTS }],
  classFeatures: refs('Riverwarden', riverwardenFeatures, ['Ford Oath']),
  startingProficiencies: {
    skills: [{ choose: { from: ['perception', 'insight', 'stealth'], count: 2 } }],
    weapons: ['simple'],
    armor: ['medium'],
  },
  multiclassing: {
    requirements: { wis: 13 },
    proficienciesGained: { armor: ['medium'], skills: [{ choose: { from: ['insight', 'deception'], count: 1 } }] },
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'riverplate|tst' }, { value: 1000 }], B: [{ value: 5000 }] }],
    entries: ['Choose A or B'],
  },
};

const emberwright = {
  name: 'Emberwright', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 8 },
  proficiency: ['int'],
  primaryAbility: [{ int: true }],
  casterProgression: '1/3',
  spellcastingAbility: 'int',
  cantripProgression: repeat(20, () => 2),
  classTableGroups: [{ title: 'Slots', rowsSpellProgression: [
  [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [2, 0, 0, 0, 0], [3, 0, 0, 0, 0], [3, 0, 0, 0, 0], [3, 0, 0, 0, 0],
  [4, 2, 0, 0, 0], [4, 2, 0, 0, 0], [4, 2, 0, 0, 0], [4, 2, 0, 0, 0], [4, 3, 0, 0, 0], [4, 3, 0, 0, 0],
  [4, 3, 0, 0, 0], [4, 3, 0, 0, 0], [4, 3, 0, 0, 0], [4, 3, 2, 0, 0], [4, 3, 2, 0, 0], [4, 3, 2, 0, 0],
  [4, 3, 3, 0, 0], [4, 3, 3, 0, 0],
] }],
  classFeatures: refs('Emberwright', [['Ember Bolt', 1]]),
  startingProficiencies: {
    skills: [{ choose: { from: ['arcana', 'history'], count: 1 } }],
    weapons: ['simple'],
  },
  multiclassing: {
    requirements: { int: 13 },
    proficienciesGained: { tools: [{ anyMusicalInstrument: 1 }] },
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'pouch|tst' }], B: [{ value: 400 }] }],
    entries: ['Choose A or B'],
  },
};

const tidecaller = {
  name: 'Tidecaller', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 8 },
  proficiency: ['wis', 'cha'],
  primaryAbility: [{ cha: true }],
  subclassTitle: 'Deep Pact',
  casterProgression: 'pact',
  spellcastingAbility: 'cha',
  preparedSpellsProgression: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
  preparedSpellsChange: 'level',
  classTableGroups: [{ title: 'Pact', rows: PACT_ROWS }],
  classFeatures: refs('Tidecaller', tidecallerFeatures, ['Deep Pact']),
  startingProficiencies: {
    skills: [{ choose: { from: ['deception', 'insight', 'perception'], count: 2 } }],
    weapons: ['simple'],
  },
  multiclassing: {
    requirements: { cha: 13 },
    proficienciesGained: {},
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'pouch|tst' }], B: [{ value: 500 }] }],
    entries: ['Choose A or B'],
  },
};

/** A spellbook caster (1.6.2, C7.1): fixed known counts (the book) + a prepared formula. */
const scriptorium = {
  name: 'Scriptorium', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 6 },
  proficiency: ['int', 'wis'],
  primaryAbility: [{ int: true }],
  casterProgression: 'full',
  spellcastingAbility: 'int',
  cantripProgression: repeat(20, () => 2),
  preparedSpells: '<$level$> + <$int_mod$>',
  spellsKnownProgressionFixed: [6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44],
  classTableGroups: [{ title: 'Slots', rowsSpellProgression: FULL_SLOTS }],
  classFeatures: refs('Scriptorium', [['Scriptorium Casting', 1], ['Ability Score Improvement', 4]]),
  startingProficiencies: {
    skills: [{ any: 2 }],
    weapons: ['simple'],
  },
  multiclassing: {
    requirements: { int: 13 },
    proficienciesGained: {},
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'pouch|tst' }], B: [{ value: 400 }] }],
    entries: ['Choose A or B'],
  },
};

const subFeatures = (className: string, subShort: string, entries: [string, number][]): unknown[] =>
  entries.map(([name, level]) => ({
    name, className, classSource: 'TST', subclassShortName: subShort, subclassSource: 'TST', level, source: 'TST',
  }));

/**
 * 1.6.3 (C8.5): a known-spells caster carrying the surveyed D47 versatility feature — ASI at 4 and 8,
 * cantrips + a known progression, and the 'Bardic Versatility' ref with its TCE source (the surveyed
 * detection key of the class reader's CANTRIP_SWAP_FEATURES table; a feature name, not rules text —
 * the §4 data rule carries names and numbers only). Trigger 'asi', alternatives cantrip + known.
 * The known progression plateaus at levels 7–9 (10, 10, 10): 7 → 8 is an ASI level with NO known
 * growth (the D47 marker path offers the known swap independently of growth — the review round's
 * major fix), 8 → 9 is neither (the control that isolates the marker path).
 */
const verselist = {
  name: 'Verselist', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 8 },
  proficiency: ['cha', 'int'],
  primaryAbility: [{ cha: true }],
  casterProgression: 'full',
  spellcastingAbility: 'cha',
  cantripProgression: CANTRIPS,
  spellsKnownProgression: [4, 5, 6, 7, 8, 9, 10, 10, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
  classTableGroups: [{ title: 'Slots', rowsSpellProgression: FULL_SLOTS }],
  classFeatures: [...refs('Verselist', [['Verselist Casting', 1], ['Ability Score Improvement', 4], ['Ability Score Improvement', 8]]), 'Bardic Versatility|Verselist|TST|4|TCE'],
  startingProficiencies: {
    skills: [{ any: 2 }],
    weapons: ['simple'],
  },
  multiclassing: {
    requirements: { cha: 13 },
    proficienciesGained: {},
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'pouch|tst' }], B: [{ value: 400 }] }],
    entries: ['Choose A or B'],
  },
};

/**
 * 1.6.3 (C8.5, D45): a spellbook caster carrying the surveyed long-rest trigger — the 'Cantrip
 * Formulas' ref (TCE) at 3. Trigger 'longRest': never a level-up offer, a rest write path.
 */
const longform = {
  name: 'Longform', source: 'TST', edition: 'classic',
  hd: { number: 1, faces: 6 },
  proficiency: ['int', 'wis'],
  primaryAbility: [{ int: true }],
  casterProgression: 'full',
  spellcastingAbility: 'int',
  cantripProgression: repeat(20, () => 2),
  preparedSpells: '<$level$> + <$int_mod$>',
  spellsKnownProgressionFixed: [6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44],
  classTableGroups: [{ title: 'Slots', rowsSpellProgression: FULL_SLOTS }],
  classFeatures: [...refs('Longform', [['Longform Casting', 1], ['Ability Score Improvement', 4]]), 'Cantrip Formulas|Longform|TST|3|TCE'],
  startingProficiencies: {
    skills: [{ any: 2 }],
    weapons: ['simple'],
  },
  multiclassing: {
    requirements: { int: 13 },
    proficienciesGained: {},
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'pouch|tst' }], B: [{ value: 400 }] }],
    entries: ['Choose A or B'],
  },
};

const subclassRefs = (className: string, subShort: string, entries: [string, number][]): string[] =>
  entries.map(([name, level]) => `${name}|${className}|TST|${subShort}|TST|${level}`);

export const engineFiles: RawDataFile[] = [
  {
    path: 'class/class-engine.json',
    json: {
      class: [bladeslinger, riverwarden, tidecaller, emberwright, scriptorium, verselist, longform],
      subclass: [
        {
          name: 'Path of Storms', source: 'TST', className: 'Bladeslinger', classSource: 'TST', shortName: 'Storm',
          subclassFeatures: subclassRefs('Bladeslinger', 'Storm', [['Storm Arts', 3], ['Gale Step', 7]]),
          additionalSpells: [{ prepared: { 3: ['river lance'] } }],
        },
        {
          name: 'Oath of the Ford', source: 'TST', className: 'Riverwarden', classSource: 'TST', shortName: 'Ford',
          subclassFeatures: subclassRefs('Riverwarden', 'Ford', [['Ford Ward', 3]]),
        },
        {
          name: 'Depths', source: 'TST', className: 'Tidecaller', classSource: 'TST', shortName: 'Depths',
          subclassFeatures: subclassRefs('Tidecaller', 'Depths', [['Deep Sight', 3]]),
        },
      ],
      classFeature: [
        ...features('Bladeslinger', bladeslingerFeatures),
        ...features('Riverwarden', riverwardenFeatures),
        ...features('Tidecaller', tidecallerFeatures),
        ...features('Emberwright', [['Ember Bolt', 1]]),
        ...features('Scriptorium', [['Scriptorium Casting', 1], ['Ability Score Improvement', 4]]),
        ...features('Verselist', [['Verselist Casting', 1], ['Ability Score Improvement', 4], ['Ability Score Improvement', 8]]),
        { name: 'Bardic Versatility', className: 'Verselist', classSource: 'TST', level: 4, source: 'TCE' },
        ...features('Longform', [['Longform Casting', 1], ['Ability Score Improvement', 4]]),
        { name: 'Cantrip Formulas', className: 'Longform', classSource: 'TST', level: 3, source: 'TCE' },
      ],
      subclassFeature: [
        ...subFeatures('Bladeslinger', 'Storm', [['Storm Arts', 3], ['Gale Step', 7]]),
        ...subFeatures('Riverwarden', 'Ford', [['Ford Ward', 3]]),
        ...subFeatures('Tidecaller', 'Depths', [['Deep Sight', 3]]),
      ],
    },
  },
  {
    path: 'races.json',
    json: {
      race: [
        {
          name: 'Kindlekin', source: 'TST', edition: 'one',
          size: ['S'],
          speed: 25,
          skillProficiencies: [{ any: 1 }],
          feats: [{ anyFromCategory: { category: ['O'], count: 1 } }],
        },
        {
          name: 'Emberkin', source: 'TST', edition: 'classic',
          ability: [{ cha: 2 }],
          size: ['M'],
          speed: 30,
          darkvision: 60,
          skillProficiencies: [{ any: 1 }],
          toolProficiencies: [{ anyArtisansTool: 1 }],
          languageProficiencies: [{ common: true }],
          entries: [{ type: 'entries', name: 'Cinder Trace', entries: ['Warm to the touch.'] }],
          additionalSpells: [{ innate: { _: ['ember mark'] } }],
        },
      ],
    },
  },
  {
    path: 'backgrounds.json',
    json: {
      background: [
        {
          name: 'Ferryhand', source: 'TST',
          skillProficiencies: [{ perception: true, athletics: true }],
          toolProficiencies: [{ anyArtisansTool: 1 }],
          languageProficiencies: [{ choose: { from: ['giant', 'ignan'], count: 2 } }],
          startingEquipment: { defaultData: [{ a: [{ item: 'pouch|tst' }] }], goldAlternative: '{@dice 2d4 × 10|2d4 × 10|Gold}' },
          entries: [{ type: 'entries', name: 'Feature: River Sense', entries: ['You read the water.'] }],
        },
        {
          // The 2024 shape: weighted ability increases, an origin feat, always a tool, no languages.
          name: 'Ferryhand', source: 'XTST',
          skillProficiencies: [{ perception: true }],
          toolProficiencies: [{ anyArtisansTool: 1 }],
          ability: [{ choose: { weighted: { from: ['str', 'wis'], weights: [2, 1] } } }],
          feats: [{ 'river grasp|xtst': true }],
        },
      ],
    },
  },
  {
    path: 'feats.json',
    json: {
      feat: [
        { name: 'Twin Step', source: 'TST' },
        {
          name: 'Twin Step', source: 'XTST', category: 'G',
          prerequisite: [{ level: 4, ability: [{ dex: 13 }] }],
          ability: [{ dex: 1 }],
          repeatable: true,
        },
        { name: 'River Grasp', source: 'XTST', category: 'O' },
        { name: 'Storm Boon', source: 'XTST', category: 'EB' },
        { name: 'Quick Study', source: 'TST', prerequisite: [{ level: 4 }] },
        {
          name: 'Ability Score Improvement', source: 'XTST', category: 'G', repeatable: true,
          ability: [{ choose: { from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], count: 2, amount: 1 } }],
        },
      ],
    },
  },
  {
    path: 'spells/sources.json',
    json: {
      TST: {
        Gust: { class: [{ name: 'Bladeslinger', source: 'TST' }, { name: 'Verselist', source: 'TST' }, { name: 'Longform', source: 'TST' }] },
        Spark: { class: [{ name: 'Bladeslinger', source: 'TST' }, { name: 'Verselist', source: 'TST' }, { name: 'Longform', source: 'TST' }] },
        'River Lance': { class: [{ name: 'Bladeslinger', source: 'TST' }, { name: 'Verselist', source: 'TST' }] },
        'Sudden Flare': { class: [{ name: 'Bladeslinger', source: 'TST' }, { name: 'Verselist', source: 'TST' }] },
        'Deep Sigil': { class: [{ name: 'Bladeslinger', source: 'TST' }] },
        'Tidal Ward': { class: [{ name: 'Riverwarden', source: 'TST' }] },
        'Ember Mark': { class: [{ name: 'Tidecaller', source: 'TST' }] },
        'Mist Veil': { class: [{ name: 'Tidecaller', source: 'TST' }, { name: 'Verselist', source: 'TST' }, { name: 'Longform', source: 'TST' }] },
        'Codex Bolt': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Margin Note': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Errata': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Gloss': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Index': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Appendix': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Colophon': { class: [{ name: 'Scriptorium', source: 'TST' }] },
        'Footnote': { class: [{ name: 'Scriptorium', source: 'TST' }] },
      },
    },
  },
  {
    path: 'spells/spells-tst.json',
    json: {
      spell: [
        { name: 'Gust', source: 'TST', level: 0, school: 'V', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true, s: true }, duration: [{ type: 'instant' }] },
        { name: 'Spark', source: 'TST', level: 0, school: 'V', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { s: true }, duration: [{ type: 'instant' }] },
        { name: 'River Lance', source: 'TST', level: 1, school: 'C', time: [{ number: 1, unit: 'action' }], range: { type: 'point', amount: 30 }, components: { v: true }, duration: [{ type: 'instant' }] },
        { name: 'Sudden Flare', source: 'TST', level: 1, school: 'V', time: [{ number: 1, unit: 'action' }], range: { type: 'point', amount: 20 }, components: { v: true }, duration: [{ type: 'instant' }] },
        { name: 'Deep Sigil', source: 'TST', level: 3, school: 'A', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true, s: true }, duration: [{ type: 'timelimit' }] },
        { name: 'Tidal Ward', source: 'TST', level: 1, school: 'A', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true }, duration: [{ type: 'timelimit' }] },
        { name: 'Ember Mark', source: 'TST', level: 1, school: 'V', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true }, duration: [{ type: 'instant' }] },
        { name: 'Mist Veil', source: 'TST', level: 0, school: 'I', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true }, duration: [{ type: 'timelimit' }] },
        { name: 'Codex Bolt', source: 'TST', level: 1, school: 'V', time: [{ number: 1, unit: 'action' }], range: { type: 'point', amount: 30 }, components: { v: true }, duration: [{ type: 'instant' }] },
        { name: 'Margin Note', source: 'TST', level: 1, school: 'A', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true }, duration: [{ type: 'timelimit' }] },
        { name: 'Errata', source: 'TST', level: 1, school: 'T', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { s: true }, duration: [{ type: 'instant' }] },
        { name: 'Gloss', source: 'TST', level: 1, school: 'I', time: [{ number: 1, unit: 'action' }], range: { type: 'point', amount: 20 }, components: { v: true }, duration: [{ type: 'instant' }] },
        { name: 'Index', source: 'TST', level: 1, school: 'D', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true, s: true }, duration: [{ type: 'instant' }] },
        { name: 'Appendix', source: 'TST', level: 1, school: 'C', time: [{ number: 1, unit: 'action' }], range: { type: 'point', amount: 30 }, components: { v: true }, duration: [{ type: 'instant' }] },
        { name: 'Colophon', source: 'TST', level: 1, school: 'E', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true, s: true }, duration: [{ type: 'timelimit' }] },
        { name: 'Footnote', source: 'TST', level: 0, school: 'T', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true, s: true }, duration: [{ type: 'instant' }] },
      ],
    },
  },
  {
    path: 'items-base.json',
    json: {
      baseitem: [
        { name: 'Shortblade', source: 'TST', value: 1000, weight: 1, weaponCategory: 'simple', dmg1: '1d6', property: ['F'] },
        { name: 'Riverplate', source: 'TST', value: 20000, weight: 20, ac: 16 },
        { name: 'Pouch', source: 'TST', value: 50, weight: 1 },
      ],
    },
  },
  {
    path: 'skills.json',
    json: {
      skill: [
        { name: 'Acrobatics', source: 'TST', ability: 'dex' },
        { name: 'Athletics', source: 'TST', ability: 'str' },
        { name: 'Deception', source: 'TST', ability: 'cha' },
        { name: 'Insight', source: 'TST', ability: 'wis' },
        { name: 'Perception', source: 'TST', ability: 'wis' },
        { name: 'Stealth', source: 'TST', ability: 'dex' },
      ],
    },
  },
  {
    path: 'languages.json',
    json: { language: [{ name: 'Common', source: 'TST' }, { name: 'Giant', source: 'TST' }, { name: 'Ignan', source: 'TST' }] },
  },
];

/** The entity uids the tests use (choices and numbers only). */
export const uid = {
  bladeslinger: 'class:bladeslinger|tst',
  riverwarden: 'class:riverwarden|tst',
  tidecaller: 'class:tidecaller|tst',
  emberwright: 'class:emberwright|tst',
  scriptorium: 'class:scriptorium|tst',
  verselist: 'class:verselist|tst',
  longform: 'class:longform|tst',
  stormSubclass: 'subclass:bladeslinger|tst|storm|tst',
  kindlekin: 'race:kindlekin|tst',
  fordSubclass: 'subclass:riverwarden|tst|ford|tst',
  depthsSubclass: 'subclass:tidecaller|tst|depths|tst',
  species: 'race:emberkin|tst',
  background: 'background:ferryhand|tst',
  backgroundX: 'background:ferryhand|xtst',
  featTwinStep: 'feat:twin step|tst',
  featTwinStepX: 'feat:twin step|xtst',
  featRiverGrasp: 'feat:river grasp|xtst',
  featStormBoon: 'feat:storm boon|xtst',
  featQuickStudy: 'feat:quick study|tst',
  featAsi: 'feat:ability score improvement|xtst',
  spell: {
    gust: 'spell:gust|tst',
    spark: 'spell:spark|tst',
    riverLance: 'spell:river lance|tst',
    flare: 'spell:sudden flare|tst',
    deepSigil: 'spell:deep sigil|tst',
    tidalWard: 'spell:tidal ward|tst',
    emberMark: 'spell:ember mark|tst',
    mistVeil: 'spell:mist veil|tst',
    codexBolt: 'spell:codex bolt|tst',
    marginNote: 'spell:margin note|tst',
    errata: 'spell:errata|tst',
    gloss: 'spell:gloss|tst',
    index: 'spell:index|tst',
    appendix: 'spell:appendix|tst',
    colophon: 'spell:colophon|tst',
    footnote: 'spell:footnote|tst',
  },
  item: {
    shortblade: 'item:shortblade|tst',
    riverplate: 'item:riverplate|tst',
    pouch: 'item:pouch|tst',
  },
};
