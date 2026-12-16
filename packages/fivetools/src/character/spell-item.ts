/**
 * Spell and item readers: the numbers a sheet needs (spell level, school, casting time, components,
 * class lists; item value, weight, AC, damage, properties and the 2024 weapon masteries).
 */
import type { ResolvedEntity } from '../dataset/build';
import { asObject, int, isStr, key, tagText } from './parse';
import { asArray } from '../util/object';
import { marker, type Marker } from './markers';
import { schoolName } from './spellcasting';
import type { ItemOptions, SpellOptions, UidRef } from './types';

/** Reads a spell entity (casting time and range keep the data's short form; no rules text stored). */
export function readSpell(entity: ResolvedEntity): SpellOptions {
  const data = entity.data;
  const markers: Marker[] = [];
  const level = int(data.level);
  if (data.level != null && level == null) markers.push(marker('unknown-shape', 'level'));
  const componentsRaw = asObject(data.components) ?? {};
  const components = {
    verbal: componentsRaw.v === true,
    somatic: componentsRaw.s === true,
    material: componentsRaw.m != null,
  };
  const firstTime = asArray(data.time)[0];
  const timeObj = asObject(firstTime);
  const castingTime =
  timeObj && timeObj.number != null && isStr(timeObj.unit) ? `${String(timeObj.number)} ${timeObj.unit}` : null;
  const rangeObj = asObject(data.range);
  const range =
    rangeObj && isStr(rangeObj.type)
      ? rangeObj.amount != null
        ? `${String(rangeObj.amount)} ${rangeObj.type}`
        : rangeObj.type
      : null;
  const durationObj = asObject(asArray(data.duration)[0]);
  const duration = durationObj && isStr(durationObj.type) ? durationObj.type : null;
  const classes: UidRef[] = [];
  for (const c of asArray(data._classes)) {
    const obj = asObject(c);
    if (!obj || !isStr(obj.name)) continue;
    classes.push({ name: obj.name, source: isStr(obj.source) ? obj.source : '', uid: `class:${key(obj.name)}|${key(isStr(obj.source) ? obj.source : '')}` });
  }
  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    level,
    school: schoolName(data.school),
    castingTime,
    range,
    components,
    duration,
    ritual: data.ritual === true,
    concentration: durationObj?.concentration === true,
    classes,
    markers,
  };
}

/** Reads an item entity (base items, magic items, generic variants — whatever the dataset resolved). */
export function readItem(entity: ResolvedEntity): ItemOptions {
  const data = entity.data;
  const markers: Marker[] = [];
  const valueCp = int(data.value);
  if (data.value != null && valueCp == null) markers.push(marker('unknown-shape', 'value'));
  const weight = typeof data.weight === 'number' && Number.isFinite(data.weight) ? data.weight : null;
  const ac = int(data.ac);
  const damage = isStr(data.dmg1) ? (tagText(data.dmg1) ?? data.dmg1) : null;
  const damageTypeCode = isStr(data.dmgType) ? data.dmgType : null;
  const typeCode = isStr(data.type) ? (data.type.split('|')[0] ?? data.type) : null;
  const properties = asArray(data.property).filter(isStr);
  const mastery: UidRef[] = [];
  for (const ref of asArray(data.mastery)) {
    if (!isStr(ref)) {
      markers.push(marker('unknown-shape', 'mastery'));
      continue;
    }
    const [name, source] = ref.split('|');
    if (!name) {
      markers.push(marker('unknown-shape', 'mastery'));
      continue;
    }
    mastery.push({ name, source: source ?? '', uid: `itemMastery:${key(name)}|${key(source ?? '')}` });
  }
  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    valueCp,
    weight,
    ac,
    damage,
    damageTypeCode,
    weaponCategory: isStr(data.weaponCategory) ? data.weaponCategory : null,
    typeCode,
    properties,
    mastery,
    markers,
  };
}