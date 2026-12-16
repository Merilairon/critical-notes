/**
 * The subclass reader: `subclassFeatures` refs per level and the subclass's always-prepared/known
 * spell lists. Total over arbitrary input; unresolved refs and malformed shapes are markers.
 */
import type { ResolvedEntity } from '../dataset/build';
import { parseEntityTag } from '../tags/registry';
import { splitTagArgs } from '../tags/tokenize';
import { isStr } from './parse';
import { marker, type Marker } from './markers';
import { readAdditionalSpells } from './spellcasting';
import type { CharacterContent } from './content';
import type { SubclassFeatureRefInfo, SubclassOptions } from './types';

function readSubclassRef(ref: string, content: CharacterContent, markers: Marker[]): SubclassFeatureRefInfo | null {
  const parsed = parseEntityTag('subclassFeature', splitTagArgs(ref));
  if (!parsed) {
    markers.push(marker('unknown-shape', ref));
    return null;
  }
  const parts = parsed.identity.split('|');
  const level = Number(parts[5]);
  if (!Number.isInteger(level) || level < 1 || level > 20) {
    markers.push(marker('unknown-shape', ref));
    return null;
  }
  const info: SubclassFeatureRefInfo = {
    name: parsed.name,
    level,
    source: parts[6] ?? '',
    uid: `${parsed.kind}:${parsed.identity}`,
    resolved: content.subclassFeatures.has(`${parsed.kind}:${parsed.identity}`),
  };
  if (!info.resolved) markers.push(marker('unresolved-ref', info.name, info.uid));
  return info;
}

/** Reads a subclass entity (its features ordered by level, then its `additionalSpells` grants). */
export function readSubclass(entity: ResolvedEntity, content: CharacterContent): SubclassOptions {
  const data = entity.data;
  const markers: Marker[] = [];
  const features: SubclassFeatureRefInfo[] = [];
  if (Array.isArray(data.subclassFeatures)) {
    for (const ref of data.subclassFeatures) {
      if (!isStr(ref)) {
        markers.push(marker('unknown-shape', 'subclassFeatures'));
        continue;
      }
      const info = readSubclassRef(ref, content, markers);
      if (info) features.push(info);
    }
  } else if (data.subclassFeatures != null) {
    markers.push(marker('unknown-shape', 'subclassFeatures'));
  }
  features.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const additionalSpells = data.additionalSpells != null ? readAdditionalSpells(data.additionalSpells) : null;
  if (additionalSpells) markers.push(...additionalSpells.markers);
  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    className: isStr(data.className) ? data.className : '',
    classSource: isStr(data.classSource) ? data.classSource : '',
    shortName: isStr(data.shortName) ? data.shortName : entity.name,
    features,
    additionalSpells,
    markers,
  };
}