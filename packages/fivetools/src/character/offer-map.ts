/**
 * The hand-curated C-8 offer map: which class/subclass feature offers which optional-feature types.
 * The data carries the offer only in feature prose (C-8, docs/design/character-rules.md §14.3); the
 * option entities themselves (`optionalfeature.featureType`) are data. The map is checked against the
 * real data by the C1.2 tests: every mapped type must resolve to at least one optionalfeature entity.
 * 2024 carries the fighting-style offer structurally (`featProgression` category `FS`), so the map is
 * the 2014 path; both are emitted and the campaign policy decides what is visible.
 */
import { asArray } from '../util/object';
import { normalizeKey } from '../util/string';
import { marker } from './markers';
import { isStr, key } from './parse';
import type { OptionalFeatureOffer } from './types';
import type { ResolvedEntity } from '../dataset/build';

/** Map key: `class name|feature name` (lower-cased) → the feature types the feature offers. */
export const OPTIONAL_FEATURE_OFFERS: Readonly<Record<string, readonly string[]>> = {
  'fighter|fighting style': ['FS:F'],
  'paladin|fighting style': ['FS:P'],
  'ranger|fighting style': ['FS:R'],
  'warlock|eldritch invocations': ['EI'],
  'warlock|eldritch invocation': ['EI'],
  'warlock|pact boon': ['PB'],
  'sorcerer|metamagic': ['MM'],
  // Subclass features whose options are optional features (Battle Master maneuvers, Arcane Archer
  // shots, Way of the Four Elements disciplines).
  'fighter|battle master': ['MV:B'],
  'fighter|arcane archer': ['AS'],
  'monk|way of the four elements': ['ED'],
};

const offerKey = (className: unknown, featureName: unknown): string =>
  `${normalizeKey(isStr(className) ? className : '')}|${normalizeKey(isStr(featureName) ? featureName : '')}`;

/**
 * Resolves the offers of one feature: looks the feature up in the map, then collects the loaded
 * `optionalfeature` entities carrying one of the mapped types. A mapped type with no entity becomes
 * an `unknown-shape` marker (the offer stays visible; the pick is by hand).
 */
export function resolveOptionalFeatureOffer(
  className: string,
  featureName: string,
  optionalFeatures: readonly ResolvedEntity[],
  offerMap: Readonly<Record<string, readonly string[]>> = OPTIONAL_FEATURE_OFFERS,
): readonly OptionalFeatureOffer[] {
  const types = offerMap[offerKey(className, featureName)];
  if (!types) return [];
  const options: { name: string; source: string; uid: string }[] = [];
  const missing: string[] = [];
  for (const type of types) {
    const matches = optionalFeatures.filter((entity) => {
      const list = entity.data.featureType;
      return asArray(list).some((t) => isStr(t) && key(t) === type.toLowerCase());
    });
    if (!matches.length) {
      missing.push(type);
      continue;
    }
    for (const entity of matches) options.push({ name: entity.name, source: entity.source, uid: entity.uid });
  }
  const offers: OptionalFeatureOffer[] = [
    {
      featureTypes: types,
      options,
      marker: missing.length ? marker('unknown-shape', `optional features: ${missing.join(', ')}`) : null,
    },
  ];
  return offers;
}
