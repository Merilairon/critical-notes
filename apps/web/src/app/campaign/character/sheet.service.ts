import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/http.interceptor';
import type { OptionsDto, SheetDto } from './sheet-view';

/** The tracking section of a sheet update (D14): every field optional; the route writes a `character_tracking` revision when only tracking changed. */
export interface TrackingInput {
  deathSaves?: { successes: number; failures: number };
  conditions?: { uid: string; note?: string }[];
  exhaustion?: number;
  concentration?: string;
}

/** The rest spends of a sheet update (C3.4): partial — an omitted field keeps its stored value; each spend is validated against the derived maxima. */
export interface RestSpendInput {
  slots?: number[];
  pact?: number;
  hitDice?: { classUid: string; spent: number }[];
  resources?: { classUid: string; key: string; spent: number }[];
}

/** The 409 the sheet routes answer: the current sheet travels with it (the player projection applied). */
export class StaleSheetError extends Error {
  constructor(readonly current: SheetDto | null, message: string) {
    super(message);
  }
}

/** The PDF export contract of task C5.3 (`GET .../pages/:pid/sheet.pdf?size=…&pages=…`). */
export interface SheetPdfQuery {
  size: 'a4' | 'letter';
  pages: string;
}

/** 1.6.3 (D52): the classSpells cache entries' lifetime — an entry this old is purged on the next ask. */
const CLASS_SPELLS_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * The character API client of the sheet section (task C3.1): the sheet read (`{sheet, drift}`), the tracking
 * writes (one route, one write path — the server owns the permission rule), the builder's options (spell and
 * condition names; identifiers only) and the PDF download. The PDF route lands with C5.3; this method is the
 * one seam the unit and browser tests mock.
 */
@Injectable({ providedIn: 'root' })
export class SheetService {
  private readonly http = inject(HttpClient);

  private base(campaignId: string) {
    return `/api/campaigns/${encodeURIComponent(campaignId)}`;
  }

  /** `GET .../pages/:pid/sheet` — `sheet` is null for a legacy character (no sheet row yet). */
  async read(campaignId: string, pageId: string): Promise<{ sheet: SheetDto | null; drift: boolean }> {
    return firstValueFrom(this.http.get<{ sheet: SheetDto | null; drift: boolean }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/sheet`));
  }

  /** The builder's option lists (C2.2): spell and condition names of the campaign's visible sources, never rule text.
   * 1.6.2 (C7.2): with `classUid`, the answer also carries that class's own spell list with levels (`classSpells`). */
  async options(campaignId: string, classUid?: string): Promise<OptionsDto> {
    const query = classUid ? `?classUid=${encodeURIComponent(classUid)}` : '';
    return firstValueFrom(this.http.get<OptionsDto>(`${this.base(campaignId)}/options${query}`));
  }

  /** 1.6.3 (C8.6): one class's own spell list with levels (C7.2's `classSpells`) — the single fetch home
   * for the sheet editor's and the tracking band's consumers (the re-prepare editors and the band's
   * cantrip-swap flow) instead of each component keeping its own cache; the builder's fetch, entangled
   * with its class-switch race handling, is out of C8.6's scope and keeps its own. Cached per
   * campaign+class, in-flight promises included, so two consumers asking at once share one request; a
   * failure evicts the entry so the next ask retries, exactly like the per-component caches behaved.
   * 1.6.3 (D52, the C8.6 review-round residual): entries carry a 5-minute TTL — every ask purges the
   * expired entries first (the asked one is evicted and refetched); an entry lives at most one TTL past
   * its insert and is gone after the next ask, so both the app-lifetime growth and the mid-session
   * staleness of the root-provided service's map are bounded (the server stays the write authority,
   * D11). An in-flight entry older than the TTL is purged too: a fetch that slow is pathological, and
   * the duplicate request is harmless. */
  private readonly classSpellsCache = new Map<
    string,
    { at: number; promise: Promise<readonly { uid: string; name: string; level: number }[]> }
  >();

  async classSpells(campaignId: string, classUid: string): Promise<readonly { uid: string; name: string; level: number }[]> {
    const key = `${campaignId}\n${classUid}`;
    const now = Date.now();
    for (const [k, entry] of this.classSpellsCache) {
      if (now - entry.at >= CLASS_SPELLS_CACHE_TTL_MS) this.classSpellsCache.delete(k);
    }
    const cached = this.classSpellsCache.get(key);
    if (cached) return cached.promise;
    const pending = this.options(campaignId, classUid).then((res) => res.classSpells ?? []);
    this.classSpellsCache.set(key, { at: now, promise: pending });
    // Failure eviction — guarded so a late rejection of an entry the TTL sweep already replaced
    // cannot evict its successor.
    pending.catch(() => {
      if (this.classSpellsCache.get(key)?.promise === pending) this.classSpellsCache.delete(key);
    });
    return pending;
  }

  /**
   * A tracking edit: optimistic nothing (tracker D6) — the caller shows a busy state and re-renders from the
   * answer. A stale revision is a 409 whose body carries the current sheet; it is thrown as `StaleSheetError`
   * so the band can show the fresh values without a second request. The write is never auto-replayed.
   */
  async updateTracking(campaignId: string, pageId: string, revision: number, tracking: TrackingInput): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(this.http.patch<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/sheet`, {
        revision,
        tracking,
      }));
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /** The GM notes (D18): a GM-only write on the same route; refused for players by the server. */
  async updateGmNotes(campaignId: string, pageId: string, revision: number, gmNotes: string): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(this.http.patch<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/sheet`, {
        revision,
        gmNotes,
      }));
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /**
   * A rest spend (C3.4): the same sheet-update route as tracking, the lighter `character_tracking` line
   * (D24). Partial input — the caller sends the whole array of the pool it stepped, the omitted pools keep
   * their stored values. A spend beyond the derived maximum is the server's readable 400; a stale revision
   * is the 409 whose current sheet travels with it.
   */
  async updateRest(campaignId: string, pageId: string, revision: number, rest: RestSpendInput): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(this.http.patch<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/sheet`, {
        revision,
        rest,
      }));
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /**
   * A short or long rest (C3.4): one write path, the same permission as every sheet write, the recovery the
   * ruleset declares applied server-side. A stale revision is the 409 with the current sheet; the rest is
   * never auto-replayed. 1.6.2 (C7.5, D37a): a long rest may carry a wholesale `prepared` list — stored in
   * the same transaction as the recovery; without it the body is exactly today's `{type, revision}`.
   * 1.6.3 (C8.4, D41): or `preparedByClass` — wholesale per-class lists under the per-class gate; the
   * server materialises a legacy flat list first (its warning rides), so the web never migrates silently.
   * 1.6.3 (C8.5, D45): or a wholesale `cantrips` list — the surveyed long-rest cantrip replacement,
   * gated server-side on the class-data marker.
   */
  async takeRest(
    campaignId: string,
    pageId: string,
    revision: number,
    type: 'short' | 'long',
    prepared?: string[],
    preparedByClass?: Record<string, string[]>,
    cantrips?: string[],
  ): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/rest`, {
          type,
          revision,
          ...(prepared !== undefined ? { prepared } : {}),
          ...(preparedByClass !== undefined ? { preparedByClass } : {}),
          ...(cantrips !== undefined ? { cantrips } : {}),
        }),
      );
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /**
   * 1.6.3 (C8.3/C8.4, D41/D48): the standalone re-prepare — wholesale per-class lists through
   * `POST .../reprepare`, no rest taken. The server gates each sent key per class from the fresh
   * derivation and materialises a legacy flat list first (its honest warning rides), so the editor
   * never migrates a multiclass flat list silently. A stale revision is the 409 with the current
   * sheet; the write is never auto-replayed.
   */
  async reprepare(campaignId: string, pageId: string, revision: number, preparedByClass: Record<string, string[]>): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/reprepare`, { revision, preparedByClass }),
      );
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /**
   * The builder's save of a NEW character (task C3.2; C2.2): the PC page and its sheet in one
   * transaction, the facet write-through already done when the answer arrives. A technical build error
   * is a 400 whose details carry the field list; the caller shows it inline and retries.
   */
  async create(campaignId: string, input: { title?: string; build: unknown; playerUserId?: string | null }): Promise<{ page: { id: string }; sheet: SheetDto }> {
    return firstValueFrom(
      this.http.post<{ page: { id: string }; sheet: SheetDto }>(`${this.base(campaignId)}/characters`, input),
    );
  }

  /**
   * The builder's save over an EXISTING page ("Build this character", task C3.2): a full re-validation
   * and one new revision through the same sheet-update route. The legacy facet fields the sheet never
   * owns (`hpCurrent`, `hpTemp`, `inspiration`, `playerName`) are untouched by the write. A stale
   * revision is a 409; the current sheet travels with it when the server has one.
   */
  async saveBuild(campaignId: string, pageId: string, revision: number, build: unknown): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(
        this.http.patch<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/sheet`, { revision, build }),
      );
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /** The page's current revision — the stale check of a legacy character's first build compares against it. */
  async pageRevision(campaignId: string, pageId: string): Promise<number> {
    const page = await firstValueFrom(this.http.get<{ revision: number }>(`/api/campaigns/${encodeURIComponent(campaignId)}/pages/${encodeURIComponent(pageId)}`));
    return page.revision;
  }

  /**
   * The level-up plan (C4.1): the server computes it over the campaign's visible content, so every list
   * it offers (subclasses, the class's spells, invocations, pacts) is policy-safe by construction.
   * C4.2: the answer also carries whether the character is in a running combat, for the wizard's warning.
   */
  async levelUpPreview(campaignId: string, pageId: string, classUid: string): Promise<{ plan: unknown; inRunningCombat: boolean }> {
    return firstValueFrom(
      this.http.post<{ plan: unknown; inRunningCombat: boolean }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/level-up/preview`, { classUid }),
    );
  }

  /** One level-up (C4.1): the wizard's confirmed choices; a 409 carries the current sheet (the choices are kept, never replayed). */
  async levelUp(campaignId: string, pageId: string, revision: number, choices: unknown): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/level-up`, { revision, choices }),
      );
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /**
   * Undo of the latest level-up (C4.2): the sheet revision the client saw and the page revision of the
   * level-up being undone (the log entry's stamp). A 409 carries the current sheet; a 400 is the server's
   * readable refusal (no level-up, an older one, or a sheet edited after it).
   */
  async undoLevelUp(campaignId: string, pageId: string, revision: number, levelUpRevision: number): Promise<SheetDto> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ sheet: SheetDto }>(`${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/level-up/undo`, { revision, levelUpRevision }),
      );
      return res.sheet;
    } catch (err) {
      throw staleOrRethrow(err);
    }
  }

  /**
   * The PDF download (C5.3's route, built in parallel): one `fetch` so the response is a file, not Angular JSON.
   * Throws with the server's readable message on any failure (permission, rate limit, a clamped-empty `pages` value).
   */
  async exportPdf(campaignId: string, pageId: string, query: SheetPdfQuery): Promise<void> {
    const url = `${this.base(campaignId)}/pages/${encodeURIComponent(pageId)}/sheet.pdf?size=${query.size}&pages=${encodeURIComponent(query.pages)}`;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `${res.status} ${res.statusText}`);
    }
    const name = contentDispositionName(res.headers.get('Content-Disposition')) ?? 'character-sheet.pdf';
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href));
  }
}

/** `attachment; filename="..."` → the file name, decoded; null when absent. */
export function contentDispositionName(header: string | null): string | null {
  if (!header) return null;
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)"?/i.exec(header);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1] ?? null;
  }
}

function staleOrRethrow(err: unknown): unknown {
  if (err instanceof HttpErrorResponse && err.status === 409) {
    const current = (err.error as { details?: { current?: unknown } } | null)?.details?.current;
    // The sheet routes answer 409 with the current sheet, but a page write racing the route answers with
    // the page instead (pages.update's own conflict). Only a sheet-shaped payload is adopted; anything
    // else becomes null, and onStale refetches rather than adopting a page as a sheet.
    const sheet =
      current && typeof current === 'object' && 'build' in current && 'derived' in current ? (current as SheetDto) : null;
    throw new StaleSheetError(sheet, errorMessage(err));
  }
  throw err;
}

