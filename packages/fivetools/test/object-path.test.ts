import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyCopy } from '../src/copy/apply';
import { getOrSetPath, setPath, type JsonObject } from '../src/util/object';

const PROTOTYPE_KEYS = ['__proto__', 'constructor', 'prototype'] as const;
const POSITIONS = {
  first: (key: string) => [key, 'a', 'b'],
  middle: (key: string) => ['a', key, 'b'],
  last: (key: string) => ['a', 'b', key],
} as const;

const ownProps = (obj: object) => Object.getOwnPropertyNames(obj).sort().join(',');
let protoSnapshot: string;

beforeEach(() => {
  protoSnapshot = ownProps(Object.prototype);
});

afterEach(() => {
  expect(ownProps(Object.prototype)).toBe(protoSnapshot);
  expect(({} as JsonObject).polluted).toBeUndefined();
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
});

describe('setPath: prototype key guard', () => {
  it.each(PROTOTYPE_KEYS)('refuses %s in the first position', (key) => {
    expect(() => setPath({}, POSITIONS.first(key), 1)).toThrow('setPath refuses a prototype key');
  });

  it.each(PROTOTYPE_KEYS)('refuses %s in the middle position', (key) => {
    expect(() => setPath({}, POSITIONS.middle(key), 1)).toThrow('setPath refuses a prototype key');
  });

  it.each(PROTOTYPE_KEYS)('refuses %s in the last position', (key) => {
    expect(() => setPath({}, POSITIONS.last(key), 1)).toThrow('setPath refuses a prototype key');
  });

  it('refuses a prototype key with a JSON-parsed path', () => {
    const path = JSON.parse('{"k": ["__proto__"]}').k as string[];
    expect(() => setPath({}, path, 1)).toThrow('setPath refuses a prototype key');
  });
});

describe('setPath: contract', () => {
  it('requires a non-empty path', () => {
    expect(() => setPath({}, [], 1)).toThrow('setPath requires a non-empty path');
  });

  it('writes nested paths and returns undefined', () => {
    const obj: JsonObject = {};
    expect(setPath(obj, ['a', 'b', 'c'], 1)).toBeUndefined();
    expect(obj).toEqual({ a: { b: { c: 1 } } });
  });

  it('replaces a non-object intermediate value', () => {
    const obj: JsonObject = { a: 'str' };
    setPath(obj, ['a', 'b', 'c'], 1);
    expect(obj).toEqual({ a: { b: { c: 1 } } });
  });

  it('replaces a null intermediate value', () => {
    const obj: JsonObject = { a: null };
    setPath(obj, ['a', 'b'], 1);
    expect(obj).toEqual({ a: { b: 1 } } as JsonObject);
  });

  it('keeps an object intermediate value', () => {
    const obj: JsonObject = { a: { b: 2 } };
    setPath(obj, ['a', 'b', 'c'], 1);
    expect(obj).toEqual({ a: { b: { c: 1 } } });
  });

  it('keeps an array intermediate value', () => {
    const obj: JsonObject = { a: [1] };
    setPath(obj, ['a', '1'], 'x');
    expect(obj).toEqual({ a: [1, 'x'] });
  });

  it('overwrites an existing value', () => {
    const obj: JsonObject = { a: { b: 1 } };
    setPath(obj, ['a', 'b'], 2);
    expect(obj).toEqual({ a: { b: 2 } });
  });
});

describe('getOrSetPath: prototype key guard', () => {
  it.each(PROTOTYPE_KEYS)('refuses %s in the first position', (key) => {
    expect(() => getOrSetPath({}, POSITIONS.first(key), 1)).toThrow('setPath refuses a prototype key');
  });

  it.each(PROTOTYPE_KEYS)('refuses %s in the middle position', (key) => {
    expect(() => getOrSetPath({}, POSITIONS.middle(key), 1)).toThrow('setPath refuses a prototype key');
  });

  it.each(PROTOTYPE_KEYS)('refuses %s in the last position', (key) => {
    expect(() => getOrSetPath({}, POSITIONS.last(key), 1)).toThrow('setPath refuses a prototype key');
  });

  it('returns the fallback and writes it when missing', () => {
    const obj: JsonObject = {};
    expect(getOrSetPath(obj, ['a', 'b'], 7)).toBe(7);
    expect(obj).toEqual({ a: { b: 7 } });
  });

  it('returns the existing value without writing', () => {
    const obj: JsonObject = { a: { b: 7 } };
    expect(getOrSetPath(obj, ['a', 'b'], 9)).toBe(7);
    expect(obj).toEqual({ a: { b: 7 } });
  });
});

describe('applyCopy: prototype key guard at the data entry point', () => {
  const parent: JsonObject = { name: 'Gloomling', source: 'TST', speed: '30 ft.' };

  const childWithMod = (mod: JsonObject): JsonObject =>
    JSON.parse(
      JSON.stringify({ name: 'Child', source: 'TST', _copy: { name: 'Gloomling', source: 'TST', _mod: mod } }),
    );

  it.each(PROTOTYPE_KEYS)('records a warning for mod key %s in the first position', (key) => {
    const { entity, warnings } = applyCopy(parent, childWithMod({ [`${key}.a`]: [{ mode: 'setProp', value: 'x' }] }));
    expect(warnings).toEqual([expect.stringContaining('setPath refuses a prototype key')]);
    expect(entity.speed).toBe('30 ft.');
  });

  it.each(PROTOTYPE_KEYS)('records a warning for mod key %s in the last position', (key) => {
    const { entity, warnings } = applyCopy(
      parent,
      childWithMod({ [`speed.${key}`]: [{ mode: 'setProp', value: 'x' }] }),
    );
    expect(warnings).toEqual([expect.stringContaining('setPath refuses a prototype key')]);
    expect(entity.speed).toBe('30 ft.');
  });

  it.each(PROTOTYPE_KEYS)('records a warning for a setProp prop %s in the last position', (key) => {
    const { entity, warnings } = applyCopy(
      parent,
      childWithMod({ speed: [{ mode: 'setProp', prop: `walk.${key}`, value: 'x' }] }),
    );
    expect(warnings).toEqual([expect.stringContaining('setPath refuses a prototype key')]);
    expect(entity.speed).toBe('30 ft.');
  });

  it('replaces a non-object value reached by a data-driven path', () => {
    const { entity, warnings } = applyCopy(
      parent,
      childWithMod({ speed: [{ mode: 'setProp', prop: 'walk.note', value: 'fast' }] }),
    );
    expect(warnings).toEqual([]);
    expect(entity.speed).toEqual({ walk: { note: 'fast' } });
  });

  it('applies a legitimate data-driven nested path', () => {
    const { warnings } = applyCopy(
      { name: 'Gloomling', source: 'TST', speed: { walk: '30 ft.' } },
      childWithMod({ speed: [{ mode: 'appendStr', prop: 'walk', str: ', fast' }] }),
    );
    expect(warnings).toEqual([]);
  });
});
