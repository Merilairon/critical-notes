/**
 * C1.2 reader tests against the real 5etools clone (skipped without it, as the e2e suite is).
 * For every class in the core book of each ruleset (12 PHB + 12 XPHB) the levels 1–20 plan is
 * complete and ordered: every classFeature reference resolves, every level carries the subclass/
 * ASI/spell markers the data implies, and no unknown shapes appear. Expected numbers below come
 * from the design spec (docs/design/character-rules.md §9, §14.2) verified against the books;
 * only names, uids and numbers appear in this file (§4 data rule).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildDataset, buildSourceRegistry, mergeSourceMeta } from '../src/index';
import { makePolicy } from '../src/edition/policy';
import {
  indexCharacterContent,
  listAvailable,
  listSubclasses,
  makeEditionContext,
  OPTIONAL_FEATURE_OFFERS,
  readBackground,
  readClass,
  readFeat,
  readSpecies,
  readSubclass,
  resolveOptionalFeatureOffer,
  selectableSpecies,
  type CharacterContent,
  type ClassOptions,
  type EditionContext,
} from '../src/character/index';
import { extractParserSourceMeta, listDataFiles, loadEditionListsFromPackage, readDataFiles, readParserJs, sourceMetaFromIndexes } from '../src/node/index';
import { RULESET_2014, RULESET_2024, type Ruleset } from '../src/ruleset/index';
import type { ResolvedEntity } from '../src/dataset/build';
import type { SourceInfo } from '../src/edition/sources';

const src = resolve(__dirname, '../../..', process.env.FIVETOOLS_SRC_PATH ?? '5etools-data/5etools-src');
const hasData = existsSync(resolve(src, 'data', 'books.json'));

/** Design-verified constants (character-rules.md §9, §14.1): subclass, ASI and HD per class, per ruleset. */
const SUBCLASS_LEVELS: Record<'2014' | '2024', Record<string, number[]>> = {
  '2014': {
    Barbarian: [3, 6, 10, 14], Bard: [3, 6, 14], Cleric: [1, 2, 6, 8, 17], Druid: [2, 6, 10, 14],
    Fighter: [3, 7, 10, 15, 18], Monk: [3, 6, 11, 17], Paladin: [3, 7, 15, 20], Ranger: [3, 7, 11, 15],
    Rogue: [3, 9, 13, 17], Sorcerer: [1, 6, 14, 18], Warlock: [1, 6, 10, 14], Wizard: [2, 6, 10, 14],
  },
  '2024': {
    Barbarian: [3, 6, 10, 14], Bard: [3, 6, 14], Cleric: [3, 6, 17], Druid: [3, 6, 10, 14],
    Fighter: [3, 7, 10, 15, 18], Monk: [3, 6, 11, 17], Paladin: [3, 7, 15, 20], Ranger: [3, 7, 11, 15],
    Rogue: [3, 9, 13, 17], Sorcerer: [3, 6, 14, 18], Warlock: [3, 6, 10, 14], Wizard: [3, 6, 10, 14],
  },
};

const ASI_LEVELS: Record<'2014' | '2024', Record<string, number[]>> = {
  '2014': {
    Barbarian: [4, 8, 12, 16, 19], Bard: [4, 8, 12, 16, 19], Cleric: [4, 8, 12, 16, 19], Druid: [4, 8, 12, 16, 19],
    Fighter: [4, 6, 8, 12, 14, 16, 19], Monk: [4, 8, 12, 16, 19], Paladin: [4, 8, 12, 16, 19], Ranger: [4, 8, 12, 16, 19],
    Rogue: [4, 8, 10, 12, 16, 19], Sorcerer: [4, 8, 12, 16, 19], Warlock: [4, 8, 12, 16, 19], Wizard: [4, 8, 12, 16, 19],
  },
  '2024': {
    Barbarian: [4, 8, 12, 16], Bard: [4, 8, 12, 16], Cleric: [4, 8, 12, 16], Druid: [4, 8, 12, 16],
    Fighter: [4, 6, 8, 12, 14, 16], Monk: [4, 8, 12, 16], Paladin: [4, 8, 12, 16], Ranger: [4, 8, 12, 16],
    Rogue: [4, 8, 10, 12, 16], Sorcerer: [4, 8, 12, 16], Warlock: [4, 8, 12, 16], Wizard: [4, 8, 12, 16],
  },
};

const HD_FACES: Record<string, number> = {
  Barbarian: 12, Bard: 8, Cleric: 8, Druid: 8, Fighter: 10, Monk: 8, Paladin: 10, Ranger: 10, Rogue: 8, Sorcerer: 6, Warlock: 8, Wizard: 6,
};

const SAVES: Record<string, string[]> = {
  Barbarian: ['con', 'str'], Bard: ['cha', 'dex'], Cleric: ['cha', 'wis'], Druid: ['int', 'wis'],
  Fighter: ['con', 'str'], Monk: ['dex', 'str'], Paladin: ['cha', 'wis'], Ranger: ['dex', 'str'],
  Rogue: ['dex', 'int'], Sorcerer: ['cha', 'con'], Warlock: ['cha', 'wis'], Wizard: ['int', 'wis'],
};

const FULL_CASTERS = new Set(['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Wizard']);
const HALF_CASTERS = new Set(['Paladin', 'Ranger']);
const PACT_CASTERS = new Set(['Warlock']);

interface World {
  content: CharacterContent;
  sources: ReadonlyMap<string, SourceInfo>;
  ctx2014: EditionContext;
  ctx2024: EditionContext;
  ctx2024Cross: EditionContext;
}

describe.skipIf(!hasData)('character readers against the real 5etools clone', () => {
  let world: World;

  beforeAll(async () => {
    const { files, errors } = await readDataFiles(await listDataFiles(src));
    expect(errors).toEqual([]);
    const { entities } = buildDataset(files);
    const books = files.find((f) => f.path === 'books.json')?.json;
    const adventures = files.find((f) => f.path === 'adventures.json')?.json;
    const parser = await readParserJs(src);
    const meta = mergeSourceMeta(sourceMetaFromIndexes(books, adventures), parser ? extractParserSourceMeta(parser) : new Map());
    const { sources } = buildSourceRegistry({ usedSources: new Set(entities.map((e) => e.source)), meta, lists: loadEditionListsFromPackage() });
    const map = new Map(sources.map((s) => [s.id.toLowerCase(), s]));
    world = {
      content: indexCharacterContent(entities),
      sources: map,
      ctx2014: makeEditionContext(entities, map, makePolicy('2014')),
      ctx2024: makeEditionContext(entities, map, makePolicy('2024')),
      ctx2024Cross: makeEditionContext(entities, map, makePolicy('2024', { crossEdition: true })),
    };
  }, 240_000);

  const coreClasses = (ruleset: Ruleset): ResolvedEntity[] => {
    const core = ruleset.coreSources[0]!;
    return world.content.classes.filter((c) => c.source === core);
  };

  const readCoreClasses = (ruleset: Ruleset): { entity: ResolvedEntity; options: ClassOptions }[] =>
    coreClasses(ruleset).map((entity) => ({ entity, options: readClass(entity, world.content, ruleset) }));

  for (const ruleset of [RULESET_2014, RULESET_2024]) {
    describe(`per-class level plans: ${ruleset.id} (${ruleset.coreSources[0]})`, () => {
      it('has exactly the 12 core-book classes', () => {
        const classes = coreClasses(ruleset);
        expect(classes).toHaveLength(12);
        expect(classes.map((c) => c.name).sort()).toEqual(
          ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'].sort(),
        );
      });

      it('every class gives a complete, ordered grant/choice list for levels 1-20 with every ref resolved', () => {
        for (const { entity, options } of readCoreClasses(ruleset)) {
          expect(options.levels, entity.name).toHaveLength(20);
          for (const [i, level] of options.levels.entries()) {
            expect(level.level, `${entity.name} level ${i + 1}`).toBe(i + 1);
            for (const feature of level.features) {
              expect(feature.resolved, `${entity.name} ${feature.ref.name}@${level.level} (${feature.ref.uid})`).toBe(true);
            }
          }
          // no unknown shapes and no unresolved refs anywhere in the core book
          const bad = options.markers.filter((m) => m.code === 'unknown-shape' || m.code === 'unresolved-ref');
          expect(bad, `${entity.name}: ${bad.map((m) => `${m.code}:${m.detail}`).join(', ')}`).toEqual([]);
          // C-4: feature-internal choices are always by hand
          expect(options.markers.some((m) => m.code === 'feature-internal')).toBe(true);
        }
      });

      it('every level carries the subclass, ASI and feat markers the data implies', () => {
        for (const { entity, options } of readCoreClasses(ruleset)) {
          const expected = SUBCLASS_LEVELS[`${ruleset.id as '2014' | '2024'}`][entity.name]!;
          expect(options.levels.filter((l) => l.subclassFeatureLevel).map((l) => l.level), entity.name).toEqual(expected);
          expect(options.levels.find((l) => l.subclassChoice)?.level, entity.name).toBe(expected[0]);
          expect(options.levels.filter((l) => l.asi).map((l) => l.level), entity.name).toEqual(
            ASI_LEVELS[`${ruleset.id as '2014' | '2024'}`][entity.name],
          );
          const featLevels = options.levels.filter((l) => l.featOffers.length).map((l) => l.level);
          if (ruleset.features.asiIsFeat) {
            // every ASI level offers a general feat; level 19 offers the epic boon (2024)
            for (const level of ASI_LEVELS[`${ruleset.id as '2014' | '2024'}`][entity.name]!) {
              expect(featLevels, `${entity.name} ${level}`).toContain(level);
              const offers = options.levels[level - 1]!.featOffers.filter((o) => o.origin === 'asi');
              expect(offers, `${entity.name} ${level}`).toEqual([{ name: 'Ability Score Improvement', categories: ['G'], count: 1, origin: 'asi' }]);
            }
            const boon = options.levels[18]!.featOffers.find((o) => o.categories.includes('EB'));
            expect(boon, `${entity.name} epic boon`).toMatchObject({ name: 'Epic Boon', count: 1, origin: 'featProgression' });
          } else {
            expect(featLevels, `${entity.name} 2014 has no feat offers`).toEqual([]);
          }
          // class identity
          expect(options.hd?.faces, entity.name).toBe(HD_FACES[entity.name]);
          expect([...options.saves].sort(), entity.name).toEqual(SAVES[entity.name]);
        }
      });

      it('every level carries the spellcasting values the data implies', () => {
        for (const { entity, options } of readCoreClasses(ruleset)) {
          const cast = options.spellcasting.progression;
          const expectCast = (progression: string) => expect(cast, entity.name).toBe(progression);
          if (FULL_CASTERS.has(entity.name)) expectCast('full');
          if (HALF_CASTERS.has(entity.name)) expectCast('half');
          if (PACT_CASTERS.has(entity.name)) expectCast('pact');
          if (FULL_CASTERS.has(entity.name) || HALF_CASTERS.has(entity.name)) {
            expect(options.spellcasting.slotTable, entity.name).toHaveLength(20);
            for (const level of options.levels) {
              expect(level.spellcasting?.slots?.length, `${entity.name} ${level.level}`).toBeLessThanOrEqual(9);
              expect(level.spellcasting?.slots?.length, `${entity.name} ${level.level}`).toBeGreaterThan(0);
            }
          }
          if (PACT_CASTERS.has(entity.name)) {
            expect(options.spellcasting.pactTable, entity.name).toHaveLength(20);
            for (const level of options.levels) expect(level.spellcasting?.pact, `${entity.name} ${level.level}`).not.toBeNull();
          }
          if (FULL_CASTERS.has(entity.name)) {
            expect(options.spellcasting.cantrips, entity.name).toHaveLength(20);
            expect(options.spellcasting.ability, entity.name).toBeTruthy();
            if (ruleset.features.asiIsFeat) expect(options.spellcasting.prepared?.progression, entity.name).toHaveLength(20);
          }
          if (ruleset.features.asiIsFeat) {
            // 2024: prepared counts are fixed numbers that only change at level-up
            expect(['level', 'restLong', null]).toContain(options.spellcasting.prepared?.change ?? null);
          } else if (FULL_CASTERS.has(entity.name) || HALF_CASTERS.has(entity.name)) {
            // 2014: casters carry either a prepared formula or a known-spells progression
            expect(options.spellcasting.known != null || options.spellcasting.prepared != null, entity.name).toBe(true);
          }
        }
      });

      it('spot-checks the book numbers on the level plans', () => {
        const byName = new Map(readCoreClasses(ruleset).map((c) => [c.entity.name, c.options]));
        const level1 = (name: string) => byName.get(name)!.levels[0]!;
        if (ruleset.id === '2014') {
          expect(level1('Bard').spellcasting?.cantrips).toBe(2);
          expect(level1('Bard').spellcasting?.known).toBe(4);
          expect(level1('Bard').spellcasting?.slots).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0]);
          expect(level1('Cleric').spellcasting?.cantrips).toBe(3);
          expect(byName.get('Cleric')!.spellcasting.prepared?.formula).toBe('level');
          expect(byName.get('Cleric')!.spellcasting.prepared?.formulaAbility).toBe('wis');
          expect(byName.get('Paladin')!.spellcasting.prepared?.formula).toBe('halfLevel');
          // '<$level$> / 2 + <$cha_mod$>' parses whole; no spurious formula marker
          expect(byName.get('Paladin')!.spellcasting.prepared?.markers, 'Paladin prepared formula').toEqual([]);
          expect(byName.get('Paladin')!.spellcasting.markers, 'Paladin spellcasting').toEqual([]);
          expect(level1('Warlock').spellcasting?.pact).toMatchObject({ cantrips: 2, known: 2, slots: 1, slotLevel: 1, invocations: 0 });
          expect(byName.get('Warlock')!.levels[19]!.spellcasting?.pact).toMatchObject({ slots: 4, slotLevel: 5, invocations: 8 });
        } else {
          expect(level1('Bard').spellcasting?.prepared).toBe(4);
          expect(level1('Warlock').spellcasting?.pact).toMatchObject({ invocations: 1, cantrips: 2, prepared: 2, slots: 1, slotLevel: 1 });
          expect(byName.get('Paladin')!.levels[0]!.spellcasting?.slots?.[0]).toBe(2); // 2024 half casters start with slots
          expect(byName.get('Fighter')!.levels[0]!.featOffers[0]).toMatchObject({ name: 'Fighting Style', categories: ['FS'] });
          expect(byName.get('Paladin')!.levels[1]!.featOffers[0]?.categories).toEqual(['FS', 'FS:P']);
          expect(byName.get('Ranger')!.levels[1]!.featOffers[0]?.categories).toEqual(['FS', 'FS:R']);
          // C-7: the Weapon Mastery feature exists but its count is feature text only
          for (const name of ['Barbarian', 'Fighter', 'Paladin', 'Ranger', 'Rogue']) {
            expect(byName.get(name)!.markers.some((m) => m.code === 'weapon-mastery'), name).toBe(true);
          }
          // the structured weaponProficiencies all.fromFilter sub-grant survives (Rogue 2024)
          expect(byName.get('Rogue')!.startingProficiencies.weapons.categories).toContain('simple');
          expect(byName.get('Rogue')!.startingProficiencies.weapons.fromFilters).toContain('type=martial weapon|property=light;finesse');
          expect(byName.get('Monk')!.startingProficiencies.weapons.fromFilters).toEqual(['type=martial weapon|property=light']);
        }
      });

      it('reads both starting-equipment shapes from the core books', () => {
        for (const { entity, options } of readCoreClasses(ruleset)) {
          if (ruleset.features.asiIsFeat) {
            expect(options.startingEquipment.shape, entity.name).toBe('modern');
            expect(options.startingEquipment.kits[0]!.label, entity.name).toBe('A');
            expect(options.startingEquipment.kits.length, entity.name).toBeGreaterThanOrEqual(2);
          } else {
            expect(options.startingEquipment.shape, entity.name).toBe('classic');
            expect(options.startingEquipment.goldAlternative, entity.name).toBeTruthy();
            expect(options.startingEquipment.additionalFromBackground, entity.name).toBe(true);
            expect(options.startingEquipment.lines.length, entity.name).toBeGreaterThan(0);
          }
        }
      });

      it('every listed subclass resolves all of its feature refs', () => {
        const ctx = ruleset.id === '2024' ? world.ctx2024 : world.ctx2014;
        let subclassCount = 0;
        for (const entity of coreClasses(ruleset)) {
          const subs = listSubclasses(entity, world.content, ctx);
          expect(subs.length, entity.name).toBeGreaterThan(0);
          for (const sub of subs) {
            const options = readSubclass(sub, world.content);
            const unresolved = options.markers.filter((m) => m.code === 'unresolved-ref' || m.code === 'unknown-shape');
            expect(unresolved, `${sub.name} (${sub.source}): ${unresolved.map((m) => `${m.code}:${m.detail}`).join(', ')}`).toEqual([]);
            for (const feature of options.features) {
              expect(feature.resolved, `${sub.name} ${feature.name}@${feature.level}`).toBe(true);
              expect(feature.level, `${sub.name}`).toBeLessThanOrEqual(20);
            }
            subclassCount++;
          }
        }
        if (ruleset.id === '2024') {
          // a 2024 campaign offers the core book's direct XPHB subclass entries (design §9, §14.2);
          // no classic-era content without the cross-edition switch
          for (const sub of coreClasses(ruleset).flatMap((c) => listSubclasses(c, world.content, world.ctx2024))) {
            expect(sub.source, `${sub.name}`).not.toBe('PHB');
          }
          expect(subclassCount).toBeGreaterThanOrEqual(48);
        }
      });
    });
  }

  describe('edition and reprint wiring on the real data', () => {
    it('a 2024 campaign offers the XPHB subclasses; the PHB originals only behind the cross-edition switch', () => {
      const cleric = world.content.classes.find((c) => c.name === 'Cleric' && c.source === 'XPHB')!;
      const modern = listSubclasses(cleric, world.content, world.ctx2024);
      expect(modern.some((s) => s.name === 'Life Domain' && s.source === 'XPHB')).toBe(true);
      expect(modern.every((s) => s.source !== 'PHB')).toBe(true);
      // with the switch on, the classic copies under the XPHB class become visible too
      const crossed = listSubclasses(cleric, world.content, world.ctx2024Cross);
      expect(crossed.length).toBeGreaterThan(modern.length);
      expect(crossed.some((s) => s.source === 'PHB')).toBe(true);
    });

    it('a 2014 campaign offers the PHB classes and subclasses; the 2024 reprints stay hidden', () => {
      const classes = listAvailable(world.content.classes, world.ctx2014);
      expect(classes.some((c) => c.name === 'Bard' && c.source === 'PHB')).toBe(true);
      expect(classes.some((c) => c.name === 'Bard' && c.source === 'XPHB')).toBe(false);
      const bard = world.content.classes.find((c) => c.name === 'Bard' && c.source === 'PHB')!;
      expect(listSubclasses(bard, world.content, world.ctx2014).every((s) => s.source !== 'XPHB')).toBe(true);
      expect(listSubclasses(bard, world.content, world.ctx2014).some((s) => s.source === 'PHB')).toBe(true);
    });

    it('the representative of a reprint pair follows the campaign edition', () => {
      const phbBard = world.content.classes.find((c) => c.name === 'Bard' && c.source === 'PHB')!;
      const xphbBard = world.content.classes.find((c) => c.name === 'Bard' && c.source === 'XPHB')!;
      const group = world.ctx2014.groups.groupOf.get(phbBard.uid);
      expect(group).toBeTruthy();
      expect(world.ctx2014.groups.groupOf.get(xphbBard.uid)).toBe(group);
      const listed = listAvailable([phbBard, xphbBard], world.ctx2014).map((c) => c.uid);
      expect(listed).toEqual(['class:bard|phb']);
      expect(listAvailable([phbBard, xphbBard], world.ctx2024).map((c) => c.uid)).toEqual(['class:bard|xphb']);
    });
  });

  describe('content tier-A counts (design §14.2)', () => {
    it('species: the 2024 core book has exactly 10; the 2014 named subraces merge', () => {
      const modern = selectableSpecies(world.content).filter((s) => s.source === 'XPHB' && s.data._isBaseRace !== true);
      expect(modern.map((s) => s.name).sort()).toEqual(
        ['Aasimar', 'Dragonborn', 'Dwarf', 'Elf', 'Gnome', 'Goliath', 'Halfling', 'Human', 'Orc', 'Tiefling'].sort(),
      );
      const uids = new Set(world.content.species.map((s) => s.uid));
      for (const name of ['Dwarf (Hill)', 'Dwarf (Mountain)', 'Elf (Drow)', 'Elf (High)', 'Elf (Wood)', 'Gnome (Forest)', 'Gnome (Rock)', 'Halfling (Lightfoot)', 'Halfling (Stout)', 'Human (Variant)']) {
        expect(uids.has(`race:${name.toLowerCase()}|phb`), name).toBe(true);
      }
      const dwarf = readSpecies(world.content.species.find((s) => s.uid === 'race:dwarf|phb')!, RULESET_2014);
      expect(dwarf.ability?.fixed).toEqual([{ ability: 'con', amount: 2 }]);
      expect(dwarf.languages.fixed).toEqual(['common', 'dwarvish']);
    });

    it('backgrounds: the 2024 core book has 16, all with an origin feat and ability choices', () => {
      const backgrounds = world.content.backgrounds.filter((b) => b.source === 'XPHB');
      expect(backgrounds).toHaveLength(16);
      for (const entity of backgrounds) {
        const options = readBackground(entity, RULESET_2024);
        expect(options.originFeat, entity.name).toBeTruthy();
        expect(options.ability, entity.name).toBeTruthy();
        expect(options.languages.freeChoice, entity.name).toBe(2); // C-15
      }
    });

    it('feats: the 2024 categories and prerequisites; 2014 feats carry none', () => {
      const counts: Record<string, number> = {};
      for (const entity of world.content.feats.filter((f) => f.source === 'XPHB')) {
        for (const category of readFeat(entity).categories) counts[category] = (counts[category] ?? 0) + 1;
      }
      expect(counts['G']).toBe(43);
      expect(counts['EB']).toBe(12);
      expect(counts['O'] ?? 0).toBeGreaterThanOrEqual(10);
      expect((counts['FS'] ?? 0) + (counts['FS:P'] ?? 0) + (counts['FS:R'] ?? 0)).toBeGreaterThan(0);
      const actor = world.content.feats.find((f) => f.name === 'Actor' && f.source === 'XPHB')!;
      expect(readFeat(actor).prerequisites[0]!.parts).toEqual([
        { kind: 'level', level: 4 },
        { kind: 'ability', ability: 'cha', score: 13 },
      ]);
      const classicActor = world.content.feats.find((f) => f.name === 'Actor' && f.source === 'PHB')!;
      expect(readFeat(classicActor).categories).toEqual([]);
      expect(readFeat(classicActor).prerequisites).toEqual([]);
    });

    it('weapon masteries: 8 itemMastery definitions, carried on 2024 base items', () => {
      expect(world.content.masteries).toHaveLength(8);
      const mastered = world.content.items.filter((i) => i.source === 'XPHB' && Array.isArray(i.data.mastery) && i.data.mastery.length > 0);
      expect(mastered.length).toBeGreaterThan(20);
    });
  });

  describe('the C-8 offer map checked against the real data', () => {
    it('every curated feature type resolves to at least one optional feature', () => {
      for (const [key, types] of Object.entries(OPTIONAL_FEATURE_OFFERS)) {
        const [className, featureName] = key.split('|');
        const resolved = resolveOptionalFeatureOffer(className!, featureName!, world.content.optionalFeatures);
        expect(resolved.length, key).toBe(1);
        expect(resolved[0]!.marker, key).toBeNull();
        expect(resolved[0]!.featureTypes, key).toEqual(types);
        for (const type of types) {
          const options = resolved[0]!.options.filter((o) => o.uid.startsWith('optionalfeature:'));
          expect(options.length, `${key} ${type}`).toBeGreaterThan(0);
        }
      }
    });

    it('the 2014 class plans attach the offers (Fighting Style, Eldritch Invocations, Pact Boon, Metamagic)', () => {
      const fighter = readClass(world.content.classes.find((c) => c.uid === 'class:fighter|phb')!, world.content, RULESET_2014);
      const style = fighter.levels[0]!.features.find((f) => f.ref.name === 'Fighting Style')!;
      expect(style.offers[0]!.featureTypes).toEqual(['FS:F']);
      expect(style.offers[0]!.options.length).toBeGreaterThan(0);
      const warlock = readClass(world.content.classes.find((c) => c.uid === 'class:warlock|phb')!, world.content, RULESET_2014);
      const invocations = warlock.levels[1]!.features.find((f) => f.ref.name === 'Eldritch Invocations')!;
      expect(invocations.offers[0]!.featureTypes).toEqual(['EI']);
      const pact = warlock.levels[2]!.features.find((f) => f.ref.name === 'Pact Boon')!;
      expect(pact.offers[0]!.featureTypes).toEqual(['PB']);
      const sorcerer = readClass(world.content.classes.find((c) => c.uid === 'class:sorcerer|phb')!, world.content, RULESET_2014);
      const metamagic = sorcerer.levels[2]!.features.filter((f) => f.ref.name === 'Metamagic');
      expect(metamagic.length).toBeGreaterThan(0);
      expect(metamagic.every((f) => f.offers[0]?.featureTypes[0] === 'MM')).toBe(true);
    });
  });
});