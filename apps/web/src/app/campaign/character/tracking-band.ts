import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked, viewChild, type ElementRef } from '@angular/core';
import type { SheetCondition } from '@cn/shared';
import { errorMessage } from '../../core/http.interceptor';
import { SheetService, StaleSheetError, type TrackingInput } from './sheet.service';
import { conditionName, describeTrackingChanges, exhaustionCapOf, noOpSentence, type OptionDto, type SheetDto } from './sheet-view';

/** One busy control group at a time: the fired control shows `aria-disabled` and further writes wait (tracker D6: no optimistic updates). */
type Busy = 'successes' | 'failures' | 'exhaustion' | 'conditions' | 'concentration' | null;

/**
 * The play-tracking band (D14, docs/design/character-builder-ui.md §7): always visible to every reader of the
 * PC page, its controls enabled only for the character's owner and the GM (the server re-checks). Death saves
 * follow tracker 4.1's anatomy exactly — `aria-hidden` pips, the visible "2 of 3" words, `−/+` steppers as the
 * 44 px targets; conditions are chips from the ruleset's vocabulary plus an add picker; exhaustion is a
 * stepper against the ruleset's cap (the `exhaustionModel` flag through the ruleset abstraction, never an
 * edition string); concentration is one line with Clear. Nothing is optimistic: the server's answer
 * re-renders the band and the polite live region says the sentence. A stale write (409) hands the fresh sheet
 * up — the band re-renders with it and the editor re-applies; the write is never auto-replayed.
 */
@Component({
  selector: 'cn-tracking-band',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="rounded-xl border border-line bg-panel p-3 text-sm sm:p-4"
      aria-label="Play tracking"
      [attr.aria-describedby]="!canEdit() ? uid + '-reason' : null"
    >
      <!-- An h2: it follows the page title's h1 directly, so an h3 would skip a level (axe heading-order) -->
      <h2 class="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Play tracking</h2>
      <div class="flex flex-col gap-x-6 gap-y-2 sm:gap-y-1">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Death saves of ' + name()">
          <span class="w-20 shrink-0 text-muted">Death saves</span>
          <span class="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
            <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-muted">Successes</span>
              <span class="inline-flex gap-1" aria-hidden="true">
                @for (p of deathPips(sheet().deathSaves.successes); track $index) {
                  <span class="cn-trk-pip cn-trk-pip--round cn-trk-pip--big" [attr.data-on]="p">@if (p) {✓}</span>
                }
              </span>
              <span class="inline-flex items-center gap-1">
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'successes' || null" [attr.aria-label]="'Remove a death-save success from ' + name()" (click)="stepDeath('successes', -1)">−</button>
                <span>{{ sheet().deathSaves.successes }} of 3</span>
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'successes' || null" [attr.aria-label]="'Add a death-save success to ' + name()" (click)="stepDeath('successes', 1)">+</button>
              </span>
            </span>
            <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-muted">Failures</span>
              <span class="inline-flex gap-1" aria-hidden="true">
                @for (p of deathPips(sheet().deathSaves.failures); track $index) {
                  <span class="cn-trk-pip cn-trk-pip--square cn-trk-pip--big" [attr.data-on]="p">@if (p) {✕}</span>
                }
              </span>
              <span class="inline-flex items-center gap-1">
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'failures' || null" [attr.aria-label]="'Remove a death-save failure from ' + name()" (click)="stepDeath('failures', -1)">−</button>
                <span>{{ sheet().deathSaves.failures }} of 3</span>
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'failures' || null" [attr.aria-label]="'Add a death-save failure to ' + name()" (click)="stepDeath('failures', 1)">+</button>
              </span>
            </span>
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Conditions of ' + name()">
          <span class="w-20 shrink-0 text-muted">Conditions</span>
          <span class="inline-flex min-w-0 flex-wrap items-center gap-1">
            @for (c of sheet().conditions; track c.uid) {
              <span class="cn-trk-chip">
                {{ conditionName(c.uid, conditions()) }}@if (c.note) { <span class="text-muted">({{ c.note }})</span>}
                <button
                  type="button"
                  class="inline-flex items-center justify-center text-muted hover:text-accent touch:min-h-[44px] touch:min-w-[44px]"
                  [disabled]="!canEdit()"
                  [attr.aria-disabled]="busy() === 'conditions' || null"
                  [attr.aria-label]="'Remove condition ' + conditionName(c.uid, conditions()) + ' from ' + name()"
                  (click)="removeCondition(c)"
                >✕</button>
              </span>
            } @empty {
              <span class="text-muted">None</span>
            }
            <button
              #addBtn
              type="button"
              class="cn-btn"
              [disabled]="!canEdit()"
              [attr.aria-disabled]="busy() === 'conditions' || null"
              [attr.aria-expanded]="pickerOpen()"
              [attr.title]="atCap() ? 'At most 20 conditions — remove one first' : null"
              (click)="togglePicker()"
            >{{ atCap() ? '— full —' : '+ Condition' }}</button>
          </span>
          @if (pickerOpen()) {
            <form class="flex basis-full flex-wrap items-end gap-2 py-1" (submit)="$event.preventDefault(); addCondition()">
              <label class="flex min-w-0 flex-col gap-1 text-xs text-muted">
                Condition
                <select #conditionSelect class="cn-input sm:w-48" [attr.aria-label]="'Condition for ' + name()">
                  @for (o of unusedConditions(); track o.uid) {
                    <option [value]="o.uid">{{ o.name }}</option>
                  }
                </select>
              </label>
              <label class="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs text-muted">
                Note (optional)
                <input #conditionNote type="text" class="cn-input" maxlength="200" placeholder="e.g. until the end of the fight" [attr.aria-label]="'Note for the condition of ' + name()" />
              </label>
              <button type="submit" class="cn-btn-primary" [disabled]="!unusedConditions().length">Add</button>
              <button type="button" class="cn-btn" (click)="togglePicker()">Cancel</button>
            </form>
          }
        </div>

        <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Exhaustion of ' + name()">
          <span class="w-20 shrink-0 text-muted">Exhaustion</span>
          <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="inline-flex items-center gap-1">
              <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'exhaustion' || null" [attr.aria-label]="'Reduce exhaustion of ' + name()" (click)="stepExhaustion(-1)">−</button>
              <span>{{ sheet().exhaustion }} of {{ cap() }}</span>
              <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'exhaustion' || null" [attr.aria-label]="'Raise exhaustion of ' + name()" (click)="stepExhaustion(1)">+</button>
            </span>
            <span class="inline-flex flex-wrap gap-1" aria-hidden="true">
              @for (p of exhaustPips(); track $index) {
                <span class="cn-trk-pip cn-trk-pip--diamond cn-trk-pip--big" [attr.data-on]="p">◆</span>
              }
            </span>
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Concentration of ' + name()">
          <span class="w-20 shrink-0 text-muted">Concentration</span>
          <span class="inline-flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <input
              #concInput
              type="text"
              class="cn-input min-w-0 flex-1 basis-40"
              maxlength="200"
              placeholder="what the character concentrates on"
              [value]="sheet().concentration"
              [disabled]="!canEdit()"
              [attr.aria-label]="'Concentration of ' + name()"
              (input)="onConcentrationInput($any($event.target).value)"
              (blur)="flushConcentration()"
            />
            <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'concentration' || null" (click)="clearConcentration()">Clear</button>
            @if (concSaved()) {<span class="text-xs text-muted" role="status">Saved</span>}
          </span>
        </div>
      </div>
      @if (!canEdit()) {
        <p class="mt-2 text-xs text-muted" [id]="uid + '-reason'">Only the owner or the GM may change this during play.</p>
      }
    </section>
  `,
})
export class TrackingBand {
  /** The campaign the page (and its sheet) belongs to. */
  readonly campaignId = input.required<string>();
  readonly sheet = input.required<SheetDto>();
  /** Owner + GM (D18/D19): the server re-checks; a viewer's controls are disabled with the visible reason below. */
  readonly canEdit = input(false);
  /** The character's name, for accessible names and live-region sentences. */
  readonly name = input('this character');
  /** The ruleset's condition vocabulary (the options route), tier A entities only. */
  readonly conditions = input<OptionDto[]>([]);

  /** The server's answer re-rendered the band; the sentence is the polite announcement. */
  readonly saved = output<{ sheet: SheetDto; sentence: string }>();
  /** A stale write (409): the current sheet the server returned; the write is never auto-replayed. */
  readonly stale = output<SheetDto | null>();
  readonly failed = output<string>();
  /** A no-op (a stepper at the end of its range) is announced without a write. */
  readonly announce = output<string>();

  private readonly api = inject(SheetService);
  protected readonly busy = signal<Busy>(null);
  protected readonly pickerOpen = signal(false);
  protected readonly concSaved = signal(false);
  private concDraft: string | null = null;
  private concTimer: ReturnType<typeof setTimeout> | undefined;
  private concSavedTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly addConditionBtn = viewChild<ElementRef<HTMLButtonElement>>('addBtn');
  private readonly conditionSelect = viewChild<ElementRef<HTMLSelectElement>>('conditionSelect');
  private readonly conditionNote = viewChild<ElementRef<HTMLInputElement>>('conditionNote');
  protected readonly uid = `cn-band-${nextId++}`;

  /** The ruleset's exhaustion cap (6 or 10) through the ruleset abstraction, never an edition string. */
  protected readonly cap = computed(() => exhaustionCapOf(this.sheet().ruleset));
  protected readonly atCap = computed(() => this.sheet().conditions.length >= 20);
  /** The picker offers only conditions the character does not have yet. */
  protected readonly unusedConditions = computed(() => {
    const have = new Set(this.sheet().conditions.map((c) => c.uid));
    return this.conditions().filter((o) => !have.has(o.uid));
  });

  constructor() {
    // A fresh sheet (a peer's write on the live stream, or a 409's fresh values) closes a stale picker: its options moved on
    effect(() => {
      this.sheet();
      untracked(() => {
        if (this.pickerOpen()) this.pickerOpen.set(false);
      });
    });
  }

  protected deathPips(n: number) {
    return Array.from({ length: 3 }, (_, i) => i < n);
  }

  protected exhaustPips() {
    return Array.from({ length: this.cap() }, (_, i) => i < this.sheet().exhaustion);
  }

  protected conditionName = conditionName;

  protected stepDeath(which: 'successes' | 'failures', delta: 1 | -1) {
    const prev = this.sheet();
    const value = Math.max(0, Math.min(3, prev.deathSaves[which] + delta));
    if (value === prev.deathSaves[which]) {
      this.announce.emit(`${noOpSentence(this.name(), which, prev.deathSaves[which])}.`);
      return;
    }
    void this.send('successes', { deathSaves: { ...prev.deathSaves, [which]: value } });
  }

  protected stepExhaustion(delta: 1 | -1) {
    const prev = this.sheet();
    const value = Math.max(0, Math.min(this.cap(), prev.exhaustion + delta));
    if (value === prev.exhaustion) {
      this.announce.emit(`${this.name()} is already at ${prev.exhaustion === 0 ? 'no exhaustion' : `exhaustion ${prev.exhaustion}`}.`);
      return;
    }
    void this.send('exhaustion', { exhaustion: value });
  }

  protected togglePicker() {
    if (!this.pickerOpen() && (this.atCap() || !this.unusedConditions().length)) return;
    this.pickerOpen.update((open) => !open);
    if (this.pickerOpen()) setTimeout(() => this.conditionSelect()?.nativeElement.focus());
    else this.addConditionBtn()?.nativeElement.focus();
  }

  protected addCondition() {
    const uid = this.conditionSelect()?.nativeElement.value;
    if (!uid) return;
    const note = this.conditionNote()?.nativeElement.value.trim() || undefined;
    const conditions: SheetCondition[] = [...this.sheet().conditions, { uid, ...(note ? { note } : {}) }];
    this.pickerOpen.set(false);
    void this.send('conditions', { conditions });
    // The picker's focused control is gone: focus moves to the nearest surviving control, never body
    setTimeout(() => this.addConditionBtn()?.nativeElement.focus());
  }

  protected removeCondition(condition: SheetCondition) {
    const conditions = this.sheet().conditions.filter((c) => c.uid !== condition.uid);
    void this.send('conditions', { conditions }, () =>
      // The focused ✕ is gone: focus moves to the nearest surviving control, never body
      setTimeout(() => this.addConditionBtn()?.nativeElement.focus()),
    );
  }

  protected onConcentrationInput(value: string) {
    this.concDraft = value;
    clearTimeout(this.concTimer);
    this.concTimer = setTimeout(() => void this.flushConcentration(), 500);
  }

  /** Saved debounced at 500 ms (a "Saved" tick) or on blur; the old value stays until the server answers. */
  protected async flushConcentration() {
    clearTimeout(this.concTimer);
    const draft = this.concDraft;
    this.concDraft = null;
    if (draft === null || draft === this.sheet().concentration) return;
    await this.send('concentration', { concentration: draft });
    if (this.busy() === null) {
      this.concSaved.set(true);
      clearTimeout(this.concSavedTimer);
      this.concSavedTimer = setTimeout(() => this.concSaved.set(false), 2000);
    }
  }

  protected clearConcentration() {
    if (this.sheet().concentration === '') {
      this.announce.emit(`${this.name()} is not concentrating on anything.`);
      return;
    }
    void this.send('concentration', { concentration: '' });
  }

  /**
   * The one write path (tracker D6): busy on the fired control, no optimistic change, focus stays where it
   * was. Success: the answer re-renders and the diff is announced. A 409: the fresh sheet goes up, nothing is
   * replayed. A failure: the old value stays and the error goes up.
   */
  private async send(what: Exclude<Busy, null>, tracking: TrackingInput, after?: () => void) {
    if (this.busy() || !this.canEdit()) return;
    const prev = this.sheet();
    this.busy.set(what);
    try {
      const next = await this.api.updateTracking(this.campaignId(), prev.pageId, prev.revision, tracking);
      this.saved.emit({ sheet: next, sentence: describeTrackingChanges(this.name(), prev, next) });
      after?.();
    } catch (err) {
      if (err instanceof StaleSheetError) this.stale.emit(err.current);
      else this.failed.emit(errorMessage(err));
    } finally {
      this.busy.set(null);
    }
  }
}

let nextId = 0;
