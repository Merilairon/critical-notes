/**
 * The builder's plan (task C3.2; docs/design/character-builder-ui.md §2): the step list is data from the
 * ruleset (`getRuleset(id).character.creationSteps`, D1 — no edition strings here), and every step's
 * options are computed by the SAME engine readers that validate the build (`readClass`, `readSpecies`,
 * `readBackground`), so the offered lists can never drift from the validator. Anything the data does
 * not describe stays a marker the panel reports (D7), never a guess.
 */
import {
  ABILITY_KEYS,
  readBackground,
  readClass,
  readLanguages,
  readSkills,
  readSpecies,
  preparedChangeOf,
  type AbilityKey,
  type AbilityScores,
  type BackgroundOptions,
  type CharacterContent,
  type ClassOptions,
  type CreationStepId,
  type LevelPlan,
  type Ruleset,
  type RulesetId,
  type SpeciesOptions,
  getRuleset,
} from '@cn/fivetools';
import { SKILL_NAMES } from './builder-content';

/** One rendered step of the stepper. `engine` carries the ruleset's creation steps this step renders. */
export interface BuilderStep {
  readonly id: 'species' | 'class' | 'origin' | 'abilities' | 'spells' | 'background' | 'equipment' | 'languages' | 'alignment' | 'details';
  readonly label: string;
  readonly engine: readonly CreationStepId[];
}

const LABELS: Record<BuilderStep['id'], string> = {
  species: 'Species',
  class: 'Class',
  origin: 'Origin',
  abilities: 'Ability scores',
  spells: 'Spells',
  background: 'Background',
  equipment: 'Equipment',
  languages: 'Languages',
  alignment: 'Alignment',
  details: 'Details',
};

/** The 2024 origin bundles the background, equipment, species and language steps of the ruleset's list. */
const ORIGIN_STEPS: readonly CreationStepId[] = ['background', 'equipment', 'species', 'languages'];

/**
 * The step list from the ruleset's `creationSteps` (D1): each engine step renders in order, except the
 * 2024 background/equipment/species/languages run, which is one "Origin" step (the design's §2.1
 * five-step 2024 list: Class, Origin, Scores, Alignment, Details).
 */
export function planSteps(rulesetId: RulesetId): BuilderStep[] {
  const steps = getRuleset(rulesetId).character.creationSteps;
  const isOriginRun = (i: number): boolean => ORIGIN_STEPS.every((step, k) => steps[i + k] === step);
  const out: BuilderStep[] = [];
  let i = 0;
  while (i < steps.length) {
    if (isOriginRun(i)) {
      out.push({ id: 'origin', label: LABELS.origin!, engine: [...ORIGIN_STEPS] });
      i += ORIGIN_STEPS.length;
      continue;
    }
    const id = steps[i]!;
    i++;
    if (id === 'background' || id === 'equipment' || id === 'languages' || id === 'species' || id === 'class' || id === 'abilities' || id === 'spells' || id === 'alignment' || id === 'details') {
      out.push({ id, label: LABELS[id], engine: [id] });
    }
  }
  return out;
}

/** "Step 3 of 5" — the numbering the user sees (a re-plan can change the count; the banner says so). */
export function stepNumber(steps: readonly BuilderStep[], index: number): { k: number; n: number } | null {
  return index >= 0 && index < steps.length ? { k: index + 1, n: steps.length } : null;
}

/** The step a rule-check field belongs to (the panel's entries navigate there before focusing the field). */
export function stepOfField(steps: readonly BuilderStep[], field: string | undefined): BuilderStep | null {
  if (!field) return null;
  const head = field.split('.')[0]!.split('[')[0]!;
  const find = (id: BuilderStep['id']): BuilderStep | null => steps.find((s) => s.id === id) ?? null;
  if (head === 'speciesUid') return find('species') ?? find('origin');
  if (head === 'backgroundUid') return find('background') ?? find('origin');
  if (head === 'classes' || head === 'skills' || head === 'feats') return find('class') ?? null;
  // 1.6.2 (C7.3): the creation spell lists belong to the spells step; fighting style, invocations and
  // the pact stay on the class step (D36's step split).
  if (head === 'spells') {
    const sub = field.split('.')[1]?.split('[')[0];
    // 1.6.3 (D41): per-class prepared warning fields (`spells.preparedByClass.<uid>`) belong to the same grid
    if (sub === 'cantrips' || sub === 'known' || sub === 'prepared' || sub === 'preparedByClass') return find('spells') ?? find('class');
    return find('class') ?? null;
  }
  if (head === 'baseAbilities' || head === 'abilities') return find('abilities');
  if (head === 'abilityPicks') return find('background') ?? find('origin') ?? find('abilities');
  if (head === 'languages') return find('languages') ?? find('background') ?? find('origin') ?? find('species');
  if (head === 'equipmentChoice' || head === 'equipment') return find('equipment') ?? find('origin');
  if (head === 'byHand' || head === 'name') return find('details');
  if (head === 'hpMax' || head === 'hpMethod') return find('class');
  return null;
}

// region ability methods (the ruleset's constants, never local numbers)

export interface MethodRules {
  readonly standardArray: readonly number[];
  readonly pointBuy: { budget: number; min: number; max: number; costs: Record<number, number> };
  readonly scoreCap: number;
}

export function methodRules(rulesetId: RulesetId): MethodRules {
  const rules = getRuleset(rulesetId).character;
  return { standardArray: [...rules.standardArray], pointBuy: rules.pointBuy, scoreCap: rules.scoreCap };
}

/** The point-buy counter: the points the base scores spend (unassigned abilities cost nothing yet). */
export function pointBuySpent(base: AbilityScores, rules: MethodRules): number {
  let spent = 0;
  for (const ability of ABILITY_KEYS) {
    const score = base[ability];
    if (score == null) continue;
    spent += rules.pointBuy.costs[score] ?? 0;
  }
  return spent;
}

/** The standard-array leftovers: each ability's select offers the array values not used elsewhere. */
export function standardLeftovers(base: AbilityScores, rules: MethodRules, ability: AbilityKey): number[] {
  const used = new Map<number, number>();
  for (const key of ABILITY_KEYS) {
    const score = base[key];
    if (score != null && key !== ability) used.set(score, (used.get(score) ?? 0) + 1);
  }
  const pool = new Map<number, number>();
  for (const score of rules.standardArray) pool.set(score, (pool.get(score) ?? 0) + 1);
  const out: number[] = [];
  const own = base[ability];
  if (own != null && (pool.get(own) ?? 0) > 0) out.push(own);
  for (const [score, n] of pool) {
    const free = n - (used.get(score) ?? 0) - (own === score ? 1 : 0);
    for (let i = 0; i < free; i++) out.push(score);
  }
  return out.sort((a, b) => b - a);
}

/** The legal values of one point-buy select: the range, plus the current value even if it overspends. */
export function pointBuyOptions(base: AbilityScores, rules: MethodRules, ability: AbilityKey): number[] {
  const { min, max } = rules.pointBuy;
  const out: number[] = [];
  const own = base[ability];
  for (let score = min; score <= max; score++) out.push(score);
  if (own != null && (own < min || own > max) && !out.includes(own)) out.push(own);
  return out;
}

/** A gold-alternative formula as written in the data (`5d4 × 10`) → dice, multiplier; null when unparsable. */
export function parseGoldFormula(formula: string | null): { count: number; faces: number; times: number } | null {
  if (!formula) return null;
  const match = /^(\d+)\s*d\s*(\d+)(?:\s*[×x*]\s*(\d+))?\s*(?:gp)?$/i.exec(formula.trim().replace(/\s+/g, ' '));
  if (!match) return null;
  return { count: Number(match[1]), faces: Number(match[2]), times: match[3] ? Number(match[3]) : 1 };
}

// endregion

// region per-step option models (computed by the engine readers over the assembled content)

export interface PickOption {
  readonly uid: string;
  readonly name: string;
}

export interface SkillPool {
  /** The offered skill names (a `choose` list, or the engine-side 18 for an `any` grant). */
  readonly from: readonly string[];
  readonly count: number;
  readonly label: string;
}

/** The class step's model: identity, its level-1 sub-choices and its starting equipment (§2.3). */
export interface ClassStepModel {
  readonly options: ClassOptions | null;
  readonly level1: LevelPlan | null;
  /** The subclass choice the class asks for at level 1 (2014 Cleric/Sorcerer/Warlock; none otherwise). */
  readonly subclass: { readonly required: boolean; readonly options: readonly PickOption[] };
  /** The C-8 fighting-style offers of the level-1 features (2014; a uid for `build.spells.fightingStyle`). */
  readonly fightingStyles: readonly PickOption[];
  /** The invocations the class's level-1 pact table grants (2024 Warlock: 1). */
  readonly invocations: { readonly count: number; readonly options: readonly PickOption[] };
  /** 2024 `featProgression` offers at level 1 (a Fighter's fighting-style feat). */
  readonly featOffers: readonly { readonly name: string; readonly categories: readonly string[]; readonly count: number }[];
  /** The class's skill pools (its own list, minus nothing here — the background's grants are removed in `skillPools`). */
  readonly skills: readonly SkillPool[];
  readonly hitDie: number | null;
}

export function classStepModel(content: CharacterContent, ruleset: Ruleset, classUid: string | null | undefined): ClassStepModel {
  const empty: ClassStepModel = {
    options: null,
    level1: null,
    subclass: { required: false, options: [] },
    fightingStyles: [],
    invocations: { count: 0, options: [] },
    featOffers: [],
    skills: [],
    hitDie: null,
  };
  if (!classUid) return empty;
  const entity = content.classes.find((c) => c.uid === classUid);
  if (!entity) return empty;
  const options = readClass(entity, content, ruleset);
  const level1 = options.levels[0] ?? null;
  // The same match `listSubclasses` uses: the class's name/source, or its own className/classSource fields
  const className = String(entity.data.className ?? entity.name).toLowerCase();
  const classSource = String(entity.data.classSource ?? entity.source).toLowerCase();
  const subclassOptions: PickOption[] = level1?.subclassChoice
    ? content.subclasses
        .filter((s) => String(s.data.className ?? '').toLowerCase() === className && String(s.data.classSource ?? '').toLowerCase() === classSource)
        .map((s) => ({ uid: s.uid, name: s.name }))
    : [];
  const fightingStyles: PickOption[] = [];
  const invocationOptions: PickOption[] = [];
  for (const grant of level1?.features ?? []) {
    for (const offer of grant.offers) {
      for (const type of offer.featureTypes) {
        const targets = type.toLowerCase().startsWith('fs') ? fightingStyles : type.toLowerCase() === 'ei' ? invocationOptions : null;
        if (targets) for (const option of offer.options) targets.push({ uid: option.uid, name: option.name });
      }
    }
  }
  const invocationCount = options.spellcasting.pactTable?.[0]?.invocations ?? 0;
  const skills = skillPoolsOfClass(options);
  return {
    options,
    level1,
    subclass: { required: !!level1?.subclassChoice, options: subclassOptions },
    fightingStyles,
    invocations: { count: invocationCount, options: invocationOptions },
    featOffers: (level1?.featOffers ?? []).map((o) => ({ name: o.name, categories: o.categories, count: o.count })),
    skills,
    hitDie: options.hd?.faces ?? null,
  };
}

/** The class's own skill pools: each `choose` list, plus one pool per `any` count from the engine-side 18. */
export function skillPoolsOfClass(options: ClassOptions): SkillPool[] {
  const out: SkillPool[] = [];
  for (const choice of options.startingProficiencies.skills.choose) {
    if (!choice.from.length || choice.count < 1) continue;
    out.push({ from: [...choice.from], count: choice.count, label: `Choose ${choice.count}` });
  }
  if (options.startingProficiencies.skills.any > 0) {
    out.push({ from: [...SKILL_NAMES], count: options.startingProficiencies.skills.any, label: `Choose ${options.startingProficiencies.skills.any}` });
  }
  return out;
}

/** The offered skill list of one pool minus what the background already granted (duplicates removed). */
export function poolOffering(pool: SkillPool, backgroundFixed: readonly string[]): readonly string[] {
  const taken = new Set(backgroundFixed.map((s) => s.toLowerCase()));
  return pool.from.filter((s) => !taken.has(s.toLowerCase()));
}

export interface SpeciesStepModel {
  readonly options: SpeciesOptions | null;
  /** 2014: the granted ability increases shown on the scores step ("+2 dex / +1 int"). */
  readonly grantedLine: string;
  /** 2024: the origin feat offer (Human only) — categories to filter the feat list by. */
  readonly originFeat: { readonly categories: readonly string[]; readonly count: number } | null;
  /** The species's own language picks (2014; 2024 species carry none — the two free choices are the origin step's). */
  readonly languages: { readonly fixed: readonly string[]; readonly picks: number };
}

export function speciesStepModel(content: CharacterContent, ruleset: Ruleset, speciesUid: string | null | undefined): SpeciesStepModel {
  if (!speciesUid) return { options: null, grantedLine: '', originFeat: null, languages: { fixed: [], picks: 0 } };
  const entity = content.species.find((s) => s.uid === speciesUid);
  if (!entity) return { options: null, grantedLine: '', originFeat: null, languages: { fixed: [], picks: 0 } };
  const options = readSpecies(entity, ruleset);
  const grantedLine = options.ability
    ? options.ability.fixed.map((b) => `+${b.amount} ${b.ability.toUpperCase()}`).join(' / ')
    : '';
  return {
    options,
    grantedLine,
    originFeat: options.originFeat,
    languages: { fixed: options.languages.fixed, picks: options.languages.anyStandard + options.languages.choose.reduce((n, c) => n + c.count, 0) },
  };
}

export interface BackgroundStepModel {
  readonly options: BackgroundOptions | null;
  /** 2024: the ability set the increases must land in (a weighted or counted choice → `abilityPicks`). */
  readonly abilitySet: { readonly abilities: readonly string[]; readonly shape: readonly number[] } | null;
  /** The fixed origin feat (2024) as a uid to record at level 1. */
  readonly originFeat: PickOption | null;
  readonly skillPools: readonly SkillPool[];
  readonly languagePicks: number;
  readonly fixedSkills: readonly string[];
  readonly equipment: { readonly shape: 'classic' | 'modern' | 'unknown'; readonly fixed: readonly unknown[]; readonly lines: readonly { options: Readonly<Record<string, readonly unknown[]>> }[] };
}

export function backgroundStepModel(content: CharacterContent, ruleset: Ruleset, backgroundUid: string | null | undefined): BackgroundStepModel {
  if (!backgroundUid) {
    return { options: null, abilitySet: null, originFeat: null, skillPools: [], languagePicks: 0, fixedSkills: [], equipment: { shape: 'unknown', fixed: [], lines: [] } };
  }
  const entity = content.backgrounds.find((b) => b.uid === backgroundUid);
  if (!entity) {
    return { options: null, abilitySet: null, originFeat: null, skillPools: [], languagePicks: 0, fixedSkills: [], equipment: { shape: 'unknown', fixed: [], lines: [] } };
  }
  const options = readBackground(entity, ruleset);
  let abilitySet: BackgroundStepModel['abilitySet'] = null;
  const setAbilities = new Set<string>();
  const shapes: number[][] = [];
  for (const choice of options.ability?.weightedChoices ?? []) {
    shapes.push([...choice.weights]);
    for (const a of choice.from) setAbilities.add(a);
  }
  for (const choice of options.ability?.countedChoices ?? []) {
    shapes.push(Array.from({ length: choice.count }, () => choice.amount));
    for (const a of choice.from) setAbilities.add(a);
  }
  if (setAbilities.size) {
    const shape = shapes[0] ?? [];
    abilitySet = { abilities: [...setAbilities], shape: [...shape].sort((a, b) => b - a) };
  }
  const skillPools: SkillPool[] = [];
  for (const choice of options.skills.choose) {
    if (!choice.from.length || choice.count < 1) continue;
    skillPools.push({ from: [...choice.from], count: choice.count, label: `Choose ${choice.count}` });
  }
  if (options.skills.any > 0) skillPools.push({ from: [...SKILL_NAMES], count: options.skills.any, label: `Choose ${options.skills.any}` });
  return {
    options,
    abilitySet,
    originFeat: options.originFeat ? { uid: options.originFeat.uid, name: options.originFeat.name } : null,
    skillPools,
    languagePicks: options.languages.anyStandard + options.languages.choose.reduce((n, c) => n + c.count, 0),
    fixedSkills: options.skills.fixed,
    equipment: {
      shape: options.equipment.shape,
      fixed: options.equipment.lines.flatMap((l) => l.fixed),
      lines: options.equipment.lines.filter((l) => Object.keys(l.options).length > 0),
    },
  };
}

/** The feat options of an origin-feat or feat offer, filtered by category over the fetched feat entities. */
export function featOptions(feats: readonly { uid: string; name: string; categories: readonly string[] }[], categories: readonly string[]): PickOption[] {
  const wanted = new Set(categories.map((c) => c.toLowerCase()));
  return feats.filter((f) => f.categories.some((c) => wanted.has(c.toLowerCase()))).map((f) => ({ uid: f.uid, name: f.name }));
}

/** The two free language choices of the 2024 origin (engine-side when the ruleset has the languages step). */
export function freeLanguagePicks(ruleset: Ruleset, species: SpeciesOptions | null, background: BackgroundOptions | null): number {
  const hasLanguageStep = (ruleset.character.creationSteps as readonly CreationStepId[]).includes('languages');
  if (!hasLanguageStep) return 0;
  const free = Math.max(species?.languages.freeChoice ?? 0, background?.languages.freeChoice ?? 0);
  return free;
}

/** Reads an entity's language grants for display (fixed names only; numbers, never rules text). */
export function languageSummaryOf(content: CharacterContent, ruleset: Ruleset, kind: 'race' | 'background', uid: string | null | undefined): { fixed: readonly string[]; picks: number } {
  const entities = kind === 'race' ? content.species : content.backgrounds;
  const entity = uid ? entities.find((e) => e.uid === uid) : null;
  if (!entity) return { fixed: [], picks: 0 };
  const grants = readLanguages(entity.data.languageProficiencies, ruleset);
  return { fixed: grants.fixed, picks: grants.anyStandard + grants.choose.reduce((n, c) => n + c.count, 0) };
}

/** Reads an entity's fixed skill grants (the duplicates the class pools must remove). */
export function fixedSkillsOf(content: CharacterContent, backgroundUid: string | null | undefined): readonly string[] {
  const entity = backgroundUid ? content.backgrounds.find((b) => b.uid === backgroundUid) : null;
  if (!entity) return [];
  return readSkills(entity.data.skillProficiencies).fixed;
}

// region the spells step (1.6.2, C7.3, D16)

export interface SpellsStepModel {
  readonly options: ClassOptions | null;
  /** The level-1 counts, read exactly as the validator reads them (validate.ts `classSpellCounts`) and the
   * level-up plan reads them (levelup.ts `spellChoice`) — a pact caster's cantrips sit in its pact row. */
  readonly cantrips: number;
  readonly known: number | null;
  /** The spellbook size of a knownFixed caster (cumulative to level 1). */
  readonly knownFixed: number | null;
  readonly prepared: number | null;
  /** When the prepared/known list may change (C-12; one home since 1.6.2). */
  readonly preparedChange: 'restLong' | 'level' | null;
  /** The highest spell level pickable at level 1 (the top slot row or the pact slot level; 0 = cantrips only). */
  readonly maxSlot: number;
  readonly pact: { readonly slots: number; readonly slotLevel: number } | null;
  /** Fixed additional-spells grants as display lines (names only, §4); {choose} offers stay by-hand markers. */
  readonly granted: readonly string[];
  /** The additionalSpells {choose} offers the data leaves to the player (by hand, D7 tier B). */
  readonly chooseOffers: number;
}

export function spellsStepModel(content: CharacterContent, ruleset: Ruleset, classUid: string | null | undefined, abilities: AbilityScores): SpellsStepModel {
  const empty: SpellsStepModel = {
    options: null,
    cantrips: 0,
    known: null,
    knownFixed: null,
    prepared: null,
    preparedChange: null,
    maxSlot: 0,
    pact: null,
    granted: [],
    chooseOffers: 0,
  };
  if (!classUid) return empty;
  const entity = content.classes.find((c) => c.uid === classUid);
  if (!entity) return empty;
  const options = readClass(entity, content, ruleset);
  const info = options.spellcasting;
  const rules = ruleset.character;
  const at = (table: readonly number[] | null): number | null => (table && table.length >= 1 ? table[0]! : null);
  // The 2014 prepared formula needs the casting modifier of the sheet's current scores — the same ability
  // the validator reads (validate.ts classSpellCounts), so this counter matches the over-count warning.
  const abilityKey = info.ability && (ABILITY_KEYS as readonly string[]).includes(info.ability) ? (info.ability as AbilityKey) : null;
  const score = abilityKey ? abilities[abilityKey] : null;
  const mod = score != null ? rules.abilityModifier(score) : null;
  let prepared: number | null = null;
  if (info.prepared?.progression) prepared = rules.preparedSpells(info.prepared.progression, 1);
  else if (info.prepared?.formula && mod != null) prepared = rules.preparedSpellsByFormula(info.prepared.formula, 1, mod);
  const knownFixed = info.knownFixed ? info.knownFixed.slice(0, 1).reduce((sum, v) => sum + (v ?? 0), 0) : null;
  // A pact caster's cantrips sit in the pact table row, not in cantripProgression (levelup.ts spellChoice).
  const pactCantrips = info.progression === 'pact' ? (info.pactTable?.[0]?.cantrips ?? null) : null;
  const cantrips = pactCantrips ?? at(info.cantrips) ?? 0;
  const known = at(info.known);
  // The highest pickable spell level at level 1: the top non-empty slot row, or the pact slot level.
  const row = info.slotTable && info.slotTable.length >= 1 ? info.slotTable[0]! : null;
  const slotMax = row ? row.reduce<number>((max, count, i) => (count > 0 ? Math.max(max, i + 1) : max), 0) : 0;
  const pactRow = info.pactTable?.[0] ?? null;
  const pact = pactRow && pactRow.slots != null && pactRow.slotLevel != null ? { slots: pactRow.slots, slotLevel: pactRow.slotLevel } : null;
  const maxSlot = Math.max(slotMax, pact?.slotLevel ?? 0);
  // Fixed additional-spells grants as display lines (names only); the {choose} offers and the
  // engine-resolved expanded lists stay markers — the rule-check panel and the sheet carry them.
  const granted = new Set<string>();
  let chooseOffers = 0;
  for (const group of options.additionalSpells?.groups ?? []) {
    for (const list of [group.known, group.prepared, group.innate]) {
      for (const names of Object.values(list)) for (const name of names) granted.add(name);
    }
    chooseOffers += group.choices.length;
  }
  return {
    options,
    cantrips,
    known,
    knownFixed,
    prepared,
    preparedChange: preparedChangeOf(info, rules),
    maxSlot,
    pact,
    granted: [...granted],
    chooseOffers,
  };
}

// endregion
