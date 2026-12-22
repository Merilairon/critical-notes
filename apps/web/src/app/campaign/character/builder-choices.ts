import type { AbilityKey, AbilityScores } from '@cn/fivetools';

/**
 * The builder's choices (task C3.2): exactly what the draft stores and the build is assembled from —
 * choices only, never derived data (D10). The build is projected from these in `CharacterBuilder.buildOf`;
 * the seeded legacy scores (`seededAbilities`) are the one build field the stepper keeps beside the
 * choices so a seeded character's numbers win over the derivation (§13: stored wins, divergence warns).
 */
export interface BuilderChoices {
  name: string;
  abilityMethod: 'standard' | 'pointBuy' | 'roll' | 'manual' | null;
  baseAbilities: Partial<Record<AbilityKey, number>>;
  /** The 2024 background's placed increases (+2/+1 or three +1s) — `build.abilityPicks`. */
  abilityPicks: { ability: string; amount: number }[];
  /** Seeded legacy scores that must win over the derivation (`build.abilities`; honest △ on divergence). */
  seededAbilities: AbilityScores | null;
  speciesUid: string | null;
  backgroundUid: string | null;
  classUid: string | null;
  subclassUid: string | null;
  classLevel: number;
  /**
   * The classes after the first of an adopted multiclass legacy facet (C3.3): the stepper edits only
   * the first class; these ride the build unchanged so nothing is lost — with a by-hand note saying so.
   */
  extraClasses: { classUid: string; subclassUid: string | null; level: number }[];
  skills: string[];
  languages: string[];
  /** The Human species' origin feat pick (2024) — recorded at level 1. */
  originFeatUid: string | null;
  /** The class's own level-1 feat offer pick (2024, a Fighter's fighting-style feat). */
  classFeatUid: string | null;
  invocations: string[];
  fightingStyle: string | null;
  /** 1.6.2 (C7.3): the creation-time spell picks — cantrips, the known list (the spellbook of a
   * knownFixed caster), the prepared list. Empty for a non-caster; a legacy page's lists stay by hand. */
  cantrips: string[];
  known: string[];
  prepared: string[];
  equipmentChoice: { lines?: Record<string, string>; kit?: string; gold?: number } | null;
  /** A gold-only 2024 kit: the engine has no home for its gold, so the purse is by hand (tier B). */
  startingGold: number | null;
  /** Typed free text the rules leave to the player — recorded as by-hand notes (D7's tier B). */
  alignment: string;
  personality: string;
  /** The GM's "Build for <player>" assignment (D9); never part of the build itself. */
  playerUserId: string | null;
}

export const emptyChoices = (): BuilderChoices => ({
  name: '',
  abilityMethod: null,
  baseAbilities: {},
  abilityPicks: [],
  seededAbilities: null,
  speciesUid: null,
  backgroundUid: null,
  classUid: null,
  subclassUid: null,
  classLevel: 1,
  extraClasses: [],
  skills: [],
  languages: [],
  originFeatUid: null,
  classFeatUid: null,
  invocations: [],
  fightingStyle: null,
  cantrips: [],
  known: [],
  prepared: [],
  equipmentChoice: null,
  startingGold: null,
  alignment: '',
  personality: '',
  playerUserId: null,
});

/**
 * 1.6.3 (C8.4, D41): read a stored build's prepared list back into the stepper's single editable list —
 * the per-class map when one is stored (the first class's own entry; a class absent from it reads empty),
 * else the legacy flat list. Mirrors the engine's migration read exactly (a present non-empty map wins;
 * an empty {} is no map), so the draft round-trip never disagrees with the sheet.
 */
export function readPreparedBack(spells: unknown, firstClassUid: string | null): string[] {
  const s = spells as { prepared?: unknown; preparedByClass?: unknown } | undefined;
  const map = s?.preparedByClass;
  const hasMap = map != null && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length > 0;
  if (hasMap) {
    const entry = firstClassUid ? (map as Record<string, unknown>)[firstClassUid] : undefined;
    return Array.isArray(entry) ? entry.filter((u): u is string => typeof u === 'string') : [];
  }
  return Array.isArray(s?.prepared) ? s.prepared.filter((u): u is string => typeof u === 'string') : [];
}

/** One ability-score change, applied key-wise against the latest state (see applyPatch). */
export interface AbilityScoreDelta {
  key: AbilityKey;
  /** null clears the key (the select's "—"). */
  score: number | null;
}

/**
 * What a step emits to the builder: a choices patch, optionally carrying a single ability-score delta instead of a
 * whole baseAbilities map. F1.3: a step's input can lag the builder's state by a change-detection tick, so a whole map
 * rebuilt from the input wipes the keys set in between — the keyboard-only e2e flake lost scores that way while the
 * DOM still showed them. A delta is applied against the latest state and cannot wipe anything.
 */
export type BuilderPatch = Partial<BuilderChoices> & { baseAbility?: AbilityScoreDelta };

/** Apply one patch to the latest choices. A baseAbility delta is applied key-wise; everything else merges shallowly. */
export function applyPatch(c: BuilderChoices, patch: BuilderPatch): BuilderChoices {
  const { baseAbility, ...rest } = patch;
  const next = { ...c, ...rest };
  if (baseAbility) {
    const baseAbilities = { ...next.baseAbilities };
    if (baseAbility.score === null) delete baseAbilities[baseAbility.key];
    else baseAbilities[baseAbility.key] = baseAbility.score;
    next.baseAbilities = baseAbilities;
  }
  return next;
}
