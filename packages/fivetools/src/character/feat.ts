/**
 * Feat reader: 2024 categories (O/G/EB/FS), prerequisites, ability bonuses, repeatable and feat spells.
 * The `prerequisite` array's entries are alternatives (any one may satisfy); within an entry the parts
 * are cumulative. Unknown prerequisite shapes are typed as `unparsed` markers, never dropped silently.
 */
import type { ResolvedEntity } from '../dataset/build';
import { asObject, int, isStr, key } from './parse';
import { asArray } from '../util/object';
import { marker, type Marker } from './markers';
import { readAbilityGrants } from './proficiencies';
import { readAdditionalSpells } from './spellcasting';
import type { FeatAlternative, FeatOptions, FeatPrerequisite } from './types';

function readPrerequisiteEntry(entry: unknown, markers: Marker[]): FeatAlternative | null {
  const obj = asObject(entry);
  if (!obj) {
    markers.push(marker('unknown-shape', 'prerequisite'));
    return null;
  }
  const parts: FeatPrerequisite[] = [];
  const level = int(obj.level);
  if (level != null) parts.push({ kind: 'level', level });
  for (const abilityObj of asArray(obj.ability)) {
    const ability = asObject(abilityObj);
    if (!ability) {
      markers.push(marker('unknown-shape', 'prerequisite ability'));
      continue;
    }
    for (const [abilityCode, score] of Object.entries(ability)) {
      const s = int(score);
      if (s != null) parts.push({ kind: 'ability', ability: key(abilityCode), score: s });
      else markers.push(marker('unparsed-choice', `prerequisite ability: ${abilityCode}`));
    }
  }
  const features = asArray(obj.feature).filter(isStr);
  if (features.length) parts.push({ kind: 'feature', names: features });
  const rest = Object.keys(obj).filter((k) => k !== 'level' && k !== 'ability' && k !== 'feature');
  if (rest.length) parts.push({ kind: 'unparsed', marker: marker('unparsed-choice', `prerequisite: ${rest.join(', ')}`) });
  return parts.length ? { parts } : null;
}

/** Reads a feat entity. */
export function readFeat(entity: ResolvedEntity): FeatOptions {
  const data = entity.data;
  const markers: Marker[] = [];
  const categories = asArray(data.category).filter(isStr);
  const prerequisites: FeatAlternative[] = [];
  for (const entry of asArray(data.prerequisite)) {
    const alt = readPrerequisiteEntry(entry, markers);
    if (alt) prerequisites.push(alt);
  }
  const ability = readAbilityGrants(data.ability);
  if (ability) markers.push(...ability.markers);
  const additionalSpells = data.additionalSpells != null ? readAdditionalSpells(data.additionalSpells) : null;
  if (additionalSpells) markers.push(...additionalSpells.markers);
  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    categories,
    prerequisites,
    ability,
    repeatable: data.repeatable === true,
    additionalSpells,
    markers,
  };
}
