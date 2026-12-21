import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { fieldAnchor } from './builder-check';
import { BldCheck } from './builder-controls';

/**
 * The shared spell pick-list (1.6.2, C7.3, D16): one count-driven checkbox grid over a class spell list
 * with a slot-level filter — uid, name, level only, never rules text (§4). The builder's spells step
 * consumes it here; the sheet's re-prepare editor (C7.4) and the level-up step join in their own tasks.
 * The 44 px targets are BldCheck's (phone-layout D4/D5); a long list scrolls inside its own wrapper,
 * never the page (phone-layout D9). Unchecked boxes disable at the count — the validator stays the
 * warn-only authority (D11) for drafts and legacy builds that arrive over-count.
 */
@Component({
  selector: 'cn-spell-pick-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldCheck],
  template: `
    <fieldset class="mt-2" [id]="field() ? anchor() : null" tabindex="-1">
      <legend class="text-sm text-muted">{{ legend() }} <span>({{ chosen().length }} of {{ count() }} picked)</span></legend>
      <div class="mt-1 grid max-h-80 gap-0 overflow-y-auto pr-1 sm:grid-cols-2">
        @for (o of visible(); track o.uid) {
          <cn-bld-check
            [label]="o.name"
            [checked]="chosen().includes(o.uid)"
            [disabled]="disabled() || (!chosen().includes(o.uid) && chosen().length >= count())"
            (toggled)="toggle(o.uid, $event)"
          />
        }
      </div>
      @if (!visible().length) {
        <p class="mt-1 text-sm text-muted">No spells are offered at this level yet.</p>
      }
    </fieldset>
  `,
})
export class SpellPickList {
  /** The grid's legend, e.g. 'Cantrips — pick 3'. */
  readonly legend = input.required<string>();
  /** The offering: uid, name, level — names and numbers only (§4). */
  readonly options = input.required<readonly { uid: string; name: string; level: number }[]>();
  readonly chosen = input.required<readonly string[]>();
  /** The count the rules allow — the live counter's M. */
  readonly count = input.required<number>();
  /** The slot-level filter: only spells of level ≤ maxLevel show. With minLevel 0/maxLevel 0 the grid is
   * the cantrips grid; the slotted grids keep minLevel 1 (level-up's spellOptions semantics: cantrips
   * never sit in a slotted list, and a caster with no slots yet is offered nothing). */
  readonly maxLevel = input(9);
  readonly minLevel = input(1);
  readonly disabled = input(false);
  /** The build field this grid edits (`spells.prepared`) — carries the panel's focus anchor, when given. */
  readonly field = input<string | null>(null);
  readonly changed = output<string[]>();

  protected readonly visible = computed(() => this.options().filter((o) => o.level >= this.minLevel() && o.level <= this.maxLevel()));

  protected anchor(): string {
    return fieldAnchor(this.field() ?? '');
  }

  protected toggle(uid: string, on: boolean) {
    const list = this.chosen().filter((x) => x !== uid);
    this.changed.emit(on ? [...list, uid] : list);
  }
}
