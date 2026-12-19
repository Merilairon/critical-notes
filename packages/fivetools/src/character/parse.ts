/**
 * Total-parse helpers for the readers: every accessor returns a value or null/marker, never throws.
 * The readers must stay total over arbitrary input (C1.2 acceptance: unknown shapes produce markers).
 */
import { KINDS } from '../kinds';
import { parseEntityTag, type EntityRef } from '../tags/registry';
import { splitTagArgs } from '../tags/tokenize';
import { isObject, type JsonObject } from '../util/object';
import { normalizeKey } from '../util/string';

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
export const isStr = (v: unknown): v is string => typeof v === 'string';

export function asObject(v: unknown): JsonObject | null {
  return isObject(v) ? v : null;
}

export function str(v: unknown): string | null {
  return isStr(v) ? v : null;
}

export function num(v: unknown): number | null {
  return isNum(v) ? v : null;
}

export function int(v: unknown): number | null {
  return isInt(v) ? v : null;
}

/** Lower-cased key used for ability/skill/category comparisons. */
export const key = (v: unknown): string => normalizeKey(isStr(v) ? v : '');

/** A 20-entry per-level table; returns null (not a marker — absence is normal) when the field is missing. */
export function levelTable(v: unknown): readonly number[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: number[] = [];
  for (const cell of v) {
    if (!isInt(cell) || cell < 0) return null;
    out.push(cell);
  }
  return out;
}

/** Parses a 5etools entity-ref string (`Name|Source` etc.) through the tag registry. */
export function parseRef(kind: keyof typeof KINDS, ref: string): EntityRef | null {
  const def = KINDS[kind];
  return parseEntityTag(def.tag ?? def.kind, splitTagArgs(ref));
}

/** Builds the entity uid for a tag-parsed ref. */
export function refUid(parsed: EntityRef): string {
  return `${parsed.kind}:${parsed.identity}`;
}

/** A `Name|Source` pair into a UidRef, through the tag parser so defaults match the dataset. */
export function nameSourceRef(kind: keyof typeof KINDS, name: string, source: string): { name: string; source: string; uid: string } {
  const parsed = parseRef(kind, `${name}|${source}`);
  return {
    name,
    source,
    uid: parsed ? refUid(parsed) : `${String(kind)}:${key(name)}|${key(source)}`,
  };
}

/** One `{@tag …}` occurrence found by the linear scanner (CodeQL #15–17: the old regexes backtracked polynomially). */
interface TagSpan {
  /** The tag name — the word after `{@` (no whitespace, `{` or `}`; real tag names never contain them). */
  name: string;
  /** The inner text, up to the terminator. */
  inner: string;
  /** Index just past the terminator. */
  end: number;
}

const isWs = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

/**
 * Scans `{@tag …}` occurrences left to right in one pass over the string — strictly linear, no
 * backtracking (the old regexes were quadratic on repeated `{@` or space runs; CodeQL #15–17).
 * `innerStopsAtPipe` selects the terminator set: tagText/tagTexts stop the inner text at the first
 * `|` or `}`; tagRefs stops it at the first `}` only (its inner text carries the `name|source` args).
 * When the inner scan reaches the end of the string with no terminator, no later `{@` can match
 * either (its terminator would have to lie in the same tail), so the scan stops there.
 */
function scanTags(value: string, innerStopsAtPipe: boolean): TagSpan[] {
  const out: TagSpan[] = [];
  let i = 0;
  while (i < value.length) {
    const start = value.indexOf('{@', i);
    if (start < 0) break;
    let j = start + 2;
    const nameStart = j;
    while (j < value.length && !isWs(value[j]) && value[j] !== '{' && value[j] !== '}') j++;
    if (j === nameStart || j >= value.length || !isWs(value[j])) {
      i = start + 1; // no name, or no whitespace after it: not a tag here; try the next `{@`
      continue;
    }
    const name = value.slice(nameStart, j);
    while (j < value.length && isWs(value[j])) j++;
    const innerStart = j;
    while (j < value.length && value[j] !== '}' && (!innerStopsAtPipe || value[j] !== '|')) j++;
    if (j >= value.length) break; // no terminator in the tail: no later position can match either
    out.push({ name, inner: value.slice(innerStart, j), end: j + 1 });
    i = j + 1;
  }
  return out;
}

/** Extracts `{@tag …}`'s inner text (first arg) from a string, or null when no tag is present. */
export function tagText(value: string): string | null {
  const span = scanTags(value, true)[0];
  return span && span.inner ? span.inner : null;
}

/** All `{@tag …}` inner texts of a string (used to pull item names out of proficiency strings). */
export function tagTexts(value: string): string[] {
  return scanTags(value, true)
    .map((span) => span.inner)
    .filter((inner) => inner !== '');
}

/** Full `{@tag name|source…}` tags of a string, parsed into refs of `kind` (source defaults per tag). */
export function tagRefs(value: string, kind: keyof typeof KINDS): { name: string; source: string; uid: string }[] {
  const out: { name: string; source: string; uid: string }[] = [];
  const def = KINDS[kind];
  for (const span of scanTags(value, false)) {
    if (!span.inner) continue;
    const parsed = parseEntityTag(span.name, splitTagArgs(span.inner));
    if (!parsed || parsed.kind !== def.kind) continue;
    out.push({ name: parsed.name, source: parsed.source, uid: `${parsed.kind}:${parsed.identity}` });
  }
  return out;
}

/** Picks the `level=N` filter value out of a `{@filter …}` cell (the 2014 pact table's slot-level column). */
export function filterLevel(value: string): number | null {
  const m = value.match(/level=(\d+)/);
  return m ? Number(m[1]) : null;
}

/** Walks `entries` and collects the names of named sub-entries (trait/feature names, no text). */
export function entryNames(entries: unknown): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!isObject(value)) return;
    if (isStr(value.name)) out.push(value.name);
    walk(value.entries);
    if (Array.isArray(value.items)) walk(value.items);
    if (isObject(value.entry)) walk([value.entry]);
  };
  walk(entries);
  return out;
}
