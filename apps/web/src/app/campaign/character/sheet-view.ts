/**
 * Pure view helpers of the character sheet section (task C3.1; docs/design/character-builder-ui.md §6–§9): the
 * phone digest line, the warning/not-checked split of the persisted `derived.warnings`, the derived rows
 * (abilities with the arithmetic behind every number, saves and skills with their proficiency marks), the PDF
 * popover's dynamic page list (C0.6 D6) and the polite live-region sentences for tracking changes (§7, the
 * tracker's pattern). Everything reads the payload tolerantly: fields the engine does not produce yet are
 * absent, never guessed. No I/O, no edition strings — the ruleset's numbers come through the `@cn/fivetools`
 * abstraction.
 */
import { abilityModifier, classReprepareGate, getRuleset, reprepareGate, signedNumber, SKILL_TO_ABILITY, type RestView, type RulesetId } from '@cn/fivetools';
import { MARKER_CODES } from './warning-grammar';

/** The sheet as the API returns it (the server's `CharacterSheetDto`; `build` and `derived` are read tolerantly). */
export interface SheetDto {
  pageId: string;
  revision: number;
  ruleset: string;
  sheetVersion: number;
  build: unknown;
  derived: unknown;
  levelUpLog: unknown;
  deathSaves: { successes: number; failures: number };
  conditions: { uid: string; note?: string }[];
  exhaustion: number;
  concentration: string;
  /** C3.4: the derived rest view (maxima from the build and the class data, spent from the stored state); absent on a sheet the server predates. */
  rest?: RestView;
  /** GM-only; the player projection removes it. */
  gmNotes?: string;
}

/** One option of `GET .../options` (uid, name, source, edition). */
export interface OptionDto {
  uid: string;
  name: string;
  source: string;
  edition: string;
}

export interface OptionsDto {
  ruleset: string;
  classes: OptionDto[];
  species: OptionDto[];
  backgrounds: OptionDto[];
  feats: OptionDto[];
  spells: OptionDto[];
  optionalFeatures: OptionDto[];
  conditions: OptionDto[];
  /** Present when the request carried `classUid` (1.6.2, C7.2): the class's own spells with their levels. */
  classSpells?: { uid: string; name: string; level: number }[];
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const ABILITY_LABELS: Record<string, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};
export const ABILITY_KEYS = Object.keys(ABILITY_LABELS);

/** `+3` / `−2` / `+0` — the shared formatter of the party view. */
export const signed = signedNumber;

/** The highest exhaustion level of the character's ruleset (6 or 10), through the ruleset abstraction. */
export function exhaustionCapOf(ruleset: string): number {
  return getRuleset(ruleset as RulesetId).character.exhaustionCap;
}

/** The phone digest line of the collapsed sheet details: `HP 24/31 · AC 16 · Level 5` (facet values; parts with no value are left out). */
export function digestLine(facet: Record<string, unknown> | null | undefined): string {
  const f = facet ?? {};
  const parts: string[] = [];
  const [current, max] = [num(f['hpCurrent']), num(f['hpMax'])];
  if (current !== null || max !== null) parts.push(`HP ${current ?? '?'}/${max ?? '?'}`);
  if (num(f['ac']) !== null) parts.push(`AC ${num(f['ac'])}`);
  const level = list(f['classes']).reduce((n: number, c: unknown) => n + (num(rec(c)['level']) ?? 0), 0);
  if (level > 0) parts.push(`Level ${level}`);
  return parts.join(' · ');
}

// region warnings (D9: they persist; D11: warn only — a warning is never a refusal)

export interface SheetWarningView {
  message: string;
  field: string | null;
  notChecked: boolean;
}

/** The persisted warning list split into △ warnings and ◇ "not checked" entries (order preserved). */
export function warningViews(derived: unknown): { warnings: SheetWarningView[]; notChecked: SheetWarningView[] } {
  const out: SheetWarningView[] = list(rec(derived)['warnings']).map((w) => {
    const r = rec(w);
    return { message: str(r['message']), field: str(r['field']) || null, notChecked: MARKER_CODES.has(str(r['code'])) };
  });
  return {
    warnings: out.filter((w) => w.message && !w.notChecked),
    notChecked: out.filter((w) => w.message && w.notChecked),
  };
}

/** The field roots each sheet section owns: a finding whose `field` starts with one of these renders its chip there (§6.1). */
const SECTION_FIELDS: Record<string, readonly string[]> = {
  identity: ['classes', 'speciesUid', 'backgroundUid'],
  skills: ['skills', 'expertise'],
  proficiencies: ['languages', 'tools'],
  features: ['features', 'feats'],
  spells: ['spells'],
  equipment: ['equipment', 'equipmentChoice'],
};

/** The △/◇ chips of one section's heading: the persisted findings whose field belongs to that section (§6.1 — the chip sits on its field, exactly as in the builder; the bottom "Rule warnings" list stays the complete record). */
export function sectionChips(derived: unknown, section: 'identity' | 'skills' | 'proficiencies' | 'features' | 'spells' | 'equipment'): SheetWarningView[] {
  const heads = (SECTION_FIELDS[section] ?? []).map((h) => h.toLowerCase());
  const matches = (field: string): boolean => {
    const f = field.toLowerCase();
    return heads.some((h) => f === h || f.startsWith(`${h}.`) || f.startsWith(`${h}[`));
  };
  const all = warningViews(derived);
  return [...all.warnings, ...all.notChecked].filter((w) => w.field !== null && matches(w.field));
}

/** The △/◇ chips of one ability cell: the findings aimed at that ability's score (`baseAbilities.con`). */
export function abilityChips(derived: unknown, key: string): SheetWarningView[] {
  const heads = [`baseabilities.${key}`, `abilities.${key}`];
  const matches = (field: string): boolean => heads.includes(field.toLowerCase());
  const all = warningViews(derived);
  return [...all.warnings, ...all.notChecked].filter((w) => w.field !== null && matches(w.field));
}

/** The △/◇ chips of the Abilities heading: the section's findings that are not aimed at one ability score. */
export function abilitiesHeadingChips(derived: unknown): SheetWarningView[] {
  const heads = ['baseabilities', 'abilities', 'abilitypicks'];
  const perAbility = /^(?:base)?abilities\.(?:str|dex|con|int|wis|cha)$/;
  const matches = (field: string): boolean => {
    const f = field.toLowerCase();
    return heads.some((h) => f === h || f.startsWith(`${h}[`) || f.startsWith(`${h}.`)) && !perAbility.test(f);
  };
  const all = warningViews(derived);
  return [...all.warnings, ...all.notChecked].filter((w) => w.field !== null && matches(w.field));
}

/** The warnings summary line beside the PDF button: `2 warnings · 1 not checked`, or ''. */
export function warningsSummary(derived: unknown): string {
  const { warnings, notChecked } = warningViews(derived);
  const parts: string[] = [];
  if (warnings.length) parts.push(`${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'}`);
  if (notChecked.length) parts.push(`${notChecked.length} not checked`);
  return parts.join(' · ');
}

// endregion

// region derived rows (every number shows the rule behind it as title text)

export interface SaveRow {
  key: string;
  label: string;
  total: number | null;
  proficient: boolean;
  why: string;
}

/** The six save rows. Proficiency comes from `derived.saveProficiency` when the engine carries it, else the only honest reading of the totals: a save that sits `proficiencyBonus` above its ability modifier is proficient. */
export function saveRows(derived: unknown): SaveRow[] {
  const d = rec(derived);
  const pb = num(d['proficiencyBonus']) ?? 0;
  const profRec = rec(d['saveProficiency']);
  const saves = rec(d['saves']);
  return ABILITY_KEYS.map((key) => {
    const score = num(rec(d['abilities'])[key]);
    const mod = score !== null ? (abilityModifier(score) ?? 0) : null;
    const total = num(saves[key]);
    const proficient = typeof profRec[key] === 'boolean' ? (profRec[key] as boolean) : total !== null && mod !== null && pb > 0 && total - mod === pb;
    const why =
      total === null || mod === null
        ? ''
        : `${ABILITY_LABELS[key]} save ${signed(total)}: ability ${signed(mod)}${proficient ? ` + proficiency ${signed(pb)}` : ''}`;
    return { key, label: ABILITY_LABELS[key]!, total, proficient, why };
  });
}

export interface AbilityRow {
  key: string;
  label: string;
  score: number | null;
  mod: number | null;
  why: string;
}

export function abilityRows(derived: unknown): AbilityRow[] {
  const abilities = rec(rec(derived)['abilities']);
  return ABILITY_KEYS.map((key) => {
    const score = num(abilities[key]);
    const mod = score !== null ? abilityModifier(score) : null;
    return { key, label: ABILITY_LABELS[key]!, score, mod, why: score === null ? '' : `${ABILITY_LABELS[key]} ${score}: modifier ${signed(abilityModifier(score) ?? 0)}` };
  });
}

export type SkillMark = 'none' | 'proficient' | 'expertise';

export interface SkillRow {
  name: string;
  total: number;
  mark: SkillMark;
  why: string;
}

/** The skill rows with their proficiency marks (● proficient, ◐ expertise, ○ not) — read from the totals plus the proficiency bonus, never guessed from names. */
export function skillRows(derived: unknown): SkillRow[] {
  const d = rec(derived);
  const pb = num(d['proficiencyBonus']) ?? 0;
  const abilities = rec(d['abilities']);
  const skillOf = (name: string): number | null => {
    const ability = SKILL_TO_ABILITY[name.toLowerCase()] ?? SKILL_TO_ABILITY[name];
    const score = ability ? num(abilities[ability]) : null;
    return score !== null ? abilityModifier(score) : null;
  };
  return Object.entries(rec(d['skills']))
    .map(([name, total]) => {
      const t = num(total);
      if (t === null) return null;
      const mod = skillOf(name);
      const diff = mod !== null && pb > 0 ? t - mod : null;
      const mark: SkillMark = diff === null ? 'none' : diff === 0 ? 'none' : diff >= 2 * pb ? 'expertise' : 'proficient';
      const why = mod === null ? '' : `${name} ${signed(t)}: ability ${signed(mod)}${diff ? ` + proficiency share ${signed(diff)}` : ''}`;
      return { name, total: t, mark, why };
    })
    .filter((r): r is SkillRow => r !== null && r.name !== '')
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The ordinal label of a slot level: `1st`, `2nd`, `3rd`, `4th`… */
export function slotOrdinal(level: number): string {
  return level === 1 ? '1st' : level === 2 ? '2nd' : level === 3 ? '3rd' : `${level}th`;
}

/** Spell-slot cells for the levels that have slots: `1st 4 · 3rd 2`. */
export function slotCells(slots: unknown): { label: string; n: number }[] {
  return list(slots)
    .map((n, i) => ({ label: slotOrdinal(i + 1), n: num(n) ?? 0 }))
    .filter((c) => c.n > 0);
}

// endregion

// region spells and the PDF page list

/** C0.6 D6: the spells page exists only when the character has any spell or slot of any origin. */
export function hasSpells(sheet: SheetDto): boolean {
  const derived = rec(sheet.derived);
  const build = rec(sheet.build);
  const spells = rec(build['spells']);
  const anyList = ['cantrips', 'known', 'prepared', 'invocations'].some((k) => list(spells[k]).length > 0);
  const anySlots = list(derived['spellcasting']).some((s) => {
    const r = rec(s);
    return list(r['slots']).some((n) => (num(n) ?? 0) > 0) || (rec(r['pact'])['slots'] as number | undefined) !== undefined;
  }) || list(derived['slots']).some((n) => (num(n) ?? 0) > 0) || rec(derived['pact'])['slots'] !== undefined;
  return anyList || anySlots || list(derived['grantedSpells']).length > 0;
}

export interface PdfPageOption {
  value: string;
  label: string;
}

/** The popover's page list is data (D21): All, Page 1, Pages 1–2, plus the spells page only for a character with spells or slots. */
export function pdfPageOptions(sheet: SheetDto): PdfPageOption[] {
  const options: PdfPageOption[] = [
    { value: 'all', label: 'All' },
    { value: '1', label: 'Page 1 only' },
    { value: '1-2', label: 'Pages 1–2' },
  ];
  if (hasSpells(sheet)) options.push({ value: '3', label: 'Spells page (3)' });
  return options;
}

// The spells section's timing markers and the re-prepare gate (1.6.2, C7.4)

/** A display string of the derived snapshot ("13", "+5") as a number; null when it is not an integer. */
const intOf = (v: string): number | null => (/^[+-]?\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/** One derived casting row the spells section reads — tolerant of both snapshot shapes (the plain list a
 * sheet stored before the align fix carries, and the object with `classes`), and of fields the engine does
 * not produce yet (absent, never guessed). */
export interface CastingRow {
  readonly classUid: string;
  readonly ability: string;
  readonly saveDC: number | null;
  readonly attackBonus: number | null;
  readonly prepared: number | null;
  readonly preparedChange: 'restLong' | 'level' | null;
  /** 1.6.3 (D41): the class's own prepared uids after the engine's migration read — absent on snapshots
   * the server predates (reads as empty, never guessed). */
  readonly preparedUids: string[];
  readonly known: number | null;
  readonly knownFixed: number | null;
  readonly cantrips: number | null;
}

export function castingRows(derived: unknown): CastingRow[] {
  const raw = rec(derived)['spellcasting'];
  const rows = Array.isArray(raw) ? raw : list(rec(raw)['classes']);
  return rows
    .map((c): CastingRow => {
      const r = rec(c);
      const change = r['preparedChange'];
      return {
        classUid: str(r['classUid']),
        ability: str(r['ability']),
        saveDC: num(r['saveDC']) ?? intOf(str(r['saveDC'])),
        attackBonus: num(r['attackBonus']) ?? intOf(str(r['attackBonus'])),
        prepared: num(r['prepared']),
        preparedChange: change === 'restLong' ? 'restLong' : change === 'level' ? 'level' : null,
        preparedUids: list(r['preparedUids']).map(str).filter(Boolean),
        known: num(r['known']),
        knownFixed: num(r['knownFixed']),
        cantrips: num(r['cantrips']),
      };
    })
    .filter((c) => c.classUid !== '');
}

/** The shared re-prepare gate over the derived rows — C7.1's engine function, so server and web agree.
 * 1.6.3 (D41): this tri-state governs LEGACY flat-list reads only; per-class editors ask
 * `classSpellGateOf` per row. */
export function spellGateOf(rows: readonly CastingRow[]): 'allowed' | 'warned' | 'refused' {
  return reprepareGate(rows.map((r) => ({ prepared: r.prepared, preparedChange: r.preparedChange })));
}

/** 1.6.3 (D41): the per-class re-prepare gate — the same engine function the server applies per sent key.
 * 'allowed' only for a restLong-editable prepared caster; level-locked and untimed rows read 'refused'. */
export function classSpellGateOf(row: CastingRow): 'allowed' | 'refused' {
  return classReprepareGate(row.prepared, row.preparedChange);
}

/** The summed prepared count the one flat list is validated against (D38's summed count). */
export function preparedTotalOf(rows: readonly CastingRow[]): number {
  return rows.reduce((sum, r) => sum + (r.prepared ?? 0), 0);
}

/** The highest spell level the character can prepare: the top slot row or the pact slot level. */
export function maxSlotLevelOf(derived: unknown): number {
  const d = rec(derived);
  const slotMax = list(d['slots']).reduce<number>((max, n, i) => ((num(n) ?? 0) > 0 ? Math.max(max, i + 1) : max), 0);
  const pact = rec(d['pact']);
  return Math.max(slotMax, num(pact['slotLevel']) ?? num(pact['level']) ?? 0);
}

/** The Prepared list's timing marker (design lines 205/206): honest about who may change the list and when.
 * The gate is the same source the spell-prepared-missing warning's advice derives from, so the marker and
 * the warning can never disagree. */
export function preparedMarkerOf(gate: 'allowed' | 'warned' | 'refused', hasPreparedCasters: boolean): string | null {
  if (gate === 'allowed') return 'Prepared spells re-prepare on a long rest.';
  if (gate === 'warned') {
    return 'Mixed timing: the shared prepared list re-prepares on a long rest, but some classes change only at level-up — the △ warning rides the sheet.';
  }
  return hasPreparedCasters ? 'Prepared spells change only at level-up.' : null;
}

/** 1.6.3 (D41): the per-class timing marker — each class's own list follows its own timing, so the
 * mixed-timing compromise text retires for the per-class editors (the flat `preparedMarkerOf` above
 * stays for legacy flat reads). */
export function preparedMarkerForRow(row: CastingRow): string | null {
  if (row.prepared == null) return null;
  return row.preparedChange === 'restLong' ? 'Prepared spells re-prepare on a long rest.' : 'Prepared spells change only at level-up.';
}

/** The stored prepared list of a sheet, read tolerantly (a legacy build without the key reads as empty) —
 * the draft a re-prepare editor starts from (C7.4's sheet editor, C7.5's long-rest section).
 * 1.6.3 (D41): legacy flat read — kept for callers not yet migrated; per-class editors use
 * `storedPreparedByClassOf`. */
export function storedPreparedOf(sheet: SheetDto): string[] {
  return list(rec(rec(sheet.build)['spells'])['prepared'])
    .map(str)
    .filter(Boolean);
}

/**
 * 1.6.3 (D41): the stored prepared lists per class, read tolerantly through the SAME migration read the
 * engine's validator applies (validate.ts): a stored map wins (a prepared caster absent from it reads
 * empty); no map + a flat list → a single prepared-casting class inherits it, a multiclass flat list maps
 * to the FIRST prepared caster (the server's `spell-prepared-legacy-map` warning rides the stored sheet —
 * this read never migrates silently on its own). `rows` is the derived casting rows (class order).
 * Returns an entry per prepared-casting class; non-casters are absent.
 */
export function storedPreparedByClassOf(sheet: SheetDto, rows: readonly CastingRow[]): Record<string, string[]> {
  const spells = rec(rec(sheet.build)['spells']);
  const mapRaw = spells['preparedByClass'];
  const mapEntries: [string, string[]][] =
    mapRaw && typeof mapRaw === 'object' && !Array.isArray(mapRaw)
      ? Object.entries(mapRaw as Record<string, unknown>).map(([k, v]) => [k, list(v).map(str).filter(Boolean)])
      : [];
  const casters = rows.filter((r) => r.prepared != null);
  const out: Record<string, string[]> = {};
  if (mapEntries.length) {
    for (const caster of casters) out[caster.classUid] = mapEntries.find(([k]) => k === caster.classUid)?.[1] ?? [];
    return out;
  }
  const flat = list(spells['prepared']).map(str).filter(Boolean);
  if (flat.length && casters.length) out[casters[0]!.classUid] = flat;
  for (const caster of casters) if (!(caster.classUid in out)) out[caster.classUid] = [];
  return out;
}

// endregion

// region tracking (the D14 band) — names and polite sentences

/** The display name of a condition uid from the options vocabulary; the raw uid otherwise (honest, never guessed). */
export function conditionName(uid: string, options: OptionDto[]): string {
  return options.find((o) => o.uid === uid)?.name ?? uid;
}

/** The display name of a spell uid from the options vocabulary; the raw uid otherwise. */
export function spellName(uid: string, options: OptionDto[]): string {
  return options.find((o) => o.uid === uid)?.name ?? uid;
}

/** `Wizard 1 · Acolyte · Human` — names from the options vocabulary, the uid as the honest fallback. */
export function classLine(sheet: SheetDto, options: OptionsDto | null): string {
  const build = rec(sheet.build);
  const of = (list: OptionDto[] | undefined, uid: unknown): string =>
    typeof uid === 'string' && uid ? ((list ?? []).find((o) => o.uid === uid)?.name ?? uid) : '';
  const classes = list(build['classes'])
    .map((c) => {
      const r = rec(c);
      const name = of(options?.classes, r['classUid']);
      const level = num(r['level']);
      return name ? `${name}${level ? ` ${level}` : ''}` : '';
    })
    .filter(Boolean)
    .join(' · ');
  const species = of(options?.species, build['speciesUid']);
  const background = of(options?.backgrounds, build['backgroundUid']);
  return [classes, background, species].filter(Boolean).join(' · ');
}

/** Sentences for the polite live region when the tracking state changed (the tracker's `describeChanges` pattern; diffs only, never the whole sheet). */
export function describeTrackingChanges(name: string, prev: SheetDto | null, next: SheetDto): string {
  if (!prev) return '';
  const out: string[] = [];
  const a = prev.deathSaves;
  const b = next.deathSaves;
  if (a.successes !== b.successes || a.failures !== b.failures) {
    out.push(`${name}: ${b.successes} ${b.successes === 1 ? 'success' : 'successes'}, ${b.failures} ${b.failures === 1 ? 'failure' : 'failures'}.`);
  }
  if (prev.exhaustion !== next.exhaustion) {
    out.push(prev.exhaustion < next.exhaustion ? `${name}: exhaustion ${next.exhaustion}.` : `${name}: exhaustion eased to ${next.exhaustion}.`);
  }
  if (prev.concentration !== next.concentration) {
    out.push(next.concentration ? `${name} concentrates on ${next.concentration}.` : `${name}'s concentration cleared.`);
  }
  const before = new Set(prev.conditions.map((c) => c.uid));
  const after = new Set(next.conditions.map((c) => c.uid));
  for (const c of next.conditions) if (!before.has(c.uid)) out.push(`${name} is ${c.uid.replace(/^condition:/, '').replace(/\|.*$/, '')}${c.note ? ` (${c.note})` : ''}.`);
  for (const c of prev.conditions) if (!after.has(c.uid)) out.push(`${name} is no longer ${c.uid.replace(/^condition:/, '').replace(/\|.*$/, '')}.`);
  return out.join(' ');
}

/** A no-op a stepper can announce honestly: "N already has 3 successes" when the server clamped nothing new. */
export function noOpSentence(name: string, which: 'successes' | 'failures', value: number): string {
  return which === 'successes' ? `${name} already has ${value} successes` : `${name} already has ${value} failures`;
}

// region rest (C3.4) — the rest view, read tolerantly, and its diffs as polite sentences

/** The empty rest view of a sheet whose server predates the field (tolerant reading, never a guess). */
export const EMPTY_REST_VIEW: RestView = { slots: { max: [], spent: [] }, pact: null, hitDice: [], resources: [] };

/** The rest view of a sheet, or the empty one when the field is absent. */
export function restViewOf(sheet: SheetDto): RestView {
  return sheet.rest ?? EMPTY_REST_VIEW;
}

/** The short-rest recovery of a resource as a readable hint for its stepper's title. */
export function shortRestHint(short: RestView['resources'][number]['short']): string {
  return short === 'all' ? 'all uses return on a short rest' : short === 'single' ? 'one use returns on a short rest' : 'returns on a long rest only';
}

/**
 * Sentences for the polite live region when the rest state changed (C3.4; the tracker's diff pattern):
 * only the pools whose spent count moved, each as its new state, never the whole view.
 */
export function describeRestChanges(name: string, prev: SheetDto | null, next: SheetDto): string {
  if (!prev) return '';
  const a = restViewOf(prev);
  const b = restViewOf(next);
  const out: string[] = [];
  for (let i = 0; i < Math.max(a.slots.spent.length, b.slots.spent.length); i++) {
    const before = a.slots.spent[i] ?? 0;
    const after = b.slots.spent[i] ?? 0;
    if (before !== after) out.push(`${name}: ${slotOrdinal(i + 1)}-level slots ${after} of ${b.slots.max[i] ?? 0} spent.`);
  }
  if (b.pact && (a.pact?.spent ?? 0) !== b.pact.spent) out.push(`${name}: pact slots ${b.pact.spent} of ${b.pact.max} spent.`);
  for (const h of b.hitDice) {
    const before = a.hitDice.find((x) => x.classUid === h.classUid)?.spent ?? 0;
    if (before !== h.spent) out.push(`${name}: ${h.name} hit dice ${h.spent} of ${h.max} spent.`);
  }
  for (const r of b.resources) {
    const before = a.resources.find((x) => x.classUid === r.classUid && x.key === r.key)?.spent ?? 0;
    if (before !== r.spent) out.push(`${name}: ${r.label} ${r.spent} of ${r.max} spent.`);
  }
  return out.join(' ');
}

// endregion
