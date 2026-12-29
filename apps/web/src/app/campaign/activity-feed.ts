/**
 * The campaign activity feed (release 1.7, task N2.3; docs/design/activity-feed.md, server task N2.2).
 * One section on the campaign overview, two contracts off the same endpoint (the server defaults the mode by
 * role): the DM feed — who changed what recently — and the player's "what's new since your last visit".
 * Entries carry titles and metadata only, never bodies. Live arrival rides the existing signals —
 * `LiveService.pageUpdated` (every committed page write since N2.4/D62: regular edits GM-only, sheet writes to
 * their visible audience), `LiveService.newPages` (shares, players) and the
 * store's page tree (reloads on shares, reveals and resyncs, GMs) — each a refetch of the feed's head merged
 * by entry key: the event payloads are pointers, so nothing is fabricated client-side, and this file stays out
 * of the stream code.
 * Honest limits, stated in the copy (design section 4): quick successive saves fold into one entry, and the
 * feed reaches only as far back as the page history retains.
 */
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/http.interceptor';
import { CampaignStore } from './campaign.store';
import { whenText } from './history-panel';
import { LiveService } from './live/live.service';

/** One row of `GET /api/campaigns/:cid/activity` (metadata only; mirrors the server's ActivityEntry). */
export interface ActivityEntry {
  at: number;
  pageId: string;
  pageTitle: string;
  pageType: string;
  cause: string;
  revision: number;
  author: { id: string; displayName: string } | null;
  source: 'web' | 'player' | 'mcp' | 'system';
  tokenName: string | null;
}

export interface ActivityFeed {
  entries: ActivityEntry[];
  nextCursor: string | null;
  /** Player mode only: the marker value the entries are "new since". */
  since: number | null;
}

const PAGE_SIZE = 50;
/** Live arrivals prepend to the loaded head; the list is capped so a long session cannot grow it without bound. */
const MAX_HELD = 100;

/** The feed reads as "<who> <verb> <page>": the RevisionCause vocabulary as verbs (design section 2). */
const CAUSE_VERB: Record<string, string> = {
  create: 'created',
  edit: 'edited',
  restore: 'restored',
  template_sync: 'synced from its template',
  template_apply: 'created from a template',
  edition_migration: 'migrated to the new edition',
  import: 'imported',
  tracker: 'updated in combat',
  character: 'edited the character',
  level_up: 'leveled up',
  character_undo: 'undid a character change',
  character_tracking: 'updated during play',
  baseline: 'earlier version',
};

const key = (e: ActivityEntry) => `${e.pageId}:${e.revision}:${e.at}`;

/** Who made the change, with the same labels as the history panel's whoText (kept local to this file's set). */
function who(e: ActivityEntry): string {
  const name = e.author ? e.author.displayName : 'Deleted user';
  if (e.source === 'player') return `${name} (player)`;
  if (e.source === 'mcp') return `${name} via AI assistant (${e.tokenName ?? 'deleted token'})`;
  return name;
}

@Component({
  selector: 'cn-activity-feed',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mt-6" aria-labelledby="cn-activity-heading">
      <h2 id="cn-activity-heading" class="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
        {{ heading() }}
      </h2>
      @if (error()) {
        <p class="rounded-lg border border-line bg-panel px-3 py-2 text-sm" role="alert">
          Could not load the activity. <button type="button" class="underline touch:min-h-[44px]" (click)="reload()">Try again</button>
        </p>
      } @else if (loading()) {
        <p class="text-sm text-muted">Loading activity…</p>
      } @else {
        <ul class="divide-y divide-line rounded-lg border border-line bg-panel">
          @for (e of entries(); track key(e)) {
            <li class="px-3 py-2">
              <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span class="min-w-0 [overflow-wrap:anywhere]">{{ who(e) }}</span>
                <span class="text-muted">{{ verb(e) }}</span>
                <a class="inline-flex min-w-0 items-center font-medium [overflow-wrap:anywhere] hover:underline touch:min-h-[44px] touch:min-w-[44px]" [routerLink]="['/c', store.id(), 'p', e.pageId]">{{ e.pageTitle }}</a>
                <time class="shrink-0 text-xs text-muted" [attr.datetime]="iso(e.at)" [title]="iso(e.at)">{{ when(e.at) }}</time>
              </div>
            </li>
          } @empty {
            <li class="px-3 py-3 text-sm text-muted">
              {{ emptyText() }}
            </li>
          }
        </ul>
        @if (nextCursor()) {
          <button type="button" class="mt-2 rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" [disabled]="loadingMore()" (click)="loadMore()">
            {{ loadingMore() ? 'Loading…' : 'Older activity' }}
          </button>
        }
        @if (moreError()) {
          <p class="mt-1 text-sm text-muted" role="alert">Could not load older activity. {{ moreError() }}</p>
        }
        <p class="mt-2 text-xs text-muted">Quick successive saves appear as one entry, and the feed reaches only as far back as the page history keeps.</p>
      }
    </section>
  `,
})
export class ActivityFeedComponent {
  protected readonly store = inject(CampaignStore);
  private readonly http = inject(HttpClient);
  private readonly live = inject(LiveService);

  protected readonly entries = signal<ActivityEntry[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  /** Player mode only: the window start the server returned — the marker value before this read moved it.
   *  `undefined` until the first load settles (a returning player must not briefly see the implicit copy). */
  protected readonly since = signal<number | null | undefined>(undefined);
  protected readonly loading = signal(true);
  protected readonly loadingMore = signal(false);
  protected readonly error = signal<string | null>(null);
  /** A pagination failure, shown beside the button — never replacing the loaded feed (G10.1 review). */
  protected readonly moreError = signal<string | null>(null);

  protected readonly key = key;
  protected readonly who = who;
  protected readonly verb = (e: ActivityEntry) => CAUSE_VERB[e.cause] ?? 'changed';
  protected readonly when = (ms: number) => whenText(ms);
  protected readonly iso = (ms: number) => new Date(ms).toISOString();
  /** 1.7.1 T5: the player's heading names the honest window the server returned, not an implicit "last visit".
   *  While the first load is in flight no window is known yet, so the heading stays neutral. */
  protected readonly heading = () => {
    if (this.store.isGm()) return 'Activity';
    const s = this.since();
    if (s === undefined) return "What's new";
    return s === null ? "What's new since your last visit" : `What's new since ${whenText(s)}`;
  };
  protected readonly emptyText = () => {
    if (this.store.isGm()) return 'No activity yet — new pages and edits will show here.';
    const s = this.since();
    // Rendered only once the owning load settled (a stale load cannot clear loading, see load()); an
    // undefined here would need the campaign to switch between the id check and the render — treat it as
    // the never-read case rather than claim a window that was never returned.
    return s === null || s === undefined ? 'Nothing new since your last visit.' : `Nothing new since ${whenText(s)}.`;
  };

  private loaded = false;
  private refreshing = false;
  private pendingRefresh = false;
  private lastSeq = 0;
  private lastNewPages: ReadonlySet<string>;
  private lastPages: readonly unknown[];

  constructor() {
    this.lastNewPages = this.live.newPages();
    this.lastPages = this.store.pages();
    // (Re)load when the campaign changes
    effect(() => {
      const id = this.store.id();
      if (id) untracked(() => void this.load(id));
    });
    // Live arrival: only on a CHANGE of the stream signals (the first run sees the initial values)
    effect(() => {
      const seq = this.live.pageUpdated()?.seq ?? 0;
      const newPages = this.live.newPages();
      const changed = seq !== this.lastSeq || newPages !== this.lastNewPages;
      this.lastSeq = seq;
      this.lastNewPages = newPages;
      if (changed && this.loaded) untracked(() => void this.refresh());
    });
    // The page tree reloading (shares, reveals, resyncs, own writes) is the GM's live signal
    effect(() => {
      const pages = this.store.pages();
      const changed = pages !== this.lastPages;
      this.lastPages = pages;
      if (changed && this.loaded) untracked(() => void this.refresh());
    });
  }

  protected reload() {
    const id = this.store.id();
    if (id) void this.load(id);
  }

  private url(id: string, q = '') {
    return `/api/campaigns/${id}/activity${q}`;
  }

  private async load(id: string) {
    this.loading.set(true);
    this.error.set(null);
    this.moreError.set(null);
    try {
      const feed = await firstValueFrom(this.http.get<ActivityFeed>(this.url(id, `?limit=${PAGE_SIZE}`)));
      if (this.store.id() !== id) return; // G10.1 review: a slow answer for campaign A must not land on B
      this.entries.set(feed.entries);
      this.nextCursor.set(feed.nextCursor);
      // The window start belongs to the loaded head; live refreshes prepend within it, so it is not moved here
      this.since.set(feed.since);
      this.loaded = true;
    } catch (e) {
      // A stale answer (the campaign switched mid-flight) must not land its error on the new campaign either
      if (this.store.id() === id) this.error.set(errorMessage(e));
    } finally {
      // Only the load that owns the current campaign clears the flag: a stale load's finally must not
      // clobber a newer load's loading=true (1.7.1 review minor — it exposed the empty state mid-load).
      if (this.store.id() === id) this.loading.set(false);
    }
  }

  /** The head refetch of a live event: prepend what is new, deduplicated by entry key. */
  private async refresh() {
    if (this.refreshing) {
      this.pendingRefresh = true;
      return;
    }
    const id = this.store.id();
    if (!id) return;
    this.refreshing = true;
    try {
      const feed = await firstValueFrom(this.http.get<ActivityFeed>(this.url(id, `?limit=${PAGE_SIZE}`)));
      if (this.store.id() !== id) return; // G10.1 review: campaign switched mid-flight
      const held = new Set(this.entries().map(key));
      const fresh = feed.entries.filter((e) => !held.has(key(e)));
      if (fresh.length) this.entries.set([...fresh, ...this.entries()].slice(0, MAX_HELD));
      if (!this.nextCursor()) this.nextCursor.set(feed.nextCursor);
    } catch {
      /* a failed live refetch is not an error state: the next event or reload tries again */
    } finally {
      this.refreshing = false;
      if (this.pendingRefresh) {
        this.pendingRefresh = false;
        void this.refresh();
      }
    }
  }

  protected async loadMore() {
    const id = this.store.id();
    const before = this.nextCursor();
    if (!id || !before || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.moreError.set(null);
    try {
      const feed = await firstValueFrom(this.http.get<ActivityFeed>(this.url(id, `?limit=${PAGE_SIZE}&before=${encodeURIComponent(before)}`)));
      if (this.store.id() !== id) return; // G10.1 review: campaign switched mid-flight
      const held = new Set(this.entries().map(key));
      this.entries.set([...this.entries(), ...feed.entries.filter((e) => !held.has(key(e)))]);
      this.nextCursor.set(feed.nextCursor);
    } catch (e) {
      this.moreError.set(errorMessage(e)); // G10.1 review: a pagination failure must not replace the loaded feed
    } finally {
      this.loadingMore.set(false);
    }
  }
}
