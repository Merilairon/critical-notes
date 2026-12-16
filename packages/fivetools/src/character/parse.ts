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

/** Extracts `{@tag …}`'s inner text (first arg) from a string, or null when no tag is present. */
export function tagText(value: string): string | null {
  const m = value.match(/\{@[^ ]+\s+([^}|]*)(\||\})/);
  return m && m[1] ? m[1] : null;
}

/** All `{@tag …}` inner texts of a string (used to pull item names out of proficiency strings). */
export function tagTexts(value: string): string[] {
  const out: string[] = [];
  const re = /\{@[^ }]+\s+([^}|]+)(\||\})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) if (m[1]) out.push(m[1]);
  return out;
}

/** Full `{@tag name|source…}` tags of a string, parsed into refs of `kind` (source defaults per tag). */
export function tagRefs(value: string, kind: keyof typeof KINDS): { name: string; source: string; uid: string }[] {
  const out: { name: string; source: string; uid: string }[] = [];
  const re = /\{@([^ }]+)\s+([^}]+)\}/g;
  let m: RegExpExecArray | null;
  const def = KINDS[kind];
  while ((m = re.exec(value))) {
    const parsed = parseEntityTag(m[1]!, splitTagArgs(m[2]!));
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
