/**
 * The shared shape of the golden-character fixtures (C1.4): docs/design/character-rules.md §16/§17
 * as stored builds. Every fixture holds choices and numbers only — names, uids, counts and the
 * Game Designer's expected derived numbers written from the books/data (never engine output, §4
 * data rule). `build` is the stored build at the target level; `walk.steps` carries the choices
 * `applyLevelUp` needs per character level so the suite can level from 1 to the target.
 */
import type { CharacterBuild, LevelUpChoices } from '../../../src/character/build';

/** One class entry of the derived spellcasting list, as the doc's expected numbers describe it. */
export interface GoldenSpellcasting {
  readonly classUid: string;
  readonly ability: string | null;
  /** Display strings, as the derived snapshot carries them (the PDF view prints them as-is). */
  readonly saveDC: string;
  readonly attackBonus: string;
  readonly cantrips: number | null;
  readonly prepared: number | null;
  readonly known: number | null;
  readonly knownFixed: number | null;
  readonly preparedChange: 'restLong' | 'level' | null;
}

/** A feature the doc lists by name at a level (presence and level are asserted). */
export interface GoldenFeature {
  readonly name: string;
  readonly level: number;
}

/** An always-granted spell (domain spell, feat-granted spell): names only, never rules text. */
export interface GoldenGrantedSpell {
  readonly name: string;
  readonly from: 'class' | 'subclass' | 'species' | 'feat';
  readonly kind: 'known' | 'prepared' | 'innate';
}

/** The expected derived numbers at the target level (the doc's "Expected derived numbers" column). */
export interface GoldenExpected {
  readonly level: number;
  readonly proficiencyBonus: number;
  readonly hpMax: number;
  readonly abilities: Readonly<Record<string, number>>;
  /** All six save totals, hand-computed from the doc's scores and proficient saves. */
  readonly saves: Readonly<Record<string, number>>;
  readonly ac?: number;
  readonly speed?: number;
  readonly darkvision?: number | null;
  readonly size?: readonly string[];
  readonly initiativeBonus?: number;
  readonly passivePerception?: number;
  /** Specific skill totals the doc lists (proficient saves/skills follow the first class + grants). */
  readonly skills?: Readonly<Record<string, number>>;
  /** How many proficient skills the build records (doc R24-20 "skills 7"). */
  readonly proficientSkillCount?: number;
  readonly slots?: readonly number[];
  readonly pact?: { readonly slots: number; readonly slotLevel: number };
  readonly spellcasting?: readonly GoldenSpellcasting[];
  readonly features?: readonly GoldenFeature[];
  readonly grantedSpells?: readonly GoldenGrantedSpell[];
  /** Invocation count from the class's pact table row (a C-4 value the engine does not derive). */
  readonly pactInvocations?: number;
  /** Warning codes that must appear on the sheet (by-hand entries, carried markers). */
  readonly expectedWarnings?: readonly string[];
}

/** The choices of one level-up step (character level 2…target, in order). */
export interface GoldenWalkStep extends LevelUpChoices {
  readonly level: number;
}

export interface GoldenWalk {
  readonly steps: readonly GoldenWalkStep[];
}

/** One reference character: doc row id, the stored build, the level-up script, the expected numbers. */
export interface GoldenCharacter {
  /** The doc row id (§16/§17), e.g. `R14-01`. */
  readonly id: string;
  readonly build: CharacterBuild;
  /** Present when the target level is above 1: the suite levels 1 → target through these steps. */
  readonly walk?: GoldenWalk;
  readonly expected: GoldenExpected;
}
