/**
 * The 20 golden reference characters of the 2024 ruleset (docs/design/character-rules.md §17),
 * as stored builds with the Game Designer's expected derived numbers (written from the books and
 * the class data, not engine output). Choices and numbers only — no rules text (§4 data rule).
 *
 * Conventions (§17): standard array as `baseAbilities`, the background's own 3-ability set
 * placed into the final `abilities`; the background's +2/+1 is a weighted choice the engine
 * cannot place itself, so it is recorded as creation `abilityPicks` (no level — see
 * `backgroundPicks`); species, background and origin feat as named; the level-4 ASI is the
 * Ability Score Improvement feat unless the doc names another; average HP after 1.
 *
 * Doc completions where §17 leaves a number-neutral gap:
 * - R24-17/R24-18: the wizard/sorcerer subclasses are unnamed (Evoker, Wild Magic Sorcery);
 *   the level-4 ASI feat is not recorded (the doc's scores are pure array + background), so the
 *   warn-only engine flags `asi-unrecorded` — an expected warning here.
 * - R24-16: the doc lists the ASI feats at 6, 8, 12, 14, 16 but its own score math (Str 17→20,
 *   Con 14→19, Dex 14→18 = 12 points) needs all six fighter ASI feats, so the level-4 feat is
 *   recorded too.
 * - Feat-granted spell/skill/expertise picks (Magic Initiate, Skill Expert) are tier B/C by hand
 *   per §14.3 C-4 — recorded as by-hand entries, never as class spell/skill lists.
 */
import type { CharacterBuild } from '../../../src/character/build';
import type { GoldenCharacter } from './types';

const LANGUAGES = ['common', 'elvish'];

/** Average-method HP choices for character levels `from`…`to`. */
const avg = (from: number, to: number, classUid?: string) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ level: from + i, method: 'average' as const, classUid }));

/**
 * The 2024 background's +2/+1 placement: a weighted choice the engine cannot place itself, so it
 * is recorded as creation picks — no `level`, placed at character creation (build.ts: "the
 * player's placement of choice grants (2024 background sets, feat picks) is `abilityPicks`");
 * validateBuild checks the picks against the background's own alternatives (+2/+1 or
 * +1/+1/+1, §3.2). Derived here from the doc's numbers, with the build's feat-placed score
 * grants subtracted first, so base + background picks + feat scores always equal the stored
 * scores (a feat's score increases live in its feat record's `scores` — their one home).
 */
const backgroundPicks = (
  abilities: NonNullable<CharacterBuild['abilities']>,
  baseAbilities: NonNullable<CharacterBuild['baseAbilities']>,
  featScores: readonly { ability: string; amount: number }[],
): { ability: string; amount: number }[] => {
  const granted: Record<string, number> = {};
  for (const pick of featScores) granted[pick.ability] = (granted[pick.ability] ?? 0) + pick.amount;
  const picks: { ability: string; amount: number }[] = [];
  for (const ability of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) {
    let diff = (abilities[ability] ?? 0) - (baseAbilities[ability] ?? 0) - (granted[ability] ?? 0);
    if (diff < 0) throw new Error(`fixture gap: ${ability} would need ${diff} from the background`);
    while (diff > 0) {
      const amount = Math.min(diff, 2);
      picks.push({ ability, amount });
      diff -= amount;
    }
  }
  return picks;
};

/** The standard-array frame: method, base scores, the two free 2024 language picks, and the
 *  background's +2/+1 as creation `abilityPicks` (the only picks a 2024 build records: ASI
 *  placements live in their feat records' `scores`, which the validator counts once). */
const frame = (
  abilities: NonNullable<CharacterBuild['abilities']>,
  baseAbilities: CharacterBuild['baseAbilities'],
  speciesUid: string,
  backgroundUid: string,
  featScores: readonly { ability: string; amount: number }[] = [],
): Pick<CharacterBuild, 'abilityMethod' | 'abilities' | 'baseAbilities' | 'speciesUid' | 'backgroundUid' | 'languages' | 'abilityPicks'> => ({
  abilityMethod: 'standard',
  abilities,
  baseAbilities,
  speciesUid,
  backgroundUid,
  languages: LANGUAGES,
  abilityPicks: backgroundPicks(abilities, baseAbilities ?? {}, featScores),
});

/** By-hand entries for a Magic Initiate origin feat (2 cantrips + 1 always-prepared spell, C-4). */
const MAGIC_INITIATE_BY_HAND = [
  { key: 'magic initiate cantrips', note: '2' },
  { key: 'magic initiate spell', note: '1' },
];

export const GOLDEN_2024: readonly GoldenCharacter[] = [
  {
    id: 'R24-01',
    build: {
      ...frame({ str: 17, con: 15, dex: 13, wis: 12, int: 10, cha: 8 }, { str: 15, con: 14, dex: 13, wis: 12, int: 10, cha: 8 }, 'race:goliath|xphb', 'background:soldier|xphb'),
      classes: [{ classUid: 'class:barbarian|xphb', level: 1 }],
      skills: ['animal handling', 'athletics'],
      feats: [{ uid: 'feat:savage attacker|xphb', level: 1 }],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 14,
      abilities: { str: 17, con: 15, dex: 13, wis: 12, int: 10, cha: 8 },
      saves: { str: 5, dex: 1, con: 4, int: 0, wis: 1, cha: -1 },
      speed: 35,
      darkvision: null,
      passivePerception: 11,
      expectedWarnings: ['weapon-mastery'],
    },
  },
  {
    id: 'R24-02',
    build: {
      ...frame({ cha: 17, dex: 15, con: 13, wis: 12, int: 10, str: 8 }, { cha: 15, dex: 14, con: 13, wis: 12, int: 10, str: 8 }, 'race:human|xphb', 'background:entertainer|xphb'),
      classes: [{ classUid: 'class:bard|xphb', level: 1 }],
      skills: ['insight', 'persuasion', 'deception', 'stealth'],
      feats: [
        { uid: 'feat:lucky|xphb', level: 1 },
        { uid: 'feat:musician|xphb', level: 1 },
      ],
      spells: {
        cantrips: ['spell:vicious mockery|xphb', 'spell:light|xphb'],
        prepared: ['spell:charm person|xphb', 'spell:healing word|xphb', 'spell:sleep|xphb', 'spell:thunderwave|xphb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 9,
      abilities: { cha: 17, dex: 15, con: 13, wis: 12, int: 10, str: 8 },
      saves: { str: -1, dex: 4, con: 1, int: 0, wis: 1, cha: 5 },
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:bard|xphb', ability: 'cha', saveDC: '13', attackBonus: '+5', cantrips: 2, prepared: 4, known: null, knownFixed: null, preparedChange: 'level' },
      ],
    },
  },
  {
    id: 'R24-03',
    build: {
      ...frame({ wis: 17, cha: 14, con: 14, dex: 12, int: 10, str: 8 }, { wis: 15, cha: 13, con: 14, dex: 12, int: 10, str: 8 }, 'race:dwarf|xphb', 'background:acolyte|xphb'),
      classes: [{ classUid: 'class:cleric|xphb', level: 1 }],
      skills: ['history', 'insight'],
      feats: [{ uid: 'feat:magic initiate; cleric|xphb', level: 1 }],
      byHand: MAGIC_INITIATE_BY_HAND,
      spells: {
        cantrips: ['spell:sacred flame|xphb', 'spell:guidance|xphb', 'spell:light|xphb'],
        prepared: ['spell:guiding bolt|xphb', 'spell:healing word|xphb', 'spell:sanctuary|xphb', 'spell:shield of faith|xphb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { wis: 17, cha: 14, con: 14, dex: 12, int: 10, str: 8 },
      saves: { str: -1, dex: 1, con: 2, int: 0, wis: 5, cha: 4 },
      darkvision: 120,
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:cleric|xphb', ability: 'wis', saveDC: '13', attackBonus: '+5', cantrips: 3, prepared: 4, known: null, knownFixed: null, preparedChange: 'restLong' },
      ],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-04',
    build: {
      ...frame({ wis: 17, con: 15, dex: 13, int: 12, str: 10, cha: 8 }, { wis: 15, con: 14, dex: 13, int: 12, str: 10, cha: 8 }, 'race:elf|xphb', 'background:guide|xphb'),
      classes: [{ classUid: 'class:druid|xphb', level: 1 }],
      skills: ['arcana', 'animal handling', 'insight'],
      feats: [{ uid: 'feat:magic initiate; druid|xphb', level: 1 }],
      byHand: MAGIC_INITIATE_BY_HAND,
      spells: {
        cantrips: ['spell:druidcraft|xphb', 'spell:produce flame|xphb'],
        prepared: ['spell:cure wounds|xphb', 'spell:entangle|xphb', 'spell:faerie fire|xphb', 'spell:thunderwave|xphb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { wis: 17, con: 15, dex: 13, int: 12, str: 10, cha: 8 },
      saves: { str: 0, dex: 1, con: 2, int: 3, wis: 5, cha: -1 },
      darkvision: 60,
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:druid|xphb', ability: 'wis', saveDC: '13', attackBonus: '+5', cantrips: 2, prepared: 4, known: null, knownFixed: null, preparedChange: 'restLong' },
      ],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-05',
    build: {
      ...frame({ str: 17, con: 14, dex: 14, cha: 12, wis: 10, int: 8 }, { str: 15, con: 13, dex: 14, cha: 12, wis: 10, int: 8 }, 'race:human|xphb', 'background:soldier|xphb'),
      classes: [{ classUid: 'class:fighter|xphb', level: 1 }],
      skills: ['acrobatics', 'animal handling', 'stealth'],
      feats: [
        { uid: 'feat:archery|xphb', level: 1 },
        { uid: 'feat:skilled|xphb', level: 1 },
        { uid: 'feat:savage attacker|xphb', level: 1 },
      ],
      equipment: [{ uid: 'item:chain mail|xphb', count: 1 }],
      equipmentChoice: { kit: 'A' },
      byHand: [{ key: 'weapon mastery', note: '3' }],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 12,
      abilities: { str: 17, con: 14, dex: 14, cha: 12, wis: 10, int: 8 },
      saves: { str: 5, dex: 2, con: 4, int: -1, wis: 0, cha: 1 },
      ac: 16,
      passivePerception: 10,
      expectedWarnings: ['by-hand', 'weapon-mastery'],
    },
  },
  {
    id: 'R24-06',
    build: {
      ...frame({ dex: 17, wis: 14, con: 13, int: 12, str: 11, cha: 8 }, { dex: 15, str: 10, wis: 14, con: 13, int: 12, cha: 8 }, 'race:halfling|xphb', 'background:entertainer|xphb'),
      classes: [{ classUid: 'class:monk|xphb', level: 1 }],
      skills: ['acrobatics', 'athletics'],
      feats: [{ uid: 'feat:musician|xphb', level: 1 }],
      byHand: [
        { key: 'unarmored defense AC', note: '15' },
        { key: 'martial arts die', note: 'd4' },
      ],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 9,
      abilities: { dex: 17, wis: 14, con: 13, int: 12, str: 11, cha: 8 },
      saves: { str: 2, dex: 5, con: 1, int: 1, wis: 2, cha: -1 },
      ac: 13,
      size: ['S'],
      features: [{ name: 'Unarmored Defense', level: 1 }],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-07',
    build: {
      ...frame({ str: 17, con: 14, cha: 14, wis: 12, dex: 10, int: 8 }, { str: 15, con: 13, cha: 14, wis: 12, dex: 10, int: 8 }, 'race:dragonborn|xphb', 'background:soldier|xphb'),
      classes: [{ classUid: 'class:paladin|xphb', level: 1 }],
      skills: ['athletics', 'insight'],
      feats: [{ uid: 'feat:savage attacker|xphb', level: 1 }],
      spells: { prepared: ['spell:bless|xphb', 'spell:divine favor|xphb'] },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 12,
      abilities: { str: 17, con: 14, cha: 14, wis: 12, dex: 10, int: 8 },
      saves: { str: 3, dex: 0, con: 2, int: -1, wis: 3, cha: 4 },
      darkvision: 60,
      slots: [2, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:paladin|xphb', ability: 'cha', saveDC: '12', attackBonus: '+4', cantrips: 0, prepared: 2, known: null, knownFixed: null, preparedChange: 'restLong' },
      ],
      expectedWarnings: ['weapon-mastery'],
    },
  },
  {
    id: 'R24-08',
    build: {
      ...frame({ dex: 17, wis: 15, con: 13, int: 12, str: 10, cha: 8 }, { dex: 15, wis: 14, con: 13, int: 12, str: 10, cha: 8 }, 'race:elf|xphb', 'background:guide|xphb'),
      classes: [{ classUid: 'class:ranger|xphb', level: 1 }],
      skills: ['animal handling', 'athletics', 'insight'],
      feats: [{ uid: 'feat:magic initiate; druid|xphb', level: 1 }],
      byHand: MAGIC_INITIATE_BY_HAND,
      spells: { prepared: ['spell:cure wounds|xphb', "spell:hunter's mark|xphb"] },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 11,
      abilities: { dex: 17, wis: 15, con: 13, int: 12, str: 10, cha: 8 },
      saves: { str: 2, dex: 5, con: 1, int: 1, wis: 2, cha: -1 },
      darkvision: 60,
      slots: [2, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:ranger|xphb', ability: 'wis', saveDC: '12', attackBonus: '+4', cantrips: 0, prepared: 2, known: null, knownFixed: null, preparedChange: 'restLong' },
      ],
      expectedWarnings: ['by-hand', 'weapon-mastery'],
    },
  },
  {
    id: 'R24-09',
    build: {
      ...frame({ dex: 17, con: 15, int: 13, wis: 12, str: 10, cha: 8 }, { dex: 15, con: 14, int: 13, wis: 12, str: 10, cha: 8 }, 'race:halfling|xphb', 'background:criminal|xphb'),
      classes: [{ classUid: 'class:rogue|xphb', level: 1 }],
      skills: ['acrobatics', 'athletics', 'deception', 'insight'],
      feats: [{ uid: 'feat:alert|xphb', level: 1 }],
      byHand: [
        { key: 'expertise', note: '2' },
        { key: 'sneak attack', note: '1d6' },
      ],
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { dex: 17, con: 15, int: 13, wis: 12, str: 10, cha: 8 },
      saves: { str: 0, dex: 5, con: 2, int: 3, wis: 1, cha: -1 },
      passivePerception: 11,
      features: [{ name: 'Sneak Attack', level: 1 }],
      expectedWarnings: ['by-hand', 'weapon-mastery'],
    },
  },
  {
    id: 'R24-10',
    build: {
      ...frame({ cha: 15, con: 16, dex: 13, int: 13, wis: 10, str: 8 }, { con: 14, int: 12, cha: 15, dex: 13, wis: 10, str: 8 }, 'race:human|xphb', 'background:sage|xphb'),
      classes: [{ classUid: 'class:sorcerer|xphb', level: 1 }],
      skills: ['arcana', 'deception', 'persuasion'],
      feats: [
        { uid: 'feat:magic initiate; wizard|xphb', level: 1 },
        { uid: 'feat:tough|xphb', level: 1 },
      ],
      byHand: [{ key: 'tough HP', note: '11' }, ...MAGIC_INITIATE_BY_HAND],
      spells: {
        cantrips: ['spell:acid splash|xphb', 'spell:fire bolt|xphb', 'spell:light|xphb', 'spell:ray of frost|xphb'],
        prepared: ['spell:burning hands|xphb', 'spell:magic missile|xphb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 9,
      abilities: { cha: 15, con: 16, dex: 13, int: 13, wis: 10, str: 8 },
      saves: { str: -1, dex: 1, con: 5, int: 1, wis: 0, cha: 4 },
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:sorcerer|xphb', ability: 'cha', saveDC: '12', attackBonus: '+4', cantrips: 4, prepared: 2, known: null, knownFixed: null, preparedChange: 'level' },
      ],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-11',
    build: {
      ...frame({ cha: 17, con: 15, dex: 13, wis: 12, int: 10, str: 8 }, { cha: 15, con: 14, dex: 13, wis: 12, int: 10, str: 8 }, 'race:tiefling|xphb', 'background:charlatan|xphb'),
      classes: [{ classUid: 'class:warlock|xphb', level: 1 }],
      skills: ['arcana', 'deception'],
      feats: [{ uid: 'feat:skilled|xphb', level: 1 }],
      byHand: [{ key: 'eldritch invocation', note: '1' }],
      spells: {
        cantrips: ['spell:eldritch blast|xphb', 'spell:chill touch|xphb'],
        prepared: ['spell:hex|xphb', 'spell:charm person|xphb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 10,
      abilities: { cha: 17, con: 15, dex: 13, wis: 12, int: 10, str: 8 },
      saves: { str: -1, dex: 1, con: 2, int: 0, wis: 3, cha: 5 },
      darkvision: 60,
      slots: [],
      pact: { slots: 1, slotLevel: 1 },
      spellcasting: [
        { classUid: 'class:warlock|xphb', ability: 'cha', saveDC: '13', attackBonus: '+5', cantrips: 2, prepared: 2, known: null, knownFixed: null, preparedChange: 'level' },
      ],
      pactInvocations: 1,
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-12',
    build: {
      ...frame({ int: 17, con: 15, dex: 13, wis: 12, str: 10, cha: 8 }, { int: 15, con: 14, dex: 13, wis: 12, str: 10, cha: 8 }, 'race:gnome|xphb', 'background:sage|xphb'),
      classes: [{ classUid: 'class:wizard|xphb', level: 1 }],
      skills: ['arcana', 'history'],
      feats: [{ uid: 'feat:magic initiate; wizard|xphb', level: 1 }],
      byHand: MAGIC_INITIATE_BY_HAND,
      spells: {
        cantrips: ['spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:light|xphb'],
        prepared: ['spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb'],
      },
    },
    expected: {
      level: 1,
      proficiencyBonus: 2,
      hpMax: 8,
      abilities: { int: 17, con: 15, dex: 13, wis: 12, str: 10, cha: 8 },
      saves: { str: 0, dex: 1, con: 2, int: 5, wis: 3, cha: -1 },
      darkvision: 60,
      size: ['S'],
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:wizard|xphb', ability: 'int', saveDC: '13', attackBonus: '+5', cantrips: 3, prepared: 4, known: null, knownFixed: 6, preparedChange: 'restLong' },
      ],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-13',
    build: {
      ...frame({ str: 19, con: 14, dex: 14, cha: 12, wis: 10, int: 8 }, { str: 15, con: 13, dex: 14, cha: 12, wis: 10, int: 8 }, 'race:human|xphb', 'background:soldier|xphb', [{ ability: 'str', amount: 2 }]),
      classes: [{ classUid: 'class:fighter|xphb', subclassUid: 'subclass:fighter|xphb|champion|phb', level: 5 }],
      skills: ['acrobatics', 'animal handling', 'stealth'],
      feats: [
        { uid: 'feat:archery|xphb', level: 1 },
        { uid: 'feat:skilled|xphb', level: 1 },
        { uid: 'feat:savage attacker|xphb', level: 1 },
        { uid: 'feat:ability score improvement|xphb', level: 4, scores: [{ ability: 'str', amount: 2 }] },
      ],
      hpMethod: avg(2, 5),
      equipment: [{ uid: 'item:chain mail|xphb', count: 1 }],
      equipmentChoice: { kit: 'A' },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 3, classUid: 'class:fighter|xphb', hp: { method: 'average' }, subclassUid: 'subclass:fighter|xphb|champion|phb' },
        { level: 4, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'str', amount: 2 }] } },
        { level: 5, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
      ],
    },
    expected: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 44,
      abilities: { str: 19, con: 14, dex: 14, cha: 12, wis: 10, int: 8 },
      saves: { str: 7, dex: 2, con: 5, int: -1, wis: 0, cha: 1 },
      ac: 16,
      features: [
        { name: 'Champion', level: 3 },
        { name: 'Extra Attack', level: 5 },
      ],
      expectedWarnings: ['weapon-mastery'],
    },
  },
  {
    id: 'R24-14',
    build: {
      ...frame({ int: 19, con: 15, dex: 13, wis: 12, str: 10, cha: 8 }, { int: 15, con: 14, dex: 13, wis: 12, str: 10, cha: 8 }, 'race:gnome|xphb', 'background:sage|xphb', [{ ability: 'int', amount: 2 }]),
      classes: [{ classUid: 'class:wizard|xphb', subclassUid: 'subclass:wizard|xphb|evoker|xphb', level: 5 }],
      skills: ['arcana', 'history'],
      feats: [
        { uid: 'feat:magic initiate; wizard|xphb', level: 1 },
        { uid: 'feat:ability score improvement|xphb', level: 4, scores: [{ ability: 'int', amount: 2 }] },
      ],
      hpMethod: avg(2, 5),
      byHand: MAGIC_INITIATE_BY_HAND,
      spells: {
        cantrips: ['spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:light|xphb', 'spell:prestidigitation|xphb'],
        prepared: [
          'spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb',
          'spell:mage armor|xphb', 'spell:misty step|xphb', 'spell:invisibility|xphb', 'spell:web|xphb', 'spell:fireball|xphb',
        ],
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb', 'spell:mage armor|xphb'] },
        { level: 3, classUid: 'class:wizard|xphb', hp: { method: 'average' }, subclassUid: 'subclass:wizard|xphb|evoker|xphb', spellsPrepared: ['spell:misty step|xphb'] },
        {
          level: 4,
          classUid: 'class:wizard|xphb',
          hp: { method: 'average' },
          feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'int', amount: 2 }] },
          cantrips: ['spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:light|xphb', 'spell:prestidigitation|xphb'],
          spellsPrepared: ['spell:invisibility|xphb'],
        },
        { level: 5, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:web|xphb', 'spell:fireball|xphb'] },
      ],
    },
    expected: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 32,
      abilities: { int: 19, con: 15, dex: 13, wis: 12, str: 10, cha: 8 },
      saves: { str: 0, dex: 1, con: 2, int: 7, wis: 4, cha: -1 },
      slots: [4, 3, 2, 0, 0, 0, 0, 0, 0],
      spellcasting: [
        { classUid: 'class:wizard|xphb', ability: 'int', saveDC: '15', attackBonus: '+7', cantrips: 4, prepared: 9, known: null, knownFixed: 14, preparedChange: 'restLong' },
      ],
      features: [{ name: 'Evoker', level: 3 }],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-15',
    build: {
      ...frame({ int: 20, con: 18, dex: 15, wis: 12, str: 10, cha: 8 }, { int: 15, con: 14, dex: 13, wis: 12, str: 10, cha: 8 }, 'race:gnome|xphb', 'background:sage|xphb', [
        { ability: 'int', amount: 2 },
        { ability: 'con', amount: 2 },
        { ability: 'int', amount: 1 },
        { ability: 'con', amount: 1 },
        { ability: 'dex', amount: 2 },
      ]),
      classes: [{ classUid: 'class:wizard|xphb', subclassUid: 'subclass:wizard|xphb|evoker|xphb', level: 20 }],
      skills: ['arcana', 'history'],
      feats: [
        { uid: 'feat:magic initiate; wizard|xphb', level: 1 },
        { uid: 'feat:ability score improvement|xphb', level: 4, scores: [{ ability: 'int', amount: 2 }] },
        { uid: 'feat:ability score improvement|xphb', level: 8, scores: [{ ability: 'con', amount: 2 }] },
        { uid: 'feat:ability score improvement|xphb', level: 12, scores: [{ ability: 'int', amount: 1 }, { ability: 'con', amount: 1 }] },
        { uid: 'feat:ability score improvement|xphb', level: 16, scores: [{ ability: 'dex', amount: 2 }] },
        { uid: 'feat:boon of fate|xphb', level: 19 },
      ],
      hpMethod: avg(2, 20),
      byHand: MAGIC_INITIATE_BY_HAND,
      spells: {
        cantrips: ['spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:light|xphb', 'spell:prestidigitation|xphb', 'spell:ray of frost|xphb'],
        prepared: [
          'spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb',
          'spell:mage armor|xphb', 'spell:identify|xphb', 'spell:burning hands|xphb', 'spell:invisibility|xphb',
          'spell:misty step|xphb', 'spell:web|xphb', 'spell:fireball|xphb', 'spell:counterspell|xphb',
          'spell:fly|xphb', 'spell:haste|xphb', 'spell:polymorph|xphb', 'spell:dimension door|xphb',
          'spell:wall of force|xphb', 'spell:cone of cold|xphb', 'spell:animate objects|xphb',
          'spell:disintegrate|xphb', 'spell:globe of invulnerability|xphb', 'spell:teleport|xphb',
          'spell:plane shift|xphb', 'spell:maze|xphb', 'spell:wish|xphb',
        ],
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb', 'spell:mage armor|xphb'] },
        { level: 3, classUid: 'class:wizard|xphb', hp: { method: 'average' }, subclassUid: 'subclass:wizard|xphb|evoker|xphb', spellsPrepared: ['spell:identify|xphb'] },
        {
          level: 4,
          classUid: 'class:wizard|xphb',
          hp: { method: 'average' },
          feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'int', amount: 2 }] },
          cantrips: ['spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:light|xphb', 'spell:prestidigitation|xphb'],
          spellsPrepared: ['spell:burning hands|xphb'],
        },
        { level: 5, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:invisibility|xphb', 'spell:misty step|xphb'] },
        { level: 6, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:web|xphb'] },
        { level: 7, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:fireball|xphb'] },
        { level: 8, classUid: 'class:wizard|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'con', amount: 2 }] }, spellsPrepared: ['spell:counterspell|xphb'] },
        { level: 9, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:fly|xphb', 'spell:haste|xphb'] },
        { level: 10, classUid: 'class:wizard|xphb', hp: { method: 'average' }, cantrips: ['spell:ray of frost|xphb'], spellsPrepared: ['spell:polymorph|xphb'] },
        { level: 11, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:dimension door|xphb'] },
        { level: 12, classUid: 'class:wizard|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'int', amount: 1 }, { ability: 'con', amount: 1 }] } },
        { level: 13, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:wall of force|xphb'] },
        { level: 14, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:cone of cold|xphb'] },
        { level: 15, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:animate objects|xphb'] },
        { level: 16, classUid: 'class:wizard|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'dex', amount: 2 }] }, spellsPrepared: ['spell:disintegrate|xphb', 'spell:globe of invulnerability|xphb'] },
        { level: 17, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:teleport|xphb'] },
        { level: 18, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:plane shift|xphb'] },
        { level: 19, classUid: 'class:wizard|xphb', hp: { method: 'average' }, feat: { uid: 'feat:boon of fate|xphb' }, spellsPrepared: ['spell:maze|xphb'] },
        { level: 20, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:wish|xphb'] },
      ],
    },
    expected: {
      level: 20,
      proficiencyBonus: 6,
      hpMax: 162,
      abilities: { int: 20, con: 18, dex: 15, wis: 12, str: 10, cha: 8 },
      saves: { str: 0, dex: 2, con: 4, int: 11, wis: 7, cha: -1 },
      slots: [4, 3, 3, 3, 3, 2, 2, 1, 1],
      spellcasting: [
        { classUid: 'class:wizard|xphb', ability: 'int', saveDC: '19', attackBonus: '+11', cantrips: 5, prepared: 25, known: null, knownFixed: 44, preparedChange: 'restLong' },
      ],
      features: [{ name: 'Evoker', level: 3 }],
      expectedWarnings: ['by-hand'],
    },
  },
  {
    id: 'R24-16',
    build: {
      ...frame({ str: 20, con: 19, dex: 18, cha: 12, wis: 10, int: 8 }, { str: 15, con: 13, dex: 14, cha: 12, wis: 10, int: 8 }, 'race:human|xphb', 'background:soldier|xphb', [
        { ability: 'str', amount: 2 },
        { ability: 'con', amount: 2 },
        { ability: 'str', amount: 1 },
        { ability: 'con', amount: 1 },
        { ability: 'con', amount: 2 },
        { ability: 'dex', amount: 2 },
        { ability: 'dex', amount: 2 },
      ]),
      classes: [{ classUid: 'class:fighter|xphb', subclassUid: 'subclass:fighter|xphb|champion|phb', level: 20 }],
      skills: ['acrobatics', 'animal handling', 'stealth'],
      feats: [
        { uid: 'feat:archery|xphb', level: 1 },
        { uid: 'feat:skilled|xphb', level: 1 },
        { uid: 'feat:savage attacker|xphb', level: 1 },
        { uid: 'feat:ability score improvement|xphb', level: 4, scores: [{ ability: 'str', amount: 2 }] },
        { uid: 'feat:ability score improvement|xphb', level: 6, scores: [{ ability: 'con', amount: 2 }] },
        { uid: 'feat:ability score improvement|xphb', level: 8, scores: [{ ability: 'str', amount: 1 }, { ability: 'con', amount: 1 }] },
        { uid: 'feat:ability score improvement|xphb', level: 12, scores: [{ ability: 'con', amount: 2 }] },
        { uid: 'feat:ability score improvement|xphb', level: 14, scores: [{ ability: 'dex', amount: 2 }] },
        { uid: 'feat:ability score improvement|xphb', level: 16, scores: [{ ability: 'dex', amount: 2 }] },
        { uid: 'feat:boon of combat prowess|xphb', level: 19 },
      ],
      hpMethod: avg(2, 20),
      equipment: [{ uid: 'item:chain mail|xphb', count: 1 }],
      equipmentChoice: { kit: 'A' },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 3, classUid: 'class:fighter|xphb', hp: { method: 'average' }, subclassUid: 'subclass:fighter|xphb|champion|phb' },
        { level: 4, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'str', amount: 2 }] } },
        { level: 5, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 6, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'con', amount: 2 }] } },
        { level: 7, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 8, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'str', amount: 1 }, { ability: 'con', amount: 1 }] } },
        { level: 9, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 10, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 11, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 12, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'con', amount: 2 }] } },
        { level: 13, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 14, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'dex', amount: 2 }] } },
        { level: 15, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 16, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'dex', amount: 2 }] } },
        { level: 17, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 18, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
        { level: 19, classUid: 'class:fighter|xphb', hp: { method: 'average' }, feat: { uid: 'feat:boon of combat prowess|xphb' } },
        { level: 20, classUid: 'class:fighter|xphb', hp: { method: 'average' } },
      ],
    },
    expected: {
      level: 20,
      proficiencyBonus: 6,
      hpMax: 204,
      abilities: { str: 20, con: 19, dex: 18, cha: 12, wis: 10, int: 8 },
      saves: { str: 11, dex: 4, con: 10, int: -1, wis: 0, cha: 1 },
      ac: 16,
      initiativeBonus: 4,
      features: [
        { name: 'Champion', level: 3 },
        { name: 'Extra Attack', level: 5 },
        { name: 'Two Extra Attacks', level: 11 },
        { name: 'Three Extra Attacks', level: 20 },
      ],
      expectedWarnings: ['weapon-mastery'],
    },
  },
  {
    id: 'R24-17',
    build: {
      ...frame({ wis: 17, int: 14, con: 14, cha: 12, dex: 10, str: 8 }, { wis: 15, int: 13, con: 14, cha: 12, dex: 10, str: 8 }, 'race:dwarf|xphb', 'background:acolyte|xphb'),
      classes: [
        { classUid: 'class:cleric|xphb', subclassUid: 'subclass:cleric|xphb|life|xphb', level: 5, order: 0 },
        { classUid: 'class:wizard|xphb', subclassUid: 'subclass:wizard|xphb|evoker|xphb', level: 5, order: 1 },
      ],
      skills: ['history', 'insight'],
      feats: [{ uid: 'feat:magic initiate; cleric|xphb', level: 1 }],
      byHand: MAGIC_INITIATE_BY_HAND,
      hpMethod: [...avg(2, 5, 'class:cleric|xphb'), ...avg(6, 10, 'class:wizard|xphb')],
      spells: {
        cantrips: [
          'spell:sacred flame|xphb', 'spell:guidance|xphb', 'spell:light|xphb', 'spell:thaumaturgy|xphb',
          'spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:ray of frost|xphb', 'spell:prestidigitation|xphb',
        ],
        // Per-class prepared lists since 1.6.3 (D41): the cleric owns its 9, the wizard its 9 —
        // the D38-era flat list (sized to the summed 18) is the legacy shape this fixture migrated from.
        preparedByClass: {
          'class:cleric|xphb': [
            'spell:guiding bolt|xphb', 'spell:healing word|xphb', 'spell:sanctuary|xphb', 'spell:shield of faith|xphb',
            'spell:cure wounds|xphb', 'spell:command|xphb', 'spell:spiritual weapon|xphb', 'spell:dispel magic|xphb', 'spell:spirit guardians|xphb',
          ],
          'class:wizard|xphb': [
            'spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb',
            'spell:mage armor|xphb', 'spell:misty step|xphb', 'spell:invisibility|xphb', 'spell:web|xphb', 'spell:counterspell|xphb',
          ],
        },
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:cleric|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:guiding bolt|xphb', 'spell:healing word|xphb', 'spell:sanctuary|xphb', 'spell:shield of faith|xphb', 'spell:cure wounds|xphb'] },
        { level: 3, classUid: 'class:cleric|xphb', hp: { method: 'average' }, subclassUid: 'subclass:cleric|xphb|life|xphb', spellsPrepared: ['spell:command|xphb'] },
        { level: 4, classUid: 'class:cleric|xphb', hp: { method: 'average' }, cantrips: ['spell:sacred flame|xphb', 'spell:guidance|xphb', 'spell:light|xphb', 'spell:thaumaturgy|xphb'], spellsPrepared: ['spell:spiritual weapon|xphb'] },
        { level: 5, classUid: 'class:cleric|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:dispel magic|xphb', 'spell:spirit guardians|xphb'] },
        {
          level: 6,
          classUid: 'class:wizard|xphb',
          hp: { method: 'average' },
          cantrips: ['spell:fire bolt|xphb', 'spell:mage hand|xphb', 'spell:ray of frost|xphb'],
          spellsPrepared: ['spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb', 'spell:detect magic|xphb'],
        },
        { level: 7, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:mage armor|xphb'] },
        { level: 8, classUid: 'class:wizard|xphb', hp: { method: 'average' }, subclassUid: 'subclass:wizard|xphb|evoker|xphb', spellsPrepared: ['spell:misty step|xphb'] },
        { level: 9, classUid: 'class:wizard|xphb', hp: { method: 'average' }, cantrips: ['spell:prestidigitation|xphb'], spellsPrepared: ['spell:invisibility|xphb'] },
        { level: 10, classUid: 'class:wizard|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:web|xphb', 'spell:counterspell|xphb'] },
      ],
    },
    expected: {
      level: 10,
      proficiencyBonus: 4,
      hpMax: 68,
      abilities: { wis: 17, int: 14, con: 14, cha: 12, dex: 10, str: 8 },
      saves: { str: -1, dex: 0, con: 2, int: 2, wis: 7, cha: 5 },
      slots: [4, 3, 3, 3, 2],
      spellcasting: [
        { classUid: 'class:cleric|xphb', ability: 'wis', saveDC: '15', attackBonus: '+7', cantrips: 4, prepared: 9, known: null, knownFixed: null, preparedChange: 'restLong' },
        { classUid: 'class:wizard|xphb', ability: 'int', saveDC: '14', attackBonus: '+6', cantrips: 4, prepared: 9, known: null, knownFixed: 14, preparedChange: 'restLong' },
      ],
      features: [
        { name: 'Life Domain', level: 3 },
        { name: 'Evoker', level: 3 },
      ],
      // Doc §17's old "+2 domain" wording counted only the level-1 pair; corrected on main.
      // The build prepares 9 by choice; the six always-prepared Life Domain spells (levels 3/5)
      // are granted spells on the sheet, not chosen prepared.
      grantedSpells: [
        { name: 'Aid', from: 'subclass', kind: 'prepared' },
        { name: 'Bless', from: 'subclass', kind: 'prepared' },
        { name: 'Cure Wounds', from: 'subclass', kind: 'prepared' },
        { name: 'Lesser Restoration', from: 'subclass', kind: 'prepared' },
        { name: 'Mass Healing Word', from: 'subclass', kind: 'prepared' },
        { name: 'Revivify', from: 'subclass', kind: 'prepared' },
      ],
      expectedWarnings: ['asi-unrecorded', 'by-hand'],
    },
  },
  {
    id: 'R24-18',
    build: {
      ...frame({ dex: 17, con: 15, wis: 12, cha: 13, int: 10, str: 8 }, { dex: 15, con: 14, wis: 12, cha: 13, int: 10, str: 8 }, 'race:elf|xphb', 'background:guide|xphb'),
      classes: [
        { classUid: 'class:ranger|xphb', subclassUid: 'subclass:ranger|xphb|hunter|xphb', level: 5, order: 0 },
        { classUid: 'class:sorcerer|xphb', subclassUid: 'subclass:sorcerer|xphb|wild magic|xphb', level: 4, order: 1 },
      ],
      skills: ['animal handling', 'athletics', 'insight'],
      feats: [{ uid: 'feat:magic initiate; druid|xphb', level: 1 }],
      byHand: MAGIC_INITIATE_BY_HAND,
      hpMethod: [...avg(2, 5, 'class:ranger|xphb'), ...avg(6, 9, 'class:sorcerer|xphb')],
      spells: {
        cantrips: ['spell:acid splash|xphb', 'spell:dancing lights|xphb', 'spell:fire bolt|xphb', 'spell:light|xphb', 'spell:ray of frost|xphb'],
        // Per-class prepared lists since 1.6.3 (D41): the ranger owns its 6 (restLong), the sorcerer
        // its 7 (level-locked) — the D38-era flat list (sized to the summed 13) is the legacy shape
        // this fixture migrated from. Mixed timing now needs no compromise: each list follows its
        // own class's timing, so spell-timing-mixed no longer rides this build.
        preparedByClass: {
          'class:ranger|xphb': [
            'spell:cure wounds|xphb', "spell:hunter's mark|xphb", 'spell:entangle|xphb', 'spell:faerie fire|xphb',
            'spell:goodberry|xphb', 'spell:speak with animals|xphb',
          ],
          'class:sorcerer|xphb': [
            'spell:burning hands|xphb', 'spell:magic missile|xphb', 'spell:shield|xphb', 'spell:sleep|xphb',
            'spell:charm person|xphb', 'spell:mage armor|xphb', 'spell:misty step|xphb',
          ],
        },
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:ranger|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:cure wounds|xphb', "spell:hunter's mark|xphb", 'spell:entangle|xphb'] },
        { level: 3, classUid: 'class:ranger|xphb', hp: { method: 'average' }, subclassUid: 'subclass:ranger|xphb|hunter|xphb', spellsPrepared: ['spell:faerie fire|xphb'] },
        { level: 4, classUid: 'class:ranger|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:goodberry|xphb'] },
        { level: 5, classUid: 'class:ranger|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:speak with animals|xphb'] },
        {
          level: 6,
          classUid: 'class:sorcerer|xphb',
          hp: { method: 'average' },
          cantrips: ['spell:acid splash|xphb', 'spell:fire bolt|xphb', 'spell:light|xphb', 'spell:ray of frost|xphb'],
          spellsPrepared: ['spell:burning hands|xphb', 'spell:magic missile|xphb'],
        },
        { level: 7, classUid: 'class:sorcerer|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:shield|xphb', 'spell:sleep|xphb'] },
        { level: 8, classUid: 'class:sorcerer|xphb', hp: { method: 'average' }, subclassUid: 'subclass:sorcerer|xphb|wild magic|xphb', spellsPrepared: ['spell:charm person|xphb', 'spell:mage armor|xphb'] },
        { level: 9, classUid: 'class:sorcerer|xphb', hp: { method: 'average' }, cantrips: ['spell:dancing lights|xphb'], spellsPrepared: ['spell:misty step|xphb'] },
      ],
    },
    expected: {
      // HP: the doc's old line read 62 (12 + 4×8 + 3×6) — a typo for the fourth Sorcerer level's
      // 4×6; corrected on main to 68, which is what the average method yields for Ranger 5/Sorcerer 4.
      level: 9,
      proficiencyBonus: 4,
      hpMax: 68,
      abilities: { dex: 17, con: 15, wis: 12, cha: 13, int: 10, str: 8 },
      saves: { str: 3, dex: 7, con: 2, int: 0, wis: 1, cha: 1 },
      slots: [4, 3, 3, 1],
      spellcasting: [
        { classUid: 'class:ranger|xphb', ability: 'wis', saveDC: '13', attackBonus: '+5', cantrips: 0, prepared: 6, known: null, knownFixed: null, preparedChange: 'restLong' },
        { classUid: 'class:sorcerer|xphb', ability: 'cha', saveDC: '13', attackBonus: '+5', cantrips: 5, prepared: 7, known: null, knownFixed: null, preparedChange: 'level' },
      ],
      // Doc §17 says “cantrips 4 + 2 (feat)”, but the 2024 Sorcerer cantrip table gives 5 at
      // class level 4 (verified in the class data); the book-table number is asserted.
      features: [
        { name: 'Hunter', level: 3 },
        { name: 'Wild Magic Sorcery', level: 3 },
      ],
      expectedWarnings: ['asi-unrecorded', 'by-hand', 'weapon-mastery'],
    },
  },
  {
    id: 'R24-19',
    build: {
      ...frame({ cha: 19, con: 15, dex: 13, wis: 12, int: 10, str: 8 }, { cha: 15, con: 14, dex: 13, wis: 12, int: 10, str: 8 }, 'race:tiefling|xphb', 'background:charlatan|xphb', [{ ability: 'cha', amount: 2 }]),
      classes: [{ classUid: 'class:warlock|xphb', subclassUid: 'subclass:warlock|xphb|fiend|xphb', level: 5 }],
      skills: ['arcana', 'deception'],
      feats: [
        { uid: 'feat:skilled|xphb', level: 1 },
        { uid: 'feat:ability score improvement|xphb', level: 4, scores: [{ ability: 'cha', amount: 2 }] },
      ],
      hpMethod: avg(2, 5),
      spells: {
        cantrips: ['spell:eldritch blast|xphb', 'spell:chill touch|xphb', 'spell:minor illusion|xphb'],
        prepared: ['spell:hex|xphb', 'spell:charm person|xphb', 'spell:hellish rebuke|xphb', 'spell:misty step|xphb', 'spell:hold person|xphb', 'spell:darkness|xphb'],
        invocations: ['Agonizing Blast', 'Repelling Blast', "Devil's Sight", 'Eldritch Mind', 'Gaze of Two Minds'],
      },
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:warlock|xphb', hp: { method: 'average' }, cantrips: ['spell:eldritch blast|xphb', 'spell:chill touch|xphb'], spellsPrepared: ['spell:hex|xphb', 'spell:charm person|xphb', 'spell:hellish rebuke|xphb'], invocations: ['Agonizing Blast', 'Repelling Blast', 'Gaze of Two Minds'] },
        { level: 3, classUid: 'class:warlock|xphb', hp: { method: 'average' }, subclassUid: 'subclass:warlock|xphb|fiend|xphb', spellsPrepared: ['spell:misty step|xphb'] },
        {
          level: 4,
          classUid: 'class:warlock|xphb',
          hp: { method: 'average' },
          feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'cha', amount: 2 }] },
          cantrips: ['spell:minor illusion|xphb'],
          spellsPrepared: ['spell:hold person|xphb'],
        },
        { level: 5, classUid: 'class:warlock|xphb', hp: { method: 'average' }, spellsPrepared: ['spell:darkness|xphb'], invocations: ["Devil's Sight", 'Eldritch Mind'] },
      ],
    },
    expected: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 38,
      abilities: { cha: 19, con: 15, dex: 13, wis: 12, int: 10, str: 8 },
      saves: { str: -1, dex: 1, con: 2, int: 0, wis: 4, cha: 7 },
      pact: { slots: 2, slotLevel: 3 },
      spellcasting: [
        { classUid: 'class:warlock|xphb', ability: 'cha', saveDC: '15', attackBonus: '+7', cantrips: 3, prepared: 6, known: null, knownFixed: null, preparedChange: 'level' },
      ],
      features: [{ name: 'Fiend Patron', level: 3 }],
      pactInvocations: 5,
    },
  },
  {
    id: 'R24-20',
    build: {
      ...frame({ dex: 18, con: 15, int: 13, wis: 12, str: 10, cha: 8 }, { dex: 15, con: 14, int: 13, wis: 12, str: 10, cha: 8 }, 'race:halfling|xphb', 'background:criminal|xphb', [{ ability: 'dex', amount: 1 }]),
      classes: [{ classUid: 'class:rogue|xphb', subclassUid: 'subclass:rogue|xphb|thief|xphb', level: 4 }],
      skills: ['acrobatics', 'athletics', 'deception', 'insight'],
      feats: [
        { uid: 'feat:alert|xphb', level: 1 },
        { uid: 'feat:skill expert|xphb', level: 4, scores: [{ ability: 'dex', amount: 1 }] },
      ],
      hpMethod: avg(2, 4),
      byHand: [
        { key: 'skill expert skill', note: '1' },
        { key: 'skill expert expertise', note: '1' },
      ],
    },
    walk: {
      steps: [
        { level: 2, classUid: 'class:rogue|xphb', hp: { method: 'average' } },
        { level: 3, classUid: 'class:rogue|xphb', hp: { method: 'average' }, subclassUid: 'subclass:rogue|xphb|thief|xphb' },
        { level: 4, classUid: 'class:rogue|xphb', hp: { method: 'average' }, feat: { uid: 'feat:skill expert|xphb', scores: [{ ability: 'dex', amount: 1 }] } },
      ],
    },
    expected: {
      level: 4,
      proficiencyBonus: 2,
      hpMax: 31,
      abilities: { dex: 18, con: 15, int: 13, wis: 12, str: 10, cha: 8 },
      saves: { str: 0, dex: 6, con: 2, int: 3, wis: 1, cha: -1 },
      passivePerception: 11,
      skills: { acrobatics: 6, athletics: 2, deception: 1, insight: 3, 'sleight of hand': 6, stealth: 6 },
      expectedWarnings: ['by-hand', 'weapon-mastery'],
    },
  },
];
