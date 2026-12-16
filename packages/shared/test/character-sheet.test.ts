/**
 * Task C2.1: the stored sheet's zod bounds (docs/design/character-sheet.md §2 — "limits on every string and
 * array"). The modelled tracking fields carry their exact limits, the deep bound covers everything else in the
 * `build`/`derived` trees, and unknown keys are kept (never dropped) so a stored sheet survives round trips.
 */
import { describe, expect, it } from 'vitest';
import {
  SHEET_VERSION,
  characterSheetSchema,
  sheetConditionsSchema,
  sheetDeathSavesSchema,
  sheetExhaustionSchema,
  type CharacterSheetInput,
} from '../src';

/** A minimal legal stored sheet (the trees are finalised by C1.3; the bounds are this task's contract). */
const sheet = (over: Record<string, unknown> = {}): CharacterSheetInput => ({
  ruleset: '2024',
  sheetVersion: SHEET_VERSION,
  build: {
    abilityMethod: 'standard',
    abilities: { str: 16, dex: 15, con: 14, int: 11, wis: 9, cha: 10 },
    speciesUid: 'human|phb',
    backgroundUid: 'acolyte|phb',
    classes: [{ classUid: 'fighter|phb', subclassUid: null, level: 1, order: 0 }],
    skills: ['athletics', 'intimidation'],
    languages: ['common'],
    hpMethod: [{ level: 1, method: 'average', hp: 12 }],
  },
  derived: {
    level: 1,
    proficiencyBonus: 2,
    hpMax: 12,
    ac: 16,
    abilities: { str: 16, dex: 15, con: 14, int: 11, wis: 9, cha: 10 },
    features: [{ name: 'Fighting Style', sourceUid: 'fighter|phb' }],
    warnings: [{ message: 'Unarmored Defense: AC by hand', field: 'ac' }],
  },
  levelUpLog: [{ level: 2, classUid: 'fighter|phb', revision: 2, hp: 8 }],
  deathSaves: { successes: 1, failures: 2 },
  conditions: [{ uid: 'blinded', note: 'until the end of the next turn' }],
  exhaustion: 3,
  concentration: 'Hold Person',
  gmNotes: 'The ring is cursed',
  ...over,
});

const build = (over: Record<string, unknown>) => ({ ...(sheet().build as Record<string, unknown>), ...over });
const derived = (over: Record<string, unknown>) => ({ ...(sheet().derived as Record<string, unknown>), ...over });

describe('characterSheetSchema (C2.1)', () => {
  it('accepts a representative sheet and fills the tracking defaults', () => {
    const parsed = characterSheetSchema.parse(sheet({ deathSaves: undefined, conditions: undefined, exhaustion: undefined, concentration: undefined, gmNotes: undefined }));
    expect(parsed.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(parsed.conditions).toEqual([]);
    expect(parsed.exhaustion).toBe(0);
    expect(parsed.concentration).toBe('');
    expect(parsed.gmNotes).toBe('');
  });

  it('keeps unknown keys of the trees (a stored sheet never loses data to validation) and bounds them', () => {
    const parsed = characterSheetSchema.parse(sheet({ build: build({ futureEngineField: { deep: ['kept'] } }), derived: derived({ markers: ['tierC'] }) }));
    expect((parsed.build as Record<string, unknown>).futureEngineField).toEqual({ deep: ['kept'] });
    expect((parsed.derived as Record<string, unknown>).markers).toEqual(['tierC']);
    expect(characterSheetSchema.safeParse(sheet({ build: build({ futureEngineField: { deep: ['x'.repeat(2001)] } }) })).success).toBe(false);
  });

  it('bounds the play-tracking fields exactly as C0.4 §2 specifies', () => {
    expect(sheetDeathSavesSchema.safeParse({ successes: 0, failures: 3 }).success).toBe(true);
    expect(sheetDeathSavesSchema.safeParse({ successes: 4, failures: 0 }).success).toBe(false);
    expect(sheetDeathSavesSchema.safeParse({ successes: -1, failures: 0 }).success).toBe(false);
    expect(sheetDeathSavesSchema.safeParse({ successes: 1 }).success).toBe(false);

    expect(sheetConditionsSchema.safeParse([{ uid: 'blinded' }]).success).toBe(true);
    expect(sheetConditionsSchema.safeParse([{ uid: 'blinded', note: 'x'.repeat(200) }]).success).toBe(true);
    expect(sheetConditionsSchema.safeParse([{ uid: 'blinded', note: 'x'.repeat(201) }]).success).toBe(false);
    expect(sheetConditionsSchema.safeParse([{ note: 'no uid' }]).success).toBe(false);
    expect(sheetConditionsSchema.safeParse([{ uid: 'blinded', extra: 1 }]).success).toBe(false);
    expect(sheetConditionsSchema.safeParse(Array.from({ length: 20 }, () => ({ uid: 'blinded' }))).success).toBe(true);
    expect(sheetConditionsSchema.safeParse(Array.from({ length: 21 }, () => ({ uid: 'blinded' }))).success).toBe(false);

    // 0–10 in the schema; the ruleset's exhaustionModel cap (6 for 2014) is enforced in code
    expect(sheetExhaustionSchema.safeParse(10).success).toBe(true);
    expect(sheetExhaustionSchema.safeParse(11).success).toBe(false);
    expect(sheetExhaustionSchema.safeParse(-1).success).toBe(false);

    expect(characterSheetSchema.safeParse(sheet({ concentration: 'x'.repeat(200) })).success).toBe(true);
    expect(characterSheetSchema.safeParse(sheet({ concentration: 'x'.repeat(201) })).success).toBe(false);
    expect(characterSheetSchema.safeParse(sheet({ gmNotes: 'x'.repeat(2000) })).success).toBe(true);
    expect(characterSheetSchema.safeParse(sheet({ gmNotes: 'x'.repeat(2001) })).success).toBe(false);
  });

  it('bounds the modelled build and derived lists', () => {
    const tooManyClasses = Array.from({ length: 21 }, (_, i) => ({ classUid: `class${i}|phb`, level: 1, order: i }));
    expect(characterSheetSchema.safeParse(sheet({ build: build({ classes: tooManyClasses }) })).success).toBe(false);
    expect(
      characterSheetSchema.safeParse(sheet({ derived: derived({ features: Array.from({ length: 201 }, (_, i) => ({ name: `f${i}` })) }) })).success,
    ).toBe(false);
    expect(characterSheetSchema.safeParse(sheet({ levelUpLog: Array.from({ length: 21 }, (_, i) => ({ level: i + 1, classUid: 'fighter|phb' })) })).success).toBe(false);
    expect(characterSheetSchema.safeParse(sheet({ ruleset: '2025' })).success).toBe(false);
  });

  it('deep-bounds the trees: every string, array, object and depth', () => {
    expect(characterSheetSchema.safeParse(sheet({ build: build({ notes: 'x'.repeat(2001) }) })).success).toBe(false);
    expect(characterSheetSchema.safeParse(sheet({ derived: derived({ list: Array.from({ length: 201 }, () => 1) }) })).success).toBe(false);
    expect(characterSheetSchema.safeParse(sheet({ build: build({ wide: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`k${i}`, i])) }) })).success).toBe(false);
    let deep: unknown = 'x';
    for (let i = 0; i < 13; i++) deep = [deep];
    expect(characterSheetSchema.safeParse(sheet({ build: build({ deep }) })).success).toBe(false);
  });
});
