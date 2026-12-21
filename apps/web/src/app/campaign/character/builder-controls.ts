import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { fieldWarnings, type RuleCheck } from './builder-check';

/**
 * The shared builder controls (1.6.2, C7.3): the inline field notes and the checkbox row, extracted from
 * builder-steps.ts so the shared spell pick-list (spell-pick-list.ts) can consume them without a
 * circular import between the step components and the pick-list.
 */

/**
 * The inline notes of one field (§10.2): a warning is rendered on its field FIRST — the `△` glyph plus
 * the message as a labelled `<p>` referenced by `aria-describedby`. Technical errors add `aria-invalid`
 * on the field itself (the only case it is set, D7); warnings and markers never do.
 */
@Component({
  selector: 'cn-bld-fieldnotes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (note of notes(); track note.message) {
      <p class="mt-0.5 text-xs [overflow-wrap:anywhere]" [id]="id() + '-' + $index" [attr.data-kind]="note.kind">
        <span aria-hidden="true">{{ note.kind === 'error' ? '✕' : note.kind === 'warning' ? '△' : '◇' }}</span>
        {{ note.message }}
      </p>
    }
  `,
})
export class BldFieldNotes {
  readonly check = input.required<RuleCheck>();
  /** The build field these notes belong to (`baseAbilities`, `baseAbilities.str`, …). */
  readonly field = input.required<string>();
  protected readonly id = computed(() => `cn-bld-note-${this.field().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  protected readonly notes = computed(() => fieldWarnings(this.check(), this.field()));
}

/** One label row of a checkbox list: the 44 px touch target contains the input (phone-layout D4/D5). */
@Component({
  selector: 'cn-bld-check',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="flex min-h-[44px] items-center gap-2 rounded px-1 text-sm touch:py-2">
      <input
        type="checkbox"
        class="size-6 shrink-0 accent-[var(--accent)]"
        [checked]="checked()"
        [disabled]="disabled()"
        (change)="toggled.emit($any($event.target).checked)"
      />
      <span class="min-w-0 [overflow-wrap:anywhere]">{{ label() }}</span>
    </label>
  `,
})
export class BldCheck {
  readonly label = input.required<string>();
  readonly checked = input(false);
  readonly disabled = input(false);
  readonly toggled = output<boolean>();
}
