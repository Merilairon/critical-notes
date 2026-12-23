/**
 * The level-up wizard's pure model (task C4.1; docs/design/character-builder-ui.md §5, D12–D16): the
 * tolerant reader of the server's plan (`POST .../level-up/preview` — the plan is computed over the
 * campaign's policy-filtered content, so its lists are safe to offer), the wizard's step list ("only
 * the choice steps this level needs", D13), the HP arithmetic of the summary (D14) and the POST body
 * the Confirm button sends. No I/O, no edition strings — every ruleset difference arrives in the plan
 * or through the `@cn/fivetools` abstraction.
 */

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean => v === true;

export interface UidRefView {
  uid: string;
  name: string;
  source: string;
}

export interface LevelUpPlanDto {
  readonly level: number;
  readonly classUid: string | null;
  readonly classLevel: number;
  readonly isNewClass: boolean;
  readonly hitDieFaces: number | null;
  readonly features: readonly { name: string; level: number; byHand: boolean; offers: readonly { featureTypes: readonly string[]; options: readonly UidRefView[] }[] }[];
  readonly subclass: { required: boolean; options: readonly UidRefView[] };
  readonly asiChoice: boolean;
  readonly featChoice: { required: boolean; categories: readonly string[] } | null;
  readonly spells: {
    readonly cantrips: number | null;
    readonly known: number | null;
    readonly prepared: number | null;
    readonly newSlots: readonly number[];
    readonly pact: { slots: number; slotLevel: number } | null;
    readonly invocations: number | null;
    readonly timing: string | null;
    readonly list: readonly { uid: string; name: string; level: number }[];
    readonly preparedSet: boolean;
    /** The "Replace one" swap sub-step is offered (1.6.2, D39/C7.6) — the engine's offer, read tolerantly. */
    readonly knownReplace: boolean;
    /** The cantrip replacement is offered (1.6.3, D42 as amended by D45–D47) — the engine's offer, read tolerantly. */
    readonly cantripReplace: boolean;
    /** D47: the offered feature's "one of the following" also lists a known/pact-spell swap. */
    readonly cantripReplaceKnownAlternative: boolean;
    /** The surveyed feature's name (honest provenance for the D46 wording), null when not offered. */
    readonly cantripReplaceFeature: string | null;
    /** D46: whether the offered feature is an optional add-on whose taken-state is unrecorded —
     * false for the Artificer's core Spellcasting, so the legend's wording stays factual. */
    readonly cantripReplaceOptional: boolean;
  };
  readonly multiclass:
    | {
        readonly met: boolean | null;
        readonly requirements: readonly { ability: string; score: number }[];
        readonly primaryAbilities: readonly string[];
        readonly gained: readonly string[];
      }
    | null;
  readonly warnings: readonly { message: string; code: string }[];
}

/**
 * The multiclass proficiencies-gained preview (D15): the engine's structured `ProficiencyGrants` read as
 * honest, readable pieces — "light armor", "1 skill choice", "simple weapons". No data, no pieces.
 */
export function gainedOf(grants: unknown): string[] {
  const g = rec(grants);
  const out: string[] = [];
  const skills = rec(g['skills']);
  out.push(...list(skills['fixed']).map((s) => str(s)));
  const choices = list(skills['choose']).reduce<number>((n, c) => n + (num(rec(c)['count']) ?? 0), 0);
  const anySkills = (num(skills['any']) ?? 0) + choices;
  if (anySkills) out.push(`${anySkills} skill choice${anySkills > 1 ? 's' : ''}`);
  const armor = rec(g['armor']);
  out.push(...(['light', 'medium', 'heavy'] as const).filter((k) => armor[k]).map((k) => `${k} armor`));
  if (armor['shields']) out.push('shields');
  const weapons = rec(g['weapons']);
  out.push(...list(weapons['categories']).map((c) => `${str(c)} weapons`));
  out.push(...list(weapons['items']).map((t) => str(rec(t)['name']) || str(t)));
  const tools = rec(g['tools']);
  out.push(...list(tools['items']).map((t) => str(t)));
  const toolChoices =
    (num(tools['anyArtisansTool']) ?? 0) + (num(tools['anyGamingSet']) ?? 0) + (num(tools['anyMusicalInstrument']) ?? 0) + list(tools['choose']).reduce<number>((n, c) => n + (num(rec(c)['count']) ?? 0), 0);
  if (toolChoices) out.push(`${toolChoices} tool choice${toolChoices > 1 ? 's' : ''}`);
  return out.filter(Boolean);
}

/** The server's plan, read tolerantly: absent or malformed pieces become empty defaults, never guesses. */
export function planOf(raw: unknown): LevelUpPlanDto {  const r = rec(raw);
  const ref = (v: unknown): UidRefView => {
    const o = rec(v);
    return { uid: str(o['uid']), name: str(o['name']), source: str(o['source']) };
  };
  const sc = rec(r['spellChoice']);
  const mc = rec(r['multiclass']);
  return {
    level: num(r['level']) ?? 0,
    classUid: str(r['classUid']) || null,
    classLevel: num(r['classLevel']) ?? 0,
    isNewClass: bool(r['isNewClass']),
    hitDieFaces: num(r['hitDieFaces']),
    features: list(r['features']).map((f) => {
      const o = rec(f);
      return {
        name: str(o['name']),
        level: num(o['level']) ?? 0,
        byHand: bool(o['byHand']),
        offers: list(o['offers']).map((x) => ({
          featureTypes: list(rec(x)['featureTypes']).map(str),
          options: list(rec(x)['options']).map(ref),
        })),
      };
    }),
    subclass: { required: bool(rec(r['subclassChoice'])['required']), options: list(rec(r['subclassChoice'])['options']).map(ref) },
    asiChoice: bool(r['asiChoice']),
    featChoice: rec(r['featChoice']) && Array.isArray(rec(r['featChoice'])['categories'])
      ? { required: bool(rec(r['featChoice'])['required']), categories: list(rec(r['featChoice'])['categories']).map(str) }
      : null,
    spells: {
      cantrips: num(sc['cantrips']),
      known: num(sc['known']),
      prepared: num(sc['prepared']),
      newSlots: list(sc['newSlots']).map((n) => num(n) ?? 0),
      pact: rec(sc['pact']) && num(rec(sc['pact'])['slots']) != null ? { slots: num(rec(sc['pact'])['slots'])!, slotLevel: num(rec(sc['pact'])['slotLevel']) ?? 0 } : null,
      invocations: num(sc['invocations']),
      timing: str(sc['timing']) || null,
      list: list(sc['list']).map((s) => {
        const o = rec(s);
        return { uid: str(o['uid']), name: str(o['name']), level: num(o['level']) ?? 0 };
      }),
      preparedSet: bool(sc['preparedSet']),
      knownReplace: bool(sc['knownReplace']),
      cantripReplace: bool(sc['cantripReplace']),
      cantripReplaceKnownAlternative: bool(sc['cantripReplaceKnownAlternative']),
      cantripReplaceFeature: str(sc['cantripReplaceFeature']) || null,
      cantripReplaceOptional: bool(sc['cantripReplaceOptional']),
    },
    multiclass: Object.keys(mc).length
      ? {
          met: mc['met'] === null || mc['met'] === undefined ? null : bool(mc['met']),
          requirements: list(mc['requirements']).map((x) => ({ ability: str(rec(x)['ability']), score: num(rec(x)['score']) ?? 0 })),
          primaryAbilities: list(mc['primaryAbilities']).map(str),
          gained: gainedOf(mc['proficienciesGained']),
        }
      : null,
    warnings: list(r['warnings']).map((w) => ({ message: str(rec(w)['message']), code: str(rec(w)['code']) })),
  };
}

/** The wizard's steps (D13): what-changed, then only the choice steps this level needs, then the summary. */
export type WizardStepId = 'what' | 'subclass' | 'feat' | 'spells' | 'invocations' | 'pact' | 'fightingStyle' | 'hp' | 'summary';

export interface SpellCounts {
  cantrips: number;
  known: number;
  prepared: number;
  invocations: number;
}

export interface WizardStep {
  readonly id: WizardStepId;
  readonly label: string;
}

const LABELS: Record<WizardStepId, string> = {
  what: 'What changes',
  subclass: 'Subclass',
  feat: 'Ability scores or feat',
  spells: 'Spells',
  invocations: 'Invocations',
  pact: 'Pact',
  fightingStyle: 'Fighting style',
  hp: 'Hit points',
  summary: 'Summary',
};

/** The options a gained feature offers of one C-8 type family (`fs`, `pb`…). */
export function offerOptions(plan: LevelUpPlanDto, typePrefix: string): readonly UidRefView[] {
  const wanted = typePrefix.toLowerCase();
  const out: UidRefView[] = [];
  for (const feature of plan.features) {
    for (const offer of feature.offers) {
      if (offer.featureTypes.some((t) => t.toLowerCase().startsWith(wanted))) {
        for (const option of offer.options) if (!out.some((o) => o.uid === option.uid)) out.push(option);
      }
    }
  }
  return out;
}

/** The step list from the plan and the build's current spell counts (a count that did not grow needs no step). */
export function wizardSteps(plan: LevelUpPlanDto, current: SpellCounts): readonly WizardStep[] {
  const ids: WizardStepId[] = ['what'];
  if (plan.subclass.required) ids.push('subclass');
  if (plan.asiChoice || plan.featChoice?.required) ids.push('feat');
  const spells = plan.spells;
  const cantripNeed = (spells.cantrips ?? 0) - current.cantrips;
  const knownNeed = (spells.known ?? 0) - current.known;
  const preparedNeed = (spells.prepared ?? 0) - current.prepared;
  // A level-locked list is EDITED in this step even when the count did not grow (D16); a restLong list
  // only grows here — a shrinking or unchanged count means no step. 1.6.3 (C8.5, D42): the cantrip
  // replacement is count-unchanged by design, so its offer alone must still open the step — otherwise
  // the sub-step would be unreachable at a no-growth triggering level.
  if (cantripNeed > 0 || knownNeed > 0 || preparedNeed > 0 || (spells.preparedSet && spells.prepared != null) || spells.cantripReplace) ids.push('spells');
  if ((spells.invocations ?? 0) > current.invocations) ids.push('invocations');
  if (offerOptions(plan, 'pb').length) ids.push('pact');
  if (offerOptions(plan, 'fs').length && !plan.featChoice?.required) ids.push('fightingStyle');
  ids.push('hp');
  ids.push('summary');
  return ids.map((id) => ({ id, label: LABELS[id] }));
}

/** The highest slot level the character will have after this level-up (the spell step's level filter). */
export function maxSlotLevel(plan: LevelUpPlanDto): number {
  const slots = plan.spells.newSlots.reduce<number>((max, count, i) => (count > 0 ? Math.max(max, i + 1) : max), 0);
  return Math.max(slots, plan.spells.pact?.slotLevel ?? 0);
}

/** 1.6.3 C8.5 review round: the cantrip swap is a CLASS feature — the removal select offers only the
 * leveled class's own cantrips. The build's cantrips list is flat and build-wide (a multiclass build
 * can carry another class's cantrips, e.g. a feat grant), so the select filters the stored list to
 * the plan's class-list uids; a cantrip outside the class list is not this feature's to replace. */
export function ownCantripsOf(buildSpells: unknown, classListUids: readonly string[]): string[] {
  const owned = new Set(classListUids);
  return list(rec(buildSpells)['cantrips'])
    .map(str)
    .filter((uid) => uid !== '' && owned.has(uid));
}

/** The wizard's own choices (the draft payload): only the fields the plan asked for are ever filled. */
export interface WizardChoices {
  classUid: string;
  hpMethod: 'average' | 'roll' | 'manual' | null;
  hpRoll: number | null;
  hpManual: number | null;
  subclassUid: string | null;
  /** 2014: +2 in one ability, or +1 in two. */
  asiMode: 'single' | 'split' | null;
  asiOne: string;
  asiTwoA: string;
  asiTwoB: string;
  featUid: string | null;
  featScores: { ability: string; amount: number }[];
  cantrips: string[];
  knownAdds: string[];
  /** The "Replace one" swap (1.6.2, D39/C7.6): the known spell being replaced, and its replacement. */
  knownRemove: string | null;
  knownReplaceWith: string | null;
  preparedWhole: string[] | null;
  preparedAdds: string[];
  /** The cantrip replacement (1.6.3, D42 as amended by D45–D47): the cantrip being replaced, and its replacement. */
  cantripRemove: string | null;
  cantripReplaceWith: string | null;
  invocations: string[];
  pact: string | null;
  fightingStyle: string | null;
}

export function emptyWizardChoices(classUid: string): WizardChoices {
  return {
    classUid,
    hpMethod: null,
    hpRoll: null,
    hpManual: null,
    subclassUid: null,
    asiMode: null,
    asiOne: '',
    asiTwoA: '',
    asiTwoB: '',
    featUid: null,
    featScores: [],
    cantrips: [],
    knownAdds: [],
    knownRemove: null,
    knownReplaceWith: null,
    preparedWhole: null,
    preparedAdds: [],
    cantripRemove: null,
    cantripReplaceWith: null,
    invocations: [],
    pact: null,
    fightingStyle: null,
  };
}

/** The average HP gain of one level (the number the HP step shows next to "Average"). */
export function averageHpGain(faces: number | null, conMod: number | null): number | null {
  if (faces == null || conMod == null) return null;
  return Math.floor(faces / 2) + 1 + conMod;
}

/** The HP gain of the chosen method (the engine's own rule, mirrored for the summary before Confirm). */
export function hpGain(choices: WizardChoices, faces: number | null, conMod: number | null): number | null {
  if (faces == null || conMod == null || choices.hpMethod == null) return null;
  if (choices.hpMethod === 'average') return Math.floor(faces / 2) + 1 + conMod;
  if (choices.hpMethod === 'roll') return choices.hpRoll == null ? null : Math.max(1, choices.hpRoll + conMod);
  return choices.hpManual == null ? null : choices.hpManual;
}

/** The POST body's `choices` for the apply route — exactly the fields the plan asked for. */
export function payloadChoices(choices: WizardChoices): Record<string, unknown> {
  const out: Record<string, unknown> = { classUid: choices.classUid };
  out['hp'] = choices.hpMethod
    ? { method: choices.hpMethod, ...(choices.hpMethod === 'roll' && choices.hpRoll != null ? { value: choices.hpRoll } : {}), ...(choices.hpMethod === 'manual' && choices.hpManual != null ? { value: choices.hpManual } : {}) }
    : {};
  if (choices.subclassUid) out['subclassUid'] = choices.subclassUid;
  if (choices.asiMode === 'single' && choices.asiOne) out['asi'] = [{ ability: choices.asiOne, amount: 2 }];
  if (choices.asiMode === 'split' && choices.asiTwoA && choices.asiTwoB) out['asi'] = [{ ability: choices.asiTwoA, amount: 1 }, { ability: choices.asiTwoB, amount: 1 }];
  if (choices.featUid) out['feat'] = { uid: choices.featUid, ...(choices.featScores.length ? { scores: choices.featScores } : {}) };
  if (choices.cantrips.length) out['cantrips'] = choices.cantrips;
  // The cantrip replacement (1.6.3, D42 as amended by D45–D47): the removal rides beside the adds;
  // the replacement joins them — the same shape as the known swap above.
  if (choices.cantripRemove) {
    out['spellsCantripsRemove'] = [choices.cantripRemove];
    if (choices.cantripReplaceWith) out['cantrips'] = [...((out['cantrips'] as string[] | undefined) ?? []), choices.cantripReplaceWith];
  }
  if (choices.knownAdds.length) out['spellsKnown'] = choices.knownAdds;
  // The "Replace one" swap (1.6.2, D39/C7.6): the removal rides beside the adds; the replacement joins them.
  if (choices.knownRemove) {
    out['spellsKnownRemove'] = [choices.knownRemove];
    if (choices.knownReplaceWith) out['spellsKnown'] = [...((out['spellsKnown'] as string[] | undefined) ?? []), choices.knownReplaceWith];
  }
  if (choices.preparedWhole != null) out['spellsPreparedSet'] = choices.preparedWhole;
  else if (choices.preparedAdds.length) out['spellsPrepared'] = choices.preparedAdds;
  if (choices.invocations.length) out['invocations'] = choices.invocations;
  if (choices.pact) out['pact'] = choices.pact;
  if (choices.fightingStyle) out['fightingStyle'] = choices.fightingStyle;
  return out;
}
