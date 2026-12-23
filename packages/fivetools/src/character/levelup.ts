/**
 * The level-up engine (C1.3): `planLevelUp` lists every choice the next level needs (the wizard
 * cannot skip a step), and `applyLevelUp` merges the answered choices into the build and re-derives
 * the sheet — hit points per the chosen method (the minimum-1 roll rule), new features, slots,
 * spells, any ASI or feat, and the level-up log entry (level, class, choices, HP result).
 *
 * The plan's signature in the task list is `applyLevelUp(sheet, choices)`; the engine takes the same
 * `content` and `ruleset` every pure function here takes (the sheet's ruleset is recorded on the
 * stored payload, but the engine has no hidden context — the caller hands both in).
 *
 * An already-illegal (warn-only) legacy sheet levels up and the fresh validation reports what is
 * wrong; malformed input returns errors and never throws.
 */
import type { Ruleset } from '../ruleset/index';
import type { CharacterContent } from './content';
import { classSpellList } from './content';
import { readClass } from './class';
import { readSpell } from './spell-item';
import { materializePreparedLists, preparedChangeOf } from './spellcasting';
import { int, isStr, key } from './parse';
import type { ClassOptions, LevelPlan } from './types';
import { validateBuild } from './validate';
import {
  isAbility,
  type AbilityKey,
  type BuildClassEntry,
  type BuildError,
  type CharacterBuild,
  type CharacterSheet,
  type LevelUpChoices,
  type LevelUpPlan,
  type SheetWarning,
} from './build';

export interface LevelUpResult {
  /** The new sheet (level applied, log appended) — or the input sheet when the input was malformed. */
  readonly sheet: CharacterSheet;
  readonly errors: readonly BuildError[];
  readonly warnings: readonly SheetWarning[];
}

interface ParsedClasses {
  readonly entries: BuildClassEntry[];
  readonly totalLevel: number;
  readonly errors: BuildError[];
}

/** A mutable copy of a class entry (the merge writes level and subclass into it). */
interface MutableClassEntry {
  classUid: string;
  subclassUid?: string | null;
  level: number;
  order?: number;
}

/** A light, total parse of the build's class list (plan/apply only need levels and uids). */
function parseClasses(build: CharacterBuild | null | undefined): ParsedClasses {
  const errors: BuildError[] = [];
  const entries: BuildClassEntry[] = [];
  const raw = build != null && Array.isArray(build.classes) ? build.classes : [];
  for (const [index, entry] of raw.entries()) {
    const e = entry ?? {};
    if (!isStr(e.classUid) || !e.classUid) {
      errors.push({ code: 'invalid-field', message: 'a class entry has no classUid', field: `classes[${index}].classUid` });
      continue;
    }
    const level = int(e.level);
    if (level == null || level < 1 || level > 20) {
      errors.push({ code: 'out-of-range', message: `class level ${String(e.level)} is not 1 to 20`, field: `classes[${index}].level` });
      continue;
    }
    entries.push({ classUid: e.classUid, subclassUid: e.subclassUid ?? null, level, order: int(e.order) ?? index });
  }
  if (!entries.length) errors.push({ code: 'build-empty', message: 'the sheet has no class to level', field: 'classes' });
  return { entries, totalLevel: entries.reduce((sum, c) => sum + c.level, 0), errors };
}

/** The character's current ability scores (the derived snapshot first, the build second). */
function currentScores(sheet: CharacterSheet): Partial<Record<AbilityKey, number>> {
  return sheet?.derived?.abilities ?? sheet?.build?.abilities ?? {};
}

const emptyPlan = (errors: readonly BuildError[], warnings: readonly SheetWarning[] = []): LevelUpPlan => ({
  errors,
  warnings,
  level: 0,
  classUid: null,
  classLevel: 0,
  isNewClass: false,
  hitDieFaces: null,
  hpMethodRequired: true,
  features: [],
  subclassChoice: { required: false, options: [] },
  asiChoice: false,
  featChoice: null,
  spellChoice: { classUid: null, cantrips: null, known: null, prepared: null, knownFixed: null, newSlots: null, pact: null, invocations: null, timing: null, list: [], preparedSet: false, knownReplace: false, cantripReplace: false, cantripReplaceKnownAlternative: false, cantripReplaceFeature: null, cantripReplaceOptional: false },
  multiclass: null,
  markers: [],
});

/** The known-count growth of one class level — the data condition of the "Replace one" swap offer (1.6.2,
 * D39/C7.6): the new level's known count over the previous level's (out-of-range reads as 0). Shared by the
 * plan's offer and the apply gate so the two can never disagree. */
const knownGrows = (table: readonly number[] | null, classLevel: number): boolean =>
  table != null && (table[classLevel - 1] ?? 0) > (table[classLevel - 2] ?? 0);

/** The cantrip-replacement offer of one class level (1.6.3, D42 as amended by D45–D47): the class data
 * marks a surveyed TCE optional feature, the ruleset models the rule, the new level reaches the
 * feature's level and fires its trigger (ASI-granting levels, or every level gained). The Wizard's
 * long-rest trigger (D45) is never a level-up offer — it is a rest write path. Shared by the plan's
 * offer and the apply gate so the two can never disagree. */
const cantripSwapOffered = (options: ClassOptions, ruleset: Ruleset, classLevel: number, asi: boolean): boolean => {
  const swap = options.cantripSwap;
  if (!ruleset.character.cantripSwapAtLevel || swap == null || swap.trigger === 'longRest') return false;
  if (classLevel < swap.featureLevel) return false;
  return swap.trigger === 'every' || asi;
};

/** The known/pact-swap offer of one class level (1.6.2 D39, widened 1.6.3 D47): the D39 replace-one
 * swap when the known count grows, OR the surveyed Versatility feature's known/pact-swap alternative
 * at its triggering level — D47 signs the feature's full "one of the following" (a cantrip
 * replacement OR a known/pact-spell swap), so the alternative is offered independently of growth.
 * Shared by the plan's offer and the apply gate so the two can never disagree. */
const knownSwapOffered = (options: ClassOptions, ruleset: Ruleset, classLevel: number, asi: boolean): boolean => {
  const info = options.spellcasting;
  if (ruleset.character.knownSpellSwapAtLevel && info.known != null && knownGrows(info.known, classLevel)) return true;
  const swap = options.cantripSwap;
  return swap != null && swap.alternatives.includes('known') && cantripSwapOffered(options, ruleset, classLevel, asi);
};

/**
 * The choices the next level of `classUid` needs: the level's grants (features via the readers'
 * LevelPlan), the required choices (subclass at its level, spells per the class's model, ASI/feat at
 * its levels, fighting styles/invocations via the C-8 offers), the multiclass entry (prerequisite
 * check → a warning when unmet, the proficiencies-gained preview) and the HP method choice.
 */
export function planLevelUp(sheet: CharacterSheet, classUid: string, content: CharacterContent, ruleset: Ruleset): LevelUpPlan {
  const warnings: SheetWarning[] = [];
  const parsed = parseClasses(sheet?.build);
  if (parsed.errors.length) return emptyPlan(parsed.errors);

  if (!isStr(classUid) || !classUid) {
    return emptyPlan([{ code: 'invalid-field', message: 'no class chosen for the level-up', field: 'classUid' }]);
  }
  const entity = content.classes.find((c) => c.uid === classUid);
  if (!entity) {
    return emptyPlan([{ code: 'unknown-uid', message: `unknown class ${classUid}`, field: 'classUid' }]);
  }
  const options: ClassOptions = readClass(entity, content, ruleset);
  const existing = parsed.entries.find((c) => c.classUid === classUid) ?? null;
  const isNewClass = !existing;
  const classLevel = existing ? existing.level + 1 : 1;
  const level = parsed.totalLevel + 1;
  if (parsed.totalLevel >= 20) {
    return emptyPlan([{ code: 'level-cap', message: 'the character is at level 20', field: 'classes' }]);
  }
  if (existing && classLevel > 20) {
    return emptyPlan([{ code: 'level-cap', message: `${options.name} is at level 20`, field: 'classUid' }]);
  }
  // A new class needs a first class: multiclassing starts from an existing character.
  if (isNewClass && parsed.entries.length === 0) {
    return emptyPlan([{ code: 'build-empty', message: 'a level-up needs a first class', field: 'classes' }]);
  }

  // The reader guarantees a complete 20-level plan; the fallback keeps totality if it ever does not.
  const plan: LevelPlan =
    options.levels[classLevel - 1] ?? {
      level: classLevel,
      features: [],
      subclassChoice: false,
      subclassFeatureLevel: false,
      asi: false,
      featOffers: [],
      spellcasting: null,
      markers: [],
    };
  const markers = [...plan.markers];

  // Multiclass entry: the prerequisite rule of the ruleset, then the proficiencies-gained preview.
  let multiclass: LevelUpPlan['multiclass'] = null;
  if (isNewClass) {
    const mc = options.multiclassing;
    const scores = currentScores(sheet);
    let met: boolean | null;
    let requirements: readonly { ability: string; score: number }[];
    if (ruleset.character.multiclassPrerequisites === 'classRequirements') {
      requirements = mc.requirements.all;
      const anyGroups = mc.requirements.anyOf;
      met =
        requirements.every((r) => (scores[r.ability as AbilityKey] ?? -99) >= r.score) &&
        anyGroups.every((group) => group.some((r) => (scores[r.ability as AbilityKey] ?? -99) >= r.score));
      if (!requirements.length && !anyGroups.length) met = null;
    } else {
      // `?? 13` guards a ruleset whose typed data carries no score (the shipped 2024 ruleset carries 13).
      const score = ruleset.character.multiclassPrerequisiteScore ?? 13;
      requirements = mc.primaryAbilities.map((ability) => ({ ability, score }));
      const newMet = mc.primaryAbilities.some((a) => (scores[a as AbilityKey] ?? -99) >= score);
      const currentMet = parsed.entries.every((entry) => {
        const current = content.classes.find((c) => c.uid === entry.classUid);
        if (!current) return true;
        const currentOptions = readClass(current, content, ruleset);
        return currentOptions.primaryAbilities.some((a) => (scores[a as AbilityKey] ?? -99) >= score);
      });
      met = newMet && currentMet;
      if (!mc.primaryAbilities.length) met = null;
    }
    if (met === false) {
      warnings.push({ code: 'multiclass-prerequisite', message: `${options.name} has an unmet multiclass prerequisite`, field: 'classUid' });
    } else if (met === null) {
      warnings.push({ code: 'multiclass-prerequisite-unknown', message: `${options.name} carries no prerequisite data; the check is by hand`, field: 'classUid' });
    }
    multiclass = { required: true, met, requirements, primaryAbilities: mc.primaryAbilities, proficienciesGained: mc.proficienciesGained };
  }

  // Subclass: offered at the class's first subclass level when none is chosen yet.
  const subclassChosen = existing?.subclassUid != null;
  const subclassRequired = plan.subclassChoice && !subclassChosen;
  const subclassOptions = content.subclasses
    .filter((s) => key(s.data.className) === key(options.name) && key(s.data.classSource) === key(options.source))
    .map((s) => ({ name: s.name, source: s.source, uid: s.uid }));

  // Spellcasting: the class's values at the new level, with the change timing (C-12).
  const info = options.spellcasting;
  const at = (table: readonly number[] | null, cl: number): number | null =>
    table && cl >= 1 && cl <= table.length ? table[cl - 1]! : null;
  const timing = preparedChangeOf(info, ruleset.character);
  let knownFixed: number | null = null;
  if (info.knownFixed) knownFixed = info.knownFixed.slice(0, classLevel).reduce((sum, v) => sum + (v ?? 0), 0);
  let prepared: number | null = null;
  if (info.prepared?.progression) {
    prepared = at(info.prepared.progression, classLevel);
  } else if (info.prepared?.formula) {
    // The 2014 formula needs the casting modifier of the sheet's current scores.
    const ability = info.prepared.formulaAbility;
    const score = isAbility(ability) ? currentScores(sheet)[ability] : undefined;
    const mod = score != null ? ruleset.character.abilityModifier(score) : null;
    prepared = mod != null ? ruleset.character.preparedSpellsByFormula(info.prepared.formula, classLevel, mod) : null;
  }
  const pactRows = info.pactTable
    ? info.pactTable.map((r) => (r.slots != null && r.slotLevel != null ? { slots: r.slots, slotLevel: r.slotLevel } : null))
    : null;
  const pactRow =
    info.progression === 'pact' && pactRows && pactRows.every((r): r is { slots: number; slotLevel: number } => r != null)
      ? ruleset.character.pactMagic(pactRows, classLevel)
      : null;
  // A pact caster's cantrips sit in the pact table row, not in `cantripProgression`.
  const pactCantrips = info.progression === 'pact' ? (info.pactTable?.[classLevel - 1]?.cantrips ?? null) : null;
  // The cantrip replacement (1.6.3, D42 as amended by D45–D47): the surveyed TCE optional feature's
  // trigger at this class level. D46: no taken-state is modelled, so the offer carries the honest
  // optional-feature warning (warn-only, D11).
  const swap = options.cantripSwap;
  const cantripReplaceOffered = cantripSwapOffered(options, ruleset, classLevel, plan.asi);
  if (cantripReplaceOffered && swap != null && swap.optional) {
    warnings.push({
      code: 'spell-cantrip-swap-optional',
      message: `${swap.featureName} is a TCE optional feature and the build records no taken-state; the swap is offered honestly and the choice rides by hand`,
      field: 'spells.cantrips',
    });
  }
  const spellChoice = {
    classUid: info.progression !== 'none' || info.slotTable || info.cantrips || info.pactTable ? options.uid : null,
    cantrips: pactCantrips ?? plan.spellcasting?.cantrips ?? null,
    known: at(info.known, classLevel),
    prepared,
    knownFixed,
    newSlots: plan.spellcasting?.slots ?? null,
    pact: pactRow ? { slots: pactRow.slots, slotLevel: pactRow.slotLevel } : null,
    // The pact table's invocation allowance at the new class level (the count-driven invocation step)
    invocations: info.pactTable?.[classLevel - 1]?.invocations ?? null,
    timing,
    // The wizard's pick lists (D16): the class's own spells with their levels, names only — never rules text
    list: classSpellList(options.name, options.source, content).map((spell) => ({
      uid: spell.uid,
      name: spell.name,
      level: readSpell(spell).level ?? 0,
    })),
    // A level-locked prepared list changes wholesale inside the wizard's spell step (spellsPreparedSet)
    preparedSet: timing === 'level' && prepared != null,
    // The "Replace one" swap (1.6.2, D39/C7.6, widened 1.6.3 D47): a known-progression caster whose
    // known count grows, OR the surveyed Versatility feature's known/pact-swap alternative at its
    // triggering level — under a ruleset that allows the swap. The ruleset constant is the edition
    // rule's home, never an edition string; the shared helper keeps plan and apply gate in agreement.
    knownReplace: knownSwapOffered(options, ruleset, classLevel, plan.asi),
    // The cantrip replacement (1.6.3, D42 as amended by D45–D47) — computed above with its D46 warning.
    cantripReplace: cantripReplaceOffered,
    cantripReplaceKnownAlternative: cantripReplaceOffered && swap != null && swap.alternatives.includes('known'),
    cantripReplaceFeature: cantripReplaceOffered && swap != null ? swap.featureName : null,
    // D46: whether the offered feature is an optional add-on whose taken-state is unrecorded — the
    // wizard's legend says "optional" only where that is true (the Artificer's core Spellcasting is not).
    cantripReplaceOptional: cantripReplaceOffered && swap != null ? swap.optional : false,
  };
  const featChoice = plan.featOffers.length
    ? { required: true, categories: [...new Set(plan.featOffers.flatMap((o) => o.categories))] }
    : null;

  return {
    errors: [],
    warnings,
    level,
    classUid,
    classLevel,
    isNewClass,
    hitDieFaces: options.hd?.faces ?? null,
    hpMethodRequired: true,
    features: plan.features
      .filter((f) => !f.isVariant)
      .map((f) => ({
        name: f.ref.name,
        sourceUid: f.ref.uid,
        level: f.ref.level,
        byHand: f.byHand,
        offers: f.offers.map((o) => ({ featureTypes: [...o.featureTypes], options: [...o.options] })),
      })) as LevelUpPlan['features'],
    subclassChoice: { required: subclassRequired, options: subclassRequired ? subclassOptions : [] },
    asiChoice: plan.asi && !ruleset.features.asiIsFeat,
    featChoice,
    spellChoice,
    multiclass,
    markers,
  };
}

// region apply

/** Applies the recorded picks of one feat to the final scores (when the build stores final scores). */
function applyScores(abilities: Record<string, number>, picks: readonly { ability: string; amount: number }[]): void {
  for (const pick of picks) {
    if (isAbility(pick.ability) && int(pick.amount) != null) {
      abilities[pick.ability] = (abilities[pick.ability] ?? 0) + (int(pick.amount) ?? 0);
    }
  }
}

const mergeSpellList = (list: readonly string[] | undefined, add: readonly string[] | undefined): string[] => [
  ...new Set([...(Array.isArray(list) ? list : []), ...(Array.isArray(add) ? add.filter(isStr) : [])]),
];

/**
 * Merges the choices into the build and re-derives the sheet. The level-up log gains its entry
 * (level, class, the choices, the HP result). Invalid input returns errors with the input sheet
 * unchanged — never a throw; a legacy illegal (warn-only) sheet levels up and the fresh validation
 * reports what is wrong.
 */
export function applyLevelUp(sheet: CharacterSheet, choices: LevelUpChoices, content: CharacterContent, ruleset: Ruleset): LevelUpResult {
  const parsed = parseClasses(sheet?.build);
  const errors: BuildError[] = [...parsed.errors];
  const warnings: SheetWarning[] = [];
  if (errors.length) return { sheet: sheet, errors, warnings };

  const raw: LevelUpChoices = choices != null && typeof choices === 'object' ? choices : ({} as LevelUpChoices);
  const classUid = isStr(raw.classUid) ? raw.classUid : '';
  if (!classUid) {
    errors.push({ code: 'invalid-field', message: 'no class chosen for the level-up', field: 'choices.classUid' });
  }
  const entity = classUid ? content.classes.find((c) => c.uid === classUid) : undefined;
  if (classUid && !entity) {
    errors.push({ code: 'unknown-uid', message: `unknown class ${classUid}`, field: 'choices.classUid' });
  }
  if (errors.length) return { sheet, errors, warnings };

  const existing = parsed.entries.find((c) => c.classUid === classUid) ?? null;
  const classLevel = existing ? existing.level + 1 : 1;
  const level = parsed.totalLevel + 1;
  if (parsed.totalLevel >= 20 || (existing && classLevel > 20)) {
    errors.push({ code: 'level-cap', message: `the character cannot take level ${level}`, field: 'choices' });
    return { sheet, errors, warnings };
  }

  const options = readClass(entity!, content, ruleset);
  const faces = options.hd?.faces ?? null;
  // A level-up never rewrites a stored choice: if the class already has a subclass, a different
  // `subclassUid` in the choices is refused (the plan does not ask for one; changing a subclass is
  // a sheet edit, not a level-up).
  if (existing?.subclassUid != null && raw.subclassUid != null && raw.subclassUid !== existing.subclassUid) {
    errors.push({ code: 'subclass-already-chosen', message: `${options.name} already has a subclass; a level-up cannot change it`, field: 'choices.subclassUid' });
    return { sheet, errors, warnings };
  }

  // The HP choice (§12 step 2): roll / average / manual — a multiclass level never takes the max die.
  const hp = raw.hp;
  const method = hp != null && isStr(hp.method) && ['average', 'roll', 'manual'].includes(hp.method) ? (hp.method as 'average' | 'roll' | 'manual') : null;
  if (hp == null || method == null) {
    errors.push({ code: 'invalid-field', message: 'the level-up needs an hp method choice (average, roll or manual)', field: 'choices.hp' });
  }
  const value = hp != null ? int(hp.value) : undefined;
  if (method === 'roll' && (value == null || value < 1 || (faces != null && value > faces))) {
    errors.push({ code: 'out-of-range', message: `the hp roll ${String(hp?.value)} is not a die result 1 to ${faces ?? '?'}`, field: 'choices.hp.value' });
  }
  if (method === 'manual' && (value == null || value < 1 || (faces != null && value > faces + 5))) {
    errors.push({ code: 'out-of-range', message: `the manual hp gain ${String(hp?.value)} is out of range`, field: 'choices.hp.value' });
  }
  // The wholesale prepared list of a level-locked caster (the wizard's spell step edits it in place): the
  // timing gates it — a restLong caster's list never changes here, so the answer is an error, not a silent write.
  if (raw.spellsPreparedSet != null && preparedChangeOf(options.spellcasting, ruleset.character) !== 'level') {
    errors.push({ code: 'invalid-field', message: `${options.name}'s prepared list changes on a long rest; a level-up can only add to it`, field: 'choices.spellsPreparedSet' });
  }
  // The "Replace one" removal (1.6.2, D39/C7.6, widened 1.6.3 D47): gated on the same offer the plan
  // makes — a write that answers a sub-step the plan never offered is refused, exactly like
  // spellsPreparedSet above. The shared helper covers both the growth rule and the D47 alternative.
  if (raw.spellsKnownRemove != null && !knownSwapOffered(options, ruleset, classLevel, options.levels[classLevel - 1]?.asi ?? false)) {
    errors.push({ code: 'invalid-field', message: `${options.name}'s known list has no replace-one swap at this level; a level-up can only add to it`, field: 'choices.spellsKnownRemove' });
  }
  // The cantrip replacement (1.6.3, D42 as amended by D45–D47): gated on the same offer the plan makes —
  // a write that answers a sub-step the plan never offered is refused, exactly like the swaps above.
  if (raw.spellsCantripsRemove != null && !cantripSwapOffered(options, ruleset, classLevel, options.levels[classLevel - 1]?.asi ?? false)) {
    errors.push({ code: 'invalid-field', message: `${options.name} has no cantrip replacement at this level; a level-up can only add to its cantrips`, field: 'choices.spellsCantripsRemove' });
  }
  if (errors.length) return { sheet, errors, warnings };

  // Merge the choices into a new build (the build is the stored truth; the derived is recomputed).
  const base: CharacterBuild = sheet.build ?? {};
  const classEntries: MutableClassEntry[] = parsed.entries.map((c) => ({ classUid: c.classUid, subclassUid: c.subclassUid, level: c.level, order: c.order }));
  if (existing) {
    const target = classEntries.find((c) => c.classUid === classUid)!;
    target.level = classLevel;
  } else {
    classEntries.push({ classUid, subclassUid: null, level: 1, order: classEntries.length });
  }
  if (isStr(raw.subclassUid)) {
    const target = classEntries.find((c) => c.classUid === classUid)!;
    target.subclassUid = raw.subclassUid;
  }

  const feats = [...(base.feats ?? [])];
  const picks = [...(base.abilityPicks ?? [])];
  const featChoice = raw.feat != null && typeof raw.feat === 'object' ? (raw.feat as { uid?: string; name?: string; scores?: { ability: string; amount: number }[] }) : null;
  if (featChoice) {
    // A feat's score increases have ONE canonical home: the feat record's `scores`, which the
    // validator counts once as a fixed grant. They must NOT be duplicated into `abilityPicks`
    // (the home of the 2014 ASI and the 2024 background placement) or every 2024 ASI feat
    // double-counts in the base + grants + picks consistency sum.
    feats.push({ uid: featChoice.uid, name: featChoice.name, level, scores: featChoice.scores });
  }
  if (Array.isArray(raw.asi)) {
    for (const pick of raw.asi) picks.push({ ability: pick?.ability, amount: pick?.amount, level });
  }
  const abilities: CharacterBuild['abilities'] = base.abilities != null ? { ...base.abilities } : undefined;
  if (abilities != null) {
    if (featChoice?.scores) applyScores(abilities, featChoice.scores);
    if (Array.isArray(raw.asi)) applyScores(abilities, raw.asi);
  }

  const spells = { ...(base.spells ?? {}) };
  // The cantrip replacement (1.6.3, D42 as amended by D45–D47): the removal applies together with the
  // merge adds below. A removed uid that is not in the current cantrips list is a rule finding, never
  // a block (D11): the removal is a no-op and the warning rides the sheet with the answer. D46: the
  // optional feature's taken-state is unrecorded, so the honest warning rides the applied swap too.
  if (raw.spellsCantripsRemove != null) {
    const remove = raw.spellsCantripsRemove.filter(isStr);
    const current = Array.isArray(spells.cantrips) ? spells.cantrips : [];
    for (const uid of remove) {
      if (!current.includes(uid)) {
        warnings.push({ code: 'spell-cantrip-remove-not-in-list', message: `${uid} is not in the cantrips list; nothing was removed`, field: 'spells.cantrips' });
      }
    }
    spells.cantrips = current.filter((u) => !remove.includes(u));
    const applied = options.cantripSwap;
    if (applied != null && applied.optional) {
      warnings.push({
        code: 'spell-cantrip-swap-optional',
        message: `${applied.featureName} is a TCE optional feature and the build records no taken-state; the swap was applied on the offer's honesty`,
        field: 'spells.cantrips',
      });
    }
  }
  if (raw.cantrips != null) spells.cantrips = mergeSpellList(spells.cantrips, raw.cantrips);
  // The "Replace one" removal (1.6.2, D39/C7.6) applies together with the merge adds below. A removed uid
  // that is not in the current known list is a rule finding, never a block (D11): the removal is a no-op
  // and the warning rides the sheet with the answer.
  if (raw.spellsKnownRemove != null) {
    const remove = raw.spellsKnownRemove.filter(isStr);
    const current = Array.isArray(spells.known) ? spells.known : [];
    for (const uid of remove) {
      if (!current.includes(uid)) {
        warnings.push({ code: 'spell-known-remove-not-in-list', message: `${uid} is not in the known list; nothing was removed`, field: 'spells.known' });
      }
    }
    spells.known = current.filter((u) => !remove.includes(u));
  }
  if (raw.spellsKnown != null) spells.known = mergeSpellList(spells.known, raw.spellsKnown);
  // 1.6.3 (D41): prepared lists are per class — a prepared write lands in the owning class's own
  // list (`preparedByClass`), never the legacy flat list. A stored flat list is materialised into
  // the map first (the migration read of validate.ts): a single prepared-casting class inherits
  // it, a multiclass flat list maps to the first prepared-casting class; the flat key is then
  // cleared so one truth remains in storage. The prepared casters are read from the sheet's
  // derived snapshot (tolerant of both stored spellcasting shapes); when none is readable the
  // write degrades to the flat merge, which the validator re-reads honestly.
  if (raw.spellsPrepared != null || raw.spellsPreparedSet != null) {
    const sc = sheet?.derived?.spellcasting as unknown;
    const rows = (Array.isArray(sc) ? sc : ((sc as { classes?: unknown } | null)?.classes ?? [])) as { classUid?: unknown; prepared?: unknown }[];
    const casters = (Array.isArray(rows) ? rows : [])
      .map((r) => ({ classUid: isStr(r?.classUid) ? r.classUid : '', prepared: typeof r?.prepared === 'number' ? r.prepared : null }))
      .filter((r) => r.classUid !== '' && r.prepared != null);
    if (casters.length) {
      // The shared materialisation (spellcasting.ts `materializePreparedLists`): the stored map
      // entries are kept, a legacy flat list is copied into the first prepared caster before its key
      // is cleared, and a flat list stored beside a map is never deleted unread — identical on every
      // per-class write path (level-up, long rest, the standalone re-prepare).
      const named = casters.map((c) => ({ classUid: c.classUid, name: content.classes.find((x) => x.uid === c.classUid)?.name ?? c.classUid }));
      const { map, clearFlat, warning } = materializePreparedLists(spells, named);
      if (clearFlat) delete spells.prepared;
      if (warning) warnings.push(warning);
      if (raw.spellsPrepared != null) map[classUid] = mergeSpellList(map[classUid], raw.spellsPrepared);
      // The gate ran above: a level-locked caster's whole list is replaced (the wizard's step edits in place)
      if (raw.spellsPreparedSet != null) map[classUid] = [...new Set(raw.spellsPreparedSet.filter(isStr))];
      spells.preparedByClass = map;
    } else {
      if (raw.spellsPrepared != null) spells.prepared = mergeSpellList(spells.prepared, raw.spellsPrepared);
      if (raw.spellsPreparedSet != null) spells.prepared = [...new Set(raw.spellsPreparedSet.filter(isStr))];
    }
  }
  if (raw.invocations != null) spells.invocations = mergeSpellList(spells.invocations, raw.invocations);
  if (raw.pact != null && isStr(raw.pact)) spells.pact = raw.pact;
  if (raw.fightingStyle != null && isStr(raw.fightingStyle)) spells.fightingStyle = raw.fightingStyle;

  const build: CharacterBuild = {
    ...base,
    classes: classEntries,
    hpMethod: [
      ...(Array.isArray(base.hpMethod) ? base.hpMethod : []),
      { level, method: method!, hp: method === 'average' ? undefined : (value ?? undefined), classUid },
    ],
    ...(featChoice || (Array.isArray(raw.asi) && raw.asi.length) ? { feats, abilityPicks: picks } : {}),
    ...(abilities != null ? { abilities } : {}),
    spells,
  };

  // Re-derive: the merged build goes through the same validator a fresh build does.
  const validation = validateBuild(build, ruleset, content);
  if (validation.errors.length) {
    // Malformed input: nothing is applied, and the report says what is wrong (never a throw).
    return { sheet, errors: validation.errors, warnings: validation.warnings };
  }

  // The HP result of this level (§5: the rolled path's gain has a minimum of 1).
  const conMod = validation.sheet.derived.abilities.con != null ? ruleset.character.abilityModifier(validation.sheet.derived.abilities.con!) : null;
  let hpGain: number | null = null;
  if (conMod != null) {
    if (method === 'average' && faces != null) hpGain = Math.floor(faces / 2) + 1 + conMod;
    else if (method === 'roll' && value != null) hpGain = Math.max(1, value + conMod);
    else if (method === 'manual' && value != null) hpGain = value;
  }

  const entry = {
    level,
    classUid,
    hp: hpGain,
    method: method!,
    choices: {
      subclassUid: isStr(raw.subclassUid) ? raw.subclassUid : undefined,
      featUid: raw.feat != null && typeof raw.feat === 'object' && isStr((raw.feat as { uid?: string }).uid) ? (raw.feat as { uid?: string }).uid : undefined,
      hpValue: value ?? undefined,
    },
  };
  const levelUpLog = [...(sheet.levelUpLog ?? []), entry];

  // Apply-time findings (D11) ride the sheet like every validator warning: they join the derived snapshot
  // the level-up stores — the server persists result.sheet.derived as-is, warnings included.
  const rideWarnings = warnings.length ? [...warnings, ...validation.warnings] : validation.warnings;
  const derived = warnings.length ? { ...validation.sheet.derived, warnings: rideWarnings } : validation.sheet.derived;

  return {
    sheet: { build, derived, levelUpLog },
    errors: [],
    warnings: rideWarnings,
  };
}

// endregion
