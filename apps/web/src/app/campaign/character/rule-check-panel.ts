import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import type { RuleCheck } from './builder-check';

/**
 * The rule-check panel (task C3.2; docs/design/character-builder-ui.md §3, D6–D9): one list in three
 * fixed groups — technical errors `✕`, warnings `△`, markers `◇` — every entry a button whose action is
 * to FOCUS the offending field (never to fix it), navigating to its step first when needed (a step
 * change: the builder applies D23's focus and announcement). Under D11 warn-only the panel informs and
 * disables nothing; the persisted-warning footer states the honesty mechanism (D9): what the engine
 * could not vouch for stays visible on the saved sheet.
 *
 * The panel itself is NOT a live region and never takes focus: the builder mirrors the counts sentence
 * into the page's polite live region (D8). On phones it is the always-visible block under the step
 * title, collapsible to its counts line (D22).
 */
@Component({
  selector: 'cn-rule-check-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="rounded-xl border border-line bg-panel text-sm"
      aria-labelledby="cn-check-title"
      [class.p-3]="open() || !collapsible()"
      [class.px-3]="!open() && collapsible()"
      [class.py-2]="!open() && collapsible()"
    >
      <div class="flex min-h-[44px] items-center gap-2">
        <h3 id="cn-check-title" class="text-xs font-semibold tracking-wide text-muted uppercase">Rule check</h3>
        <span class="min-w-0 [overflow-wrap:anywhere]">{{ counts() }}</span>
        @if (collapsible()) {
          <button
            type="button"
            class="cn-btn ml-auto shrink-0"
            [attr.aria-expanded]="open()"
            aria-controls="cn-check-body"
            (click)="open.set(!open())"
          >{{ open() ? 'Hide' : 'Show' }}<span class="sr-only"> the rule-check list</span></button>
        }
      </div>
      @if (open() || !collapsible()) {
        <div id="cn-check-body" class="mt-1 space-y-2">
          @if (check().technical.length) {
            <div>
              <h4 class="text-xs font-semibold text-muted uppercase">Errors</h4>
              <ul class="mt-1 space-y-1">
                @for (e of check().technical; track e.message) {
                  <li>
                    <button type="button" class="cn-btn min-h-[44px] w-full items-start text-left [overflow-wrap:anywhere]" (click)="focusEntry(e)">
                      <span aria-hidden="true">✕</span>
                      <span class="min-w-0">{{ e.message }}</span>
                    </button>
                  </li>
                }
              </ul>
            </div>
          }
          @if (check().warnings.length) {
            <div>
              <h4 class="text-xs font-semibold text-muted uppercase">Warnings</h4>
              <ul class="mt-1 space-y-1">
                @for (w of check().warnings; track w.message) {
                  <li>
                    <button
                      type="button"
                      class="cn-btn min-h-[44px] w-full items-start text-left [overflow-wrap:anywhere]"
                      [title]="w.field ? 'Go to ' + w.field : 'No field to focus'"
                      (click)="focusEntry(w)"
                    >
                      <span aria-hidden="true">△</span>
                      <span class="min-w-0">{{ w.message }}</span>
                    </button>
                  </li>
                }
              </ul>
            </div>
          }
          @if (check().markers.length) {
            <div>
              <h4 class="text-xs font-semibold text-muted uppercase">Marks</h4>
              <ul class="mt-1 space-y-1">
                @for (m of check().markers; track m.message) {
                  <li>
                    <button
                      type="button"
                      class="cn-btn min-h-[44px] w-full items-start text-left [overflow-wrap:anywhere]"
                      [title]="m.field ? 'Go to ' + m.field : 'No field to focus'"
                      (click)="focusEntry(m)"
                    >
                      <span aria-hidden="true">◇</span>
                      <span class="min-w-0">{{ m.message }}</span>
                    </button>
                  </li>
                }
              </ul>
            </div>
          }
          @if (!check().technical.length && !check().warnings.length && !check().markers.length) {
            <p class="text-muted">Nothing the engine could not vouch for.</p>
          }
          @if (check().warnings.length) {
            <p class="border-t border-line pt-2 text-xs text-muted" title="D9: warnings persist on the saved sheet as △ chips">
              Warnings stay on the sheet.
            </p>
          }
          <details class="text-xs text-muted">
            <summary class="flex min-h-[44px] cursor-pointer items-center gap-x-2"><span class="cn-chevron" aria-hidden="true">▸</span>What the marks mean</summary>
            <ul class="mt-1 space-y-1 pb-1">
              <li><span aria-hidden="true">✕</span> A technical error — an unknown reference or a malformed, out-of-range value. The only mark that stops a save.</li>
              <li><span aria-hidden="true">△</span> A warning — a rule the engine checked and the build breaks, a choice still to make, or a choice the data leaves "by hand". A warning never refuses a build; it stays on the sheet.</li>
              <li><span aria-hidden="true">◇</span> A mark — a value typed by hand that the engine could not check ("not checked").</li>
            </ul>
          </details>
        </div>
      }
    </section>
  `,
})
export class RuleCheckPanel {
  /** The grouped findings of the local validator run. */
  readonly check = input.required<RuleCheck>();
  /** Below `lg` the panel is the collapsible block under the step title (D22). */
  readonly collapsible = input(false);
  /** The counts line shown beside the title (`2 warnings · 1 marker`). */
  readonly counts = input('');

  /** An entry was activated: the builder navigates to the field's step and focuses its control. */
  readonly focusField = output<{ field: string | null; anchor: string | null }>();

  /** The panel owns its collapsed state; nothing here ever moves focus (D8). */
  // Collapsed on the phone first render (D22: the block under the title shows its counts line until
  // opened); the desktop rail is never collapsible, so its list renders regardless of this value.
  protected readonly open = signal(false);

  protected focusEntry(entry: { field: string | null; anchor: string | null }) {
    this.focusField.emit(entry);
  }
}
