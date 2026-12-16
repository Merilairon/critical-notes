/**
 * Species reader (2014 races and merged race+subrace entities from the dataset builder; 2024 species).
 * The structured fields are typed (ability, size, speed, darkvision, skills, languages, origin feat);
 * trait effects beyond them are the C-5 marker — trait names only, never text.
 */
import type { ResolvedEntity } from '../dataset/build';
import { isStr, key } from './parse';
import { asArray } from '../util/object';
import { marker, type Marker } from './markers';
import { readAbilityGrants, readEntryNames, readLanguages, readSkills, readTools, readWeapons } from './proficiencies';
import { readAdditionalSpells } from './spellcasting';
import type { Ruleset } from '../ruleset/index';
import type { SpeciesOptions } from './types';

/** Reads a race/species entity. `ruleset` decides the C-15 free language choices at the origin step. */
export function readSpecies(entity: ResolvedEntity, ruleset: Ruleset): SpeciesOptions {
  const data = entity.data;
  const markers: Marker[] = [];
  const subraceName = isStr(data._subraceName) ? data._subraceName : null;
  const baseName = isStr(data._baseName) ? data._baseName : null;
  const baseSource = isStr(data._baseSource) ? data._baseSource : null;

  const ability = readAbilityGrants(data.ability);
  if (ability) markers.push(...ability.markers);

  const size = asArray(data.size).filter(isStr);
  if (data.size != null && !size.length) markers.push(marker('unknown-shape', 'size'));
  const speed = typeof data.speed === 'number' && Number.isInteger(data.speed) && data.speed >= 0 ? data.speed : null;
  if (data.speed != null && speed == null) markers.push(marker('unparsed-choice', 'speed'));
  const darkvision = typeof data.darkvision === 'number' && Number.isInteger(data.darkvision) && data.darkvision >= 0 ? data.darkvision : null;
  const creatureTypes = asArray(data.creatureTypes).filter(isStr);

  const skills = readSkills(data.skillProficiencies);
  markers.push(...skills.markers);
  // §3.1: skill, weapon and tool proficiencies are structured fields on both editions' species.
  const tools = readTools(data.toolProficiencies);
  markers.push(...tools.markers);
  const weapons = readWeapons(data.weaponProficiencies, null);
  markers.push(...weapons.markers);
  const languages = readLanguages(data.languageProficiencies, ruleset);
  markers.push(...languages.markers);

  // 2024 origin feat offer: `feats: [{anyFromCategory: {category: ["O"], count: 1}}]` (e.g. Human).
  let originFeat: SpeciesOptions['originFeat'] = null;
  for (const entry of asArray(data.feats)) {
    const obj = entry as Record<string, unknown>;
    const anyFrom = obj && typeof obj === 'object' ? (obj.anyFromCategory as Record<string, unknown> | undefined) : undefined;
    if (!anyFrom || typeof anyFrom !== 'object') {
      markers.push(marker('unparsed-choice', 'feats'));
      continue;
    }
    const categories = asArray(anyFrom.category).filter(isStr);
    const count = typeof anyFrom.count === 'number' && Number.isInteger(anyFrom.count) ? anyFrom.count : 1;
    originFeat = { categories, count };
  }

  const traitNames = readEntryNames(data.entries);
  if (traitNames.length) markers.push(marker('species-trait', null, entity.uid, traitNames.length)); // C-5

  const additionalSpells = data.additionalSpells != null ? readAdditionalSpells(data.additionalSpells) : null;
  if (additionalSpells) markers.push(...additionalSpells.markers);

  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    mergedSubrace: subraceName != null || (baseName != null && data._isBaseRace !== true),
    baseRace: baseName ? { name: baseName, source: baseSource ?? '', uid: `race:${key(baseName)}|${key(baseSource ?? '')}` } : null,
    subraceName,
    ability,
    size,
    speed,
    darkvision,
    creatureTypes,
    skills,
    tools,
    weapons,
    languages,
    originFeat,
    traitNames,
    additionalSpells,
    markers,
  };
}
