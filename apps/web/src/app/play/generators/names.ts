/**
 * The name roller's pure resolution (release 1.7, task N4.3; docs/design/generators.md §3.2). Data shape
 * verified against names.json: `{name: <race>, tables: [{option, diceExpression: "d100", table: [{min,max,result}]}]}`.
 */
import { pickRow, type Roller } from './roller';

export interface NameTableData {
  name: string;
  source: string;
  tables: { option?: string; diceExpression?: string; table: { min: number; max?: number; result: string }[] }[];
}

export interface NameResult {
  result: string;
  option: string | null;
  roll: number;
  expression: string;
}

/** The option labels a name table offers ('' for the unnamed single table). */
export function nameOptions(data: NameTableData): string[] {
  return data.tables.map((t) => t.option ?? '');
}

export function rollName(data: NameTableData, roller: Roller, opts: { option?: string } = {}): NameResult | null {
  const wanted = (opts.option ?? '').toLowerCase();
  const table = (wanted ? data.tables.find((t) => (t.option ?? '').toLowerCase() === wanted) : null) ?? data.tables[0];
  if (!table) return null;
  const raw = table.diceExpression ?? '1d100';
  // The data writes "d100" without a count; the dice engine wants the count explicit.
  const expression = raw.startsWith('d') ? `1${raw}` : raw;
  const roll = roller(expression, `${data.name} names${table.option ? ` (${table.option})` : ''}`);
  const row = pickRow(table.table, roll);
  if (!row) return null;
  return { result: row.result, option: table.option ?? null, roll, expression };
}
