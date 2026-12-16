/**
 * The builder's content assembly (task C3.2; docs/design/character-builder-ui.md §1): the SAME pure
 * engine (`@cn/fivetools`) that validates on the server runs in the browser, fed a `CharacterContent`
 * built from what the browser may know — the options route's identifiers (C2.2: uid, name, source,
 * edition; never rule text) as stub entities, the engine-side skill list, and the FULL entities of the
 * choices the user has made so far, fetched through the reference API under the campaign's policy.
 *
 * The consequence, by design (D7's grammar): a chosen-but-not-yet-fetched entity is a stub whose reader
 * yields markers, never guesses — the rule-check panel shows them as honest "not checked" entries, and
 * the server re-validates with the real content at save. Nothing here reads files or guesses rules.
 */
import {
  indexCharacterContent,
  type CharacterContent,
  type EquipmentEntry,
  type ResolvedEntity,
  type StartingEquipment,
} from '@cn/fivetools';
import { SKILL_TO_ABILITY } from '@cn/fivetools';
import type { OptionsDto } from './sheet-view';

export type { EquipmentEntry } from '@cn/fivetools';

/** One row of the reference kinds list (uid, name, and the summary the index carries). */
export interface RefListItem {
  uid: string;
  name: string;
  summary: Record<string, unknown> | null;
}

/** The full entity DTO the reference API returns (the parts the builder consumes). */
export interface RefEntityDto {
  uid: string;
  kind: string;
  name: string;
  source: string;
  data: Record<string, unknown>;
  /** Present for classes/subclasses: the resolved feature (and subclass) entities, by uid. */
  related?: Record<string, { uid: string; kind: string; name: string; source: string; data: Record<string, unknown> }> | null;
}

/** A minimal resolved entity: the readers are total, so `data: {}` is a legal "identifiers only" stub. */
export function stubEntity(kind: string, uid: string, name: string, source: string, data: Record<string, unknown> = {}): ResolvedEntity {
  return { kind, prop: kind, identity: uid.includes(':') ? uid.slice(uid.indexOf(':') + 1) : uid, uid, name, source, data, raw: {}, file: null } as unknown as ResolvedEntity;
}

/** The reference DTO as a resolved entity (its `related` entities are folded in by `mergeFetched`). */
export function entityOf(dto: RefEntityDto): ResolvedEntity {
  return stubEntity(dto.kind, dto.uid, dto.name, dto.source, dto.data);
}

/** The 18 skills of the engine-side C-13 list, as entities whose `ability` the skill totals read. */
export function skillEntities(): ResolvedEntity[] {
  return Object.entries(SKILL_TO_ABILITY).map(([name, ability]) => stubEntity('skill', `skill:${name.toLowerCase()}`, name, '', { ability }));
}

/** The skill names the pickers offer (the engine-side list, lower-cased as the build stores them). */
export const SKILL_NAMES: readonly string[] = Object.keys(SKILL_TO_ABILITY);

/** Everything the builder has fetched so far, keyed by uid (full entities) plus the kinds lists. */
export interface FetchedContent {
  /** Full entities of the chosen class/species/background/subclass (and anything else fetched by uid). */
  readonly byUid: ReadonlyMap<string, RefEntityDto>;
  /** The class features and subclasses that arrived inside a class dto's `related`, by uid. */
  readonly related: ReadonlyMap<string, RefEntityDto>;
  /** optionalfeature entities with their `featureType` (the C-8 offer lists resolve against these). */
  readonly optionalFeatures: readonly ResolvedEntity[];
  /** feat entities with their 2024 `category` (the origin/FS offers filter on it). */
  readonly feats: readonly { uid: string; name: string; categories: string[] }[];
  /** The language names the pickers offer (the reference kinds list, policy-filtered). */
  readonly languages: readonly string[];
}

export const EMPTY_FETCHED: FetchedContent = { byUid: new Map(), related: new Map(), optionalFeatures: [], feats: [], languages: [] };

const OPTION_KINDS: readonly (keyof OptionsDto)[] = ['classes', 'species', 'backgrounds', 'feats', 'spells', 'optionalFeatures', 'conditions'];
const OPTION_ENTITY_KIND: Record<string, string> = {
  classes: 'class',
  species: 'race',
  backgrounds: 'background',
  feats: 'feat',
  spells: 'spell',
  optionalFeatures: 'optionalfeature',
  conditions: 'condition',
};

/**
 * Assembles the browser's `CharacterContent`: the options' identifiers as stubs (so every offered uid
 * resolves — an unknown uid is a technical error, and the builder only offers known uids), the fetched
 * full entities over their stubs, the engine-side skills, the fetched optional features and feats, the
 * language names, and item stubs for the equipment the chosen class offers (an equipment uid the content
 * does not know would be a false technical error; a stub keeps it honest — the AC it cannot compute is
 * the server's to derive at save).
 */
export function assembleContent(options: OptionsDto | null, fetched: FetchedContent, items: readonly { uid: string; name: string }[]): CharacterContent {
  const entities: ResolvedEntity[] = [];
  const seen = new Set<string>();
  const push = (entity: ResolvedEntity): void => {
    if (seen.has(entity.uid)) return;
    seen.add(entity.uid);
    entities.push(entity);
  };
  // The fetched full entities FIRST: they carry the data the readers need, so a chosen uid must never
  // be shadowed by its own identifiers-only stub from the options list. The options stubs fill the gaps.
  for (const dto of fetched.byUid.values()) push(stubEntity(dto.kind, dto.uid, dto.name, dto.source, dto.data));
  for (const dto of fetched.related.values()) push(stubEntity(dto.kind, dto.uid, dto.name, dto.source, dto.data));
  for (const entity of fetched.optionalFeatures) push(entity);
  for (const feat of fetched.feats) push(stubEntity('feat', feat.uid, feat.name, '', { category: feat.categories.length === 1 ? feat.categories[0] : feat.categories }));
  if (options) {
    for (const key of OPTION_KINDS) {
      for (const option of (options[key] as { uid: string; name: string; source: string }[] | undefined) ?? []) {
        if (option?.uid) push(stubEntity(OPTION_ENTITY_KIND[key]!, option.uid, option.name, option.source));
      }
    }
  }
  for (const name of fetched.languages) push(stubEntity('language', `language:${name.toLowerCase()}`, name, ''));
  for (const entity of skillEntities()) push(entity);
  for (const entry of items) push(stubEntity('item', entry.uid, entry.name, ''));
  return indexCharacterContent(entities);
}

/**
 * The item uids the class/background starting equipment offers (so they resolve in the local check — an
 * equipment uid the content does not know would be a false technical error). Derived from the fetched
 * entities alone: the content must not depend on the build (the build's own feats read the content).
 */
export function startingEquipmentItems(equipments: readonly (StartingEquipment | null)[]): { uid: string; name: string }[] {
  const out: { uid: string; name: string }[] = [];
  const seen = new Set<string>();
  const collect = (entries: readonly EquipmentEntry[]): void => {
    for (const entry of entries) {
      const built = equipmentBuildEntry(entry);
      if (built?.uid && !seen.has(built.uid)) {
        seen.add(built.uid);
        out.push({ uid: built.uid, name: built.name ?? built.uid });
      }
    }
  };
  for (const equipment of equipments) {
    if (!equipment) continue;
    for (const line of equipment.lines) {
      collect(line.fixed);
      for (const entries of Object.values(line.options)) collect(entries);
    }
    for (const kit of equipment.kits) collect(kit.entries);
  }
  return out;
}

/**
 * The labels of starting-equipment entries — names and numbers only, never rules text. `equipmentType`
 * values are 5etools type codes (`weapon|simple weapons` is split on the filter pipe by the reader, so
 * the raw type is data, not prose); values print as gold pieces.
 */
export function equipmentEntryLabel(entry: EquipmentEntry): string {
  switch (entry.kind) {
    case 'item':
      return `${entry.item.name}${entry.quantity > 1 ? ` ×${entry.quantity}` : ''}`;
    case 'equipmentType':
      return entry.type;
    case 'value':
      return `${Math.round(entry.valueCp / 100)} gp`;
    case 'special':
      return entry.text;
  }
}

/** The build's equipment entry for a starting-equipment entry (items by uid, specials as free text — C-11). */
export function equipmentBuildEntry(entry: EquipmentEntry): { uid?: string; name?: string; count?: number } | null {
  switch (entry.kind) {
    case 'item':
      return { uid: entry.item.uid, name: entry.item.name, count: entry.quantity };
    case 'equipmentType':
      return { name: entry.type };
    case 'value':
      return null;
    case 'special':
      return { name: entry.text };
  }
}
