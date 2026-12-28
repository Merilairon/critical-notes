/**
 * Shared data plumbing for the generator UIs (release 1.7, task N4.3; docs/design/generators.md §3): the
 * reference reads (entity and list fetches, the loot sub-table sources, the item-by-rarity pools) and the
 * DiceService-wired Roller. Caches key on the campaign context params, so a campaign or source-policy
 * switch starts clean. Used by the generators panel and the reference entity pages' table roller.
 */
import { HttpClient } from '@angular/common/http';
import { inject, Injectable, InjectionToken } from '@angular/core';
import type { EntityDto, ListItemDto } from '@cn/shared';
import { firstValueFrom } from 'rxjs';
import { api } from '../../core/api';
import { ContextService } from '../../core/context.service';
import { DiceService } from '../../core/dice.service';
import type { LootSources, MagicRow } from './loot';
import type { Roller } from './roller';

/** Uniform picks (which item of a rarity, which monster): injectable so tests seed them. */
export const GEN_RNG = new InjectionToken<() => number>('GEN_RNG', { providedIn: 'root', factory: () => Math.random });

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : undefined);
const str = (v: unknown): string => (v == null ? '' : String(v));

@Injectable({ providedIn: 'root' })
export class GeneratorData {
  private readonly http = inject(HttpClient);
  private readonly context = inject(ContextService);
  private readonly dice = inject(DiceService);
  readonly rng = inject(GEN_RNG);

  /** Every dice expression roll goes through DiceService: the per-browser log keeps them all. An expression
   *  that fails to parse rolls 0 — warned, not silent (G10.1 review). */
  readonly roller: Roller = (expr, label) => {
    const total = this.dice.roll(expr, label)?.roll.total;
    if (total === undefined) console.warn(`[generators] dice expression failed to parse: "${expr}" (${label ?? 'no label'}) — rolling 0`);
    return total ?? 0;
  };

  private key = '';
  private entities = new Map<string, Promise<EntityDto>>();
  private lists = new Map<string, Promise<ListItemDto[]>>();
  private sources: Promise<LootSources> | null = null;
  private rarity: Promise<Map<string, { uid: string; name: string }[]>> | null = null;

  /** Clears the caches when the campaign context (policy, enabled sources) changes. */
  private sync(): void {
    const k = JSON.stringify(this.context.params());
    if (k === this.key) return;
    this.key = k;
    this.entities.clear();
    this.lists.clear();
    this.sources = null;
    this.rarity = null;
  }

  fetchEntity(uid: string): Promise<EntityDto> {
    this.sync();
    let p = this.entities.get(uid);
    if (!p) {
      p = firstValueFrom(this.http.get<EntityDto>(api.entity(uid), { params: this.context.params() }));
      this.entities.set(uid, p);
    }
    return p;
  }

  list(kind: string): Promise<ListItemDto[]> {
    this.sync();
    let p = this.lists.get(kind);
    if (!p) {
      p = firstValueFrom(this.http.get<{ items: ListItemDto[] }>(api.list(kind), { params: this.context.params() })).then((r) => r.items);
      this.lists.set(kind, p);
    }
    return p;
  }

  /** The item pool of each rarity (XDMG `choose.fromMatching` rows), under the campaign policy. */
  itemsByRarity(): Promise<Map<string, { uid: string; name: string }[]>> {
    this.sync();
    if (!this.rarity) {
      this.rarity = this.list('item').then((items) => {
        const map = new Map<string, { uid: string; name: string }[]>();
        for (const it of items) {
          const r = str(it.summary['rarity']).toLowerCase() || 'none';
          map.set(r, [...(map.get(r) ?? []), { uid: it.uid, name: it.name }]);
        }
        return map;
      });
    }
    return this.rarity;
  }

  /** The loot sub-table sources (gems / artObjects / magicItems families + rarity pools) a full loot roll resolves against. */
  lootSources(): Promise<LootSources> {
    this.sync();
    if (!this.sources) {
      this.sources = (async () => {
        const items = await this.list('loottable');
        const ofFamily = (family: string) => items.filter((i) => str(i.summary['family']) === family);
        const dataOf = (list: ListItemDto[]) => Promise.all(list.map((i) => this.fetchEntity(i.uid).then((e) => e.data)));
        const [gemsData, artData, magicData, rarityMap] = await Promise.all([
          dataOf(ofFamily('gems')),
          dataOf(ofFamily('artObjects')),
          dataOf(ofFamily('magicItems')),
          this.itemsByRarity(),
        ]);
        return {
          gems: ofFamily('gems').map((i, ix) => ({ type: num(gemsData[ix]?.['type']) ?? 0, source: i.source, table: (gemsData[ix]?.['table'] as string[]) ?? [] })),
          artObjects: ofFamily('artObjects').map((i, ix) => ({ type: num(artData[ix]?.['type']) ?? 0, source: i.source, table: (artData[ix]?.['table'] as string[]) ?? [] })),
          magicItems: ofFamily('magicItems').map((i, ix) => ({ type: str(magicData[ix]?.['type']), source: i.source, table: (magicData[ix]?.['table'] as MagicRow[]) ?? [] })),
          itemsByRarity: (rarity: string) => rarityMap.get(rarity.toLowerCase()) ?? [],
        };
      })();
    }
    return this.sources;
  }
}
