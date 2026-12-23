/**
 * The class reader (C1.2): one class entity → `ClassOptions`, the ordered grant/choice plan for levels
 * 1–20 built from `classFeatures` refs, `gainSubclassFeature` markers, ASI features, the 2024
 * `featProgression`, the spellcasting tables, starting proficiencies, starting equipment and
 * multiclassing. Total over arbitrary input: malformed refs and tables become markers; the 20-level
 * plan is always complete.
 */
import type { ResolvedEntity } from '../dataset/build';
import { asObject, int, isStr, key } from './parse';
import { asArray } from '../util/object';
import { parseEntityTag } from '../tags/registry';
import { splitTagArgs } from '../tags/tokenize';
import { marker, type Marker } from './markers';
import { resolveOptionalFeatureOffer } from './offer-map';
import type { CharacterContent } from './content';
import { readStartingProficiencies, readMulticlassProficiencies, readMulticlassRequirements, readSaves } from './proficiencies';
import { readAdditionalSpells, readSpellcasting, spellcastingAtLevel } from './spellcasting';
import { readStartingEquipment } from './equipment';
import type { ClassFeatureGrant, ClassFeatureRefInfo, ClassOptions, CantripSwapInfo, FeatOffer, LevelPlan } from './types';
import type { Ruleset } from '../ruleset/index';

const ASI_FEATURE_NAME = 'ability score improvement';

/**
 * The integer columns of the class tables (C3.4): normalized label → 20 per-level values. Cells may be ints
 * or numeric strings ('2'); anything else (dice objects, 'Unlimited') is a null cell. Labels carrying {@tags}
 * (the spell columns) are skipped, and so is a column of only null cells. Generic data shape — which column
 * feeds which rest resource is the ruleset's declaration, not this reader's.
 */
function readResourceColumns(groups: unknown): Record<string, readonly (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  for (const group of asArray(groups)) {
    const obj = asObject(group);
    if (!obj) continue;
    const labels = asArray(obj.colLabels);
    const rows = asArray(obj.rows);
    if (!labels.length || !rows.length) continue;
    labels.forEach((label, i) => {
      if (!isStr(label) || label.includes('{@')) return;
      const k = key(label);
      if (!k || out[k]) return;
      const values: (number | null)[] = [];
      for (let level = 0; level < 20; level++) {
        const row = rows[level];
        const cell = Array.isArray(row) ? row[i] : null;
        if (int(cell) != null) values.push(int(cell));
        else if (isStr(cell) && /^-?\d+$/.test(cell.trim())) values.push(parseInt(cell.trim(), 10));
        else values.push(null);
      }
      if (values.some((v) => v != null)) out[k] = values;
    });
  }
  return out;
}
const WEAPON_MASTERY_FEATURE = 'weapon mastery';

/**
 * 1.6.3 (D42 as amended by D45–D47): the surveyed TCE optional features that grant a cantrip
 * replacement, keyed by normalized feature name. The survey (2026-12-22, recorded in
 * docs/design/character-rules.md §7.2) is exact and bounded: the Versatility features trigger at
 * ASI-granting levels, the Wizard's Cantrip Formulas at a long rest (D45). Bardic/Sorcerous/Eldritch
 * Versatility carry the D47 "one of the following" known-swap alternative; Cantrip Versatility
 * (Cleric/Druid) is cantrip-only. Martial Versatility (Fighter/Paladin/Ranger) is a different
 * feature (fighting styles) and deliberately absent. Detection also requires the ref's TCE source,
 * so a same-named homebrew feature never marks a class.
 */
const CANTRIP_SWAP_FEATURES: Readonly<Record<string, { trigger: CantripSwapInfo['trigger']; alternatives: readonly ('cantrip' | 'known')[] }>> = {
  'bardic versatility': { trigger: 'asi', alternatives: ['cantrip', 'known'] },
  'sorcerous versatility': { trigger: 'asi', alternatives: ['cantrip', 'known'] },
  'eldritch versatility': { trigger: 'asi', alternatives: ['cantrip', 'known'] },
  'cantrip versatility': { trigger: 'asi', alternatives: ['cantrip'] },
  'cantrip formulas': { trigger: 'longRest', alternatives: ['cantrip'] },
};

/**
 * 1.6.3 (D42): the class-data marker for the surveyed cantrip-replacement features. The Artificer's
 * rule lives in its Spellcasting feature's rules text (no separate feature ref), so it is detected
 * on the class itself — name and TCE source, exactly the surveyed printing (the EFA printing is not
 * in the signed scope). First matching feature wins; a class carries at most one marker.
 */
function readCantripSwap(entity: ResolvedEntity, grants: readonly ClassFeatureGrant[]): CantripSwapInfo | null {
  for (const grant of grants) {
    const surveyed = CANTRIP_SWAP_FEATURES[key(grant.ref.name)];
    if (surveyed && key(grant.ref.source) === 'tce') {
      // D46: the surveyed versatility/formulas features are TCE optional add-ons whose taken-state
      // the build does not record — the honest optional-feature warning is owed at every offer.
      return { ...surveyed, featureName: grant.ref.name, featureLevel: grant.ref.level, optional: true };
    }
  }
  if (key(entity.name) === 'artificer' && key(entity.source) === 'tce') {
    // The Artificer's replacement lives in its core Spellcasting feature — not an optional add-on,
    // so no D46 optional-feature warning is owed (the review round's artificer wording fix).
    return { trigger: 'every', alternatives: ['cantrip'], featureName: 'Spellcasting', featureLevel: 1, optional: false };
  }
  return null;
}

/** One classFeatures entry → a grant (with its C-8 offers); malformed entries return null + marker. */
function readFeatureEntry(
  entry: unknown,
  content: CharacterContent,
  markers: Marker[],
): ClassFeatureGrant | null {
  let refString: string | null = null;
  let gainSubclassFeature = false;
  if (isStr(entry)) {
    refString = entry;
  } else {
    const obj = asObject(entry);
    if (obj && isStr(obj.classFeature)) {
      refString = obj.classFeature;
      gainSubclassFeature = obj.gainSubclassFeature === true;
    }
  }
  if (!refString) {
    markers.push(marker('unknown-shape', 'classFeatures entry'));
    return null;
  }
  const parsed = parseEntityTag('classFeature', splitTagArgs(refString));
  if (!parsed) {
    markers.push(marker('unknown-shape', refString));
    return null;
  }
  const level = Number(parsed.identity.split('|')[3]);
  if (!Number.isInteger(level) || level < 1 || level > 20) {
    markers.push(marker('unknown-shape', refString));
    return null;
  }
  const parts = parsed.identity.split('|');
  const info: ClassFeatureRefInfo = {
    name: parsed.name,
    className: parts[1] ?? '',
    classSource: parts[2] ?? '',
    level,
    source: parts[4] ?? '',
    uid: `${parsed.kind}:${parsed.identity}`,
  };
  const resolved = content.classFeatures.has(info.uid);
  if (!resolved) markers.push(marker('unresolved-ref', info.name, info.uid));
  const offers = resolveOptionalFeatureOffer(info.className, info.name, content.optionalFeatures);
  for (const offer of offers) if (offer.marker) markers.push(offer.marker);
  return { ref: info, resolved, gainSubclassFeature, isVariant: false, byHand: true, offers };
}

/** 2024 `featProgression` → per-level offers (epic boon, fighting styles, ASI-as-feat adds its own). */
function readFeatProgression(value: unknown): { byLevel: Map<number, FeatOffer[]>; markers: Marker[] } {
  const byLevel = new Map<number, FeatOffer[]>();
  const markers: Marker[] = [];
  for (const entry of asArray(value)) {
    const obj = asObject(entry);
    if (!obj || !isStr(obj.name)) {
      markers.push(marker('unknown-shape', 'featProgression'));
      continue;
    }
    const categories = asArray(obj.category).filter(isStr);
    const progression = asObject(obj.progression);
    if (!progression) {
      markers.push(marker('unknown-shape', `featProgression: ${obj.name}`));
      continue;
    }
    for (const [levelRaw, count] of Object.entries(progression)) {
      const level = Number(levelRaw);
      const n = int(count);
      if (!Number.isInteger(level) || level < 1 || level > 20 || n == null || n < 1) {
        markers.push(marker('unknown-shape', `featProgression: ${obj.name} ${levelRaw}`));
        continue;
      }
      const list = byLevel.get(level) ?? [];
      list.push({ name: obj.name, categories, count: n, origin: 'featProgression' });
      byLevel.set(level, list);
    }
  }
  return { byLevel, markers };
}

/** TCE-style optional class features (`isClassFeatureVariant`), offered behind a campaign switch. */
function readVariantFeatures(entity: ResolvedEntity, content: CharacterContent): ClassFeatureGrant[] {
  const className = key(entity.name);
  const classSource = key(entity.source);
  const out: ClassFeatureGrant[] = [];
  for (const feature of content.classFeatures.values()) {
    if (feature.data.isClassFeatureVariant !== true) continue;
    if (key(feature.data.className) !== className || key(feature.data.classSource) !== classSource) continue;
    const level = int(feature.data.level);
    if (level == null || level < 1 || level > 20) continue;
    out.push({
      ref: {
        name: isStr(feature.data.name) ? feature.data.name : feature.name,
        className: isStr(feature.data.className) ? feature.data.className : '',
        classSource: isStr(feature.data.classSource) ? feature.data.classSource : '',
        level,
        source: feature.source,
        uid: feature.uid,
      },
      resolved: true,
      gainSubclassFeature: false,
      isVariant: true,
      byHand: true,
      offers: resolveOptionalFeatureOffer(
        isStr(feature.data.className) ? feature.data.className : '',
        isStr(feature.data.name) ? feature.data.name : feature.name,
        content.optionalFeatures,
      ),
    });
  }
  return out.sort((a, b) => a.ref.level - b.ref.level || a.ref.name.localeCompare(b.ref.name));
}

/** The 2024 primary abilities (an any-of list; the C-9 engine rule reads them). */
function readPrimaryAbilities(value: unknown): { abilities: string[]; markers: Marker[] } {
  const abilities: string[] = [];
  const markers: Marker[] = [];
  for (const entry of asArray(value)) {
    const obj = asObject(entry);
    if (!obj) {
      markers.push(marker('unknown-shape', 'primaryAbility'));
      continue;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (v === true && !abilities.includes(key(k))) abilities.push(key(k));
    }
  }
  return { abilities, markers };
}

/**
 * Reads a class entity into the options model. Levels 1–20 are always complete and ordered; every
 * unresolved ref, malformed table and unparsable choice is a marker on the result, never an exception.
 */
export function readClass(entity: ResolvedEntity, content: CharacterContent, ruleset: Ruleset): ClassOptions {
  const data = entity.data;
  const markers: Marker[] = [];

  const hdObj = asObject(data.hd);
  const hd =
    hdObj && int(hdObj.number) != null && int(hdObj.faces) != null
      ? { number: int(hdObj.number)!, faces: int(hdObj.faces)! }
      : null;
  if (data.hd != null && !hd) markers.push(marker('unknown-shape', 'hd'));

  const primary = readPrimaryAbilities(data.primaryAbility);
  markers.push(...primary.markers);

  const spellcasting = readSpellcasting(data);
  markers.push(...spellcasting.markers);

  const featureMarkers: Marker[] = [];
  const grants = asArray(data.classFeatures)
    .map((entry) => readFeatureEntry(entry, content, featureMarkers))
    .filter((g): g is ClassFeatureGrant => g != null);
  markers.push(...featureMarkers);

  const featProgression = readFeatProgression(data.featProgression);
  markers.push(...featProgression.markers);

  const levels: LevelPlan[] = [];
  let firstSubclassLevel: number | null = null;
  for (const grant of grants) if (grant.gainSubclassFeature && firstSubclassLevel == null) firstSubclassLevel = grant.ref.level;
  for (let level = 1; level <= 20; level++) {
    const atLevel = grants.filter((g) => g.ref.level === level);
    const asi = atLevel.some((g) => key(g.ref.name) === ASI_FEATURE_NAME);
    const featOffers: FeatOffer[] = [...(featProgression.byLevel.get(level) ?? [])];
    if (asi && ruleset.features.asiIsFeat) featOffers.unshift({ name: 'Ability Score Improvement', categories: ['G'], count: 1, origin: 'asi' });
    levels.push({
      level,
      features: atLevel,
      subclassChoice: level === firstSubclassLevel,
      subclassFeatureLevel: atLevel.some((g) => g.gainSubclassFeature),
      asi,
      featOffers,
      spellcasting:
        spellcasting.progression !== 'none' || spellcasting.slotTable || spellcasting.cantrips || spellcasting.pactTable
          ? spellcastingAtLevel(spellcasting, level)
          : null,
      markers: atLevel.filter((g) => !g.resolved).map((g) => marker('unresolved-ref', g.ref.name, g.ref.uid)),
    });
  }

  const startingProficiencies = readStartingProficiencies(data);
  markers.push(...startingProficiencies.markers);
  const startingEquipment = readStartingEquipment(data);
  markers.push(...startingEquipment.markers);

  const multiclassingObj = asObject(data.multiclassing);
  const requirements = readMulticlassRequirements(multiclassingObj?.requirements);
  const proficienciesGained = readMulticlassProficiencies(multiclassingObj ?? {});
  const multiclassing = {
    requirements,
    primaryAbilities: primary.abilities,
    prerequisiteScore: ruleset.character.multiclassPrerequisiteScore,
    proficienciesGained,
    markers: [...requirements.markers, ...proficienciesGained.markers],
  };
  markers.push(...multiclassing.markers);

  // C-4: feature-internal choices and counters are not in the data; every feature grant is by hand.
  if (grants.length) markers.push(marker('feature-internal', null, entity.uid, grants.length));
  // C-7: how many weapons a 2024 class may master is feature text only.
  const masteryFeature = grants.find((g) => key(g.ref.name) === WEAPON_MASTERY_FEATURE);
  if (ruleset.features.weaponMastery && masteryFeature) markers.push(marker('weapon-mastery', WEAPON_MASTERY_FEATURE, masteryFeature.ref.uid));

  const additionalSpells = data.additionalSpells != null ? readAdditionalSpells(data.additionalSpells) : null;
  if (additionalSpells) markers.push(...additionalSpells.markers);

  return {
    name: entity.name,
    source: entity.source,
    uid: entity.uid,
    hd,
    saves: readSaves(data.proficiency),
    primaryAbilities: primary.abilities,
    subclassTitle: isStr(data.subclassTitle) ? data.subclassTitle : null,
    spellcasting,
    levels,
    startingProficiencies,
    startingEquipment,
    multiclassing,
    variantFeatures: readVariantFeatures(entity, content),
    additionalSpells,
    cantripSwap: readCantripSwap(entity, grants),
    resourceColumns: readResourceColumns(data.classTableGroups),
    markers,
  };
}
