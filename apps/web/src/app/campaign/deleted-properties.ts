import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { TRASH_RETENTION_DAYS, type PropertyTrashDto } from '@cn/shared';
import { firstValueFrom } from 'rxjs';
import { ConfirmService } from '../core/confirm.service';
import { errorMessage } from '../core/http.interceptor';
import { CampaignStore } from './campaign.store';

const RETENTION_DAYS = TRASH_RETENTION_DAYS;
const DAY_MS = 86_400_000;

/** GM-only list of deleted property definitions, with Restore and Delete permanently (campaign settings). */
@Component({
  selector: 'cn-deleted-properties',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `<div role="status" class="text-sm">{{ status() }}</div>
    <div role="alert" class="text-sm text-accent">{{ actionError() }}</div>
    @if (loading()) {
      <p role="status" class="mt-2 text-muted">Loading…</p>
    } @else if (loadError(); as e) {
      <p role="alert" class="mt-2">{{ e }}</p>
      <button type="button" class="mt-2 rounded-md border border-line px-3 py-1.5 hover:border-accent" (click)="load()">Try again</button>
    } @else if (!items().length) {
      <p class="mt-2 text-sm text-muted">No deleted properties. A property deleted from a page's property panel shows up here for {{ retention }} days.</p>
    } @else {
      <ul class="mt-2 space-y-2" aria-label="Deleted properties">
        @for (it of items(); track it.id) {
          <li class="flex flex-col gap-2 rounded-lg border border-line p-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="min-w-0">
              <p class="font-semibold break-words">{{ it.label }} <span class="font-mono text-xs font-normal text-muted">({{ it.key }})</span></p>
              <p class="text-sm" [class]="daysLeft(it) <= 3 ? 'text-accent' : 'text-muted'">
                <time [attr.datetime]="iso(it)" [title]="it.deletedAt | date: 'medium'">
                  {{ deletedText(it) }} · {{ purgeText(it) }}
                </time>
              </p>
            </div>
            <div class="flex gap-2">
              <button type="button" data-action="restore" class="rounded-md border border-line px-3 py-2.5 hover:border-accent aria-disabled:opacity-60 sm:py-1.5" [attr.aria-label]="'Restore: ' + it.label" [attr.aria-disabled]="busy() === it.id || null" [attr.aria-busy]="busy() === it.id || null" (click)="restore(it)">Restore</button>
              <button type="button" data-action="purge" class="rounded-md border border-line px-3 py-2.5 text-accent hover:border-accent aria-disabled:opacity-60 sm:py-1.5" [attr.aria-label]="'Delete permanently: ' + it.label" [attr.aria-disabled]="busy() === it.id || null" [attr.aria-busy]="busy() === it.id || null" (click)="purge(it)">Delete permanently</button>
            </div>
          </li>
        }
      </ul>
    }`,
})
export class DeletedProperties {
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(CampaignStore);
  private readonly http = inject(HttpClient);

  protected readonly retention = RETENTION_DAYS;
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly actionError = signal('');
  protected readonly status = signal('');
  protected readonly busy = signal<string | null>(null);
  private readonly entries = signal<PropertyTrashDto[]>([]);
  /** Newest deletion first. */
  protected readonly items = computed(() => [...this.entries()].sort((a, b) => b.deletedAt - a.deletedAt));

  constructor() {
    effect(() => {
      const id = this.store.id();
      if (id && this.store.isGm()) untracked(() => void this.load());
    });
    // A restore through the Undo toast (or another tab) can empty the list behind us
    effect(() => {
      const defs = this.store.propertyDefs();
      untracked(() => {
        const restored = this.entries().filter((e) => defs.some((d) => d.id === e.id));
        if (restored.length) this.entries.update((list) => list.filter((e) => !restored.some((r) => r.id === e.id)));
      });
    });
  }

  private url(path: string) {
    return `/api/campaigns/${this.store.id()}${path}`;
  }

  protected async load(silent = false) {
    if (!silent) this.loading.set(true);
    this.loadError.set(null);
    try {
      this.entries.set((await firstValueFrom(this.http.get<{ items: PropertyTrashDto[] }>(this.url('/properties/trash')))).items);
    } catch (err) {
      this.loadError.set(errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  protected iso(it: PropertyTrashDto) {
    return new Date(it.deletedAt).toISOString();
  }
  private ageDays(it: PropertyTrashDto) {
    return Math.max(0, Math.floor((Date.now() - it.deletedAt) / DAY_MS));
  }
  protected daysLeft(it: PropertyTrashDto) {
    return Math.max(0, RETENTION_DAYS - this.ageDays(it));
  }
  protected deletedText(it: PropertyTrashDto) {
    const d = this.ageDays(it);
    return `Deleted ${d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`}`;
  }
  protected purgeText(it: PropertyTrashDto) {
    const d = this.daysLeft(it);
    return d === 0 ? 'purged today' : d === 1 ? 'purged tomorrow' : `purged in ${d} days`;
  }

  protected async restore(it: PropertyTrashDto) {
    if (this.busy()) return;
    this.busy.set(it.id);
    this.actionError.set('');
    try {
      await firstValueFrom(this.http.post(this.url(`/properties/${it.id}/restore`), {}));
      this.store.clearUndoPropertyFor(it.id);
      await this.store.reloadProperties();
      this.status.set(`Restored the property "${it.label}".`);
      this.entries.update((list) => list.filter((e) => e.id !== it.id));
    } catch (err) {
      if (err instanceof HttpErrorResponse && (err.status === 404 || err.status === 400)) {
        this.status.set(`"${it.label}" is no longer in the trash.`);
        this.entries.update((list) => list.filter((e) => e.id !== it.id));
        void this.load(true);
      } else {
        this.actionError.set(errorMessage(err));
      }
    } finally {
      this.busy.set(null);
    }
  }

  protected async purge(it: PropertyTrashDto) {
    if (this.busy()) return;
    const what = `"${it.label}" and its value on every page`;
    if (!(await this.confirm.ask({ title: 'Delete permanently?', message: `Permanently delete ${what}? This cannot be undone.`, confirmLabel: 'Delete permanently' }))) return;
    if (this.busy()) return; // another row started while the question was open
    this.busy.set(it.id);
    this.actionError.set('');
    try {
      await firstValueFrom(this.http.delete(this.url(`/properties/${it.id}/purge`)));
      this.store.clearUndoPropertyFor(it.id);
      this.status.set(`Permanently deleted "${it.label}".`);
      this.entries.update((list) => list.filter((e) => e.id !== it.id));
    } catch (err) {
      if (err instanceof HttpErrorResponse && (err.status === 404 || err.status === 400)) {
        this.status.set(`"${it.label}" is no longer in the trash.`);
        this.entries.update((list) => list.filter((e) => e.id !== it.id));
        void this.load(true);
      } else {
        this.actionError.set(errorMessage(err));
      }
    } finally {
      this.busy.set(null);
    }
  }
}
