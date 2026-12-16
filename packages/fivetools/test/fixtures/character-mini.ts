/**
 * Synthetic character-content dataset for the C1.2 reader tests. All names and text are invented —
 * no 5etools/WotC content, and no rules text (names, uids and numbers only in what the readers model).
 * Sources: TST (classic test book), XTST (2024-style reprint of TST), BREW (homebrew).
 */
import type { RawDataFile } from '../../src/dataset/build';

const levels = (n: number): unknown[] => Array.from({ length: n });

/** 20 rows of 9 spell-slot counts: two slots at every level for the first N levels, then more. */
const slotRows: unknown[] = levels(20).map((_, i) => [Math.min(2 + Math.floor(i / 4), 4), ...Array.from({ length: 8 }, () => 0)]);
const cantripRows: unknown[] = levels(20).map((_, i) => (i < 10 ? 3 : 4));
const preparedRows: unknown[] = levels(20).map((_, i) => 4 + i);

/** Class-feature entities for a ref list: one {name, level} pair per feature. */
const classFeatures = (source: string): unknown[] =>
  [
    ['Riposte', 1],
    ['Dueling Arts', 1],
    ['Storm Stance', 2],
    ['Blade Path', 3],
    ['Ability Score Improvement', 4],
    ['Blade Path feature', 7],
    ['Storm Arts', 9],
    ['Ability Score Improvement', 8],
    ['Epic Boon', 19],
    ['Epic Flurry', 20],
  ].map(([name, level]) => ({ name, className: 'Bladeslinger', classSource: source, level, source }));

/** The classFeatures ref list, mirroring the 5etools `Name|Class|ClassSrc|Level[|Src]` format. */
const featureRefs = (source: string): unknown[] =>
  [
    'Riposte|Bladeslinger||1',
    'Dueling Arts|Bladeslinger||1',
    'Storm Stance|Bladeslinger||2',
    { classFeature: 'Blade Path|Bladeslinger||3', gainSubclassFeature: true },
    'Ability Score Improvement|Bladeslinger||4',
    { classFeature: 'Blade Path feature|Bladeslinger||7', gainSubclassFeature: true },
    'Storm Arts|Bladeslinger||9',
    'Ability Score Improvement|Bladeslinger||8',
    'Epic Boon|Bladeslinger||19',
    'Epic Flurry|Bladeslinger||20',
  ].map((ref) =>
    typeof ref === 'string'
      ? ref.replace('||', `|${source}|`)
      : { ...ref, classFeature: String(ref.classFeature).replace('||', `|${source}|`) },
  );
// (refs always carry the class source here; the empty-classSource PHB default is exercised by the real-data tests)

const classicClass = {
  name: 'Bladeslinger',
  source: 'TST',
  edition: 'classic',
  hd: { number: 1, faces: 10 },
  proficiency: ['dex', 'int'],
  subclassTitle: 'Blade Path',
  casterProgression: 'full',
  spellcastingAbility: 'int',
  cantripProgression: cantripRows,
  preparedSpells: '<$level$> + <$int_mod$>',
  preparedSpellsChange: 'restLong',
  classTableGroups: [{ title: 'Bladeslinger', rows: levels(20) }, { title: 'Spell Slots per Spell Level', rowsSpellProgression: slotRows }],
  classFeatures: featureRefs('TST'),
  startingProficiencies: {
    skills: [{ any: 2 }],
    weapons: ['simple', '{@item Shortblade|TST|shortblades}'],
    armor: ['light'],
    armorProficiencies: [{ light: true }],
    toolProficiencies: [{ anyArtisansTool: 1 }],
  },
  multiclassing: {
    requirements: { dex: 13 },
    proficienciesGained: { armor: ['light'], skills: [{ choose: { from: ['acrobatics', 'perception'], count: 1 } }] },
  },
  startingEquipment: {
    default: ['(a) a shortblade or (b) any simple weapon', '(a) a pouch or (b) a kit'],
    defaultData: [
      { a: ['shortblade|tst'], b: [{ equipmentType: 'weaponSimple' }] },
      { a: ['pouch|tst'], b: [{ special: 'a coil of river reeds' }] },
      { _: ['ration|tst', { item: 'chalk|tst', quantity: 3 }] },
    ],
    goldAlternative: '{@dice 4d4 × 10|4d4 × 10|Starting Gold}',
    additionalFromBackground: true,
  },
  reprintedAs: ['Bladeslinger|XTST'],
};

const modernClass = {
  name: 'Bladeslinger',
  source: 'XTST',
  edition: 'one',
  hd: { number: 1, faces: 10 },
  proficiency: ['dex', 'int'],
  primaryAbility: [{ int: true }, { dex: true }],
  subclassTitle: 'Blade Path',
  casterProgression: 'full',
  spellcastingAbility: 'int',
  cantripProgression: cantripRows,
  preparedSpellsProgression: preparedRows,
  preparedSpellsChange: 'level',
  classTableGroups: [{ title: 'Spell Slots per Spell Level', rowsSpellProgression: slotRows }],
  classFeatures: featureRefs('XTST'),
  featProgression: [{ name: 'Epic Boon', category: ['EB'], progression: { 19: 1 } }],
  startingProficiencies: {
    skills: [{ choose: { from: ['acrobatics', 'perception'], count: 2 } }],
    weapons: ['simple'],
    armor: ['light'],
    armorProficiencies: [{ light: true }],
  },
  startingEquipment: {
    defaultData: [{ A: [{ item: 'shortblade|xtst' }, { equipmentTypes: ['toolArtisan', 'instrumentMusical'] }, { value: 1000 }], B: [{ value: 5000 }] }],
    entries: ['Choose A or B'],
  },
};

const subclassFeatures = (classSource: string, subSource: string): unknown[] => [
  { name: 'Storm Arts', className: 'Bladeslinger', classSource, subclassShortName: 'Storm', subclassSource: subSource, level: 3, source: subSource },
  { name: 'Gale Step', className: 'Bladeslinger', classSource, subclassShortName: 'Storm', subclassSource: subSource, level: 7, source: subSource },
];

const classicSubclass = {
  name: 'Path of Storms',
  source: 'TST',
  className: 'Bladeslinger',
  classSource: 'TST',
  shortName: 'Storm',
  subclassFeatures: ['Storm Arts|Bladeslinger|TST|Storm|TST|3', 'Gale Step|Bladeslinger|TST|Storm|TST|7'],
  additionalSpells: [{ prepared: { 3: ['gust', 'whisper wind'] } }],
  reprintedAs: ['Storm|Bladeslinger|XTST|XTST'],
};

const modernSubclass = {
  name: 'Path of Storms',
  source: 'XTST',
  className: 'Bladeslinger',
  classSource: 'XTST',
  shortName: 'Storm',
  subclassFeatures: ['Storm Arts|Bladeslinger|XTST|Storm|XTST|3', 'Gale Step|Bladeslinger|XTST|Storm|XTST|7'],
};

/** A TCE-style optional class feature, offered behind a campaign switch. */
const optionalVariantFeature = { name: 'Extra Slide', className: 'Bladeslinger', classSource: 'TST', level: 4, isClassFeatureVariant: true, source: 'TST' };

export const charFiles: RawDataFile[] = [
  {
    path: 'class/class-bladeslinger.json',
    json: {
      class: [classicClass, modernClass],
      subclass: [classicSubclass, modernSubclass],
      classFeature: [...classFeatures('TST'), ...classFeatures('XTST'), optionalVariantFeature],
      subclassFeature: [...subclassFeatures('TST', 'TST'), ...subclassFeatures('XTST', 'XTST')],
    },
  },
  {
    path: 'races.json',
    json: {
      race: [
        {
          name: 'Emberkin',
          source: 'TST',
          edition: 'classic',
          ability: [{ cha: 2 }, { choose: { weighted: { from: ['str', 'dex', 'int'], weights: [1, 1, 1] } } }],
          size: ['S'],
          speed: 30,
          darkvision: 60,
          skillProficiencies: [{ any: 1 }],
          languageProficiencies: [{ common: true }, { anyStandard: 1 }],
          entries: [{ type: 'entries', name: 'Cinder Trace', entries: ['Warm to the touch.'] }],
          additionalSpells: [{ innate: { _: [{ spell: 'gust|tst' }] } }],
        },
        { name: 'Emberkin', source: 'XTST', edition: 'one', size: ['S'], speed: 30, creatureTypes: ['Elemental'], skillProficiencies: [{ any: 1 }] },
      ],
    },
  },
  {
    path: 'backgrounds.json',
    json: {
      background: [
        {
          name: 'Ferryhand',
          source: 'TST',
          skillProficiencies: [{ perception: true, athletics: true }],
          toolProficiencies: [{ anyArtisansTool: 1 }],
          languageProficiencies: [{ choose: { from: ['common', 'giant'], count: 2 } }],
          startingEquipment: { defaultData: [{ a: [{ item: 'pouch|tst' }] }], goldAlternative: '{@dice 2d4 × 10|2d4 × 10|Gold}' },
          entries: [{ type: 'entries', name: 'Feature: River Sense', entries: ['You read the water.'] }],
        },
        {
          name: 'Ferryhand',
          source: 'XTST',
          skillProficiencies: [{ perception: true }],
          toolProficiencies: [{ "navigator's tools": true }],
          ability: [{ choose: { weighted: { from: ['str', 'wis'], weights: [2, 1] } } }],
          feats: [{ 'twin step|xtst': true }],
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
          name: 'Twin Step',
          source: 'XTST',
          category: 'G',
          prerequisite: [{ level: 4, ability: [{ dex: 13 }] }],
          ability: [{ dex: 1 }],
          repeatable: true,
          reprintedAs: undefined,
        },
      ],
    },
  },
  { path: 'optionalfeatures.json', json: { optionalfeature: [{ name: 'Tempest Cut', source: 'TST', featureType: ['BS'] }] } },
  { path: 'items-base.json', json: { baseitem: [{ name: 'Shortblade', source: 'TST', value: 1000, weight: 1, weaponCategory: 'simple', dmg1: '1d6', property: ['F'] }] } },
  { path: 'spells/sources.json', json: { TST: { Gust: { class: [{ name: 'Bladeslinger', source: 'TST' }] } } } },
  {
    path: 'spells/spells-tst.json',
    json: { spell: [{ name: 'Gust', source: 'TST', level: 0, school: 'V', time: [{ number: 1, unit: 'action' }], range: { type: 'touch' }, components: { v: true, s: true }, duration: [{ type: 'instant' }] }] },
  },
];

/** A homebrew class in the same data shape (enters through `buildDataset` opts.extra). */
export const homebrewClass = {
  name: 'Sunforged',
  source: 'BREW',
  hd: { number: 1, faces: 8 },
  proficiency: ['con'],
  classFeatures: ['Solar Flare|Sunforged|BREW|1'],
  startingProficiencies: {
    // structured-only shape: no legacy `weapons` array — the `all.fromFilter` sub-grant must survive
    weaponProficiencies: [{ simple: true, all: { fromFilter: 'type=martial weapon|property=light' } }],
  },
  startingEquipment: { defaultData: [{ a: [{ item: 'pouch|tst' }], b: [{ value: 500 }] }] },
};

export const homebrewClassFeature = { name: 'Solar Flare', className: 'Sunforged', classSource: 'BREW', level: 1, source: 'BREW' };

/** A deliberately malformed class entity: every shape the readers must survive without throwing. */
export const malformedClass = {
  name: 'Broken',
  source: 'ZZZ',
  hd: 'banana',
  proficiency: 'strong',
  classFeatures: [42, { junk: true }, 'Ghost|Broken|ZZZ|1', { classFeature: 7 }, 'Void|Broken|ZZZ|99'],
  classTableGroups: [{ rows: 'nope' }, { rowsSpellProgression: ['x', [1, 'y']] }],
  cantripProgression: ['x'],
  startingProficiencies: { skills: 'any', weapons: [17], armor: ['spoon'], toolProficiencies: [{ spoon: 'x' }] },
  multiclassing: { requirements: { height: 13 } },
  startingEquipment: { defaultData: [{ a: 'nope' }, { 7: [] }] },
  featProgression: [{ name: 4, progression: 'x' }],
  reprintedAs: 'not-a-list',
};
