import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { asArray, type ResolvedEntity } from '@cn/fivetools';
import { firstValueFrom } from 'rxjs';
import { api } from '../../core/api';
import { stubEntity, type RefEntityDto, type RefListItem } from './builder-content';

/**
 * The builder's data fetches (task C3.2; docs/design/character-builder-ui.md §1): the option lists come
 * from the campaign's options route (identifiers only, C2.2), and the FULL entities of the choices the
 * user has made come from the app's own reference API (`/api/reference`, under the campaign's policy —
 * the same player-visible surface the reference screen reads). Everything is cached per campaign, so a
 * re-plan never refetches what it already has; the readers run over the results in the browser.
 */
@Injectable({ providedIn: 'root' })
export class BuilderData {
  private readonly http = inject(HttpClient);
  private readonly entityCache = new Map<string, RefEntityDto>();
  private readonly listCache = new Map<string, RefListItem[]>();

  /** The full entity (with its `related` class features and subclasses), cached per campaign+uid. */
  async entity(campaignId: string, uid: string): Promise<RefEntityDto | null> {
    const key = `${campaignId}\n${uid}`;
    const cached = this.entityCache.get(key);
    if (cached) return cached;
    const dto = await firstValueFrom(
      this.http.get<RefEntityDto>(`${api.entity(uid)}?campaignId=${encodeURIComponent(campaignId)}`),
    ).catch(() => null);
    if (dto) this.entityCache.set(key, dto);
    return dto;
  }

  /** A kinds list (uid, name, summary), cached per campaign+kind. */
  private async list(campaignId: string, kind: string): Promise<RefListItem[]> {
    const key = `${campaignId}\n${kind}`;
    const cached = this.listCache.get(key);
    if (cached) return cached;
    const res = await firstValueFrom(
      this.http.get<{ items: RefListItem[] }>(`${api.list(kind)}?campaignId=${encodeURIComponent(campaignId)}`),
    ).catch(() => null);
    const items = res?.items ?? [];
    this.listCache.set(key, items);
    return items;
  }

  /** The language names the pickers offer: the campaign's visible language entities, deduplicated —
   * the list carries one row per source, so the same language (e.g. two printings) must appear once. */
  async languages(campaignId: string): Promise<string[]> {
    const names = (await this.list(campaignId, 'language')).map((i) => i.name).filter(Boolean);
    return [...new Set(names)];
  }

  /** The optional-feature entities with their `featureType` — the C-8 offer lists resolve against these. */
  async optionalFeatures(campaignId: string): Promise<ResolvedEntity[]> {
    const items = await this.list(campaignId, 'optionalfeature');
    return items.map((item) => stubEntity('optionalfeature', item.uid, item.name, '', { featureType: asArray(item.summary?.['featureType']) }));
  }

  /** The feat entities with their 2024 `category` — the origin and fighting-style feat offers filter on it. */
  async feats(campaignId: string): Promise<{ uid: string; name: string; categories: string[] }[]> {
    const items = await this.list(campaignId, 'feat');
    return items.map((item) => ({ uid: item.uid, name: item.name, categories: asArray(item.summary?.['category'] as string | string[] | null).filter((c): c is string => typeof c === 'string') }));
  }
}
