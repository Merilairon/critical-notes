/**
 * "Choose by hand" markers (C1.2). The readers are total over arbitrary input: anything the data does
 * not describe — or does not describe in a shape we can model — becomes a typed marker value, never a
 * guess and never an exception. The codes map to docs/design/character-rules.md §14.3 (the C-items);
 * see each code's comment for the C-item it covers.
 */
import type { MarkerCode } from './types';

export type { MarkerCode } from './types';

/** A tier B "choose by hand" / tier C "not checked" note, carried in the options model. */
export interface Marker {
  readonly code: MarkerCode;
  /** Short human-facing label (names and numbers only — never rules text). */
  readonly detail: string | null;
  /** Count the player must choose by hand, when the data implies a number. */
  readonly count: number | null;
  /** uid of the entity, feature or ref the marker attaches to. */
  readonly ref: string | null;
}

export function marker(code: MarkerCode, detail: string | null = null, ref: string | null = null, count: number | null = null): Marker {
  return { code, detail, ref, count };
}
