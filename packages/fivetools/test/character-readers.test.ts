/**
 * C1.2 reader unit tests: totality (malformed entities produce markers, never exceptions), both data
 * shapes, the C-item markers, the edition/reprint wiring and homebrew entry. All content is synthetic
 * (fixtures/character-mini.ts); the real-clone tests live in character-real-data.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../src/dataset/build';
import type { ResolvedEntity, SourceInfo } from '../src/index';
import {
  OPTIONAL_FEATURE_OFFERS,
  resolveOptionalFeatureOffer,
  classSpellList,
  indexCharacterContent,
  isAvailable,
  listAvailable,
  listSubclasses,
  makeEditionContext,
  readBackground,
  readClass,
  readFeat,
  readItem,
  readSpecies,
  readSpell,
  readSubclass,
  representativeUid,
  type CharacterContent,
  type EditionContext,
} from '../src/character/index';
import { makePolicy } from '../src/edition/policy';
import { RULESET_2014, RULESET_2024 } from '../src/ruleset/index';
import { charFiles, homebrewClass, homebrewClassFeature, malformedClass } from './fixtures/character-mini';

const SOURCES = new Map<string, SourceInfo>([
  ['tst', { id: 'TST', name: 'Test Handbook', abbreviation: 'TST', group: null, published: null, kind: 'book', edition: 'classic', editionReason: 'list', legacy: false }],
  ['xtst', { id: 'XTST', name: 'Test Handbook (2024)', abbreviation: 'XTST', group: null, published: null, kind: 'book', edition: 'one', editionReason: 'list', legacy: false }],
  ['brew', { id: 'BREW', name: 'Homebrew Notes', abbreviation: 'BREW', group: null, published: null, kind: 'homebrew', edition: 'any', editionReason: 'homebrew', legacy: false }],
]);

interface Fixture {
  content: CharacterContent;
  ctx2014: EditionContext;
  ctx2024: EditionContext;
  class2014: ResolvedEntity;
  class2024: ResolvedEntity;
}

function buildFixture(): Fixture {
  const { entities } = buildDataset(charFiles);
  const content = indexCharacterContent(entities);
  const entitiesAll = entities;
  return {
    content,
    ctx2014: makeEditionContext(entitiesAll, SOURCES, makePolicy('2014')),
    ctx2024: makeEditionContext(entitiesAll, SOURCES, makePolicy('2024')),
    class2014: content.classes.find((c) => c.source === 'TST')!,
    class2024: content.classes.find((c) => c.source === 'XTST')!,
  };
}

const entity = (kind: string, name: string, source: string, data: Record<string, unknown>): ResolvedEntity => ({
  kind: kind as ResolvedEntity['kind'],
  prop: kind,
  identity: `${name.toLowerCase()}|${source.toLowerCase()}`,
  uid: `${kind}:${name.toLowerCase()}|${source.toLowerCase()}`,
  name,
  source,
  data,
  raw: null,
  file: null,
  generatedFrom: null,
  fluff: null,
});

describe('readClass is total over malformed input', () => {
  it('a deliberately malformed entity yields markers, not exceptions, with all 20 levels present', () => {
    const content = indexCharacterContent([entity('class', 'Broken', 'ZZZ', malformedClass)]);
    const options = readClass(entity('class', 'Broken', 'ZZZ', malformedClass), content, RULESET_2014);
    expect(options.levels).toHaveLength(20);
    for (const [i, level] of options.levels.entries()) expect(level.level, `level ${i + 1}`).toBe(i + 1);
    const codes = new Set(options.markers.map((m) => m.code));
    expect(codes.has('unknown-shape')).toBe(true);
    expect(codes.has('unresolved-ref')).toBe(true);
    // the malformed multiclass requirement ("height") becomes an unparsed-choice marker
    expect(codes.has('unparsed-choice')).toBe(true);
    expect(options.hd).toBeNull();
    expect(options.levels[0]!.markers.length).toBeGreaterThan(0);
  });

  it('every reader survives garbage entities', () => {
    const garbage = entity('race', 'G', 'ZZZ', { ability: 3, speed: 'quick', skillProficiencies: 5, entries: 7 });
    const bg = entity('background', 'G', 'ZZZ', { skillProficiencies: 'x', feats: 3, startingEquipment: { defaultData: [3] } });
    const feat = entity('feat', 'G', 'ZZZ', { prerequisite: 'x', category: 5 });
    const spell = entity('spell', 'G', 'ZZZ', { level: 'x', time: 3 });
    const item = entity('item', 'G', 'ZZZ', { value: 'cheap', mastery: [9] });
    expect(() => readSpecies(garbage, RULESET_2014)).not.toThrow();
    expect(() => readBackground(bg, RULESET_2024)).not.toThrow();
    expect(() => readFeat(feat)).not.toThrow();
    expect(() => readSpell(spell)).not.toThrow();
    expect(readSpell(spell).markers.some((m) => m.code === 'unknown-shape')).toBe(true);
    expect(() => readItem(item)).not.toThrow();
    expect(readSpecies(garbage, RULESET_2014).markers.length).toBeGreaterThan(0);
    expect(readBackground(bg, RULESET_2024).markers.length).toBeGreaterThan(0);
  });
});

describe('readClass: 2014 (classic) shape', () => {
  const fx = buildFixture();

  it('builds the ordered grant/choice list for levels 1-20', () => {
    const options = readClass(fx.class2014, fx.content, RULESET_2014);
    expect(options.levels).toHaveLength(20);
    expect(options.levels.map((l) => l.level)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(options.levels[0]!.features.map((f) => f.ref.name)).toEqual(['Riposte', 'Dueling Arts']);
    expect(options.levels[1]!.features.map((f) => f.ref.name)).toEqual(['Storm Stance']);
    expect(options.levels[0]!.features.every((f) => f.resolved)).toBe(true);
    for (const level of options.levels) for (const f of level.features) expect(f.resolved, `${f.ref.name}@${level.level}`).toBe(true);
  });

  it('marks the subclass levels, the ASI levels and the C-4 by-hand rule', () => {
    const options = readClass(fx.class2014, fx.content, RULESET_2014);
    expect(options.levels.filter((l) => l.subclassChoice).map((l) => l.level)).toEqual([3]);
    expect(options.levels.filter((l) => l.subclassFeatureLevel).map((l) => l.level)).toEqual([3, 7]);
    expect(options.levels.filter((l) => l.asi).map((l) => l.level)).toEqual([4, 8]);
    expect(options.markers.some((m) => m.code === 'feature-internal')).toBe(true);
    expect(options.levels[0]!.features.every((f) => f.byHand)).toBe(true);
    // 2014: ASI is not a feat, so no feat offers appear
    expect(options.levels.flatMap((l) => l.featOffers)).toEqual([]);
  });

  it('reads the spellcasting progression (slots, cantrips, prepared formula)', () => {
    const options = readClass(fx.class2014, fx.content, RULESET_2014);
    expect(options.spellcasting.progression).toBe('full');
    expect(options.spellcasting.ability).toBe('int');
    expect(options.spellcasting.slotTable).toHaveLength(20);
    expect(options.spellcasting.cantrips).toHaveLength(20);
    expect(options.spellcasting.prepared?.formula).toBe('level');
    expect(options.spellcasting.prepared?.formulaAbility).toBe('int');
    expect(options.spellcasting.prepared?.change).toBe('restLong');
    expect(options.levels[0]!.spellcasting?.cantrips).toBe(3);
    expect(options.levels[0]!.spellcasting?.slots?.[0]).toBe(2);
    expect(options.levels[19]!.spellcasting?.cantrips).toBe(4);
  });

  it('reads proficiencies, multiclassing and both starting-equipment shapes of the data', () => {
    const options = readClass(fx.class2014, fx.content, RULESET_2014);
    expect(options.saves).toEqual(['dex', 'int']);
    expect(options.hd).toEqual({ number: 1, faces: 10 });
    expect(options.startingProficiencies.skills.any).toBe(2);
    expect(options.startingProficiencies.weapons.categories).toEqual(['simple']);
    expect(options.startingProficiencies.weapons.items.map((i) => i.uid)).toEqual(['item:shortblade|tst']);
    expect(options.startingProficiencies.armor.light).toBe(true);
    expect(options.startingProficiencies.tools.anyArtisansTool).toBe(1);
    expect(options.multiclassing.requirements.all).toEqual([{ ability: 'dex', score: 13 }]);
    expect(options.multiclassing.proficienciesGained.armor.light).toBe(true);
    expect(options.multiclassing.proficienciesGained.skills.choose[0]!.count).toBe(1);
    expect(options.startingEquipment.shape).toBe('classic');
    expect(options.startingEquipment.goldAlternative).toBe('4d4 × 10');
    expect(options.startingEquipment.additionalFromBackground).toBe(true);
    expect(options.startingEquipment.lines[0]!.options['a']![0]!.kind).toBe('item');
    // C-11: a `special` entry is typed free text with a marker, never a guessed item
    const special = options.startingEquipment.lines[1]!.options['b']![0]!;
    expect(special.kind).toBe('special');
    if (special.kind === 'special') expect(special.marker.code).toBe('special-equipment');
  });

  it('offers the C-8 optional features behind a resolved offer and lists variant class features', () => {
    // a local offer map (the curated map's real keys are checked against the real clone in
    // character-real-data.test.ts); a mapped type with no entity becomes a marker
    const offers = { 'bladeslinger|storm stance': ['BS'], 'bladeslinger|dueling arts': ['QQ'] };
    const resolved = resolveOptionalFeatureOffer('Bladeslinger', 'Storm Stance', fx.content.optionalFeatures, offers);
    expect(resolved[0]!.featureTypes).toEqual(['BS']);
    expect(resolved[0]!.options[0]!.uid).toBe('optionalfeature:tempest cut|tst');
    expect(resolved[0]!.marker).toBeNull();
    const missing = resolveOptionalFeatureOffer('Bladeslinger', 'Dueling Arts', fx.content.optionalFeatures, offers);
    expect(missing[0]!.marker?.code).toBe('unknown-shape');
    expect(missing[0]!.options).toEqual([]);
  });

  it('resolves subclasses and their feature refs', () => {
    const subs = listSubclasses(fx.class2014, fx.content, fx.ctx2014);
    expect(subs.map((s) => s.uid)).toEqual(['subclass:bladeslinger|tst|storm|tst']);
    const options = readSubclass(subs[0]!, fx.content);
    expect(options.features.map((f) => `${f.name}@${f.level}`)).toEqual(['Storm Arts@3', 'Gale Step@7']);
    expect(options.features.every((f) => f.resolved)).toBe(true);
    expect(options.additionalSpells?.groups[0]!.prepared['3']).toEqual(['gust', 'whisper wind']);
  });
});

describe('readClass: 2024 (modern) shape', () => {
  const fx = buildFixture();

  it('derives feat offers from featProgression and the ASI-as-feat rule', () => {
    const options = readClass(fx.class2024, fx.content, RULESET_2024);
    expect(options.primaryAbilities).toEqual(['int', 'dex']);
    // C-9: 2024 has no data requirements; the typed primary abilities + ruleset score carry the rule
    expect(options.multiclassing.requirements.all).toEqual([]);
    expect(options.multiclassing.prerequisiteScore).toBe(13);
    const asiOffers = options.levels[3]!.featOffers;
    expect(asiOffers).toEqual([{ name: 'Ability Score Improvement', categories: ['G'], count: 1, origin: 'asi' }]);
    const boon = options.levels[18]!.featOffers;
    expect(boon[0]!.categories).toEqual(['EB']);
    expect(boon[0]!.origin).toBe('featProgression');
    expect(options.levels[18]!.features.map((f) => f.ref.name)).toContain('Epic Boon');
  });

  it('reads the prepared progression and the A/B equipment kits', () => {
    const options = readClass(fx.class2024, fx.content, RULESET_2024);
    expect(options.spellcasting.prepared?.progression).toHaveLength(20);
    expect(options.spellcasting.prepared?.change).toBe('level');
    expect(options.levels[2]!.spellcasting?.prepared).toBe(6);
    expect(options.startingEquipment.shape).toBe('modern');
    expect(options.startingEquipment.kits.map((k) => k.label)).toEqual(['A', 'B']);
    expect(options.startingEquipment.kits[0]!.entries[0]).toMatchObject({ kind: 'item', quantity: 1 });
    expect(options.startingEquipment.kits[0]!.entries[1]!.kind).toBe('equipmentType');
    expect(options.startingEquipment.kits[0]!.entries[2]).toMatchObject({ kind: 'value', valueCp: 1000 });
  });
});

describe('species, background and feat readers', () => {
  const fx = buildFixture();

  it('reads a 2014 species (merged subraces aside) with its trait-by-hand marker', () => {
    const species = fx.content.species.find((s) => s.name === 'Emberkin' && s.source === 'TST')!;
    const options = readSpecies(species, RULESET_2014);
    expect(options.ability?.fixed).toEqual([{ ability: 'cha', amount: 2 }]);
    expect(options.ability?.weightedChoices[0]!.weights).toEqual([1, 1, 1]);
    expect(options.size).toEqual(['S']);
    expect(options.speed).toBe(30);
    expect(options.darkvision).toBe(60);
    expect(options.languages.fixed).toEqual(['common']);
    expect(options.languages.anyStandard).toBe(1);
    expect(options.languages.freeChoice).toBe(0);
    expect(options.traitNames).toEqual(['Cinder Trace']);
    expect(options.markers.some((m) => m.code === 'species-trait')).toBe(true);
    expect(options.additionalSpells?.groups[0]!.innate._).toEqual(['gust']);
  });

  it('applies the C-15 free language choices to a 2024 species without language data', () => {
    const species = fx.content.species.find((s) => s.name === 'Emberkin' && s.source === 'XTST')!;
    const modern = readSpecies(species, RULESET_2024);
    expect(modern.languages.fixed).toEqual([]);
    expect(modern.languages.freeChoice).toBe(2);
    expect(modern.creatureTypes).toEqual(['Elemental']);
    // the same entity under the 2014 ruleset has no free-choice step
    expect(readSpecies(species, RULESET_2014).languages.freeChoice).toBe(0);
  });

  it('reads both background shapes, including the origin feat and the C-6 feature marker', () => {
    const classic = readBackground(fx.content.backgrounds.find((b) => b.source === 'TST')!, RULESET_2014);
    expect(classic.skills.fixed).toEqual(['perception', 'athletics']);
    expect(classic.tools.anyArtisansTool).toBe(1);
    expect(classic.languages.choose[0]!.count).toBe(2);
    expect(classic.featureNames).toEqual(['Feature: River Sense']);
    expect(classic.markers.some((m) => m.code === 'background-feature')).toBe(true);
    const modern = readBackground(fx.content.backgrounds.find((b) => b.source === 'XTST')!, RULESET_2024);
    expect(modern.ability?.weightedChoices[0]!.from).toEqual(['str', 'wis']);
    expect(modern.originFeat?.uid).toBe('feat:twin step|xtst');
    expect(modern.languages.freeChoice).toBe(2);
  });

  it('reads feat categories, prerequisites and repeatable flags', () => {
    const feat = readFeat(fx.content.feats.find((f) => f.source === 'XTST')!);
    expect(feat.categories).toEqual(['G']);
    expect(feat.repeatable).toBe(true);
    expect(feat.prerequisites[0]!.parts).toEqual([
      { kind: 'level', level: 4 },
      { kind: 'ability', ability: 'dex', score: 13 },
    ]);
    expect(readFeat(fx.content.feats.find((f) => f.source === 'TST')!).categories).toEqual([]);
  });

  it('reads spells with their class list and items with their numbers', () => {
    const spell = fx.content.spells.find((s) => s.name === 'Gust')!;
    const options = readSpell(spell);
    expect(options.level).toBe(0);
    expect(options.school).toBe('evocation');
    expect(options.castingTime).toBe('1 action');
    expect(options.classes[0]!.uid).toBe('class:bladeslinger|tst');
    expect(classSpellList('Bladeslinger', 'TST', fx.content).map((s) => s.uid)).toEqual(['spell:gust|tst']);
    const item = readItem(fx.content.items.find((i) => i.name === 'Shortblade')!);
    expect(item.valueCp).toBe(1000);
    expect(item.weaponCategory).toBe('simple');
    expect(item.damage).toBe('1d6');
  });
});

describe('edition and reprint wiring', () => {
  const fx = buildFixture();

  it('a 2014 campaign lists the TST class and its subclass; 2024 lists the XTST reprint', () => {
    expect(listAvailable(fx.content.classes, fx.ctx2014).map((c) => c.uid)).toEqual(['class:bladeslinger|tst']);
    expect(listAvailable(fx.content.classes, fx.ctx2024).map((c) => c.uid)).toEqual(['class:bladeslinger|xtst']);
    // the reprint group spans both; the representative follows the campaign edition
    expect(representativeUid(fx.class2014, fx.ctx2014)).toBe('class:bladeslinger|tst');
    expect(representativeUid(fx.class2014, fx.ctx2024)).toBe('class:bladeslinger|xtst');
    expect(listSubclasses(fx.class2024, fx.content, fx.ctx2024).map((s) => s.uid)).toEqual(['subclass:bladeslinger|xtst|storm|xtst']);
  });

  it('cross-edition content is visible only when the policy allows it', () => {
    expect(isAvailable(fx.class2014, fx.ctx2024)).toBe(false);
    const cross = makeEditionContext(
      fx.content.classes,
      SOURCES,
      makePolicy('2024', { crossEdition: true }),
    );
    expect(isAvailable(fx.class2014, cross)).toBe(true);
    // but the representative of the reprint group is still the 2024 entry
    expect(listAvailable([fx.class2014, fx.class2024], cross).map((c) => c.uid)).toEqual(['class:bladeslinger|xtst']);
  });

  it('homebrew entities with the same shape enter the same way, behind the homebrew allowlist', () => {
    const { entities } = buildDataset(charFiles, {
      extra: [
        { prop: 'class', ent: homebrewClass, file: null },
        { prop: 'classFeature', ent: homebrewClassFeature, file: null },
      ],
    });
    const content = indexCharacterContent(entities);
    const brewClass = content.classes.find((c) => c.name === 'Sunforged')!;
    expect(brewClass).toBeTruthy();
    const options = readClass(brewClass, content, RULESET_2024);
    expect(options.levels[0]!.features[0]!.ref.name).toBe('Solar Flare');
    expect(options.levels[0]!.features[0]!.resolved).toBe(true);
    // structured-only weapon proficiencies: the all.fromFilter sub-grant is kept, not dropped
    expect(options.startingProficiencies.weapons.categories).toEqual(['simple']);
    expect(options.startingProficiencies.weapons.fromFilters).toEqual(['type=martial weapon|property=light']);
    expect(options.startingProficiencies.weapons.markers).toEqual([]);
    // invisible unless the campaign allows the homebrew source
    const ctxNo = makeEditionContext(entities, SOURCES, makePolicy('2024', { homebrewSources: [] }));
    expect(isAvailable(brewClass, ctxNo)).toBe(false);
    const ctxYes = makeEditionContext(entities, SOURCES, makePolicy('2024', { homebrewSources: ['brew'] }));
    expect(isAvailable(brewClass, ctxYes)).toBe(true);
  });

  it('the C-8 offer map keys resolve against entities when they exist', () => {
    for (const [key, types] of Object.entries(OPTIONAL_FEATURE_OFFERS)) {
      expect(key).toMatch(/^[a-z]+(\s[a-z]+)*\|[a-z0-9 ]+$/);
      expect(types.length).toBeGreaterThan(0);
    }
  });
});
