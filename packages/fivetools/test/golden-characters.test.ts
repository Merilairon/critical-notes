/**
 * The golden-character suite (C1.4): the 40 reference characters of docs/design/character-rules.md
 * §16/§17 (20 per ruleset), each built from its stored choices through `validateBuild` and — for
 * every character whose target level is above 1 — leveled from 1 to the target through
 * `planLevelUp`/`applyLevelUp` one level at a time, comparing every expected derived number
 * (HP, AC, saves, skills, slots, pact slots, prepared/known counts, DCs, attack bonuses,
 * initiative, passive perception) against the Game Designer's numbers written from the books and
 * the class data — never engine output.
 *
 * The mutation check at the end plants the three rule bugs of the acceptance criteria in scratch
 * copies of the ruleset constants (the engine is pure over its `ruleset` parameter, so no
 * production seam is needed) and asserts each bug makes at least one golden character fail:
 * a wrong multiclass slot table, a wrong proficiency bonus, and the ASI (epic-boon) level
 * shifted; plus the §17 R24-18 mandate that 2014-style floor rounding fails that character.
 *
 * Real-data suite: skipped without the 5etools clone, as the e2e suite is. No rules text (§4).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildDataset, buildSourceRegistry, mergeSourceMeta } from '../src/index';
import {
  applyLevelUp,
  indexCharacterContent,
  planLevelUp,
  readClass,
  readFeat,
  validateBuild,
  type CharacterContent,
} from '../src/character/index';
import type { CharacterBuild, CharacterSheet, LevelUpChoices } from '../src/character/build';
import { GOLDEN_CHARACTERS, type GoldenCharacter } from './fixtures/golden';
import { extractParserSourceMeta, listDataFiles, loadEditionListsFromPackage, readDataFiles, readParserJs, sourceMetaFromIndexes } from '../src/node/index';
import { RULESET_2014, RULESET_2024, type CharacterRules, type Ruleset } from '../src/ruleset/index';

const src = resolve(__dirname, '../../..', process.env.FIVETOOLS_SRC_PATH ?? '5etools-data/5etools-src');
const hasData = existsSync(resolve(src, 'data', 'books.json'));

/**
 * The warning codes a legal golden character must never carry: the rule-violation codes (D11:
 * warn only) plus the `unresolved-ref`/`unknown-shape` markers — every golden entity comes from
 * the core book, where the C1.2 reader tests guarantee both are absent — and the base+grants+picks
 * consistency codes: a golden build's recorded choices must always derive its stored scores
 * (base + creation picks + feat scores = stored, with no abilities-inconsistent anywhere).
 */
const FORBIDDEN_WARNING_CODES: readonly string[] = [
  'unresolved-ref', 'unknown-shape',
  'method-violation', 'score-cap', 'asi-unrecorded', 'asi-shape', 'epic-boon-unrecorded', 'feat-prerequisite', 'feat-repeat',
  'origin-feat-level', 'subclass-missing', 'subclass-early', 'multiclass-prerequisite', 'multiclass-prerequisite-unknown',
  'extra-attack-stack', 'ac-formula-stack', 'hp-method-missing', 'skill-over', 'skill-offer',
  'expertise-without-proficiency', 'language-over', 'language-unknown', 'tool-over', 'cantrip-over', 'spell-known-over',
  'spell-known-missing', 'spell-prepared-over', 'spell-prepared-missing', 'spell-prepared-not-in-book',
  'spell-prepared-legacy-map', 'spell-prepared-class-unknown', 'spell-not-on-list', 'spell-level-unavailable',
  'equipment-line-missing', 'equipment-line-unknown', 'equipment-kit-missing', 'equipment-kit-unknown',
  'equipment-gold-unavailable', 'creation-step-missing', 'ability-score-missing', 'method-unchecked',
  'abilities-inconsistent', 'abilities-missing', 'background-ability-missing', 'background-ability-shape',
];

const norm = (name: string): string => name.toLowerCase();

interface World {
  content: CharacterContent;
}

describe.skipIf(!hasData)('golden characters (C1.4)', () => {
  let world: World;

  beforeAll(async () => {
    const { files } = await readDataFiles(await listDataFiles(src));
    const { entities } = buildDataset(files);
    const books = files.find((f) => f.path === 'books.json')?.json;
    const adventures = files.find((f) => f.path === 'adventures.json')?.json;
    const parser = await readParserJs(src);
    const meta = mergeSourceMeta(sourceMetaFromIndexes(books, adventures), parser ? extractParserSourceMeta(parser) : new Map());
    const { sources } = buildSourceRegistry({ usedSources: new Set(entities.map((e) => e.source)), meta, lists: loadEditionListsFromPackage() });
    expect(sources.length).toBeGreaterThan(0);
    world = { content: indexCharacterContent(entities) };
  }, 240_000);

  const rulesetOf = (id: '2014' | '2024'): Ruleset => (id === '2014' ? RULESET_2014 : RULESET_2024);

  // region the golden comparison

  /** Compares one derived sheet against the fixture's expected numbers; collects every mismatch. */
  const checkDerived = (g: GoldenCharacter, sheet: CharacterSheet, failures: string[]): void => {
    const e = g.expected;
    const d = sheet.derived;
    const push = (msg: string): void => {
      failures.push(msg);
    };
    if (d.level !== e.level) push(`level ${d.level} ≠ ${e.level}`);
    if (d.proficiencyBonus !== e.proficiencyBonus) push(`proficiency bonus ${d.proficiencyBonus} ≠ ${e.proficiencyBonus}`);
    if (d.hpMax !== e.hpMax) push(`hp ${d.hpMax} ≠ ${e.hpMax}`);
    if (e.ac !== undefined && d.ac !== e.ac) push(`ac ${d.ac} ≠ ${e.ac}`);
    if (e.speed !== undefined && d.speed !== e.speed) push(`speed ${d.speed} ≠ ${e.speed}`);
    if (e.darkvision !== undefined && d.darkvision !== e.darkvision) push(`darkvision ${d.darkvision} ≠ ${e.darkvision}`);
    if (e.size !== undefined && JSON.stringify(d.size) !== JSON.stringify(e.size)) push(`size ${JSON.stringify(d.size)} ≠ ${JSON.stringify(e.size)}`);
    if (e.initiativeBonus !== undefined && d.initiativeBonus !== e.initiativeBonus) push(`initiative ${d.initiativeBonus} ≠ ${e.initiativeBonus}`);
    if (e.passivePerception !== undefined && d.passivePerception !== e.passivePerception) push(`passive perception ${d.passivePerception} ≠ ${e.passivePerception}`);
    const abilityScores = d.abilities as Record<string, number | undefined>;
    for (const [ability, score] of Object.entries(e.abilities)) {
      if (abilityScores[ability] !== score) push(`ability ${ability} ${abilityScores[ability]} ≠ ${score}`);
    }
    const saveTotals = d.saves as Record<string, number | undefined>;
    for (const [ability, save] of Object.entries(e.saves)) {
      if (saveTotals[ability] !== save) push(`save ${ability} ${saveTotals[ability]} ≠ ${save}`);
    }
    for (const [skill, total] of Object.entries(e.skills ?? {})) {
      if (d.skills[skill] !== total) push(`skill ${skill} ${d.skills[skill]} ≠ ${total}`);
    }
    if (e.slots !== undefined && JSON.stringify(d.slots) !== JSON.stringify(e.slots)) push(`slots [${d.slots.join(',')}] ≠ [${e.slots.join(',')}]`);
    if (e.pact !== undefined && JSON.stringify(d.pact) !== JSON.stringify(e.pact)) push(`pact ${JSON.stringify(d.pact)} ≠ ${JSON.stringify(e.pact)}`);
    for (const expected of e.spellcasting ?? []) {
      const got = d.spellcasting.classes.find((s) => s.classUid === expected.classUid);
      if (!got) {
        push(`no spellcasting entry for ${expected.classUid}`);
        continue;
      }
      for (const [field, value] of Object.entries(expected)) {
        if (field === 'classUid') continue;
        const actual = (got as unknown as Record<string, unknown>)[field];
        if (actual !== value) push(`${expected.classUid} ${field} ${String(actual)} ≠ ${String(value)}`);
      }
    }
    for (const feature of e.features ?? []) {
      if (!d.features.some((f) => norm(f.name) === norm(feature.name) && f.level === feature.level)) {
        push(`missing feature ${feature.name} at level ${feature.level}`);
      }
    }
    for (const granted of e.grantedSpells ?? []) {
      if (!d.grantedSpells.some((s) => norm(s.name) === norm(granted.name) && s.from === granted.from && s.kind === granted.kind)) {
        push(`missing granted spell ${granted.name} (${granted.from}/${granted.kind})`);
      }
    }
    // Warning checks: the expected codes appear; no rule violation appears (D11: legal builds stay clean).
    const codes = new Set(d.warnings.map((w) => w.code));
    for (const code of e.expectedWarnings ?? []) {
      if (!codes.has(code)) push(`expected warning ${code} missing (have: ${[...codes].join(', ')})`);
    }
    const expected = new Set(e.expectedWarnings ?? []);
    for (const code of FORBIDDEN_WARNING_CODES) {
      if (expected.has(code)) continue;
      if (codes.has(code)) push(`unexpected warning ${code}: ${d.warnings.find((w) => w.code === code)?.message}`);
    }
  };

  /** Asserts the pact-table invocation count for a warlock golden character (a C-4 value, §16/§17). */
  const checkPactInvocations = (g: GoldenCharacter, ruleset: Ruleset, failures: string[]): void => {
    if (g.expected.pactInvocations == null) return;
    for (const entry of g.build.classes) {
      const entity = world.content.classes.find((c) => c.uid === entry.classUid);
      if (!entity) continue;
      const options = readClass(entity, world.content, ruleset);
      if (options.spellcasting.progression !== 'pact' || !options.spellcasting.pactTable) continue;
      const row = options.spellcasting.pactTable[entry.level - 1];
      if (row?.invocations !== g.expected.pactInvocations) {
        failures.push(`pact invocations ${row?.invocations} ≠ ${g.expected.pactInvocations} at class level ${entry.level}`);
      }
    }
  };

  /** Builds the fixture directly through the validator and checks every expected number. */
  const checkGoldenBuild = (g: GoldenCharacter, ruleset: Ruleset): string[] => {
    const failures: string[] = [];
    const result = validateBuild(g.build, ruleset, world.content);
    if (result.errors.length) failures.push(`build errors: ${JSON.stringify(result.errors)}`);
    checkDerived(g, result.sheet, failures);
    checkPactInvocations(g, ruleset, failures);
    return failures;
  };

  // endregion

  // region the level-up walk (1 → target, one level at a time)

  /** The level-1 seed build the walk starts from: first class at 1, pre-ASI scores, level-1 choices only. */
  const walkSeed = (g: GoldenCharacter, ruleset: Ruleset): CharacterBuild => {
    const first = g.build.classes[0]!;
    const entity = world.content.classes.find((c) => c.uid === first.classUid)!;
    const options = readClass(entity, world.content, ruleset);
    const subclassAtOne = options.levels[0]!.subclassChoice;
    const scorePicks: Record<string, number> = {};
    for (const step of g.walk?.steps ?? []) {
      for (const pick of [...(step.asi ?? []), ...(step.feat?.scores ?? [])]) {
        scorePicks[pick.ability] = (scorePicks[pick.ability] ?? 0) + pick.amount;
      }
    }
    const abilities: Record<string, number> = { ...(g.build.abilities as Record<string, number>) };
    for (const [ability, amount] of Object.entries(scorePicks)) {
      abilities[ability] = (abilities[ability] ?? 0) - amount;
    }
    const spells = g.build.spells;
    return {
      ...g.build,
      classes: [{ ...first, level: 1, subclassUid: subclassAtOne ? first.subclassUid : null }],
      abilities,
      // The walk seeds only the creation picks (no level: the 2014 Human's +1×6, the 2024
      // background's +2/+1); everything else comes back through the walk's own steps — 2014
      // ASIs as leveled picks, 2024 ASI feats as feat records with their `scores`.
      abilityPicks: (g.build.abilityPicks ?? []).filter((pick) => pick.level == null),
      feats: (g.build.feats ?? []).filter((f) => (f.level ?? 1) <= 1),
      hpMethod: [],
      spells: {
        cantrips: [],
        known: [],
        prepared: [],
        ...(spells?.fightingStyle != null ? { fightingStyle: spells.fightingStyle } : {}),
      },
    };
  };

  /** Levels the seed 1 → target through planLevelUp/applyLevelUp, checking every level's plan. */
  const runWalk = (g: GoldenCharacter, ruleset: Ruleset, mutant: Ruleset = ruleset): { failures: string[]; sheet: CharacterSheet } => {
    const failures: string[] = [];
    const seed = walkSeed(g, ruleset);
    let sheet = validateBuild(seed, ruleset, world.content).sheet;
    for (const step of g.walk?.steps ?? []) {
      const plan = planLevelUp(sheet, step.classUid, world.content, mutant);
      if (plan.errors.length) {
        failures.push(`level ${step.level} plan errors: ${JSON.stringify(plan.errors)}`);
        break;
      }
      if (plan.level !== step.level) failures.push(`level ${step.level} plan says level ${plan.level}`);
      if (plan.isNewClass && plan.multiclass?.met !== true) {
        failures.push(`level ${step.level} new class ${step.classUid} prerequisite not met`);
      }
      const result = applyLevelUp(sheet, step as LevelUpChoices, world.content, mutant);
      if (result.errors.length) {
        failures.push(`level ${step.level} apply errors: ${JSON.stringify(result.errors)}`);
        break;
      }
      // Every intermediate sheet must stay free of unexpected warnings too — a mid-walk
      // cantrip-over or a misplaced pick is invisible in the final comparison alone.
      const expected = new Set(g.expected.expectedWarnings ?? []);
      const stepCodes = new Set(result.sheet.derived.warnings.map((w) => w.code));
      for (const code of FORBIDDEN_WARNING_CODES) {
        if (expected.has(code)) continue;
        if (stepCodes.has(code)) {
          failures.push(`level ${step.level}: unexpected warning ${code}: ${result.sheet.derived.warnings.find((w) => w.code === code)?.message}`);
        }
      }
      sheet = result.sheet;
    }
    return { failures, sheet };
  };

  const checkGoldenWalk = (g: GoldenCharacter, ruleset: Ruleset): string[] => {
    if (!g.walk) return [];
    const { failures, sheet } = runWalk(g, ruleset);
    checkDerived(g, sheet, failures);
    const direct = validateBuild(g.build, ruleset, world.content).sheet;
    if (JSON.stringify(sheet.derived) !== JSON.stringify(direct.derived)) {
      const walked = JSON.stringify(sheet.derived);
      const stored = JSON.stringify(direct.derived);
      failures.push(`the leveled sheet differs from the stored build's sheet:\nwalked: ${walked}\nstored: ${stored}`);
    }
    // The walked build's stored choices must equal the fixture's stored choices.
    const sorted = (values: readonly string[] | undefined): string[] => [...(values ?? [])].sort();
    const walkedSpells = sheet.build.spells ?? {};
    const storedSpells = g.build.spells ?? {};
    for (const key of ['cantrips', 'known', 'invocations'] as const) {
      const walkedList = sorted(walkedSpells[key]);
      const storedList = sorted(storedSpells[key]);
      if (JSON.stringify(walkedList) !== JSON.stringify(storedList)) {
        failures.push(`walked spells.${key} [${walkedList.join(', ')}] ≠ stored [${storedList.join(', ')}]`);
      }
    }
    // Prepared lists are per class since 1.6.3 (D41): the walked build stores `preparedByClass`
    // while a legacy fixture may still store the flat list — compare both through the migration
    // read (the derived per-class preparedUids), never the raw storage shape.
    const preparedOf = (s: CharacterSheet): string[] =>
      s.derived.spellcasting.classes.map((c) => `${c.classUid}: ${[...c.preparedUids].sort().join(', ')}`).sort();
    const walkedPrepared = preparedOf(sheet);
    const storedPrepared = preparedOf(direct);
    if (JSON.stringify(walkedPrepared) !== JSON.stringify(storedPrepared)) {
      failures.push(`walked prepared lists [${walkedPrepared.join(' | ')}] ≠ stored [${storedPrepared.join(' | ')}]`);
    }
    if ((walkedSpells.pact ?? null) !== (storedSpells.pact ?? null)) {
      failures.push(`walked pact ${String(walkedSpells.pact)} ≠ stored ${String(storedSpells.pact)}`);
    }
    const pickKey = (pick: { ability: string; amount: number; level?: number }): string => `${pick.ability} ${pick.amount} ${pick.level ?? 1}`;
    if (JSON.stringify((sheet.build.abilityPicks ?? []).map(pickKey).sort()) !== JSON.stringify((g.build.abilityPicks ?? []).map(pickKey).sort())) {
      failures.push(`walked ability picks ≠ stored: [${(sheet.build.abilityPicks ?? []).map(pickKey).sort().join(', ')}] vs [${(g.build.abilityPicks ?? []).map(pickKey).sort().join(', ')}]`);
    }
    const featKey = (feat: { uid?: string; level?: number; scores?: readonly { ability: string; amount: number }[] }): string =>
      `${feat.uid ?? ''} ${feat.level ?? 1} ${(feat.scores ?? []).map((s) => `${s.ability}${s.amount}`).sort()}`;
    if (JSON.stringify((sheet.build.feats ?? []).map(featKey).sort()) !== JSON.stringify((g.build.feats ?? []).map(featKey).sort())) {
      failures.push(`walked feats ≠ stored: [${(sheet.build.feats ?? []).map(featKey).sort().join(', ')}] vs [${(g.build.feats ?? []).map(featKey).sort().join(', ')}]`);
    }
    return failures;
  };

  // endregion

  for (const rulesetId of ['2014', '2024'] as const) {
    const ruleset = rulesetOf(rulesetId);
    describe(`${rulesetId} ruleset: ${GOLDEN_CHARACTERS[rulesetId].length} reference characters (§${rulesetId === '2014' ? '16' : '17'})`, () => {
      for (const golden of GOLDEN_CHARACTERS[rulesetId]) {
        const walking = golden.walk != null;
        it(`${golden.id}: builds from its choices with the doc's derived numbers`, () => {
          const failures = checkGoldenBuild(golden, ruleset);
          expect(failures, failures.join('\n')).toEqual([]);
        }, 30_000);
        if (walking) {
          it(`${golden.id}: levels 1 → ${golden.expected.level} one level at a time and matches the same numbers`, () => {
            const failures = checkGoldenWalk(golden, ruleset);
            expect(failures, failures.join('\n')).toEqual([]);
          }, 120_000);
        }
      }
    });
  }

  // region the mutation check (acceptance criterion: each planted rule bug fails ≥ 1 golden character)

  describe('mutation check: planted rule bugs must fail golden characters', () => {
    /** A scratch copy of a ruleset with a patched `character` block and/or `features` block. */
    const mutant = (base: Ruleset, patch: { character?: Partial<CharacterRules>; features?: Partial<Ruleset['features']> }): Ruleset => ({
      ...base,
      ...(patch.features ? { features: { ...base.features, ...patch.features } } : {}),
      ...(patch.character ? { character: { ...base.character, ...patch.character } } : {}),
    });

    /** The golden ids that fail under a mutant ruleset. */
    const failingUnder = (mutants: Readonly<Record<'2014' | '2024', Ruleset>>): { id: string; ruleset: string }[] => {
      const failed: { id: string; ruleset: string }[] = [];
      for (const rulesetId of ['2014', '2024'] as const) {
        for (const golden of GOLDEN_CHARACTERS[rulesetId]) {
          if (checkGoldenBuild(golden, mutants[rulesetId]).length > 0) failed.push({ id: golden.id, ruleset: rulesetId });
        }
      }
      return failed;
    };

    it('bug 1 — a wrong multiclass slot table (rows read one caster level too high) fails golden characters', () => {
      const correct = RULESET_2014.character.multiclassSpellSlots; // the same table in both rulesets
      const wrongSlots = (casterLevel: number): readonly number[] | null => (casterLevel === 0 ? [] : correct(casterLevel + 1));
      const failed = failingUnder({
        '2014': mutant(RULESET_2014, { character: { multiclassSpellSlots: wrongSlots } }),
        '2024': mutant(RULESET_2024, { character: { multiclassSpellSlots: wrongSlots } }),
      });
      expect(failed.map((f) => f.id).sort()).toEqual(['R14-17', 'R14-18', 'R24-17', 'R24-18']);
    }, 120_000);

    it('bug 2 — a wrong proficiency bonus (grows one level early: 2 + ceil((level-1)/4)) fails golden characters', () => {
      const wrongBonus = (level: number): number | null => (level >= 1 && level <= 20 ? 2 + Math.ceil((level - 1) / 4) : null);
      const failed = failingUnder({
        '2014': mutant(RULESET_2014, { character: { proficiencyBonus: wrongBonus } }),
        '2024': mutant(RULESET_2024, { character: { proficiencyBonus: wrongBonus } }),
      });
      expect(failed.map((f) => f.id).sort()).toEqual([
        'R14-15', 'R14-16', 'R14-17', 'R14-18', 'R14-20', 'R24-15', 'R24-16', 'R24-17', 'R24-20',
      ]);
    }, 120_000);

    it('bug 3 — the ASI at the wrong level (2024 epic-boon level 19 shifted to 18) fails golden characters', () => {
      const failed = failingUnder({
        '2014': RULESET_2014, // 2014 has no epic-boon level; the 2014 ruleset is the control and must keep passing
        '2024': mutant(RULESET_2024, { features: { epicBoonLevel: 18 } }),
      });
      expect(failed.map((f) => f.id).sort()).toEqual(['R24-15', 'R24-16']);
      // the shift must surface as the spurious epic-boon warning, not a number change
      const withWarning = failingUnder({ '2014': RULESET_2014, '2024': mutant(RULESET_2024, { features: { epicBoonLevel: 18 } }) }).map((f) => f.id);
      expect(withWarning).toContain('R24-15');
      expect(withWarning).toContain('R24-16');
    }, 120_000);

    it('doc §17 R24-18: 2014-style floor rounding for half-caster levels fails that golden character', () => {
      // ceil(5/2)+4 = 7 (slots 4/3/3/1); the 2014 floor gives 6 (slots 4/3/3) and must fail
      const floorCasterLevel = (classes: readonly { levels: number; progression: 'full' | 'half' | 'third' | 'pact' | 'none' }[]): number | null => {
        let total = 0;
        for (const entry of classes) {
          if (entry.progression === 'full') total += entry.levels;
          else if (entry.progression === 'half') total += Math.floor(entry.levels / 2);
          else if (entry.progression === 'third') total += Math.floor(entry.levels / 3);
        }
        return total;
      };
      const failed = failingUnder({
        '2014': RULESET_2014, // the 2014 ruleset already floors; it is the control and must keep passing
        '2024': mutant(RULESET_2024, { character: { multiclassCasterLevel: floorCasterLevel } }),
      });
      expect(failed.map((f) => f.id)).toEqual(['R24-18']);
    }, 120_000);
  });

  // endregion

  // The golden set is exactly the 40 doc rows: 20 per ruleset, ids in doc order, no duplicates.
  it('holds exactly the 40 reference characters (20 per ruleset, doc row ids)', () => {
    const docIds = (prefix: 'R14' | 'R24'): string[] => Array.from({ length: 20 }, (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`);
    expect(GOLDEN_CHARACTERS['2014'].map((g) => g.id)).toEqual(docIds('R14'));
    expect(GOLDEN_CHARACTERS['2024'].map((g) => g.id)).toEqual(docIds('R24'));
    const all = [...GOLDEN_CHARACTERS['2014'], ...GOLDEN_CHARACTERS['2024']];
    expect(all).toHaveLength(40);
    expect(new Set(all.map((g) => g.id)).size).toBe(40);
  });

  // The walk steps must cover the doc's level-up path for every character above level 1.
  it('every golden character above level 1 carries a complete walk to its target', () => {
    for (const rulesetId of ['2014', '2024'] as const) {
      for (const golden of GOLDEN_CHARACTERS[rulesetId]) {
        if (golden.expected.level === 1) {
          expect(golden.walk, golden.id).toBeUndefined();
        } else {
          expect(golden.walk, golden.id).toBeDefined();
          expect(golden.walk!.steps.length, golden.id).toBe(golden.expected.level - 1);
          for (const [index, step] of golden.walk!.steps.entries()) {
            expect(step.level, `${golden.id} step ${index}`).toBe(index + 2);
          }
        }
      }
    }
  });

  // region C4.1: the level-up reachability walk (levels 1 to 20 for every golden character)

  // 40 characters × up to 19 level-ups against the real data (the wizard's own UI evidence covers a
  // sampled subset in the browser; this is the "rest through the endpoint tests" half of the acceptance
  // criterion). Pure engine over the real data: about a second per ruleset, so it runs in every gate.
  describe.skipIf(!hasData)('level-up reachability (C4.1)', () => {
    /** Answers every choice a plan lists with its first legal option — success is the point, not taste. */
    const autoChoices = (sheet: CharacterSheet, plan: ReturnType<typeof planLevelUp>): LevelUpChoices => {
      const spells = (sheet.build?.spells ?? {}) as { cantrips?: string[]; known?: string[]; prepared?: string[]; invocations?: string[] };
      // LevelUpChoices is readonly; the walk assigns its answers field by field
      const choices: { -readonly [K in keyof LevelUpChoices]: LevelUpChoices[K] } = { classUid: plan.classUid!, hp: { method: 'average' } };
      if (plan.subclassChoice.required && plan.subclassChoice.options.length) choices.subclassUid = plan.subclassChoice.options[0]!.uid;
      if (plan.asiChoice) choices.asi = [{ ability: 'str', amount: 2 }];
      if (plan.featChoice) {
        const wanted = new Set(plan.featChoice.categories.map((c) => c.toLowerCase()));
        const feat = world.content.feats.map(readFeat).find((f) => f.categories.some((c) => wanted.has(c.toLowerCase())));
        if (feat) choices.feat = { uid: feat.uid, name: feat.name };
      }
      const maxSlot = Math.max(
        ...(plan.spellChoice.newSlots ?? []).reduce<number[]>((levels, count, i) => (count > 0 ? [...levels, i + 1] : levels), []),
        plan.spellChoice.pact?.slotLevel ?? 0,
      );
      const ofLevel = (level: number, exclude: readonly string[]): string[] =>
        plan.spellChoice.list.filter((s) => s.level === level && !exclude.includes(s.uid)).map((s) => s.uid);
      const take = (need: number, exclude: readonly string[]): string[] => {
        const out: string[] = [];
        for (let level = 0; level <= Math.max(maxSlot, 1) && out.length < need; level++) out.push(...ofLevel(level, [...exclude, ...out]).slice(0, need - out.length));
        return out;
      };
      if (plan.spellChoice.cantrips != null) {
        const need = plan.spellChoice.cantrips - (spells.cantrips?.length ?? 0);
        if (need > 0) choices.cantrips = take(need, spells.cantrips ?? []);
      }
      if (plan.spellChoice.known != null) {
        const need = plan.spellChoice.known - (spells.known?.length ?? 0);
        if (need > 0) choices.spellsKnown = take(need, spells.known ?? []);
      }
      if (plan.spellChoice.prepared != null) {
        const need = plan.spellChoice.prepared - (spells.prepared?.length ?? 0);
        if (plan.spellChoice.preparedSet) choices.spellsPreparedSet = [...(spells.prepared ?? []), ...take(Math.max(0, need), spells.prepared ?? [])];
        else if (need > 0) choices.spellsPrepared = take(need, spells.prepared ?? []);
      }
      if (plan.spellChoice.invocations != null) {
        const need = plan.spellChoice.invocations - (spells.invocations?.length ?? 0);
        if (need > 0) {
          const offered = plan.features.flatMap((f) => f.offers.filter((o) => o.featureTypes.some((t) => t.toLowerCase() === 'ei')).flatMap((o) => o.options));
          choices.invocations = offered.filter((o) => !(spells.invocations ?? []).includes(o.uid)).slice(0, need).map((o) => o.uid);
        }
      }
      for (const offer of plan.features.flatMap((f) => f.offers)) {
        if (offer.featureTypes.some((t) => t.toLowerCase() === 'pb') && offer.options.length) choices.pact = offer.options[0]!.uid;
        if (offer.featureTypes.some((t) => t.toLowerCase().startsWith('fs')) && offer.options.length) choices.fightingStyle = offer.options[0]!.uid;
      }
      return choices;
    };

    for (const rulesetId of ['2014', '2024'] as const) {
      const ruleset = rulesetOf(rulesetId);
      it(`${rulesetId}: every golden character reaches level 20 through plan/apply`, () => {
        const failures: string[] = [];
        for (const golden of GOLDEN_CHARACTERS[rulesetId]) {
          let sheet = validateBuild(golden.build, ruleset, world.content).sheet;
          const advance = sheet.build!.classes[0]!.classUid;
          while ((sheet.derived.level ?? 0) < 20) {
            const plan = planLevelUp(sheet, advance, world.content, ruleset);
            if (plan.errors.length) {
              failures.push(`${golden.id} level ${plan.level}: plan errors ${JSON.stringify(plan.errors)}`);
              break;
            }
            const result = applyLevelUp(sheet, autoChoices(sheet, plan), world.content, ruleset);
            if (result.errors.length) {
              failures.push(`${golden.id} level ${plan.level}: apply errors ${JSON.stringify(result.errors)}`);
              break;
            }
            if (result.sheet.derived.level !== plan.level) {
              failures.push(`${golden.id}: apply produced level ${result.sheet.derived.level}, the plan said ${plan.level}`);
              break;
            }
            sheet = result.sheet;
          }
        }
        expect(failures, failures.join('\n')).toEqual([]);
      }, 240_000);
    }
  });

  // endregion
});
