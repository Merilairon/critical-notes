/**
 * Fixture sheets for the PDF renderer tests (task C5.2). Choices and numbers only, both rulesets — no
 * rules text (the §4 data rule): feature and spell NAMES are choices, and every description string
 * below is our own filler wording, never book text. Each fixture parses through the shared sheet schema
 * (C2.1), so the tests also prove the renderer consumes exactly the stored payload shape.
 */
import { characterSheetSchema, type CharacterSheetInput, type CharacterSheetPayload } from '@cn/shared';

const parse = (input: CharacterSheetInput): CharacterSheetPayload => characterSheetSchema.parse(input);

/** The sheet skeleton every fixture starts from. */
const base = (ruleset: '2014' | '2024'): CharacterSheetInput => ({
  ruleset,
  sheetVersion: 1,
  build: {},
  derived: {},
  levelUpLog: [],
  deathSaves: { successes: 0, failures: 0 },
  conditions: [],
  exhaustion: 0,
  concentration: '',
  gmNotes: '',
});

const filler =
  'Fixture filler text, not rules text: a description that wraps across lines and carries no game rules.';

/** R14-style level-1 fighter: a non-caster, so the export is the two-page PDF of C0.6 D6. */
export const simple2014 = parse({
  ...base('2014'),
  build: {
    name: 'Bran Ironfell',
    abilityMethod: 'standard',
    abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 8 },
    classes: [{ classUid: 'fighter', subclassUid: null, level: 1, order: 0 }],
    skills: ['athletics', 'intimidation'],
    tools: ["Smith's tools"],
    languages: ['Common', 'Dwarvish'],
    equipment: [
      { uid: 'chain-mail', name: 'Chain mail', count: 1 },
      { uid: 'greatsword', name: 'Greatsword', count: 1 },
      { uid: 'explorers-pack', name: "Explorer's pack", count: 1 },
      { uid: 'handaxes', name: 'Handaxe', count: 2 },
    ],
    hpMethod: [{ level: 1, method: 'average' }],
  },
  derived: {
    level: 1,
    proficiencyBonus: 2,
    hpMax: 12,
    ac: 16,
    speed: 30,
    initiativeBonus: 2,
    passivePerception: 11,
    abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 8 },
    saves: { str: 5, dex: 2, con: 4, int: 0, wis: 1, cha: -1 },
    saveProficiency: { str: true, con: true },
    skills: { athletics: 5, intimidation: 1, perception: 1 },
    passives: { perception: 11, investigation: 10, insight: 11 },
    features: [
      { name: 'Fighting Style', level: 1 },
      { name: 'Second Wind', level: 1 },
    ],
    playerName: 'Jan',
    speciesName: 'Mountain Dwarf',
    backgroundName: 'Soldier',
    alignment: 'Lawful good',
    classDisplays: [{ name: 'Fighter', subclass: '' }],
    hitDice: '1d10',
    attacks: [{ name: 'Greatsword', bonus: '+5', damage: '2d6+3 slashing', notes: 'two-handed' }],
    equipment: [
      { name: 'Chain mail', count: 1 },
      { name: 'Greatsword', count: 1 },
      { name: "Explorer's pack", count: 1 },
      { name: 'Handaxe', count: 2 },
    ],
    coins: { cp: 15, sp: 20, ep: 0, gp: 10, pp: 0 },
    armorProficiencies: ['All armour', 'Shields'],
    weaponProficiencies: ['Simple weapons', 'Martial weapons'],
    speciesTraits: ['Dwarven resilience', 'Dwarven combat training', 'Stonecunning'],
    personality: { traits: 'Steady and slow to trust.', ideals: 'Craft above speed.', bonds: 'The clan forge.', flaws: 'Holds a grudge.' },
    backgroundText: `${filler} Bran left the clan guard after the mine flood.`,
    appearance: 'Broad, braided beard, missing two fingers.',
    allies: 'The Ironfell clan; sergeant Hilda of the gate watch.',
    extraFeatures: '',
  },
});

/** R24-style level-1 wizard: a caster with slots, so page 3 exists (D6); every 2024 box prints. */
export const simple2024 = parse({
  ...base('2024'),
  build: {
    name: 'Ysolde Rivermoon',
    abilityMethod: 'pointBuy',
    abilities: { str: 8, dex: 14, con: 15, int: 16, wis: 12, cha: 10 },
    classes: [{ classUid: 'wizard', subclassUid: null, level: 1, order: 0 }],
    skills: ['arcana', 'investigation', 'history'],
    languages: ['Common', 'Elvish'],
    equipment: [
      { uid: 'quarterstaff', name: 'Quarterstaff', count: 1 },
      { uid: 'spellbook', name: 'Spellbook', count: 1 },
    ],
    hpMethod: [{ level: 1, method: 'average' }],
  },
  derived: {
    level: 1,
    proficiencyBonus: 2,
    hpMax: 8,
    ac: 12,
    speed: 30,
    initiativeBonus: 2,
    abilities: { str: 8, dex: 14, con: 15, int: 16, wis: 12, cha: 10 },
    saves: { str: -1, dex: 2, con: 2, int: 5, wis: 3, cha: 0 },
    saveProficiency: { int: true, wis: true },
    skills: { arcana: 5, investigation: 5, history: 5, perception: 1 },
    passives: { perception: 11, investigation: 15, insight: 11 },
    features: [
      { name: 'Arcane Recovery', level: 1 },
      { name: 'Ritual Adept', level: 1 },
    ],
    playerName: 'Ines',
    speciesName: 'Elf',
    backgroundName: 'Sage',
    alignment: 'Neutral',
    classDisplays: [{ name: 'Wizard', subclass: '' }],
    hitDice: '1d6',
    // str 8 (−1) + PB 2 on a strength-based non-finesse weapon — corrected to the fixture's own
    // rules math (owner decision 2026-12-21, code-review finding; was '+2' / '1d6 bludgeoning').
    attacks: [{ name: 'Quarterstaff', bonus: '+1', damage: '1d6-1 bludgeoning', notes: '' }],
    equipment: [
      { name: 'Quarterstaff', count: 1 },
      { name: 'Spellbook', count: 1 },
    ],
    coins: { cp: 0, sp: 5, ep: 0, gp: 12, pp: 0 },
    armorProficiencies: [],
    weaponProficiencies: [],
    speciesTraits: ['Darkvision', 'Fey Ancestry', 'Keen Senses'],
    originFeat: { name: 'Magic Initiate', source: 'Sage' },
    weaponMastery: [{ weapon: 'Quarterstaff', mastery: '' }],
    backgroundAbilityIncreases: '+2 Int, +1 Con',
    spellcasting: {
      classes: [{ name: 'Wizard', ability: 'Int', abilityMod: '+3', saveDC: '13', attackBonus: '+5' }],
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      lists: [
        {
          heading: 'Wizard',
          changeTiming: 'changes on level-up',
          levels: [
            { label: 'Cantrips', spells: [{ name: 'Fire Bolt' }, { name: 'Light' }, { name: 'Prestidigitation' }] },
            { label: '1st', spells: [{ name: 'Magic Missile' }, { name: 'Shield' }] },
          ],
        },
      ],
    },
    personality: { traits: 'Curious to a fault.', ideals: 'Knowledge is the only wealth.', bonds: 'Her mother’s spellbook.', flaws: 'Cannot leave a book unopened.' },
    backgroundText: `${filler} Ysolde copied scrolls for the valley archive before setting out.`,
    appearance: 'Tall, silver-haired, ink-stained cuffs.',
    allies: 'The valley archive; master Ellin.',
    extraFeatures: '',
  },
});

const stressFeatureNames = [
  'Fighting Style', 'Second Wind', 'Action Surge', 'Extra Attack', 'Indomitable',
  'Ability Score Improvement', 'Bonus Fixture Feature', 'Bonus Fixture Feat', 'Additional Fixture Trait',
  'Extra Fixture Choice', 'Fixture Specialisation', 'Fixture Mastery Pick',
];

/** The 40-feature stress case (§7.3): a caster, so the export is 3 pages + continuation page(s). */
export const stress40 = (descriptions: boolean, ruleset: '2014' | '2024' = '2014'): CharacterSheetPayload =>
  parse({
    ...base(ruleset),
    build: {
      name: 'Corah Vault',
      abilityMethod: 'pointBuy',
      abilities: { str: 10, dex: 14, con: 15, int: 16, wis: 14, cha: 8 },
      classes: [{ classUid: 'cleric', subclassUid: 'life', level: 5, order: 0 }],
      skills: ['medicine', 'insight', 'persuasion'],
      languages: ['Common', 'Celestial'],
      equipment: [
        { name: 'Chain mail', count: 1 },
        { name: 'Mace', count: 1 },
        { name: 'Shield', count: 1 },
        { name: 'Holy symbol', count: 1 },
        { name: "Priest's pack", count: 1 },
      ],
      hpMethod: [{ level: 1, method: 'average' }],
    },
    derived: {
      level: 5,
      proficiencyBonus: 3,
      hpMax: 38,
      ac: 18,
      speed: 30,
      initiativeBonus: 2,
      abilities: { str: 10, dex: 14, con: 15, int: 16, wis: 14, cha: 8 },
      saves: { str: 0, dex: 2, con: 2, int: 3, wis: 5, cha: 2 },
      saveProficiency: { wis: true, cha: true },
      skills: { medicine: 5, insight: 5, persuasion: 2 },
      passives: { perception: 12, investigation: 13, insight: 15 },
      features: Array.from({ length: 40 }, (_, i) => ({
        name: `${stressFeatureNames[i % stressFeatureNames.length]!} ${String(i + 1).padStart(2, '0')}`,
        level: 1 + Math.floor(i / 2),
        ...(descriptions ? { description: `${filler} Entry ${i + 1} of the fixture set; counters print by hand.` } : {}),
      })),
      playerName: 'Quinn',
      speciesName: 'Human',
      backgroundName: 'Acolyte',
      alignment: 'Neutral good',
      classDisplays: [{ name: 'Cleric', subclass: 'Life' }],
      hitDice: '5d8',
      // str +0, proficiency +3 — attack strings corrected to the fixture's own rules math
      // (owner decision 2026-12-21); bonus/damage stay payload-given free text per L5.
      attacks: [{ name: 'Mace', bonus: '+3', damage: '1d6+0 bludgeoning', notes: '' }],
      equipment: [
        { name: 'Chain mail', count: 1 },
        { name: 'Mace', count: 1 },
        { name: 'Shield', count: 1 },
        { name: 'Holy symbol', count: 1 },
        { name: "Priest's pack", count: 1 },
      ],
      coins: { cp: 0, sp: 0, ep: 0, gp: 45, pp: 2 },
      armorProficiencies: ['All armour', 'Shields'],
      weaponProficiencies: ['Simple weapons'],
      speciesTraits: ['Bonus feat (Human)'],
      spellcasting: {
        classes: [{ name: 'Cleric', ability: 'Wis', abilityMod: '+2', saveDC: '13', attackBonus: '+5' }],
        slots: [4, 3, 2, 0, 0, 0, 0, 0, 0],
        lists: [
          {
            heading: 'Cleric',
            changeTiming: 're-prepare after a long rest',
            levels: [
              { label: 'Cantrips', spells: [{ name: 'Sacred Flame' }, { name: 'Guidance' }, { name: 'Thaumaturgy' }] },
              { label: '1st', spells: [{ name: 'Bless' }, { name: 'Cure Wounds' }, { name: 'Healing Word' }] },
              { label: '2nd', spells: [{ name: 'Spiritual Weapon' }, { name: 'Lesser Restoration' }] },
              { label: '3rd', spells: [{ name: 'Spirit Guardians' }, { name: 'Dispel Magic' }] },
            ],
          },
        ],
      },
      personality: { traits: 'Patient listener.', ideals: 'Mercy first.', bonds: 'The hospice of Vault Hall.', flaws: 'Overlooks danger when tending the hurt.' },
      backgroundText: `${filler} Corah kept the hospice ledgers for six years.`,
      appearance: 'Grey-eyed, rope-belted robes, travel-worn boots.',
      allies: 'The hospice of Vault Hall.',
      extraFeatures: '',
    },
  });

/** The 80-character name (§7.2): fits ID-1's three-line wrap without truncating. */
export const longName2024 = parse({
  ...base('2024'),
  build: {
    name: 'Aldera the Unquenchable Flame of the Northern Wastes, Daughter of Roth Ninefingr',
    abilityMethod: 'standard',
    abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 8 },
    classes: [{ classUid: 'barbarian', subclassUid: null, level: 1, order: 0 }],
    skills: ['athletics', 'survival'],
    languages: ['Common'],
    equipment: [{ name: 'Greataxe', count: 1 }],
    hpMethod: [{ level: 1, method: 'average' }],
  },
  derived: {
    level: 1,
    proficiencyBonus: 2,
    hpMax: 13,
    ac: 14,
    speed: 40,
    initiativeBonus: 2,
    abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 8 },
    saves: { str: 5, dex: 2, con: 4, int: 0, wis: 1, cha: -1 },
    saveProficiency: { str: true, con: true },
    skills: { athletics: 5, survival: 3 },
    passives: { perception: 11, investigation: 10, insight: 11 },
    features: [{ name: 'Rage', level: 1 }, { name: 'Unarmoured Defence', level: 1 }],
    playerName: 'Rune',
    speciesName: 'Human',
    backgroundName: 'Outlander',
    alignment: 'Chaotic',
    classDisplays: [{ name: 'Barbarian', subclass: '' }],
    hitDice: '1d12',
    attacks: [{ name: 'Greataxe', bonus: '+5', damage: '1d12+3 slashing', notes: '' }],
    equipment: [{ name: 'Greataxe', count: 1 }],
    coins: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 },
    weaponMastery: [{ weapon: 'Greataxe', mastery: '' }],
    speciesTraits: ['Bonus feat (Human)'],
    personality: { traits: 'Loud.', ideals: 'The open road.', bonds: 'Her father’s axe.', flaws: 'Trusts too fast.' },
    backgroundText: filler,
    appearance: 'Sunburnt, red braids, a chipped tooth.',
    allies: 'The Wastes caravans.',
    extraFeatures: '',
  },
});

/** A long ID-2 class line (§4.1/§7.2): truncates on page 1, prints in full on a continuation page. */
export const longClassLine2014 = parse({
  ...base('2014'),
  build: {
    name: 'Sable quick',
    abilityMethod: 'pointBuy',
    abilities: { str: 15, dex: 16, con: 14, int: 10, wis: 12, cha: 8 },
    classes: [
      { classUid: 'fighter', subclassUid: 'champion', level: 5, order: 0 },
      { classUid: 'monk', subclassUid: 'open-hand', level: 5, order: 1 },
      { classUid: 'rogue', subclassUid: 'assassin', level: 5, order: 2 },
    ],
    // ':expertise' suffix — parsed by the PDF view (view.ts skillProficiency) to draw the §3.3
    // expertise ring, so the marker matches the doubled totals below (owner decision 2026-12-21,
    // revised after code review: the payload models expertise via this suffix; the builder /
    // validator does not produce suffix strings yet — that producer is the backlog item).
    skills: ['acrobatics:expertise', 'stealth:expertise'],
    languages: ['Common', 'Thieves’ cant'],
    equipment: [{ name: 'Shortsword', count: 2 }],
    hpMethod: [{ level: 1, method: 'average' }],
  },
  derived: {
    level: 15,
    proficiencyBonus: 5,
    hpMax: 96,
    ac: 17,
    speed: 40,
    initiativeBonus: 8,
    byHand: ['initiative'],
    abilities: { str: 15, dex: 16, con: 14, int: 10, wis: 12, cha: 8 },
    saves: { str: 7, dex: 8, con: 2, int: 0, wis: 1, cha: -1 },
    saveProficiency: { str: true, dex: true },
    // Rogue Expertise (owner decision 2026-12-21): double proficiency, +3 dex + 2×5 = 13, encoded
    // via the build.skills ':expertise' suffix above so the §3.3 ring marker matches the total.
    skills: { acrobatics: 13, stealth: 13 },
    passives: { perception: 11, investigation: 10, insight: 11 },
    features: [{ name: 'Extra Attack', level: 5 }],
    playerName: 'Ash',
    speciesName: 'Halfling',
    backgroundName: 'Criminal',
    alignment: 'Chaotic neutral',
    classDisplays: [
      { name: 'Fighter', subclass: 'Champion' },
      { name: 'Monk', subclass: 'Way of the Open Hand' },
      { name: 'Rogue', subclass: 'Assassin' },
    ],
    hitDice: '5d10 + 5d8 + 5d8',
    // finesse: dex +3 drives both the +8 bonus (already correct) and the damage
    // (owner decision 2026-12-21: corrected from '1d6+5 piercing').
    attacks: [{ name: 'Shortsword', bonus: '+8', damage: '1d6+3 piercing', notes: 'finesse' }],
    equipment: [{ name: 'Shortsword', count: 2 }],
    coins: { cp: 0, sp: 30, ep: 0, gp: 120, pp: 0 },
    armorProficiencies: [],
    weaponProficiencies: ['Simple weapons', 'Martial weapons'],
    speciesTraits: ['Lucky', 'Brave', 'Halfling nimbleness'],
    personality: { traits: 'Watches the exits.', ideals: 'Freedom over gold.', bonds: 'The guild safehouse.', flaws: 'Bored by patience.' },
    backgroundText: filler,
    appearance: 'Small, hooded, quick hands.',
    allies: 'The guild.',
    extraFeatures: '',
  },
});

/** CJK and uncovered code points (§8): the name exercises Noto Sans SC; the emoji draws the §8.4 rectangle. */
export const cjkAndUncovered2014 = parse({
  ...base('2014'),
  build: {
    name: '龍裔法師·稻妻の雷',
    abilityMethod: 'standard',
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 14, cha: 10 },
    classes: [{ classUid: 'fighter', subclassUid: null, level: 1, order: 0 }],
    skills: ['history'],
    languages: ['Common'],
    equipment: [{ name: 'Rapier', count: 1 }],
    hpMethod: [{ level: 1, method: 'average' }],
  },
  derived: {
    level: 1,
    proficiencyBonus: 2,
    hpMax: 10,
    ac: 12,
    speed: 30,
    initiativeBonus: 2,
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 14, cha: 10 },
    saves: { str: -1, dex: 2, con: 1, int: 5, wis: 4, cha: 0 },
    saveProficiency: { int: true, wis: true },
    skills: { history: 5 },
    passives: { perception: 12, investigation: 13, insight: 12 },
    features: [{ name: 'Fighting Style', level: 1 }],
    playerName: 'Misora',
    speciesName: 'Variant human',
    backgroundName: 'Sage',
    alignment: 'Neutral',
    classDisplays: [{ name: 'Fighter', subclass: '' }],
    hitDice: '1d10',
    attacks: [{ name: 'Rapier', bonus: '+4', damage: '1d8+2 piercing', notes: '' }],
    equipment: [{ name: 'Rapier', count: 1 }],
    coins: { cp: 0, sp: 0, ep: 0, gp: 8, pp: 0 },
    weaponProficiencies: ['Simple weapons', 'Martial weapons'],
    speciesTraits: ['Bonus feat (Variant human)'],
    personality: { traits: 'Speaks in proverbs 🙂.', ideals: 'Balance.', bonds: 'Her village shrine.', flaws: 'Distracted by shrines.' },
    backgroundText: filler,
    appearance: 'Fixture appearance with an uncovered glyph 🙃 and more filler text.',
    allies: 'The shrine keepers.',
    extraFeatures: '',
  },
});

/** A multiclass warlock (pact magic beside the combined slot table, §6 SL-1). */
export const pactMulticlass2024 = parse({
  ...base('2024'),
  build: {
    name: 'Vex Thornwood',
    abilityMethod: 'pointBuy',
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 },
    classes: [
      { classUid: 'wizard', subclassUid: null, level: 1, order: 0 },
      { classUid: 'warlock', subclassUid: null, level: 1, order: 1 },
    ],
    skills: ['arcana', 'deception'],
    languages: ['Common', 'Infernal'],
    equipment: [{ name: 'Dagger', count: 2 }],
    hpMethod: [{ level: 1, method: 'average' }],
  },
  derived: {
    level: 2,
    proficiencyBonus: 2,
    hpMax: 15,
    ac: 12,
    speed: 30,
    initiativeBonus: 2,
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 },
    saves: { str: -1, dex: 2, con: 2, int: 0, wis: 3, cha: 5 },
    saveProficiency: { wis: true, cha: true },
    skills: { arcana: 2, deception: 5 },
    passives: { perception: 11, investigation: 10, insight: 11 },
    features: [{ name: 'Pact Magic', level: 1 }, { name: 'Arcane Recovery', level: 1 }],
    playerName: 'Owen',
    speciesName: 'Tiefling',
    backgroundName: 'Charlatan',
    alignment: 'Chaotic',
    classDisplays: [
      { name: 'Wizard', subclass: '' },
      { name: 'Warlock', subclass: 'The Fiend' },
    ],
    hitDice: '1d6 + 1d8',
    attacks: [{ name: 'Dagger', bonus: '+4', damage: '1d4+2 piercing', notes: 'finesse' }],
    equipment: [{ name: 'Dagger', count: 2 }],
    coins: { cp: 0, sp: 10, ep: 0, gp: 22, pp: 0 },
    weaponMastery: [{ weapon: 'Dagger', mastery: 'Nick' }],
    spellcasting: {
      classes: [
        { name: 'Wizard', ability: 'Int', abilityMod: '+0', saveDC: '10', attackBonus: '+2' },
        { name: 'Warlock', ability: 'Cha', abilityMod: '+3', saveDC: '13', attackBonus: '+5' },
      ],
      slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
      pact: { slots: 1, level: 1, recovery: 'recovers on a short rest' },
      lists: [
        {
          heading: 'Wizard',
          changeTiming: 'spellbook',
          levels: [{ label: 'Cantrips', spells: [{ name: 'Mage Hand' }] }],
        },
        {
          heading: 'Warlock',
          changeTiming: 'always prepared',
          levels: [
            { label: 'Cantrips', spells: [{ name: 'Eldritch Blast' }] },
            { label: '1st', spells: [{ name: 'Hex' }, { name: 'Charm Person' }] },
          ],
        },
      ],
    },
    personality: { traits: 'Never tells the same lie twice.', ideals: 'Freedom.', bonds: 'A borrowed name.', flaws: 'Cannot resist a wager.' },
    backgroundText: filler,
    appearance: 'Curled horns, ink-black eyes.',
    allies: 'The Nine Doors parlour.',
    extraFeatures: '',
  },
});
