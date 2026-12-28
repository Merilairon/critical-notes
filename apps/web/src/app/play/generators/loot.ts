/**
 * The loot roller's pure resolution (release 1.7, task N4.3; docs/design/generators.md §3.1, data findings in
 * docs/plans/notes/N4.3.md). Reads the indexed loottable entity data and resolves a roll into coins, gems,
 * art objects and magic items — names, numbers and reference refs only (§4 data rule). All randomness goes
 * through the injected Roller (dice expressions) and RNG (uniform picks), so tests seed both.
 *
 * Data shapes verified against loot.json: hoard entries carry entry-level `coins` plus d100 rows with
 * gems/artObjects `{type: <gp>, amount: <dice>}` and magicItems `[{type: <letter>, amount}]`; individual
 * rows carry row-level `coins`; XDMG hoards carry `magicItems: [{type: "randomByLevel"}]` resolving to the
 * indexed `byLevel.<range>` tables whose rows choose a rarity; dragon entries carry typeTables and a
 * `dragonMundaneItems` sub-roll that is NOT indexed (N4.2) — stated in the notes, never fabricated.
 */
import { levelRange, pickRow, randInt, type Roller } from './roller';

export interface LootMagicRef {
  type?: string;
  amount?: string;
  typeTable?: { min: number; max?: number; type: string }[];
}
export interface LootRow {
  min: number;
  max?: number;
  coins?: Record<string, string>;
  gems?: { type: number; amount: string };
  artObjects?: { type: number; amount: string };
  magicItems?: LootMagicRef[];
}
export interface LootEntryData {
  name: string;
  source: string;
  crMin?: number;
  crMax?: number;
  coins?: Record<string, string>;
  table?: LootRow[];
  gems?: { typeTable?: { min: number; max?: number; type: number }[]; amount?: string };
  artObjects?: { typeTable?: { min: number; max?: number; type: number }[]; amount?: string };
  magicItems?: LootMagicRef[];
  dragonMundaneItems?: { amount?: string };
}
export interface MagicRow {
  min: number;
  max?: number;
  item?: string;
  spellLevel?: number;
  choose?: { fromMatching?: { rarity?: string }; fromGeneric?: unknown; fromGroup?: unknown; fromItems?: unknown };
}
export interface LootSources {
  gems: { type: number; source: string; table: string[] }[];
  artObjects: { type: number; source: string; table: string[] }[];
  magicItems: { type: string; source: string; table: MagicRow[] }[];
  /** Random reference items of a rarity (XDMG `choose.fromMatching`), under the campaign policy. */
  itemsByRarity: (rarity: string) => { uid: string; name: string }[];
}
export interface LootResult {
  coins: { denomination: string; amount: number; expr: string }[];
  gems: { gp: number; items: string[] }[];
  artObjects: { gp: number; items: string[] }[];
  magicItems: { table: string; ref: string; spellLevel: number | null }[];
  rarityPicks: { rarity: string; uid: string; name: string }[];
  notes: string[];
}

export function rollLoot(entry: LootEntryData, sources: LootSources, roller: Roller, rng: () => number, opts: { characterLevel?: number } = {}): LootResult {
  const out: LootResult = { coins: [], gems: [], artObjects: [], magicItems: [], rarityPicks: [], notes: [] };

  const rollCoins = (coins: Record<string, string> | undefined) => {
    for (const [denomination, expr] of Object.entries(coins ?? {})) {
      out.coins.push({ denomination, amount: roller(expr, `${entry.name} ${denomination}`), expr });
    }
  };

  const familyItems = (kind: 'gems' | 'artObjects', gp: number, amountExpr: string): void => {
    const count = Math.max(0, roller(amountExpr, `${entry.name} ${kind}`));
    const fam = sources[kind].find((t) => t.type === gp && t.source === entry.source) ?? sources[kind].find((t) => t.type === gp);
    if (!fam) {
      out.notes.push(`No ${kind} table for ${gp} gp in this campaign's sources.`);
      return;
    }
    const items: string[] = [];
    for (let i = 0; i < count; i++) {
      const roll = roller(`1d${fam.table.length}`, `${kind} ${gp} gp`);
      const item = fam.table[roll - 1];
      if (item != null) items.push(item);
    }
    out[kind].push({ gp, items });
  };

  const rollMagicRef = (ref: LootMagicRef): void => {
    const count = Math.max(0, roller(ref.amount ?? '1', `${entry.name} magic items`));
    let type = ref.type;
    if (ref.typeTable) {
      const meta = pickRow(ref.typeTable, roller('1d100', `${entry.name} magic item table`));
      type = meta?.type;
    }
    if (type === 'randomByLevel') type = `byLevel.${levelRange(opts.characterLevel ?? 1)}`;
    if (!type) {
      out.notes.push('A magic item row names no table.');
      return;
    }
    const table = sources.magicItems.find((t) => t.type === type && t.source === entry.source) ?? sources.magicItems.find((t) => t.type === type);
    if (!table) {
      out.notes.push(`Magic item table "${type}" is not available in this campaign's sources.`);
      return;
    }
    for (let i = 0; i < count; i++) {
      const roll = roller('1d100', `Magic item table ${type}`);
      const row = pickRow(table.table, roll);
      if (!row) {
        out.notes.push(`Magic item table "${type}" has no row for a roll of ${roll}.`);
        continue;
      }
      const rarity = row.choose?.fromMatching?.rarity;
      if (rarity) {
        const pool = sources.itemsByRarity(rarity);
        if (!pool.length) {
          out.notes.push(`No items of rarity "${rarity}" in this campaign's sources.`);
          continue;
        }
        const pick = pool[randInt(rng, pool.length) - 1]!;
        out.rarityPicks.push({ rarity, uid: pick.uid, name: pick.name });
      } else if (row.item) {
        out.magicItems.push({ table: type, ref: row.item, spellLevel: row.spellLevel ?? null });
      } else {
        // G10.1 review (major): choose.fromGeneric / fromGroup / fromItems rows name an item group, not a
        // concrete item, and the indexed data cannot resolve them yet — dropping them silently under-delivers
        // the table (loot.json carries 100 fromGeneric, 6 fromGroup and 51 fromItems rows). Say so honestly.
        const form = row.choose?.fromGeneric != null ? 'fromGeneric' : row.choose?.fromGroup != null ? 'fromGroup' : row.choose?.fromItems != null ? 'fromItems' : 'an unnamed group';
        out.notes.push(`Magic item table "${type}" row ${roll} chooses ${form}, which this roller cannot resolve yet — no item rolled for this row.`);
      }
    }
  };

  rollCoins(entry.coins);

  if (entry.table?.length) {
    // individual / hoard: one d100 row carries the outcome
    const rowRoll = roller('1d100', `${entry.name} treasure row`);
    const row = pickRow(entry.table, rowRoll);
    if (!row) {
      out.notes.push(`No treasure row for a roll of ${rowRoll}.`);
      return out;
    }
    rollCoins(row.coins);
    if (row.gems) familyItems('gems', row.gems.type, row.gems.amount);
    if (row.artObjects) familyItems('artObjects', row.artObjects.type, row.artObjects.amount);
    for (const ref of row.magicItems ?? []) rollMagicRef(ref);
  } else {
    // dragon hoards: entry-level typeTables pick the gp value / table letter
    const rollTyped = (kind: 'gems' | 'artObjects', spec: LootEntryData['gems']): void => {
      if (!spec?.amount) return;
      let gp: number | undefined;
      if (spec.typeTable) gp = pickRow(spec.typeTable, roller('1d100', `${entry.name} ${kind} type`))?.type;
      if (gp == null) {
        out.notes.push(`The ${kind} type table has no row for this roll.`);
        return;
      }
      familyItems(kind, gp, spec.amount);
    };
    rollTyped('gems', entry.gems);
    rollTyped('artObjects', entry.artObjects);
    for (const ref of entry.magicItems ?? []) rollMagicRef(ref);
  }

  if (entry.dragonMundaneItems) {
    out.notes.push('Dragon hoard mundane items are not available: the source rows are anonymous and not indexed (N4.2 deviation).');
  }
  return out;
}

/** The CR band a treasure roll picks: the entry whose [crMin, crMax] contains the CR. */
export function bandForCr<T extends { uid: string; crMin?: number; crMax?: number }>(entries: T[], cr: number): T | null {
  return entries.find((e) => (e.crMin ?? 0) <= cr && cr <= (e.crMax ?? 30)) ?? null;
}

/** A short label for a treasure row's outcome (the read-only table rendering on the entity page). */
export function rowLabel(row: LootRow): string {
  const parts: string[] = [];
  for (const [denomination, expr] of Object.entries(row.coins ?? {})) parts.push(`${expr} ${denomination}`);
  if (row.gems) parts.push(`${row.gems.amount} × ${row.gems.type} gp gems`);
  if (row.artObjects) parts.push(`${row.artObjects.amount} × ${row.artObjects.type} gp art objects`);
  for (const m of row.magicItems ?? []) {
    const table = m.type === 'randomByLevel' ? 'by character level' : m.type ? `table ${m.type}` : m.typeTable ? 'table rolled' : null;
    parts.push(`magic item${table ? ` (${table})` : ''}${m.amount ? ` × ${m.amount}` : ''}`);
  }
  return parts.join('; ') || '—';
}

/** The d100 range label of a table row ("1–30", or "42" when min equals max). */
export function rangeLabel(min: number, max?: number): string {
  return max == null || max === min ? `${min}` : `${min}–${max}`;
}
