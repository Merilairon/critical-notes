/**
 * C1.3 engine tests: `validateBuild`, `planLevelUp`, `applyLevelUp` against the synthetic dataset
 * (fixtures/character-engine.ts — choices and numbers only, no rules text). Every C0.3 rule
 * (docs/design/character-rules.md §1–§13, §14.3) has a passing and a failing test; under D11
 * warn-only a "failing" test means: the violation is detected and reported as a warning/marker,
 * and the derived numbers stay honest. The real-clone coverage (real classes' grant lists, the C-8
 * offers) lives in character-engine-real-data.test.ts.
 *
 * Rule coverage map (C0.3 § → the describe blocks below):
 *   §1 creation order / required choices .... 'creation steps'
 *   §2 ability methods and caps .............. 'abilities: methods'
 *   §3 species and background effects ....... 'species and background'
 *   §4 proficiencies, expertise, saves ....... 'proficiencies and skills'
 *   §5 hit points ........................... 'hit points'
 *   §6 proficiency bonus ..................... 'proficiency bonus'
 *   §7 spellcasting ......................... 'spellcasting'
 *   §8 feats, ASI, epic boon ................. 'feats and ability score improvements'
 *   §9 subclass levels ....................... 'subclass'
 *   §10 multiclassing, non-stacking (C-10) ... 'multiclassing'
 *   §11 starting equipment ................... 'equipment'
 *   §12 level-up checklist ................... 'level-up: plan', 'level-up: apply'
 *   §13 derived vs chosen .................... 'derived vs chosen'
 *   §14.3 markers ........................... 'totality and markers'
 *   the display fields (the canonical view the PDF renderer (C5.2) and the sheet UI read:
 *     identity names, class displays, attacks, proficiencies, passives, the spellcasting block
 *     with named lists) ..................... 'display fields'
 *   QA pass 1 additions ..................... 'QA pass 1: character levels, grants and shapes'
 *     (blocker 1: class→character level mapping for ASI/feat detection; blocker 2: the 2024
 *      background's ability increases; feat levels, fighting style/invocations/pact offers, tool
 *      allowance sources, the lone-AC-formula marker, missing-choice symmetry, the prepared-change
 *      advice, ASI pick shapes, the subclass-overwrite refusal, the abilities consistency warning,
 *      third-caster rounding and the species origin-feat check)
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildDataset } from '../src/dataset/build';
import {
  applyLevelUp,
  classReprepareGate,
  indexCharacterContent,
  planLevelUp,
  preparedChangeOf,
  readClass,
  reprepareGate,
  validateBuild,
  type CharacterBuild,
  type CharacterContent,
  type CharacterSheet,
  type PreparedSpellsInfo,
  type SpellcastingInfo,
} from '../src/character/index';
import { RULESET_2014, RULESET_2024, type Ruleset } from '../src/ruleset/index';
import { engineFiles, uid } from './fixtures/character-engine';

let content: CharacterContent;

beforeAll(() => {
  content = indexCharacterContent(buildDataset(engineFiles).entities);
});

/** The standard array placed for a Bladeslinger; the species adds cha +2 (2014 ruleset). */
const stdBase = { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 };

/** A legal level-1 Bladeslinger (the passing baseline every rule group deviates from). */
const baseBuild = (overrides: Partial<CharacterBuild> = {}): CharacterBuild => ({
  abilityMethod: 'standard',
  baseAbilities: stdBase,
  speciesUid: uid.species,
  backgroundUid: uid.background,
  classes: [{ classUid: uid.bladeslinger, level: 1 }],
  skills: ['acrobatics', 'stealth', 'insight'],
  languages: ['common', 'giant', 'ignan'],
  equipment: [{ uid: uid.item.shortblade }],
  equipmentChoice: { lines: { '0': 'a' } },
  spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [], prepared: [uid.spell.riverLance, uid.spell.flare] },
  ...overrides,
});

/** A legal level-N Bladeslinger with average HP after level 1 and the subclass at 3. */
const leveledBuild = (level: number, overrides: Partial<CharacterBuild> = {}): CharacterBuild =>
  baseBuild({
    abilities: { str: 13, dex: 14, con: 15, int: 12 + (level >= 4 ? 2 : 0), wis: 10, cha: 10 },
    abilityPicks: level >= 4 ? [{ ability: 'int', amount: 2, level: 4 }] : [],
    classes: [{ classUid: uid.bladeslinger, level, subclassUid: level >= 3 ? uid.stormSubclass : undefined, order: 0 }],
    hpMethod: Array.from({ length: Math.max(0, level - 1) }, (_, i) => ({ level: i + 2, method: 'average' as const })),
    ...(level >= 3 ? { spells: { known: [], prepared: [] } } : {}),
    ...overrides,
  });

const V = (build: CharacterBuild, ruleset: Ruleset = RULESET_2014) => validateBuild(build, ruleset, content);
const codes = (result: { warnings: readonly { code: string }[] }) => result.warnings.map((w) => w.code);
const has = (result: { warnings: readonly { code: string }[] }, code: string) => result.warnings.some((w) => w.code === code);
const hasError = (result: { errors: readonly { code: string }[] }, code: string) => result.errors.some((e) => e.code === code);

describe('creation steps (§1)', () => {
  it('passing: the baseline build validates with no errors and no rule warnings beyond the by-hand markers', () => {
    const result = V(baseBuild());
    expect(result.errors).toEqual([]);
    expect(result.warnings.map((w) => w.code).sort()).toEqual(['background-feature', 'feature-internal', 'species-trait']);
  });

  it('failing: no species and no background are visible warnings, never refusals', () => {
    const result = V(baseBuild({ speciesUid: null, backgroundUid: null }));
    expect(result.errors).toEqual([]);
    expect(has(result, 'creation-step-missing')).toBe(true);
    expect(result.sheet.derived.speed).toBeNull();
  });
});

describe('abilities: methods (§2)', () => {
  it('passing: the standard array and a legal point buy check clean', () => {
    expect(V(baseBuild()).warnings.some((w) => w.code === 'method-violation')).toBe(false);
    const pointBuy = V(
      baseBuild({ abilityMethod: 'pointBuy', baseAbilities: { str: 13, dex: 13, con: 13, int: 12, wis: 12, cha: 12 } }),
    );
    expect(pointBuy.warnings.some((w) => w.code === 'method-violation')).toBe(false);
  });

  it('failing: a base set that is not the standard array warns; a point buy over budget warns', () => {
    const notArray = V(baseBuild({ baseAbilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }));
    expect(has(notArray, 'method-violation')).toBe(true);
    const overBudget = V(
      baseBuild({ abilityMethod: 'pointBuy', baseAbilities: { str: 15, dex: 15, con: 15, int: 14, wis: 14, cha: 8 } }),
    );
    expect(has(overBudget, 'method-violation')).toBe(true);
    const outOfRange = V(
      baseBuild({ abilityMethod: 'pointBuy', baseAbilities: { str: 16, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } }),
    );
    expect(outOfRange.warnings.some((w) => w.code === 'method-violation' && w.field === 'baseAbilities.str')).toBe(true);
  });

  it('passing: the 2014 species increase applies on top of the base scores', () => {
    const result = V(baseBuild());
    expect(result.sheet.derived.abilities).toEqual({ str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 10 });
  });

  it('failing: the same build under the 2024 ruleset applies no species increase (the flag decides)', () => {
    const result = V(baseBuild(), RULESET_2024);
    expect(result.sheet.derived.abilities.cha).toBe(8);
  });

  it('passing: the 2024 background increases land where the player placed them', () => {
    const build = baseBuild({
      abilityMethod: 'standard',
      backgroundUid: uid.backgroundX,
      abilityPicks: [
        { ability: 'str', amount: 2 },
        { ability: 'wis', amount: 1 },
      ],
      feats: [{ uid: uid.featRiverGrasp, level: 1 }],
    });
    const result = V(build, RULESET_2024);
    expect(result.errors).toEqual([]);
    expect(result.sheet.derived.abilities.str).toBe(15);
    expect(result.sheet.derived.abilities.wis).toBe(11);
  });

  it('failing: a score above the cap warns; a method without recorded base scores says so honestly', () => {
    const overCap = V(baseBuild({ abilities: { str: 22, dex: 14, con: 15, int: 12, wis: 10, cha: 10 } }));
    expect(has(overCap, 'score-cap')).toBe(true);
    const unchecked = V(baseBuild({ baseAbilities: undefined, abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 10 } }));
    expect(has(unchecked, 'method-unchecked')).toBe(true);
  });

  it('failing: malformed scores are errors, never warnings or throws', () => {
    const result = V(baseBuild({ abilities: { str: 0, dex: 14, con: 15, int: 12, wis: 10, cha: 10 } }));
    expect(hasError(result, 'out-of-range')).toBe(true);
  });
});

describe('species and background (§3)', () => {
  it('passing: size, speed, darkvision and the origin feat grant all derive', () => {
    const result = V(baseBuild());
    expect(result.sheet.derived.speed).toBe(30);
    expect(result.sheet.derived.darkvision).toBe(60);
    expect(result.sheet.derived.size).toEqual(['M']);
    expect([...result.sheet.derived.languages].sort()).toEqual(['common', 'giant', 'ignan']);
    // the species' innate spell is a read-only grant
    expect(result.sheet.derived.grantedSpells).toEqual([{ name: 'ember mark', from: 'species', kind: 'innate' }]);
  });

  it('failing: language picks beyond the grants warn (and the 2024 free choice applies once)', () => {
    const over = V(baseBuild({ languages: ['common', 'giant', 'ignan', 'giant'] }));
    expect(has(over, 'language-over')).toBe(true);
    const unknown = V(baseBuild({ languages: ['common', 'giant', 'ignan', 'deep speech'] }));
    expect(has(unknown, 'language-unknown')).toBe(true);
    // 2024: the background's free choices cover two picks exactly once
    const modern = V(
      baseBuild({
        backgroundUid: uid.backgroundX,
        feats: [{ uid: uid.featRiverGrasp, level: 1 }],
        languages: ['common', 'giant', 'ignan'],
      }),
      RULESET_2024,
    );
    expect(modern.warnings.some((w) => w.code === 'language-over')).toBe(false);
  });

  it('failing: the 2024 origin feat the background grants must be on the build', () => {
    const without = V(baseBuild({ backgroundUid: uid.backgroundX }), RULESET_2024);
    expect(has(without, 'creation-step-missing')).toBe(true);
    const withFeat = V(baseBuild({ backgroundUid: uid.backgroundX, feats: [{ uid: uid.featRiverGrasp, level: 1 }] }), RULESET_2024);
    expect(withFeat.warnings.some((w) => w.code === 'creation-step-missing' && w.field === 'feats')).toBe(false);
  });
});

describe('proficiencies and skills (§4)', () => {
  it('passing: saves come from the first class; skill totals use the skills data ability', () => {
    const result = V(baseBuild());
    expect(result.sheet.derived.saves).toEqual({ str: 1, dex: 4, con: 2, int: 3, wis: 0, cha: 0 });
    expect(result.sheet.derived.skills).toEqual({ acrobatics: 4, stealth: 4, insight: 2, perception: 2, athletics: 3 });
    expect(result.sheet.derived.passivePerception).toBe(12);
  });

  it('passing: expertise doubles and half-proficiency adds half the bonus', () => {
    const result = V(baseBuild({ expertise: ['stealth'], halfProficiency: ['deception'] }));
    expect(result.sheet.derived.skills.stealth).toBe(6);
    expect(result.sheet.derived.skills.deception).toBe(1);
  });

  it('failing: a skill no grant offers warns; an unknown skill is an error; expertise without proficiency warns', () => {
    const over = V(baseBuild({ skills: ['acrobatics', 'stealth', 'insight', 'athletics2', 'deception', 'perception'] }));
    expect(has(over, 'skill-offer')).toBe(true);
    const unknown = V(baseBuild({ skills: ['acrobatics', 'stealth', 'history'] }));
    expect(hasError(unknown, 'unknown-skill')).toBe(true);
    const badExpertise = V(baseBuild({ expertise: ['deception'] }));
    expect(has(badExpertise, 'expertise-without-proficiency')).toBe(true);
  });

  it('failing: only the first class grants save proficiencies (a multiclass build keeps the first class saves)', () => {
    const result = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 13, cha: 8 },
        classes: [
          { classUid: uid.bladeslinger, level: 1, order: 0 },
          { classUid: uid.riverwarden, level: 1, order: 1 },
        ],
      }),
    );
    // Riverwarden's saves (wis/cha) are NOT added; both stay unproficient (cha 8 → -1)
    expect(result.sheet.derived.saves.wis).toBe(1);
    expect(result.sheet.derived.saves.cha).toBe(-1);
  });
});

describe('hit points (§5)', () => {
  it('passing: level 1 takes the maximum die; the average method adds die/2 + 1 + Con per level', () => {
    const result = V(leveledBuild(5));
    expect(result.sheet.derived.hpMax).toBe(44); // (10+2) + 4 × (5+1+2)
    expect(result.sheet.derived.hitDice).toBe('5d10');
  });

  it('passing: a rolled level honours the minimum-1 rule; the manual method records the gain', () => {
    const low = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 8, int: 12, wis: 10, cha: 10 },
        classes: [{ classUid: uid.bladeslinger, level: 2 }],
        hpMethod: [{ level: 2, method: 'roll', hp: 1 }],
      }),
    );
    expect(low.sheet.derived.hpMax).toBe(10); // (10-1) + max(1, 1-1)
    const manual = V(leveledBuild(3, { hpMethod: [{ level: 2, method: 'manual', hp: 6 }, { level: 3, method: 'manual', hp: 6 }] }));
    expect(manual.sheet.derived.hpMax).toBe(24); // 12 + 6 + 6
  });

  it('passing: a Con change recomputes every level retroactively', () => {
    expect(V(leveledBuild(5)).sheet.derived.hpMax).toBe(44);
    const raised = leveledBuild(5, { abilities: { str: 13, dex: 14, con: 16, int: 14, wis: 10, cha: 8 } });
    expect(V(raised).sheet.derived.hpMax).toBe(49); // (10+3) + 4 × (5+1+3)
  });

  it('failing: a level with no stored method contributes nothing and warns', () => {
    const result = V(leveledBuild(3, { hpMethod: [{ level: 3, method: 'average' }] }));
    expect(has(result, 'hp-method-missing')).toBe(true);
    expect(result.sheet.derived.hpMax).toBe(20); // 12 + 8, level 2 contributes nothing
  });

  it('failing: out-of-range hp entries are errors', () => {
    const badRoll = V(leveledBuild(2, { hpMethod: [{ level: 2, method: 'roll', hp: 99 }] }));
    expect(hasError(badRoll, 'out-of-range')).toBe(true);
    const beyond = V(baseBuild({ hpMethod: [{ level: 9, method: 'average' }] }));
    expect(hasError(beyond, 'out-of-range')).toBe(true);
    const atOne = V(baseBuild({ hpMethod: [{ level: 1, method: 'average' }] }));
    expect(hasError(atOne, 'out-of-range')).toBe(true);
  });

  it('passing: multiclass levels use the new class die (the block order), never a second max-die level', () => {
    const result = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 13, cha: 8 },
        classes: [
          { classUid: uid.bladeslinger, level: 2, order: 0 },
          { classUid: uid.riverwarden, level: 1, order: 1 },
        ],
        hpMethod: [{ level: 2, method: 'average' }, { level: 3, method: 'average' }],
      }),
    );
    expect(result.sheet.derived.hitDice.split(' + ').sort()).toEqual(['1d8', '2d10']);
    expect(result.sheet.derived.hpMax).toBe(12 + 8 + 7); // level 3: d8 average 4+1+2 — no max die
  });
});

describe('proficiency bonus (§6)', () => {
  it('passing: the bonus follows the total character level, not a class level', () => {
    expect(V(leveledBuild(5)).sheet.derived.proficiencyBonus).toBe(3);
    const mc = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 13, cha: 8 },
        classes: [
          { classUid: uid.bladeslinger, level: 2, order: 0 },
          { classUid: uid.riverwarden, level: 3, order: 1 },
        ],
        hpMethod: [
          { level: 2, method: 'average' },
          { level: 3, method: 'average' },
          { level: 4, method: 'average' },
          { level: 5, method: 'average' },
        ],
      }),
    );
    expect(mc.sheet.derived.level).toBe(5);
    expect(mc.sheet.derived.proficiencyBonus).toBe(3);
  });

  it('failing: a build above level 20 is an error, not a clamp', () => {
    const result = V(
      baseBuild({
        classes: [
          { classUid: uid.bladeslinger, level: 20, order: 0 },
          { classUid: uid.riverwarden, level: 1, order: 1 },
        ],
      }),
    );
    expect(hasError(result, 'level-cap')).toBe(true);
  });
});

describe('spellcasting (§7)', () => {
  it('passing: a lone caster keeps its own table; the pact class keeps its own slots', () => {
    const five = V(leveledBuild(5));
    expect(five.sheet.derived.slots).toEqual([4, 3, 2]);
    expect(five.sheet.derived.spellcasting.classes[0]).toMatchObject({ ability: 'int', saveDC: '13', attackBonus: '+5', cantrips: 3, prepared: 7, preparedChange: 'restLong' });
    const pact = V(
      baseBuild({
        abilities: { str: 8, dex: 13, con: 14, int: 12, wis: 10, cha: 16 },
        classes: [{ classUid: uid.tidecaller, level: 5 }],
        hpMethod: [{ level: 2, method: 'average' }, { level: 3, method: 'average' }, { level: 4, method: 'average' }, { level: 5, method: 'average' }],
      }),
    );
    expect(pact.sheet.derived.pact).toEqual({ slots: 2, slotLevel: 3 });
    expect(pact.sheet.derived.spellcasting.classes[0]).toMatchObject({ cantrips: 3, prepared: 4, preparedChange: 'level' });
    expect(pact.sheet.derived.slots).toEqual([]);
  });

  it('passing: multiclass slots use the combined table with the ruleset rounding (2014 down, 2024 up)', () => {
    const mc = (ruleset: Ruleset) =>
      V(
        baseBuild({
          abilities: { str: 13, dex: 14, con: 15, int: 13, wis: 14, cha: 8 },
          classes: [
            { classUid: uid.bladeslinger, level: 5, order: 0 },
            { classUid: uid.riverwarden, level: 5, order: 1 },
          ],
          hpMethod: Array.from({ length: 9 }, (_, i) => ({ level: i + 2, method: 'average' as const })),
        }),
        ruleset,
      );
    expect(mc(RULESET_2014).sheet.derived.slots).toEqual([4, 3, 3, 1]); // caster level 5 + floor(5/2) = 7
    expect(mc(RULESET_2024).sheet.derived.slots).toEqual([4, 3, 3, 2]); // caster level 5 + ceil(5/2) = 8
  });

  it('passing: a half caster alone has no slots at class level 1 (its own table governs)', () => {
    const result = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 14, cha: 8 },
        classes: [{ classUid: uid.riverwarden, level: 1 }],
      }),
    );
    expect(result.sheet.derived.slots).toEqual([0, 0, 0, 0, 0]);
    expect(result.sheet.derived.spellcasting.classes[0]).toMatchObject({ prepared: 2, preparedChange: 'restLong' });
  });

  it('passing: chosen spells within the counts validate clean', () => {
    const result = V(baseBuild({ spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [], prepared: [uid.spell.riverLance, uid.spell.flare] } }));
    expect(result.errors).toEqual([]);
    expect(result.warnings.some((w) => w.code.startsWith('spell-') || w.code === 'cantrip-over')).toBe(false);
  });

  it('failing: over-count, off-list and slot-less picks warn; unknown spell uids are errors', () => {
    const over = V(baseBuild({ spells: { cantrips: [uid.spell.gust, uid.spell.spark, uid.spell.mistVeil, uid.spell.riverLance] } }));
    expect(has(over, 'cantrip-over')).toBe(true); // 4 chosen, 3 granted
    const offList = V(baseBuild({ spells: { prepared: [uid.spell.tidalWard] } }));
    expect(has(offList, 'spell-not-on-list')).toBe(true); // a Riverwarden spell
    const tooHigh = V(baseBuild({ spells: { prepared: [uid.spell.deepSigil] } }));
    expect(has(tooHigh, 'spell-level-unavailable')).toBe(true); // level 3 spell, 1st-level slots
    const unknown = V(baseBuild({ spells: { prepared: ['spell:ghost|tst'] } }));
    expect(hasError(unknown, 'unknown-uid')).toBe(true);
  });

  it('failing: prepared below count warns with the timing that governs the fix (C-12)', () => {
    // Bladeslinger: prepared formula, change restLong (2014 default) — re-prepare on a long rest
    const restLong = V(baseBuild({ abilities: { str: 13, dex: 14, con: 15, int: 16, wis: 10, cha: 10 } }));
    expect(has(restLong, 'spell-prepared-missing')).toBe(true);
    expect(restLong.warnings.find((w) => w.code === 'spell-prepared-missing')!.message).toContain('long rest');
    // Tidecaller: level-locked list — the fix waits for the next level-up
    const levelLocked = V(
      baseBuild({
        abilities: { str: 8, dex: 13, con: 14, int: 12, wis: 10, cha: 16 },
        classes: [{ classUid: uid.tidecaller, level: 1 }],
        spells: { known: [], prepared: [], cantrips: [] },
      }),
    );
    expect(levelLocked.warnings.find((w) => w.code === 'spell-prepared-missing')!.message).toContain('level-up');
  });
});

describe('spell-list change timing and the re-prepare gate (1.6.2, C7.1, D37/D38)', () => {
  const info = (over: Partial<SpellcastingInfo>): SpellcastingInfo => ({
    progression: 'full',
    ability: 'int',
    slotTable: null,
    cantrips: null,
    prepared: null,
    known: null,
    knownFixed: null,
    pactTable: null,
    markers: [],
    ...over,
  });
  const prepared = (over: Partial<PreparedSpellsInfo>): PreparedSpellsInfo => ({
    formula: null,
    formulaAbility: null,
    progression: null,
    change: null,
    markers: [],
    ...over,
  });

  it('preparedChangeOf: the data wins, then the known-caster model, then the ruleset default', () => {
    expect(preparedChangeOf(info({ prepared: prepared({ change: 'level' }) }), RULESET_2014.character)).toBe('level');
    expect(preparedChangeOf(info({ known: [2, 3] }), RULESET_2014.character)).toBe('level'); // a known-spells caster
    expect(preparedChangeOf(info({ prepared: prepared({ formula: 'level', formulaAbility: 'int' }) }), RULESET_2014.character)).toBe('restLong'); // the 2014 default
    expect(preparedChangeOf(info({ prepared: prepared({ progression: [4] }) }), RULESET_2024.character)).toBeNull(); // the 2024 default is data-driven
  });

  it('reprepareGate truth table (D38: mixed timing is allowed with a warning)', () => {
    expect(reprepareGate([])).toBe('refused'); // a non-caster
    expect(reprepareGate([{ prepared: null, preparedChange: 'level' }])).toBe('refused'); // a known-only caster
    expect(reprepareGate([{ prepared: 4, preparedChange: 'restLong' }])).toBe('allowed');
    expect(reprepareGate([{ prepared: 4, preparedChange: 'level' }])).toBe('refused'); // pure level-locked
    expect(reprepareGate([{ prepared: 4, preparedChange: null }])).toBe('refused'); // untimed
    expect(reprepareGate([{ prepared: 4, preparedChange: 'restLong' }, { prepared: 5, preparedChange: 'level' }])).toBe('warned'); // mixed
    expect(reprepareGate([{ prepared: 4, preparedChange: 'restLong' }, { prepared: null, preparedChange: 'level' }])).toBe('allowed'); // known-only beside a restLong caster
  });

  it('a mixed-timing build carries the standing spell-timing-mixed marker (D38)', () => {
    const mixed = V(
      baseBuild({
        abilities: { str: 8, dex: 14, con: 15, int: 14, wis: 10, cha: 14 },
        classes: [
          { classUid: uid.bladeslinger, level: 1, order: 0 },
          { classUid: uid.tidecaller, level: 1, order: 1 },
        ],
        spells: { cantrips: [], known: [], prepared: [] },
      }),
    );
    expect(has(mixed, 'spell-timing-mixed')).toBe(true);
    // a lone restLong caster and a pure level-locked caster carry no marker
    expect(has(V(baseBuild()), 'spell-timing-mixed')).toBe(false);
    expect(
      has(
        V(
          baseBuild({
            classes: [{ classUid: uid.tidecaller, level: 1 }],
            spells: { cantrips: [], known: [], prepared: [] },
          }),
        ),
        'spell-timing-mixed',
      ),
    ).toBe(false);
  });
});

describe('per-class prepared lists (1.6.3, C8.2, D41)', () => {
  /** A bladeslinger 1 (int 12 → prepared 2, restLong) beside a tidecaller 1 (prepared 2, level-locked). */
  const multiclass = (spells: CharacterBuild['spells']): CharacterBuild =>
    baseBuild({
      abilities: { str: 8, dex: 14, con: 15, int: 12, wis: 10, cha: 14 },
      classes: [
        { classUid: uid.bladeslinger, level: 1, order: 0 },
        { classUid: uid.tidecaller, level: 1, order: 1 },
      ],
      spells,
    });

  it('classReprepareGate: each class list follows its own timing', () => {
    expect(classReprepareGate(4, 'restLong')).toBe('allowed');
    expect(classReprepareGate(4, 'level')).toBe('refused');
    expect(classReprepareGate(4, null)).toBe('refused');
    expect(classReprepareGate(null, 'restLong')).toBe('refused');
  });

  it('migration read: a single prepared-casting class inherits the flat list silently', () => {
    const result = V(baseBuild()); // flat prepared [riverLance, flare] against the count 2
    expect(has(result, 'spell-prepared-legacy-map')).toBe(false);
    expect(has(result, 'spell-prepared-over')).toBe(false);
    expect(has(result, 'spell-prepared-missing')).toBe(false);
    expect(result.sheet.derived.spellcasting.classes[0]!.preparedUids).toEqual([uid.spell.riverLance, uid.spell.flare]);
  });

  it('migration read: a multiclass flat list maps to the first prepared caster with an honest warning', () => {
    const result = V(multiclass({ cantrips: [], known: [], prepared: [uid.spell.riverLance] }));
    expect(has(result, 'spell-prepared-legacy-map')).toBe(true);
    const rows = result.sheet.derived.spellcasting.classes;
    expect(rows.find((r) => r.classUid === uid.bladeslinger)!.preparedUids).toEqual([uid.spell.riverLance]);
    expect(rows.find((r) => r.classUid === uid.tidecaller)!.preparedUids).toEqual([]);
    // Per-class counts: bladeslinger 1 of 2, tidecaller 0 of 2 — each missing warning carries its
    // own class's name and its own change-timing advice (C-12).
    const missing = result.warnings.filter((w) => w.code === 'spell-prepared-missing');
    expect(missing).toHaveLength(2);
    expect(missing.find((w) => w.message.includes('Bladeslinger'))!.message).toContain('long rest');
    expect(missing.find((w) => w.message.includes('Tidecaller'))!.message).toContain('level-up');
    // The legacy flat build keeps the D38 mixed-timing marker.
    expect(has(result, 'spell-timing-mixed')).toBe(true);
  });

  it('per-class map: each list is counted against its own class and mixed timing needs no marker', () => {
    const result = V(
      multiclass({
        cantrips: [],
        known: [],
        preparedByClass: {
          [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare],
          [uid.tidecaller]: [uid.spell.emberMark, uid.spell.mistVeil],
        },
      }),
    );
    expect(has(result, 'spell-prepared-legacy-map')).toBe(false);
    expect(has(result, 'spell-prepared-class-unknown')).toBe(false);
    expect(has(result, 'spell-prepared-over')).toBe(false);
    expect(has(result, 'spell-prepared-missing')).toBe(false);
    // D41: the mixed-timing marker retires for per-class builds — each list follows its own timing.
    expect(has(result, 'spell-timing-mixed')).toBe(false);
    const rows = result.sheet.derived.spellcasting.classes;
    expect(rows.find((r) => r.classUid === uid.bladeslinger)!.preparedUids).toEqual([uid.spell.riverLance, uid.spell.flare]);
    expect(rows.find((r) => r.classUid === uid.tidecaller)!.preparedUids).toEqual([uid.spell.emberMark, uid.spell.mistVeil]);
  });

  it('per-class over and missing warn against the owning class, with the storage field', () => {
    const result = V(
      multiclass({
        cantrips: [],
        known: [],
        preparedByClass: {
          [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare, uid.spell.gust],
          [uid.tidecaller]: [],
        },
      }),
    );
    const over = result.warnings.find((w) => w.code === 'spell-prepared-over')!;
    expect(over.message).toContain('Bladeslinger');
    expect(over.field).toBe(`spells.preparedByClass.${uid.bladeslinger}`);
    const missing = result.warnings.find((w) => w.code === 'spell-prepared-missing')!;
    expect(missing.message).toContain('Tidecaller');
    expect(missing.message).toContain('level-up');
    expect(missing.field).toBe(`spells.preparedByClass.${uid.tidecaller}`);
  });

  it('a map key naming no prepared-casting class warns, and a flat list beside the map loses honestly', () => {
    const unknown = V(multiclass({ cantrips: [], known: [], preparedByClass: { 'class:ghost|tst': [uid.spell.riverLance] } }));
    expect(has(unknown, 'spell-prepared-class-unknown')).toBe(true);
    const both = V(
      multiclass({
        cantrips: [],
        known: [],
        prepared: [uid.spell.riverLance],
        preparedByClass: { [uid.bladeslinger]: [uid.spell.flare] },
      }),
    );
    expect(has(both, 'spell-prepared-legacy-map')).toBe(true);
    expect(both.sheet.derived.spellcasting.classes.find((r) => r.classUid === uid.bladeslinger)!.preparedUids).toEqual([uid.spell.flare]);
  });

  it('a formula caster with its casting score unset keeps its map key honored (C8.4 review)', () => {
    // The builder emits the map key score-independently (deliberate — the storage shape never depends
    // on the scores being filled yet), so mid-flow a formula caster's key must not read as an unknown
    // class: the class data marks prepared casting. The unset score reports honestly as
    // ability-score-missing; once filled, the same key counts normally.
    const unset = V(
      baseBuild({
        abilities: { str: 8, dex: 14, con: 15, wis: 10, cha: 14 }, // int unset — the bladeslinger's casting score
        spells: { cantrips: [], known: [], preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } },
      }),
    );
    expect(has(unset, 'ability-score-missing')).toBe(true);
    expect(has(unset, 'spell-prepared-class-unknown')).toBe(false);
    const filled = V(baseBuild({ spells: { cantrips: [], known: [], preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] } } }));
    expect(has(filled, 'spell-prepared-class-unknown')).toBe(false);
    expect(has(filled, 'spell-prepared-missing')).toBe(true); // 1 of 2 — counted once the score exists
  });

  it('applyLevelUp writes the owning class list: merge adds and wholesale sets stay per class', () => {
    const sheet = V(
      multiclass({
        cantrips: [],
        known: [],
        preparedByClass: {
          [uid.bladeslinger]: [uid.spell.riverLance],
          [uid.tidecaller]: [uid.spell.emberMark],
        },
      }),
    ).sheet;
    // A restLong merge add lands in the advancing class's own list only; the flat key stays cleared.
    const added = applyLevelUp(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, spellsPrepared: [uid.spell.flare] }, content, RULESET_2014);
    expect(added.errors).toEqual([]);
    expect(added.sheet.build.spells!.preparedByClass).toEqual({
      [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare],
      [uid.tidecaller]: [uid.spell.emberMark],
    });
    expect(added.sheet.build.spells!.prepared).toBeUndefined();
    // A level-locked wholesale set replaces only the owning class's list.
    const set = applyLevelUp(sheet, { classUid: uid.tidecaller, hp: { method: 'average' }, spellsPreparedSet: [uid.spell.mistVeil] }, content, RULESET_2014);
    expect(set.errors).toEqual([]);
    expect(set.sheet.build.spells!.preparedByClass![uid.tidecaller]).toEqual([uid.spell.mistVeil]);
    expect(set.sheet.build.spells!.preparedByClass![uid.bladeslinger]).toEqual([uid.spell.riverLance]);
  });

  it('applyLevelUp materialises a multiclass flat list with the honest warning riding', () => {
    const sheet = V(multiclass({ cantrips: [], known: [], prepared: [uid.spell.riverLance] })).sheet;
    const result = applyLevelUp(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, spellsPrepared: [uid.spell.flare] }, content, RULESET_2014);
    expect(result.errors).toEqual([]);
    // The flat list materialised into the first prepared caster's own list, then the add landed there.
    expect(result.sheet.build.spells!.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] });
    expect(result.sheet.build.spells!.prepared).toBeUndefined();
    // D41's honest warning rides the level-up result — a sheet whose first 1.6.3 write is a level-up
    // must not migrate silently. Both the answer and the persisted derived snapshot carry it.
    expect(result.warnings.some((w) => w.code === 'spell-prepared-legacy-map')).toBe(true);
    expect(result.sheet.derived.warnings.some((w) => w.code === 'spell-prepared-legacy-map')).toBe(true);
  });

  it('applyLevelUp never deletes a flat list stored beside a non-empty map', () => {
    const sheet = V(
      multiclass({
        cantrips: [],
        known: [],
        prepared: [uid.spell.flare],
        preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] },
      }),
    ).sheet;
    const result = applyLevelUp(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, spellsPrepared: [uid.spell.spark] }, content, RULESET_2014);
    expect(result.errors).toEqual([]);
    expect(result.sheet.build.spells!.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.spark] });
    // The coexisting flat list is preserved (never deleted unread); the validator's both-present
    // warning rides the result.
    expect(result.sheet.build.spells!.prepared).toEqual([uid.spell.flare]);
    expect(result.warnings.some((w) => w.code === 'spell-prepared-legacy-map')).toBe(true);
  });

  it('an empty stored map is no map: the flat list still migrates, on read and on write', () => {
    const sheet = V(
      multiclass({
        cantrips: [],
        known: [],
        prepared: [uid.spell.riverLance],
        preparedByClass: {},
      }),
    ).sheet;
    // The validator agrees: an empty map reads as no map — the flat list migrates and is counted.
    expect(sheet.derived.spellcasting.classes.find((r) => r.classUid === uid.bladeslinger)!.preparedUids).toEqual([uid.spell.riverLance]);
    const result = applyLevelUp(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, spellsPrepared: [uid.spell.flare] }, content, RULESET_2014);
    expect(result.errors).toEqual([]);
    expect(result.sheet.build.spells!.preparedByClass).toEqual({ [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] });
    expect(result.sheet.build.spells!.prepared).toBeUndefined();
  });

  // 1.6.3 (C8.4, D41): the derived display lists attribute prepared spells by OWNERSHIP — each class's
  // block renders its own preparedUids beside its cantrips/known, not the old build-wide membership
  // pooling with first-class-wins name dedup.
  const listNames = (result: ReturnType<typeof V>, heading: string): string[] =>
    (result.sheet.derived.spellcasting.lists.find((l) => l.heading === heading)?.levels ?? []).flatMap((lv) => lv.spells.map((sp) => sp.name));

  it('display lists: each class block renders its own prepared list (ownership, not pooling)', () => {
    const result = V(
      multiclass({
        cantrips: [],
        known: [],
        preparedByClass: {
          [uid.bladeslinger]: [uid.spell.riverLance],
          [uid.tidecaller]: [uid.spell.emberMark],
        },
      }),
    );
    expect(listNames(result, 'Bladeslinger')).toEqual(['River Lance']);
    expect(listNames(result, 'Tidecaller')).toEqual(['Ember Mark']);
  });

  it('display lists: an off-list prepared uid prints under its OWNER (the faerie-fire case)', () => {
    // River Lance is a Bladeslinger-only spell; the old membership grouping printed it under the
    // Bladeslinger block (or suppressed it), never under the class whose stored list carries it.
    const result = V(
      multiclass({
        cantrips: [],
        known: [],
        preparedByClass: {
          [uid.bladeslinger]: [uid.spell.flare],
          [uid.tidecaller]: [uid.spell.riverLance],
        },
      }),
    );
    expect(listNames(result, 'Bladeslinger')).toEqual(['Sudden Flare']);
    expect(listNames(result, 'Tidecaller')).toEqual(['River Lance']);
  });

  it('display lists: a spell two classes both prepared prints under BOTH (no first-class-wins)', () => {
    const result = V(
      multiclass({
        cantrips: [],
        known: [],
        preparedByClass: {
          [uid.bladeslinger]: [uid.spell.riverLance],
          [uid.tidecaller]: [uid.spell.riverLance],
        },
      }),
    );
    expect(listNames(result, 'Bladeslinger')).toContain('River Lance');
    expect(listNames(result, 'Tidecaller')).toContain('River Lance');
  });

  it('display lists: a flat list stored beside a map no longer prints (the warning rides)', () => {
    const result = V(
      baseBuild({
        spells: {
          cantrips: [],
          known: [],
          prepared: [uid.spell.gust],
          preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance] },
        },
      }),
    );
    expect(has(result, 'spell-prepared-legacy-map')).toBe(true);
    // Gust exists only as the coexisting flat list: the ownership rendering from preparedUids excludes it.
    expect(listNames(result, 'Bladeslinger')).toEqual(['River Lance']);
  });

  it('display lists: a name in both the known list and the prepared list prints once per block', () => {
    const result = V(
      baseBuild({
        spells: {
          cantrips: [],
          known: [uid.spell.riverLance],
          preparedByClass: { [uid.bladeslinger]: [uid.spell.riverLance, uid.spell.flare] },
        },
      }),
    );
    expect(listNames(result, 'Bladeslinger')).toEqual(['River Lance', 'Sudden Flare']);
  });
});

describe('the 2014 cantrip replacement (1.6.3, C8.5, D42 as amended by D45–D47)', () => {
  /** A Verselist (the surveyed D47 versatility feature at 4: trigger 'asi', alternatives cantrip+known). */
  const verselistAt = (level: number): CharacterBuild =>
    baseBuild({
      abilities: { str: 8, dex: 14, con: 15, int: 10, wis: 12, cha: 16 },
      classes: [{ classUid: uid.verselist, level }],
      spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [uid.spell.riverLance, uid.spell.flare] },
    });

  const planFor = (build: CharacterBuild, classUid: string, ruleset: Ruleset = RULESET_2014) =>
    planLevelUp(V(build, ruleset).sheet, classUid, content, ruleset);

  it('the reader marks the surveyed features: trigger, alternatives, feature level, the D46 optional flag', () => {
    const verselist = content.classes.find((c) => c.uid === uid.verselist)!;
    const longform = content.classes.find((c) => c.uid === uid.longform)!;
    const bladeslinger = content.classes.find((c) => c.uid === uid.bladeslinger)!;
    expect(readClass(verselist, content, RULESET_2014).cantripSwap).toEqual({
      trigger: 'asi',
      alternatives: ['cantrip', 'known'],
      featureName: 'Bardic Versatility',
      featureLevel: 4,
      optional: true,
    });
    expect(readClass(longform, content, RULESET_2014).cantripSwap).toEqual({
      trigger: 'longRest',
      alternatives: ['cantrip'],
      featureName: 'Cantrip Formulas',
      featureLevel: 3,
      optional: true,
    });
    expect(readClass(bladeslinger, content, RULESET_2014).cantripSwap).toBeNull();
  });

  it('the plan offers the swap at an ASI-granting level with the D46 warning and the D47 alternative', () => {
    const plan = planFor(verselistAt(3), uid.verselist); // 3 → 4: an ASI level at the feature's level
    expect(plan.spellChoice.cantripReplace).toBe(true);
    expect(plan.spellChoice.cantripReplaceKnownAlternative).toBe(true);
    expect(plan.spellChoice.cantripReplaceFeature).toBe('Bardic Versatility');
    expect(plan.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
    // D47: the same level also offers the known swap (the known count grows 6 → 7) — one choice, two options.
    expect(plan.spellChoice.knownReplace).toBe(true);
  });

  it('the plan offers nothing at a non-ASI level, below the feature, for a non-granting class, or under 2024', () => {
    expect(planFor(verselistAt(2), uid.verselist).spellChoice.cantripReplace).toBe(false); // 2 → 3: below the feature
    expect(planFor(verselistAt(4), uid.verselist).spellChoice.cantripReplace).toBe(false); // 4 → 5: not an ASI level
    expect(planFor(verselistAt(3), uid.verselist, RULESET_2024).spellChoice.cantripReplace).toBe(false); // the edition flag
    expect(planFor(leveledBuild(3), uid.bladeslinger).spellChoice.cantripReplace).toBe(false); // an ASI level, no surveyed feature
  });

  it('D47 at a no-growth ASI level: the known swap is offered on the marker, independent of growth (review-round major)', () => {
    // 7 → 8: an ASI level (ASI at 8) where the known count is flat (10 → 10) — the D39 growth path
    // alone would withhold the swap; the surveyed feature's known alternative offers it (D47).
    const plan = planFor(verselistAt(7), uid.verselist);
    expect(plan.asiChoice).toBe(true);
    expect(plan.spellChoice.known).toBe(10); // the plateau row
    expect(plan.spellChoice.knownReplace).toBe(true); // via the D47 marker, not growth
    expect(plan.spellChoice.cantripReplace).toBe(true);
    expect(plan.spellChoice.cantripReplaceKnownAlternative).toBe(true);
    // The apply gate agrees with the plan: the removal is accepted at the no-growth ASI level.
    const applied = applyLevelUp(
      V(verselistAt(7)).sheet,
      { classUid: uid.verselist, hp: { method: 'average' }, asi: [{ ability: 'cha', amount: 2 }], spellsKnownRemove: [uid.spell.riverLance], spellsKnown: [uid.spell.mistVeil] },
      content,
      RULESET_2014,
    );
    expect(applied.errors).toEqual([]);
    expect(applied.sheet.build.spells!.known).toEqual([uid.spell.flare, uid.spell.mistVeil]);
    // 8 → 9: neither an ASI level nor growth — the marker path is isolated and the swap is withheld.
    const control = planFor(verselistAt(8), uid.verselist);
    expect(control.asiChoice).toBe(false);
    expect(control.spellChoice.knownReplace).toBe(false);
    const refused = applyLevelUp(
      V(verselistAt(8)).sheet,
      { classUid: uid.verselist, hp: { method: 'average' }, spellsKnownRemove: [uid.spell.riverLance] },
      content,
      RULESET_2014,
    );
    expect(refused.errors.some((e) => e.code === 'invalid-field' && e.field === 'choices.spellsKnownRemove')).toBe(true);
  });

  it('the long-rest trigger is never a level-up offer (D45)', () => {
    const longformAt = (level: number): CharacterBuild =>
      baseBuild({
        abilities: { str: 8, dex: 14, con: 15, int: 16, wis: 10, cha: 8 },
        classes: [{ classUid: uid.longform, level }],
        spells: { cantrips: [uid.spell.gust, uid.spell.spark], known: [] },
      });
    // 3 → 4 is an ASI level above the feature's level 3 — still no level-up offer, no D46 warning.
    const plan = planFor(longformAt(3), uid.longform);
    expect(plan.spellChoice.cantripReplace).toBe(false);
    expect(plan.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(false);
  });

  it('applyLevelUp applies the swap: the count is unchanged and the D46 warning rides', () => {
    const sheet = V(verselistAt(3)).sheet;
    const result = applyLevelUp(
      sheet,
      {
        classUid: uid.verselist,
        hp: { method: 'average' },
        asi: [{ ability: 'cha', amount: 2 }],
        spellsCantripsRemove: [uid.spell.gust],
        cantrips: [uid.spell.mistVeil],
      },
      content,
      RULESET_2014,
    );
    expect(result.errors).toEqual([]);
    expect(result.sheet.build.spells!.cantrips).toEqual([uid.spell.spark, uid.spell.mistVeil]);
    expect(result.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
    expect(result.sheet.derived.warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
  });

  it('applyLevelUp warns when the removed cantrip is not in the list (D11) and refuses an unoffered removal', () => {
    const sheet = V(verselistAt(3)).sheet;
    const notInList = applyLevelUp(
      sheet,
      { classUid: uid.verselist, hp: { method: 'average' }, spellsCantripsRemove: [uid.spell.riverLance] },
      content,
      RULESET_2014,
    );
    expect(notInList.errors).toEqual([]);
    expect(notInList.sheet.build.spells!.cantrips).toEqual([uid.spell.gust, uid.spell.spark]); // nothing removed
    expect(notInList.warnings.some((w) => w.code === 'spell-cantrip-remove-not-in-list')).toBe(true);
    // A non-ASI level-up (4 → 5) refuses the removal outright.
    const refused = applyLevelUp(
      V(verselistAt(4)).sheet,
      { classUid: uid.verselist, hp: { method: 'average' }, spellsCantripsRemove: [uid.spell.gust] },
      content,
      RULESET_2014,
    );
    expect(refused.errors.some((e) => e.code === 'invalid-field' && e.field === 'choices.spellsCantripsRemove')).toBe(true);
    // Under the 2024 ruleset the same write is refused.
    const modern = applyLevelUp(
      V(verselistAt(3), RULESET_2024).sheet,
      { classUid: uid.verselist, hp: { method: 'average' }, spellsCantripsRemove: [uid.spell.gust] },
      content,
      RULESET_2024,
    );
    expect(modern.errors.some((e) => e.field === 'choices.spellsCantripsRemove')).toBe(true);
  });
});

describe('spellbook prepared membership and creation counts (1.6.2, C7.1, D36)', () => {
  /** A level-1 Scriptorium (int 12 → +1): prepared = level + mod = 2, the book holds 6, cantrips 2. */
  const scriptoriumBuild = (spells: CharacterBuild['spells']): CharacterBuild => ({
    abilityMethod: 'standard',
    baseAbilities: { str: 8, dex: 14, con: 15, int: 12, wis: 10, cha: 8 },
    speciesUid: uid.species,
    backgroundUid: uid.background,
    classes: [{ classUid: uid.scriptorium, level: 1 }],
    skills: ['insight', 'perception'],
    languages: ['common', 'giant', 'ignan'],
    spells,
  });
  const BOOK = [uid.spell.codexBolt, uid.spell.marginNote, uid.spell.gloss, uid.spell.index, uid.spell.appendix, uid.spell.colophon];

  it('creation counts: the level-1 model reads cantrips/prepared/knownFixed from the same readers the validator uses', () => {
    const result = V(scriptoriumBuild({ cantrips: [uid.spell.footnote], known: BOOK, prepared: [uid.spell.codexBolt, uid.spell.marginNote] }));
    expect(result.sheet.derived.spellcasting.classes[0]).toMatchObject({ cantrips: 2, prepared: 2, known: null, knownFixed: 6, preparedChange: 'restLong' });
  });

  it('passing: prepared from the recorded book validates with no spell warnings', () => {
    const result = V(scriptoriumBuild({ cantrips: [uid.spell.footnote], known: BOOK, prepared: [uid.spell.codexBolt, uid.spell.marginNote] }));
    expect(result.errors).toEqual([]);
    expect(codes(result).filter((c) => c.startsWith('spell'))).toEqual([]);
  });

  it('failing: a prepared spell outside the recorded book warns — warn only (D11)', () => {
    const result = V(scriptoriumBuild({ cantrips: [uid.spell.footnote], known: BOOK, prepared: [uid.spell.codexBolt, uid.spell.errata] }));
    expect(result.errors).toEqual([]);
    expect(has(result, 'spell-prepared-not-in-book')).toBe(true);
    expect(result.warnings.find((w) => w.code === 'spell-prepared-not-in-book')!.field).toBe('spells.prepared');
    expect(has(result, 'spell-not-on-list')).toBe(false); // Errata is on the class list — only the book membership fails
    expect(has(result, 'spell-prepared-over')).toBe(false); // 2 prepared = 2 granted
  });

  it('an unrecorded book stays spellbook-missing’s honest gap, not a per-spell double report', () => {
    const result = V(scriptoriumBuild({ cantrips: [uid.spell.footnote], prepared: [uid.spell.codexBolt] }));
    expect(has(result, 'spellbook-missing')).toBe(true);
    expect(has(result, 'spell-prepared-not-in-book')).toBe(false);
  });
});

describe('feats and ability score improvements (§8)', () => {
  it('passing: a level-4 ASI recorded as score picks is satisfied', () => {
    const result = V(leveledBuild(4));
    expect(has(result, 'asi-unrecorded')).toBe(false);
  });

  it('failing: an ASI level reached with no pick warns (2014), and a feat level too (2024)', () => {
    const missing2014 = V(
      leveledBuild(4, { abilityPicks: [], abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 } }),
    );
    expect(has(missing2014, 'asi-unrecorded')).toBe(true);
    const missing2024 = V(
      leveledBuild(4, { abilityPicks: [], abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 } }),
      RULESET_2024,
    );
    expect(has(missing2024, 'asi-unrecorded')).toBe(true);
    // 2024: the ASI feat with its recorded score picks satisfies the level
    const withFeat = V(
      leveledBuild(4, { feats: [{ uid: uid.featAsi, level: 4, scores: [{ ability: 'dex', amount: 2 }] }] }),
      RULESET_2024,
    );
    expect(withFeat.warnings.some((w) => w.code === 'asi-unrecorded')).toBe(false);
  });

  it('failing: the 2024 epic-boon level without an EB feat warns', () => {
    const build = (feats: CharacterBuild['feats']) =>
      V(
        baseBuild({
          abilities: { str: 13, dex: 14, con: 15, int: 18, wis: 10, cha: 10 },
          classes: [{ classUid: uid.bladeslinger, level: 19, subclassUid: uid.stormSubclass }],
          feats,
          hpMethod: Array.from({ length: 18 }, (_, i) => ({ level: i + 2, method: 'average' as const })),
        }),
        RULESET_2024,
      );
    expect(has(build(undefined), 'epic-boon-unrecorded')).toBe(true);
    expect(has(build([{ uid: uid.featStormBoon, level: 19 }]), 'epic-boon-unrecorded')).toBe(false);
  });

  it('failing: an unmet feat prerequisite warns (level and ability both checked)', () => {
    const lowLevel = V(baseBuild({ feats: [{ uid: uid.featQuickStudy, level: 1 }] }));
    expect(has(lowLevel, 'feat-prerequisite')).toBe(true); // requires level 4
    const lowScore = V(
      baseBuild({
        abilities: { str: 13, dex: 8, con: 15, int: 12, wis: 10, cha: 10 },
        feats: [{ uid: uid.featTwinStepX, level: 4 }],
      }),
    );
    expect(has(lowScore, 'feat-prerequisite')).toBe(true); // requires dex 13
  });

  it('passing: a met prerequisite validates clean (level and ability)', () => {
    const met = V(leveledBuild(4, { feats: [{ uid: uid.featQuickStudy, level: 4 }] }));
    expect(has(met, 'feat-prerequisite')).toBe(false); // requires level 4, taken at level 4
    const metAbility = V(
      leveledBuild(4, { feats: [{ uid: uid.featTwinStepX, level: 4 }] }),
    ); // dex 14 ≥ 13
    expect(has(metAbility, 'feat-prerequisite')).toBe(false);
  });

  it('failing: a non-repeatable feat taken twice warns; a repeatable one does not', () => {
    const twice = V(baseBuild({ feats: [{ uid: uid.featQuickStudy, level: 4 }, { uid: uid.featQuickStudy, level: 8 }] }));
    expect(has(twice, 'feat-repeat')).toBe(true);
    const asiTwice = V(
      baseBuild({
        feats: [{ uid: uid.featAsi, level: 4 }, { uid: uid.featAsi, level: 8 }],
      }),
      RULESET_2024,
    );
    expect(has(asiTwice, 'feat-repeat')).toBe(false);
  });

  it('failing: an origin feat taken above level 1 warns', () => {
    const late = V(baseBuild({ feats: [{ uid: uid.featRiverGrasp, level: 3 }] }), RULESET_2024);
    expect(has(late, 'origin-feat-level')).toBe(true);
    const atOne = V(baseBuild({ feats: [{ uid: uid.featRiverGrasp, level: 1 }] }), RULESET_2024);
    expect(has(atOne, 'origin-feat-level')).toBe(false);
  });
});

describe('subclass (§9)', () => {
  it('passing: the subclass chosen at its level grants the subclass features', () => {
    const result = V(leveledBuild(3));
    expect(has(result, 'subclass-missing')).toBe(false);
    expect(result.sheet.derived.features.map((f) => f.name)).toContain('Storm Arts');
    expect(result.sheet.derived.grantedSpells).toEqual([
      { name: 'river lance', from: 'subclass', kind: 'prepared' },
      { name: 'ember mark', from: 'species', kind: 'innate' },
    ]);
  });

  it('failing: level 3 reached with no subclass warns; a subclass before its level warns', () => {
    const missing = V(leveledBuild(3, { classes: [{ classUid: uid.bladeslinger, level: 3, order: 0 }] }));
    expect(has(missing, 'subclass-missing')).toBe(true);
    const early = V(baseBuild({ classes: [{ classUid: uid.bladeslinger, level: 1, subclassUid: uid.stormSubclass }] }));
    expect(has(early, 'subclass-early')).toBe(true);
  });

  it('failing: an unknown subclass uid and a subclass of another class are errors', () => {
    const unknown = V(baseBuild({ classes: [{ classUid: uid.bladeslinger, level: 1, subclassUid: 'subclass:ghost|tst|x|tst' }] }));
    expect(hasError(unknown, 'unknown-uid')).toBe(true);
    const wrongClass = V(baseBuild({ classes: [{ classUid: uid.bladeslinger, level: 3, subclassUid: uid.fordSubclass }] }));
    expect(hasError(wrongClass, 'subclass-mismatch')).toBe(true);
  });
});

describe('multiclassing (§10)', () => {
  const mcBuild = (rulesetAbilities: Record<string, number>) =>
    baseBuild({
      abilities: rulesetAbilities,
      classes: [
        { classUid: uid.bladeslinger, level: 1, order: 0 },
        { classUid: uid.riverwarden, level: 1, order: 1 },
      ],
    });

  it('failing: an unmet 2014 prerequisite (class requirements) warns; met is clean', () => {
    const unmet = V(mcBuild({ str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 }));
    expect(has(unmet, 'multiclass-prerequisite')).toBe(true);
    const met = V(mcBuild({ str: 13, dex: 14, con: 15, int: 12, wis: 13, cha: 8 }));
    expect(has(met, 'multiclass-prerequisite')).toBe(false);
  });

  it('failing: the 2024 primary-ability rule checks the new class and every current class', () => {
    // wis 10 fails Riverwarden (new class primary) under the any-of rule
    const unmet = V(mcBuild({ str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 8 }), RULESET_2024);
    expect(has(unmet, 'multiclass-prerequisite')).toBe(true);
    // wis 13 passes the new class but int 12 fails the current one (Bladeslinger primary int)
    const currentFails = V(mcBuild({ str: 13, dex: 14, con: 15, int: 12, wis: 13, cha: 8 }), RULESET_2024);
    expect(has(currentFails, 'multiclass-prerequisite')).toBe(true);
    const met = V(mcBuild({ str: 13, dex: 14, con: 15, int: 13, wis: 13, cha: 8 }), RULESET_2024);
    expect(has(met, 'multiclass-prerequisite')).toBe(false);
  });

  it('failing: two sources of Extra Attack warn (C-10: it does not stack)', () => {
    const result = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 13, wis: 14, cha: 8 },
        classes: [
          { classUid: uid.bladeslinger, level: 5, subclassUid: uid.stormSubclass, order: 0 },
          { classUid: uid.riverwarden, level: 5, subclassUid: uid.fordSubclass, order: 1 },
        ],
        hpMethod: Array.from({ length: 9 }, (_, i) => ({ level: i + 2, method: 'average' as const })),
        abilityPicks: [{ ability: 'int', amount: 2, level: 4 }],
      }),
    );
    expect(has(result, 'extra-attack-stack')).toBe(true);
    expect(result.warnings.find((w) => w.code === 'extra-attack-stack')!.message).toContain('does not stack');
  });

  it('failing: an armor item next to an unarmored-defense formula warns (C-10 / checklist 7: one AC formula)', () => {
    const build = baseBuild({
      abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 14, cha: 8 },
      classes: [{ classUid: uid.riverwarden, level: 1 }],
      equipment: [{ uid: uid.item.riverplate }],
      equipmentChoice: { kit: 'A' },
    });
    const result = V(build);
    expect(result.sheet.derived.ac).toBe(16); // item AC is derived
    expect(has(result, 'ac-formula-stack')).toBe(true);
    // without the armor the unarmored value derives; a lone formula is an honest "not checked" note
    const bare = V({ ...build, equipment: [] });
    expect(bare.sheet.derived.ac).toBe(12); // 10 + dex
    expect(has(bare, 'ac-formula-stack')).toBe(false);
    expect(has(bare, 'ac-formula')).toBe(true); // checklist 7 / Q4: the formula is not computed
  });
});

describe('equipment (§11)', () => {
  it('passing: the 2014 line picks and the gold alternative validate clean', () => {
    const lines = V(baseBuild({ equipmentChoice: { lines: { '0': 'b' } } }));
    expect(has(lines, 'equipment-line-missing')).toBe(false);
    const gold = V(baseBuild({ equipmentChoice: { lines: {}, gold: 40 } }));
    expect(gold.warnings.some((w) => w.code === 'equipment-line-missing')).toBe(false);
  });

  it('failing: a missing line, an unknown letter and gold without an alternative warn', () => {
    const missing = V(baseBuild({ equipmentChoice: {} }));
    expect(has(missing, 'equipment-line-missing')).toBe(true);
    const unknown = V(baseBuild({ equipmentChoice: { lines: { '0': 'z' } } }));
    expect(has(unknown, 'equipment-line-unknown')).toBe(true);
    const modernGold = V(
      baseBuild({
        classes: [{ classUid: uid.riverwarden, level: 1 }],
        equipment: [{ uid: uid.item.riverplate }],
        equipmentChoice: { kit: 'A', gold: 50 },
      }),
    );
    expect(has(modernGold, 'equipment-gold-unavailable')).toBe(true);
  });

  it('passing/failing: the 2024 kit choice (A validates, C does not)', () => {
    const kit = (label: string | undefined) =>
      V(baseBuild({ classes: [{ classUid: uid.riverwarden, level: 1 }], equipment: [], equipmentChoice: { kit: label } }));
    expect(has(kit('A'), 'equipment-kit-missing')).toBe(false);
    expect(has(kit(undefined), 'equipment-kit-missing')).toBe(true);
    expect(has(kit('C'), 'equipment-kit-unknown')).toBe(true);
  });

  it('failing: a special (non-item) entry warns as not-checked (C-11); an unknown item uid is an error', () => {
    const special = V(baseBuild({ equipment: [{ name: 'a coil of river reeds' }] }));
    expect(has(special, 'special-equipment')).toBe(true);
    const unknown = V(baseBuild({ equipment: [{ uid: 'item:ghost|tst' }] }));
    expect(hasError(unknown, 'unknown-uid')).toBe(true);
  });
});

describe('level-up: plan (§12)', () => {
  const sheetOf = (build: CharacterBuild): CharacterSheet => V(build).sheet;

  it('passing: a quiet level lists only the HP choice (the plan is complete at every level)', () => {
    const plan = planLevelUp(sheetOf(baseBuild()), uid.bladeslinger, content, RULESET_2014);
    expect(plan.errors).toEqual([]);
    expect(plan.level).toBe(2);
    expect(plan.classLevel).toBe(2);
    expect(plan.hitDieFaces).toBe(10);
    expect(plan.hpMethodRequired).toBe(true);
    expect(plan.features).toEqual([]);
    expect(plan.subclassChoice.required).toBe(false);
    expect(plan.asiChoice).toBe(false);
    expect(plan.spellChoice.prepared).toBe(3); // formula at level 2
    expect(plan.spellChoice.newSlots).toEqual([3]);
  });

  it('passing: level 3 requires the subclass; level 4 the ASI (2014) or a feat (2024)', () => {
    const at3 = planLevelUp(sheetOf(leveledBuild(2)), uid.bladeslinger, content, RULESET_2014);
    expect(at3.subclassChoice.required).toBe(true);
    expect(at3.subclassChoice.options.map((o) => o.uid)).toEqual([uid.stormSubclass]);
    expect(at3.features.map((f) => f.name)).toEqual(['Blade Path']);
    const at4 = planLevelUp(sheetOf(leveledBuild(3)), uid.bladeslinger, content, RULESET_2014);
    expect(at4.asiChoice).toBe(true);
    expect(at4.featChoice).toBeNull();
    const at4modern = planLevelUp(sheetOf(leveledBuild(3)), uid.bladeslinger, content, RULESET_2024);
    expect(at4modern.asiChoice).toBe(false);
    expect(at4modern.featChoice).toEqual({ required: true, categories: ['G'] });
  });

  it('passing: a pact class plans its own slot level and the level-locked timing', () => {
    const pactSheet = sheetOf(
      baseBuild({
        abilities: { str: 8, dex: 13, con: 14, int: 12, wis: 10, cha: 16 },
        classes: [{ classUid: uid.tidecaller, level: 4 }],
        hpMethod: [{ level: 2, method: 'average' }, { level: 3, method: 'average' }, { level: 4, method: 'average' }],
      }),
    );
    const plan = planLevelUp(pactSheet, uid.tidecaller, content, RULESET_2014);
    expect(plan.spellChoice.pact).toEqual({ slots: 2, slotLevel: 3 });
    expect(plan.spellChoice.timing).toBe('level');
    expect(plan.spellChoice.cantrips).toBe(3);
  });

  it('passing/failing: a multiclass entry previews the prerequisites and the proficiencies gained', () => {
    const sheet = sheetOf(baseBuild({ abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 13, cha: 8 } }));
    const plan = planLevelUp(sheet, uid.riverwarden, content, RULESET_2014);
    expect(plan.isNewClass).toBe(true);
    expect(plan.classLevel).toBe(1);
    expect(plan.multiclass).not.toBeNull();
    expect(plan.multiclass!.met).toBe(true);
    expect(plan.multiclass!.requirements).toEqual([{ ability: 'wis', score: 13 }]);
    expect(plan.multiclass!.proficienciesGained!.armor.medium).toBe(true);
    expect(plan.multiclass!.proficienciesGained!.saves).toEqual([]);
    const unmetSheet = sheetOf(baseBuild());
    const unmet = planLevelUp(unmetSheet, uid.riverwarden, content, RULESET_2014);
    expect(unmet.multiclass!.met).toBe(false);
    expect(unmet.warnings.some((w) => w.code === 'multiclass-prerequisite')).toBe(true);
  });

  it('failing: malformed plans return errors, never throws', () => {
    const unknown = planLevelUp(sheetOf(baseBuild()), 'class:ghost|tst', content, RULESET_2014);
    expect(unknown.errors.some((e) => e.code === 'unknown-uid')).toBe(true);
    const garbage = planLevelUp({} as CharacterSheet, uid.bladeslinger, content, RULESET_2014);
    expect(garbage.errors.length).toBeGreaterThan(0);
    const maxed = planLevelUp(
      sheetOf(baseBuild({ classes: [{ classUid: uid.bladeslinger, level: 20 }] })),
      uid.bladeslinger,
      content,
      RULESET_2014,
    );
    expect(maxed.errors.some((e) => e.code === 'level-cap')).toBe(true);
  });
});

const apply = (sheet: CharacterSheet, choices: Parameters<typeof applyLevelUp>[1], ruleset: Ruleset = RULESET_2014) =>
  applyLevelUp(sheet, choices, content, ruleset);

describe('level-up: apply (§12)', () => {

  it('passing: an average level-up writes the HP, the log entry and the new derived numbers', () => {
    const sheet = V(baseBuild()).sheet;
    const result = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' } });
    expect(result.errors).toEqual([]);
    expect(result.sheet.build.classes[0]!.level).toBe(2);
    expect(result.sheet.derived.hpMax).toBe(20); // 12 + (5+1+2)
    expect(result.sheet.derived.slots).toEqual([3]);
    expect(result.sheet.levelUpLog).toEqual([
      { level: 2, classUid: uid.bladeslinger, hp: 8, method: 'average', choices: { subclassUid: undefined, featUid: undefined, hpValue: undefined } },
    ]);
  });

  it('passing: a rolled level-up applies the minimum-1 rule', () => {
    const sheet = V(
      baseBuild({ abilities: { str: 13, dex: 14, con: 8, int: 12, wis: 10, cha: 10 } }),
    ).sheet;
    const result = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'roll', value: 1 } });
    expect(result.sheet.derived.hpMax).toBe(10); // (10-1) + max(1, 1-1)
    expect(result.sheet.levelUpLog[0]!.hp).toBe(1);
  });

  it('passing: a subclass level-up records the choice; the plan cannot be satisfied without it warns', () => {
    const sheet = V(leveledBuild(2)).sheet;
    const withChoice = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, subclassUid: uid.stormSubclass });
    expect(withChoice.sheet.build.classes[0]!.subclassUid).toBe(uid.stormSubclass);
    expect(withChoice.warnings.some((w) => w.code === 'subclass-missing')).toBe(false);
    const without = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' } });
    expect(without.warnings.some((w) => w.code === 'subclass-missing')).toBe(true);
  });

  it('passing: the 2014 ASI choice applies the picks; the 2024 feat choice records the feat and its scores', () => {
    const sheet3 = V(leveledBuild(3)).sheet;
    const asi = apply(sheet3, { classUid: uid.bladeslinger, hp: { method: 'average' }, asi: [{ ability: 'int', amount: 2 }] });
    expect(asi.warnings.some((w) => w.code === 'asi-unrecorded')).toBe(false);
    expect(asi.sheet.derived.abilities.int).toBe(14);
    const sheet3modern = V(leveledBuild(3), RULESET_2024).sheet;
    const feat = apply(
      sheet3modern,
      { classUid: uid.bladeslinger, hp: { method: 'average' }, feat: { uid: uid.featAsi, scores: [{ ability: 'dex', amount: 2 }] } },
      RULESET_2024,
    );
    expect(feat.sheet.build.feats![0]).toMatchObject({ uid: uid.featAsi, level: 4 });
    expect(feat.sheet.derived.abilities.dex).toBe(16);
    expect(feat.warnings.some((w) => w.code === 'asi-unrecorded')).toBe(false);
  });

  it('passing/failing: a level-locked prepared list is SET wholesale; a restLong caster refuses the set', () => {
    // The tidecaller's list changes only on level-up (C0.3 §7.2): the wizard's spell step edits it in place
    const pactSheet = V(
      baseBuild({
        abilities: { str: 8, dex: 13, con: 14, int: 12, wis: 10, cha: 16 },
        classes: [{ classUid: uid.tidecaller, level: 4 }],
        hpMethod: [{ level: 2, method: 'average' }, { level: 3, method: 'average' }, { level: 4, method: 'average' }],
        spells: { known: [], prepared: [uid.spell.gust, uid.spell.spark] },
      }),
    ).sheet;
    const plan = planLevelUp(pactSheet, uid.tidecaller, content, RULESET_2014);
    expect(plan.spellChoice.preparedSet).toBe(true);
    const set = apply(pactSheet, { classUid: uid.tidecaller, hp: { method: 'average' }, spellsPreparedSet: [uid.spell.gust] });
    expect(set.errors).toEqual([]);
    // 1.6.3 (D41): the wholesale set writes the owning class's own list; the legacy flat key is cleared
    expect(set.sheet.build.spells!.preparedByClass).toEqual({ [uid.tidecaller]: [uid.spell.gust] });
    expect(set.sheet.build.spells!.prepared).toBeUndefined();
    // The bladeslinger's list re-prepares on a long rest — the set is refused, nothing was applied
    const sheet3 = V(leveledBuild(3)).sheet;
    const refused = apply(sheet3, { classUid: uid.bladeslinger, hp: { method: 'average' }, spellsPreparedSet: [uid.spell.gust] });
    expect(refused.errors.some((e) => e.code === 'invalid-field' && e.field === 'choices.spellsPreparedSet')).toBe(true);
    expect(refused.sheet).toBe(sheet3);
  });

  it('passing: a multiclass level-up grants no max-die level for the new class', () => {
    const sheet = V(baseBuild()).sheet;
    const result = apply(sheet, { classUid: uid.riverwarden, hp: { method: 'average' } });
    expect(result.errors).toEqual([]);
    expect(result.sheet.build.classes).toHaveLength(2);
    expect(result.sheet.derived.hpMax).toBe(19); // 12 + (4+1+2): the d8 average, not 8+2
    expect(result.sheet.derived.hitDice).toBe('1d10 + 1d8');
  });

  it('passing: a legacy illegal (warn-only) sheet levels up and the report says what is wrong', () => {
    const illegal = V(baseBuild({ spells: { cantrips: [uid.spell.gust, uid.spell.spark, uid.spell.mistVeil, uid.spell.riverLance] } })).sheet;
    expect(illegal.derived.warnings.some((w) => w.code === 'cantrip-over')).toBe(true);
    const leveled = apply(illegal, { classUid: uid.bladeslinger, hp: { method: 'average' } });
    expect(leveled.errors).toEqual([]);
    expect(leveled.sheet.derived.level).toBe(2);
    expect(leveled.warnings.some((w) => w.code === 'cantrip-over')).toBe(true);
  });

  it('failing: invalid choices return errors and leave the sheet unchanged — never a throw', () => {
    const sheet = V(baseBuild()).sheet;
    const badRoll = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'roll', value: 99 } });
    expect(badRoll.errors.some((e) => e.code === 'out-of-range')).toBe(true);
    expect(badRoll.sheet).toBe(sheet);
    const noHp = apply(sheet, { classUid: uid.bladeslinger } as never);
    expect(noHp.errors.some((e) => e.code === 'invalid-field')).toBe(true);
    const unknownClass = apply(sheet, { classUid: 'class:ghost|tst', hp: { method: 'average' } });
    expect(unknownClass.errors.some((e) => e.code === 'unknown-uid')).toBe(true);
    expect(() => apply(sheet, null as never)).not.toThrow();
    expect(() => apply(null as never, { classUid: uid.bladeslinger, hp: { method: 'average' } })).not.toThrow();
  });
});

describe('display fields (the canonical view the PDF renderer (C5.2) and the sheet UI read)', () => {
  it('passing: a caster build carries the identity names, class display, attack line and the named spell lists', () => {
    const result = V(baseBuild());
    expect(result.errors).toEqual([]);
    const d = result.sheet.derived;
    // The identity boxes: species/background/class resolved from the build's uids through the content.
    expect(d.speciesName).toBe('Emberkin');
    expect(d.backgroundName).toBe('Ferryhand');
    expect(d.classDisplays).toEqual([{ name: 'Bladeslinger', subclass: '' }]); // ID-2: 'Bladeslinger 1'
    expect(d.hitDice).toBe('1d10');
    expect(d.passives).toEqual({ perception: 12, investigation: 11, insight: 12 }); // perception granted, insight chosen, investigation untrained
    expect(d.armorProficiencies).toEqual(['Light armour']);
    expect(d.weaponProficiencies).toEqual(['Simple weapons']);
    expect(d.speciesTraits.length).toBeGreaterThan(0); // the species's trait names
    expect(d.originFeat).toBeNull(); // no origin feat on the 2014 baseline
    expect(d.backgroundAbilityIncreases).toBeNull(); // 2014 backgrounds grant no ability scores
    expect(d.byHand).toEqual([]); // no by-hand entries and no unarmored-defense formula
    // The attack line of the equipment's weapon choice: finesse uses Dex (+2), simple is granted (PB 2).
    expect(d.attacks).toEqual([{ name: 'Shortblade', bonus: '+4', damage: '1d6+2', notes: 'finesse' }]);
    expect(d.equipment).toEqual([{ uid: uid.item.shortblade, name: 'Shortblade' }]); // the name resolved from the uid
    // The spellcasting block: per-class stat boxes as printed, the named lists grouped by level.
    expect(d.spellcasting.classes[0]).toMatchObject({ name: 'Bladeslinger', ability: 'int', abilityMod: '+1', saveDC: '11', attackBonus: '+3' });
    expect(d.spellcasting.multiclass).toBe(false);
    expect(d.spellcasting.pact).toBeNull();
    expect(d.spellcasting.lists[0]).toEqual({
      heading: 'Bladeslinger',
      changeTiming: 're-prepare after a long rest',
      levels: [
        { label: 'Cantrips', spells: [{ name: 'Gust' }, { name: 'Spark' }] },
        { label: '1st', spells: [{ name: 'River Lance' }, { name: 'Sudden Flare' }] },
      ],
    });
    // The species's always-provided spell forms its own block (the GRANTED SPELLS origin line).
    expect(d.spellcasting.lists.some((l) => l.heading === 'Granted spells' && l.levels.some((g) => g.spells.some((s) => s.name === 'Ember Mark')))).toBe(true);
  });

  it('passing: a subclassed build prints the subclass in the class display, and a formula AC is by-hand', () => {
    const result = V(baseBuild({ abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 10, cha: 10 }, classes: [{ classUid: uid.tidecaller, level: 3, subclassUid: uid.depthsSubclass }] }));
    expect(result.errors).toEqual([]);
    expect(result.sheet.derived.classDisplays).toEqual([{ name: 'Tidecaller', subclass: 'Depths' }]); // 'Tidecaller 3 (Depths)'
    expect(result.sheet.derived.saveProficiency).toMatchObject({ dex: false });
  });
});

describe('derived vs chosen (§13)', () => {
  it('passing: the final scores the build records win; the derived numbers are always recomputed', () => {
    const result = V(
      baseBuild({
        baseAbilities: stdBase,
        abilities: { str: 20, dex: 14, con: 15, int: 12, wis: 10, cha: 10 },
      }),
    );
    expect(result.sheet.derived.abilities.str).toBe(20);
    expect(result.sheet.derived.saves.str).toBe(5);
    // the same build re-validated gives the same numbers (nothing typed is trusted)
    expect(V(result.sheet.build).sheet.derived).toEqual(result.sheet.derived);
  });

  it('failing: numbers the input does not determine are honest gaps, never guesses', () => {
    const result = V(baseBuild({ abilities: {} }));
    expect(result.sheet.derived.abilities).toEqual({});
    expect(result.sheet.derived.hpMax).toBeNull();
    expect(has(result, 'ability-score-missing')).toBe(true);
  });
});

describe('totality and markers (§14.3, C1.3 acceptance)', () => {
  it('garbage builds return errors and an empty derivation, never a throw', () => {
    for (const garbage of [null, undefined, 5, 'x', {}, { classes: 'nope' }, { classes: [null, 5, { classUid: 7 }] }]) {
      const build = garbage as unknown as CharacterBuild;
      expect(() => validateBuild(build, RULESET_2014, content)).not.toThrow();
      const result = validateBuild(build, RULESET_2014, content);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.sheet.derived).toBeTruthy();
      expect(Array.isArray(result.warnings)).toBe(true);
    }
  });

  it('carries the readers tier B/C markers onto the sheet (C-4, C-5, C-6, C-11)', () => {
    const result = V(baseBuild());
    const set = new Set(codes(result));
    expect(set.has('feature-internal')).toBe(true); // C-4
    expect(set.has('species-trait')).toBe(true); // C-5
    expect(set.has('background-feature')).toBe(true); // C-6
    const special = V(baseBuild({ equipment: [{ name: 'a coil of river reeds' }] }));
    expect(has(special, 'special-equipment')).toBe(true); // C-11
  });

  it('the warnings on the derived snapshot are exactly the returned warnings', () => {
    const result = V(baseBuild());
    expect(result.sheet.derived.warnings).toEqual(result.warnings);
  });

  it('build by-hand entries stay visible on the sheet', () => {
    const result = V(baseBuild({ byHand: [{ key: 'favored terrain', note: 'pick one' }] }));
    expect(has(result, 'by-hand')).toBe(true);
  });
});

describe('QA pass 1: character levels, grants and shapes', () => {
  // Blocker 1: a class's ASI lands at its CHARACTER level (Riverwarden 1 first, Bladeslinger 4:
  // class level 4 is character level 5), and picks are recorded at character level.
  const mcAsiBuild = (picks: { ability: string; amount: number; level?: number }[]) =>
    baseBuild({
      abilities: { str: 13, dex: 14, con: 15, int: 13, wis: 13, cha: 8 },
      abilityPicks: picks,
      classes: [
        { classUid: uid.riverwarden, level: 1, order: 0 },
        { classUid: uid.bladeslinger, level: 4, subclassUid: uid.stormSubclass, order: 1 },
      ],
      hpMethod: [
        { level: 2, method: 'average' },
        { level: 3, method: 'average' },
        { level: 4, method: 'average' },
        { level: 5, method: 'average' },
      ],
      equipment: [],
      equipmentChoice: { kit: 'A' },
    });

  it('passing: a multiclass ASI recorded at its character level satisfies the class level', () => {
    const result = V(mcAsiBuild([{ ability: 'int', amount: 2, level: 5 }]));
    expect(result.errors).toEqual([]);
    expect(has(result, 'asi-unrecorded')).toBe(false);
    expect(has(result, 'asi-shape')).toBe(false);
  });

  it('failing: the ASI is missing warns at the character level, and a class-level pick does not satisfy it', () => {
    const missing = V(mcAsiBuild([]));
    expect(has(missing, 'asi-unrecorded')).toBe(true);
    expect(missing.warnings.find((w) => w.code === 'asi-unrecorded')!.message).toContain('character level 5');
    // the old bug: a pick keyed at class level 4 satisfied the check; it must not
    const wrongKey = V(mcAsiBuild([{ ability: 'int', amount: 2, level: 4 }]));
    expect(has(wrongKey, 'asi-unrecorded')).toBe(true);
  });

  // Blocker 2: the 2024 background's ability increases are a recorded player choice.
  const bgAbilityBuild = (picks: { ability: string; amount: number }[]) =>
    baseBuild({
      backgroundUid: uid.backgroundX,
      abilityPicks: picks,
      feats: [{ uid: uid.featRiverGrasp, level: 1 }],
    });

  it('passing: the background increases land where the player placed them', () => {
    const result = V(bgAbilityBuild([{ ability: 'str', amount: 2 }, { ability: 'wis', amount: 1 }]), RULESET_2024);
    expect(result.warnings.some((w) => w.code.startsWith('background-ability'))).toBe(false);
    expect(result.sheet.derived.abilities.str).toBe(15);
  });

  it('failing: unrecorded background increases warn, and a wrong shape warns', () => {
    const missing = V(bgAbilityBuild([]), RULESET_2024);
    expect(has(missing, 'background-ability-missing')).toBe(true);
    const wrongShape = V(bgAbilityBuild([{ ability: 'str', amount: 2 }, { ability: 'wis', amount: 2 }]), RULESET_2024);
    expect(has(wrongShape, 'background-ability-shape')).toBe(true);
    // the check is the 2024 feature; the 2014 ruleset does not validate background increases
    expect(has(V(bgAbilityBuild([]), RULESET_2014), 'background-ability-missing')).toBe(false);
  });

  // Should-fix 3: a feat recorded where no feat is granted is not silently accepted.
  it('failing/passing: a feat at a level that grants no feat warns, in both rulesets', () => {
    const unexpected2014 = V(leveledBuild(4, { feats: [{ uid: uid.featQuickStudy, level: 3 }] }));
    expect(has(unexpected2014, 'feat-unexpected-level')).toBe(true);
    const expected2014 = V(leveledBuild(4, { feats: [{ uid: uid.featQuickStudy, level: 4 }] }));
    expect(has(expected2014, 'feat-unexpected-level')).toBe(false);
    const unexpected2024 = V(leveledBuild(4, { feats: [{ uid: uid.featAsi, level: 3 }] }), RULESET_2024);
    expect(has(unexpected2024, 'feat-unexpected-level')).toBe(true);
    const expected2024 = V(leveledBuild(4, { feats: [{ uid: uid.featAsi, level: 4 }] }), RULESET_2024);
    expect(has(expected2024, 'feat-unexpected-level')).toBe(false);
  });

  // Should-fix 4: fighting style, invocations and the pact are checked against their offers.
  it('failing: a fighting style no gained feature offers warns', () => {
    const styled = V(
      baseBuild({
        spells: {
          cantrips: [uid.spell.gust, uid.spell.spark],
          known: [],
          prepared: [uid.spell.riverLance, uid.spell.flare],
          fightingStyle: 'tempest cut',
        },
      }),
    );
    expect(has(styled, 'fighting-style-unoffered')).toBe(true);
  });

  it('failing/passing: invocations beyond the pact table warn; a pact no feature offers warns', () => {
    const pactBuild = (spells: Record<string, unknown>) =>
      baseBuild({
        abilities: { str: 8, dex: 13, con: 14, int: 12, wis: 10, cha: 16 },
        classes: [{ classUid: uid.tidecaller, level: 1 }],
        spells: { known: [], prepared: [], cantrips: [], ...spells },
      });
    const over = V(pactBuild({ invocations: Array.from({ length: 9 }, (_, i) => `optionalfeature:deep whisper ${i}|tst`) }));
    expect(has(over, 'invocation-over')).toBe(true); // the pact table grants 1 at level 1
    expect(has(V(pactBuild({ invocations: ['optionalfeature:deep whisper|tst'] })), 'invocation-over')).toBe(false);
    expect(has(V(pactBuild({ pact: 'pact of the depths' })), 'pact-unoffered')).toBe(true);
  });

  // Should-fix 5: tool allowance counts the species and the multiclass gains too.
  it('failing: tools beyond the grants warn; the multiclass gains widen the allowance', () => {
    const over = V(baseBuild({ tools: ['chisel', 'hammer', 'awl', 'drill'] }));
    expect(has(over, 'tool-over')).toBe(true); // class 1 + background 1 + species 1
    const mc = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 13, wis: 13, cha: 8 },
        classes: [
          { classUid: uid.bladeslinger, level: 1, order: 0 },
          { classUid: uid.emberwright, level: 1, order: 1 },
        ],
        tools: ['lyre', 'chisel'],
      }),
    );
    // without the multiclass tool gains 'lyre' would find no instrument pool and warn
    expect(has(mc, 'tool-over')).toBe(false);
  });

  // Should-fix 7: missing-choice detection is symmetric (offered pools must be filled).
  it('failing: unchosen skill and language grants warn', () => {
    const fewSkills = V(baseBuild({ skills: ['acrobatics'] }));
    expect(has(fewSkills, 'skill-choices-missing')).toBe(true);
    const fewLanguages = V(baseBuild({ languages: ['common'] }));
    expect(has(fewLanguages, 'language-choices-missing')).toBe(true);
  });

  // Should-fix 8: the prepared advice follows the affected casters' own change timing.
  it('failing: a restLong caster under the 2024 ruleset is told to re-prepare on a long rest', () => {
    const result = V(
      baseBuild({
        abilities: { str: 13, dex: 14, con: 15, int: 12, wis: 14, cha: 8 },
        classes: [{ classUid: uid.riverwarden, level: 1 }],
        equipment: [],
        equipmentChoice: { kit: 'A' },
        spells: { known: [], prepared: [], cantrips: [] },
      }),
      RULESET_2024,
    );
    const warning = result.warnings.find((w) => w.code === 'spell-prepared-missing');
    expect(warning).toBeTruthy();
    expect(warning!.message).toContain('long rest'); // not "only on level-up": the class data says restLong
  });

  // Should-fix 9: ASI pick shapes — the 2014 +2/+1+1 shape and the feat's own budget.
  it('failing/passing: the 2014 ASI shape is +2 or +1 and +1', () => {
    const good11 = V(
      leveledBuild(4, {
        abilityPicks: [
          { ability: 'str', amount: 1, level: 4 },
          { ability: 'dex', amount: 1, level: 4 },
        ],
        abilities: { str: 14, dex: 15, con: 15, int: 12, wis: 10, cha: 10 },
      }),
    );
    expect(has(good11, 'asi-shape')).toBe(false);
    const bad = V(
      leveledBuild(4, {
        abilityPicks: [
          { ability: 'str', amount: 2, level: 4 },
          { ability: 'dex', amount: 1, level: 4 },
        ],
        abilities: { str: 15, dex: 15, con: 15, int: 12, wis: 10, cha: 10 },
      }),
    );
    expect(has(bad, 'asi-shape')).toBe(true);
    expect(has(V(leveledBuild(4)), 'asi-shape')).toBe(false); // a single +2
  });

  it("failing: score picks beyond a feat's own budget warn (three +2 from one ASI)", () => {
    const result = V(
      leveledBuild(4, {
        feats: [{ uid: uid.featAsi, level: 4, scores: [{ ability: 'dex', amount: 2 }, { ability: 'con', amount: 2 }] }],
      }),
      RULESET_2024,
    );
    expect(has(result, 'asi-shape')).toBe(true); // the ASI feat's budget is 2 points
  });

  // Should-fix 10: a level-up never overwrites a stored subclass.
  it('failing: a level-up cannot change an already-chosen subclass', () => {
    const sheet = V(leveledBuild(3)).sheet; // the Storm subclass at character level 3
    const change = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, subclassUid: 'subclass:bladeslinger|tst|gale|tst' });
    expect(change.errors.some((e) => e.code === 'subclass-already-chosen')).toBe(true);
    expect(change.sheet).toBe(sheet); // nothing applied
    const same = apply(sheet, { classUid: uid.bladeslinger, hp: { method: 'average' }, subclassUid: uid.stormSubclass });
    expect(same.errors).toEqual([]); // re-confirming the stored subclass is fine
  });

  // Should-fix 11: the stored scores win, but a divergence from base + grants + picks warns.
  it('passing/failing: stored abilities that disagree with base + grants + picks warn (stored wins)', () => {
    expect(has(V(leveledBuild(4)), 'abilities-inconsistent')).toBe(false); // the fixture records them consistently
    const diverged = V(leveledBuild(4, { abilities: { str: 13, dex: 14, con: 15, int: 14, wis: 10, cha: 8 } }));
    expect(has(diverged, 'abilities-inconsistent')).toBe(true);
    expect(diverged.sheet.derived.abilities.cha).toBe(8); // the stored score wins
  });

  // Coverage-map notes: a third caster's rounding, and the species origin-feat check.
  it("passing: a third caster's levels round down in both rulesets on the combined table", () => {
    const third = baseBuild({
      abilities: { str: 13, dex: 14, con: 15, int: 13, wis: 13, cha: 8 },
      classes: [
        { classUid: uid.bladeslinger, level: 6, subclassUid: uid.stormSubclass, order: 0 },
        { classUid: uid.emberwright, level: 7, order: 1 },
      ],
      hpMethod: Array.from({ length: 12 }, (_, i) => ({ level: i + 2, method: 'average' as const })),
      abilityPicks: [{ ability: 'int', amount: 2, level: 4 }],
    });
    expect(V(third).sheet.derived.slots).toEqual([4, 3, 3, 2]); // caster level 6 + floor(7/3) = 8
    expect(V(third, RULESET_2024).sheet.derived.slots).toEqual([4, 3, 3, 2]); // thirds round down in both
  });

  it('passing/failing: a species that offers an origin feat expects it on the build', () => {
    const kin = baseBuild({ speciesUid: uid.kindlekin });
    const without = V(kin, RULESET_2024);
    expect(without.warnings.some((w) => w.code === 'creation-step-missing' && w.field === 'feats')).toBe(true);
    const withFeat = V(baseBuild({ speciesUid: uid.kindlekin, feats: [{ uid: uid.featRiverGrasp, level: 1 }] }), RULESET_2024);
    expect(withFeat.warnings.some((w) => w.code === 'creation-step-missing' && w.field === 'feats')).toBe(false);
  });
});
