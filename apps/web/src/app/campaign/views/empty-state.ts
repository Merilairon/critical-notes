import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { CampaignStore } from '../campaign.store';

/**
 * The per-view empty state (release 1.7, task I10.2, D61 copy table; docs/design/onboarding.md §3): the copy
 * names the one action that fills the view, and the action button runs the view's own create flow. The
 * action shows for game masters only — players cannot create pages, so they see the copy alone.
 */
@Component({
  selector: 'cn-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="rounded-lg border border-line bg-panel px-4 py-6 text-center" data-empty-state>
    <p class="text-sm text-muted">{{ copy() }}</p>
    @if (actionLabel() && store.isGm()) {
      <button type="button" class="mt-3 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink touch:min-h-[44px]" (click)="action.emit()">{{ actionLabel() }}</button>
    }
  </div>`,
})
export class EmptyState {
  /** The empty-state copy (the D61 table words it per view). */
  readonly copy = input.required<string>();
  /** The action's label; empty means copy only. */
  readonly actionLabel = input('');
  /** Runs the view's own create flow. */
  readonly action = output<void>();
  protected readonly store = inject(CampaignStore);
}
