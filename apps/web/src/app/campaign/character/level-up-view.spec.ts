import { describe, expect, it } from 'vitest';
import {
  averageHpGain,
  emptyWizardChoices,
  hpGain,
  maxSlotLevel,
  offerOptions,
  ownCantripsOf,
  payloadChoices,
  planOf,
  wizardSteps,
  type LevelUpPlanDto,
} from './level-up-view';

/** A plan with everything offered (the shapes the server sends; identifiers only, no rules text). */
const plan = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  level: 3,
  classUid: 'class:wizard|phb',
  classLevel: 3,
  isNewClass: false,
  hitDieFaces: 6,
  features: [
    {
      name: 'A Test Tradition',
      level: 3,
      byHand: false,
      offers: [{ featureTypes: ['fs:f'], options: [{ uid: 'optionalfeature:fs|phb', name: 'A Test Style', source: 'phb' }] }],
    },
  ],
  subclassChoice: { required: true, options: [{ uid: 'subclass:test|phb', name: 'A Test Subclass', source: 'phb' }] },
  asiChoice: false,
  featChoice: null,
  spellChoice: {
    classUid: 'class:wizard|phb',
    cantrips: 3,
    known: null,
    prepared: 5,
    newSlots: [4, 3],
    pact: null,
    invocations: null,
    timing: 'restLong',
    list: [
      { uid: 'spell:a|phb', name: 'A Test Cantrip', level: 0 },
      { uid: 'spell:b|phb', name: 'A Test Spell', level: 1 },
    ],
    preparedSet: false,
  },
  multiclass: null,
  warnings: [],
  ...over,
});

const current = { cantrips: 3, known: 0, prepared: 4, invocations: 0 };

describe('planOf', () => {
  it('reads the plan tolerantly and defaults every missing piece', () => {
    const parsed = planOf(plan());
    expect(parsed.level).toBe(3);
    expect(parsed.hitDieFaces).toBe(6);
    expect(parsed.subclass.required).toBe(true);
    expect(parsed.spells.list).toHaveLength(2);
    expect(parsed.spells.preparedSet).toBe(false);
    const empty = planOf({ level: 'nope' });
    expect(empty.level).toBe(0);
    expect(empty.features).toEqual([]);
    expect(empty.spells.list).toEqual([]);
    expect(empty.subclass.required).toBe(false);
  });

  it('reads the cantrip-replacement offer tolerantly (1.6.3, D42 as amended by D45–D47)', () => {
    const offered = planOf(
      plan({
        spellChoice: {
          classUid: 'class:wizard|phb',
          cantrips: 3,
          known: null,
          prepared: 5,
          newSlots: [4, 3],
          pact: null,
          invocations: null,
          timing: 'restLong',
          list: [],
          preparedSet: false,
          cantripReplace: true,
          cantripReplaceKnownAlternative: true,
          cantripReplaceFeature: 'Bardic Versatility',
        },
      }),
    );
    expect(offered.spells.cantripReplace).toBe(true);
    expect(offered.spells.cantripReplaceKnownAlternative).toBe(true);
    expect(offered.spells.cantripReplaceFeature).toBe('Bardic Versatility');
    // Absent on older plan answers: reads as not offered, never guessed.
    const absent = planOf(plan());
    expect(absent.spells.cantripReplace).toBe(false);
    expect(absent.spells.cantripReplaceKnownAlternative).toBe(false);
    expect(absent.spells.cantripReplaceFeature).toBeNull();
  });
});

describe('wizardSteps (D13: only the steps this level needs)', () => {
  it('a quiet level is what → hp → summary (one choice step)', () => {
    const quiet = planOf(plan({ level: 2, subclassChoice: { required: false, options: [] }, features: [], spellChoice: { classUid: null, cantrips: null, known: null, prepared: null, newSlots: [], pact: null, invocations: null, timing: null, list: [], preparedSet: false } }));
    expect(wizardSteps(quiet, current).map((s) => s.id)).toEqual(['what', 'hp', 'summary']);
  });
  it('a subclass level with new spells adds the choice steps in order', () => {
    expect(wizardSteps(planOf(plan()), current).map((s) => s.id)).toEqual(['what', 'subclass', 'spells', 'fightingStyle', 'hp', 'summary']);
  });
  it('a level-locked prepared list renders its spell step even when the count did not grow', () => {
    const locked = planOf(plan({ spellChoice: { classUid: 'class:test|phb', cantrips: null, known: null, prepared: 5, newSlots: [], pact: null, invocations: null, timing: 'level', list: [], preparedSet: true } }));
    expect(wizardSteps(locked, { ...current, prepared: 5 }).map((s) => s.id)).toEqual(['what', 'subclass', 'spells', 'fightingStyle', 'hp', 'summary']);
  });
  it('counts that did not grow need no step (a restLong list is only added to here)', () => {
    const same = planOf(plan({ spellChoice: { classUid: 'class:test|phb', cantrips: 3, known: null, prepared: 4, newSlots: [], pact: null, invocations: null, timing: 'restLong', list: [], preparedSet: false } }));
    expect(wizardSteps(same, current).map((s) => s.id)).toEqual(['what', 'subclass', 'fightingStyle', 'hp', 'summary']);
  });
  it('the cantrip replacement opens the spells step even when no count grew (1.6.3, C8.5)', () => {
    // A replacement is count-unchanged by design — without this condition the sub-step would be
    // unreachable at a no-growth triggering level (e.g. a sorcerer 19 → 20).
    const swap = planOf(
      plan({
        subclassChoice: { required: false, options: [] },
        features: [],
        spellChoice: { classUid: 'class:test|phb', cantrips: 3, known: null, prepared: null, newSlots: [], pact: null, invocations: null, timing: null, list: [], preparedSet: false, cantripReplace: true, cantripReplaceKnownAlternative: true, cantripReplaceFeature: 'Sorcerous Versatility' },
      }),
    );
    expect(wizardSteps(swap, { ...current, cantrips: 3 }).map((s) => s.id)).toEqual(['what', 'spells', 'hp', 'summary']);
  });
});

describe('offers and slots', () => {
  it('collects the options of one C-8 family without duplicates', () => {
    expect(offerOptions(planOf(plan()), 'fs').map((o) => o.uid)).toEqual(['optionalfeature:fs|phb']);
    expect(offerOptions(planOf(plan()), 'pb')).toEqual([]);
    expect(maxSlotLevel(planOf(plan()))).toBe(2);
  });
});

describe('the HP arithmetic (D14)', () => {
  it('average is floor(faces/2)+1+con; a roll has the minimum-1 rule; manual is the typed gain', () => {
    expect(averageHpGain(8, 1)).toBe(6);
    const base = emptyWizardChoices('class:test|phb');
    expect(hpGain({ ...base, hpMethod: 'average' }, 8, 1)).toBe(6);
    expect(hpGain({ ...base, hpMethod: 'roll', hpRoll: 1 }, 8, -2)).toBe(1);
    expect(hpGain({ ...base, hpMethod: 'roll', hpRoll: 4 }, 8, 2)).toBe(6);
    expect(hpGain({ ...base, hpMethod: 'manual', hpManual: 9 }, 8, 2)).toBe(9);
    expect(hpGain({ ...base, hpMethod: null }, 8, 2)).toBeNull();
  });
});

describe('payloadChoices (exactly the fields the plan asked for)', () => {
  it('assembles the POST body: the method value only where the engine wants it', () => {
    const choices = {
      ...emptyWizardChoices('class:wizard|phb'),
      hpMethod: 'roll' as const,
      hpRoll: 4,
      subclassUid: 'subclass:test|phb',
    };
    expect(payloadChoices(choices)).toEqual({
      classUid: 'class:wizard|phb',
      hp: { method: 'roll', value: 4 },
      subclassUid: 'subclass:test|phb',
    });
  });
  it('the 2014 ASI modes and the wholesale prepared list round-trip', () => {
    const one = payloadChoices({ ...emptyWizardChoices('c'), asiMode: 'single', asiOne: 'str' });
    expect(one['asi']).toEqual([{ ability: 'str', amount: 2 }]);
    const two = payloadChoices({ ...emptyWizardChoices('c'), asiMode: 'split', asiTwoA: 'str', asiTwoB: 'dex' });
    expect(two['asi']).toEqual([
      { ability: 'str', amount: 1 },
      { ability: 'dex', amount: 1 },
    ]);
    const set = payloadChoices({ ...emptyWizardChoices('c'), preparedWhole: ['spell:a|phb'], preparedAdds: ['spell:b|phb'] });
    expect(set['spellsPreparedSet']).toEqual(['spell:a|phb']);
    expect(set['spellsPrepared']).toBeUndefined();
  });
  it('the cantrip replacement rides beside the cantrips adds (1.6.3, D42 as amended by D45–D47)', () => {
    const swap = payloadChoices({ ...emptyWizardChoices('c'), cantrips: ['spell:c|phb'], cantripRemove: 'spell:a|phb', cantripReplaceWith: 'spell:b|phb' });
    expect(swap['spellsCantripsRemove']).toEqual(['spell:a|phb']);
    expect(swap['cantrips']).toEqual(['spell:c|phb', 'spell:b|phb']);
    // A removal without a replacement sends only the removal (the count warning rides the sheet).
    const bare = payloadChoices({ ...emptyWizardChoices('c'), cantripRemove: 'spell:a|phb' });
    expect(bare['spellsCantripsRemove']).toEqual(['spell:a|phb']);
    expect(bare['cantrips']).toBeUndefined();
  });
});

describe('a multiclass plan', () => {
  it('reads the prerequisite result and the proficiencies-gained preview', () => {
    const mc = planOf(
      plan({
        classUid: 'class:ranger|phb',
        isNewClass: true,
        multiclass: {
          required: true,
          met: false,
          requirements: [{ ability: 'dex', score: 13 }, { ability: 'wis', score: 13 }],
          primaryAbilities: ['dex', 'wis'],
          proficienciesGained: {
            skills: { fixed: ['stealth'], any: 0, choose: [{ from: ['acrobatics', 'deception'], count: 1 }], markers: [] },
            armor: { light: true, medium: false, heavy: false, shields: true, markers: [] },
            weapons: { categories: ['simple'], items: [{ uid: 'item:handaxe|phb', name: 'handaxe', source: 'phb' }], fromFilters: [], markers: [] },
            tools: { items: ["thieves' tools"], anyArtisansTool: 0, anyGamingSet: 0, anyMusicalInstrument: 0, choose: [{ from: ["bagpipes"], count: 1 }], markers: [] },
            saves: [],
            markers: [],
          },
        },
      }),
    );
    expect(mc.multiclass?.met).toBe(false);
    expect(mc.multiclass?.requirements).toEqual([
      { ability: 'dex', score: 13 },
      { ability: 'wis', score: 13 },
    ]);
    expect(mc.multiclass?.gained).toEqual([
      'stealth',
      '1 skill choice',
      'light armor',
      'shields',
      'simple weapons',
      'handaxe',
      "thieves' tools",
      '1 tool choice',
    ]);
  });
  it('no multiclass block reads as null', () => {
    const parsed: LevelUpPlanDto = planOf(plan());
    expect(parsed.multiclass).toBeNull();
  });
});

describe('the "Replace one" swap (1.6.2, C7.6, D39)', () => {
  it('planOf reads the offer tolerantly (absent reads as not offered)', () => {
    expect(planOf(plan({ spellChoice: { ...plan()['spellChoice'] as object, knownReplace: true } })).spells.knownReplace).toBe(true);
    expect(planOf(plan()).spells.knownReplace).toBe(false); // the fixture carries no key
  });

  it('payloadChoices sends the removal and folds the replacement into the known adds', () => {
    const swap = payloadChoices({ ...emptyWizardChoices('class:bard|phb'), knownAdds: ['spell:a|phb'], knownRemove: 'spell:b|phb', knownReplaceWith: 'spell:c|phb' });
    expect(swap['spellsKnownRemove']).toEqual(['spell:b|phb']);
    expect(swap['spellsKnown']).toEqual(['spell:a|phb', 'spell:c|phb']); // the needed pick + the replacement
    // A removal without a replacement sends no add; a replacement without a removal sends nothing
    const bare = payloadChoices({ ...emptyWizardChoices('class:bard|phb'), knownRemove: 'spell:b|phb' });
    expect(bare['spellsKnownRemove']).toEqual(['spell:b|phb']);
    expect(bare['spellsKnown']).toBeUndefined();
    const orphan = payloadChoices({ ...emptyWizardChoices('class:bard|phb'), knownReplaceWith: 'spell:c|phb' });
    expect(orphan['spellsKnownRemove']).toBeUndefined();
    expect(orphan['spellsKnown']).toBeUndefined();
  });
});

describe('the cantrip replacement plan reading (1.6.3, C8.5 review round)', () => {
  it('planOf reads the D46 optional flag tolerantly (absent reads as false)', () => {
    const offered = planOf(
      plan({
        spellChoice: {
          ...plan()['spellChoice'] as object,
          cantripReplace: true,
          cantripReplaceFeature: 'Spellcasting',
          cantripReplaceOptional: false,
        },
      }),
    );
    expect(offered.spells.cantripReplaceOptional).toBe(false);
    expect(planOf(plan()).spells.cantripReplaceOptional).toBe(false); // the fixture carries no key
    const optional = planOf(plan({ spellChoice: { ...plan()['spellChoice'] as object, cantripReplaceOptional: true } }));
    expect(optional.spells.cantripReplaceOptional).toBe(true);
  });

  it('ownCantripsOf keeps only the leveled class\'s own cantrips from the flat build list', () => {
    // A multiclass build's flat cantrips list can carry another class's cantrips (a feat grant);
    // the class feature replaces one of ITS OWN cantrips, so the select filters to the plan's list.
    const spells = { cantrips: ['spell:gust|tst', 'spell:other-class|tst', 'spell:spark|tst'] };
    expect(ownCantripsOf(spells, ['spell:gust|tst', 'spell:spark|tst', 'spell:mist|tst'])).toEqual(['spell:gust|tst', 'spell:spark|tst']);
    // Tolerant reads: a missing list, non-string entries and an empty class list read as empty.
    expect(ownCantripsOf({}, ['spell:gust|tst'])).toEqual([]);
    expect(ownCantripsOf({ cantrips: ['spell:gust|tst', 42, null] }, ['spell:gust|tst'])).toEqual(['spell:gust|tst']);
    expect(ownCantripsOf(spells, [])).toEqual([]);
  });
});
