import { describe, expect, it } from 'vitest';
import { tagText, tagTexts, tagRefs } from '../src/character/parse';
import { applyCopy } from '../src/copy/apply';
import type { JsonObject } from '../src/util/object';

/**
 * CodeQL #15–18 (js/polynomial-redos) regression tests — release 1.5.1, task V2.3.
 * The golden tables pin the old regexes' outputs on real and edge shapes; they were captured on
 * the old code first and must pass unchanged after the linear rewrite (scanTags in parse.ts, the
 * `[^}|]` source class in apply.ts). Degenerate inputs whose old output came from backtracking
 * (whitespace given back by `\s+`, a `}`/`{` inside the tag name, a `|` inside a dc source) are
 * listed under "documented changes" with their old → new behaviour.
 * Hostile-shape timings: the old code took 366–872 ms at N=20000 (quadratic); these assert the
 * new code stays linear at N=100000.
 */

const parent = (entries: string[]): JsonObject => ({ name: 'P', source: 'TST', action: [{ name: 'A', entries }] });
const child = (mod: JsonObject): JsonObject => ({ name: 'C', source: 'TST', _copy: { name: 'P', source: 'TST', _mod: mod } });
const runMod = (entries: string[], mode: string, scalar: number): string[] => {
  const { entity } = applyCopy(parent(entries), child({ action: { mode, scalar } }));
  return (entity.action as JsonObject[])[0]!.entries as string[];
};

describe('tagText golden table (captured on the old code)', () => {
  const cases: [string, string | null][] = [
    ['{@item Longsword|PHB}', 'Longsword'],
    ['{@hit 4} to hit, {@dc 12} or take damage.', '4'],
    ['Longsword', null],
    ['{@creature Young Red Dragon|MM}', 'Young Red Dragon'],
    ['{@note Additionally, the Help action may be used to {@b bold|PHB} more}', 'Additionally, the Help action may be used to {@b bold'],
    ['{@a }', null],
    ['{@a  }', null],
    ['{@ab}', null],
    ['prefix {@item X|Y} suffix', 'X'],
    ['{@item  Double|PHB}', 'Double'],
    ['', null],
    ['{{@item X|Y}', 'X'],
    ['{@a\tb}', 'b'],
  ];
  it.each(cases)('tagText(%j) = %j', (input, expected) => {
    expect(tagText(input)).toBe(expected);
  });
});

describe('tagTexts golden table (captured on the old code)', () => {
  const cases: [string, string[]][] = [
    ['{@item Dagger|PHB} and {@item Shortbow|PHB}', ['Dagger', 'Shortbow']],
    ['{@hit 4} to hit', ['4']],
    ['plain text', []],
    ['{@a } {@b c}', ['c']],
    ['{@creature Young Red Dragon|MM}', ['Young Red Dragon']],
    ['{@a\tb}', ['b']],
  ];
  it.each(cases)('tagTexts(%j) = %j', (input, expected) => {
    expect(tagTexts(input)).toEqual(expected);
  });
});

describe('tagRefs golden table (captured on the old code)', () => {
  const cases: [string, { name: string; source: string; uid: string }[]][] = [
    [
      '{@item Dagger|PHB} and {@item Shortbow|PHB}',
      [
        { name: 'Dagger', source: 'PHB', uid: 'item:dagger|phb' },
        { name: 'Shortbow', source: 'PHB', uid: 'item:shortbow|phb' },
      ],
    ],
    ['{@spell Fireball|PHB}', []],
    ['{@item Longsword}', [{ name: 'Longsword', source: 'DMG', uid: 'item:longsword|dmg' }]],
    ['{@note See {@item Dagger|PHB} here}', []],
    ['{@item  Double|PHB}', [{ name: 'Double', source: 'PHB', uid: 'item:double|phb' }]],
    ['{@a  }', []],
  ];
  it.each(cases)('tagRefs(%j) = %j', (input, expected) => {
    expect(tagRefs(input, 'item')).toEqual(expected);
  });
});

describe('copy mods golden table (captured on the old code)', () => {
  const entries = ['{@hit 4} to hit, {@dc 12} or take damage.', '{@dc 15|PHB} save', '{@dc 12|}', '{@hit +5} DC 12'];
  it('scalarAddHit rewrites only hit tags', () => {
    expect(runMod(entries, 'scalarAddHit', 2)).toEqual(['{@hit 6} to hit, {@dc 12} or take damage.', '{@dc 15|PHB} save', '{@dc 12|}', '{@hit 7} DC 12']);
  });
  it('scalarAddDc rewrites dc tags, with or without a source', () => {
    expect(runMod(entries, 'scalarAddDc', -1)).toEqual(['{@hit 4} to hit, {@dc 11} or take damage.', '{@dc 14} save', '{@dc 12|}', '{@hit +5} DC 12']);
  });
});

describe('documented changes on degenerate inputs (old → new)', () => {
  it('whitespace-only inner text is no longer produced by `\\s+` backtracking', () => {
    // old: [' ', 'c'] — the inner text was a space given back by the whitespace run
    expect(tagTexts('{@a  } {@b c}')).toEqual(['c']);
  });
  it('a `}` inside the tag name no longer parses', () => {
    // old: 'c' (the name was 'a}b'); real tag names never contain braces
    expect(tagText('{@a}b c}')).toBeNull();
  });
  it('a dc source containing `|` no longer matches', () => {
    // old: '{@dc 11}' — the match swallowed the source and the rewrite dropped it; no real data has this shape
    expect(runMod(['{@dc 12|a|b}'], 'scalarAddDc', -1)).toEqual(['{@dc 12|a|b}']);
  });
});

describe('hostile shapes stay linear (CodeQL adversarial inputs)', () => {
  const N = 100000;
  const time = (fn: () => unknown): number => {
    const t0 = performance.now();
    fn();
    return performance.now() - t0;
  };
  it('repeated `{@` (old: 366 ms at N=20000)', () => {
    expect(time(() => tagText('{@'.repeat(N)))).toBeLessThan(50);
    expect(time(() => tagRefs('{@'.repeat(N), 'item'))).toBeLessThan(50);
  });
  it('`{@! ` followed by space runs (old: 753 ms at N=20000)', () => {
    expect(time(() => tagText('{@! ' + '  '.repeat(N)))).toBeLessThan(50);
  });
  it('repeated `{@a ` with no terminator (old: 872 ms at N=20000)', () => {
    expect(time(() => tagTexts('{@a '.repeat(N)))).toBeLessThan(50);
  });
  it('repeated `{@dc 0|` with no closing brace through applyCopy (old: 329 ms at N=10000)', () => {
    const hostile = '{@dc 0|'.repeat(10000);
    expect(time(() => runMod([hostile], 'scalarAddDc', 1))).toBeLessThan(50);
  });
});
