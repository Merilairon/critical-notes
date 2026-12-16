/**
 * The 40 golden reference characters keyed per ruleset (C1.4): 20 per ruleset from
 * docs/design/character-rules.md §16 (2014) and §17 (2024). Choices and numbers only (§4).
 */
import type { RulesetId } from '../../../src/edition/policy';
import { GOLDEN_2014 } from './2014';
import { GOLDEN_2024 } from './2024';
import type { GoldenCharacter } from './types';

export type { GoldenCharacter, GoldenExpected, GoldenFeature, GoldenGrantedSpell, GoldenSpellcasting, GoldenWalk, GoldenWalkStep } from './types';

/** All 40 golden characters, keyed by ruleset id in doc order. */
export const GOLDEN_CHARACTERS: Readonly<Record<RulesetId, readonly GoldenCharacter[]>> = {
  '2014': GOLDEN_2014,
  '2024': GOLDEN_2024,
};
