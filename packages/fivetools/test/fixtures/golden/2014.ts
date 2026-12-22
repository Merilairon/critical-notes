/**
 * The 20 golden reference characters of the 2014 ruleset (docs/design/character-rules.md §16),
 * as stored builds with the Game Designer's expected derived numbers (written from the books and
 * the class data, not engine output). Choices and numbers only — no rules text (§4 data rule).
 *
 * Conventions (§16): every character is Human (PHB) with the standard array as `baseAbilities`
 * and the final scores as `abilities` (Human adds +1 to all six — the species data types that
 * grant as a choose, so the placement is recorded as creation `abilityPicks`, see HUMAN_PICKS);
 * background Acolyte (PHB) (Insight + Religion, 2 languages); class skills are the first N of
 * the data's class list unless the doc names them; HP uses the average method at every level
 * after 1.
 *
 * Doc completions where §16 leaves a number-neutral gap (kept honest to every listed number):
 * - R14-17/R14-18: the wizard/sorcerer/paladin subclasses are unnamed in the doc (Evocation,
 *   Wild Magic, Devotion chosen); the level-4 ASI/feat is not recorded (the doc's scores are pure
 *   array + Human), so the warn-only engine flags `asi-unrecorded` — an expected warning here.
 */
import type { CharacterBuild } from '../../../src/character/build';
import type { GoldenCharacter } from './types';

const HUMAN = 'race:human|phb';
const ACOLYTE = 'background:acolyte|phb';
const LANGUAGES = ['common', 'dwarvish', 'elvish'];

/**
 * The PHB Human's +1 to every score: a counted species choice the engine cannot derive from the
 * data (its `ability` is a choose, not a fixed grant), so the placement is recorded as creation
 * picks — no `level`, placed at character creation (build.ts: "the player's placement of choice
 * grants … is `abilityPicks`"). This keeps base + grants + picks equal to the stored scores.
 */
const HUMAN_PICKS: NonNullable<CharacterBuild['abilityPicks']> = (['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map(
  (ability) => ({ ability, amount: 1 }),
);

/** Average-method HP choices for character levels `from`…`to` (§16: average after level 1). */
const avg = (from: number, to: number, classUid?: string) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ level: from + i, method: 'average' as const, classUid }));

const base = (abilities: CharacterBuild['abilities']): CharacterBuild['baseAbilities'] => abilities;

/** The shared 2014 build frame: Human + Acolyte + standard-array base scores + the Human's picks. */
const frame = (
  abilities: NonNullable<CharacterBuild['abilities']>,
  baseAbilities: CharacterBuild['baseAbilities'],
): Pick<CharacterBuild, 'abilityMethod' | 'abilities' | 'baseAbilities' | 'speciesUid' | 'backgroundUid' | 'languages' | 'abilityPicks'> => ({
  abilityMethod: 'standard',
  abilities,
  baseAbilities: base(baseAbilities),
  speciesUid: HUMAN,
  backgroundUid: ACOLYTE,
  languages: LANGUAGES,
  abilityPicks: HUMAN_PICKS,
});

export const GOLDEN_2014: readonly GoldenCharacter[] = [
  {
    id: 'R14-01',
    build: {
      ...frame({ str: 16, dex: 14, con: 15, int: 9, wis: 11, cha: 13 }, { str: 15, dex: 13, con: 14, int: 8, wis: 10, cha: 12 }),
      classes: [{ classUid: 'class:barbarian|phb', level: 1 }],
      skills: ['animal handling', 'athletics'],
      equipment: [{ uid: 'item:maul|phb', count: 1 }],
      equipmentChoice: { lines: { '0': 'b', '1': 'a' } },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 14,
      abilities: { str: 16, dex: 14, con: 15, int: 9, wis: 11, cha: 13 },
      saves: { str: 5, dex: 2, con: 4, int: -1, wis: 0, cha: 1 },
      speed: 30,
      initiativeBonus: 2,
      passivePerception: 10,
    },
  },
  {
    id: 'R14-02',
    build: {
      ...frame({ cha: 16, dex: 15, con: 14, str: 13, wis: 11, int: 9 }, { cha: 15, dex: 14, con: 13, str: 12, wis: 10, int: 8 }),
      classes: [{ classUid: 'class:bard|phb', level: 1 }],
      skills: ['insight', 'persuasion', 'deception'],
      equipment: [{ uid: 'item:lute|phb', count: 1 }, { uid: 'item:flute|phb', count: 1 }, { uid: 'item:drum|phb', count: 1 }],
      spells: {
        cantrips: ['spell:vicious mockery|phb', 'spell:light|phb'],
        known: ['spell:charm person|phb', 'spell:healing word|phb', 'spell:sleep|phb', 'spell:thunderwave|phb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { cha: 16, dex: 15, con: 14, str: 13, wis: 11, int: 9 },
      saves: { str: 1, dex: 4, con: 2, int: -1, wis: 0, cha: 5 },
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:bard|phb', ability: 'cha', saveDC: '13', attackBonus: '+5', cantrips: 2, prepared: null, known: 4, knownFixed: null, preparedChange: 'level' },
      ],
    },
  },
  {
    id: 'R14-03',
    build: {
      ...frame({ wis: 16, con: 15, str: 14, dex: 11, int: 9, cha: 13 }, { wis: 15, con: 14, str: 13, dex: 10, int: 8, cha: 12 }),
      classes: [{ classUid: 'class:cleric|phb', subclassUid: 'subclass:cleric|phb|life|phb', level: 1 }],
      skills: ['history', 'insight'],
      spells: {
        cantrips: ['spell:sacred flame|phb', 'spell:guidance|phb', 'spell:light|phb'],
        prepared: ['spell:guiding bolt|phb', 'spell:healing word|phb', 'spell:sanctuary|phb', 'spell:shield of faith|phb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { wis: 16, con: 15, str: 14, dex: 11, int: 9, cha: 13 },
      saves: { str: 2, dex: 0, con: 2, int: -1, wis: 5, cha: 3 },
      passivePerception: 13,
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:cleric|phb', ability: 'wis', saveDC: '13', attackBonus: '+5', cantrips: 3, prepared: 4, known: null, knownFixed: null, preparedChange: 'restLong' },
      ],
      features: [{ name: 'Life Domain', level: 1 }],
      grantedSpells: [
        { name: 'Bless', from: 'subclass', kind: 'prepared' },
        { name: 'Cure Wounds', from: 'subclass', kind: 'prepared' },
      ],
    },
  },
  {
    id: 'R14-04',
    build: {
      ...frame({ wis: 16, con: 15, dex: 14, str: 13, int: 9, cha: 11 }, { wis: 15, con: 14, dex: 13, str: 12, int: 8, cha: 10 }),
      classes: [{ classUid: 'class:druid|phb', level: 1 }],
      skills: ['arcana', 'animal handling'],
      spells: {
        cantrips: ['spell:druidcraft|phb', 'spell:poison spray|phb'],
        prepared: ['spell:cure wounds|phb', 'spell:entangle|phb', 'spell:faerie fire|phb', 'spell:thunderwave|phb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { wis: 16, con: 15, dex: 14, str: 13, int: 9, cha: 11 },
      saves: { str: 1, dex: 2, con: 2, int: 1, wis: 5, cha: 0 },
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:druid|phb', ability: 'wis', saveDC: '13', attackBonus: '+5', cantrips: 2, prepared: 4, known: null, knownFixed: null, preparedChange: 'restLong' },
      ],
    },
  },
  {
    id: 'R14-05',
    build: {
      ...frame({ str: 16, dex: 14, con: 15, cha: 13, wis: 11, int: 9 }, { str: 15, dex: 13, con: 14, cha: 12, wis: 10, int: 8 }),
      classes: [{ classUid: 'class:fighter|phb', level: 1 }],
      skills: ['acrobatics', 'animal handling'],
      equipment: [{ uid: 'item:chain mail|phb', count: 1 }],
      equipmentChoice: { lines: { '0': 'a', '1': 'a', '2': 'a', '3': 'a' } },
      spells: { fightingStyle: 'Archery' },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 12,
      abilities: { str: 16, dex: 14, con: 15, cha: 13, wis: 11, int: 9 },
      saves: { str: 5, dex: 2, con: 4, int: -1, wis: 0, cha: 1 },
      ac: 16,
      initiativeBonus: 2,
      passivePerception: 10,
    },
  },
  {
    id: 'R14-06',
    build: {
      ...frame({ dex: 16, wis: 15, con: 14, str: 13, int: 9, cha: 11 }, { dex: 15, wis: 14, con: 13, str: 12, int: 8, cha: 10 }),
      classes: [{ classUid: 'class:monk|phb', level: 1 }],
      skills: ['acrobatics', 'athletics'],
      equipment: [{ uid: "item:alchemist's supplies|phb", count: 1 }],
      byHand: [{ key: 'unarmored defense AC', note: '15' }],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { dex: 16, wis: 15, con: 14, str: 13, int: 9, cha: 11 },
      saves: { str: 3, dex: 5, con: 2, int: -1, wis: 2, cha: 0 },
      ac: 13,
      speed: 30,
      features: [{ name: 'Unarmored Defense', level: 1 }],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R14-07',
    build: {
      ...frame({ str: 16, cha: 15, con: 14, wis: 13, dex: 11, int: 9 }, { str: 15, cha: 14, con: 13, wis: 12, dex: 10, int: 8 }),
      classes: [{ classUid: 'class:paladin|phb', level: 1 }],
      skills: ['athletics', 'insight'],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 12,
      abilities: { str: 16, cha: 15, con: 14, wis: 13, dex: 11, int: 9 },
      saves: { str: 3, dex: 0, con: 2, int: -1, wis: 3, cha: 4 },
      passivePerception: 11,
      slots: [0, 0, 0, 0, 0],
      // The 2014 prepared formula (half level + cha) yields 2 at class level 1, where the class
      // has no spellcasting yet; the warn-only sheet carries the prepared-choices-missing note.
      expectedWarnings: ['spell-prepared-missing'],
    },
  },
  {
    id: 'R14-08',
    build: {
      ...frame({ dex: 16, wis: 15, con: 14, str: 13, int: 11, cha: 9 }, { dex: 15, wis: 14, con: 13, str: 12, int: 10, cha: 8 }),
      classes: [{ classUid: 'class:ranger|phb', level: 1 }],
      skills: ['perception', 'stealth', 'survival'],
      byHand: [{ key: 'favored enemy' }],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 12,
      abilities: { dex: 16, wis: 15, con: 14, str: 13, int: 11, cha: 9 },
      saves: { str: 3, dex: 5, con: 2, int: 0, wis: 2, cha: -1 },
      passivePerception: 14,
      slots: [0, 0, 0, 0, 0],
      skills: { perception: 4, stealth: 5, survival: 4 },
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R14-09',
    build: {
      ...frame({ dex: 16, con: 15, cha: 14, wis: 13, str: 11, int: 9 }, { dex: 15, con: 14, cha: 13, wis: 12, str: 10, int: 8 }),
      classes: [{ classUid: 'class:rogue|phb', level: 1 }],
      skills: ['acrobatics', 'deception', 'perception', 'stealth'],
      expertise: ['stealth', 'perception'],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { dex: 16, con: 15, cha: 14, wis: 13, str: 11, int: 9 },
      saves: { str: 0, dex: 5, con: 2, int: 1, wis: 1, cha: 2 },
      passivePerception: 15,
      skills: { stealth: 7, perception: 5 },
    },
  },
  {
    id: 'R14-10',
    build: {
      ...frame({ cha: 16, con: 15, dex: 14, wis: 13, str: 11, int: 9 }, { cha: 15, con: 14, dex: 13, wis: 12, str: 10, int: 8 }),
      classes: [{ classUid: 'class:sorcerer|phb', subclassUid: 'subclass:sorcerer|phb|draconic|phb', level: 1 }],
      skills: ['arcana', 'deception'],
      spells: {
        cantrips: ['spell:acid splash|phb', 'spell:fire bolt|phb', 'spell:light|phb', 'spell:mage hand|phb'],
        known: ['spell:burning hands|phb', 'spell:magic missile|phb'],
      },
      byHand: [{ key: 'draconic resilience HP', note: '9' }],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 8,
      abilities: { cha: 16, con: 15, dex: 14, wis: 13, str: 11, int: 9 },
      saves: { str: 0, dex: 2, con: 4, int: -1, wis: 1, cha: 5 },
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:sorcerer|phb', ability: 'cha', saveDC: '13', attackBonus: '+5', cantrips: 4, prepared: null, known: 2, knownFixed: null, preparedChange: 'level' },
      ],
      features: [{ name: 'Draconic Bloodline', level: 1 }],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R14-11',
    build: {
      ...frame({ cha: 16, con: 15, dex: 14, wis: 13, str: 11, int: 9 }, { cha: 15, con: 14, dex: 13, wis: 12, str: 10, int: 8 }),
      classes: [{ classUid: 'class:warlock|phb', subclassUid: 'subclass:warlock|phb|fiend|phb', level: 1 }],
      skills: ['arcana', 'deception'],
      spells: {
        cantrips: ['spell:eldritch blast|phb', 'spell:chill touch|phb'],
        known: ['spell:hex|phb', 'spell:charm person|phb'],
      },
      byHand: [{ key: 'pact magic recovery', note: 'short rest' }],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { cha: 16, con: 15, dex: 14, wis: 13, str: 11, int: 9 },
      saves: { str: 0, dex: 2, con: 2, int: -1, wis: 3, cha: 5 },
      slots: [],
      pact: { slots: 1, slotLevel: 1 },
      spellcasting: [
        { classUid: 'class:warlock|phb', ability: 'cha', saveDC: '13', attackBonus: '+5', cantrips: 2, prepared: null, known: 2, knownFixed: null, preparedChange: 'level' },
      ],
      features: [{ name: 'The Fiend', level: 1 }],
      pactInvocations: 0,
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R14-12',
    build: {
      ...frame({ int: 16, con: 15, dex: 14, wis: 13, cha: 11, str: 9 }, { int: 15, con: 14, dex: 13, wis: 12, cha: 10, str: 8 }),
      classes: [{ classUid: 'class:wizard|phb', level: 1 }],
      skills: ['arcana', 'history'],
      spells: {
        cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'],
        prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 8,
      abilities: { int: 16, con: 15, dex: 14, wis: 13, cha: 11, str: 9 },
      saves: { str: -1, dex: 2, con: 2, int: 5, wis: 3, cha: 0 },
      passivePerception: 11,
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:wizard|phb', ability: 'int', saveDC: '13', attackBonus: '+5', cantrips: 3, prepared: 4, known: null, knownFixed: 6, preparedChange: 'restLong' },
      ],
    },
  },
  {
    id: 'R14-13',
    build: {
      ...frame({ str: 18, dex: 14, con: 15, cha: 13, wis: 11, int: 9 }, { str: 15, dex: 13, con: 14, cha: 12, wis: 10, int: 8 }),
      classes: [{ classUid: 'class:fighter|phb', subclassUid: 'subclass:fighter|phb|battle master|phb', level: 5 }],
      skills: ['acrobatics', 'animal handling'],
      abilityPicks: [...HUMAN_PICKS, { ability: 'str', amount: 2, level: 4 }],
      hpMethod: avg(2, 5),
      equipment: [{ uid: 'item:chain mail|phb', count: 1 }],
      equipmentChoice: { lines: { '0': 'a', '1': 'a', '2': 'a', '3': 'a' } },
      spells: { fightingStyle: 'Archery' },
      byHand: [
        { key: 'maneuvers', note: '3' },
        { key: 'superiority dice', note: '4d8' },
        { key: 'second wind', note: '1d10+5' },
      ],
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 3, classUid: 'class:fighter|phb', hp: { method: 'average' }, subclassUid: 'subclass:fighter|phb|battle master|phb' },
        { level: 4, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'str', amount: 2 }] },
        { level: 5, classUid: 'class:fighter|phb', hp: { method: 'average' } },
      ],
    },
    expected: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 44,
      abilities: { str: 18, dex: 14, con: 15, cha: 13, wis: 11, int: 9 },
      saves: { str: 7, dex: 2, con: 5, int: -1, wis: 0, cha: 1 },
      ac: 16,
      features: [
        { name: 'Battle Master', level: 3 },
        { name: 'Extra Attack', level: 5 },
      ],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R14-14',
    build: {
      ...frame({ int: 18, con: 15, dex: 14, wis: 13, cha: 11, str: 9 }, { int: 15, con: 14, dex: 13, wis: 12, cha: 10, str: 8 }),
      classes: [{ classUid: 'class:wizard|phb', subclassUid: 'subclass:wizard|phb|evocation|phb', level: 5 }],
      skills: ['arcana', 'history'],
      abilityPicks: [...HUMAN_PICKS, { ability: 'int', amount: 2, level: 4 }],
      hpMethod: avg(2, 5),
      spells: {
        cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb', 'spell:prestidigitation|phb'],
        prepared: [
          'spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb',
          'spell:mage armor|phb', 'spell:invisibility|phb', 'spell:misty step|phb', 'spell:web|phb', 'spell:fireball|phb',
        ],
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:wizard|phb', hp: { method: 'average' }, subclassUid: 'subclass:wizard|phb|evocation|phb', spellsPrepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb', 'spell:mage armor|phb'] },
        { level: 3, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:invisibility|phb'] },
        {
          level: 4,
          classUid: 'class:wizard|phb',
          hp: { method: 'average' },
          asi: [{ ability: 'int', amount: 2 }],
          cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb', 'spell:prestidigitation|phb'],
          spellsPrepared: ['spell:misty step|phb', 'spell:web|phb'],
        },
        { level: 5, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:fireball|phb'] },
      ],
    },
    expected: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 32,
      abilities: { int: 18, con: 15, dex: 14, wis: 13, cha: 11, str: 9 },
      saves: { str: -1, dex: 2, con: 2, int: 7, wis: 4, cha: 0 },
      slots: [4, 3, 2, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:wizard|phb', ability: 'int', saveDC: '15', attackBonus: '+7', cantrips: 4, prepared: 9, known: null, knownFixed: 14, preparedChange: 'restLong' },
      ],
      features: [{ name: 'School of Evocation', level: 2 }],
    },
  },
  {
    id: 'R14-15',
    build: {
      ...frame({ int: 20, con: 19, dex: 16, wis: 13, cha: 11, str: 9 }, { int: 15, con: 14, dex: 13, wis: 12, cha: 10, str: 8 }),
      classes: [{ classUid: 'class:wizard|phb', subclassUid: 'subclass:wizard|phb|evocation|phb', level: 20 }],
      skills: ['arcana', 'history'],
      abilityPicks: [
        ...HUMAN_PICKS,
        { ability: 'int', amount: 2, level: 4 },
        { ability: 'int', amount: 2, level: 8 },
        { ability: 'con', amount: 2, level: 12 },
        { ability: 'con', amount: 2, level: 16 },
        { ability: 'dex', amount: 2, level: 19 },
      ],
      hpMethod: avg(2, 20),
      spells: {
        cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb', 'spell:prestidigitation|phb', 'spell:ray of frost|phb'],
        prepared: [
          'spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb',
          'spell:mage armor|phb', 'spell:identify|phb', 'spell:burning hands|phb', 'spell:invisibility|phb',
          'spell:misty step|phb', 'spell:web|phb', 'spell:fireball|phb', 'spell:counterspell|phb',
          'spell:fly|phb', 'spell:haste|phb', 'spell:polymorph|phb', 'spell:dimension door|phb',
          'spell:wall of force|phb', 'spell:cone of cold|phb', 'spell:animate objects|phb',
          'spell:disintegrate|phb', 'spell:globe of invulnerability|phb', 'spell:teleport|phb',
          'spell:plane shift|phb', 'spell:maze|phb', 'spell:wish|phb',
        ],
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:wizard|phb', hp: { method: 'average' }, subclassUid: 'subclass:wizard|phb|evocation|phb', spellsPrepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb', 'spell:mage armor|phb'] },
        { level: 3, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:identify|phb'] },
        {
          level: 4,
          classUid: 'class:wizard|phb',
          hp: { method: 'average' },
          asi: [{ ability: 'int', amount: 2 }],
          cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb', 'spell:prestidigitation|phb'],
          spellsPrepared: ['spell:burning hands|phb', 'spell:invisibility|phb'],
        },
        { level: 5, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:misty step|phb'] },
        { level: 6, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:web|phb'] },
        { level: 7, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:fireball|phb'] },
        { level: 8, classUid: 'class:wizard|phb', hp: { method: 'average' }, asi: [{ ability: 'int', amount: 2 }], spellsPrepared: ['spell:counterspell|phb', 'spell:fly|phb'] },
        { level: 9, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:haste|phb'] },
        { level: 10, classUid: 'class:wizard|phb', hp: { method: 'average' }, cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb', 'spell:prestidigitation|phb', 'spell:ray of frost|phb'], spellsPrepared: ['spell:polymorph|phb'] },
        { level: 11, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:dimension door|phb'] },
        { level: 12, classUid: 'class:wizard|phb', hp: { method: 'average' }, asi: [{ ability: 'con', amount: 2 }], spellsPrepared: ['spell:wall of force|phb'] },
        { level: 13, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:cone of cold|phb'] },
        { level: 14, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:animate objects|phb'] },
        { level: 15, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:disintegrate|phb'] },
        { level: 16, classUid: 'class:wizard|phb', hp: { method: 'average' }, asi: [{ ability: 'con', amount: 2 }], spellsPrepared: ['spell:globe of invulnerability|phb'] },
        { level: 17, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:teleport|phb'] },
        { level: 18, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:plane shift|phb'] },
        { level: 19, classUid: 'class:wizard|phb', hp: { method: 'average' }, asi: [{ ability: 'dex', amount: 2 }], spellsPrepared: ['spell:maze|phb'] },
        { level: 20, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:wish|phb'] },
      ],
    },
    expected: {
      level: 20,
      proficiencyBonus: 6,
      hpMax: 162,
      abilities: { int: 20, con: 19, dex: 16, wis: 13, cha: 11, str: 9 },
      saves: { str: -1, dex: 3, con: 4, int: 11, wis: 7, cha: 0 },
      slots: [4, 3, 3, 3, 3, 2, 2, 1, 1],
      spellcasting: [
        { classUid: 'class:wizard|phb', ability: 'int', saveDC: '19', attackBonus: '+11', cantrips: 5, prepared: 25, known: null, knownFixed: 44, preparedChange: 'restLong' },
      ],
      features: [{ name: 'School of Evocation', level: 2 }],
    },
  },
  {
    id: 'R14-16',
    build: {
      ...frame({ str: 20, dex: 18, con: 19, cha: 15, wis: 11, int: 9 }, { str: 15, dex: 14, con: 13, cha: 12, wis: 10, int: 8 }),
      classes: [{ classUid: 'class:fighter|phb', subclassUid: 'subclass:fighter|phb|champion|phb', level: 20 }],
      skills: ['acrobatics', 'animal handling'],
      abilityPicks: [
        ...HUMAN_PICKS,
        { ability: 'str', amount: 2, level: 4 },
        { ability: 'con', amount: 2, level: 6 },
        { ability: 'str', amount: 2, level: 8 },
        { ability: 'con', amount: 2, level: 12 },
        { ability: 'con', amount: 1, level: 14 },
        { ability: 'dex', amount: 1, level: 14 },
        { ability: 'dex', amount: 2, level: 16 },
        { ability: 'cha', amount: 2, level: 19 },
      ],
      hpMethod: avg(2, 20),
      equipment: [{ uid: 'item:chain mail|phb', count: 1 }],
      equipmentChoice: { lines: { '0': 'a', '1': 'a', '2': 'a', '3': 'a' } },
      spells: { fightingStyle: 'Archery' },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 3, classUid: 'class:fighter|phb', hp: { method: 'average' }, subclassUid: 'subclass:fighter|phb|champion|phb' },
        { level: 4, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'str', amount: 2 }] },
        { level: 5, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 6, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'con', amount: 2 }] },
        { level: 7, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 8, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'str', amount: 2 }] },
        { level: 9, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 10, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 11, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 12, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'con', amount: 2 }] },
        { level: 13, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 14, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'con', amount: 1 }, { ability: 'dex', amount: 1 }] },
        { level: 15, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 16, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'dex', amount: 2 }] },
        { level: 17, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 18, classUid: 'class:fighter|phb', hp: { method: 'average' } },
        { level: 19, classUid: 'class:fighter|phb', hp: { method: 'average' }, asi: [{ ability: 'cha', amount: 2 }] },
        { level: 20, classUid: 'class:fighter|phb', hp: { method: 'average' } },
      ],
    },
    expected: {
      level: 20,
      proficiencyBonus: 6,
      hpMax: 204,
      abilities: { str: 20, dex: 18, con: 19, cha: 15, wis: 11, int: 9 },
      saves: { str: 11, dex: 4, con: 10, int: -1, wis: 0, cha: 2 },
      ac: 16,
      initiativeBonus: 4,
      features: [
        { name: 'Champion', level: 3 },
        { name: 'Extra Attack', level: 5 },
        { name: 'Extra Attack (2)', level: 11 },
        { name: 'Extra Attack (3)', level: 20 },
      ],
    },
  },
  {
    id: 'R14-17',
    build: {
      ...frame({ wis: 16, con: 15, int: 14, cha: 13, str: 11, dex: 9 }, { wis: 15, con: 14, int: 13, cha: 12, str: 10, dex: 8 }),
      classes: [
        { classUid: 'class:cleric|phb', subclassUid: 'subclass:cleric|phb|life|phb', level: 5, order: 0 },
        { classUid: 'class:wizard|phb', subclassUid: 'subclass:wizard|phb|evocation|phb', level: 5, order: 1 },
      ],
      skills: ['history', 'insight'],
      hpMethod: [...avg(2, 5, 'class:cleric|phb'), ...avg(6, 10, 'class:wizard|phb')],
      spells: {
        cantrips: [
          'spell:sacred flame|phb', 'spell:guidance|phb', 'spell:light|phb', 'spell:thaumaturgy|phb',
          'spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:ray of frost|phb', 'spell:shocking grasp|phb',
        ],
        // Per-class prepared lists since 1.6.3 (D41): the cleric owns its 8, the wizard its 7 —
        // the D38-era flat list (sized to the summed 15) is the legacy shape this fixture migrated from.
        preparedByClass: {
          'class:cleric|phb': [
            'spell:guiding bolt|phb', 'spell:healing word|phb', 'spell:sanctuary|phb', 'spell:shield of faith|phb',
            'spell:cure wounds|phb', 'spell:spiritual weapon|phb', 'spell:hold person|phb', 'spell:dispel magic|phb',
          ],
          'class:wizard|phb': [
            'spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb',
            'spell:mage armor|phb', 'spell:misty step|phb', 'spell:invisibility|phb',
          ],
        },
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:cleric|phb', hp: { method: 'average' }, spellsPrepared: ['spell:guiding bolt|phb', 'spell:healing word|phb', 'spell:sanctuary|phb', 'spell:shield of faith|phb', 'spell:cure wounds|phb'] },
        { level: 3, classUid: 'class:cleric|phb', hp: { method: 'average' }, spellsPrepared: ['spell:spiritual weapon|phb'] },
        { level: 4, classUid: 'class:cleric|phb', hp: { method: 'average' }, cantrips: ['spell:sacred flame|phb', 'spell:guidance|phb', 'spell:light|phb', 'spell:thaumaturgy|phb'], spellsPrepared: ['spell:hold person|phb'] },
        { level: 5, classUid: 'class:cleric|phb', hp: { method: 'average' }, spellsPrepared: ['spell:dispel magic|phb'] },
        {
          level: 6,
          classUid: 'class:wizard|phb',
          hp: { method: 'average' },
          cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:ray of frost|phb'],
          spellsPrepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb'],
        },
        { level: 7, classUid: 'class:wizard|phb', hp: { method: 'average' }, subclassUid: 'subclass:wizard|phb|evocation|phb', spellsPrepared: ['spell:detect magic|phb'] },
        { level: 8, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:mage armor|phb'] },
        { level: 9, classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsPrepared: ['spell:misty step|phb'] },
        { level: 10, classUid: 'class:wizard|phb', hp: { method: 'average' }, cantrips: ['spell:shocking grasp|phb'], spellsPrepared: ['spell:invisibility|phb'] },
      ],
    },
    expected: {
      level: 10,
      proficiencyBonus: 4,
      hpMax: 68,
      abilities: { wis: 16, con: 15, int: 14, cha: 13, str: 11, dex: 9 },
      saves: { str: 0, dex: -1, con: 2, int: 2, wis: 7, cha: 5 },
      slots: [4, 3, 3, 3, 2],
      spellcasting: [
        { classUid: 'class:cleric|phb', ability: 'wis', saveDC: '15', attackBonus: '+7', cantrips: 4, prepared: 8, known: null, knownFixed: null, preparedChange: 'restLong' },
        { classUid: 'class:wizard|phb', ability: 'int', saveDC: '14', attackBonus: '+6', cantrips: 4, prepared: 7, known: null, knownFixed: 14, preparedChange: 'restLong' },
      ],
      features: [
        { name: 'Life Domain', level: 1 },
        { name: 'School of Evocation', level: 2 },
      ],
      // Doc §16's old wording counted only the level-1 domain pair ("+2"); corrected on main.
      // The build prepares 8 by choice; the six always-prepared Life Domain spells (levels 1/3/5)
      // are granted spells on the sheet, not chosen prepared.
      grantedSpells: [
        { name: 'Bless', from: 'subclass', kind: 'prepared' },
        { name: 'Cure Wounds', from: 'subclass', kind: 'prepared' },
        { name: 'Lesser Restoration', from: 'subclass', kind: 'prepared' },
        { name: 'Spiritual Weapon', from: 'subclass', kind: 'prepared' },
        { name: 'Beacon of Hope', from: 'subclass', kind: 'prepared' },
        { name: 'Revivify', from: 'subclass', kind: 'prepared' },
      ],
      expectedWarnings: ['asi-unrecorded'],
    },
  },
  {
    id: 'R14-18',
    build: {
      ...frame({ cha: 16, str: 14, con: 15, dex: 13, int: 9, wis: 11 }, { cha: 15, str: 13, con: 14, dex: 12, int: 8, wis: 10 }),
      classes: [
        { classUid: 'class:paladin|phb', subclassUid: 'subclass:paladin|phb|devotion|phb', level: 6, order: 0 },
        { classUid: 'class:sorcerer|phb', subclassUid: 'subclass:sorcerer|phb|wild|phb', level: 5, order: 1 },
      ],
      skills: ['athletics', 'insight'],
      hpMethod: [...avg(2, 6, 'class:paladin|phb'), ...avg(7, 11, 'class:sorcerer|phb')],
      spells: {
        cantrips: ['spell:acid splash|phb', 'spell:fire bolt|phb', 'spell:light|phb', 'spell:ray of frost|phb', 'spell:dancing lights|phb'],
        known: ['spell:burning hands|phb', 'spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:misty step|phb', 'spell:invisibility|phb'],
        prepared: ['spell:bless|phb', 'spell:cure wounds|phb', 'spell:shield of faith|phb', 'spell:divine favor|phb', 'spell:heroism|phb', 'spell:magic weapon|phb'],
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:paladin|phb', hp: { method: 'average' }, spellsPrepared: ['spell:bless|phb', 'spell:cure wounds|phb', 'spell:shield of faith|phb', 'spell:divine favor|phb'] },
        { level: 3, classUid: 'class:paladin|phb', hp: { method: 'average' }, subclassUid: 'subclass:paladin|phb|devotion|phb' },
        { level: 4, classUid: 'class:paladin|phb', hp: { method: 'average' }, spellsPrepared: ['spell:heroism|phb'] },
        { level: 5, classUid: 'class:paladin|phb', hp: { method: 'average' } },
        { level: 6, classUid: 'class:paladin|phb', hp: { method: 'average' }, spellsPrepared: ['spell:magic weapon|phb'] },
        {
          level: 7,
          classUid: 'class:sorcerer|phb',
          hp: { method: 'average' },
          subclassUid: 'subclass:sorcerer|phb|wild|phb',
          cantrips: ['spell:acid splash|phb', 'spell:fire bolt|phb', 'spell:light|phb', 'spell:ray of frost|phb'],
          spellsKnown: ['spell:burning hands|phb', 'spell:magic missile|phb'],
        },
        { level: 8, classUid: 'class:sorcerer|phb', hp: { method: 'average' }, spellsKnown: ['spell:shield|phb'] },
        { level: 9, classUid: 'class:sorcerer|phb', hp: { method: 'average' }, spellsKnown: ['spell:sleep|phb'] },
        { level: 10, classUid: 'class:sorcerer|phb', hp: { method: 'average' }, cantrips: ['spell:dancing lights|phb'], spellsKnown: ['spell:misty step|phb'] },
        { level: 11, classUid: 'class:sorcerer|phb', hp: { method: 'average' }, spellsKnown: ['spell:invisibility|phb'] },
      ],
    },
    expected: {
      level: 11,
      proficiencyBonus: 4,
      hpMax: 82,
      abilities: { cha: 16, str: 14, con: 15, dex: 13, int: 9, wis: 11 },
      saves: { str: 2, dex: 1, con: 2, int: -1, wis: 4, cha: 7 },
      slots: [4, 3, 3, 2],
      spellcasting: [
        { classUid: 'class:paladin|phb', ability: 'cha', saveDC: '15', attackBonus: '+7', cantrips: 0, prepared: 6, known: null, knownFixed: null, preparedChange: 'restLong' },
        { classUid: 'class:sorcerer|phb', ability: 'cha', saveDC: '15', attackBonus: '+7', cantrips: 5, prepared: null, known: 6, knownFixed: null, preparedChange: 'level' },
      ],
      expectedWarnings: ['asi-unrecorded'],
    },
  },
  {
    id: 'R14-19',
    build: {
      ...frame({ cha: 18, con: 15, dex: 14, wis: 13, str: 11, int: 9 }, { cha: 15, con: 14, dex: 13, wis: 12, str: 10, int: 8 }),
      classes: [{ classUid: 'class:warlock|phb', subclassUid: 'subclass:warlock|phb|fiend|phb', level: 5 }],
      skills: ['arcana', 'deception'],
      abilityPicks: [...HUMAN_PICKS, { ability: 'cha', amount: 2, level: 4 }],
      hpMethod: avg(2, 5),
      spells: {
        cantrips: ['spell:eldritch blast|phb', 'spell:chill touch|phb', 'spell:minor illusion|phb'],
        known: ['spell:hex|phb', 'spell:charm person|phb', 'spell:hellish rebuke|phb', 'spell:misty step|phb', 'spell:invisibility|phb', 'spell:fly|phb'],
        invocations: ['Agonizing Blast', 'Repelling Blast', "Devil's Sight"],
        pact: 'Pact of the Tome',
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:warlock|phb', hp: { method: 'average' }, cantrips: ['spell:eldritch blast|phb', 'spell:chill touch|phb'], spellsKnown: ['spell:hex|phb', 'spell:charm person|phb', 'spell:hellish rebuke|phb'], invocations: ['Agonizing Blast'] },
        { level: 3, classUid: 'class:warlock|phb', hp: { method: 'average' }, spellsKnown: ['spell:misty step|phb'], pact: 'Pact of the Tome' },
        {
          level: 4,
          classUid: 'class:warlock|phb',
          hp: { method: 'average' },
          asi: [{ ability: 'cha', amount: 2 }],
          cantrips: ['spell:minor illusion|phb'],
          spellsKnown: ['spell:invisibility|phb'],
        },
        { level: 5, classUid: 'class:warlock|phb', hp: { method: 'average' }, spellsKnown: ['spell:fly|phb'], invocations: ['Repelling Blast', "Devil's Sight"] },
      ],
    },
    expected: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 38,
      abilities: { cha: 18, con: 15, dex: 14, wis: 13, str: 11, int: 9 },
      saves: { str: 0, dex: 2, con: 2, int: -1, wis: 4, cha: 7 },
      pact: { slots: 2, slotLevel: 3 },
      spellcasting: [
        { classUid: 'class:warlock|phb', ability: 'cha', saveDC: '15', attackBonus: '+7', cantrips: 3, prepared: null, known: 6, knownFixed: null, preparedChange: 'level' },
      ],
      features: [{ name: 'The Fiend', level: 1 }],
      pactInvocations: 3,
    },
  },
  {
    id: 'R14-20',
    build: {
      ...frame({ dex: 16, con: 15, cha: 14, wis: 13, str: 11, int: 9 }, { dex: 15, con: 14, cha: 13, wis: 12, str: 10, int: 8 }),
      classes: [{ classUid: 'class:rogue|phb', subclassUid: 'subclass:rogue|phb|thief|phb', level: 4 }],
      skills: ['acrobatics', 'deception', 'perception', 'stealth'],
      expertise: ['stealth', 'perception'],
      feats: [{ uid: 'feat:alert|phb', level: 4 }],
      hpMethod: avg(2, 4),
      byHand: [{ key: 'alert initiative', note: '+5' }],
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:rogue|phb', hp: { method: 'average' } },
        { level: 3, classUid: 'class:rogue|phb', hp: { method: 'average' }, subclassUid: 'subclass:rogue|phb|thief|phb' },
        { level: 4, classUid: 'class:rogue|phb', hp: { method: 'average' }, feat: { uid: 'feat:alert|phb' } },
      ],
    },
    expected: {
      level: 4,
      proficiencyBonus: 2,
      hpMax: 31,
      abilities: { dex: 16, con: 15, cha: 14, wis: 13, str: 11, int: 9 },
      saves: { str: 0, dex: 5, con: 2, int: 1, wis: 1, cha: 2 },
      initiativeBonus: 3,
      passivePerception: 15,
      skills: { stealth: 7, perception: 5 },
      expectedWarnings: ['by-hand'],
    },
  },
];
