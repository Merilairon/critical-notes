/**
 * C1.3 engine tests against the real 5etools clone (skipped without it, as the e2e suite is): the
 * real classes' grant lists, the C-8 offer map through `planLevelUp`, and the reference numbers of
 * docs/design/character-rules.md §16/§17 the engine must reproduce (R14-12, R24-07, R24-11,
 * R24-18). Choices and numbers only — no rules text (§4 data rule).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildDataset, buildSourceRegistry, mergeSourceMeta } from '../src/index';
import {
  applyLevelUp,
  indexCharacterContent,
  planLevelUp,
  readClass,
  validateBuild,
  type CharacterBuild,
  type CharacterContent,
  type CharacterSheet,
} from '../src/character/index';
import { extractParserSourceMeta, listDataFiles, loadEditionListsFromPackage, readDataFiles, readParserJs, sourceMetaFromIndexes } from '../src/node/index';
import { RULESET_2014, RULESET_2024 } from '../src/ruleset/index';

const src = resolve(__dirname, '../../..', process.env.FIVETOOLS_SRC_PATH ?? '5etools-data/5etools-src');
const hasData = existsSync(resolve(src, 'data', 'books.json'));

describe.skipIf(!hasData)('the build validator against the real clone', () => {
  let content: CharacterContent;

  beforeAll(async () => {
    const { files } = await readDataFiles(await listDataFiles(src));
    const { entities } = buildDataset(files);
    const books = files.find((f) => f.path === 'books.json')?.json;
    const adventures = files.find((f) => f.path === 'adventures.json')?.json;
    const parser = await readParserJs(src);
    const meta = mergeSourceMeta(sourceMetaFromIndexes(books, adventures), parser ? extractParserSourceMeta(parser) : new Map());
    const { sources } = buildSourceRegistry({ usedSources: new Set(entities.map((e) => e.source)), meta, lists: loadEditionListsFromPackage() });
    expect(sources.length).toBeGreaterThan(0);
    content = indexCharacterContent(entities);
  }, 240_000);

  const sheetOf = (build: CharacterBuild, ruleset: typeof RULESET_2014 | typeof RULESET_2024 = RULESET_2014): CharacterSheet => {
    const result = validateBuild(build, ruleset, content);
    expect(result.errors, JSON.stringify(result.errors)).toEqual([]);
    return result.sheet;
  };

  it('R14-12 mirror: a level-1 2014 Wizard derives the book numbers', () => {
    const sheet = sheetOf({
      abilityMethod: 'standard',
      abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
      speciesUid: 'race:human|phb',
      backgroundUid: 'background:acolyte|phb',
      classes: [{ classUid: 'class:wizard|phb', level: 1 }],
      skills: ['arcana', 'history'],
      languages: ['common'],
      spells: {
        cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'],
        known: [],
        prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'],
      },
    });
    expect(sheet.derived.level).toBe(1);
    expect(sheet.derived.abilities.int).toBe(16); // the scores as the build records them
    expect(sheet.derived.hpMax).toBe(8); // d6 + Con 15
    expect(sheet.derived.proficiencyBonus).toBe(2);
    expect(sheet.derived.saves).toEqual({ str: -1, dex: 2, con: 2, int: 5, wis: 3, cha: 0 });
    expect(sheet.derived.slots).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0]); // the class table's full row
    expect(sheet.derived.spellcasting.classes[0]).toMatchObject({ name: 'Wizard', ability: 'int', abilityMod: '+3', saveDC: '13', attackBonus: '+5', cantrips: 3, prepared: 4, knownFixed: 6, preparedChange: 'restLong' });
    expect(sheet.derived.passivePerception).toBe(11);
    expect(sheet.derived.speed).toBe(30);
  });

  it('R24-07 mirror: a level-1 2024 Paladin has two 1st-level slots at class level 1', () => {
    const sheet = sheetOf(
      {
        abilities: { str: 17, dex: 10, con: 14, int: 8, wis: 12, cha: 14 },
        classes: [{ classUid: 'class:paladin|xphb', level: 1 }],
        skills: ['athletics', 'intimidation'],
      },
      RULESET_2024,
    );
    expect(sheet.derived.hpMax).toBe(12); // d10 + Con 14
    expect(sheet.derived.slots).toEqual([2, 0, 0, 0, 0]); // the 2024 half-caster table starts at class level 1
    expect(sheet.derived.spellcasting.classes[0]).toMatchObject({ ability: 'cha', saveDC: '12', attackBonus: '+4', prepared: 2, preparedChange: 'restLong' });
    expect(sheet.derived.saves).toEqual({ str: 3, dex: 0, con: 2, int: -1, wis: 3, cha: 4 }); // proficient saves: wis, cha
  });

  it('R24-11 mirror: a level-1 2024 Warlock keeps its pact slots separate', () => {
    const sheet = sheetOf(
      {
        abilities: { str: 8, dex: 13, con: 14, int: 10, wis: 12, cha: 16 },
        classes: [{ classUid: 'class:warlock|xphb', level: 1 }],
        skills: ['deception', 'arcana'],
      },
      RULESET_2024,
    );
    expect(sheet.derived.pact).toEqual({ slots: 1, slotLevel: 1 });
    expect(sheet.derived.slots).toEqual([]);
    expect(sheet.derived.spellcasting.classes[0]).toMatchObject({ cantrips: 2, prepared: 2, preparedChange: 'level' });
  });

  it('R24-18 mirror: the multiclass rounding difference on real classes (2024 up, 2014 down)', () => {
    const build: CharacterBuild = {
      abilities: { str: 8, dex: 17, con: 15, int: 10, wis: 12, cha: 13 },
      classes: [
        { classUid: 'class:ranger|xphb', level: 5, order: 0 },
        { classUid: 'class:sorcerer|xphb', level: 4, order: 1 },
      ],
    };
    expect(sheetOf(build, RULESET_2024).derived.slots).toEqual([4, 3, 3, 1]); // caster level ceil(5/2)+4 = 7
    expect(sheetOf(build, RULESET_2014).derived.slots).toEqual([4, 3, 3]); // caster level floor(5/2)+4 = 6
  });

  it('the R14-12 Wizard mirror with an empty spellbook warns spellbook-missing', () => {
    const result = validateBuild(
      {
        abilityMethod: 'standard',
        abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
        speciesUid: 'race:human|phb',
        backgroundUid: 'background:acolyte|phb',
        classes: [{ classUid: 'class:wizard|phb', level: 1 }],
        skills: ['arcana', 'history'],
        languages: ['common'],
        spells: {
          cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'],
          known: [],
          prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'],
        },
      },
      RULESET_2014,
      content,
    );
    expect(result.errors).toEqual([]); // an unopened spellbook is a rule warning, never an error
    expect(result.warnings.some((w) => w.code === 'spellbook-missing')).toBe(true);
  });

  it('a 2024 ASI feat counts its score increases once: the walked level-4 wizard stays consistent', () => {
    const base = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
    const build: CharacterBuild = {
      abilityMethod: 'standard',
      baseAbilities: { ...base },
      abilities: { ...base, int: 14, wis: 11 }, // base + the Acolyte placement (int +2, wis +1)
      backgroundUid: 'background:acolyte|xphb',
      classes: [{ classUid: 'class:wizard|xphb', level: 3, subclassUid: 'subclass:wizard|xphb|evoker|xphb' }],
      abilityPicks: [
        { ability: 'int', amount: 2, level: 1 },
        { ability: 'wis', amount: 1, level: 1 },
      ],
    };
    const sheet = sheetOf(build, RULESET_2024);
    const plan = planLevelUp(sheet, 'class:wizard|xphb', content, RULESET_2024);
    expect(plan.level).toBe(4);
    expect(plan.featChoice).toEqual({ required: true, categories: ['G'] }); // the 2024 ASI is a feat
    const up = applyLevelUp(
      sheet,
      { classUid: 'class:wizard|xphb', hp: { method: 'average' }, feat: { uid: 'feat:ability score improvement|xphb', scores: [{ ability: 'int', amount: 2 }] } },
      content,
      RULESET_2024,
    );
    expect(up.errors, JSON.stringify(up.errors)).toEqual([]);
    // The feat's scores live in the feat record alone; re-deriving the walked build sums each
    // point once, so the stored scores and base + grants + picks agree (no abilities-inconsistent).
    const rechecked = validateBuild(up.sheet.build, RULESET_2024, content);
    expect(rechecked.errors).toEqual([]);
    expect(rechecked.warnings.some((w) => w.code === 'abilities-inconsistent')).toBe(false);
    expect(rechecked.warnings.some((w) => w.code === 'asi-unrecorded')).toBe(false);
    expect(rechecked.sheet.derived.abilities.int).toBe(16); // 14 + the ASI's +2, applied to the stored scores
  });

  it("a book-legal 2024 background placement matches ONE alternative shape, never their sum", () => {
    const base = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
    const withPlacement = (picks: { ability: string; amount: number; level?: number }[], abilities: Record<string, number>): CharacterBuild => ({
      abilityMethod: 'standard',
      baseAbilities: { ...base },
      abilities: abilities as CharacterBuild['abilities'],
      backgroundUid: 'background:acolyte|xphb',
      classes: [{ classUid: 'class:wizard|xphb', level: 1 }],
      abilityPicks: picks,
    });
    // The XPHB Acolyte's ability block carries two ALTERNATIVES: +2/+1 or +1/+1/+1 on int/wis/cha.
    const plusTwoOne = withPlacement(
      [
        { ability: 'int', amount: 2, level: 1 },
        { ability: 'wis', amount: 1, level: 1 },
      ],
      { ...base, int: 14, wis: 11 },
    );
    const r1 = validateBuild(plusTwoOne, RULESET_2024, content);
    expect(r1.errors).toEqual([]);
    expect(r1.warnings.some((w) => w.code === 'background-ability-missing')).toBe(false);
    expect(r1.warnings.some((w) => w.code === 'background-ability-shape')).toBe(false);
    // The second alternative (+1/+1/+1) is equally legal.
    const plusThreeOnes = withPlacement(
      [
        { ability: 'int', amount: 1, level: 1 },
        { ability: 'wis', amount: 1, level: 1 },
        { ability: 'cha', amount: 1, level: 1 },
      ],
      { ...base, int: 13, wis: 11, cha: 9 },
    );
    const r2 = validateBuild(plusThreeOnes, RULESET_2024, content);
    expect(r2.errors).toEqual([]);
    expect(r2.warnings.some((w) => w.code.startsWith('background-ability'))).toBe(false);
  });

  it('C-7: a 2024 class with a Weapon Mastery feature carries the by-hand marker', () => {
    const result = validateBuild(
      { abilities: { str: 17, dex: 14, con: 14, int: 8, wis: 10, cha: 8 }, classes: [{ classUid: 'class:fighter|xphb', level: 1 }] },
      RULESET_2024,
      content,
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings.some((w) => w.code === 'weapon-mastery')).toBe(true);
  });

  it('C-8: the level-up plan offers the 2014 Warlock invocations and pact through the offer map', () => {
    const sheet = sheetOf({
      abilities: { str: 8, dex: 13, con: 14, int: 10, wis: 12, cha: 16 },
      classes: [{ classUid: 'class:warlock|phb', level: 1 }],
      skills: ['deception', 'arcana'],
    });
    const at2 = planLevelUp(sheet, 'class:warlock|phb', content, RULESET_2014);
    expect(at2.errors).toEqual([]);
    const invocations = at2.features.find((f) => f.name === 'Eldritch Invocations');
    expect(invocations).toBeTruthy();
    expect(invocations!.offers[0]!.featureTypes).toEqual(['EI']);
    expect(invocations!.offers[0]!.options.length).toBeGreaterThan(0);
    const at3 = planLevelUp({ ...sheet, build: { ...sheet.build, classes: [{ classUid: 'class:warlock|phb', level: 2 }] } }, 'class:warlock|phb', content, RULESET_2014);
    const pact = at3.features.find((f) => f.name === 'Pact Boon');
    expect(pact!.offers[0]!.featureTypes).toEqual(['PB']);
    expect(pact!.offers[0]!.options.length).toBeGreaterThan(0);
  });

  it('the 2024 epic-boon level appears as a required feat choice in the plan', () => {
    const sheet = sheetOf(
      {
        abilities: { str: 8, dex: 14, con: 16, int: 18, wis: 12, cha: 10 },
        classes: [{ classUid: 'class:wizard|xphb', level: 18, subclassUid: 'subclass:wizard|xphb|evoker|xphb' }],
        hpMethod: Array.from({ length: 17 }, (_, i) => ({ level: i + 2, method: 'average' as const })),
      },
      RULESET_2024,
    );
    const plan = planLevelUp(sheet, 'class:wizard|xphb', content, RULESET_2024);
    expect(plan.errors).toEqual([]);
    expect(plan.level).toBe(19);
    expect(plan.featChoice).toEqual({ required: true, categories: ['EB'] });
    expect(plan.asiChoice).toBe(false); // 2024: the boon replaces the ASI
  });

  describe('the "Replace one" known-spell swap (1.6.2, C7.6, D39)', () => {
    // The R14-02 golden bard's build (Human + Acolyte, the same scores and picks) — the swap's anchor.
    const KNOWN = ['spell:charm person|phb', 'spell:healing word|phb', 'spell:sleep|phb', 'spell:thunderwave|phb'];
    const bardBuild = (level: number): CharacterBuild => ({
      abilityMethod: 'standard',
      abilities: { str: 13, dex: 15, con: 14, int: 9, wis: 11, cha: 16 },
      speciesUid: 'race:human|phb',
      backgroundUid: 'background:acolyte|phb',
      classes: [{ classUid: 'class:bard|phb', level }],
      skills: ['insight', 'persuasion', 'deception'],
      languages: ['common'],
      spells: { cantrips: ['spell:vicious mockery|phb', 'spell:light|phb'], known: [...KNOWN] },
      ...(level > 1 ? { hpMethod: Array.from({ length: level - 1 }, (_, i) => ({ level: i + 2, method: 'average' as const })) } : {}),
    });
    const knownOf = (sheet: CharacterSheet): string[] => (sheet.build.spells as { known: string[] }).known;

    it('the plan offers the swap for a 2014 known caster whose known count grows (R14-02 bard 1→2: 4 → 5)', () => {
      const plan = planLevelUp(sheetOf(bardBuild(1)), 'class:bard|phb', content, RULESET_2014);
      expect(plan.errors).toEqual([]);
      expect(plan.spellChoice.known).toBe(5); // the real progression row
      expect(plan.spellChoice.knownReplace).toBe(true);
    });

    it('D47 (review-round major): at a no-growth ASI level the known swap is offered on the surveyed marker (bard 11→12: 15 → 15, ASI at 12)', () => {
      const plan = planLevelUp(sheetOf(bardBuild(11)), 'class:bard|phb', content, RULESET_2014);
      expect(plan.errors).toEqual([]);
      expect(plan.asiChoice).toBe(true); // the real ASI row at 12
      expect(plan.spellChoice.known).toBe(15); // the real progression row is flat here
      expect(plan.spellChoice.knownReplace).toBe(true); // via Bardic Versatility's known alternative, not growth
      expect(plan.spellChoice.cantripReplace).toBe(true);
      expect(plan.spellChoice.cantripReplaceKnownAlternative).toBe(true);
      // The control that isolates the marker path: bard 19→20 is flat (22 → 22) and NOT an ASI level
      expect(planLevelUp(sheetOf(bardBuild(19)), 'class:bard|phb', content, RULESET_2014).spellChoice.knownReplace).toBe(false);
    });

    it('the plan withholds the swap outside 2014 and for casters without a known progression', () => {
      // 2024: the ruleset constant is false — and the XPHB bard carries no known progression at all
      const modern = planLevelUp(
        sheetOf({ abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 }, classes: [{ classUid: 'class:bard|xphb', level: 1 }], skills: ['acrobatics', 'history', 'persuasion'] }, RULESET_2024),
        'class:bard|xphb',
        content,
        RULESET_2024,
      );
      expect(modern.errors).toEqual([]);
      expect(modern.spellChoice.knownReplace).toBe(false);
      // 2014 knownFixed caster (the R14-12 wizard): the book is not a known list
      const wizard = planLevelUp(
        sheetOf({
          abilityMethod: 'standard',
          abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
          speciesUid: 'race:human|phb',
          backgroundUid: 'background:acolyte|phb',
          classes: [{ classUid: 'class:wizard|phb', level: 1 }],
          skills: ['arcana', 'history'],
          languages: ['common'],
          spells: { cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'], known: [], prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'] },
        }),
        'class:wizard|phb',
        content,
        RULESET_2014,
      );
      expect(wizard.errors).toEqual([]);
      expect(wizard.spellChoice.knownReplace).toBe(false);
    });

    it('the swap applies: the known list loses one, gains the replacement, the count matches the new level', () => {
      const up = applyLevelUp(
        sheetOf(bardBuild(1)),
        {
          classUid: 'class:bard|phb',
          hp: { method: 'average' },
          spellsKnown: ['spell:detect magic|phb', 'spell:silent image|phb'], // the needed pick + the replacement
          spellsKnownRemove: ['spell:sleep|phb'],
        },
        content,
        RULESET_2014,
      );
      expect(up.errors, JSON.stringify(up.errors)).toEqual([]);
      expect(knownOf(up.sheet)).toEqual(['spell:charm person|phb', 'spell:healing word|phb', 'spell:thunderwave|phb', 'spell:detect magic|phb', 'spell:silent image|phb']);
      expect(knownOf(up.sheet)).toHaveLength(5); // 4 − 1 removed + 2 added = the level-2 count
      // The re-derived sheet carries no count finding: the swap kept the count honest
      expect(up.warnings.some((w) => w.code === 'spell-known-over' || w.code === 'spell-known-missing')).toBe(false);
    });

    it('an illegal removal warns and stays a warning (D11): the write lands, the finding rides the sheet', () => {
      const up = applyLevelUp(
        sheetOf(bardBuild(1)),
        { classUid: 'class:bard|phb', hp: { method: 'average' }, spellsKnown: ['spell:detect magic|phb'], spellsKnownRemove: ['spell:fireball|phb'] },
        content,
        RULESET_2014,
      );
      expect(up.errors, JSON.stringify(up.errors)).toEqual([]); // warn-only: never blocked
      expect(up.warnings.some((w) => w.code === 'spell-known-remove-not-in-list')).toBe(true);
      // It rides the stored derived snapshot, not just the answer
      expect(up.sheet.derived.warnings.some((w) => w.code === 'spell-known-remove-not-in-list')).toBe(true);
      // The removal was a no-op; the add landed: 4 + 1 = the level-2 count, nothing lost
      expect(knownOf(up.sheet)).toHaveLength(5);
      expect(knownOf(up.sheet)).toContain('spell:detect magic|phb');
      expect(knownOf(up.sheet)).toContain('spell:sleep|phb');
    });

    it('the gate refuses a removal the plan never offered (invalid-field, like spellsPreparedSet)', () => {
      const refused = (up: { errors: readonly { code: string; field?: string }[] }) =>
        up.errors.some((e) => e.code === 'invalid-field' && e.field === 'choices.spellsKnownRemove');
      // 2024: the ruleset allows no swap
      const modern = applyLevelUp(
        sheetOf({ abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 }, classes: [{ classUid: 'class:bard|xphb', level: 1 }], skills: ['acrobatics', 'history', 'persuasion'] }, RULESET_2024),
        { classUid: 'class:bard|xphb', hp: { method: 'average' }, spellsKnownRemove: ['spell:sleep|phb'] },
        content,
        RULESET_2024,
      );
      expect(refused(modern)).toBe(true);
      // 2014 knownFixed caster: no known progression, no swap
      const wizard = applyLevelUp(
        sheetOf({
          abilityMethod: 'standard',
          abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
          speciesUid: 'race:human|phb',
          backgroundUid: 'background:acolyte|phb',
          classes: [{ classUid: 'class:wizard|phb', level: 1 }],
          skills: ['arcana', 'history'],
          languages: ['common'],
          spells: { cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'], known: [], prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'] },
        }),
        { classUid: 'class:wizard|phb', hp: { method: 'average' }, spellsKnownRemove: ['spell:sleep|phb'] },
        content,
        RULESET_2014,
      );
      expect(refused(wizard)).toBe(true);
      // 2014 bard at a level where NEITHER path fires (19→20: flat 22 → 22, no ASI) — refused
      const flat = applyLevelUp(sheetOf(bardBuild(19)), { classUid: 'class:bard|phb', hp: { method: 'average' }, spellsKnownRemove: ['spell:sleep|phb'] }, content, RULESET_2014);
      expect(refused(flat)).toBe(true);
      // 2014 bard at a no-growth ASI level (11→12): the D47 marker offers the swap, so the gate accepts it
      const marked = applyLevelUp(
        sheetOf(bardBuild(11)),
        { classUid: 'class:bard|phb', hp: { method: 'average' }, asi: [{ ability: 'cha', amount: 2 }], spellsKnownRemove: ['spell:sleep|phb'], spellsKnown: ['spell:detect magic|phb'] },
        content,
        RULESET_2014,
      );
      expect(marked.errors, JSON.stringify(marked.errors)).toEqual([]);
      expect(knownOf(marked.sheet)).toEqual(['spell:charm person|phb', 'spell:healing word|phb', 'spell:thunderwave|phb', 'spell:detect magic|phb']);
    });
  });

  describe('the surveyed cantrip-replacement markers (1.6.3, C8.5, D42 as amended by D45–D47)', () => {
    const markerOf = (classUid: string) => {
      const entity = content.classes.find((c) => c.uid === classUid);
      return entity ? readClass(entity, content, RULESET_2014).cantripSwap : undefined;
    };

    it('the surveyed granting classes carry their exact markers', () => {
      expect(markerOf('class:bard|phb')).toEqual({ trigger: 'asi', alternatives: ['cantrip', 'known'], featureName: 'Bardic Versatility', featureLevel: 4, optional: true });
      expect(markerOf('class:cleric|phb')).toEqual({ trigger: 'asi', alternatives: ['cantrip'], featureName: 'Cantrip Versatility', featureLevel: 4, optional: true });
      expect(markerOf('class:druid|phb')).toEqual({ trigger: 'asi', alternatives: ['cantrip'], featureName: 'Cantrip Versatility', featureLevel: 4, optional: true });
      expect(markerOf('class:sorcerer|phb')).toEqual({ trigger: 'asi', alternatives: ['cantrip', 'known'], featureName: 'Sorcerous Versatility', featureLevel: 4, optional: true });
      expect(markerOf('class:warlock|phb')).toEqual({ trigger: 'asi', alternatives: ['cantrip', 'known'], featureName: 'Eldritch Versatility', featureLevel: 4, optional: true });
      expect(markerOf('class:wizard|phb')).toEqual({ trigger: 'longRest', alternatives: ['cantrip'], featureName: 'Cantrip Formulas', featureLevel: 3, optional: true });
      // The Artificer's replacement lives in its CORE Spellcasting feature — not an optional add-on,
      // so the marker carries optional: false and no D46 optional-feature warning is owed (review round).
      expect(markerOf('class:artificer|tce')).toEqual({ trigger: 'every', alternatives: ['cantrip'], featureName: 'Spellcasting', featureLevel: 1, optional: false });
    });

    it('Martial Versatility classes are not marked (a different feature — fighting styles)', () => {
      expect(markerOf('class:fighter|phb')).toBeNull();
      expect(markerOf('class:paladin|phb')).toBeNull();
      expect(markerOf('class:ranger|phb')).toBeNull();
    });

    it('a real 2014 bard 3 → 4 offers the swap with the D46 warning and the D47 alternative', () => {
      const bard = sheetOf({
        abilityMethod: 'standard',
        abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 },
        speciesUid: 'race:human|phb',
        backgroundUid: 'background:acolyte|phb',
        classes: [{ classUid: 'class:bard|phb', level: 3 }],
        skills: ['insight', 'persuasion', 'deception'],
        languages: ['common'],
        spells: { cantrips: ['spell:vicious mockery|phb', 'spell:light|phb'], known: ['spell:healing word|phb', 'spell:detect magic|phb'] },
        hpMethod: [
          { level: 2, method: 'average' },
          { level: 3, method: 'average' },
        ],
      });
      const plan = planLevelUp(bard, 'class:bard|phb', content, RULESET_2014);
      expect(plan.errors).toEqual([]);
      expect(plan.spellChoice.cantripReplace).toBe(true);
      expect(plan.spellChoice.cantripReplaceKnownAlternative).toBe(true);
      expect(plan.spellChoice.cantripReplaceFeature).toBe('Bardic Versatility');
      expect(plan.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
    });

    it('the real wizard long-rest trigger never offers at level-up (D45)', () => {
      const wizard = sheetOf({
        abilityMethod: 'standard',
        abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
        speciesUid: 'race:human|phb',
        backgroundUid: 'background:acolyte|phb',
        classes: [{ classUid: 'class:wizard|phb', level: 3 }],
        skills: ['arcana', 'history'],
        languages: ['common'],
        spells: { cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'], known: [], prepared: [] },
        hpMethod: [
          { level: 2, method: 'average' },
          { level: 3, method: 'average' },
        ],
      });
      // 3 → 4 is an ASI level above the feature's level 3 — still no level-up offer.
      const plan = planLevelUp(wizard, 'class:wizard|phb', content, RULESET_2014);
      expect(plan.errors).toEqual([]);
      expect(plan.spellChoice.cantripReplace).toBe(false);
      expect(plan.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(false);
    });

    it('the Artificer offer carries no D46 optional-feature warning (core Spellcasting, not an optional add-on — review round)', () => {
      const artificer = sheetOf({
        abilityMethod: 'standard',
        abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 12, cha: 8 },
        speciesUid: 'race:human|phb',
        backgroundUid: 'background:acolyte|phb',
        classes: [{ classUid: 'class:artificer|tce', level: 1 }],
        skills: ['arcana', 'history'],
        languages: ['common'],
        spells: { cantrips: ['spell:fire bolt|phb'], known: [], prepared: ['spell:magic missile|phb'] },
      });
      // 1 → 2: the 'every' trigger fires at every level gained, feature level 1.
      const plan = planLevelUp(artificer, 'class:artificer|tce', content, RULESET_2014);
      expect(plan.errors).toEqual([]);
      expect(plan.spellChoice.cantripReplace).toBe(true);
      expect(plan.spellChoice.cantripReplaceFeature).toBe('Spellcasting');
      expect(plan.spellChoice.cantripReplaceOptional).toBe(false);
      expect(plan.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(false);
      // The applied swap rides no optional-feature warning either.
      const applied = applyLevelUp(
        artificer,
        { classUid: 'class:artificer|tce', hp: { method: 'average' }, spellsCantripsRemove: ['spell:fire bolt|phb'], cantrips: ['spell:light|phb'] },
        content,
        RULESET_2014,
      );
      expect(applied.errors, JSON.stringify(applied.errors)).toEqual([]);
      expect(applied.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(false);
      expect(applied.sheet.build.spells!.cantrips).toEqual(['spell:light|phb']);
    });
  });
});
