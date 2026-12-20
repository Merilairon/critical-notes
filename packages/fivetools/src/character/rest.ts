/**
 * The rest computation (C3.4): the trackable rest state of a sheet — spell slots (pact magic separate), hit
 * dice per class and the ruleset's class resources — with the maxima derived from the build and the class
 * data, and the recovery a short or long rest applies. Pure and total: an underivable maximum is an honest
 * gap (the resource is not tracked), never a guess. The rules live in the ruleset (ruleset/character.ts,
 * with the book text quoted there); this module only computes.
 *
 * One write path: the server stores only what was SPENT (RestSpent, the rest_state column) and derives the
 * maxima on every read, so a rules-data change moves the maxima without touching stored state.
 */
import { key } from './parse';
import type { CharacterBuild, DerivedSheet } from './build';
import type { ClassOptions } from './types';
import type { CharacterRules, ResourceKey, RestRecovery } from '../ruleset/character';

export interface RestSpentEntry {
  readonly classUid: string;
  readonly spent: number;
}
export interface RestSpentResource extends RestSpentEntry {
  readonly key: ResourceKey;
}

/** The stored rest state (the rest_state column): only what was spent, never maxima. All fields optional. */
export interface RestSpent {
  readonly slots?: readonly number[];
  readonly pact?: number;
  readonly hitDice?: readonly RestSpentEntry[];
  readonly resources?: readonly RestSpentResource[];
}

/** The rest state as the sheet answers it: maxima derived, spent clamped into range. */
export interface RestView {
  /** Non-pact spell slots, index 0 = 1st level (mirrors derived.slots). */
  readonly slots: { readonly max: readonly number[]; readonly spent: readonly number[] };
  readonly pact: { readonly max: number; readonly slotLevel: number; readonly spent: number } | null;
  readonly hitDice: readonly {
    readonly classUid: string;
    readonly name: string;
    readonly faces: number;
    readonly max: number;
    readonly spent: number;
  }[];
  readonly resources: readonly {
    readonly classUid: string;
    readonly className: string;
    readonly key: ResourceKey;
    readonly label: string;
    readonly max: number;
    readonly spent: number;
    /** The effective short-rest recovery at this class level (the shortAllFromLevel gate applied). */
    readonly short: RestRecovery;
  }[];
}

const clamp = (v: number, max: number) => Math.max(0, Math.min(Math.floor(v), max));
const spentOf = (list: readonly RestSpentEntry[] | undefined, classUid: string) => list?.find((e) => e.classUid === classUid)?.spent ?? 0;

/** The effective short-rest recovery of a rule at a class level (the shortAllFromLevel gate applied). */
const shortAt = (rule: { readonly short: RestRecovery; readonly shortAllFromLevel?: number }, level: number): RestRecovery =>
  rule.shortAllFromLevel != null && level >= rule.shortAllFromLevel ? 'all' : rule.short;

/** The feature grants of a class option, by normalized feature name (levels 1–20 plans plus variant features). */
function featureNames(options: ClassOptions): Map<string, { level: number; className: string }> {
  const out = new Map<string, { level: number; className: string }>();
  for (const plan of options.levels) for (const f of plan.features) if (!out.has(key(f.ref.name))) out.set(key(f.ref.name), { level: f.ref.level, className: f.ref.className });
  for (const f of options.variantFeatures) if (!out.has(key(f.ref.name))) out.set(key(f.ref.name), { level: f.ref.level, className: f.ref.className });
  return out;
}

/**
 * The rest view of a sheet: maxima from the build, the derived snapshot and the class data; spent clamped
 * into range. `resolveClass` maps a build classUid to its ClassOptions (null when the data no longer has it).
 */
export function restViewOf(args: {
  readonly build: CharacterBuild;
  readonly derived: Pick<DerivedSheet, 'slots' | 'pact' | 'abilities'>;
  readonly spent: RestSpent;
  readonly resolveClass: (uid: string) => ClassOptions | null;
  readonly rules: CharacterRules;
}): RestView {
  const { build, derived, spent, resolveClass, rules } = args;
  const slotMax = derived.slots ?? [];
  const slots = {
    max: slotMax,
    spent: slotMax.map((max, i) => clamp(spent.slots?.[i] ?? 0, max)),
  };
  const pactMax = derived.pact;
  const pact = pactMax ? { max: pactMax.slots, slotLevel: pactMax.slotLevel, spent: clamp(spent.pact ?? 0, pactMax.slots) } : null;

  const hitDice: { classUid: string; name: string; faces: number; max: number; spent: number }[] = [];
  const resources: { classUid: string; className: string; key: ResourceKey; label: string; max: number; spent: number; short: RestRecovery }[] = [];
  for (const entry of build.classes ?? []) {
    const level = typeof entry.level === 'number' ? entry.level : 0;
    const options = resolveClass(entry.classUid);
    if (!options) continue;
    if (options.hd && level >= 1) {
      hitDice.push({ classUid: entry.classUid, name: options.name, faces: options.hd.faces, max: level, spent: clamp(spentOf(spent.hitDice, entry.classUid), level) });
    }
    const features = featureNames(options);
    for (const rule of rules.resources) {
      let max: number | null;
      if ('column' in rule.max) {
        const column = options.resourceColumns[key(rule.max.column)];
        const cell = column && level >= 1 && level <= column.length ? column[level - 1] : null;
        max = cell ?? null;
      } else {
        const feature = features.get(key(rule.max.feature));
        if (!feature || feature.level > level) continue; // the class does not have the feature (yet)
        if ('chaMod' in rule.max) {
          const cha = derived.abilities?.cha;
          const mod = typeof cha === 'number' ? rules.abilityModifier(cha) : null;
          if (mod == null) continue; // honest gap: no Charisma score, no maximum
          max = Math.max(1, mod);
        } else {
          const table = rule.max.byClass[key(feature.className)];
          if (!table) continue; // honest gap: no maximum table for this class
          max = level >= 1 && level <= table.length ? (table[level - 1] ?? null) : null;
        }
      }
      if (max == null || max <= 0) continue; // not gained yet, or unbounded ('Unlimited') — not tracked
      const spentEntry = spent.resources?.find((e) => e.classUid === entry.classUid && e.key === rule.key);
      resources.push({
        classUid: entry.classUid,
        className: options.name,
        key: rule.key,
        label: rule.label,
        max,
        spent: clamp(spentEntry?.spent ?? 0, max),
        short: shortAt(rule, level),
      });
    }
  }
  return { slots, pact, hitDice, resources };
}

/**
 * The spent state after a rest. A long rest recovers all spent slots, pact slots and resources, and the hit
 * dice per the ruleset ('half': up to half of the total pool, minimum 1, taken in build order — the books
 * leave the choice to the player; 'all': every spent die). A short rest recovers the pact slots when the
 * ruleset says so, and each resource per its short recovery; slots and hit dice are untouched (hit dice are
 * SPENT on a short rest, never regained).
 */
export function applyRest(view: RestView, type: 'short' | 'long', rules: CharacterRules): RestSpent {
  if (type === 'long') {
    let budget = rules.longRestHitDice === 'all' ? Number.POSITIVE_INFINITY : Math.max(1, Math.floor(view.hitDice.reduce((n, h) => n + h.max, 0) / 2));
    const hitDice = view.hitDice.map((h) => {
      const recovered = Math.min(h.spent, budget);
      budget -= recovered;
      return { classUid: h.classUid, spent: h.spent - recovered };
    });
    return {
      slots: view.slots.max.map(() => 0),
      pact: 0,
      hitDice,
      resources: view.resources.map((r) => ({ classUid: r.classUid, key: r.key, spent: 0 })),
    };
  }
  return {
    slots: view.slots.spent,
    pact: rules.shortRestPactSlots ? 0 : (view.pact?.spent ?? 0),
    hitDice: view.hitDice.map((h) => ({ classUid: h.classUid, spent: h.spent })),
    resources: view.resources.map((r) => ({
      classUid: r.classUid,
      key: r.key,
      spent: r.short === 'all' ? 0 : r.short === 'single' ? Math.max(0, r.spent - 1) : r.spent,
    })),
  };
}

/**
 * Validates a spent input against the view's maxima (the sheet-update path's rest spends). Returns the first
 * problem as a readable message, or null when the input is within bounds. Entries for classes or resources
 * the character does not have are refused — an honest refusal, never a silent clamp.
 */
export function validateSpent(view: RestView, input: RestSpent): string | null {
  if (input.slots !== undefined) {
    if (input.slots.length > view.slots.max.length) return `Too many slot entries: the character has ${view.slots.max.length} slot levels`;
    for (let i = 0; i < input.slots.length; i++) {
      const v = input.slots[i]!;
      if (!Number.isInteger(v) || v < 0) return `Slot level ${i + 1}: spent must be a non-negative integer`;
      if (v > view.slots.max[i]!) return `Slot level ${i + 1}: ${v} spent exceeds the maximum of ${view.slots.max[i]}`;
    }
  }
  if (input.pact !== undefined) {
    if (!view.pact) return 'This character has no pact-magic slots';
    if (!Number.isInteger(input.pact) || input.pact < 0 || input.pact > view.pact.max) return `Pact slots: spent must be 0 to ${view.pact.max}`;
  }
  for (const e of input.hitDice ?? []) {
    const h = view.hitDice.find((x) => x.classUid === e.classUid);
    if (!h) return `Unknown class ${e.classUid} in the hit-dice spend`;
    if (!Number.isInteger(e.spent) || e.spent < 0 || e.spent > h.max) return `Hit dice of ${h.name}: spent must be 0 to ${h.max}`;
  }
  for (const e of input.resources ?? []) {
    const r = view.resources.find((x) => x.classUid === e.classUid && x.key === e.key);
    if (!r) return `This character has no ${e.key} resource on ${e.classUid}`;
    if (!Number.isInteger(e.spent) || e.spent < 0 || e.spent > r.max) return `${r.label}: spent must be 0 to ${r.max}`;
  }
  return null;
}

/** Merges a partial spent input into the current spent state (omitted fields keep their current values). */
export function mergeSpent(current: RestSpent, input: RestSpent): RestSpent {
  return {
    slots: input.slots ?? current.slots ?? [],
    pact: input.pact ?? current.pact ?? 0,
    hitDice: input.hitDice ?? current.hitDice ?? [],
    resources: input.resources ?? current.resources ?? [],
  };
}
