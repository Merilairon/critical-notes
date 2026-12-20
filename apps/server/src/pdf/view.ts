/**
 * The render view: everything the PDF layout reads, extracted from the structured sheet payload (the
 * zod-validated `characterSheetSchema` shape — the stored `build` + `derived` snapshot, C0.4 §2) plus the
 * ruleset object (terminology, feature flags, `character.exhaustionCap` — §10: data, never an edition
 * string). The renderer reads nothing else: no page body, no blocks, no `gm_notes` (the player projection
 * has already removed it by the time a sheet reaches this module).
 *
 * The modelled keys of `build`/`derived` (C2.1's schema) cover the numbers and choice lists; the display
 * strings and section content the layout needs ride in the schema's bounded catch-all (every string
 * ≤ 2000 chars, arrays ≤ 200, depth ≤ 12 — `sheetTreeIssue` bounds them all). The keys this module looks
 * for are the documented contract C1.3's derived snapshot fills; anything absent prints blank (or makes a
 * box absent) — the renderer never guesses (C0.4 §0.5).
 */
import { getRuleset, type RulesetId } from '@cn/fivetools';
import type { Ruleset } from '@cn/fivetools';
import type { CharacterSheetPayload } from '@cn/shared';

/** The 18 skill rows (§4.2 ST-4), in sheet order. Fixed vocabulary, not payload data. */
export const SKILL_ROWS = [
  'acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation',
  'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion',
  'sleightOfHand', 'stealth', 'survival',
] as const;
export type SkillKey = (typeof SKILL_ROWS)[number];

export const SKILL_NAMES: Record<SkillKey, string> = {
  acrobatics: 'Acrobatics', animalHandling: 'Animal Handling', arcana: 'Arcana', athletics: 'Athletics',
  deception: 'Deception', history: 'History', insight: 'Insight', intimidation: 'Intimidation',
  investigation: 'Investigation', medicine: 'Medicine', nature: 'Nature', perception: 'Perception',
  performance: 'Performance', persuasion: 'Persuasion', religion: 'Religion', sleightOfHand: 'Sleight of Hand',
  stealth: 'Stealth', survival: 'Survival',
};

export const SAVE_ROWS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export const SAVE_NAMES: Record<(typeof SAVE_ROWS)[number], string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};

export const ABILITY_NAMES: Record<(typeof SAVE_ROWS)[number], string> = {
  str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA',
};

export const PASSIVE_ROWS = ['perception', 'investigation', 'insight'] as const;
export const PASSIVE_NAMES: Record<(typeof PASSIVE_ROWS)[number], string> = {
  perception: 'Perception', investigation: 'Investigation', insight: 'Insight',
};

/**
 * §4.2b (owner D16, release 1.6): each skill's governing ability — mechanics data, identical for both
 * real rulesets (the eighteen skills and their abilities are the same for each). Constitution
 * governs no skill, so it has no entry. Label data, not an edition string: the lint guard stays green.
 */
export const SKILL_ABILITY: Record<SkillKey, (typeof SAVE_ROWS)[number]> = {
  athletics: 'str',
  acrobatics: 'dex', sleightOfHand: 'dex', stealth: 'dex',
  arcana: 'int', history: 'int', investigation: 'int', nature: 'int', religion: 'int',
  animalHandling: 'wis', insight: 'wis', medicine: 'wis', perception: 'wis', survival: 'wis',
  deception: 'cha', intimidation: 'cha', performance: 'cha', persuasion: 'cha',
};

/** §4.2b: the skills under each ability, in SKILL_ROWS sheet order (derived from SKILL_ABILITY). */
export const SKILLS_BY_ABILITY: Record<(typeof SAVE_ROWS)[number], SkillKey[]> = SAVE_ROWS.reduce(
  (acc, ability) => {
    acc[ability] = SKILL_ROWS.filter((k) => SKILL_ABILITY[k] === ability);
    return acc;
  },
  {} as Record<(typeof SAVE_ROWS)[number], SkillKey[]>,
);

export type Proficiency = 'none' | 'half' | 'proficient' | 'expertise';

export interface ViewFeature {
  name: string;
  /** The "Lv N" tag; null prints no tag (§4.7). */
  level: number | null;
  /** §7.5: the descriptions mode prints it in continuation sections; absent prints names-only. */
  description?: string;
}

export interface ViewAttack {
  name: string;
  bonus: string;
  damage: string;
  notes: string;
}

export interface ViewMastery {
  weapon: string;
  /** Empty when the pick is a "choose by hand" slot (C0.3 C-7): the row prints the hand marker. */
  mastery: string;
}

export interface ViewSpell {
  name: string;
  description?: string;
}

export interface ViewSpellGroup {
  /** 'Cantrips' | '1st' … '9th' (§6 SL-2 groups, only levels that have spells). */
  label: string;
  spells: ViewSpell[];
}

export interface ViewCastingClass {
  /** e.g. 'Wizard'; the SC-1 label prints it upper-cased with the casting ability (§6). */
  name: string;
  /** e.g. 'Int'. */
  ability: string;
  /** The ability modifier as printed (e.g. '+3'); blank fields print blank. */
  abilityMod: string;
  saveDC: string;
  attackBonus: string;
}

export interface ViewPact {
  slots: number;
  level: number;
  /** The payload's recovery label (printed at 6.5 pt, §6 SL-1). */
  recovery: string;
}

export interface ViewSpellList {
  /** The block heading (class display name, or 'Granted spells' for a feat/species grant). */
  heading: string;
  /** The change-timing label (C0.3 §7.2: 're-prepare after a long rest', 'spellbook', …), payload-given. */
  changeTiming?: string;
  levels: ViewSpellGroup[];
}

export interface ViewSpellcasting {
  /** Per-class stat boxes, up to three on page 3 (§6 SC-1); a fourth+ continues (§7.3 order). */
  classes: ViewCastingClass[];
  /** Casting stats of a feat/species grant (§6: the "GRANTED SPELLS" origin line; null when the payload has none). */
  granted: ViewCastingClass | null;
  /** The combined slot pool, index 0 = 1st level (C0.3 §7.1; printed by SL-1 either way). */
  slots: number[];
  /** True when more than one casting class: SL-1 prints the combined-pool heading and note. */
  multiclass: boolean;
  pact: ViewPact | null;
  lists: ViewSpellList[];
}

export interface PdfView {
  ruleset: Ruleset;
  name: string;
  player: string;
  species: string;
  background: string;
  alignment: string;
  /** The ID-2 value, e.g. 'Fighter 5 (Champion) / Wizard 5'. */
  classLine: string;
  level: number | null;
  abilities: Partial<Record<(typeof SAVE_ROWS)[number], number>>;
  /** Save totals by ability key (derived.saves). */
  saves: Record<string, number>;
  /** Which saves carry the proficiency marker (marker present = proficient). */
  saveProficiency: Partial<Record<(typeof SAVE_ROWS)[number], boolean>>;
  /** Skill totals by key (derived.skills). */
  skills: Record<string, number>;
  /** Proficiency markers by skill key, from build.skills ('key' | 'key:half' | 'key:expertise'). */
  skillProficiency: Partial<Record<SkillKey, Proficiency>>;
  passives: Record<(typeof PASSIVE_ROWS)[number], number | null>;
  proficiencyBonus: number | null;
  ac: number | null;
  /** AC involves a by-hand choice (C0.3): the value prints its marker (C0.4 §2). */
  acByHand: boolean;
  speed: number | null;
  initiativeBonus: number | null;
  initiativeByHand: boolean;
  hpMax: number | null;
  hitDice: string;
  features: ViewFeature[];
  attacks: ViewAttack[];
  equipment: { name: string; count: number | null }[];
  coins: { cp: number; sp: number; ep: number; gp: number; pp: number };
  /** The comma-joined proficiency groups of PL-1 (§4.6): armour, weapons, tools, languages. */
  proficiencies: { armour: string[]; weapons: string[]; tools: string[]; languages: string[] };
  speciesTraits: string[];
  originFeat: { name: string; source: string } | null;
  weaponMastery: ViewMastery[];
  backgroundAbilityIncreases: string | null;
  backgroundText: string;
  personality: { traits: string; ideals: string; bonds: string; flaws: string };
  appearance: string;
  allies: string;
  extraFeatures: string;
  spellcasting: ViewSpellcasting | null;
}

// ---- defensive readers: the catch-all tree is bounded but not typed; unknown shapes read as absent ----

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const optRec = (v: unknown): Record<string, unknown> | null => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return Object.keys(v as Record<string, unknown>).length > 0 ? (v as Record<string, unknown>) : null;
};

/**
 * The ID-2 class line, e.g. 'Fighter 5 (Champion)' or 'Fighter 5 (Champion) / Wizard 5 (Evocation)'
 * (§4.1). `derived.classDisplays` carries the display names in `build.classes` order — `{ name,
 * subclass }` — the shape C1.3's derived snapshot fills; the uid fallback keeps the line honest for a
 * partial payload (a uid is data, not a guess).
 */
function classesLine(build: Record<string, unknown>, derived: Record<string, unknown>): string {
  const classes = Array.isArray(build.classes) ? (build.classes as Record<string, unknown>[]).filter((c) => c && typeof c === 'object') : [];
  const displays = Array.isArray(derived.classDisplays)
    ? (derived.classDisplays as unknown[]).map((d) => rec(d))
    : [];
  const parts: string[] = [];
  for (let i = 0; i < classes.length; i++) {
    const entry = rec(classes[i]);
    const display = displays[i] ?? null;
    const name = str(display?.name) || str(entry.classUid);
    if (!name) continue;
    const level = intOrNull(entry.level);
    const subclass = str(display?.subclass) || (entry.subclassUid ? str(entry.subclassUid) : '');
    let part = level !== null ? `${name} ${level}` : name;
    if (subclass !== '') part += ` (${subclass})`;
    parts.push(part);
  }
  return parts.join(' / ');
}

function skillProficiency(build: Record<string, unknown>): Partial<Record<SkillKey, Proficiency>> {
  const out: Partial<Record<SkillKey, Proficiency>> = {};
  for (const raw of strList(build.skills)) {
    const [key, level] = raw.split(':');
    const k = key as SkillKey;
    if (!(SKILL_ROWS as readonly string[]).includes(k)) continue;
    const p: Proficiency = level === 'half' || level === 'expertise' ? level : 'proficient';
    out[k] = p;
  }
  return out;
}

function spellcastingOf(derived: Record<string, unknown>): ViewSpellcasting | null {
  const sc = optRec(derived.spellcasting);
  if (!sc) return null;
  const classes: ViewCastingClass[] = Array.isArray(sc.classes)
    ? (sc.classes as unknown[]).map((c) => {
        const r = rec(c);
        return { name: str(r.name), ability: str(r.ability), abilityMod: str(r.abilityMod), saveDC: str(r.saveDC), attackBonus: str(r.attackBonus) };
      }).filter((c) => c.name !== '')
    : [];
  const slots = Array.isArray(sc.slots)
    ? (sc.slots as unknown[]).map((n) => intOrNull(n) ?? 0).slice(0, 9)
    : [];
  const pactRaw = optRec(sc.pact);
  const pact: ViewPact | null = pactRaw
    ? { slots: intOrNull(pactRaw.slots) ?? 0, level: intOrNull(pactRaw.level) ?? 0, recovery: str(pactRaw.recovery) }
    : null;
  const grantedRaw = rec(sc.granted);
  const granted: ViewCastingClass | null =
    str(grantedRaw.name) !== '' || str(grantedRaw.ability) !== ''
      ? { name: str(grantedRaw.name), ability: str(grantedRaw.ability), abilityMod: str(grantedRaw.abilityMod), saveDC: str(grantedRaw.saveDC), attackBonus: str(grantedRaw.attackBonus) }
      : null;
  const lists: ViewSpellList[] = Array.isArray(sc.lists)
    ? (sc.lists as unknown[]).map((l) => {
        const r = rec(l);
        const levels: ViewSpellGroup[] = Array.isArray(r.levels)
          ? (r.levels as unknown[]).map((g) => {
              const gr = rec(g);
              const spells: ViewSpell[] = Array.isArray(gr.spells)
                ? (gr.spells as unknown[]).map((s) => {
                    const sr = rec(s);
                    return { name: str(sr.name), description: strOrNull(sr.description) ?? undefined };
                  }).filter((s) => s.name !== '')
                : [];
              return { label: str(gr.label), spells };
            }).filter((g) => g.label !== '' && g.spells.length > 0)
          : [];
        return { heading: str(r.heading), changeTiming: strOrNull(r.changeTiming) ?? undefined, levels };
      }).filter((l) => l.heading !== '' && l.levels.length > 0)
    : [];
  const hasSlots = slots.some((n) => n > 0);
  // C0.6 D6: the spells page exists only when the character has any spells or slots — class casting,
  // pact magic, or a feat/species grant. A caster class's stat box alone (a half caster at class level 1
  // with nothing chosen, nothing granted) is none of those: printing it would be a page of empty spell
  // tables, exactly what D6 exists to prevent. The stat boxes ride along whenever any of the four
  // origins does make the page.
  if (!hasSlots && !pact && lists.length === 0 && !granted) return null;
  return { classes, slots, granted, multiclass: classes.length > 1, pact, lists };
}

/**
 * Build the render view of a stored sheet. The `descriptions` mode (§7.5) is an option of the renderer,
 * not of the view: the view always carries descriptions when the payload has them.
 */
export function buildView(sheet: CharacterSheetPayload): PdfView {
  const build = rec(sheet.build);
  const derived = rec(sheet.derived);
  const ruleset = getRuleset(sheet.ruleset as RulesetId);
  const masteryRaw = Array.isArray(derived.weaponMastery) ? (derived.weaponMastery as unknown[]).map((m) => {
    const r = rec(m);
    return { weapon: str(r.weapon), mastery: str(r.mastery) };
  }).filter((m) => m.weapon !== '') : [];
  const originFeatRaw = optRec(derived.originFeat);
  const byHand = new Set(strList(derived.byHand));
  const passiveRec = rec(derived.passives);
  const coins = rec(derived.coins);
  const features: ViewFeature[] = Array.isArray(derived.features)
    ? (derived.features as unknown[]).map((f) => {
        const r = rec(f);
        return { name: str(r.name), level: intOrNull(r.level), description: strOrNull(r.description) ?? undefined };
      }).filter((f) => f.name !== '')
    : [];
  const attacks: ViewAttack[] = Array.isArray(derived.attacks)
    ? (derived.attacks as unknown[]).map((a) => {
        const r = rec(a);
        return { name: str(r.name), bonus: str(r.bonus), damage: str(r.damage), notes: str(r.notes) };
      }).filter((a) => a.name !== '')
    : [];
  const equipment = Array.isArray(derived.equipment)
    ? (derived.equipment as unknown[]).map((e) => {
        const r = rec(e);
        return { name: str(r.name), count: intOrNull(r.count) };
      }).filter((e) => e.name !== '')
    : [];
  const personality = rec(derived.personality);
  return {
    ruleset,
    name: str(build.name),
    player: str(derived.playerName),
    species: str(derived.speciesName),
    background: str(derived.backgroundName),
    alignment: str(derived.alignment),
    classLine: classesLine(build, derived),
    level: intOrNull(derived.level),
    abilities: rec(derived.abilities) as Partial<Record<(typeof SAVE_ROWS)[number], number>>,
    saves: rec(derived.saves) as Record<string, number>,
    saveProficiency: rec(derived.saveProficiency) as Partial<Record<(typeof SAVE_ROWS)[number], boolean>>,
    skills: rec(derived.skills) as Record<string, number>,
    skillProficiency: skillProficiency(build),
    passives: {
      perception: num(passiveRec.perception) ?? num(derived.passivePerception),
      investigation: num(passiveRec.investigation) ?? num(derived.passiveInvestigation),
      insight: num(passiveRec.insight) ?? num(derived.passiveInsight),
    },
    proficiencyBonus: intOrNull(derived.proficiencyBonus),
    ac: intOrNull(derived.ac),
    acByHand: byHand.has('ac'),
    speed: intOrNull(derived.speed),
    initiativeBonus: intOrNull(derived.initiativeBonus),
    initiativeByHand: byHand.has('initiative'),
    hpMax: intOrNull(derived.hpMax),
    hitDice: str(derived.hitDice),
    features,
    attacks,
    equipment,
    coins: {
      cp: intOrNull(coins.cp) ?? 0, sp: intOrNull(coins.sp) ?? 0, ep: intOrNull(coins.ep) ?? 0,
      gp: intOrNull(coins.gp) ?? 0, pp: intOrNull(coins.pp) ?? 0,
    },
    proficiencies: {
      armour: strList(derived.armorProficiencies),
      weapons: strList(derived.weaponProficiencies),
      tools: strList(derived.tools).length > 0 ? strList(derived.tools) : strList(build.tools),
      languages: strList(build.languages),
    },
    speciesTraits: strList(derived.speciesTraits),
    originFeat: originFeatRaw ? { name: str(originFeatRaw.name), source: str(originFeatRaw.source) } : null,
    weaponMastery: masteryRaw,
    backgroundAbilityIncreases: strOrNull(derived.backgroundAbilityIncreases),
    backgroundText: str(derived.backgroundText),
    personality: {
      traits: str(personality.traits), ideals: str(personality.ideals),
      bonds: str(personality.bonds), flaws: str(personality.flaws),
    },
    appearance: str(derived.appearance),
    allies: str(derived.allies),
    extraFeatures: str(derived.extraFeatures),
    spellcasting: spellcastingOf(derived),
  };
}
