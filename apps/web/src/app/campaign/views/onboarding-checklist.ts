import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { PAGE_TYPE_LABELS, type PageType } from '@cn/shared';
import { CampaignStore } from '../campaign.store';

/**
 * The first-run checklist (release 1.7, task I10.2, D59; docs/design/onboarding.md §2): three steps on the
 * campaign overview for a game master — create a session, create an NPC, invite a player — each a link into
 * the flow that already exists (the overview's quick-create, the settings page's invite form). Progress is
 * derived from real state, never stored flags: a step reads complete when its artifact exists (a session
 * page, an NPC page, a second member), so deletion honestly un-completes it. Dismissal is client-side
 * localStorage keyed per campaign + user, with the per-browser limit stated in the copy; the checklist
 * auto-hides once all three artifacts exist.
 */
@Component({
  selector: 'cn-onboarding-checklist',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (visible()) {
    <section class="mt-4 rounded-lg border border-line bg-panel p-4" aria-label="First-run checklist" data-onboarding>
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-sm font-semibold">Set up your campaign</h2>
        <button type="button" class="ml-auto rounded-md border border-line px-2 py-1 text-xs text-muted hover:border-accent touch:min-h-[44px]" (click)="dismiss()">
          Dismiss<span class="sr-only"> the checklist (remembered on this browser only)</span>
        </button>
      </div>
      <ol class="mt-2 flex flex-col gap-1.5">
        @for (step of steps(); track step.id) {
          <li class="flex flex-wrap items-center gap-2 text-sm" [attr.data-step]="step.id">
            @if (step.done) {
              <span class="cn-badge">Done</span>
              <span>{{ step.label }}</span>
            } @else {
              <button type="button" class="rounded-md border border-line px-2 py-1 hover:border-accent touch:min-h-[44px]" (click)="step.run()">{{ step.label }}</button>
              <span class="text-xs text-muted">{{ step.hint }}</span>
            }
          </li>
        }
      </ol>
      <p class="mt-2 text-xs text-muted">Progress follows what exists in the campaign. Dismissal is remembered on this browser only.</p>
    </section>
  }`,
})
export class OnboardingChecklist {
  protected readonly store = inject(CampaignStore);
  private readonly router = inject(Router);
  private readonly dismissed = signal(false);

  constructor() {
    // Members drive the invite step; load them for game masters (the same pattern as the page editor)
    effect(() => {
      if (this.store.isGm() && this.store.id()) void this.store.loadMembers().catch(() => undefined);
    });
    // Read the dismissal once the campaign and user are known
    effect(() => {
      const id = this.store.id();
      const me = this.store.myId();
      // G10.1 review: storage can throw (blocked cookies, private mode) — the checklist then simply reappears
      let dismissed = false;
      try {
        dismissed = !!id && !!me && localStorage.getItem(dismissKey(id, me)) === '1';
      } catch {
        // leave dismissed false
      }
      this.dismissed.set(dismissed);
    });
  }

  protected readonly steps = computed(() => {
    const pages = this.store.pages();
    const members = this.store.members();
    return [
      { id: 'session', label: 'Create a session', hint: 'A session page holds the night’s notes and recaps.', done: pages.some((p) => p.type === 'session'), run: () => this.create('session') },
      { id: 'npc', label: 'Create an NPC', hint: 'Add the innkeeper, the quest giver, the rival.', done: pages.some((p) => p.type === 'npc'), run: () => this.create('npc') },
      { id: 'invite', label: 'Invite a player', hint: 'Invite links live in the campaign settings.', done: members.length > 1, run: () => this.invite() },
    ];
  });
  protected readonly visible = computed(() => this.store.isGm() && !this.dismissed() && !this.steps().every((s) => s.done));

  /** The overview's quick-create flow: a page of the step's type, then straight into the editor. */
  protected async create(type: PageType) {
    const page = await this.store.createPage({ type, title: `New ${PAGE_TYPE_LABELS[type]}` });
    await this.router.navigate(['/c', this.store.id(), 'p', page.id]);
  }

  /** The members panel's invite flow lives on the settings page. */
  protected invite() {
    void this.router.navigate(['/c', this.store.id(), 'settings']);
  }

  protected dismiss() {
    const id = this.store.id();
    const me = this.store.myId();
    try {
      if (id && me) localStorage.setItem(dismissKey(id, me), '1');
    } catch {
      // Storage blocked: the dismissal lasts for this session only (G10.1 review)
    }
    this.dismissed.set(true);
  }
}

function dismissKey(campaignId: string, userId: string) {
  return `cn.onboarding.dismissed.${userId}.${campaignId}`;
}
