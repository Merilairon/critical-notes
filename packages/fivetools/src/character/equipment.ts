/**
 * Starting-equipment reader. Two data shapes: 2014 `defaultData` lines of `a`/`b`/`c`/… options (one
 * pick per line, `_` fixed) plus a `goldAlternative` dice formula; 2024 `defaultData` `A`/`B` kits with
 * a copper-piece `value`. Item refs resolve through the tag parser; `{equipmentType}` and `{value}`
 * entries pass through typed; `{special}` entries are not items and become the C-11 marker the sheet
 * records as free text ("not checked").
 */
import { asArray } from '../util/object';
import { marker, type Marker } from './markers';
import { asObject, int, isStr, nameSourceRef, tagText } from './parse';
import type { ClassicEquipmentLine, EquipmentEntry, ModernEquipmentKit, StartingEquipment } from './types';

/** One entry of a `defaultData` group, in either shape. */
function readEntry(value: unknown, markers: Marker[]): EquipmentEntry | null {
  if (isStr(value)) {
    // 2014 shorthand: `name|source` strings inside `a`/`b` groups
    const name = tagText(value) ?? value.split('|')[0] ?? null;
    if (!name) {
      markers.push(marker('unknown-shape', 'startingEquipment'));
      return null;
    }
    const source = value.includes('|') ? (value.split('|')[1] ?? '') : '';
    return { kind: 'item', item: nameSourceRef('item', name, source || 'PHB'), quantity: 1 };
  }
  const obj = asObject(value);
  if (!obj) {
    markers.push(marker('unknown-shape', 'startingEquipment'));
    return null;
  }
  if (isStr(obj.item)) {
    const name = tagText(obj.item) ?? obj.item.split('|')[0] ?? obj.item;
    const source = obj.item.includes('|') ? (obj.item.split('|')[1] ?? '') : '';
    const quantity = int(obj.quantity) ?? 1;
    return { kind: 'item', item: nameSourceRef('item', name, source || 'PHB'), quantity };
  }
  if (isStr(obj.equipmentType)) return { kind: 'equipmentType', type: obj.equipmentType };
  if (Array.isArray(obj.equipmentTypes)) {
    const types = obj.equipmentTypes.filter(isStr);
    if (types.length) return { kind: 'equipmentType', type: types.join('+') };
  }
  if (int(obj.value) != null) return { kind: 'value', valueCp: int(obj.value)! };
  if (isStr(obj.special)) return { kind: 'special', text: obj.special, marker: marker('special-equipment', obj.special) };
  markers.push(marker('unknown-shape', `startingEquipment: ${Object.keys(obj).join(', ')}`));
  return null;
}

function readEntries(values: readonly unknown[], markers: Marker[]): readonly EquipmentEntry[] {
  const out: EquipmentEntry[] = [];
  for (const value of values) {
    const entry = readEntry(value, markers);
    if (entry) out.push(entry);
  }
  return out;
}

/** The gold-alternative dice formula (`{@dice 5d4 × 10|…}`) — kept as written (numbers and dice only). */
function readGoldAlternative(value: unknown): string | null {
  if (isStr(value)) return tagText(value) ?? value;
  return null;
}

/**
 * Reads `startingEquipment`. The shape is detected from the data: `a`/`b`/`c` keys → the 2014 line
 * shape; `A`/`B` keys → the 2024 kit shape. Neither → `unknown` with markers (never an exception).
 */
export function readStartingEquipment(data: Record<string, unknown>): StartingEquipment {
  const se = asObject(data.startingEquipment) ?? {};
  const markers: Marker[] = [];
  const defaultData = asArray(se.defaultData);
  if (!defaultData.length) {
    if (se.default != null || se.entries != null) {
      // Text-only starting equipment (homebrew shape): nothing structured to model.
      markers.push(marker('unparsed-choice', 'startingEquipment'));
    }
    return { shape: se.default != null || se.entries != null ? 'classic' : 'unknown', lines: [], kits: [], goldAlternative: null, additionalFromBackground: false, markers };
  }

  const first = asObject(defaultData[0]);
  if (first && Object.keys(first).some((k) => /^[A-Z]$/.test(k))) {
    const kits: ModernEquipmentKit[] = [];
    for (const row of defaultData) {
      const obj = asObject(row);
      if (!obj) {
        markers.push(marker('unknown-shape', 'startingEquipment'));
        continue;
      }
      for (const [label, entries] of Object.entries(obj)) {
        if (!/^[A-Z]$/.test(label) || !Array.isArray(entries)) continue;
        kits.push({ label, entries: readEntries(entries, markers) });
      }
      const rest = Object.keys(obj).filter((k) => !/^[A-Z]$/.test(k));
      if (rest.length) markers.push(marker('unparsed-choice', `startingEquipment: ${rest.join(', ')}`));
    }
    if (se.default != null) markers.push(marker('unparsed-choice', 'startingEquipment default'));
    return { shape: 'modern', lines: [], kits, goldAlternative: null, additionalFromBackground: false, markers };
  }

  const lines: ClassicEquipmentLine[] = [];
  for (const row of defaultData) {
    const obj = asObject(row);
    if (!obj) {
      markers.push(marker('unknown-shape', 'startingEquipment'));
      continue;
    }
    const options: Record<string, readonly EquipmentEntry[]> = {};
    const fixed: EquipmentEntry[] = [];
    for (const [letter, entries] of Object.entries(obj)) {
      if (!Array.isArray(entries)) continue;
      const parsed = readEntries(entries, markers);
      if (letter === '_') fixed.push(...parsed);
      else if (/^[a-z]$/.test(letter)) options[letter] = parsed;
      else markers.push(marker('unparsed-choice', `startingEquipment: ${letter}`));
    }
    lines.push({ options, fixed });
  }
  return {
    shape: 'classic',
    lines,
    kits: [],
    goldAlternative: readGoldAlternative(se.goldAlternative),
    additionalFromBackground: se.additionalFromBackground === true,
    markers,
  };
}
