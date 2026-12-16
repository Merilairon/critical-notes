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
  equipmentChoice: null,
  startingGold: null,
  alignment: '',
  personality: '',
  playerUserId: null,
});
