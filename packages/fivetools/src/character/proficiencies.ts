/**
 * Proficiency, language and ability-score readers. All shapes are parsed from the data (2014 strings
 * with `{@item}` tags, 2024 structured objects); anything unparsable becomes an `unparsed-choice`
 * marker. The "any"/"anyStandard" counts are passed through untouched: the lists themselves are
 * engine-side (C-13). The 2024 rules' two free language choices (C-15) are a typed free-choice count,
 * not a by-hand warning.
 */
import { asArray } from '../util/object';
import type { Ruleset } from '../ruleset/index';
import type { AbilityGrants, ArmorGrants, LanguageChoice, ListChoice, MulticlassRequirements, ProficiencyGrants, ToolGrants, WeaponGrants } from './types';
import { marker, type Marker } from './markers';
import { asObject, entryNames, int, isStr, key, nameSourceRef, num, tagRefs } from './parse';
import type { CreationStepId } from '../ruleset/character';

/** C-15: the 2024 rules grant two free language choices at the origin step; no structured field carries it. */
export const LANGUAGE_FREE_CHOICE_COUNT = 2;

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const ARMOR_KEYS: Record<string, 'light' | 'medium' | 'heavy' | 'shields'> = {
  light: 'light',
  medium: 'medium',
  heavy: 'heavy',
  shield: 'shields',
  shields: 'shields',
};
const WEAPON_CATEGORIES = new Set(['simple', 'martial']);

/** `choose: {from, count}` entries; anything else in the object is collected as a marker. */
function readChoices(obj: Record<string, unknown>, markers: Marker[], label: string): ListChoice[] {
  const choose = asObject(obj.choose);
  if (!choose) return [];
  const from = asArray(choose.from).filter(isStr).map(key);
  if (!from.length) {
    markers.push(marker('unparsed-choice', `${label}: choose without a list`));
    return [];
  }
  return [{ from, count: int(choose.count) ?? int(choose.amount) ?? 1 }];
}

/** skillProficiencies entries: fixed skills, `any: N`, `choose` lists. */
export function readSkills(value: unknown): ProficiencyGrants['skills'] {
  const fixed: string[] = [];
  let any = 0;
  const choose: ListChoice[] = [];
  const markers: Marker[] = [];
  for (const entry of asArray(value)) {
    const obj = asObject(entry);
    if (!obj) {
      markers.push(marker('unknown-shape', 'skills'));
      continue;
    }
    let known = false;
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'any') {
        if (int(v) != null) any += int(v)!;
        else markers.push(marker('unparsed-choice', 'skills any'));
        known = true;
      } else if (k === 'choose') {
        continue;
      } else if (v === true && k !== 'choose') {
        fixed.push(key(k));
        known = true;
      }
    }
    choose.push(...readChoices(obj, markers, 'skills'));
    if (!known && !obj.choose) markers.push(marker('unparsed-choice', `skills: ${Object.keys(obj).join(', ')}`));
  }
  return { fixed, any, choose, markers };
}

/**
 * languageProficiencies entries: fixed languages, `anyStandard: N`, `choose` lists, `other` (a free
 * pick the data names but does not list — by hand). When the entity carries no languages and the
 * ruleset has a `languages` creation step, the 2024 free choices apply (C-15).
 */
export function readLanguages(value: unknown, ruleset: Ruleset): LanguageChoice {
  const fixed: string[] = [];
  let anyStandard = 0;
  const choose: ListChoice[] = [];
  const markers: Marker[] = [];
  const entries = asArray(value);
  for (const entry of entries) {
    const obj = asObject(entry);
    if (!obj) {
      markers.push(marker('unknown-shape', 'languages'));
      continue;
    }
    let known = false;
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'anyStandard') {
        if (int(v) != null) anyStandard += int(v)!;
        else markers.push(marker('unparsed-choice', 'languages anyStandard'));
        known = true;
      } else if (k === 'choose') {
        continue;
      } else if (k === 'other') {
        if (v === true) markers.push(marker('unparsed-choice', 'languages: other'));
        known = true;
      } else if (v === true) {
        fixed.push(key(k));
        known = true;
      }
    }
    choose.push(...readChoices(obj, markers, 'languages'));
    if (!known && !obj.choose) markers.push(marker('unparsed-choice', `languages: ${Object.keys(obj).join(', ')}`));
  }
  const hasLanguageStep = (ruleset.character.creationSteps as readonly CreationStepId[]).includes('languages');
  const freeChoice = entries.length === 0 && hasLanguageStep ? LANGUAGE_FREE_CHOICE_COUNT : 0;
  return { fixed, anyStandard, freeChoice, choose, markers };
}

/** toolProficiencies entries: fixed tool names and the `anyArtisansTool`/`anyGamingSet`/`anyMusicalInstrument` counts. */
export function readTools(value: unknown): ToolGrants {
  const items: string[] = [];
  let anyArtisansTool = 0;
  let anyGamingSet = 0;
  let anyMusicalInstrument = 0;
  const choose: ListChoice[] = [];
  const markers: Marker[] = [];
  for (const entry of asArray(value)) {
    const obj = asObject(entry);
    if (!obj) {
      markers.push(marker('unknown-shape', 'tools'));
      continue;
    }
    let known = false;
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'choose') continue;
      if (v === true && k !== 'anyArtisansTool' && k !== 'anyGamingSet' && k !== 'anyMusicalInstrument') {
        items.push(key(k));
        known = true;
      } else if (int(v) != null) {
        if (k === 'anyArtisansTool') anyArtisansTool += int(v)!;
        else if (k === 'anyGamingSet') anyGamingSet += int(v)!;
        else if (k === 'anyMusicalInstrument') anyMusicalInstrument += int(v)!;
        else continue;
        known = true;
      }
    }
    choose.push(...readChoices(obj, markers, 'tools'));
    if (!known && !obj.choose) markers.push(marker('unparsed-choice', `tools: ${Object.keys(obj).join(', ')}`));
  }
  return { items, anyArtisansTool, anyGamingSet, anyMusicalInstrument, choose, markers };
}

/** Armor: the 2024 `armorProficiencies` objects when present, else the 2014 `armor` strings. */
export function readArmor(structured: unknown, strings: unknown): ArmorGrants {
  const markers: Marker[] = [];
  const grants = { light: false, medium: false, heavy: false, shields: false };
  const entries = asArray(structured).length ? asArray(structured) : asArray(strings);
  for (const entry of entries) {
    const obj = asObject(entry);
    if (obj) {
      let known = false;
      for (const [k, v] of Object.entries(obj)) {
        const slot = ARMOR_KEYS[key(k)];
        if (slot && v === true) {
          grants[slot] = true;
          known = true;
        }
      }
      if (!known) markers.push(marker('unparsed-choice', `armor: ${Object.keys(obj).join(', ')}`));
      continue;
    }
    const s = isStr(entry) ? key(entry) : null;
    const slot = s ? ARMOR_KEYS[s] : undefined;
    if (slot) grants[slot] = true;
    else markers.push(marker('unparsed-choice', isStr(entry) ? `armor: ${entry}` : 'armor'));
  }
  return { ...grants, markers };
}

/**
 * Weapons: category strings plus individual weapon items. The 2014 shape is a string list
 * (`simple`, `martial`, `{@item longsword|phb}`); the 2024 shape adds structured objects and
 * `weaponProficiencies` (whose `all.fromFilter` sub-grant passes through as a raw item filter).
 * Item tags become item refs (resolved against the loaded items by the engine).
 */
export function readWeapons(structured: unknown, strings: unknown): WeaponGrants {
  const categories: ('simple' | 'martial')[] = [];
  const items: { name: string; source: string; uid: string }[] = [];
  const fromFilters: string[] = [];
  const markers: Marker[] = [];
  const seenItems = new Set<string>();
  for (const entry of [...asArray(structured), ...asArray(strings)]) {
    const obj = asObject(entry);
    if (obj) {
      let known = false;
      for (const [k, v] of Object.entries(obj)) {
        if (k === 'all') {
          // 2024 structured sub-grant: every weapon matching a list or an item filter
          const all = asObject(v);
          if (all && asArray(all.from).length) {
            for (const name of asArray(all.from).filter(isStr)) {
              const ref = nameSourceRef('item', name, 'PHB');
              if (!seenItems.has(ref.uid)) {
                seenItems.add(ref.uid);
                items.push(ref);
              }
            }
            known = true;
          } else if (all && isStr(all.fromFilter)) {
            fromFilters.push(all.fromFilter);
            known = true;
          } else {
            markers.push(marker('unparsed-choice', 'weapons: all'));
            known = true;
          }
          continue;
        }
        if (v !== true) continue;
        const kk = key(k);
        if (WEAPON_CATEGORIES.has(kk)) {
          if (!categories.includes(kk as 'simple' | 'martial')) categories.push(kk as 'simple' | 'martial');
          known = true;
        } else {
          const ref = nameSourceRef('item', k, 'PHB');
          if (!seenItems.has(ref.uid)) {
            seenItems.add(ref.uid);
            items.push(ref);
          }
          known = true;
        }
      }
      if (!known) markers.push(marker('unparsed-choice', `weapons: ${Object.keys(obj).join(', ')}`));
      continue;
    }
    if (!isStr(entry)) {
      markers.push(marker('unknown-shape', 'weapons'));
      continue;
    }
    const text = entry.trim();
    const refs = tagRefs(text, 'item');
    if (refs.length) {
      for (const ref of refs) {
        if (!seenItems.has(ref.uid)) {
          seenItems.add(ref.uid);
          items.push(ref);
        }
      }
      continue;
    }
    const kk = key(text);
    if (WEAPON_CATEGORIES.has(kk)) {
      if (!categories.includes(kk as 'simple' | 'martial')) categories.push(kk as 'simple' | 'martial');
    } else {
      markers.push(marker('unparsed-choice', `weapons: ${text}`));
    }
  }
  return { categories, items, fromFilters, markers };
}

/** Saving-throw proficiency from the class `proficiency` array (ability codes). */
export function readSaves(value: unknown): readonly string[] {
  return asArray(value)
    .map((v) => (isStr(v) ? key(v) : null))
    .filter((v): v is string => v != null && (ABILITIES as readonly string[]).includes(v));
}

/** Starting proficiencies of a class (skills, weapons, armor, tools; saves come from `proficiency`). */
export function readStartingProficiencies(data: Record<string, unknown>): ProficiencyGrants {
  const sp = asObject(data.startingProficiencies) ?? {};
  const skills = readSkills(sp.skills);
  const tools = readTools(asArray(sp.toolProficiencies).length ? sp.toolProficiencies : sp.tools);
  const armor = readArmor(sp.armorProficiencies, sp.armor);
  const weapons = readWeapons(sp.weaponProficiencies, sp.weapons);
  const markers = [...skills.markers, ...tools.markers, ...armor.markers, ...weapons.markers];
  return { saves: readSaves(data.proficiency), skills, armor, weapons, tools, markers };
}

/** Proficiencies a multiclass level gains (2024 may carry an empty object — that is a normal result). */
export function readMulticlassProficiencies(data: Record<string, unknown>): ProficiencyGrants {
  const mc = asObject(data.proficienciesGained) ?? {};
  const skills = readSkills(mc.skills);
  const tools = readTools(asArray(mc.toolProficiencies).length ? mc.toolProficiencies : mc.tools);
  const armor = readArmor(mc.armorProficiencies, mc.armor);
  const weapons = readWeapons(mc.weaponProficiencies, mc.weapons);
  const markers = [...skills.markers, ...tools.markers, ...armor.markers, ...weapons.markers];
  return { saves: [], skills, armor, weapons, tools, markers };
}

/** 2014 multiclassing requirements: flat ability scores (all required) and `or` alternative groups. */
export function readMulticlassRequirements(value: unknown): MulticlassRequirements {
  const all: { ability: string; score: number }[] = [];
  const anyOf: { ability: string; score: number }[][] = [];
  const markers: Marker[] = [];
  const obj = asObject(value);
  if (!obj) return { all, anyOf, markers };
  const abilityScore = (entry: Record<string, unknown>): { ability: string; score: number }[] => {
    const out: { ability: string; score: number }[] = [];
    for (const [k, v] of Object.entries(entry)) {
      const score = int(v);
      if (score != null && (ABILITIES as readonly string[]).includes(key(k))) out.push({ ability: key(k), score });
    }
    return out;
  };
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'or' || k === 'and') {
      for (const alt of asArray(v)) {
        const altObj = asObject(alt);
        if (!altObj) {
          markers.push(marker('unknown-shape', `multiclass requirement ${k}`));
          continue;
        }
        const pairs = abilityScore(altObj);
        if (!pairs.length) markers.push(marker('unknown-shape', `multiclass requirement ${k}`));
        else if (k === 'or') anyOf.push(pairs);
        else all.push(...pairs);
      }
      continue;
    }
    const score = int(v);
    if (score != null && (ABILITIES as readonly string[]).includes(key(k))) all.push({ ability: key(k), score });
    else markers.push(marker('unparsed-choice', `multiclass requirement: ${k}`));
  }
  return { all, anyOf, markers };
}

/**
 * `ability` arrays (species 2014, backgrounds 2024, feats): fixed `{str: 2}` bonuses,
 * `choose.weighted` (assign weights to abilities) and `choose` counts. Unknown shapes → markers.
 */
export function readAbilityGrants(value: unknown): AbilityGrants | null {
  const entries = asArray(value);
  if (!entries.length) return null;
  const fixed: { ability: string; amount: number }[] = [];
  const weightedChoices: { from: readonly string[]; weights: readonly number[] }[] = [];
  const countedChoices: { from: readonly string[]; count: number; amount: number }[] = [];
  const markers: Marker[] = [];
  for (const entry of entries) {
    const obj = asObject(entry);
    if (!obj) {
      markers.push(marker('unknown-shape', 'ability'));
      continue;
    }
    const choose = asObject(obj.choose);
    if (choose) {
      const weighted = asObject(choose.weighted);
      if (weighted) {
        const from = asArray(weighted.from).filter(isStr).map(key);
        const weights = asArray(weighted.weights).map((w) => num(w)).filter((w): w is number => w != null);
        if (from.length && weights.length) weightedChoices.push({ from, weights });
        else markers.push(marker('unparsed-choice', 'ability choose weighted'));
        continue;
      }
      const from = asArray(choose.from).filter(isStr).map(key);
      if (from.length) {
        countedChoices.push({ from, count: int(choose.count) ?? 1, amount: int(choose.amount) ?? 1 });
        continue;
      }
      markers.push(marker('unparsed-choice', 'ability choose'));
      continue;
    }
    let known = false;
    for (const [k, v] of Object.entries(obj)) {
      const amount = int(v);
      if (amount != null && (ABILITIES as readonly string[]).includes(key(k))) {
        fixed.push({ ability: key(k), amount });
        known = true;
      } else if (k !== 'hidden' && k !== 'choose') {
        markers.push(marker('unparsed-choice', `ability: ${k}`));
        known = true;
      }
    }
    if (!known) markers.push(marker('unparsed-choice', `ability: ${Object.keys(obj).join(', ')}`));
  }
  return { fixed, weightedChoices, countedChoices, markers };
}

/** Names of named sub-entries (used for species traits and background features). */
export const readEntryNames = entryNames;
