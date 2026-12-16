/**
 * The one warning/marker grammar for the builder and the saved sheet (D9: a finding keeps its glyph
 * "exactly as it appeared in the builder"; docs/design/character-builder-ui.md §3 and §6.1): these
 * engine warning codes are tier C "not checked" findings (◇), every other code is a △ rule warning.
 * Both surfaces import this set, so a marker can never degrade into a warning on the way to the sheet.
 */
export const MARKER_CODES: ReadonlySet<string> = new Set([
  'unresolved-ref',
  'unknown-shape',
  'feature-internal',
  'species-trait',
  'background-feature',
  'weapon-mastery',
  'special-equipment',
  'unparsed-choice',
]);
