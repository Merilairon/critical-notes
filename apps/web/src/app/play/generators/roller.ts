/**
 * Shared plumbing for the generator modules (release 1.7, task N4.3; docs/design/generators.md).
 * A Roller rolls a dice expression and returns the total: the panel wires DiceService (every roll lands in
 * the per-browser log), tests wire a seeded fake. Uniform picks (which item, which monster) take an
 * injectable RNG so the same tests can seed them.
 */
export type Roller = (expr: string, label?: string) => number;

/** Uniform 1..max from an injectable RNG returning [0,1) (Math.random's contract); clamped so an rng() of
 * exactly 1 cannot return max+1 and crash the `!` call sites (G10.1 review). */
export const randInt = (rng: () => number, max: number): number => Math.min(max, 1 + Math.floor(rng() * max));

/** The row a roll lands on (`max` defaults to `min`). */
export function pickRow<T extends { min: number; max?: number }>(rows: readonly T[], roll: number): T | null {
  return rows.find((r) => roll >= r.min && roll <= (r.max ?? r.min)) ?? null;
}

/**
 * The four level ranges the data's `byLevel.*` magic-item tables use (XDMG p.218; the same ranges 5etools'
 * own find-treasure generator uses, js/lootgen/lootgen-generator-findtreasure.js).
 */
export function levelRange(level: number): string {
  const l = Math.max(1, Math.min(20, Math.floor(level) || 1));
  if (l <= 4) return '1-4';
  if (l <= 10) return '5-10';
  if (l <= 16) return '11-16';
  return '17-20';
}
