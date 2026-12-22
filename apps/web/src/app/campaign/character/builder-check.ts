/**
 * The rule-check grammar (task C3.2; docs/design/character-builder-ui.md §3, D6–D9): the SAME validator
 * the server runs (`validateBuild`) feeds three fixed groups — technical errors (`✕`, the only thing
 * that can disable Save), warnings (`△`: rule violations, unmade required choices, choose-by-hand
 * entries) and markers (`◇`: tier C "not checked" findings carried from the readers). Under D11
 * warn-only NOTHING but a technical error blocks anything: warnings and markers inform, persist onto
 * the saved sheet, and never disable a control.
 */
import { validateBuild, type BuildError, type CharacterBuild, type CharacterContent, type CharacterSheet, type Ruleset, type SheetWarning } from '@cn/fivetools';
import { MARKER_CODES } from './warning-grammar';

export interface CheckEntry {
  /** The message, one line, names and numbers only. */
  readonly message: string;
  /** The build field the entry belongs to (`baseAbilities.str`), for focusing; null when global. */
  readonly field: string | null;
  /** The stable id of the field's control in the builder (`cn-bld-f-baseabilities-str`). */
  readonly anchor: string | null;
  /** The group the entry belongs to (§3's fixed grammar; the glyph is `✕` / `△` / `◇`). */
  readonly kind: 'error' | 'warning' | 'marker';
}

export interface RuleCheck {
  /** Technical errors (malformed or unsaveable input) — the only group that disables Save (D7). */
  readonly technical: readonly CheckEntry[];
  /** Rule findings: violations, unmade required choices, choose-by-hand. They never block (D11). */
  readonly warnings: readonly CheckEntry[];
  /** Markers: tier C "not checked" findings. */
  readonly markers: readonly CheckEntry[];
  /** The derived snapshot of the build as understood (the scores step's totals read it; honest gaps stay gaps). */
  readonly sheet: CharacterSheet;
}

/** Runs the shared validator over the current choices and groups the result (§3's fixed grammar). */
export function runCheck(build: CharacterBuild, ruleset: Ruleset, content: CharacterContent): RuleCheck {
  const validation = validateBuild(build, ruleset, content);
  return {
    technical: validation.errors.map((e) => entry(e.message, e.field, 'error')),
    warnings: validation.warnings.filter((w) => !MARKER_CODES.has(w.code)).map((w) => entry(w.message, w.field, 'warning')),
    markers: validation.warnings.filter((w) => MARKER_CODES.has(w.code)).map((w) => entry(w.message, w.field, 'marker')),
    sheet: validation.sheet,
  };
}

function entry(message: string, field: string | undefined, kind: CheckEntry['kind']): CheckEntry {
  return { message, kind, field: field ?? null, anchor: field ? fieldAnchor(anchorFieldOf(field)) : null };
}

/** 1.6.3 (C8.4, D41): a per-class prepared warning field (`spells.preparedByClass.<uid>`) anchors to the
 * one prepared grid the stepper edits (`spells.prepared`) — the stepper edits the first class only, so
 * the class key in the field names the grid's owner, not a separate control. */
export function anchorFieldOf(field: string): string {
  return field.startsWith('spells.preparedByClass.') ? 'spells.prepared' : field;
}

/** A build field → the DOM anchor id of its control (`baseAbilities.str` → `cn-bld-f-baseabilities-str`). */
export function fieldAnchor(field: string): string {
  return `cn-bld-f-${field.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

/** The panel's counts line, words first: `2 warnings · 1 marker` — or `no findings` when clean. */
export function checkCounts(check: RuleCheck): string {
  if (!check.technical.length && !check.warnings.length && !check.markers.length) return 'no findings';
  const parts: string[] = [];
  const count = (n: number, word: string): string => `${n} ${n === 1 ? word : `${word}s`}`;
  if (check.technical.length) parts.push(`${count(check.technical.length, 'error')}`);
  if (check.warnings.length) parts.push(count(check.warnings.length, 'warning'));
  if (check.markers.length) parts.push(count(check.markers.length, 'marker'));
  return parts.join(' · ');
}

/**
 * The polite live-region sentence (D8): "Rule check: 2 warnings, 1 marker." The component re-sets the
 * region (empty, then value) so identical successive states re-announce.
 */
export function checkSentence(check: RuleCheck): string {
  if (!check.technical.length && !check.warnings.length && !check.markers.length) return 'Rule check: no findings.';
  const parts: string[] = [];
  const count = (n: number, word: string): string => `${n} ${n === 1 ? word : `${word}s`}`;
  if (check.technical.length) parts.push(count(check.technical.length, 'error'));
  if (check.warnings.length) parts.push(count(check.warnings.length, 'warning'));
  if (check.markers.length) parts.push(count(check.markers.length, 'marker'));
  return `Rule check: ${parts.join(', ')}.`;
}

/** Save is disabled only by a technical error — an unsaveable payload (D7); rule findings never disable it. */
export function saveBlocked(check: RuleCheck): { blocked: boolean; reason: string } {
  if (!check.technical.length) return { blocked: false, reason: '' };
  return { blocked: true, reason: check.technical.map((e) => e.message).join(' ') };
}

/** Whether a build field carries a technical error (the only case `aria-invalid` is set, §10.2). */
export function technicallyInvalid(check: RuleCheck, fieldPrefix: string): boolean {
  const head = fieldPrefix.toLowerCase();
  return check.technical.some((e) => e.field?.toLowerCase() === head || e.field?.toLowerCase().startsWith(`${head}.`) || e.field?.toLowerCase().startsWith(`${head}[`));
}

/** The inline warnings of one field (rendered on the field first, §10.2 — `aria-describedby` links them). */
export function fieldWarnings(check: RuleCheck, fieldPrefix: string): readonly CheckEntry[] {
  const head = fieldPrefix.toLowerCase();
  return [...check.warnings, ...check.markers].filter((e) => e.field?.toLowerCase() === head || e.field?.toLowerCase().startsWith(`${head}.`) || e.field?.toLowerCase().startsWith(`${head}[`));
}

export type { BuildError, SheetWarning };
