/**
 * The stored character sheet (release 1.5; docs/design/character-sheet.md §2, task C2.1): what the
 * `character_sheets` columns hold — `ruleset`, `sheetVersion`, the `build`/`derived` trees, the level-up log
 * and the D14 play-tracking fields — and what `page_revisions.sheet_payload` snapshots. One schema shared by
 * server, browser and export; `sheetVersion` carries the evolution (§3: `upgradeSheet` is its only conversion
 * path, added when a second version exists).
 *
 * Bounds are the point of this file (C0.4: "limits on every string and array", enforced twice — this schema
 * and the route's body limit). The modelled fields carry their own limits, and every other value in the trees
 * is bounded by `sheetTreeIssue` (depth, string length, array length, key count) — so nothing unbounded can be
 * stored whatever the engine later adds. The exact shapes of `build` and `derived` are finalised by C1.3's
 * validator; the ruleset-specific validation (the condition vocabulary, the `exhaustionModel` cap) lives in
 * code (C2.2), never in this schema.
 */
import * as z from 'zod';
import { RESOURCE_KEYS } from '@cn/fivetools';
import { rulesetSchema } from './campaign';
import { ABILITY_KEYS } from './facets';

/** The current sheet JSON version; bumps only when `build`/`derived` change incompatibly (C0.4 §3). */
export const SHEET_VERSION = 1;
/** The highest version a stored payload may carry: old revisions keep their original version until upgraded. */
const MAX_SHEET_VERSION = 99;

/** The deep bound of the sheet's JSON trees: every string, array, object and nesting level is limited. */
export const SHEET_TREE_LIMITS = { depth: 12, string: 2000, array: 200, keys: 100 } as const;

/** First violation found while walking a sheet tree, or null. Exported for tests. */
export function sheetTreeIssue(
  value: unknown,
  path: (string | number)[] = [],
  depth = 0,
): { message: string; path: (string | number)[] } | null {
  if (depth > SHEET_TREE_LIMITS.depth) return { message: `nested deeper than ${SHEET_TREE_LIMITS.depth} levels`, path };
  if (typeof value === 'string') {
    if (value.length > SHEET_TREE_LIMITS.string) return { message: `a string longer than ${SHEET_TREE_LIMITS.string} characters`, path };
  } else if (Array.isArray(value)) {
    if (value.length > SHEET_TREE_LIMITS.array) return { message: `an array longer than ${SHEET_TREE_LIMITS.array} items`, path };
    for (let i = 0; i < value.length; i++) {
      const issue = sheetTreeIssue(value[i], [...path, i], depth + 1);
      if (issue) return issue;
    }
  } else if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > SHEET_TREE_LIMITS.keys) return { message: `an object with more than ${SHEET_TREE_LIMITS.keys} keys`, path };
    for (const [key, child] of entries) {
      if (key.length > SHEET_TREE_LIMITS.string) return { message: `a key longer than ${SHEET_TREE_LIMITS.string} characters`, path: [...path, key] };
      const issue = sheetTreeIssue(child, [...path, key], depth + 1);
      if (issue) return issue;
    }
  }
  return null; // numbers, booleans and null: JSON numbers are finite; the modelled fields bound what matters
}

/** Any JSON value under the tree limits — the catchall of the modelled objects, so unknown keys are kept, never dropped, and always bounded. */
const treeValue = z.unknown().superRefine((value, ctx) => {
  const issue = sheetTreeIssue(value);
  if (issue) ctx.addIssue({ code: 'custom', message: `${issue.message} at ${issue.path.length ? issue.path.join('.') : 'the root'}` });
});

/** A bounded object: the modelled keys are validated by `shape`, every other key is kept and deep-bounded. */
const tree = <T extends z.ZodRawShape>(shape: T) => z.object(shape).catchall(treeValue);

// The facet conventions: a 5etools uid, a page id, small counters.
const uid = z.string().max(300);
const uidList = (max: number) => z.array(uid).max(max).optional();

/** D14: bounded death-save counters. */
export const sheetDeathSavesSchema = z
  .object({ successes: z.number().int().min(0).max(3), failures: z.number().int().min(0).max(3) })
  .strict();
export type SheetDeathSaves = z.infer<typeof sheetDeathSavesSchema>;

/** D14: one condition — `uid` from the ruleset's condition entities (validated in code), optional note. */
export const sheetConditionSchema = z.object({ uid: z.string().min(1).max(300), note: z.string().max(200).optional() }).strict();
export type SheetCondition = z.infer<typeof sheetConditionSchema>;

/** D14: the condition list — max 20 uniform objects. */
export const sheetConditionsSchema = z.array(sheetConditionSchema).max(20);

/** D14: the exhaustion level — 0–10 here; the ruleset's `exhaustionModel` cap (6 or 10) is enforced in code. */
export const sheetExhaustionSchema = z.number().int().min(0).max(10);

/**
 * The stored build (the choices; C0.4 §2): ability method and scores, species/background uids, class entries
 * (uid, subclass uid, level, order — the facet `classes` shape plus the pick order), skill/tool/language
 * picks, feats, spell choices, equipment choices, the HP method per level and the choose-by-hand entries.
 */
export const sheetBuildSchema = tree({
  /** How the six ability scores were produced. */
  abilityMethod: z.enum(['standard', 'pointBuy', 'manual', 'roll']).optional(),
  abilities: z.record(z.enum(ABILITY_KEYS), z.number().int().min(1).max(30)).optional(),
  name: z.string().max(80).optional(),
  speciesUid: uid.nullable().optional(),
  backgroundUid: uid.nullable().optional(),
  classes: z
    .array(
      tree({
        classUid: uid,
        subclassUid: uid.nullable().optional(),
        level: z.number().int().min(1).max(20),
        order: z.number().int().min(0).max(19).optional(),
      }),
    )
    // Multiclassing caps at a handful of classes; 20 is the hard bound (one per character level).
    .max(20)
    .optional(),
  skills: z.array(z.string().max(100)).max(20).optional(),
  tools: z.array(z.string().max(100)).max(20).optional(),
  languages: z.array(z.string().max(100)).max(30).optional(),
  feats: z
    .array(tree({ uid: uid.optional(), name: z.string().max(200).optional() }))
    .max(20)
    .optional(),
  spells: tree({
    cantrips: uidList(20),
    known: uidList(100),
    prepared: uidList(100),
    /** Per-class prepared lists (1.6.3, D41): class uid → that class's own prepared uids. Additive and
     *  optional — stored flat `prepared` lists keep parsing and read through the engine's migration
     *  rule; no migration, no SHEET_VERSION bump. */
    preparedByClass: z.record(uid, z.array(uid).max(100)).optional(),
    pact: uid.nullable().optional(),
    invocations: uidList(20),
    fightingStyle: z.string().max(100).optional(),
  }).optional(),
  equipment: z
    .array(tree({ uid: uid.optional(), name: z.string().max(200).optional(), count: z.number().int().min(0).max(99).optional() }))
    .max(50)
    .optional(),
  /** The HP method chosen for each level (C0.3 §5: roll / average / manual, the choice is stored). */
  hpMethod: z
    .array(tree({ level: z.number().int().min(1).max(20), method: z.enum(['average', 'roll', 'manual']), hp: z.number().int().min(0).max(9999).optional() }))
    .max(20)
    .optional(),
  /** Tier B choose-by-hand entries (C0.3 §14.3): what the user must settle by hand, kept as warnings. */
  byHand: z
    .array(tree({ key: z.string().max(100), note: z.string().max(500).optional() }))
    .max(50)
    .optional(),
});
export type SheetBuild = z.output<typeof sheetBuildSchema>;

/**
 * The stored derived snapshot (C0.4 §2): the numbers, lists, warnings and markers the validator returned for
 * that build — rendered as-is by the PDF and history, never re-derived. Lists that feed the sheet (features,
 * warnings) are bounded; everything else is deep-bounded by the tree limits.
 */
export const sheetDerivedSchema = tree({
  level: z.number().int().min(1).max(20).optional(),
  proficiencyBonus: z.number().int().min(0).max(20).optional(),
  hpMax: z.number().int().min(0).max(9999).optional(),
  ac: z.number().int().min(0).max(99).optional(),
  speed: z.number().int().min(0).max(999).optional(),
  initiativeBonus: z.number().int().min(-99).max(99).optional(),
  passivePerception: z.number().int().min(0).max(99).optional(),
  abilities: z.record(z.enum(ABILITY_KEYS), z.number().int().min(1).max(30)).optional(),
  /** Save and skill modifiers by key (bounded small numbers). */
  saves: z.record(z.string().max(100), z.number().int().min(-99).max(99)).optional(),
  skills: z.record(z.string().max(100), z.number().int().min(-99).max(99)).optional(),
  /** Spell slots per level (index 0 = 1st); a full caster tops out at 9. */
  slots: z.array(z.number().int().min(0).max(20)).max(9).optional(),
  /** The character's features (the 40-feature character is the PDF budget case; 200 is the hard bound). */
  features: z
    .array(tree({ name: z.string().max(200), sourceUid: uid.optional() }))
    .max(200)
    .optional(),
  /** Warnings and markers that persist on the sheet (D11: warn only; D9 of the builder UI: they never disappear on their own). */
  warnings: z
    .array(tree({ message: z.string().max(500), field: z.string().max(100).optional() }))
    .max(200)
    .optional(),
});
export type SheetDerived = z.output<typeof sheetDerivedSchema>;

/** One level-up log entry: level, class, the choices made, HP result, the revision it produced (C4.2's undo reads this). */
export const sheetLevelUpLogEntrySchema = tree({
  level: z.number().int().min(1).max(20),
  classUid: uid,
  revision: z.number().int().min(1).optional(),
  hp: z.number().int().min(0).max(9999).optional(),
});
export type SheetLevelUpLogEntry = z.output<typeof sheetLevelUpLogEntrySchema>;

/** The level-up log: one entry per level-up (a character has at most 19). */
export const sheetLevelUpLogSchema = z.array(sheetLevelUpLogEntrySchema).max(20);

/**
 * The spent rest state (C3.4) — the rest_state column and the sheet-update path's rest input. Only what was
 * SPENT is stored; the maxima are derived on every read from the build and the class data, so a rules-data
 * change moves the maxima without touching stored state. Every field is optional (a partial input keeps the
 * omitted fields) and bounded; the service refuses spends beyond the derived maxima. The resource keys are
 * single-sourced in @cn/fivetools (RESOURCE_KEYS).
 */
export const restSpentSchema = z.object({
  /** Non-pact spell slots spent per level (index 0 = 1st), at most the 9 slot levels. */
  slots: z.array(z.number().int().min(0).max(99)).max(9).optional(),
  /** Pact-magic slots spent (one pool; pact magic is separate from the slot table). */
  pact: z.number().int().min(0).max(99).optional(),
  /** Hit dice spent per class entry (a multiclass character has one pool per class). */
  hitDice: z
    .array(z.object({ classUid: uid, spent: z.number().int().min(0).max(20) }))
    .max(20)
    .optional(),
  /** Class resources spent per class entry and resource key. */
  resources: z
    .array(z.object({ classUid: uid, key: z.enum(RESOURCE_KEYS), spent: z.number().int().min(0).max(99) }))
    .max(20)
    .optional(),
});
export type RestSpent = z.output<typeof restSpentSchema>;

/**
 * The stored sheet payload — the `character_sheets` JSON columns and the `page_revisions.sheet_payload`
 * snapshot. The row's `revision` column (the stale-write check) is deliberately not part of the payload: it is
 * compared, never stored inside the JSON. `gmNotes` is GM-only; the player projection removes it (C2.2).
 */
export const characterSheetSchema = z.object({
  /** '2014' | '2024' — one ruleset per character, recorded on the sheet, never rewritten by a campaign edition change. */
  ruleset: rulesetSchema,
  sheetVersion: z.number().int().min(1).max(MAX_SHEET_VERSION),
  build: sheetBuildSchema,
  derived: sheetDerivedSchema,
  levelUpLog: sheetLevelUpLogSchema.default([]),
  deathSaves: sheetDeathSavesSchema.default({ successes: 0, failures: 0 }),
  conditions: sheetConditionsSchema.default([]),
  exhaustion: sheetExhaustionSchema.default(0),
  concentration: z.string().max(200).default(''),
  gmNotes: z.string().max(2000).default(''),
  /** C3.4: the spent rest state; defaulted so payloads written before it parse unchanged (SHEET_VERSION stays 1). */
  restState: restSpentSchema.default({}),
});
export type CharacterSheetPayload = z.output<typeof characterSheetSchema>;
export type CharacterSheetInput = z.input<typeof characterSheetSchema>;
