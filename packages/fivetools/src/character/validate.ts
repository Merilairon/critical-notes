/**
 * The build validator (C1.3): `validateBuild` derives the full sheet from the choices — abilities
 * with method validation, species/background grants, class levels, saves, skills with
 * proficiency/expertise/half, hit points per the per-level method, spell slots (single-class,
 * multiclass, pact), cantrip/known/prepared counts and their change timing, feats and their
 * prerequisites, ASI/epic-boon handling per the ruleset features, and the equipment choices.
 *
 * D11 warn-only (decided (c)): ERRORS are technical only — malformed input, unknown entity uids,
 * out-of-range numbers — and are always returned, never thrown. WARNINGS are rule violations
 * (an illegal choice saves with visible warnings) plus the tier B/C markers carried from the
 * readers. There is no GM-override input: nothing is refused, so nothing can be overridden.
 *
 * Pure and total over arbitrary input; every number is derived (character-rules.md §13), never
 * typed, and an underivable number is an honest gap (null/absent), never a guess.
 *
 * Taxonomy decisions (recorded once, per the QA pass):
 * - `abilities-missing` is an ERROR (no scores at all is malformed input), while a missing
 *   species/background/origin feat is a `creation-step-missing` WARNING (a rule violation under
 *   warn-only); a single unset score is an `ability-score-missing` warning.
 * - An unknown skill name is an ERROR (`unknown-skill` — skills are entity names the build must
 *   spell right), while an unknown language is a WARNING (`language-unknown` — languages are
 *   free-form on the sheet and the standard-list grouping is engine-side, C-13).
 * - `subclass-mismatch` (a subclass of another class) is an ERROR: the uid does not identify a
 *   subclass of that class, which is malformed input, not a rule violation; a missing or early
 *   subclass is a warning.
 * - The build's equipment list records the choices only; the inventory integration (one source of
 *   equipment) is C2.3's, not this validator's.
 * - The manual HP bound `faces + 5` mirrors C1.1's manual sanity bound (a manual gain should sit
 *   near the die + Con; anything beyond is suspect input, reported as an error, never a clamp).
 * - `multiclassPrerequisiteScore ?? 13` guards a ruleset whose typed data carries no score (the
 *   shipped rulesets both carry it: 2024 has 13, 2014 reads the class data instead).
 */
import type { Ruleset } from '../ruleset/index';
import type { ResolvedEntity } from '../dataset/build';
import { readBackground } from './background';
import { readClass } from './class';
import type { CharacterContent } from './content';
import { readFeat } from './feat';
import { int, isStr, key } from './parse';
import { marker, type Marker } from './markers';
import { readSpecies } from './species';
import { readSpell, readItem } from './spell-item';
import { preparedChangeOf, reprepareGate } from './spellcasting';
import { readSubclass } from './subclass';
import type { PactTableRow } from '../ruleset/character';
import type { AdditionalSpells, BackgroundOptions, ClassOptions, LevelPlan, PactLevelRow, SkillChoice, SpeciesOptions, SubclassOptions, ToolGrants } from './types';
import {
  ABILITY_KEYS,
  isAbility,
  type AbilityKey,
  type AbilityScores,
  type BuildError,
  type BuildHpChoice,
  type CharacterBuild,
  type CharacterSheet,
  type DerivedAttack,
  type DerivedCastingClass,
  type DerivedFeature,
  type DerivedGrantedSpell,
  type DerivedSheet,
  type DerivedSpellList,
  type DerivedSpellcasting,
  type DerivedSpellcastingView,
  type SheetWarning,
} from './build';
import { signedNumber } from '../render/format';

export interface BuildValidation {
  /** The sheet for the build as understood: build echoed, derived computed as far as the input allowed. */
  readonly sheet: CharacterSheet;
  /** Technical problems (malformed input): the build was not fully understood. Never thrown. */
  readonly errors: readonly BuildError[];
  /** Rule violations (D11 warn-only) and tier B/C markers, also stored on `sheet.derived.warnings`. */
  readonly warnings: readonly SheetWarning[];
}

/** One parsed class entry of the build, with its options model and its effective pick order. */
interface ParsedClass {
  readonly entry: { classUid: string; subclassUid?: string | null; level: number; order: number };
  readonly options: ClassOptions;
  readonly subclass: SubclassOptions | null;
}

const HP_METHODS = new Set(['average', 'roll', 'manual']);

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** A stable derived warning list: deduplicated, order preserved. */
function pushWarning(list: SheetWarning[], warning: SheetWarning): void {
  const dup = list.some((w) => w.code === warning.code && w.message === warning.message && w.field === warning.field);
  if (!dup) list.push(warning);
}

/** Reader markers become sheet warnings (the tier B/C notes stay visible on the sheet). */
function markerWarnings(markers: readonly Marker[], field?: string, out: SheetWarning[] = []): SheetWarning[] {
  for (const m of markers) {
    pushWarning(out, { code: m.code, message: m.detail ?? m.code, field: m.ref ?? field });
  }
  return out;
}

/** Multiset equality of small integer arrays (the standard-array check). */
function sameMultiset(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.every((v, i) => v === sb[i]);
}

// region input parsing (total: every field is checked before use; problems are errors, never throws)

interface ParsedInput {
  readonly classes: ParsedClass[];
  readonly totalLevel: number;
  readonly firstClass: ParsedClass | null;
  readonly species: SpeciesOptions | null;
  readonly background: BackgroundOptions | null;
  readonly errors: BuildError[];
  readonly warnings: SheetWarning[];
}

/** Resolves the build's entity refs into options models; unknown uids and malformed fields are errors. */
function parseBuild(build: CharacterBuild, ruleset: Ruleset, content: CharacterContent): ParsedInput {
  const errors: BuildError[] = [];
  const warnings: SheetWarning[] = [];
  const raw = Array.isArray(build.classes) ? build.classes : [];
  if (!raw.length) {
    errors.push({ code: 'build-empty', message: 'the build has no class', field: 'classes' });
  }

  const parsed: ParsedClass[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    const e = entry ?? {};
    const classUid = isStr(e.classUid) ? e.classUid : '';
    if (!classUid) {
      errors.push({ code: 'invalid-field', message: 'a class entry has no classUid', field: `classes[${index}].classUid` });
      continue;
    }
    const level = int(e.level);
    if (level == null || level < 1 || level > 20) {
      errors.push({ code: 'out-of-range', message: `class level ${String(e.level)} is not 1 to 20`, field: `classes[${index}].level` });
      continue;
    }
    if (seen.has(classUid)) {
      errors.push({ code: 'duplicate-class', message: 'the same class appears twice', field: `classes[${index}].classUid` });
      continue;
    }
    const entity = content.classes.find((c) => c.uid === classUid);
    if (!entity) {
      errors.push({ code: 'unknown-uid', message: `unknown class ${classUid}`, field: `classes[${index}].classUid` });
      continue;
    }
    const order = int(e.order);
    if (e.order != null && (order == null || order < 0)) {
      errors.push({ code: 'out-of-range', message: `class order ${String(e.order)} is not a position`, field: `classes[${index}].order` });
      continue;
    }
    const options = readClass(entity, content, ruleset);
    markerWarnings(options.markers, classUid, warnings);

    let subclass: SubclassOptions | null = null;
    const subclassUid = e.subclassUid;
    if (typeof subclassUid === 'string' && subclassUid) {
      const subEntity = content.subclasses.find((s) => s.uid === subclassUid);
      if (!subEntity) {
        errors.push({ code: 'unknown-uid', message: `unknown subclass ${subclassUid}`, field: `classes[${index}].subclassUid` });
      } else {
        subclass = readSubclass(subEntity, content);
        if (key(subclass.className) !== key(options.name) || key(subclass.classSource) !== key(options.source)) {
          errors.push({ code: 'subclass-mismatch', message: `${subclass.name} is not a subclass of ${options.name}`, field: `classes[${index}].subclassUid` });
          subclass = null;
        } else {
          markerWarnings(subclass.markers, subclassUid, warnings);
        }
      }
    }
    seen.add(classUid);
    parsed.push({
      entry: { classUid, subclassUid: typeof subclassUid === 'string' ? subclassUid : null, level, order: order ?? index },
      options,
      subclass,
    });
  }
  parsed.sort((a, b) => a.entry.order - b.entry.order || a.entry.classUid.localeCompare(b.entry.classUid));

  const totalLevel = parsed.reduce((sum, c) => sum + c.entry.level, 0);
  if (parsed.length && totalLevel > 20) {
    errors.push({ code: 'level-cap', message: `total level ${totalLevel} is above 20`, field: 'classes' });
  }

  let species: SpeciesOptions | null = null;
  const speciesUid = build.speciesUid;
  if (typeof speciesUid === 'string' && speciesUid) {
    const entity = content.species.find((s) => s.uid === speciesUid);
    if (!entity) {
      errors.push({ code: 'unknown-uid', message: `unknown species ${speciesUid}`, field: 'speciesUid' });
    } else {
      species = readSpecies(entity, ruleset);
      markerWarnings(species.markers, speciesUid, warnings);
    }
  } else if (speciesUid == null) {
    warnings.push({ code: 'creation-step-missing', message: 'no species chosen', field: 'speciesUid' });
  } else {
    errors.push({ code: 'invalid-field', message: 'speciesUid is not a uid', field: 'speciesUid' });
  }

  let background: BackgroundOptions | null = null;
  const backgroundUid = build.backgroundUid;
  if (typeof backgroundUid === 'string' && backgroundUid) {
    const entity = content.backgrounds.find((b) => b.uid === backgroundUid);
    if (!entity) {
      errors.push({ code: 'unknown-uid', message: `unknown background ${backgroundUid}`, field: 'backgroundUid' });
    } else {
      background = readBackground(entity, ruleset);
      markerWarnings(background.markers, backgroundUid, warnings);
    }
  } else if (backgroundUid == null) {
    warnings.push({ code: 'creation-step-missing', message: 'no background chosen', field: 'backgroundUid' });
  } else {
    errors.push({ code: 'invalid-field', message: 'backgroundUid is not a uid', field: 'backgroundUid' });
  }

  return { classes: parsed, totalLevel, firstClass: parsed[0] ?? null, species, background, errors, warnings };
}

// endregion

// region abilities

interface AbilityResult {
  readonly scores: AbilityScores;
  readonly errors: BuildError[];
  readonly warnings: SheetWarning[];
}

/** Parses an ability-score record: every value must be an integer 1 to 30 (schema bound). */
function parseScores(value: unknown, field: string, errors: BuildError[]): AbilityScores | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: AbilityScores = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!isAbility(k)) {
      errors.push({ code: 'invalid-field', message: `${k} is not an ability code`, field: `${field}.${k}` });
      continue;
    }
    if (!isInt(v) || v < 1 || v > 30) {
      errors.push({ code: 'out-of-range', message: `${k} ${String(v)} is not a score 1 to 30`, field: `${field}.${k}` });
      continue;
    }
    out[k] = v;
  }
  return out;
}

/**
 * Fixed ability grants of the build: species increases (per the ruleset feature) and feat
 * increases. A feat's `scores` are its canonical home — counted ONCE here as a grant; they are
 * never also recorded as abilityPicks (that was the 2024 ASI double-count), so base + grants +
 * picks sums each point exactly once.
 */
function fixedGrants(
  species: SpeciesOptions | null,
  ruleset: Ruleset,
  feats: readonly { options: ReturnType<typeof readFeat> | null; entry: { scores?: readonly { ability: string; amount: number }[] } }[],
): { fixed: AbilityScores; errors: BuildError[] } {
  const fixed: AbilityScores = {};
  const errors: BuildError[] = [];
  const add = (ability: string, amount: number, field: string): void => {
    if (!isAbility(ability) || !isInt(amount) || amount < 1 || amount > 2) {
      errors.push({ code: 'out-of-range', message: `${ability} ${String(amount)} is not a grant`, field });
      return;
    }
    fixed[ability as AbilityKey] = (fixed[ability as AbilityKey] ?? 0) + amount;
  };
  if (ruleset.features.speciesAbilityScores && species?.ability) {
    for (const bonus of species.ability.fixed) add(bonus.ability, bonus.amount, 'speciesUid');
  }
  for (const feat of feats) {
    if (feat.options?.ability) for (const bonus of feat.options.ability.fixed) add(bonus.ability, bonus.amount, 'feats');
    for (const pick of feat.entry.scores ?? []) add(pick.ability, pick.amount, 'feats.scores');
  }
  return { fixed, errors };
}

/**
 * Derives the final scores and checks the method (§2). `build.abilities` is the single truth when
 * present; otherwise the final scores are base + grants + the player's recorded picks.
 */
/**
 * Derives the final scores and checks the method (§2). `build.abilities` is the single truth when
 * present; otherwise the final scores are base + grants + the player's recorded picks. When both
 * the stored scores and the base are recorded, a mismatch warns (the stored scores still win) —
 * silent fixture/editor mistakes become visible instead of hiding behind the stored value.
 */
function resolveAbilities(
  build: CharacterBuild,
  ruleset: Ruleset,
  species: SpeciesOptions | null,
  featEntries: readonly { options: ReturnType<typeof readFeat> | null; entry: { scores?: readonly { ability: string; amount: number }[] } }[],
): AbilityResult & { picks: { ability: string; amount: number; level?: number }[] } {
  const errors: BuildError[] = [];
  const warnings: SheetWarning[] = [];
  const base = parseScores(build.baseAbilities, 'baseAbilities', errors);
  const grants = fixedGrants(species, ruleset, featEntries);
  errors.push(...grants.errors);
  const picks: { ability: string; amount: number; level?: number }[] = [];
  for (const [index, pick] of (Array.isArray(build.abilityPicks) ? build.abilityPicks : []).entries()) {
    const ability = key(pick?.ability);
    const amount = int(pick?.amount);
    if (!isAbility(ability) || amount == null || amount < 1 || amount > 2) {
      errors.push({ code: 'out-of-range', message: 'an ability pick is malformed', field: `abilityPicks[${index}]` });
      continue;
    }
    picks.push({ ability, amount, level: int(pick?.level) ?? undefined });
  }

  let scores = parseScores(build.abilities, 'abilities', errors);
  if (scores == null) {
    if (base != null) {
      scores = { ...base };
      for (const [k, v] of Object.entries(grants.fixed)) scores[k as AbilityKey] = (scores[k as AbilityKey] ?? 0) + v;
      for (const pick of picks) scores[pick.ability as AbilityKey] = (scores[pick.ability as AbilityKey] ?? 0) + pick.amount;
    } else {
      errors.push({ code: 'abilities-missing', message: 'the build has no ability scores', field: 'abilities' });
      scores = {};
    }
  } else if (base != null) {
    // §13 consistency: the stored scores win, but a divergence from base + grants + picks warns.
    const expected: AbilityScores = { ...base };
    for (const [k, v] of Object.entries(grants.fixed)) expected[k as AbilityKey] = (expected[k as AbilityKey] ?? 0) + v;
    for (const pick of picks) expected[pick.ability as AbilityKey] = (expected[pick.ability as AbilityKey] ?? 0) + pick.amount;
    for (const ability of ABILITY_KEYS) {
      if (scores[ability] != null && expected[ability] != null && scores[ability] !== expected[ability]) {
        pushWarning(warnings, {
          code: 'abilities-inconsistent',
          message: `${ability} ${scores[ability]} differs from base + grants + picks (${expected[ability]}); the stored score wins`,
          field: `abilities.${ability}`,
        });
      }
    }
  }

  for (const ability of ABILITY_KEYS) {
    if (scores[ability] == null) {
      pushWarning(warnings, { code: 'ability-score-missing', message: `${ability} is not set`, field: `abilities.${ability}` });
    } else if (scores[ability]! > ruleset.character.scoreCap) {
      pushWarning(warnings, { code: 'score-cap', message: `${ability} ${scores[ability]} is above the cap ${ruleset.character.scoreCap}`, field: `abilities.${ability}` });
    }
  }

  // Method check (§2): runs on the recorded base scores; without them the engine says so honestly.
  const method = build.abilityMethod;
  if (method === 'standard' || method === 'pointBuy') {
    if (base == null) {
      pushWarning(warnings, { code: 'method-unchecked', message: `the base scores are not recorded, so ${method} cannot be checked`, field: 'baseAbilities' });
    } else if (method === 'standard') {
      const values = ABILITY_KEYS.map((a) => base[a]).filter((v): v is number => v != null);
      if (!sameMultiset(values, [...ruleset.character.standardArray])) {
        pushWarning(warnings, { code: 'method-violation', message: 'the base scores are not the standard array', field: 'baseAbilities' });
      }
    } else {
      const { budget, min, max, costs } = ruleset.character.pointBuy;
      let spent = 0;
      for (const ability of ABILITY_KEYS) {
        const score = base[ability];
        if (score == null) continue;
        if (score < min || score > max) {
          pushWarning(warnings, { code: 'method-violation', message: `${ability} ${score} is outside ${min} to ${max}`, field: `baseAbilities.${ability}` });
          continue;
        }
        spent += costs[score] ?? 0;
      }
      if (spent > budget) {
        pushWarning(warnings, { code: 'method-violation', message: `the base scores spend ${spent} points, above the ${budget}-point budget`, field: 'baseAbilities' });
      }
    }
  }

  return { scores, errors, warnings, picks };
}

// endregion

// region hit points

interface HpResult {
  readonly hpMax: number | null;
  readonly entries: Map<number, BuildHpChoice>;
  readonly hitDice: { faces: number; count: number }[];
  readonly errors: BuildError[];
  readonly warnings: SheetWarning[];
  readonly log: { level: number; gain: number; method: string }[];
}

/**
 * HP per level (§5): level 1 takes the first class's maximum die + Con; every later level follows
 * its stored method choice — average (die/2 + 1) + Con, a roll (minimum 1) + Con, or a manual gain.
 * Retroactive Con is inherent: the whole pool is recomputed from the current Con modifier. A level
 * with no stored choice contributes nothing and warns (§12: the choice cannot be skipped silently).
 */
function computeHp(build: CharacterBuild, classes: readonly ParsedClass[], totalLevel: number, conMod: number | null): HpResult {
  const errors: BuildError[] = [];
  const warnings: SheetWarning[] = [];
  const entries = new Map<number, BuildHpChoice>();
  for (const [index, raw] of (Array.isArray(build.hpMethod) ? build.hpMethod : []).entries()) {
    const e = raw ?? {};
    const level = int(e.level);
    const method = isStr(e.method) && HP_METHODS.has(e.method) ? (e.method as BuildHpChoice['method']) : null;
    if (level == null || level < 1 || level > 20 || method == null) {
      errors.push({ code: 'out-of-range', message: 'an hp method entry is malformed', field: `hpMethod[${index}]` });
      continue;
    }
    if (entries.has(level)) {
      errors.push({ code: 'duplicate-hp-level', message: `level ${level} has two hp method entries`, field: `hpMethod[${index}]` });
      continue;
    }
    entries.set(level, { level, method, hp: int(e.hp) ?? undefined, classUid: isStr(e.classUid) ? e.classUid : undefined });
  }
  for (const [level] of entries) {
    if (level === 1) errors.push({ code: 'out-of-range', message: 'level 1 takes the maximum die automatically', field: 'hpMethod' });
    else if (level > totalLevel) errors.push({ code: 'out-of-range', message: `an hp method entry exists for level ${level}, above the build's level ${totalLevel}`, field: 'hpMethod' });
  }

  const hitDice: { faces: number; count: number }[] = [];
  for (const c of classes) {
    if (c.options.hd) hitDice.push({ faces: c.options.hd.faces, count: c.entry.level });
  }

  const log: { level: number; gain: number; method: string }[] = [];
  let hpMax: number | null = null;
  const firstFaces = classes[0]?.options.hd?.faces ?? null;
  if (firstFaces == null) {
    pushWarning(warnings, { code: 'unknown-shape', message: `the first class has no hit die`, field: 'hpMax' });
  } else if (conMod == null) {
    pushWarning(warnings, { code: 'ability-score-missing', message: 'con is not set, so hp cannot be computed', field: 'abilities.con' });
  } else {
    hpMax = 0;
    // The class whose die each level uses: the entry's own classUid, else the block order of `classes`.
    const facesAt = (level: number, classUid?: string): number | null => {
      const byUid = classUid ? classes.find((c) => c.entry.classUid === classUid) : undefined;
      if (byUid) return byUid.options.hd?.faces ?? null;
      let remaining = level;
      for (const c of classes) {
        if (remaining <= c.entry.level) return c.options.hd?.faces ?? null;
        remaining -= c.entry.level;
      }
      return null;
    };
    for (let level = 1; level <= totalLevel; level++) {
      const faces = facesAt(level, level === 1 ? undefined : entries.get(level)?.classUid);
      if (faces == null) {
        pushWarning(warnings, { code: 'unknown-shape', message: `no hit die for level ${level}`, field: 'hpMethod' });
        continue;
      }
      if (level === 1) {
        const gain = faces + conMod;
        hpMax += gain;
        log.push({ level, gain, method: 'max' });
        continue;
      }
      const entry = entries.get(level);
      if (!entry) {
        pushWarning(warnings, { code: 'hp-method-missing', message: `level ${level} has no hp method choice`, field: `hpMethod` });
        log.push({ level, gain: 0, method: 'none' });
        continue;
      }
      if (entry.method === 'average') {
        const gain = Math.floor(faces / 2) + 1 + conMod;
        hpMax += gain;
        log.push({ level, gain, method: 'average' });
      } else if (entry.method === 'roll') {
        const value = entry.hp;
        if (value == null || value < 1 || value > faces) {
          errors.push({ code: 'out-of-range', message: `the level ${level} roll ${String(value)} is not 1 to ${faces}`, field: `hpMethod` });
          log.push({ level, gain: 0, method: 'roll' });
          continue;
        }
        const gain = Math.max(1, value + conMod);
        hpMax += gain;
        log.push({ level, gain, method: 'roll' });
      } else {
        const value = entry.hp;
        if (value == null || value < 1 || value > faces + 5) {
          errors.push({ code: 'out-of-range', message: `the level ${level} manual gain ${String(value)} is out of range`, field: 'hpMethod' });
          log.push({ level, gain: 0, method: 'manual' });
          continue;
        }
        hpMax += value;
        log.push({ level, gain: value, method: 'manual' });
      }
    }
  }
  return { hpMax, entries, hitDice, errors, warnings, log };
}

// endregion

// region proficiencies and lists (skills, languages, tools)

/** The skill grants of the build: first class + background + species + multiclass gains. */
function skillSources(classes: readonly ParsedClass[], species: SpeciesOptions | null, background: BackgroundOptions | null): SkillChoice[] {
  const sources: SkillChoice[] = [];
  const first = classes[0];
  if (first) sources.push(first.options.startingProficiencies.skills);
  if (background) sources.push(background.skills);
  if (species) sources.push(species.skills);
  for (const c of classes.slice(1)) sources.push(c.options.multiclassing.proficienciesGained.skills);
  return sources;
}

/**
 * Checks the chosen picks against the grants (§4): every pick must be fixed-granted or fit a
 * choose-list / any-count pool; more picks than the grants allow are a warning (D11), never a block.
 * Returns the remaining offered capacity (any-counts plus unconsumed choose-lists) — the caller
 * decides whether an unconsumed grant is a missing choice (skills, languages) or left open (tools).
 */
function checkListPicks(
  chosen: readonly string[],
  sources: readonly { fixed?: readonly string[]; any?: number; anyStandard?: number; choose?: readonly { from: readonly string[]; count: number }[] }[],
  label: string,
  overCode: string,
  offerCode: string,
  warnings: SheetWarning[],
): number {
  const fixed = new Set(sources.flatMap((s) => [...(s.fixed ?? [])]));
  const pools = sources.flatMap((s) => (s.choose ?? []).map((c) => ({ from: new Set(c.from), left: c.count })));
  let anyLeft = sources.reduce((sum, s) => sum + (s.any ?? 0) + (s.anyStandard ?? 0), 0);
  const seen = new Set<string>();
  for (const pick of chosen) {
    const name = key(pick);
    if (seen.has(name)) {
      pushWarning(warnings, { code: overCode, message: `${pick} is chosen twice`, field: label });
      continue;
    }
    seen.add(name);
    if (fixed.has(name)) continue;
    const pool = pools.find((p) => p.left > 0 && p.from.has(name));
    if (pool) {
      pool.left -= 1;
      continue;
    }
    if (anyLeft > 0) {
      anyLeft -= 1;
      continue;
    }
    pushWarning(warnings, { code: offerCode, message: `no grant offers ${pick}`, field: label });
  }
  return anyLeft + pools.reduce((sum, p) => sum + p.left, 0);
}

// endregion

// region spellcasting

interface SpellCounts {
  readonly cantrips: number;
  readonly known: number | null;
  readonly prepared: number | null;
  readonly knownFixed: number | null;
}

/** Per-class spellcasting values at the class level (counts; slots are computed separately). */
function classSpellCounts(options: ClassOptions, classLevel: number, scores: AbilityScores, totalLevel: number, ruleset: Ruleset): { counts: SpellCounts; change: 'restLong' | 'level' | null; derived: Omit<DerivedSpellcasting, 'slots' | 'pact'> | null } {
  const info = options.spellcasting;
  const rules = ruleset.character;
  const level = (table: readonly number[] | null, at: number): number | null => (table && at >= 1 && at <= table.length ? table[at - 1]! : null);
  const ability = info.ability;
  const abilityKey: AbilityKey | null = isAbility(ability) ? ability : null;
  const mod = abilityKey && scores[abilityKey] != null ? rules.abilityModifier(scores[abilityKey]!) : null;

  const cantrips = level(info.cantrips, classLevel) ?? 0;
  const known = level(info.known, classLevel);
  let prepared: number | null = null;
  if (info.prepared) {
    if (info.prepared.progression) prepared = rules.preparedSpells(info.prepared.progression, classLevel);
    else if (info.prepared.formula && mod != null) prepared = rules.preparedSpellsByFormula(info.prepared.formula, classLevel, mod);
  }
  let knownFixed: number | null = null;
  if (info.knownFixed) {
    knownFixed = info.knownFixed.slice(0, classLevel).reduce((sum, v) => sum + (v ?? 0), 0);
  }
  // C-12: the change timing — one home for the rule since 1.6.2 (preparedChangeOf in spellcasting.ts).
  const change = preparedChangeOf(info, rules);
  const counts = { cantrips, known, prepared, knownFixed };

  let derived: Omit<DerivedSpellcasting, 'slots' | 'pact'> | null = null;
  if (info.progression !== 'none' || info.slotTable || info.cantrips || info.pactTable || info.known || info.prepared || info.knownFixed) {
    derived = {
      classUid: options.uid,
      ability,
      saveDC: mod != null ? rules.spellSaveDC(mod, totalLevel) : null,
      attackBonus: mod != null ? rules.spellAttackBonus(mod, totalLevel) : null,
      cantrips,
      prepared,
      known,
      knownFixed,
      preparedChange: change,
    };
  }
  return { counts, change, derived };
}

// endregion

// region features and non-stacking rules (C-10)

const EXTRA_ATTACK = /extra attack/;
const UNARMORED_DEFENSE = /unarmored defense/;

/** The feature list of the build (levels attained), plus the C-10 non-stacking warnings. */
function collectFeatures(
  classes: readonly ParsedClass[],
  totalLevel: number,
  warnings: SheetWarning[],
): { features: DerivedFeature[]; acFormulaClasses: Set<string> } {
  const features: DerivedFeature[] = [];
  for (const c of classes) {
    for (let level = 1; level <= c.entry.level; level++) {
      // The reader guarantees a complete 20-level plan; the guard keeps totality if it ever does not.
      const plan: LevelPlan | undefined = c.options.levels[level - 1];
      if (!plan) continue;
      for (const grant of plan.features) {
        if (grant.isVariant) continue;
        features.push({ name: grant.ref.name, sourceUid: grant.ref.uid, level, classUid: c.entry.classUid });
      }
      markerWarnings(plan.markers, c.entry.classUid, warnings);
    }
    if (c.subclass) {
      for (const feature of c.subclass.features) {
        if (feature.level <= c.entry.level) {
          features.push({ name: feature.name, sourceUid: feature.uid, level: feature.level, classUid: c.entry.classUid });
        }
      }
    }
  }

  // C-10: Extra Attack does not stack — one grant source is honest, two are a warning.
  const extraAttackClasses = new Set<string>();
  for (const feature of features) {
    if (EXTRA_ATTACK.test(key(feature.name)) && feature.classUid) extraAttackClasses.add(feature.classUid);
  }
  if (extraAttackClasses.size > 1) {
    pushWarning(warnings, {
      code: 'extra-attack-stack',
      message: `${[...extraAttackClasses].join(' and ')} both grant Extra Attack; it does not stack`,
      field: 'features',
    });
  }

  // C-10 / checklist 7: feature AC formulas are book text — the engine derives item AC only.
  const acFormulaClasses = new Set<string>();
  for (const feature of features) {
    if (UNARMORED_DEFENSE.test(key(feature.name)) && feature.classUid) acFormulaClasses.add(feature.classUid);
  }
  if (acFormulaClasses.size > 1) {
    pushWarning(warnings, { code: 'ac-formula-stack', message: 'several classes grant an unarmored-defense AC formula; one applies at a time', field: 'ac' });
  }
  return { features, acFormulaClasses };
}

// endregion

/**
 * Validates a build and derives the sheet. Pure and total: technical problems are returned as
 * `errors` (never thrown), rule violations and carried markers as `warnings`, and the derived
 * numbers stay honest — a number the input does not determine is absent, never guessed.
 */
export function validateBuild(build: CharacterBuild, ruleset: Ruleset, content: CharacterContent): BuildValidation {
  const errors: BuildError[] = [];
  const warnings: SheetWarning[] = [];

  // Total over arbitrary input: a non-object build is a technical error with an empty derivation.
  const safeBuild: CharacterBuild = build != null && typeof build === 'object' ? build : ({ classes: [] } as CharacterBuild);
  if (build == null || typeof build !== 'object' || !Array.isArray(safeBuild.classes)) {
    errors.push({ code: 'invalid-field', message: 'the build is not an object with classes', field: 'build' });
  }

  const parsed = parseBuild(safeBuild, ruleset, content);
  errors.push(...parsed.errors);
  warnings.push(...parsed.warnings);

  const classes = parsed.classes;
  const totalLevel = parsed.totalLevel;
  const rules = ruleset.character;

  // Feats: resolve entities (unknown uid = error), read their options, carry their markers.
  const featEntries: { entry: { uid?: string; name?: string; level?: number; scores?: readonly { ability: string; amount: number }[] }; options: ReturnType<typeof readFeat> | null }[] = [];
  for (const [index, raw] of (Array.isArray(safeBuild.feats) ? safeBuild.feats : []).entries()) {
    const e = raw ?? {};
    const uid = isStr(e.uid) ? e.uid : null;
    const level = int(e.level);
    if (e.level != null && (level == null || level < 1 || level > 20)) {
      errors.push({ code: 'out-of-range', message: `a feat level ${String(e.level)} is not 1 to 20`, field: `feats[${index}].level` });
    }
    if (!uid) {
      if (!isStr(e.name)) errors.push({ code: 'invalid-field', message: 'a feat entry has neither uid nor name', field: `feats[${index}]` });
      featEntries.push({ entry: { name: isStr(e.name) ? e.name : undefined, level: level ?? undefined }, options: null });
      continue;
    }
    const entity = content.feats.find((f) => f.uid === uid);
    if (!entity) {
      errors.push({ code: 'unknown-uid', message: `unknown feat ${uid}`, field: `feats[${index}].uid` });
      featEntries.push({ entry: { uid, level: level ?? undefined }, options: null });
      continue;
    }
    const options = readFeat(entity);
    markerWarnings(options.markers, uid, warnings);
    featEntries.push({ entry: { uid, name: options.name, level: level ?? undefined, scores: e.scores }, options });
  }

  const abilities = resolveAbilities(safeBuild, ruleset, parsed.species, featEntries);
  errors.push(...abilities.errors);
  warnings.push(...abilities.warnings);
  const scores = abilities.scores;

  // The 2024 background's ability increases (§3.2): the placement is a player choice, so it is
  // recorded as picks; the engine checks that the picks exist and match the background's own
  // set/shape/count. The ability block's entries are ALTERNATIVES — the real XPHB backgrounds
  // each carry a +2/+1 weighted option OR a +1/+1/+1 weighted option — so each weighted/counted
  // entry is one alternative shape and the recorded picks must match ONE of them, never their
  // sum (summing them expects 6 points and warns on every book-legal placement). All recorded
  // picks on the background's ability set count as its placement — a miscount warns visibly
  // (D11), it never blocks.
  if (ruleset.features.backgroundAbilityScores && parsed.background?.ability) {
    const ability = parsed.background.ability;
    const from = new Set<string>();
    const shapes: number[][] = [];
    for (const choice of ability.weightedChoices) {
      shapes.push([...choice.weights]);
      for (const a of choice.from) from.add(a);
    }
    for (const choice of ability.countedChoices) {
      shapes.push(Array.from({ length: choice.count }, () => choice.amount));
      for (const a of choice.from) from.add(a);
    }
    if (shapes.length) {
      const recorded = abilities.picks
        .filter((pick) => from.has(pick.ability))
        .map((pick) => pick.amount)
        .sort((a, b) => b - a);
      const alternatives = shapes.map((shape) => [...shape].sort((a, b) => b - a).join(' + '));
      const describe = alternatives.join(' or ');
      if (!recorded.length) {
        pushWarning(warnings, {
          code: 'background-ability-missing',
          message: `the background's ability increases (${describe}) are not recorded`,
          field: 'abilityPicks',
        });
      } else if (!alternatives.includes(recorded.join(' + '))) {
        pushWarning(warnings, {
          code: 'background-ability-shape',
          message: `the background's recorded increases (${recorded.join(' + ')}) do not match its grants (${describe})`,
          field: 'abilityPicks',
        });
      }
    }
  }

  const mods: Partial<Record<AbilityKey, number>> = {};
  for (const ability of ABILITY_KEYS) {
    if (scores[ability] != null) mods[ability] = rules.abilityModifier(scores[ability]!) ?? undefined;
  }
  const conMod = mods.con ?? null;
  const dexMod = mods.dex ?? null;

  const pb = rules.proficiencyBonus(totalLevel);

  // Hit points (§5).
  const hp = computeHp(safeBuild, classes, totalLevel, conMod);
  errors.push(...hp.errors);
  warnings.push(...hp.warnings);

  // Features and the C-10 non-stacking warnings.
  const { features, acFormulaClasses } = collectFeatures(classes, totalLevel, warnings);
  const featureNames = new Set(features.map((f) => key(f.name)));

  // Saving throws (§4): only the first class's two saves are proficient.
  const saves: Record<string, number> = {};
  const proficientSaves = new Set((classes[0]?.options.saves ?? []).map(key));
  if (pb != null) {
    for (const ability of ABILITY_KEYS) {
      if (mods[ability] == null) continue;
      saves[ability] = mods[ability]! + (proficientSaves.has(ability) ? pb : 0);
    }
  }

  // Skills (§4): totals with proficiency/expertise/half; the skill→ability map from the skill entities.
  const skillAbility = new Map<string, string>();
  for (const entity of content.skills) {
    const ability = key(entity.data.ability);
    if (isAbility(ability)) skillAbility.set(key(entity.name), ability);
    else markerWarnings([marker('unparsed-choice', `skill ability: ${entity.name}`)], 'skills', warnings);
  }
  const chosenSkills = (Array.isArray(safeBuild.skills) ? safeBuild.skills : []).map(key);
  const expertiseSkills = (Array.isArray(safeBuild.expertise) ? safeBuild.expertise : []).map(key);
  const halfSkills = (Array.isArray(safeBuild.halfProficiency) ? safeBuild.halfProficiency : []).map(key);
  const skillGrantSources = skillSources(classes, parsed.species, parsed.background);
  const skillPicksLeft = checkListPicks(chosenSkills, skillGrantSources, 'skills', 'skill-over', 'skill-offer', warnings);
  // An offered skill pool the player did not fill is a missing choice (§4): the proficiencies are
  // part of the build, so an unconsumed grant warns.
  if (skillPicksLeft > 0) {
    pushWarning(warnings, { code: 'skill-choices-missing', message: `${skillPicksLeft} skill choices not made`, field: 'skills' });
  }
  // A fixed grant is not a choice: the granted skills are proficient whether or not the build lists them.
  const grantedSkills = [...new Set([...chosenSkills, ...skillGrantSources.flatMap((s) => [...(s.fixed ?? [])])])];
  for (const skill of [...chosenSkills, ...expertiseSkills, ...halfSkills]) {
    if (!skillAbility.has(skill) && !content.skills.some((s) => key(s.name) === skill)) {
      errors.push({ code: 'unknown-skill', message: `unknown skill ${skill}`, field: 'skills' });
    }
  }
  for (const skill of expertiseSkills) {
    if (!chosenSkills.includes(skill)) {
      pushWarning(warnings, { code: 'expertise-without-proficiency', message: `expertise in ${skill} without proficiency`, field: 'expertise' });
    }
  }
  const skills: Record<string, number> = {};
  const computeSkill = (name: string, proficiency: 'none' | 'half' | 'proficient' | 'expertise'): void => {
    const ability = skillAbility.get(name);
    if (ability == null || mods[ability as AbilityKey] == null || pb == null) return;
    const total = rules.skillTotal(mods[ability as AbilityKey]!, proficiency, totalLevel);
    if (total != null) skills[name] = total;
  };
  for (const skill of new Set([...grantedSkills, ...expertiseSkills, ...halfSkills, 'perception'])) {
    computeSkill(
      skill,
      expertiseSkills.includes(skill)
        ? 'expertise'
        : grantedSkills.includes(skill)
          ? 'proficient'
          : halfSkills.includes(skill)
            ? 'half'
            : 'none',
    );
  }
  const passivePerception = skills['perception'] != null ? rules.passiveScore(skills['perception']) : null;

  // Languages and tools (§3): counts against the grants; the 2024 free choices apply once (C-15).
  const chosenLanguages = (Array.isArray(safeBuild.languages) ? safeBuild.languages : []).map(key);
  const languageSources = [
    ...(parsed.species ? [parsed.species.languages] : []),
    ...(parsed.background ? [parsed.background.languages] : []),
  ];
  // The 2024 free choices appear on both the species and the background; they apply once per character.
  const freeLanguageChoice = Math.max(0, ...languageSources.map((s) => s.freeChoice));
  const languagePicksLeft = checkListPicks(
    chosenLanguages,
    [
      ...languageSources.map((s) => ({ fixed: s.fixed, any: s.anyStandard, choose: s.choose })),
      ...(freeLanguageChoice ? [{ fixed: [] as string[], any: freeLanguageChoice, choose: [] }] : []),
    ],
    'languages',
    'language-over',
    'language-over',
    warnings,
  );
  // Unchosen language grants warn: the 2014 background's two picks, a species' anyStandard count,
  // and the 2024 two free choices are all required choices (C-15).
  if (languagePicksLeft > 0) {
    pushWarning(warnings, { code: 'language-choices-missing', message: `${languagePicksLeft} language choices not made`, field: 'languages' });
  }
  for (const language of chosenLanguages) {
    if (!content.languages.some((l) => key(l.name) === language)) {
      pushWarning(warnings, { code: 'language-unknown', message: `${language} is not a known language`, field: 'languages' });
    }
  }
  // Tools (§4): first class + background + species + the multiclass gains; over-picks warn, an
  // empty tool list does not (the names are free-form and nothing is lost by leaving them open).
  // A ToolGrants block carries its "any" pools as separate counts; they all widen the allowance.
  const toolSource = (t: ToolGrants) => ({
    fixed: t.items,
    any: t.anyArtisansTool + t.anyGamingSet + t.anyMusicalInstrument,
    choose: t.choose,
  });
  const chosenTools = (Array.isArray(safeBuild.tools) ? safeBuild.tools : []).map(key);
  checkListPicks(
    chosenTools,
    [
      ...(classes[0] ? [toolSource(classes[0].options.startingProficiencies.tools)] : []),
      ...(parsed.species ? [toolSource(parsed.species.tools)] : []),
      ...(parsed.background ? [toolSource(parsed.background.tools)] : []),
      ...classes.slice(1).map((c) => toolSource(c.options.multiclassing.proficienciesGained.tools)),
    ],
    'tools',
    'tool-over',
    'tool-over',
    warnings,
  );

  // Spellcasting (§7): per-class counts, slots single/multiclass, pact separate.
  const spellcasting: DerivedSpellcasting[] = [];
  let cantripCount = 0;
  let knownTotal = 0;
  let hasKnown = false;
  const grantedNames = new Set<string>();
  const grantedSpells: DerivedGrantedSpell[] = [];
  const collectGranted = (additional: AdditionalSpells | null, atLevel: number, from: DerivedGrantedSpell['from']): void => {
    if (!additional) return;
    for (const group of additional.groups) {
      for (const kind of ['known', 'prepared', 'innate'] as const) {
        const byLevel = group[kind];
        if (!byLevel) continue;
        for (const [levelKey, names] of Object.entries(byLevel)) {
          if (levelKey === '_' || (Number(levelKey) <= atLevel && Number.isFinite(Number(levelKey)))) {
            for (const name of names) {
              grantedNames.add(key(name));
              grantedSpells.push({ name, from, kind });
            }
          }
        }
      }
    }
  };
  /** The reader's pact rows → the ruleset's table shape; a row with null cells is a malformed table. */
  const pactRows = (table: readonly PactLevelRow[]): PactTableRow[] | null => {
    const rows = table.map((r) => (r.slots != null && r.slotLevel != null ? { slots: r.slots, slotLevel: r.slotLevel } : null));
    return rows.every((r): r is PactTableRow => r != null) ? rows : null;
  };

  const nonPactCasters: { options: ClassOptions; levels: number; progression: 'full' | 'half' | 'third' }[] = [];
  let pact: { slots: number; slotLevel: number } | null = null;
  /** 1.6.3 (C8.4 review): class uids whose class data marks prepared casting (a progression or a
   * formula) — independent of whether the count could be derived. A formula caster whose casting
   * score is not filled yet still owns its preparedByClass key; the unset score reports honestly as
   * ability-score-missing, never as a false spell-prepared-class-unknown. */
  const preparedMarked = new Set<string>();
  for (const c of classes) {
    const info = c.options.spellcasting;
    if (info.prepared) preparedMarked.add(c.entry.classUid);
    const { counts, derived } = classSpellCounts(c.options, c.entry.level, scores, totalLevel, ruleset);
    cantripCount += counts.cantrips;
    if (counts.known != null) {
      hasKnown = true;
      knownTotal += counts.known;
    }
    collectGranted(c.options.additionalSpells, c.entry.level, 'class');
    if (c.subclass) collectGranted(c.subclass.additionalSpells, c.entry.level, 'subclass');

    if (info.progression === 'pact') {
      const rows = info.pactTable ? pactRows(info.pactTable) : null;
      pact = rows ? rules.pactMagic(rows, c.entry.level) : null;
      if (info.pactTable && !pact) markerWarnings([marker('unknown-shape', 'pact table')], c.entry.classUid, warnings);
      // A pact caster's cantrips sit in the pact table row, not in `cantripProgression`.
      const rawRow = info.pactTable?.[c.entry.level - 1] ?? null;
      cantripCount += rawRow?.cantrips ?? 0;
      if (derived && rawRow?.cantrips != null) (derived as { cantrips: number }).cantrips = rawRow.cantrips;
    } else if (info.progression === 'full' || info.progression === 'half' || info.progression === 'third') {
      nonPactCasters.push({ options: c.options, levels: c.entry.level, progression: info.progression });
    }

    if (derived) spellcasting.push({ ...derived, slots: null, pact: info.progression === 'pact' ? pact : null });
  }
  if (parsed.species) collectGranted(parsed.species.additionalSpells, totalLevel, 'species');
  for (const feat of featEntries) if (feat.options) collectGranted(feat.options.additionalSpells, totalLevel, 'feat');

  // Slots: one non-pact caster keeps its own table; several share the multiclass table (§7.1).
  let slots: number[] = [];
  if (nonPactCasters.length === 1) {
    const only = nonPactCasters[0]!;
    slots = only.options.spellcasting.slotTable ? (rules.classSpellSlots(only.options.spellcasting.slotTable, only.levels) ?? []) : [];
  } else if (nonPactCasters.length > 1) {
    const casterLevel = rules.multiclassCasterLevel(nonPactCasters.map((c) => ({ levels: c.levels, progression: c.progression })));
    slots = casterLevel != null ? [...(rules.multiclassSpellSlots(casterLevel) ?? [])] : [];
  }
  // Slots per class entry: a lone non-pact caster keeps its own table; the shared table otherwise.
  for (const entry of spellcasting) {
    if (entry.pact == null && nonPactCasters.some((c) => c.options.uid === entry.classUid)) {
      (entry as { slots: readonly number[] }).slots = slots;
    }
  }

  // The chosen spell lists (§7.2): uids must resolve (error), membership and counts warn.
  const spellsBlock = safeBuild.spells ?? {};
  const chosenCantrips = (Array.isArray(spellsBlock.cantrips) ? spellsBlock.cantrips : []).filter(isStr);
  const chosenKnown = (Array.isArray(spellsBlock.known) ? spellsBlock.known : []).filter(isStr);
  const flatPrepared = (Array.isArray(spellsBlock.prepared) ? spellsBlock.prepared : []).filter(isStr);

  // 1.6.3 (D41): per-class prepared lists. `preparedByClass` is the new truth — each prepared-casting
  // class owns its list, keyed by class uid. A legacy flat `prepared` list reads through the migration
  // rule: a single prepared-casting class inherits it silently; a multiclass flat list maps to the
  // FIRST prepared-casting class with an honest warning. The read answers per class, so every list is
  // validated against its own class's count and change timing.
  const preparedCasters = spellcasting.filter((s) => s.prepared != null);
  const classNameOf = (classUid: string): string => classes.find((c) => c.entry.classUid === classUid)?.options.name ?? classUid;
  const mapRaw = spellsBlock.preparedByClass;
  const mapEntries: [string, string[]][] =
    mapRaw != null && typeof mapRaw === 'object' && !Array.isArray(mapRaw)
      ? Object.entries(mapRaw as Record<string, unknown>).map(([k, v]) => [k, (Array.isArray(v) ? v : []).filter(isStr)])
      : [];
  const hasMap = mapEntries.length > 0;
  /** classUid → the class's own prepared uids after the migration read. */
  const preparedLists = new Map<string, string[]>();
  if (hasMap) {
    for (const caster of preparedCasters) {
      preparedLists.set(caster.classUid, mapEntries.find(([k]) => k === caster.classUid)?.[1] ?? []);
    }
    for (const [k] of mapEntries) {
      // The class data's marking decides, not the derived count (C8.4 review): a formula caster
      // whose casting score is unset still owns its key — the unset score is ability-score-missing's
      // honest report, not a false class-unknown here.
      if (!preparedMarked.has(k)) {
        pushWarning(warnings, {
          code: 'spell-prepared-class-unknown',
          message: `${classNameOf(k)} is not a prepared-casting class of this build; its prepared list is not counted`,
          field: `spells.preparedByClass.${k}`,
        });
      }
    }
    if (flatPrepared.length) {
      pushWarning(warnings, {
        code: 'spell-prepared-legacy-map',
        message: 'a shared prepared list is stored beside the per-class lists; the per-class lists win',
        field: 'spells.prepared',
      });
    }
  } else if (flatPrepared.length && preparedCasters.length === 1) {
    // The migration rule's silent leg: one prepared-casting class inherits the stored flat list.
    preparedLists.set(preparedCasters[0]!.classUid, flatPrepared);
  } else if (flatPrepared.length && preparedCasters.length > 1) {
    preparedLists.set(preparedCasters[0]!.classUid, flatPrepared);
    pushWarning(warnings, {
      code: 'spell-prepared-legacy-map',
      message: `the shared prepared list is read as ${classNameOf(preparedCasters[0]!.classUid)}'s own list (per-class lists since 1.6.3); the other classes' lists read empty`,
      field: 'spells.prepared',
    });
  }
  /** Every stored prepared uid — membership and unknown-uid checks cover all of them, including a
   *  flat list stored beside a map (its uids are not counted, but they are still checked). */
  const chosenPrepared = hasMap ? [...new Set([...mapEntries.flatMap(([, v]) => v), ...flatPrepared])] : flatPrepared;
  /** The field a per-class finding points at: the storage the list actually lives in. */
  const preparedFieldOf = (classUid: string): string => (hasMap ? `spells.preparedByClass.${classUid}` : 'spells.prepared');

  // 1.6.2 (D38) / 1.6.3 (D41): the mixed-timing marker belongs to legacy flat-list builds only — one
  // shared list serves them all, and a re-prepare edits it for every class (the shared gate's 'warned'
  // state; every write path stays warn-only, D11). A build that stores per-class lists gates each list
  // by its own class's timing and never carries the compromise.
  if (!hasMap && reprepareGate(spellcasting.map((s) => ({ prepared: s.prepared, preparedChange: s.preparedChange }))) === 'warned') {
    pushWarning(warnings, {
      code: 'spell-timing-mixed',
      message: 'prepared lists mix change timings (some re-prepare on a long rest, others change only on level-up); one shared list serves them all',
      field: 'spells.prepared',
    });
  }
  const classUids = new Set(classes.map((c) => c.entry.classUid));
  const maxSlotLevel = slots.reduce((max, count, i) => (count > 0 ? i + 1 : max), 0);
  const pactSlotLevel = pact?.slotLevel ?? 0;
  const highestAvailable = Math.max(maxSlotLevel, pactSlotLevel);
  const checkSpell = (uid: string, field: string): { level: number | null; onList: boolean } | null => {
    const entity = content.spells.find((s) => s.uid === uid);
    if (!entity) {
      errors.push({ code: 'unknown-uid', message: `unknown spell ${uid}`, field });
      return null;
    }
    const options = readSpell(entity);
    markerWarnings(options.markers, uid, warnings);
    const onList = options.classes.some((c) => classUids.has(c.uid)) || grantedNames.has(key(options.name));
    if (!onList) pushWarning(warnings, { code: 'spell-not-on-list', message: `${options.name} is not on a class list of this build`, field });
    if (options.level != null && options.level > 0 && options.level > highestAvailable) {
      pushWarning(warnings, { code: 'spell-level-unavailable', message: `${options.name} is level ${options.level}; the build has no slot above ${highestAvailable}`, field });
    }
    return { level: options.level, onList };
  };
  for (const uid of chosenCantrips) checkSpell(uid, 'spells.cantrips');
  for (const uid of chosenKnown) checkSpell(uid, 'spells.known');
  for (const uid of chosenPrepared) {
    // A per-class list's membership finding points at the class that owns the uid (the first map
    // entry carrying it); a legacy flat list's findings keep the flat field.
    const owner = hasMap ? mapEntries.find(([, v]) => v.includes(uid))?.[0] : undefined;
    checkSpell(uid, owner != null ? `spells.preparedByClass.${owner}` : 'spells.prepared');
  }
  if (chosenCantrips.length > cantripCount) {
    pushWarning(warnings, { code: 'cantrip-over', message: `${chosenCantrips.length} cantrips chosen, ${cantripCount} granted`, field: 'spells.cantrips' });
  }
  if (hasKnown) {
    if (chosenKnown.length > knownTotal) {
      pushWarning(warnings, { code: 'spell-known-over', message: `${chosenKnown.length} spells known, ${knownTotal} granted`, field: 'spells.known' });
    } else if (chosenKnown.length < knownTotal) {
      pushWarning(warnings, { code: 'spell-known-missing', message: `${knownTotal - chosenKnown.length} known-spell choices missing (the list changes only on level-up)`, field: 'spells.known' });
    }
  }
  // The wizard-style fixed known count (the spellbook) is a full list: entries not recorded warn.
  const knownFixedTotal = spellcasting.reduce((sum, s) => sum + (s.knownFixed ?? 0), 0);
  if (knownFixedTotal > chosenKnown.length) {
    pushWarning(warnings, { code: 'spellbook-missing', message: `the spellbook holds ${knownFixedTotal} spells; ${chosenKnown.length} are recorded`, field: 'spells.known' });
  }
  // 1.6.2 (C7.1) / 1.6.3 (D41): a spellbook caster prepares only from the recorded book, checked
  // against ITS OWN prepared list. When the book IS recorded, a prepared uid outside it warns; an
  // unrecorded book is already spellbook-missing's honest gap — no per-spell double report on top
  // of it (the golden wizards record no book and must not carry N extra warnings).
  if (chosenKnown.length > 0) {
    const inBook = new Set(chosenKnown);
    for (const caster of spellcasting.filter((s) => (s.knownFixed ?? 0) > 0)) {
      for (const uid of preparedLists.get(caster.classUid) ?? []) {
        if (inBook.has(uid)) continue;
        const entity = content.spells.find((s) => s.uid === uid);
        if (!entity) continue; // unknown uids are checkSpell's error, not this warning
        pushWarning(warnings, {
          code: 'spell-prepared-not-in-book',
          message: `${readSpell(entity).name} is prepared but not in the recorded spellbook`,
          field: preparedFieldOf(caster.classUid),
        });
      }
    }
  }
  // 1.6.3 (D41): prepared counts are per class — each list is validated against the count of the
  // class that owns it, and the missing-warning's advice follows that class's own change timing
  // (C-12), not a summed total.
  for (const caster of preparedCasters) {
    const list = preparedLists.get(caster.classUid) ?? [];
    const field = preparedFieldOf(caster.classUid);
    const name = classNameOf(caster.classUid);
    if (list.length > caster.prepared!) {
      pushWarning(warnings, { code: 'spell-prepared-over', message: `${name}: ${list.length} spells prepared, ${caster.prepared} granted`, field });
    } else if (list.length < caster.prepared!) {
      const advice = caster.preparedChange === 'level' ? 'the list changes only on level-up' : 're-prepare on a long rest';
      pushWarning(warnings, {
        code: 'spell-prepared-missing',
        message: `${name}: ${caster.prepared! - list.length} prepared-spell choices missing (${advice})`,
        field,
      });
    }
  }

  // Fighting style, invocations and the pact (§8/C-8, §7.1): offers come from the gained features'
  // C-8 offer map; the invocation count comes from the pact table row of the class's level.
  const offeredTypes = new Map<string, { name: string; source: string; uid: string }[]>();
  for (const c of classes) {
    for (let level = 1; level <= c.entry.level; level++) {
      const plan = c.options.levels[level - 1];
      if (!plan) continue;
      for (const grant of plan.features) {
        for (const offer of grant.offers) {
          for (const type of offer.featureTypes) {
            offeredTypes.set(type, [...(offeredTypes.get(type) ?? []), ...offer.options]);
          }
        }
      }
    }
  }
  const fightingStyle = isStr(spellsBlock.fightingStyle) ? key(spellsBlock.fightingStyle) : null;
  if (fightingStyle) {
    const offered = [...offeredTypes.entries()]
      .filter(([type]) => type.toLowerCase().startsWith('fs'))
      .flatMap(([, options]) => options);
    const known = offered.some((o) => o.uid === spellsBlock.fightingStyle || key(o.name) === fightingStyle);
    if (!known) {
      pushWarning(warnings, {
        code: 'fighting-style-unoffered',
        message: offered.length ? `the fighting style ${spellsBlock.fightingStyle} is not offered by a gained feature` : `no gained feature offers a fighting style`,
        field: 'spells.fightingStyle',
      });
    }
  }
  const pactPick = isStr(spellsBlock.pact) ? spellsBlock.pact : null;
  if (pactPick) {
    const offered = [...offeredTypes.entries()]
      .filter(([type]) => key(type) === 'pb')
      .flatMap(([, options]) => options);
    if (!offered.some((o) => o.uid === pactPick || key(o.name) === key(pactPick))) {
      pushWarning(warnings, { code: 'pact-unoffered', message: `the pact ${pactPick} is not offered by a gained feature`, field: 'spells.pact' });
    }
  }
  const invocations = (Array.isArray(spellsBlock.invocations) ? spellsBlock.invocations : []).filter(isStr);
  if (invocations.length) {
    // The pact table's invocation column of each pact class at its level is the allowance.
    const pactInvocations = classes.reduce((sum, c) => {
      const row = c.options.spellcasting.pactTable?.[c.entry.level - 1];
      return sum + (row?.invocations ?? 0);
    }, 0);
    if (invocations.length > pactInvocations) {
      pushWarning(warnings, { code: 'invocation-over', message: `${invocations.length} invocations chosen, ${pactInvocations} granted`, field: 'spells.invocations' });
    }
  }

  // Subclass (§9): the choice must exist by its level — missing or early is a warning, not a block.
  for (const c of classes) {
    const subclassLevel = c.options.levels.find((l) => l.subclassChoice)?.level ?? null;
    const hasSubclass = c.entry.subclassUid != null && c.subclass != null;
    if (subclassLevel != null && c.entry.level >= subclassLevel && !hasSubclass) {
      pushWarning(warnings, { code: 'subclass-missing', message: `${c.options.name} reached level ${subclassLevel} with no subclass chosen`, field: 'classes' });
    }
    if (subclassLevel != null && hasSubclass && c.entry.level < subclassLevel) {
      pushWarning(warnings, { code: 'subclass-early', message: `the subclass is chosen at level ${subclassLevel}, before level ${c.entry.level}`, field: 'classes' });
    }
  }

  // Feats (§8): prerequisites, repeatables, the origin feat at level 1, the background's grant.
  // Class levels map to character levels through the class order (the same block order the HP
  // uses), because picks and feats are recorded at CHARACTER level (applyLevelUp writes
  // totalLevel + 1).
  const classOffsets = new Map<string, number>();
  let levelsBefore = 0;
  for (const c of classes) {
    classOffsets.set(c.entry.classUid, levelsBefore);
    levelsBefore += c.entry.level;
  }
  // The character levels at which a feat may be taken: the classes' ASI/feat-offer levels (2014:
  // the optional variant replaces the ASI with a feat; 2024: the ASI level grants one), plus the
  // epic-boon level. Origin feats sit at level 1 (checked separately, `origin-feat-level`).
  const featOfferLevels = new Set<number>();
  for (const c of classes) {
    const offset = classOffsets.get(c.entry.classUid) ?? 0;
    for (let classLevel = 1; classLevel <= c.entry.level; classLevel++) {
      const plan = c.options.levels[classLevel - 1];
      if (!plan) continue;
      if (plan.asi || plan.featOffers.length) featOfferLevels.add(offset + classLevel);
    }
    if (ruleset.features.epicBoonLevel != null && c.entry.level >= ruleset.features.epicBoonLevel) {
      featOfferLevels.add(offset + ruleset.features.epicBoonLevel);
    }
  }
  const totalForFeats = totalLevel;
  const takenFeats = new Map<string, number>();
  for (const feat of featEntries) {
    if (!feat.options || !feat.entry.uid) continue;
    const uid = feat.entry.uid;
    takenFeats.set(uid, (takenFeats.get(uid) ?? 0) + 1);
    const alternatives = feat.options.prerequisites;
    const level = feat.entry.level;
    if (alternatives.length) {
      const met = alternatives.some((alt) =>
        alt.parts.every((part) => {
          if (part.kind === 'level') return totalForFeats >= part.level;
          if (part.kind === 'ability') return (scores[part.ability as AbilityKey] ?? -99) >= part.score;
          if (part.kind === 'feature') return part.names.some((n) => featureNames.has(key(n)));
          return false;
        }),
      );
      if (!met) {
        pushWarning(warnings, { code: 'feat-prerequisite', message: `${feat.options.name} has an unmet prerequisite`, field: `feats` });
      }
      for (const alt of alternatives) {
        for (const part of alt.parts) {
          if (part.kind === 'unparsed') markerWarnings([part.marker], 'feats', warnings);
        }
      }
    }
    // A feat recorded at a character level that grants none is not silently accepted: under the
    // 2014 optional variant feats replace ASIs, in 2024 they come from ASI levels, 19 and level 1.
    if (level != null && !feat.options.categories.includes('O') && !featOfferLevels.has(level)) {
      pushWarning(warnings, { code: 'feat-unexpected-level', message: `${feat.options.name} is recorded at character level ${level}, which grants no feat`, field: 'feats' });
    }
    // Score picks recorded with a feat must fit the feat's own ability budget (fixed + weighted
    // weights + counted count×amount — the 2024 ASI feat's +2/+1+1 shape); three +2s from one
    // ASI are a visible violation, not a silent pass.
    if (feat.entry.scores?.length && feat.options.ability) {
      const budget =
        feat.options.ability.fixed.reduce((sum, b) => sum + b.amount, 0) +
        feat.options.ability.weightedChoices.reduce((sum, w) => sum + w.weights.reduce((a, b) => a + b, 0), 0) +
        feat.options.ability.countedChoices.reduce((sum, c) => sum + c.count * c.amount, 0);
      const recorded = feat.entry.scores.reduce((sum, p) => sum + (int(p?.amount) ?? 0), 0);
      if (recorded > budget) {
        pushWarning(warnings, { code: 'asi-shape', message: `${feat.options.name}'s score picks (${recorded} points) exceed its budget (${budget})`, field: 'feats' });
      }
    } else if (feat.entry.scores?.length && !feat.options.ability) {
      pushWarning(warnings, { code: 'asi-shape', message: `${feat.options.name} grants no score increases, but score picks are recorded`, field: 'feats' });
    }
    if (level != null && level > 1 && feat.options.categories.includes('O')) {
      pushWarning(warnings, { code: 'origin-feat-level', message: `${feat.options.name} is an origin feat, taken at level ${level}`, field: 'feats' });
    }
  }
  for (const [uid, count] of takenFeats) {
    const feat = featEntries.find((f) => f.entry.uid === uid)?.options;
    if (feat && count > 1 && !feat.repeatable) {
      pushWarning(warnings, { code: 'feat-repeat', message: `${feat.name} is taken ${count} times and is not repeatable`, field: 'feats' });
    }
  }
  // The 2024 origin feat the background grants (and a species's extra choice) must be on the build.
  if (ruleset.features.backgroundFeat && parsed.background?.originFeat) {
    const uid = parsed.background.originFeat.uid;
    if (!featEntries.some((f) => f.entry.uid === uid)) {
      pushWarning(warnings, { code: 'creation-step-missing', message: `the background's origin feat ${parsed.background.originFeat.name} is not on the build`, field: 'feats' });
    }
  }
  if (parsed.species?.originFeat && !featEntries.some((f) => f.options?.categories.includes('O'))) {
    pushWarning(warnings, { code: 'creation-step-missing', message: `the species's origin feat choice is not on the build`, field: 'feats' });
  }

  // ASI and the epic boon (§8): class levels map to character levels through `classOffsets`
  // above; picks and feats are recorded at CHARACTER level, so every check keys on it.
  const picksByLevel = new Map<number, number[]>(); // character level → pick amounts
  for (const pick of abilities.picks) {
    if (pick.level != null) picksByLevel.set(pick.level, [...(picksByLevel.get(pick.level) ?? []), pick.amount]);
  }
  const featsByLevel = new Map<number, string[]>();
  for (const feat of featEntries) {
    if (feat.entry.level != null && feat.options) {
      featsByLevel.set(feat.entry.level, [...(featsByLevel.get(feat.entry.level) ?? []), ...feat.options.categories]);
    }
  }
  for (const c of classes) {
    const offset = classOffsets.get(c.entry.classUid) ?? 0;
    for (let classLevel = 1; classLevel <= c.entry.level; classLevel++) {
      const plan = c.options.levels[classLevel - 1];
      if (!plan) continue;
      const charLevel = offset + classLevel;
      const picked = picksByLevel.has(charLevel) || featsByLevel.has(charLevel);
      if (plan.asi && !ruleset.features.asiIsFeat && !picked) {
        pushWarning(warnings, { code: 'asi-unrecorded', message: `character level ${charLevel} grants an Ability Score Improvement; none is recorded`, field: 'abilities' });
      } else if (plan.asi && !ruleset.features.asiIsFeat && picksByLevel.has(charLevel)) {
        // The 2014 ASI shape: +2 to one score, or +1 to two scores (§8).
        const amounts = [...(picksByLevel.get(charLevel) ?? [])].sort((a, b) => b - a);
        if (amounts.join() !== '2' && amounts.join() !== '1,1') {
          pushWarning(warnings, { code: 'asi-shape', message: `the Ability Score Improvement at character level ${charLevel} is +2 or +1 and +1 (recorded: ${amounts.join(' + ')})`, field: 'abilityPicks' });
        }
      }
      if (plan.featOffers.length && !picked) {
        pushWarning(warnings, { code: 'asi-unrecorded', message: `character level ${charLevel} grants a feat; none is recorded`, field: 'feats' });
      }
      if (ruleset.features.epicBoonLevel === charLevel && !(featsByLevel.get(charLevel) ?? []).includes('EB')) {
        pushWarning(warnings, { code: 'epic-boon-unrecorded', message: `character level ${charLevel} grants an epic boon; none is recorded`, field: 'feats' });
      }
    }
  }

  // Multiclassing (§10): prerequisites per the ruleset's rule; proficiencies gained are a preview
  // of the level-up plan, not extra sheet state.
  for (const c of classes.slice(1)) {
    const mc = c.options.multiclassing;
    if (rules.multiclassPrerequisites === 'classRequirements') {
      const unmet = mc.requirements.all.filter((r) => (scores[r.ability as AbilityKey] ?? -99) < r.score);
      const anyGroupsUnmet = mc.requirements.anyOf.filter((group) => !group.some((r) => (scores[r.ability as AbilityKey] ?? -99) >= r.score));
      if (unmet.length || anyGroupsUnmet.length || (!mc.requirements.all.length && !mc.requirements.anyOf.length)) {
        if (mc.requirements.all.length || mc.requirements.anyOf.length) {
          pushWarning(warnings, { code: 'multiclass-prerequisite', message: `${c.options.name} has an unmet multiclass prerequisite`, field: 'classes' });
        } else {
          pushWarning(warnings, { code: 'multiclass-prerequisite-unknown', message: `${c.options.name} carries no prerequisite data`, field: 'classes' });
        }
      }
    } else {
      const score = rules.multiclassPrerequisiteScore;
      const newMet = mc.primaryAbilities.some((a) => (scores[a as AbilityKey] ?? -99) >= (score ?? 13));
      const currentMet = classes
        .filter((other) => other !== c)
        .every((other) => other.options.primaryAbilities.some((a) => (scores[a as AbilityKey] ?? -99) >= (score ?? 13)));
      if (!newMet || !currentMet) {
        if (!mc.primaryAbilities.length) {
          pushWarning(warnings, { code: 'multiclass-prerequisite-unknown', message: `${c.options.name} carries no primary-ability data`, field: 'classes' });
        } else {
          pushWarning(warnings, { code: 'multiclass-prerequisite', message: `${c.options.name} has an unmet multiclass prerequisite (primary ability ${score ?? 13})`, field: 'classes' });
        }
      }
    }
  }

  // Equipment (§11): the choice structure against the class's data shape; C-11 free text warns.
  const equipment = (Array.isArray(safeBuild.equipment) ? safeBuild.equipment : []).filter((e): e is { uid?: string; name?: string; count?: number } => e != null && typeof e === 'object');
  for (const [index, entry] of equipment.entries()) {
    if (entry.uid != null) {
      if (!isStr(entry.uid)) {
        errors.push({ code: 'invalid-field', message: 'an equipment uid is not a string', field: `equipment[${index}].uid` });
      } else if (!content.items.some((i) => i.uid === entry.uid)) {
        errors.push({ code: 'unknown-uid', message: `unknown item ${entry.uid}`, field: `equipment[${index}].uid` });
      }
    } else if (entry.name != null) {
      markerWarnings([marker('special-equipment', isStr(entry.name) ? entry.name : 'equipment')], 'equipment', warnings);
    }
    const count = int(entry.count);
    if (entry.count != null && (count == null || count < 0 || count > 99)) {
      errors.push({ code: 'out-of-range', message: `an equipment count ${String(entry.count)} is out of range`, field: `equipment[${index}].count` });
    }
  }
  const firstClassOptions = classes[0]?.options ?? null;
  const equipmentChoice = safeBuild.equipmentChoice;
  if (equipmentChoice != null && typeof equipmentChoice === 'object' && firstClassOptions) {
    const shape = firstClassOptions.startingEquipment.shape;
    if (shape === 'classic') {
      const lines = firstClassOptions.startingEquipment.lines.filter((line) => Object.keys(line.options).length > 0);
      const picks = equipmentChoice.lines ?? {};
      for (const [index, line] of lines.entries()) {
        const pick = picks[String(index)];
        if (pick == null) {
          if (equipmentChoice.gold == null) {
            pushWarning(warnings, { code: 'equipment-line-missing', message: `equipment line ${index + 1} has no choice`, field: 'equipmentChoice' });
          }
          continue;
        }
        if (!isStr(pick) || !(pick in line.options)) {
          pushWarning(warnings, { code: 'equipment-line-unknown', message: `equipment line ${index + 1}: ${String(pick)} is not an option`, field: 'equipmentChoice' });
        }
      }
    } else if (shape === 'modern') {
      const kit = equipmentChoice.kit;
      if (kit == null) {
        pushWarning(warnings, { code: 'equipment-kit-missing', message: 'no equipment kit chosen', field: 'equipmentChoice' });
      } else if (!firstClassOptions.startingEquipment.kits.some((k) => k.label === kit)) {
        pushWarning(warnings, { code: 'equipment-kit-unknown', message: `equipment kit ${kit} is not offered`, field: 'equipmentChoice' });
      }
    }
    if (equipmentChoice.gold != null && !firstClassOptions.startingEquipment.goldAlternative) {
      pushWarning(warnings, { code: 'equipment-gold-unavailable', message: 'the class has no gold alternative', field: 'equipmentChoice' });
    }
  }

  // AC (§13 / checklist 7, the settled Q4 policy): item AC is derived; feature formulas are book
  // text — the engine never computes them, and says so on the sheet: a lone unarmored-defense
  // formula is a "not checked" note (set AC by hand), several competing formulas warn (C-10).
  let ac: number | null = null;
  const armorAc = equipment
    .map((entry) => (entry.uid ? content.items.find((i) => i.uid === entry.uid) : undefined))
    .filter((item): item is ResolvedEntity => item != null)
    .map((item) => int(item.data.ac))
    .filter((v): v is number => v != null);
  if (armorAc.length) ac = Math.max(...armorAc);
  else if (dexMod != null) ac = 10 + dexMod;
  if (armorAc.length && acFormulaClasses.size > 0) {
    pushWarning(warnings, { code: 'ac-formula-stack', message: 'an armor item and an unarmored-defense formula both apply; one AC formula at a time', field: 'ac' });
  } else if (acFormulaClasses.size > 0) {
    pushWarning(warnings, {
      code: 'ac-formula',
      message: `an unarmored-defense AC formula is not computed; the shown AC (${ac ?? '—'}) is the item/unarmored value — set AC by hand`,
      field: 'ac',
    });
  }

  // Tier B by-hand entries stay visible (C0.4: they never disappear on their own).
  for (const entry of Array.isArray(safeBuild.byHand) ? safeBuild.byHand : []) {
    if (entry != null && typeof entry === 'object' && isStr(entry.key)) {
      pushWarning(warnings, { code: 'by-hand', message: isStr(entry.note) ? `${entry.key}: ${entry.note}` : entry.key, field: 'byHand' });
    }
  }

  // ---- The display fields (the sheet's canonical view — the payload the PDF view (C5.2) and the
  // sheet UI read). Short entity names only, never rules text; every value derives from the
  // readers' data, and what the content cannot resolve stays empty (never guessed).

  // The identity lines: species/background names and one display name per class (§4.1 ID-2).
  const speciesName = parsed.species?.name ?? null;
  const backgroundName = parsed.background?.name ?? null;
  const classDisplays = classes.map((c) => ({ name: c.options.name, subclass: c.subclass?.name ?? '' }));

  // Save proficiency markers (the consumers print the marker, the totals above carry the numbers).
  const saveProficiency: Partial<Record<AbilityKey, boolean>> = {};
  for (const ability of ABILITY_KEYS) saveProficiency[ability] = proficientSaves.has(ability);

  // The three passive scores: a trained skill uses its total; an untrained one its ability mod.
  const passiveOf = (skill: string, ability: AbilityKey): number | null => {
    const total = skills[skill] ?? mods[ability] ?? null;
    return total != null ? rules.passiveScore(total) : null;
  };
  const passives = {
    perception: passivePerception,
    investigation: passiveOf('investigation', 'int'),
    insight: passiveOf('insight', 'wis'),
  };

  // The attack lines (§4.3) of the build's weapon choices: name, bonus, damage, notes. The bonus
  // applies the ability the weapon uses (finesse/ranged → Dex, else Str) plus proficiency when a
  // source grants the weapon's category or the item itself; the damage line applies the same
  // ability's modifier to the item's dice. The 5etools codes are mapped to display names.
  const DAMAGE_TYPE_NAMES: Readonly<Record<string, string>> = {
    S: 'slashing', P: 'piercing', B: 'bludgeoning', N: 'necrotic', R: 'radiant', F: 'fire',
    C: 'cold', A: 'acid', L: 'lightning', T: 'thunder', PS: 'psychic', PO: 'poison',
  };
  const WEAPON_PROPERTY_NAMES: Readonly<Record<string, string>> = {
    A: 'ammunition', F: 'finesse', H: 'heavy', L: 'light', LD: 'loading', R: 'reach',
    S: 'special', T: 'thrown', V: 'versatile', '2H': 'two-handed', BF: 'barbed', G: 'grapple',
  };
  const weaponGrantSources = [
    ...(classes[0] ? [classes[0].options.startingProficiencies.weapons] : []),
    ...(parsed.species ? [parsed.species.weapons] : []),
    ...classes.slice(1).map((c) => c.options.multiclassing.proficienciesGained.weapons),
  ];
  const weaponCategoriesGranted = new Set(weaponGrantSources.flatMap((w) => w.categories.map(key)));
  const weaponItemsGranted = new Set(weaponGrantSources.flatMap((w) => w.items.map((i) => i.uid)));
  const attacks: DerivedAttack[] = [];
  for (const entry of equipment) {
    if (entry.uid == null) continue;
    const entity = content.items.find((i) => i.uid === entry.uid);
    if (!entity) continue;
    const item = readItem(entity);
    if (item.weaponCategory == null && item.damage == null) continue; // not a weapon choice
    const propertyCodes = item.properties.map((p) => (p.split('|')[0] ?? p).toUpperCase());
    const ranged = item.typeCode === 'R' || propertyCodes.includes('A');
    const finesse = propertyCodes.includes('F');
    const useAbility: AbilityKey = ranged || (finesse && (mods.dex ?? -99) > (mods.str ?? -99)) ? 'dex' : 'str';
    const mod = mods[useAbility] ?? null;
    const proficient = pb != null && (weaponCategoriesGranted.has(key(item.weaponCategory ?? '')) || weaponItemsGranted.has(entry.uid));
    const bonus = mod != null ? signedNumber(mod + (proficient ? pb : 0)) : '';
    const damageType = item.damageTypeCode != null ? (DAMAGE_TYPE_NAMES[item.damageTypeCode.toUpperCase()] ?? item.damageTypeCode) : null;
    const damage =
      item.damage == null
        ? ''
        : mod == null
          ? item.damage
          : `${item.damage}${mod !== 0 ? signedNumber(mod) : ''}${damageType ? ` ${damageType}` : ''}`;
    attacks.push({ name: item.name, bonus, damage, notes: propertyCodes.map((c) => WEAPON_PROPERTY_NAMES[c] ?? c.toLowerCase()).join(', ') });
  }

  // The armour/weapon proficiency display names (first class + species + the multiclass gains;
  // a `choose` pool is a by-hand pick, so only the fixed grants are listed).
  const armorGrantSources = [
    ...(classes[0] ? [classes[0].options.startingProficiencies.armor] : []),
    ...classes.slice(1).map((c) => c.options.multiclassing.proficienciesGained.armor),
  ];
  const armorNames = (a: { light: boolean; medium: boolean; heavy: boolean; shields: boolean }): string[] => {
    const out: string[] = [];
    if (a.light) out.push('Light armour');
    if (a.medium) out.push('Medium armour');
    if (a.heavy) out.push('Heavy armour');
    if (a.shields) out.push('Shields');
    return out;
  };
  const weaponNames = (w: { categories: readonly ('simple' | 'martial')[]; items: readonly { name: string }[] }): string[] => [
    ...w.categories.map((c) => (c === 'simple' ? 'Simple weapons' : 'Martial weapons')),
    ...w.items.map((i) => i.name),
  ];
  const armorProficiencies = [...new Set(armorGrantSources.flatMap(armorNames))];
  const weaponProficiencies = [...new Set(weaponGrantSources.flatMap(weaponNames))];

  // The origin feat (the level-1 category-O feat) with its origin's name.
  const originFeatEntry = featEntries.find((f) => f.options?.categories.includes('O') && (f.entry.level ?? 1) <= 1);
  const originFeat = originFeatEntry?.options
    ? { name: originFeatEntry.options.name, source: backgroundName ?? speciesName ?? '' }
    : null;

  // The 2024 background's placed increases, as the identity box prints them.
  let backgroundAbilityIncreases: string | null = null;
  if (ruleset.features.backgroundAbilityScores && parsed.background?.ability) {
    const from = new Set([
      ...parsed.background.ability.weightedChoices.flatMap((c) => c.from),
      ...parsed.background.ability.countedChoices.flatMap((c) => c.from),
    ]);
    const placed = abilities.picks.filter((pick) => from.has(pick.ability));
    if (placed.length) {
      backgroundAbilityIncreases = placed.map((pick) => `+${pick.amount} ${pick.ability.toUpperCase()}`).join(', ');
    }
  }

  // The by-hand keys (C0.3): the build's own entries plus the unarmored-defense AC marker (Q4).
  const byHand = [
    ...new Set([
      ...(Array.isArray(safeBuild.byHand) ? safeBuild.byHand : [])
        .map((e) => (e != null && typeof e === 'object' && isStr((e as { key?: unknown }).key) ? key((e as { key: string }).key) : ''))
        .filter(Boolean),
      ...(acFormulaClasses.size > 0 && armorAc.length === 0 ? ['ac'] : []),
    ]),
  ];

  // Equipment names: filled from the item entity when the entry recorded only a uid.
  const equipmentDisplay = equipment.map((entry) => {
    if (isStr(entry.name)) return entry;
    if (entry.uid != null) {
      const entity = content.items.find((i) => i.uid === entry.uid);
      if (entity) return { ...entry, name: entity.name };
    }
    return entry;
  });

  // The spellcasting block the consumers read (§6): per-class stat boxes with the printed strings,
  // the combined pool, the pact box with its recovery label, and the named lists grouped by level.
  const changeTimingOf = (change: 'restLong' | 'level' | null): string | undefined =>
    change === 'level' ? 'changes on level-up' : change === 'restLong' ? 're-prepare after a long rest' : undefined;
  const castingClasses: DerivedCastingClass[] = spellcasting.map((p) => {
    const mod = p.ability != null && isAbility(p.ability) ? (mods[p.ability as AbilityKey] ?? null) : null;
    return {
      classUid: p.classUid,
      name: classes.find((c) => c.entry.classUid === p.classUid)?.options.name ?? p.classUid,
      ability: p.ability,
      abilityMod: mod != null ? signedNumber(mod) : '',
      saveDC: p.saveDC != null ? String(p.saveDC) : '',
      attackBonus: p.attackBonus != null ? signedNumber(p.attackBonus) : '',
      cantrips: p.cantrips,
      prepared: p.prepared,
      preparedUids: preparedLists.get(p.classUid) ?? [],
      known: p.known,
      knownFixed: p.knownFixed,
      preparedChange: p.preparedChange,
      // 1.6.3 (C8.5, D45): the surveyed cantrip-replacement marker rides the derived row so the web's
      // tracking band can offer the long-rest swap — gated by the ruleset flag (2024 rows never carry it).
      cantripSwap: ruleset.character.cantripSwapAtLevel ? (classes.find((c) => c.entry.classUid === p.classUid)?.options.cantripSwap ?? null) : null,
      slots: p.slots,
      pact: p.pact,
    };
  });
  const labelOf = (level: number): string =>
    level === 0 ? 'Cantrips' : level === 1 ? '1st' : level === 2 ? '2nd' : level === 3 ? '3rd' : `${level}th`;
  const listedSpellNames = new Set<string>();
  const lists: DerivedSpellList[] = [];
  for (const p of spellcasting) {
    const heading = classes.find((c) => c.entry.classUid === p.classUid)?.options.name ?? p.classUid;
    const entries: { name: string; level: number }[] = [];
    // Cantrips and known are still build-wide flat lists: attributed by class-list membership with the
    // first-class-wins name dedup, exactly as before.
    for (const uid of [...chosenCantrips, ...chosenKnown]) {
      const entity = content.spells.find((s) => s.uid === uid);
      if (!entity || listedSpellNames.has(key(entity.name))) continue;
      const options = readSpell(entity);
      if (!options.classes.some((cc) => cc.uid === p.classUid)) continue;
      listedSpellNames.add(key(entity.name));
      entries.push({ name: entity.name, level: options.level ?? 0 });
    }
    // 1.6.3 (C8.4, D41): the prepared list is per class — this block renders the class's OWN preparedUids
    // (the migration read) beside its cantrips/known, with no membership filter: ownership, not the old
    // build-wide pooling. A flat list stored beside a map no longer prints here (the both-present warning
    // rides); an unknown uid is a technical error already reported, never guessed at. Names still mark the
    // shared dedup set (the granted block and the shared cantrips/known lists keep their old first-wins
    // behavior); within the block each name prints once (a knownFixed caster's book and prepared list
    // overlap by design).
    const blockNames = new Set(entries.map((e) => key(e.name)));
    for (const uid of preparedLists.get(p.classUid) ?? []) {
      const entity = content.spells.find((s) => s.uid === uid);
      if (!entity || blockNames.has(key(entity.name))) continue;
      const options = readSpell(entity);
      blockNames.add(key(entity.name));
      listedSpellNames.add(key(entity.name));
      entries.push({ name: entity.name, level: options.level ?? 0 });
    }
    if (!entries.length) continue;
    const levels: { label: string; spells: { name: string }[] }[] = [];
    for (const level of [...new Set(entries.map((e) => e.level))].sort((a, b) => a - b)) {
      // Sorted by name: the printed list is stable regardless of the build's recorded order.
      levels.push({ label: labelOf(level), spells: entries.filter((e) => e.level === level).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ name: e.name })) });
    }
    const changeTiming = changeTimingOf(p.preparedChange);
    lists.push(changeTiming != null ? { heading, changeTiming, levels } : { heading, levels });
  }
  // Granted spells (a feat/species/always-provided grant) form their own list block.
  const grantedEntries: { name: string; level: number }[] = [];
  for (const granted of grantedSpells) {
    if (listedSpellNames.has(key(granted.name))) continue;
    const entity = content.spells.find((s) => key(s.name) === key(granted.name));
    if (!entity) continue;
    listedSpellNames.add(key(granted.name));
    grantedEntries.push({ name: entity.name, level: int(entity.data.level) ?? 0 });
  }
  if (grantedEntries.length) {
    const levels: { label: string; spells: { name: string }[] }[] = [];
    for (const level of [...new Set(grantedEntries.map((e) => e.level))].sort((a, b) => a - b)) {
      levels.push({ label: labelOf(level), spells: grantedEntries.filter((e) => e.level === level).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ name: e.name })) });
    }
    lists.push({ heading: 'Granted spells', levels });
  }
  const spellcastingView: DerivedSpellcastingView = {
    classes: castingClasses,
    slots,
    multiclass: castingClasses.length > 1,
    pact: pact ? { slots: pact.slots, level: pact.slotLevel, recovery: 'recovers on a short rest' } : null,
    granted: null, // a feat/species grant's casting stats are not modelled (C0.3 §7) — an honest gap
    lists,
  };
  const hitDiceText = hp.hitDice.map((d) => `${d.count}d${d.faces}`).join(' + ');

  const derived: DerivedSheet = {
    level: totalLevel,
    proficiencyBonus: pb,
    hpMax: hp.hpMax,
    ac,
    speed: parsed.species?.speed ?? null,
    darkvision: parsed.species?.darkvision ?? null,
    size: parsed.species?.size ?? [],
    initiativeBonus: dexMod,
    passivePerception,
    passives,
    abilities: scores,
    saves,
    saveProficiency,
    skills,
    slots,
    pact,
    spellcasting: spellcastingView,
    hitDice: hitDiceText,
    features,
    grantedSpells,
    equipment: equipmentDisplay,
    speciesName,
    backgroundName,
    classDisplays,
    attacks,
    armorProficiencies,
    weaponProficiencies,
    speciesTraits: parsed.species?.traitNames ?? [],
    originFeat,
    backgroundAbilityIncreases,
    byHand,
    languages: [...new Set(chosenLanguages)],
    tools: [...new Set(chosenTools)],
    warnings,
  };

  return {
    sheet: { build: safeBuild, derived, levelUpLog: [] },
    errors,
    warnings,
  };
}
