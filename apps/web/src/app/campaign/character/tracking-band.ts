import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, output, signal, untracked, viewChild, type ElementRef } from '@angular/core';
import type { SheetCondition } from '@cn/shared';
import { errorMessage } from '../../core/http.interceptor';
import { LayoutService } from '../../core/layout.service';
import { SheetService, StaleSheetError, type RestSpendInput, type TrackingInput } from './sheet.service';
import {
  castingRows,
  conditionName,
  describeRestChanges,
  describeTrackingChanges,
  exhaustionCapOf,
  maxSlotLevelOf,
  noOpSentence,
  preparedMarkerForRow,
  restViewOf,
  shortRestHint,
  slotOrdinal,
  storedPreparedByClassOf,
  classSpellGateOf,
  type CastingRow,
  type OptionDto,
  type SheetDto,
} from './sheet-view';
import { SpellPickList } from './spell-pick-list';

/** The tolerant readers of stored shapes (absent, never guessed) — the module-local copies, as in level-up.ts. */
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One busy control group at a time: the fired control shows `aria-disabled` and further writes wait (tracker D6: no optimistic updates). */
type Busy = 'successes' | 'failures' | 'exhaustion' | 'conditions' | 'concentration' | 'rest' | 'slots' | 'pact' | 'hitDice' | 'resources' | null;

/**
 * The play-tracking band (D14, docs/design/character-builder-ui.md §7): visible to every reader of the
 * PC page, its controls enabled only for the character's owner and the GM (the server re-checks). Death saves
 * follow tracker 4.1's anatomy exactly — `aria-hidden` pips, the visible "2 of 3" words, `−/+` steppers as the
 * 44 px targets; conditions are chips from the ruleset's vocabulary plus an add picker; exhaustion is a
 * stepper against the ruleset's cap (the `exhaustionModel` flag through the ruleset abstraction, never an
 * edition string); concentration is one line with Clear. C3.4 adds the rest group: Short rest / Long rest
 * buttons and the spend steppers of every pool the sheet tracks (spell slots per level, pact slots, hit dice
 * per class, the class resources) — each stepper writes through the same sheet-update route as tracking
 * (partial input, the server validates against the derived maxima) and each rest through POST .../rest.
 * 1.5.3 (D29–D31, §7's amendment): the combat rows stay always visible on every width; on phone (the
 * LayoutService phone query — the same signal the sheet's own `<details>` keys off) the rest group sits
 * behind a native `<details>` disclosure, default collapsed, no stored preference; on desktop no wrapper is
 * rendered at all, so the desktop DOM is unchanged. Nothing is optimistic: the server's answer re-renders
 * the band and the polite live region says the sentence. A stale write (409) hands the fresh sheet up — the
 * band re-renders with it and the editor re-applies; the write is never auto-replayed.
 */
@Component({
  selector: 'cn-tracking-band',
  imports: [NgTemplateOutlet, SpellPickList],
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

        @if (hasRest()) {
          @if (isPhone()) {
            <!-- 1.5.3 (D29–D31): on phone the rest group sits behind its own disclosure — default collapsed, no stored preference; desktop renders no wrapper at all -->
            <details class="rounded-lg border border-line" [open]="restOpen()" (toggle)="onRestToggle($any($event.target).open)" (focusin)="restFocusInside = true">
              <summary #restSummary class="flex min-h-[44px] cursor-pointer items-center gap-x-2 px-3 py-1 text-sm">
                <span class="cn-chevron" aria-hidden="true">▸</span>
                <span class="shrink-0 font-semibold">Rest and resources</span>
                @if (restDigest(); as d) {<span class="ml-auto min-w-0 text-xs text-muted">{{ d }}</span>}
              </summary>
              <div class="flex flex-col gap-y-2 p-3 pt-1">
                <ng-container [ngTemplateOutlet]="restGroups" />
              </div>
            </details>
          } @else {
            <ng-container [ngTemplateOutlet]="restGroups" />
          }
        }
      </div>
      @if (!canEdit()) {
        <p class="mt-2 text-xs text-muted" [id]="uid + '-reason'">Only the owner or the GM may change this during play.</p>
      }
    </section>
    <ng-template #restGroups>
          <!-- C3.4: the rest group — the buttons and one stepper per tracked pool, all through the one write path -->
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Rest of ' + name()">
            <span class="w-20 shrink-0 text-muted">Rest</span>
            <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'rest' || null" (click)="takeRest('short')">Short rest</button>
              @if (!reprepareOpen() && !cantripSwapOpen()) {
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'rest' || null" (click)="takeRest('long')">Long rest</button>
                @if (canOfferReprepare()) {
                  <!-- 1.6.2 (C7.5, D37a): the long-rest row offers the combined flow — one POST .../rest carries
                       the recovery and the wholesale prepared list. The plain Long rest above is unchanged. -->
                  <button
                    type="button"
                    class="cn-btn"
                    [id]="uid + '-reprepare-open'"
                    [disabled]="!canEdit()"
                    [attr.aria-disabled]="busy() === 'rest' || null"
                    (click)="openReprepare()"
                  >
                    Long rest + re-prepare
                  </button>
                }
                @if (canOfferCantripSwap()) {
                  <!-- 1.6.3 (C8.5, D45): the surveyed long-rest cantrip replacement (the Wizard's Cantrip
                       Formulas) — its own combined flow, one POST .../rest carries the wholesale cantrips. -->
                  <button
                    type="button"
                    class="cn-btn"
                    [id]="uid + '-cantrip-swap-open'"
                    [disabled]="!canEdit()"
                    [attr.aria-disabled]="busy() === 'rest' || null"
                    (click)="openCantripSwap()"
                  >
                    Long rest + replace a cantrip
                  </button>
                }
              }
            </span>
          </div>
          @if (reprepareOpen()) {
            <div
              class="mt-2 rounded-lg border border-line bg-panel-2 p-2"
              role="group"
              [id]="uid + '-reprepare'"
              [attr.aria-label]="'Re-prepare with the long rest of ' + name()"
              tabindex="-1"
            >
              <p class="mt-1 text-sm text-muted">
                Optional: pick the prepared lists to take with this long rest — one write stores every changed class's list and recovers the pools together. No changes means a plain long rest.
              </p>
              @if (classSpellsLoading()) {
                <p class="mt-1 text-sm text-muted">Loading the class spell list…</p>
              } @else {
                @for (row of editableRows(); track row.classUid) {
                  <div class="mt-2">
                    @if (preparedRows().length > 1) {
                      <p class="text-sm font-medium">{{ classNameOf(row.classUid) }} — {{ preparedMarkerForRow(row) }}</p>
                    }
                    <cn-spell-pick-list
                      [legend]="pickLegend(row)"
                      [options]="classSpellsByClass()[row.classUid] ?? []"
                      [chosen]="reprepareDrafts()[row.classUid] ?? []"
                      [count]="row.prepared ?? 0"
                      [maxLevel]="maxSlotLevel()"
                      (changed)="setReprepareDraft(row.classUid, $event)"
                    />
                  </div>
                }
              }
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  class="cn-btn-primary min-h-[44px]"
                  [disabled]="classSpellsLoading()"
                  [attr.aria-disabled]="busy() === 'rest' || null"
                  (click)="submitLongRest()"
                >
                  Long rest
                </button>
                <button type="button" class="cn-btn min-h-[44px]" (click)="cancelReprepare()">Cancel</button>
              </div>
            </div>
          }
          @if (cantripSwapOpen()) {
            <div
              class="mt-2 rounded-lg border border-line bg-panel-2 p-2"
              role="group"
              [id]="uid + '-cantrip-swap'"
              [attr.aria-label]="'Replace a cantrip with the long rest of ' + name()"
              tabindex="-1"
            >
              <p class="mt-1 text-sm text-muted">
                Optional: {{ cantripSwapRows()[0]?.cantripSwap?.featureName ?? 'The feature' }} lets this character replace cantrips with this long rest — an optional feature whose taken-state is not recorded (the warning rides the sheet). No changes means a plain long rest.
              </p>
              @if (classSpellsLoading()) {
                <p class="mt-1 text-sm text-muted">Loading the class spell list…</p>
              } @else {
                <cn-spell-pick-list
                  [legend]="'Cantrips — pick ' + (cantripSwapRows()[0]?.cantrips ?? cantripDraft().length)"
                  [options]="cantripSwapOptions()"
                  [chosen]="cantripDraft()"
                  [count]="cantripSwapRows()[0]?.cantrips ?? cantripDraft().length"
                  [minLevel]="0"
                  [maxLevel]="0"
                  (changed)="setCantripDraft($event)"
                />
              }
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  class="cn-btn-primary min-h-[44px]"
                  [disabled]="classSpellsLoading()"
                  [attr.aria-disabled]="busy() === 'rest' || null"
                  (click)="submitCantripSwap()"
                >
                  Long rest
                </button>
                <button type="button" class="cn-btn min-h-[44px]" (click)="cancelCantripSwap()">Cancel</button>
              </div>
            </div>
          }
          @if (slotSteppers().length) {
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Spell slots of ' + name()">
              <span class="w-20 shrink-0 text-muted">Slots</span>
              <span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                @for (s of slotSteppers(); track s.index) {
                  <span class="inline-flex items-center gap-1">
                    <span class="text-muted">{{ s.label }}</span>
                    <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'slots' || null" [attr.aria-label]="'Regain one ' + s.label + '-level slot of ' + name()" (click)="stepSlot(s.index, -1)">−</button>
                    <span>{{ s.spent }}/{{ s.max }}</span>
                    <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'slots' || null" [attr.aria-label]="'Spend one more ' + s.label + '-level slot of ' + name()" (click)="stepSlot(s.index, 1)">+</button>
                  </span>
                }
              </span>
            </div>
          }
          @if (rest().pact; as p) {
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Pact magic slots of ' + name()">
              <span class="w-20 shrink-0 text-muted">Pact</span>
              <span class="inline-flex items-center gap-1">
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'pact' || null" [attr.aria-label]="'Regain one pact slot of ' + name()" (click)="stepPact(-1)">−</button>
                <span>{{ p.spent }}/{{ p.max }}</span>
                <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'pact' || null" [attr.aria-label]="'Spend one more pact slot of ' + name()" (click)="stepPact(1)">+</button>
              </span>
            </div>
          }
          @if (rest().hitDice.length) {
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Hit dice of ' + name()">
              <span class="w-20 shrink-0 text-muted">Hit dice</span>
              <span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                @for (h of rest().hitDice; track h.classUid) {
                  <span class="inline-flex items-center gap-1" [attr.title]="'d' + h.faces + ' hit dice of ' + h.name">
                    <span class="text-muted">{{ h.name }}</span>
                    <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'hitDice' || null" [attr.aria-label]="'Regain one ' + h.name + ' hit die of ' + name()" (click)="stepHitDie(h.classUid, -1)">−</button>
                    <span>{{ h.spent }}/{{ h.max }}</span>
                    <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'hitDice' || null" [attr.aria-label]="'Spend one more ' + h.name + ' hit die of ' + name()" (click)="stepHitDie(h.classUid, 1)">+</button>
                  </span>
                }
              </span>
            </div>
          }
          @if (rest().resources.length) {
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" [attr.aria-label]="'Class resources of ' + name()">
              <span class="w-20 shrink-0 text-muted">Resources</span>
              <span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                @for (r of rest().resources; track r.classUid + r.key) {
                  <span class="inline-flex items-center gap-1" [attr.title]="r.label + ' of ' + r.className + ' — ' + shortRestHint(r.short)">
                    <span class="text-muted">{{ r.label }}</span>
                    <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'resources' || null" [attr.aria-label]="'Regain one use of ' + r.label + ' for ' + name()" (click)="stepResource(r.classUid, r.key, -1)">−</button>
                    <span>{{ r.spent }}/{{ r.max }}</span>
                    <button type="button" class="cn-btn" [disabled]="!canEdit()" [attr.aria-disabled]="busy() === 'resources' || null" [attr.aria-label]="'Spend one more use of ' + r.label + ' for ' + name()" (click)="stepResource(r.classUid, r.key, 1)">+</button>
                  </span>
                }
              </span>
            </div>
          }
    </ng-template>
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
  /** 1.6.3 (C8.4, D41): the class vocabulary, for the per-class re-prepare labels (uid -> display name). */
  readonly classes = input<OptionDto[]>([]);

  /** The server's answer re-rendered the band; the sentence is the polite announcement. */
  readonly saved = output<{ sheet: SheetDto; sentence: string }>();
  /** A stale write (409): the current sheet the server returned; the write is never auto-replayed. */
  readonly stale = output<SheetDto | null>();
  readonly failed = output<string>();
  /** A no-op (a stepper at the end of its range) is announced without a write. */
  readonly announce = output<string>();

  private readonly api = inject(SheetService);
  private readonly layout = inject(LayoutService);
  private readonly injector = inject(Injector);
  protected readonly busy = signal<Busy>(null);
  protected readonly pickerOpen = signal(false);
  protected readonly concSaved = signal(false);
  /** 1.5.3 (D29): the phone treatment keys off the same signal the sheet's own `<details>` uses. */
  protected readonly isPhone = this.layout.phone;
  /** 1.5.3 (D31): the disclosure's open state for this page view only — no stored preference, none across loads. */
  protected readonly restOpen = signal(false);
  /** 1.5.3: set once the user's focus enters the rest disclosure — arms the never-body guard below. */
  protected restFocusInside = false;
  private concDraft: string | null = null;
  private concTimer: ReturnType<typeof setTimeout> | undefined;
  private concSavedTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly addConditionBtn = viewChild<ElementRef<HTMLButtonElement>>('addBtn');
  private readonly restSummary = viewChild<ElementRef<HTMLElement>>('restSummary');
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

  /** C3.4: the rest view of the sheet (the empty one when the server predates the field), and whether it exists at all. */
  protected readonly rest = computed(() => restViewOf(this.sheet()));
  protected readonly hasRest = computed(() => this.sheet().rest !== undefined);
  protected readonly shortRestHint = shortRestHint;

  /** 1.6.2 (C7.5, D37a/D38): the long-rest re-prepare offer. The gate is C7.1's shared engine function over
   * the derived casting rows — the same source the sheet's own marker and button read, so the two can
   * never disagree. The offer renders only for an editor whose gate is allowed or warned. */
  protected readonly reprepareOpen = signal(false);
  /** 1.6.3 (C8.4, D41): one draft list per editable prepared-casting class, keyed by class uid. */
  protected readonly reprepareDrafts = signal<Record<string, string[]>>({});
  protected readonly classSpellsByClass = signal<Record<string, readonly { uid: string; name: string; level: number }[]>>({});
  protected readonly classSpellsLoading = signal(false);
  private readonly classSpellsCache = new Map<string, readonly { uid: string; name: string; level: number }[]>();
  private readonly castingRowsOf = computed(() => castingRows(this.sheet().derived));
  /** The prepared-casting rows and the ones whose own gate allows a re-prepare with this rest (D41) —
   * the engine's per-class gate, the same one the server applies per sent key. */
  protected readonly preparedRows = computed(() => this.castingRowsOf().filter((c) => c.prepared != null));
  protected readonly editableRows = computed(
    () => this.preparedRows().filter((r) => classSpellGateOf(r) === 'allowed' && (r.prepared ?? 0) > 0),
  );
  protected readonly maxSlotLevel = computed(() => maxSlotLevelOf(this.sheet().derived));
  /** The stored per-class lists through the engine's migration read — the drafts' seed and the diff base. */
  protected readonly storedByClass = computed(() => storedPreparedByClassOf(this.sheet(), this.castingRowsOf()));
  protected readonly canOfferReprepare = computed(() => this.canEdit() && this.editableRows().length > 0);

  /** 1.6.3 (C8.5, D45): the rows carrying the surveyed long-rest cantrip replacement (the Wizard's
   * Cantrip Formulas) at a sufficient class level — the marker rides the derived row (absent on older
   * snapshots, never guessed) and the class level comes from the stored build. */
  protected readonly cantripSwapRows = computed(() =>
    this.castingRowsOf().filter((r) => {
      const swap = r.cantripSwap;
      if (!swap || swap.trigger !== 'longRest') return false;
      const entry = list(rec(this.sheet().build)['classes'])
        .map((c) => rec(c))
        .find((c) => str(c['classUid']) === r.classUid);
      return entry != null && (num(entry['level']) ?? 0) >= swap.featureLevel;
    }),
  );
  protected readonly cantripSwapOpen = signal(false);
  /** The wholesale cantrips draft of the long-rest swap, seeded from the stored list. */
  protected readonly cantripDraft = signal<string[]>([]);
  protected readonly canOfferCantripSwap = computed(() => this.canEdit() && this.cantripSwapRows().length > 0);
  /** The stored cantrips (a tolerant read of the build) — the draft's seed and the diff base. */
  protected readonly storedCantrips = computed(() => list(rec(rec(this.sheet().build)['spells'])['cantrips']).map(str).filter(Boolean));

  /** 1.5.3: the disclosure summary's digest — the pools present, never spent state (play data the live region announces as diffs). */
  protected readonly restDigest = computed(() => {
    const view = this.rest();
    const parts: string[] = [];
    const slots = this.slotSteppers().length;
    if (slots) parts.push(`${slots} slot level${slots === 1 ? '' : 's'}`);
    if (view.pact) parts.push('pact');
    if (view.hitDice.length) parts.push(`${view.hitDice.length} hit-die pool${view.hitDice.length === 1 ? '' : 's'}`);
    if (view.resources.length) parts.push(`${view.resources.length} resource${view.resources.length === 1 ? '' : 's'}`);
    return parts.join(' · ');
  });

  /** 1.5.3: the native `<details>` toggle — the signal mirrors the DOM so a re-render keeps the user's state. */
  protected onRestToggle(open: boolean) {
    if (this.isPhone()) this.restOpen.set(open);
  }

  /** C3.4: the slot steppers — one per slot level that has slots, each with its index into the spent array. */
  protected slotSteppers() {
    const view = this.rest();
    return view.slots.max
      .map((max, index) => ({ index, label: slotOrdinal(index + 1), max, spent: view.slots.spent[index] ?? 0 }))
      .filter((s) => s.max > 0);
  }

  constructor() {
    // A fresh sheet (a peer's write on the live stream, or a 409's fresh values) closes a stale picker: its options moved on
    effect(() => {
      this.sheet();
      untracked(() => {
        if (this.pickerOpen()) this.pickerOpen.set(false);
      });
    });
    // 1.5.3 never-body guard (the builder's D23 pattern): a fresh sheet that removed the focused control
    // inside the disclosure (a pool disappeared, or the rest group itself) hands focus to the summary — or,
    // when the disclosure is gone, to the condition add button — never to body.
    effect(() => {
      this.sheet();
      untracked(() => {
        if (this.restFocusInside && (document.activeElement === document.body || document.activeElement === null)) {
          this.restFocusInside = false;
          queueMicrotask(() => (this.restSummary()?.nativeElement ?? this.addConditionBtn()?.nativeElement)?.focus());
        }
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

  /** C3.4: a short or long rest — one write, the recovery applied server-side. The plain long rest never
   * opens the re-prepare section; the combined flow is the separate offer button (C7.5). */
  protected takeRest(type: 'short' | 'long') {
    void this.sendRest(type);
  }

  /** The display name of a class uid from the options vocabulary; the raw uid otherwise (honest, never guessed). */
  protected classNameOf(classUid: string): string {
    return this.classes().find((o) => o.uid === classUid)?.name ?? classUid;
  }

  /** The pick-list legend per class: the 1.6.2 wording for a single editable caster, class-named when several. */
  protected pickLegend(row: CastingRow): string {
    const count = row.prepared ?? 0;
    return this.preparedRows().length > 1
      ? `${this.classNameOf(row.classUid)} prepared spells — pick ${count}`
      : `Prepared spells — pick ${count}`;
  }

  protected readonly preparedMarkerForRow = preparedMarkerForRow;

  protected setReprepareDraft(classUid: string, uids: string[]) {
    this.reprepareDrafts.update((d) => ({ ...d, [classUid]: uids }));
  }

  /** 1.6.3 (C8.4, D41): open the optional re-prepare section inside the rest group. The drafts start from
   * the stored per-class lists (the engine's migration read); the offerings are the editable classes' own
   * classSpells, fetched lazily and cached per campaign+class like the sheet editor's. */
  protected openReprepare() {
    if (!this.canOfferReprepare() || this.reprepareOpen() || this.busy()) return;
    const drafts: Record<string, string[]> = {};
    for (const row of this.editableRows()) drafts[row.classUid] = [...(this.storedByClass()[row.classUid] ?? [])];
    this.reprepareDrafts.set(drafts);
    this.reprepareOpen.set(true);
    afterNextRender(() => document.getElementById(`${this.uid}-reprepare`)?.focus(), { injector: this.injector });
    void this.loadClassSpells(this.editableRows().map((c) => c.classUid));
  }

  protected cancelReprepare() {
    this.reprepareOpen.set(false);
    // The offer button is re-created by the @if when the section closes: focus lands after that render
    afterNextRender(() => document.getElementById(`${this.uid}-reprepare-open`)?.focus(), { injector: this.injector });
  }

  /** 1.6.3 (C8.4, D41): submit the long rest — one POST .../rest carrying the recovery and, per class whose
   * draft differs from its stored list, that class's wholesale list (D37a/D41). No changes submits exactly
   * today's `{type, revision}`. On success the section closes and focus returns to the offer button; on a
   * stale or failed write the section stays open with the drafts (the write is never replayed). */
  protected async submitLongRest() {
    if (this.busy() || !this.canEdit()) return;
    const stored = this.storedByClass();
    const drafts = this.reprepareDrafts();
    const changed: Record<string, string[]> = {};
    for (const row of this.editableRows()) {
      const draft = drafts[row.classUid] ?? [];
      const before = stored[row.classUid] ?? [];
      if (draft.length !== before.length || draft.some((uid, index) => uid !== before[index])) changed[row.classUid] = draft;
    }
    const sent = await this.sendRest('long', Object.keys(changed).length ? changed : undefined);
    if (sent) {
      this.reprepareOpen.set(false);
      afterNextRender(() => document.getElementById(`${this.uid}-reprepare-open`)?.focus(), { injector: this.injector });
    }
  }

  /** 1.6.3 (C8.5, D45): open the optional long-rest cantrip-swap section — the surveyed long-rest
   * replacement (the Wizard's Cantrip Formulas). The draft starts from the stored cantrips; the
   * offerings are the granting class's own cantrips (level 0), fetched like the re-prepare lists. */
  protected openCantripSwap() {
    if (!this.canOfferCantripSwap() || this.cantripSwapOpen() || this.busy()) return;
    this.cantripDraft.set([...this.storedCantrips()]);
    this.cantripSwapOpen.set(true);
    afterNextRender(() => document.getElementById(`${this.uid}-cantrip-swap`)?.focus(), { injector: this.injector });
    void this.loadClassSpells(this.cantripSwapRows().map((r) => r.classUid));
  }

  protected cancelCantripSwap() {
    this.cantripSwapOpen.set(false);
    afterNextRender(() => document.getElementById(`${this.uid}-cantrip-swap-open`)?.focus(), { injector: this.injector });
  }

  protected setCantripDraft(uids: string[]) {
    this.cantripDraft.set(uids);
  }

  /** The cantrip options of the first granting class: its own list's level-0 spells. */
  protected readonly cantripSwapOptions = computed(() => {
    const row = this.cantripSwapRows()[0];
    if (!row) return [];
    return (this.classSpellsByClass()[row.classUid] ?? []).filter((s) => s.level === 0);
  });

  /** 1.6.3 (C8.5, D45): submit the long rest with the wholesale cantrips list when the draft differs
   * from the stored list; no changes submits exactly today's `{type, revision}` (a plain long rest). */
  protected async submitCantripSwap() {
    if (this.busy() || !this.canEdit()) return;
    const draft = this.cantripDraft();
    const before = this.storedCantrips();
    const changed = draft.length !== before.length || draft.some((uid, index) => uid !== before[index]);
    const sent = await this.sendRest('long', undefined, changed ? draft : undefined);
    if (sent) {
      this.cantripSwapOpen.set(false);
      afterNextRender(() => document.getElementById(`${this.uid}-cantrip-swap-open`)?.focus(), { injector: this.injector });
    }
  }

  /** The classes' own spell lists with levels (C7.2), stored per class uid — each class's pick-list
   * offers its own list (D41); the cantrip-swap offer fetches its granting class's list the same way. */
  private async loadClassSpells(uids: string[]) {
    const campaignId = this.campaignId();
    if (!campaignId || !uids.length) return;
    this.classSpellsLoading.set(true);
    const lists = await Promise.all(
      uids.map(async (uid) => {
        const key = `${campaignId}\n${uid}`;
        const cached = this.classSpellsCache.get(key);
        if (cached) return cached;
        try {
          const res = await this.api.options(campaignId, uid);
          const list = res.classSpells ?? [];
          this.classSpellsCache.set(key, list);
          return list;
        } catch {
          return [] as readonly { uid: string; name: string; level: number }[];
        }
      }),
    );
    const byClass: Record<string, readonly { uid: string; name: string; level: number }[]> = {};
    uids.forEach((uid, i) => (byClass[uid] = lists[i] ?? []));
    // Merge, not replace: the re-prepare section and the cantrip-swap section fetch different class
    // sets and must not drop each other's loaded lists.
    this.classSpellsByClass.update((m) => ({ ...m, ...byClass }));
    this.classSpellsLoading.set(false);
  }

  /** C3.4: step one slot level's spent count; the whole array travels (the server's partial merge replaces the pool it is given). */
  protected stepSlot(index: number, delta: 1 | -1) {
    const view = this.rest();
    const max = view.slots.max[index] ?? 0;
    const current = view.slots.spent[index] ?? 0;
    const value = Math.max(0, Math.min(max, current + delta));
    if (value === current) {
      this.announce.emit(`${this.name()} has ${current === 0 ? 'no' : 'all'} ${slotOrdinal(index + 1)}-level slots spent.`);
      return;
    }
    const slots = [...view.slots.spent];
    slots[index] = value;
    void this.sendSpend('slots', { slots });
  }

  protected stepPact(delta: 1 | -1) {
    const p = this.rest().pact;
    if (!p) return;
    const value = Math.max(0, Math.min(p.max, p.spent + delta));
    if (value === p.spent) {
      this.announce.emit(`${this.name()} has ${p.spent === 0 ? 'no' : 'all'} pact slots spent.`);
      return;
    }
    void this.sendSpend('pact', { pact: value });
  }

  protected stepHitDie(classUid: string, delta: 1 | -1) {
    const view = this.rest();
    const h = view.hitDice.find((x) => x.classUid === classUid);
    if (!h) return;
    const value = Math.max(0, Math.min(h.max, h.spent + delta));
    if (value === h.spent) {
      this.announce.emit(`${this.name()} has ${h.spent === 0 ? 'no' : 'all'} ${h.name} hit dice spent.`);
      return;
    }
    const hitDice = view.hitDice.map((x) => ({ classUid: x.classUid, spent: x.classUid === classUid ? value : x.spent }));
    void this.sendSpend('hitDice', { hitDice });
  }

  protected stepResource(classUid: string, key: string, delta: 1 | -1) {
    const view = this.rest();
    const r = view.resources.find((x) => x.classUid === classUid && x.key === key);
    if (!r) return;
    const value = Math.max(0, Math.min(r.max, r.spent + delta));
    if (value === r.spent) {
      this.announce.emit(`${this.name()} has ${r.spent === 0 ? 'no' : 'all'} ${r.label} uses spent.`);
      return;
    }
    const resources = view.resources.map((x) => ({ classUid: x.classUid, key: x.key, spent: x.classUid === classUid && x.key === key ? value : x.spent }));
    void this.sendSpend('resources', { resources });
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

  /** A rest spend (C3.4): the same one-write-path discipline as tracking — busy, no optimism, a 409 hands the fresh sheet up, never replayed. */
  private async sendSpend(what: Exclude<Busy, null>, rest: RestSpendInput) {
    if (this.busy() || !this.canEdit()) return;
    const prev = this.sheet();
    this.busy.set(what);
    try {
      const next = await this.api.updateRest(this.campaignId(), prev.pageId, prev.revision, rest);
      this.saved.emit({ sheet: next, sentence: describeRestChanges(this.name(), prev, next) });
    } catch (err) {
      if (err instanceof StaleSheetError) this.stale.emit(err.current);
      else this.failed.emit(errorMessage(err));
    } finally {
      this.busy.set(null);
    }
  }

  /** A short or long rest (C3.4): POST .../rest; the sentence names the rest and what it recovered.
   * 1.6.2 (C7.5): an optional wholesale `prepared` list rides in the same write (D37a) and the sentence
   * says so; without it the body and the sentence are exactly today's. Resolves true when the save landed. */
  private async sendRest(type: 'short' | 'long', preparedByClass?: Record<string, string[]>, cantrips?: string[]): Promise<boolean> {
    if (this.busy() || !this.canEdit()) return false;
    const prev = this.sheet();
    this.busy.set('rest');
    try {
      const next = await this.api.takeRest(this.campaignId(), prev.pageId, prev.revision, type, undefined, preparedByClass, cantrips);
      const diff = describeRestChanges(this.name(), prev, next);
      const sentence = cantrips
        ? `${this.name()} took a ${type} rest and replaced a cantrip.${diff ? ` ${diff}` : ''}`
        : preparedByClass
          ? `${this.name()} took a ${type} rest and re-prepared.${diff ? ` ${diff}` : ''}`
          : `${this.name()} took a ${type} rest.${diff ? ` ${diff}` : ''}`;
      this.saved.emit({ sheet: next, sentence });
      return true;
    } catch (err) {
      if (err instanceof StaleSheetError) this.stale.emit(err.current);
      else this.failed.emit(errorMessage(err));
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}

let nextId = 0;
