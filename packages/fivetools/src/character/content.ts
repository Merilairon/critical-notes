/**
 * The content index the readers consume: resolved dataset entities grouped by kind, plus the edition
 * context (campaign policy + source registry + reprint groups) that decides availability and
 * representative entries. Pure — the callers hand in already-loaded entities, wherever they came
 * from (official clone, homebrew imports, or both; the readers do not care).
 */
import { asArray } from '../util/object';
import type { ResolvedEntity } from '../dataset/build';
import { entityEdition, type SourceInfo } from '../edition/sources';
import { isEntityVisible, type CampaignPolicy } from '../edition/policy';
import { buildReprintGroups, reprintEdges, pickRepresentative, type ReprintInfo } from '../edition/reprints';
import { normalizeKey } from '../util/string';
import { key } from './parse';
import { readCasterProgression } from './spellcasting';
import type { AdditionalSpells } from './types';

/** Entities grouped for the character readers (classes, features, spells, items, …). */
export interface CharacterContent {
  readonly classes: readonly ResolvedEntity[];
  readonly classFeatures: ReadonlyMap<string, ResolvedEntity>;
  readonly subclasses: readonly ResolvedEntity[];
  readonly subclassFeatures: ReadonlyMap<string, ResolvedEntity>;
  readonly optionalFeatures: readonly ResolvedEntity[];
  readonly feats: readonly ResolvedEntity[];
  readonly spells: readonly ResolvedEntity[];
  readonly items: readonly ResolvedEntity[];
  readonly species: readonly ResolvedEntity[];
  readonly backgrounds: readonly ResolvedEntity[];
  readonly languages: readonly ResolvedEntity[];
  readonly skills: readonly ResolvedEntity[];
  readonly masteries: readonly ResolvedEntity[];
}

/** Groups resolved entities for the readers. Duplicate uids keep the first entity (as the builder does). */
export function indexCharacterContent(entities: Iterable<ResolvedEntity>): CharacterContent {
  const byKind = new Map<string, ResolvedEntity[]>();
  const maps = {
    classFeatures: new Map<string, ResolvedEntity>(),
    subclassFeatures: new Map<string, ResolvedEntity>(),
  };
  for (const entity of entities) {
    const list = byKind.get(entity.kind) ?? [];
    list.push(entity);
    byKind.set(entity.kind, list);
  }
  const firstOf = (kind: string): ResolvedEntity[] => byKind.get(kind) ?? [];
  const index = (kind: string, map: Map<string, ResolvedEntity>): Map<string, ResolvedEntity> => {
    for (const entity of firstOf(kind)) if (!map.has(entity.uid)) map.set(entity.uid, entity);
    return map;
  };
  return {
    classes: firstOf('class'),
    classFeatures: index('classFeature', maps.classFeatures),
    subclasses: firstOf('subclass'),
    subclassFeatures: index('subclassFeature', maps.subclassFeatures),
    optionalFeatures: firstOf('optionalfeature'),
    feats: firstOf('feat'),
    spells: firstOf('spell'),
    items: firstOf('item'),
    species: firstOf('race'),
    backgrounds: firstOf('background'),
    languages: firstOf('language'),
    skills: firstOf('skill'),
    masteries: firstOf('itemMastery'),
  };
}

/** Campaign visibility: policy + sources + reprint groups, precomputed over a set of entities. */
export interface EditionContext {
  readonly policy: CampaignPolicy;
  readonly sources: ReadonlyMap<string, SourceInfo>;
  readonly groups: ReprintInfo;
  /** Entities that joined an edition context, by uid. */
  readonly byUid: ReadonlyMap<string, ResolvedEntity>;
  /** uid → the entity's edition as the campaign sees it. */
  readonly editions: ReadonlyMap<string, ReturnType<typeof entityEdition>>;
}

/** Builds the edition context for a set of entities (the campaign's window over the dataset). */
export function makeEditionContext(
  entities: readonly ResolvedEntity[],
  sources: ReadonlyMap<string, SourceInfo>,
  policy: CampaignPolicy,
): EditionContext {
  const byUid = new Map<string, ResolvedEntity>();
  const editions = new Map<string, ReturnType<typeof entityEdition>>();
  for (const entity of entities) {
    if (!byUid.has(entity.uid)) byUid.set(entity.uid, entity);
    const source = sources.get(normalizeKey(entity.source));
    editions.set(entity.uid, entityEdition(entity.data, source?.edition ?? 'classic'));
  }
  const edges = reprintEdges(entities.map((entity) => ({ uid: entity.uid, kind: entity.kind, data: entity.data })));
  const groups = buildReprintGroups(edges, new Set(entities.map((entity) => entity.uid)));
  return { policy, sources, groups, byUid, editions };
}

/** Whether the campaign may use the entity at all (edition, source toggles, homebrew allowlist). */
export function isAvailable(entity: ResolvedEntity, ctx: EditionContext): boolean {
  const edition = ctx.editions.get(entity.uid) ?? 'classic';
  return isEntityVisible({ source: entity.source, edition }, ctx.policy, ctx.sources);
}

/** The member of the entity's reprint group the campaign lists (its own uid when it is the one). */
export function representativeUid(entity: ResolvedEntity, ctx: EditionContext): string {
  const group = ctx.groups.groupOf.get(entity.uid);
  if (!group) return entity.uid;
  const members = [...ctx.groups.groupOf.entries()]
    .filter(([, g]) => g === group)
    .map(([uid]) => uid)
    .map((uid) => ctx.byUid.get(uid))
    .filter((e): e is ResolvedEntity => e != null && isAvailable(e, ctx))
    .map((e) => ({ uid: e.uid, edition: ctx.editions.get(e.uid) ?? 'classic', generation: ctx.groups.generation.get(e.uid) ?? 0 }));
  return pickRepresentative(members, ctx.policy) ?? entity.uid;
}

/** Available entities reduced to one member per reprint group (what a list shows). */
export function listAvailable(entities: readonly ResolvedEntity[], ctx: EditionContext): readonly ResolvedEntity[] {
  const out: ResolvedEntity[] = [];
  const seen = new Set<string>();
  for (const entity of entities) {
    if (!isAvailable(entity, ctx)) continue;
    const rep = representativeUid(entity, ctx);
    if (rep !== entity.uid || seen.has(rep)) continue;
    seen.add(rep);
    out.push(entity);
  }
  return out;
}

/**
 * Species entities offered as build options: merged race+subrace entities and plain species.
 * `_versions` variants stay reachable but are not separate build options; a base race with named
 * subraces (e.g. Dwarf) is narrowed to its merged subrace entities by the builder's species step,
 * while races without subraces of their own (e.g. Human) stay selectable as-is.
 */
export function selectableSpecies(content: CharacterContent): readonly ResolvedEntity[] {
  return content.species.filter((e) => e.data._versionBase_isVersion !== true);
}

/** The subclasses a class offers: `className`/`classSource` match, campaign-visible, one per reprint group. */
export function listSubclasses(classEntity: ResolvedEntity, content: CharacterContent, ctx: EditionContext): readonly ResolvedEntity[] {
  const className = key(classEntity.data.className ?? classEntity.name);
  const classSource = key(classEntity.data.classSource ?? classEntity.source);
  const matching = content.subclasses.filter((s) => key(s.data.className) === className && key(s.data.classSource) === classSource);
  return listAvailable(matching, ctx);
}

/**
 * The spells a class may choose: spells whose `_classes` (from spells/sources.json, attached by the
 * dataset builder) name the class. The campaign policy narrows the result (callers pass `listAvailable`).
 */
export function classSpellList(className: string, classSource: string, content: CharacterContent): readonly ResolvedEntity[] {
  const name = key(className);
  const source = key(classSource);
  return content.spells.filter((spell) =>
    asArray(spell.data._classes).some((c) => {
      const obj = c as Record<string, unknown>;
      return obj != null && typeof obj === 'object' && key(obj.name) === name && key(obj.source) === source;
    }),
  );
}

/** Convenience: the `additionalSpells` block of an entity, or null (shared by class/subclass/species/feat readers). */
export function entityAdditionalSpells(entity: ResolvedEntity, read: (v: unknown) => AdditionalSpells | null): AdditionalSpells | null {
  return read(entity.data.additionalSpells);
}

/** The engine caster progression of a class entity (used by the multiclass slot math). */
export function classCasterProgression(entity: ResolvedEntity): ReturnType<typeof readCasterProgression> {
  return readCasterProgression(entity.data.casterProgression);
}
