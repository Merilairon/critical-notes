/**
 * Background reader: skills, tools, languages, the 2024 ability-score choices and origin feat, the
 * starting equipment (both shapes), and the 2014 background feature — its name only; the effect is the
 * C-6 "choose by hand" marker.
 */
import { asArray } from '../util/object';
import type { ResolvedEntity } from '../dataset/build';
import { nameSourceRef } from './parse';
import { marker, type Marker } from './markers';
import { readAbilityGrants, readEntryNames, readLanguages, readSkills, readTools } from './proficiencies';
import { readStartingEquipment } from './equipment';
import type { Ruleset } from '../ruleset/index';
import type { BackgroundOptions } from './types';

/** Reads a background entity. `ruleset` decides the C-15 free language choices at the origin step. */
export function readBackground(entity: ResolvedEntity, ruleset: Ruleset): BackgroundOptions {
  const data = entity.data;
  const markers: Marker[] = [];

  const skills = readSkills(data.skillProficiencies);
  markers.push(...skills.markers);
  const tools = readTools(data.toolProficiencies);
  markers.push(...tools.markers);
  const languages = readLanguages(data.languageProficiencies, ruleset);
  markers.push(...languages.markers);

  const ability = readAbilityGrants(data.ability);
  if (ability) markers.push(...ability.markers);

  // 2024 origin feat: `feats: [{ "<feat name>|<source>": true }]`.
  let originFeat: BackgroundOptions['originFeat'] = null;
  for (const entry of asArray(data.feats)) {
    if (entry == null || typeof entry !== 'object') {
      markers.push(marker('unknown-shape', 'feats'));
      continue;
    }
    for (const [ref, enabled] of Object.entries(entry)) {
      if (enabled !== true) continue;
      const [name, source] = ref.split('|');
      if (!name) {
        markers.push(marker('unparsed-choice', 'feats'));
        continue;
      }
      originFeat = nameSourceRef('feat', name, source ?? 'XPHB');
    }
  }

  const equipment = readStartingEquipment(data);
  markers.push(...equipment.markers);

  // The 2014 background feature: first named top-level entry (its effect is not modeled — C-6).
  const featureNames = readEntryNames(data.entries).filter((name) => /feature/i.test(name));
  if (featureNames.length) markers.push(marker('background-feature', featureNames.join(', '), entity.uid));

  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    skills,
    tools,
    languages,
    ability,
    originFeat,
    equipment,
    featureNames,
    markers,
  };
}