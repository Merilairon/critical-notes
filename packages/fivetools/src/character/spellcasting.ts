/**
 * Spellcasting-progression reader: slot tables, cantrips, prepared/known counts, the pact table and
 * `additionalSpells` grants. Both data shapes are detected from the data itself: the 2014 pact table
 * carries its slot level as a `{@filter …|level=N}` tag, the 2024 one as a plain number; the prepared
 * count is a `<$…$>` formula (2014) or a fixed per-level progression (2024). Malformed shapes → markers.
 */
import type { CasterProgression, CharacterRules } from '../ruleset/character';
import type { SheetWarning } from './build';
import { marker, type Marker } from './markers';
import { asObject, filterLevel, int, isStr, key, levelTable, tagTexts } from './parse';
import { asArray } from '../util/object';
import type { AdditionalSpellGroup, AdditionalSpells, PactLevelRow, PreparedSpellsInfo, SpellcastingInfo, SpellcastingLevel } from './types';

const SCHOOL_CODES: Readonly<Record<string, string>> = {
  a: 'abjuration', c: 'conjuration', d: 'divination', e: 'enchantment', i: 'illusion', n: 'necromancy', t: 'transmutation', v: 'evocation', p: 'psionic',
};

/** `casterProgression` data values → the engine's CasterProgression. */
export function readCasterProgression(value: unknown): CasterProgression {
  const v = key(value);
  if (v === 'full') return 'full';
  if (v === '1/2' || v === 'half' || v === 'artificer') return 'half';
  if (v === '1/3' || v === 'third') return 'third';
  if (v === 'pact') return 'pact';
  return 'none';
}

/** Spell slots per level from `classTableGroups[].rowsSpellProgression` (20 rows of up to 9 counts). */
function readSlotTable(groups: readonly unknown[]): { table: readonly (readonly number[])[] | null; markers: Marker[] } {
  const markers: Marker[] = [];
  for (const group of groups) {
    const obj = asObject(group);
    if (!obj) continue;
    const rows = asArray(obj.rowsSpellProgression);
    if (!rows.length) continue;
    const table: number[][] = [];
    for (const row of rows) {
      if (!Array.isArray(row)) {
        markers.push(marker('unknown-shape', 'rowsSpellProgression'));
        return { table: null, markers };
      }
      const cells = row.map((c) => int(c));
      if (cells.some((c) => c == null || c < 0)) {
        markers.push(marker('unknown-shape', 'rowsSpellProgression'));
        return { table: null, markers };
      }
      table.push(cells.filter((c): c is number => c != null));
    }
    return { table, markers };
  }
  return { table: null, markers };
}

/**
 * The pact table (one `classTableGroups` group of plain rows). 2014 columns: cantrips, known, slots,
 * slot level (a `{@filter}` tag), invocations. 2024 columns: invocations, cantrips, prepared, slots,
 * slot level (number). The row shape tells the two apart; anything else is an unknown-shape marker.
 */
function readPactTable(groups: readonly unknown[]): { table: readonly PactLevelRow[] | null; markers: Marker[] } {
  const markers: Marker[] = [];
  for (const group of groups) {
    const obj = asObject(group);
    if (!obj || !Array.isArray(obj.rows)) continue;
    if (Array.isArray(obj.rowsSpellProgression) && obj.rowsSpellProgression.length) continue;
    const rows = obj.rows;
    const table: PactLevelRow[] = [];
    let shapeKnown = false;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 5) {
        markers.push(marker('unknown-shape', 'pact table row'));
        return { table: null, markers };
      }
      if (isStr(row[3])) {
        shapeKnown = true;
        const slotLevel = filterLevel(row[3]);
        table.push({
          cantrips: int(row[0]),
          known: int(row[1]),
          prepared: null,
          slots: int(row[2]),
          slotLevel,
          invocations: int(row[4]),
        });
      } else if (row.every((c) => int(c) != null)) {
        shapeKnown = true;
        table.push({
          cantrips: int(row[1]),
          known: null,
          prepared: int(row[2]),
          slots: int(row[3]),
          slotLevel: int(row[4]),
          invocations: int(row[0]),
        });
      } else {
        markers.push(marker('unknown-shape', 'pact table row'));
        return { table: null, markers };
      }
    }
    if (shapeKnown) return { table, markers };
  }
  return { table: null, markers };
}

/** The 2014 prepared formula, e.g. `<$level$> + <$wis_mod$>` or `<$level$> / 2 + <$cha_mod$>`. */
function readPreparedFormula(value: unknown): { formula: PreparedSpellsInfo['formula']; ability: string | null; markers: Marker[] } {
  const text = isStr(value) ? value : null;
  if (!text) return { formula: null, ability: null, markers: [marker('unknown-shape', 'preparedSpells')] };
  const markers: Marker[] = [];
  const tokens = [...text.matchAll(/<\$([^$]+)\$>/g)].map((m) => m[1]!.trim());
  if (!tokens.length) {
    markers.push(marker('unparsed-choice', 'preparedSpells formula'));
    return { formula: null, ability: null, markers };
  }
  let formula: PreparedSpellsInfo['formula'] = null;
  let ability: string | null = null;
  // `level / 2` may sit between the variable markers, so the whole string decides the formula
  const whole = text.replace(/<\$|\$>/g, '').replace(/\s+/g, '').toLowerCase();
  if (whole.includes('level/2')) formula = 'halfLevel';
  for (const token of tokens) {
    const normalized = token.replace(/\s+/g, '').toLowerCase();
    if (normalized === 'level' || normalized === 'level/2') {
      // '<$level$> / 2' produces a bare level token after the whole-string check set halfLevel
      if (formula == null) formula = normalized === 'level' ? 'level' : 'halfLevel';
    } else if (normalized.endsWith('_mod')) {
      ability = key(normalized.slice(0, -'_mod'.length));
    } else {
      markers.push(marker('unparsed-choice', `preparedSpells formula: ${token}`));
    }
  }
  return { formula, ability, markers };
}

/** Prepared-spell counts: the 2014 formula, the 2024 progression, plus the change timing. */
function readPrepared(data: Record<string, unknown>): PreparedSpellsInfo | null {
  const hasFormula = data.preparedSpells != null;
  const progression = levelTable(data.preparedSpellsProgression);
  if (!hasFormula && progression == null) return null;
  const markers: Marker[] = [];
  let formula: PreparedSpellsInfo['formula'] = null;
  let formulaAbility: string | null = null;
  if (hasFormula) {
    const parsed = readPreparedFormula(data.preparedSpells);
    formula = parsed.formula;
    formulaAbility = parsed.ability;
    markers.push(...parsed.markers);
  }
  const changeRaw = key(data.preparedSpellsChange);
  const change = changeRaw === 'restlong' ? 'restLong' : changeRaw === 'level' ? 'level' : null;
  return { formula, formulaAbility, progression, change, markers };
}

/** The full spellcasting block of a class entity. */
export function readSpellcasting(data: Record<string, unknown>): SpellcastingInfo {
  const markers: Marker[] = [];
  const groups = asArray(data.classTableGroups);
  const slots = readSlotTable(groups);
  markers.push(...slots.markers);
  // The pact table is the plain `rows` group of a Pact Magic class; other classes' feature tables are not it.
  const pact = readCasterProgression(data.casterProgression) === 'pact' ? readPactTable(groups) : { table: null, markers: [] as Marker[] };
  markers.push(...pact.markers);
  const cantrips = levelTable(data.cantripProgression);
  if (data.cantripProgression != null && cantrips == null) markers.push(marker('unknown-shape', 'cantripProgression'));
  const known = levelTable(data.spellsKnownProgression);
  if (data.spellsKnownProgression != null && known == null) markers.push(marker('unknown-shape', 'spellsKnownProgression'));
  const knownFixed = levelTable(data.spellsKnownProgressionFixed);
  if (data.spellsKnownProgressionFixed != null && knownFixed == null) markers.push(marker('unknown-shape', 'spellsKnownProgressionFixed'));
  const prepared = readPrepared(data);
  if (prepared) markers.push(...prepared.markers);
  const ability = isStr(data.spellcastingAbility) ? key(data.spellcastingAbility) : null;
  return {
    progression: readCasterProgression(data.casterProgression),
    ability,
    slotTable: slots.table,
    cantrips,
    prepared,
    known,
    knownFixed,
    pactTable: pact.table,
    markers,
  };
}

/**
 * When a caster's prepared/known list may change (C-12): from its data, else the class model
 * (a known-spells caster changes on level-up), else the ruleset default. One home for the timing
 * rule (1.6.2, C7.1) — levelup.ts and validate.ts each carried their own copy before.
 */
export function preparedChangeOf(info: SpellcastingInfo, rules: CharacterRules): 'restLong' | 'level' | null {
  return info.prepared?.change ?? (info.known ? 'level' : rules.defaultPreparedChange);
}

/**
 * The re-prepare gate of the two 1.6.2 write paths (D37/D38), over the derived per-class values.
 * 'refused' when no prepared-casting class is restLong-editable (pure level-locked or known-only
 * builds, untimed casters, non-casters); 'warned' when at least one restLong-editable prepared
 * caster exists beside a level-locked or untimed one (mixed timing — the edit is allowed and the
 * warning rides the sheet, D38); 'allowed' otherwise. Pure and total; server and web share it.
 *
 * Since 1.6.3 (D41) this tri-state governs LEGACY flat-list writes only: per-class lists answer
 * per class through `classReprepareGate` below, and a build that stores `preparedByClass` never
 * needs the mixed-timing compromise.
 */
export function reprepareGate(
  classes: readonly { prepared: number | null; preparedChange: 'restLong' | 'level' | null }[],
): 'allowed' | 'warned' | 'refused' {
  const casters = classes.filter((c) => c.prepared != null);
  if (!casters.length) return 'refused';
  const restLong = casters.filter((c) => c.preparedChange === 'restLong');
  if (!restLong.length) return 'refused';
  return restLong.length === casters.length ? 'allowed' : 'warned';
}

/**
 * The per-class re-prepare gate (1.6.3, D41): each class's own prepared list follows its own
 * timing — 'allowed' when the class is a restLong-editable prepared caster, 'refused' otherwise
 * (level-locked, untimed, known-only, non-caster). The per-class write paths (sheet edit, long
 * rest, level-up, MCP tool) ask this per class, so a mixed-timing multiclass needs no compromise:
 * each list is gated by the class that owns it.
 */
export function classReprepareGate(prepared: number | null, preparedChange: 'restLong' | 'level' | null): 'allowed' | 'refused' {
  return prepared != null && preparedChange === 'restLong' ? 'allowed' : 'refused';
}

/**
 * The shared write-side materialisation of stored prepared lists (1.6.3, D41) — the migration read of
 * validate.ts as a transform, so every per-class write path (level-up, long rest, the standalone
 * re-prepare) materialises identically and no stored list is ever deleted unread. `casters` is the
 * build's prepared-casting classes in order (the first is the migration read's inheritance target),
 * each with the display name the warning carries. Returns the map to store, whether the legacy flat
 * key may be cleared (only where its content was just copied into the map — an empty flat key loses
 * nothing), and the honest warning a multiclass materialisation rides.
 */
export function materializePreparedLists(
  spells: { prepared?: unknown; preparedByClass?: unknown },
  casters: readonly { classUid: string; name: string }[],
): { map: Record<string, string[]>; clearFlat: boolean; warning: SheetWarning | null } {
  const storedMap = spells.preparedByClass;
  // The same hasMap predicate validate.ts uses: a present object with at least one key is a map (an
  // empty {} is no map — the flat list still migrates), so read and write never disagree.
  const storedEntries: [string, unknown][] =
    storedMap != null && typeof storedMap === 'object' && !Array.isArray(storedMap) ? Object.entries(storedMap) : [];
  const flat = (Array.isArray(spells.prepared) ? spells.prepared : []).filter(isStr);
  const map: Record<string, string[]> = {};
  if (storedEntries.length) {
    // A stored map wins: copy its entries. A flat list stored beside it is left untouched — the
    // validator warns that the per-class lists win, and no stored uid is ever deleted unread.
    for (const [k, v] of storedEntries) map[k] = (Array.isArray(v) ? v : []).filter(isStr);
    return { map, clearFlat: false, warning: null };
  }
  if (flat.length && casters.length) {
    // The migration read made explicit: the first prepared-casting class inherits the flat list. A
    // multiclass mapping is the decision's honest-warning leg, so the warning rides the write too —
    // a sheet whose first 1.6.3 write is a per-class write must not migrate silently.
    map[casters[0]!.classUid] = flat;
    const warning: SheetWarning | null =
      casters.length > 1
        ? {
            code: 'spell-prepared-legacy-map',
            message: `the shared prepared list is read as ${casters[0]!.name}'s own list (per-class lists since 1.6.3); the other classes' lists read empty`,
            field: 'spells.prepared',
          }
        : null;
    return { map, clearFlat: true, warning };
  }
  // No stored map and nothing copied: an empty flat key loses nothing when cleared; a non-empty one
  // with no readable prepared caster is kept (never deleted unread).
  return { map, clearFlat: flat.length === 0, warning: null };
}

/** The per-level view the level plan carries (index lookups; null when the class has no such table). */
export function spellcastingAtLevel(info: SpellcastingInfo, level: number): SpellcastingLevel {
  const ix = level - 1;
  const row = (table: readonly number[] | null) => (table && ix >= 0 && ix < table.length ? table[ix]! : null);
  return {
    cantrips: row(info.cantrips),
    slots: info.slotTable && ix >= 0 && ix < info.slotTable.length ? info.slotTable[ix]! : null,
    known: row(info.known),
    prepared: info.prepared?.progression ? row(info.prepared.progression) : null,
    pact: info.pactTable && ix >= 0 && ix < info.pactTable.length ? info.pactTable[ix]! : null,
  };
}

/** The spell school letter → name (5etools codes). */
export function schoolName(code: unknown): string | null {
  const k = key(code);
  return SCHOOL_CODES[k] ?? (k ? k : null);
}

/**
 * `additionalSpells`: always-prepared/known/innate lists on classes, subclasses, species and feats.
 * One entry per group — unnamed (the base list) or named variants (e.g. a subclass's alternative
 * terrain lists). Values may be a flat `level → [names]` map or nested by cast type (`_`); names may
 * be strings or `{spell}` refs; `{choose: filter}` entries are a typed marker for the engine.
 */
export function readAdditionalSpells(value: unknown): AdditionalSpells | null {
  const entries = asArray(value);
  if (!entries.length) return null;
  const markers: Marker[] = [];
  const groups: AdditionalSpellGroup[] = [];
  interface MutableGroup {
    name: string | null;
    known: Record<string, string[]>;
    prepared: Record<string, string[]>;
    innate: Record<string, string[]>;
    expanded: Record<string, string[]>;
    choices: { level: string; filter: string }[];
    resourceName: string | null;
    ability: string | null;
    markers: Marker[];
  }
  let base: MutableGroup | null = null;
  const ensureBase = (): MutableGroup => {
    if (!base) {
      base = { name: null, known: {}, prepared: {}, innate: {}, expanded: {}, choices: [], resourceName: null, ability: null, markers: [] };
      groups.push(base);
    }
    return base;
  };
  const bareName = (value: string): string => (tagTexts(value)[0] ?? value.split('|')[0] ?? value).trim();
  const spellName = (entry: unknown): string | null => {
    if (isStr(entry)) return bareName(entry);
    const obj = asObject(entry);
    if (!obj) return null;
    if (isStr(obj.spell)) return bareName(obj.spell);
    const activity = asObject(obj.activity);
    const activitySpell = activity ? (isStr(activity.spell) ? activity.spell : null) : null;
    if (activitySpell) return bareName(activitySpell);
    return null;
  };
  /** Filter entries (`{choose: "level=0|class=Druid"}`, `{all: "level=1|…"}`) → the raw filter string. */
  const filterOf = (entry: unknown): string | null => {
    const obj = asObject(entry);
    if (!obj) return null;
    if (isStr(obj.choose)) return obj.choose;
    if (isStr(obj.all)) return obj.all;
    return null;
  };
  /** level → array | nested maps (cast type, resource, uses); recursion covers every nesting shape. */
  const readList = (target: Record<string, string[]>, level: string, value: unknown, group: MutableGroup, kind: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        const name = spellName(item);
        if (name) target[level] = [...(target[level] ?? []), name];
        else {
          const filter = filterOf(item);
          // An empty filter means "choose from any spell"; it is still a typed choice offer.
          if (filter !== null) group.choices.push({ level, filter });
          else group.markers.push(marker('unparsed-choice', `additionalSpells ${kind} ${level}`));
        }
      }
      return;
    }
    const nested = asObject(value);
    if (!nested) {
      group.markers.push(marker('unknown-shape', `additionalSpells ${kind} ${level}`));
      return;
    }
    for (const nestedValue of Object.values(nested)) readList(target, level, nestedValue, group, kind);
  };
  for (const entry of entries) {
    const obj = asObject(entry);
    if (!obj) {
      markers.push(marker('unknown-shape', 'additionalSpells'));
      continue;
    }
    const group: MutableGroup = {
      name: isStr(obj.name) ? obj.name : null,
      known: {},
      prepared: {},
      innate: {},
      expanded: {},
      choices: [],
      resourceName: isStr(obj.resourceName) ? obj.resourceName : null,
      ability: isStr(obj.ability) ? obj.ability : null,
      markers: [],
    };
    let any = false;
    for (const [kind, byLevel] of Object.entries(obj)) {
      if (kind === 'name' || kind === 'resourceName' || kind === 'ability') continue;
      const levels = asObject(byLevel);
      if (kind === 'known' || kind === 'prepared' || kind === 'innate' || kind === 'expanded') {
        if (!levels) {
          group.markers.push(marker('unknown-shape', `additionalSpells ${kind}`));
          continue;
        }
        for (const [level, value] of Object.entries(levels)) {
          if (kind === 'expanded') {
            for (const item of asArray(value)) {
              const filter = filterOf(item);
              if (filter) group.expanded[level] = [...(group.expanded[level] ?? []), filter];
              else {
                const name = spellName(item);
                if (name) group.expanded[level] = [...(group.expanded[level] ?? []), name];
                else group.markers.push(marker('unparsed-choice', `additionalSpells expanded ${level}`));
              }
            }
          } else {
            readList(group[kind], level, value, group, kind);
          }
        }
        any = true;
      } else {
        markers.push(marker('unparsed-choice', `additionalSpells: ${kind}`));
      }
    }
    if (!any) {
      markers.push(marker('unknown-shape', 'additionalSpells'));
      continue;
    }
    if (group.name == null && !group.resourceName) {
      // Unnamed entry: merge into the base list.
      const b = ensureBase();
      for (const kind of ['known', 'prepared', 'innate', 'expanded'] as const) {
        for (const [level, names] of Object.entries(group[kind])) {
          b[kind][level] = [...(b[kind][level] ?? []), ...names];
        }
      }
      b.choices.push(...group.choices);
      b.markers.push(...group.markers);
    } else {
      groups.push(group);
    }
  }
  for (const group of groups) markers.push(...group.markers);
  return { groups, markers };
}
