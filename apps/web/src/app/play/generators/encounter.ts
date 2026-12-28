/**
 * The encounter generator's pure draw (release 1.7, task N4.3; docs/design/generators.md §3.4, D60 algorithm).
 * Budget = the target tier's party-wide XP threshold from the ruleset's own encounter math (both editions);
 * candidates are environment-tagged monsters whose single-creature XP fits the budget; creatures are drawn
 * uniformly (injectable RNG) until the adjusted XP reaches the threshold or the creature cap is hit.
 * Difficulty is recomputed through the same ruleset math after every draw, so the output's difficulty is
 * the shipped math's answer, not a parallel implementation.
 */
import { CR_TO_XP, type EncounterResult, type EncounterRules } from '@cn/fivetools';
import { randInt } from './roller';

export interface MonsterPick {
  uid: string;
  name: string;
  cr: string;
  environments: string[];
}
export interface DrawnCreature {
  uid: string;
  name: string;
  cr: string;
  xp: number;
  count: number;
}
export interface DrawResult {
  creatures: DrawnCreature[];
  result: EncounterResult;
  notes: string[];
}

export function drawEncounter(opts: {
  partyLevels: number[];
  environment: string;
  tierId: string;
  monsters: MonsterPick[];
  rules: EncounterRules;
  rng: () => number;
  maxCreatures?: number;
  coverage?: { tagged: number; total: number };
}): DrawResult {
  const notes: string[] = [];
  if (opts.coverage) {
    notes.push(`Environment tags cover ${opts.coverage.tagged} of ${opts.coverage.total} bestiary monsters; untagged monsters never appear in environment-filtered draws.`);
  }
  const env = opts.environment.toLowerCase();
  const base = opts.rules.compute(opts.partyLevels, []);
  const target = base.tiers.find((t) => t.id === opts.tierId);
  if (!target) return { creatures: [], result: base, notes: [...notes, `Unknown difficulty tier "${opts.tierId}".`] };

  const pool = opts.monsters.filter(
    (m) => m.environments.some((e) => e.toLowerCase() === env) && CR_TO_XP[m.cr] != null && CR_TO_XP[m.cr]! <= target.threshold,
  );
  if (!pool.length) {
    return { creatures: [], result: base, notes: [...notes, `No ${opts.environment} monsters with a known CR within the ${opts.tierId} budget in this campaign's sources.`] };
  }

  const byUid = new Map<string, DrawnCreature>();
  const asCreatures = () => [...byUid.values()].map((c) => ({ xp: c.xp, count: c.count }));
  const count = () => [...byUid.values()].reduce((n, c) => n + c.count, 0);
  const cap = opts.maxCreatures ?? 40;
  let result = opts.rules.compute(opts.partyLevels, asCreatures());
  let guard = 0;
  while (result.adjustedXp < target.threshold && count() < cap && guard++ < 500) {
    const m = pool[randInt(opts.rng, pool.length) - 1]!;
    const xp = CR_TO_XP[m.cr]!;
    const existing = byUid.get(m.uid);
    if (existing) existing.count++;
    else byUid.set(m.uid, { uid: m.uid, name: m.name, cr: m.cr, xp, count: 1 });
    result = opts.rules.compute(opts.partyLevels, asCreatures());
  }
  if (result.adjustedXp < target.threshold) notes.push(`Stopping at ${count()} creatures (the cap) before reaching the ${opts.tierId} threshold.`);
  return { creatures: [...byUid.values()], result, notes };
}
