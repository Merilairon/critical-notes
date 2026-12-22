import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, signal, untracked, viewChild, type ElementRef } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { InventoryDto, PageDto } from '@cn/shared';
import { LayoutService } from '../../core/layout.service';
import { PlayApi } from '../../play/play-api';
import { CampaignStore } from '../campaign.store';
import { LiveService } from '../live/live.service';
import { errorMessage } from '../../core/http.interceptor';
import { ConfirmService } from '../../core/confirm.service';
import { CharacterBuilder } from './builder';
import { LevelUp } from './level-up';
import { SheetService, StaleSheetError } from './sheet.service';
import { SheetPdf } from './sheet-pdf';
import { TrackingBand } from './tracking-band';
import {
  abilityRows,
  abilityChips as abilityChipsOf,
  abilitiesHeadingChips,
  castingRows,
  classLine,
  digestLine,
  describeRestChanges,
  describeTrackingChanges,
  hasSpells,
  maxSlotLevelOf,
  preparedMarkerForRow,
  saveRows,
  sectionChips,
  signed,
  skillRows,
  slotCells,
  spellName,
  storedPreparedByClassOf,
  classSpellGateOf,
  warningsSummary,
  warningViews,
  type CastingRow,
  type OptionsDto,
  type SheetDto,
} from './sheet-view';
import { SpellPickList } from './spell-pick-list';

type State = 'loading' | 'error' | 'none' | 'ready';

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * The structured character sheet section of a PC page (task C3.1; docs/design/character-builder-ui.md §6): the
 * D14 play-tracking band (always visible, outside the collapsed details) and the build sections — abilities,
 * saves, skills, proficiencies, attacks, features, spells with slots, equipment as a view over the inventory
 * (never `derived.equipment`, C0.4 §4) and the GM-only notes. Every state of §12 is rendered: loading, error
 * with retry, a legacy character without a sheet (the old form stays; "Build this character"), the persisted
 * △ warnings and ◇ "not checked" badges, the drift warning of the read, and the stale-409 flow (fresh values,
 * an alert, focus stays, never auto-replayed). Live updates arrive as `page-updated` events on the campaign
 * stream: the sheet refetches and the polite live region announces diffs only.
 */
@Component({
  selector: 'cn-character-sheet',
  imports: [RouterLink, CharacterBuilder, TrackingBand, SheetPdf, LevelUp, SpellPickList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sr-only" role="status" aria-live="polite">{{ announcement() }}</div>
    @switch (state()) {
      @case ('loading') {
        <section class="mt-4 rounded-xl border border-line bg-panel p-3 sm:p-4" aria-label="Character sheet">
          <div class="h-4 w-40 animate-pulse rounded bg-panel-2"></div>
          <div class="mt-3 h-16 animate-pulse rounded bg-panel-2"></div>
        </section>
      }
      @case ('error') {
        <section class="mt-4" aria-label="Character sheet">
          <p class="rounded-lg border border-line bg-panel px-3 py-2 text-sm" role="alert">
            {{ error() }}
            <button type="button" class="cn-btn ml-2 px-2 py-0.5 text-sm font-normal" (click)="reload()">Try again</button>
          </p>
        </section>
      }
      @case ('none') {
        <section class="mt-4 rounded-xl border border-line bg-panel p-3 sm:p-4" aria-label="Character sheet">
          <p class="text-sm">This character has no structured sheet.</p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            @if (canEdit()) {
              <button type="button" class="cn-btn" (click)="building.set(true)">Build this character</button>
            }
            <button type="button" class="cn-btn" disabled title="Build this character first">PDF</button>
          </div>
        </section>
        @if (building()) {
          <cn-character-builder [page]="page()" (built)="onBuilt()" (closed)="building.set(false)" />
        }
      }
      @case ('ready') {
        @if (read(); as r) {
          @if (alert(); as a) {
            <p class="mt-4 rounded-lg border border-accent/50 bg-accent/5 px-3 py-2 text-sm" role="alert">{{ a }}</p>
          }
          <cn-tracking-band
            class="mt-4 block"
            [campaignId]="store.id()!"
            [sheet]="r.sheet"
            [canEdit]="canEdit()"
            [name]="page().title || 'this character'"
            [conditions]="options()?.conditions ?? []"
            [classes]="options()?.classes ?? []"
            (saved)="onSaved($event.sheet, $event.sentence)"
            (stale)="onStale($event)"
            (failed)="onFailed($event)"
            (announce)="announce($event)"
          />
          <details class="mt-3 rounded-xl border border-line bg-panel" [open]="!collapsible() || open()" (toggle)="onToggle($any($event.target).open)">
            <summary class="flex min-h-[44px] cursor-pointer items-center gap-x-2 px-3 py-1 text-sm" [class.hidden]="!collapsible()">
              <span class="cn-chevron" aria-hidden="true">▸</span>
              <span class="shrink-0 font-semibold">Character sheet</span>
              @if (digest(); as d) {<span class="ml-auto min-w-0 truncate text-muted">{{ d }}</span>}
            </summary>
            <div class="min-w-0 p-3 sm:p-4">
              <header class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h2 class="font-display text-lg font-bold [overflow-wrap:anywhere]">{{ headline() }}</h2>
                  <p class="text-sm text-muted">
                    {{ r.sheet.ruleset }} ruleset · Level {{ level() }}@if (proficiencyBonus() !== null) { · Proficiency {{ signed(proficiencyBonus()!) }}}
                    @for (w of chips('identity'); track w.message) {
                      <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                    }
                  </p>
                  @if (summaryLine(); as s) {<p class="mt-1 text-sm" title="Warnings the character engine could not vouch for; they stay on the sheet">△ {{ s }}</p>}
                  @if (r.drift) {<p class="mt-1 text-sm" title="The stored numbers were computed from older content data">△ The numbers differ from the current data.</p>}
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  @if (canEdit()) {
                    <button #levelUpButton type="button" class="cn-btn" (click)="openLevelUp($any($event.currentTarget))">Level up</button>
                    @if (latestLevelUp()) {
                      <button type="button" class="cn-btn" (click)="undoLevelUp()">Undo level-up</button>
                    }
                  }
                  <button
                    #pdfButton
                    type="button"
                    class="cn-btn"
                    aria-haspopup="dialog"
                    [attr.aria-expanded]="pdfOpen()"
                    (click)="openPdf($any($event.currentTarget))"
                  >PDF <span aria-hidden="true">▾</span></button>
                </div>
              </header>

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                Abilities
                @for (w of abilityHeadingChips(); track w.message) {
                  <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                }
              </h3>
              <div class="mt-1 grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-2">
                @for (a of abilities(); track a.key) {
                  <div class="rounded-lg bg-bg px-2 py-1 text-center" [attr.title]="a.why || null">
                    <span class="block text-xs font-semibold uppercase">{{ a.key }}</span>
                    @if (a.score !== null) {
                      <span class="font-mono">{{ a.score }}</span>
                      <span class="text-muted"> ({{ signed(a.mod!) }})</span>
                    } @else {
                      <span class="text-muted">—</span>
                    }
                    @for (w of chipsOf(a.key); track w.message) {
                      <span class="cn-badge-plain mt-0.5 inline-block" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                    }
                  </div>
                }
              </div>

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">Saves</h3>
              <p class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                @for (s of saves(); track s.key) {
                  <span [attr.title]="s.why || null">
                    <span aria-hidden="true">{{ s.proficient ? '●' : '○' }}</span>
                    {{ s.key.toUpperCase() }}
                    @if (s.total !== null) { {{ signed(s.total) }} } @else { <span class="text-muted">—</span> }
                  </span>
                }
              </p>

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                Skills
                @for (w of chips('skills'); track w.message) {
                  <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                }
              </h3>
              <p class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                @for (s of skills(); track s.name) {
                  <span [attr.title]="s.why || null">
                    <span aria-hidden="true">{{ s.mark === 'expertise' ? '◐' : s.mark === 'proficient' ? '●' : '○' }}</span>
                    {{ s.name }} {{ signed(s.total) }}
                  </span>
                } @empty {<span class="text-muted">None.</span>}
              </p>

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                Proficiencies
                @for (w of chips('proficiencies'); track w.message) {
                  <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                }
              </h3>
              <p class="mt-1 text-sm">
                {{ proficiencies() || 'None recorded.' }}
              </p>

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">Attacks</h3>
              @if (attacks().length) {
                <ul class="mt-1 space-y-1 text-sm">
                  @for (a of attacks(); track a.name) {
                    <li>{{ a.name }} {{ a.bonus }}{{ a.damage ? ', ' + a.damage : '' }}{{ a.notes ? ' (' + a.notes + ')' : '' }}</li>
                  }
                </ul>
              } @else {
                <p class="mt-1 text-sm text-muted" title="Attack rows are derived from the character's items; the builder writes them">None yet.</p>
              }

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                Features
                @for (w of chips('features'); track w.message) {
                  <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                }
              </h3>
              <p class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                @for (f of features(); track f.name) {<span>{{ f.name }}</span>} @empty {<span class="text-muted">None.</span>}
              </p>

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                Spells
                @for (w of chips('spells'); track w.message) {
                  <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                }
              </h3>
              @if (spellcasting().length || hasSpells(r.sheet)) {
                <div class="mt-1 text-sm">
                  @for (c of spellcasting(); track c.classUid) {
                    <p>{{ castingLabel(c) }}</p>
                  }
                  @if (slotCells().length) {
                    <p class="mt-1">Slots: @for (s of slotCells(); track s.label) {<span class="mr-3">{{ s.label }} {{ s.n }}</span>}</p>
                  }
                  @if (pact(); as p) {<p>Pact magic: {{ p.slots }} slots of {{ ordinal(p.slotLevel) }} level</p>}
                  @for (list of spellLists(); track list.label) {
                    <p class="mt-1"><span class="text-muted">{{ list.label }}:</span> {{ list.spells.join(', ') }}</p>
                    @if (list.label === 'Known') {
                      <p class="text-xs text-muted">Changes at level-up.</p>
                    }
                    @if (list.label === 'Cantrips') {
                      <p class="text-xs text-muted">Change at creation and level-up.</p>
                    }
                  } @empty {<p class="text-muted">No spells chosen.</p>}
                  @for (marker of preparedMarkerLines(); track marker) {
                    <p class="mt-1 text-xs text-muted">{{ marker }}</p>
                  }
                  @if (canReprepare() && !reprepareOpen()) {
                    <button type="button" id="cn-reprepare-open" class="cn-btn mt-2 min-h-[44px]" (click)="openReprepare()">Re-prepare</button>
                  }
                  @if (reprepareOpen()) {
                    <div
                      id="cn-reprepare-region"
                      tabindex="-1"
                      class="mt-2 rounded-lg border border-line bg-panel-2 p-2"
                      role="group"
                      aria-label="Re-prepare prepared spells"
                    >
                      <p class="mt-1 text-sm text-muted">
                        Each prepared-casting class keeps its own list and its own timing — pick per class; one save stores every list together.
                      </p>
                      @if (classSpellsLoading()) {
                        <p class="mt-1 text-sm text-muted">Loading the class spell list…</p>
                      } @else {
                        @for (row of editableRows(); track row.classUid) {
                          <div class="mt-2">
                            @if (preparedRows().length > 1) {
                              <p class="text-sm font-medium">{{ classNameOf(row.classUid) }}</p>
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
                          [attr.aria-disabled]="reprepareSaving() || null"
                          (click)="saveReprepare()"
                        >
                          Save prepared list
                        </button>
                        <button type="button" class="cn-btn min-h-[44px]" (click)="closeReprepare()">Cancel</button>
                      </div>
                    </div>
                  }
                </div>
              } @else {
                <p class="mt-1 text-sm text-muted">No spells — this character is not a spellcaster.</p>
              }

              <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                Equipment
                @for (w of chips('equipment'); track w.message) {
                  <span class="cn-badge-plain ml-1" [attr.title]="w.message">{{ w.notChecked ? '◇' : '△' }}<span class="sr-only"> {{ w.message }}</span></span>
                }
              </h3>
              <p class="mt-1 text-xs text-muted">
                A view over the character's
                <a class="cn-link touch:inline-flex touch:min-h-[44px] touch:items-center" [routerLink]="['/c', store.id(), 'inventory']">inventory</a> — change it there.
              </p>
              @if (inventory(); as inv) {
                @if (equipment().length || coinsLine()) {
                  <ul class="mt-1 space-y-1 text-sm">
                    @for (item of equipment(); track item.id) {
                      <li>
                        {{ item.name }}<span class="text-muted"> ×{{ item.quantity }}</span>
                        @if (item.attuned) {<span class="text-muted"> · attuned</span>}
                      </li>
                    }
                  </ul>
                  @if (coinsLine()) {<p class="mt-1 text-sm text-muted">{{ coinsLine() }}</p>}
                } @else {
                  <p class="mt-1 text-sm text-muted">Nothing yet.</p>
                }
              } @else if (inventoryError()) {
                <p class="mt-1 text-sm text-muted">{{ inventoryError() }}</p>
              } @else {
                <p class="mt-1 text-sm text-muted">Loading…</p>
              }

              @if (warnings().length || notChecked().length) {
                <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">Rule warnings</h3>
                <ul class="mt-1 space-y-1 text-sm">
                  @for (w of warnings(); track w.message) {
                    <li title="A rule the engine could not vouch for; the character saves anyway (warn only)">△ {{ w.message }}@if (w.field) { <span class="text-muted">({{ w.field }})</span>}</li>
                  }
                  @for (w of notChecked(); track w.message) {
                    <li title="This value is typed, not validated">◇ {{ w.message }}@if (w.field) { <span class="text-muted">({{ w.field }})</span>}</li>
                  }
                </ul>
              }

              @if (store.isGm()) {
                <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">GM notes</h3>
                <div class="mt-1 flex flex-wrap items-end gap-2">
                  <label class="min-w-0 flex-1 basis-64 text-sm">
                    <span class="sr-only">GM notes for {{ page().title }}</span>
                    <textarea
                      class="cn-input"
                      rows="3"
                      maxlength="2000"
                      placeholder="Only the GM sees this"
                      [value]="r.sheet.gmNotes ?? ''"
                      (input)="onGmNotes($any($event.target).value)"
                    ></textarea>
                  </label>
                  @if (gmSaved()) {<span class="text-xs text-muted" role="status">Saved</span>}
                </div>
              }
            </div>
          </details>
        }
      }
    }
    @if (pdfOpen() && read()) {
      <cn-sheet-pdf
        [campaignId]="store.id()!"
        [sheet]="read()!.sheet"
        [opener]="pdfOpener"
        (done)="pdfOpen.set(false)"
        (exported)="announce('PDF exported.')"
        (failed)="onFailed($event)"
      />
    }
    @if (levelUpOpen() && read() && options(); as opts) {
      <cn-level-up
        [campaignId]="store.id()!"
        [sheet]="read()!.sheet"
        [options]="opts"
        [opener]="levelUpOpener"
        (done)="levelUpOpen.set(false)"
        (saved)="onLevelUpSaved($event)"
        (stale)="onStale($event)"
        (failed)="onFailed($event)"
      />
    }
  `,
})
export class CharacterSheet {
  readonly page = input.required<PageDto>();

  private readonly store = inject(CampaignStore);
  private readonly layout = inject(LayoutService);
  private readonly live = inject(LiveService, { optional: true });
  private readonly api = inject(SheetService);
  private readonly play = inject(PlayApi);
  private readonly confirm = inject(ConfirmService);
  private readonly injector = inject(Injector);

  protected readonly state = signal<State>('loading');
  protected readonly error = signal('');
  protected readonly alert = signal('');
  protected readonly read = signal<{ sheet: SheetDto; drift: boolean } | null>(null);
  protected readonly options = signal<OptionsDto | null>(null);
  protected readonly inventory = signal<InventoryDto | null>(null);
  protected readonly inventoryError = signal('');
  protected readonly announcement = signal('');
  protected readonly collapsible = this.layout.phone;
  protected readonly open = signal(false);
  protected readonly pdfOpen = signal(false);
  /** The level-up wizard is open (C4.1); only an editor can open it (D18: a viewer sees no button). */
  protected readonly levelUpOpen = signal(false);
  /** 1.6.3 (C8.4, D41): the inline re-prepare editor is per class — one draft list and one offering per
   * prepared-casting class, keyed by class uid; the open/saving/loading flags are shared. */
  protected readonly reprepareOpen = signal(false);
  protected readonly reprepareDrafts = signal<Record<string, string[]>>({});
  protected readonly reprepareSaving = signal(false);
  protected readonly classSpellsByClass = signal<Record<string, readonly { uid: string; name: string; level: number }[]>>({});
  protected readonly classSpellsLoading = signal(false);
  private readonly classSpellsCache = new Map<string, readonly { uid: string; name: string; level: number }[]>();
  /** The builder is open over this legacy page ("Build this character", task C3.2). */
  protected readonly building = signal(false);
  protected readonly gmSaved = signal(false);
  private pdfOpener: HTMLElement | null = null;
  private levelUpOpener: HTMLElement | null = null;
  /** The Level up button: where focus goes when an undo removed the button that held it (never to BODY). */
  private readonly levelUpButtonRef = viewChild<ElementRef<HTMLElement>>('levelUpButton');
  private gmDraft: string | null = null;
  private gmTimer: ReturnType<typeof setTimeout> | undefined;
  private gmSavedTimer: ReturnType<typeof setTimeout> | undefined;

  /** The page's id alone: a computed, so a page-object swap that keeps the id (a peer's body edit, the
   * editor's own save) does not re-run the load below — the sheet section stays mounted, and an open
   * level-up wizard is never destroyed mid-flow by an unrelated page-body save. */
  private readonly pageId = computed(() => this.page().id);

  constructor() {
    // Load (and reload) the sheet of the page shown; the campaign id and page id are the only dependencies
    effect(() => {
      const id = this.pageId();
      const campaignId = this.store.id();
      if (campaignId) untracked(() => void this.load(campaignId, id));
    });
    // A peer's committed sheet or tracking write: refetch and announce diffs only, never the whole sheet
    effect(() => {
      const updated = this.live?.pageUpdated();
      const id = this.pageId();
      const campaignId = this.store.id();
      if (!updated || updated.pageId !== id || !campaignId || this.state() !== 'ready') return;
      untracked(() => void this.refresh(campaignId, id, true));
    });
  }

  protected readonly canEdit = computed(() => this.store.canEdit(this.page()));
  /** The latest level-up log entry as the server stamped it (C4.2): the page revision of that level-up and
   * the level it reached. Read tolerantly — a log without the stamp yields no undo button, never a guess. */
  protected readonly latestLevelUp = computed(() => {
    const r = this.read();
    if (!r) return null;
    const latest = rec(list(r.sheet.levelUpLog).at(-1));
    const revision = num(latest['revision']);
    return revision === null ? null : { revision, level: num(latest['level']) };
  });
  protected readonly digest = computed(() => digestLine(this.page().facet));
  protected readonly level = computed(() => (this.read() ? Number(rec(this.read()!.sheet.derived)['level']) || 1 : null));
  protected readonly proficiencyBonus = computed(() => (this.read() ? num(rec(this.read()!.sheet.derived)['proficiencyBonus']) : null));
  protected readonly headline = computed(() => {
    const r = this.read();
    return r ? classLine(r.sheet, this.options()) || this.page().title : '';
  });
  protected readonly summaryLine = computed(() => (this.read() ? warningsSummary(this.read()!.sheet.derived) : ''));
  protected readonly abilities = computed(() => (this.read() ? abilityRows(this.read()!.sheet.derived) : []));
  protected readonly saves = computed(() => (this.read() ? saveRows(this.read()!.sheet.derived) : []));
  protected readonly skills = computed(() => (this.read() ? skillRows(this.read()!.sheet.derived) : []));
  protected readonly features = computed(() =>
    this.read()
      ? list(rec(this.read()!.sheet.derived)['features'])
          .map((f) => ({ name: str(rec(f)['name']) }))
          .filter((f) => f.name !== '')
      : [],
  );
  protected readonly warnings = computed(() => (this.read() ? warningViews(this.read()!.sheet.derived).warnings : []));
  protected readonly notChecked = computed(() => (this.read() ? warningViews(this.read()!.sheet.derived).notChecked : []));
  protected readonly spellcasting = computed(() => (this.read() ? castingRows(this.read()!.sheet.derived) : []));
  /** 1.6.3 (C8.4, D41): the prepared-casting rows — each owns its own prepared list and its own timing. */
  protected readonly preparedRows = computed(() => this.spellcasting().filter((c) => c.prepared != null));
  /** The rows whose own gate allows a re-prepare now — the engine's per-class gate, the same one the server applies per sent key. */
  protected readonly editableRows = computed(
    () => this.preparedRows().filter((r) => classSpellGateOf(r) === 'allowed' && (r.prepared ?? 0) > 0),
  );
  protected readonly maxSlotLevel = computed(() => (this.read() ? maxSlotLevelOf(this.read()!.sheet.derived) : 0));
  /** The stored per-class lists through the engine's migration read — the drafts' seed and the save's diff base. */
  protected readonly storedByClass = computed(() => {
    const r = this.read();
    return r ? storedPreparedByClassOf(r.sheet, this.spellcasting()) : {};
  });
  /** One timing-marker line per prepared-casting class (D41): a single caster keeps the bare 1.6.2
   * wording; a multiclass build names the class so each line stays attributable. */
  protected readonly preparedMarkerLines = computed(() => {
    const rows = this.preparedRows();
    const multi = rows.length > 1;
    return rows
      .map((row) => {
        const marker = preparedMarkerForRow(row);
        if (!marker) return null;
        return multi ? `${this.classNameOf(row.classUid)}: ${marker}` : marker;
      })
      .filter((m): m is string => m !== null);
  });
  /** The Re-prepare button: only an editor, only when at least one class's own gate allows the edit (D37/D41). */
  protected readonly canReprepare = computed(() => this.canEdit() && this.editableRows().length > 0);
  protected readonly slotCells = computed(() => (this.read() ? slotCells(rec(this.read()!.sheet.derived)['slots']) : []));
  protected readonly pact = computed(() => {
    if (!this.read()) return null;
    const p = rec(rec(this.read()!.sheet.derived)['pact']);
    const slots = num(p['slots']);
    const slotLevel = num(p['slotLevel']);
    return slots !== null && slotLevel !== null ? { slots, slotLevel } : null;
  });
  protected readonly attacks = computed(() =>
    this.read()
      ? list(rec(this.read()!.sheet.derived)['attacks'])
          .map((a) => {
            const r = rec(a);
            return { name: str(r['name']), bonus: str(r['bonus']), damage: str(r['damage']), notes: str(r['notes']) };
          })
          .filter((a) => a.name !== '')
      : [],
  );
  protected readonly proficiencies = computed(() => {
    const d = this.read() ? rec(this.read()!.sheet.derived) : {};
    // The PL-1 grouping the PDF prints (§4.6): armour, weapons, tools, languages — one line, both views.
    return [
      ...list(d['armorProficiencies']).map(str),
      ...list(d['weaponProficiencies']).map(str),
      ...list(d['tools']).map(str),
      ...list(d['languages']).map(str),
    ]
      .filter(Boolean)
      .join(' · ');
  });
  protected readonly spellLists = computed(() => {
    const r = this.read();
    if (!r) return [];
    const spells = rec(rec(r.sheet.build)['spells']);
    const options = this.options()?.spells ?? [];
    const of = (label: string, uids: unknown) => {
      const names = list(uids).map((u) => spellName(str(u), options));
      return names.length ? { label, spells: names } : null;
    };
    // 1.6.3 (D41): the prepared lines are per class through the engine's migration read — one line per
    // prepared-casting class (a single caster keeps the bare 'Prepared' label; a multiclass build names
    // each class). A flat list stored with no prepared caster still prints, honestly labelled.
    const rows = castingRows(r.sheet.derived);
    const casters = rows.filter((c) => c.prepared != null);
    const byClass = storedPreparedByClassOf(r.sheet, rows);
    const multi = casters.length > 1;
    const preparedLines = casters
      .map((row) => of(multi ? `${this.classNameOf(row.classUid)} prepared` : 'Prepared', byClass[row.classUid] ?? []))
      .filter((l): l is { label: string; spells: string[] } => l !== null);
    const legacyFlat = casters.length === 0 ? of('Prepared', spells['prepared']) : null;
    return [of('Cantrips', spells['cantrips']), ...preparedLines, legacyFlat, of('Known', spells['known'])].filter(
      (l): l is { label: string; spells: string[] } => l !== null,
    );
  });
  protected readonly equipment = computed(() => {
    const inv = this.inventory();
    const id = this.page().id;
    return inv ? inv.items.filter((i) => i.ownerPageId === id) : [];
  });
  protected readonly coinsLine = computed(() => {
    const inv = this.inventory();
    const id = this.page().id;
    const coins = inv?.coins[id];
    if (!coins) return '';
    const parts = Object.entries(coins).filter(([, n]) => n > 0).map(([c, n]) => `${n} ${c}`);
    return parts.length ? parts.join(' · ') : '';
  });

  protected reload() {
    const campaignId = this.store.id();
    if (campaignId) void this.load(campaignId, this.page().id);
  }

  protected signed = signed;
  protected hasSpells = hasSpells;
  protected ordinal = (n: number): string => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);
  protected str = str;

  /** The △/◇ chips of a section heading (§6.1): the persisted findings whose field belongs to the section. */
  protected chips(section: 'identity' | 'skills' | 'proficiencies' | 'features' | 'spells' | 'equipment') {
    return this.read() ? sectionChips(this.read()!.sheet.derived, section) : [];
  }

  /** The chips of one ability cell (§6.1): the findings aimed at that ability's score. */
  protected chipsOf(key: string) {
    return this.read() ? abilityChipsOf(this.read()!.sheet.derived, key) : [];
  }

  /** The chips of the Abilities heading: the section's findings that are not aimed at one ability score. */
  protected abilityHeadingChips() {
    return this.read() ? abilitiesHeadingChips(this.read()!.sheet.derived) : [];
  }

  /** The display name of a class uid from the options vocabulary; the raw uid otherwise (honest, never guessed). */
  protected classNameOf(classUid: string): string {
    return this.options()?.classes.find((o) => o.uid === classUid)?.name ?? classUid;
  }

  /** The pick-list legend per class: the 1.6.2 wording for a single editable caster, class-named when
   * several lists share the editor (the e2e and a11y contracts key on the legend text). */
  protected pickLegend(row: CastingRow): string {
    const count = row.prepared ?? 0;
    return this.preparedRows().length > 1
      ? `${this.classNameOf(row.classUid)} prepared spells — pick ${count}`
      : `Prepared spells — pick ${count}`;
  }

  protected setReprepareDraft(classUid: string, uids: string[]) {
    this.reprepareDrafts.update((d) => ({ ...d, [classUid]: uids }));
  }

  protected castingLabel(c: { classUid: string; ability: string; saveDC: number | null; attackBonus: number | null }): string {
    const bits = [this.classNameOf(c.classUid)];
    if (c.ability) bits.push(c.ability.toUpperCase());
    if (c.saveDC !== null) bits.push(`save DC ${c.saveDC}`);
    if (c.attackBonus !== null) bits.push(`attack ${signed(c.attackBonus)}`);
    return bits.join(' · ');
  }

  /** The builder's save landed: the sheet exists now — reload the section and announce it (§2.4). */
  protected async onBuilt() {
    this.building.set(false);
    const campaignId = this.store.id();
    if (campaignId) await this.load(campaignId, this.page().id);
    this.announce('Character sheet built.');
  }

  protected onToggle(open: boolean) {
    if (this.collapsible()) this.open.set(open);
  }

  protected openPdf(button: HTMLElement) {
    this.pdfOpener = button;
    this.pdfOpen.set(true);
  }

  /** "Level up" (C4.1, D12): the wizard dialog opens with the fresh sheet's revision. */
  protected openLevelUp(button: HTMLElement) {
    this.levelUpOpener = button;
    this.levelUpOpen.set(true);
  }

  /** "Re-prepare" (1.6.3, C8.4, D41): the inline editor over one shared pick-list per editable class; the
   * drafts seed from the stored per-class lists (the engine's migration read — a legacy flat list starts
   * under its inheritance class), the offerings are the classes' own spell lists (C7.2's classSpells),
   * fetched lazily and cached per campaign+class. */
  protected openReprepare() {
    const r = this.read();
    if (!r || !this.canReprepare()) return;
    const drafts: Record<string, string[]> = {};
    for (const row of this.editableRows()) drafts[row.classUid] = [...(this.storedByClass()[row.classUid] ?? [])];
    this.reprepareDrafts.set(drafts);
    this.reprepareOpen.set(true);
    this.announce('Re-prepare editor opened.');
    afterNextRender(() => document.getElementById('cn-reprepare-region')?.focus(), { injector: this.injector });
    const campaignId = this.store.id();
    const uids = this.editableRows().map((c) => c.classUid);
    if (campaignId && uids.length) void this.loadSheetClassSpells(campaignId, uids);
  }

  /** The opener is re-created by the @if when the editor closes, so focus lands after the render that
   * re-creates it — the stored element would be detached (focus must never fall to body). */
  private focusReprepareOpen() {
    afterNextRender(() => document.getElementById('cn-reprepare-open')?.focus(), { injector: this.injector });
  }

  protected closeReprepare() {
    this.reprepareOpen.set(false);
    this.announce('Re-prepare cancelled.');
    this.focusReprepareOpen();
  }

  /** Save through the standalone re-prepare route (1.6.3, D41/D48): every editable class's wholesale list
   * travels in the one write; the server materialises any legacy flat list, applies the shared per-class
   * gate and merges per key — the web never migrates a multiclass flat list silently. The full editable
   * map is sent even when unchanged, so a stale revision still answers 409 with the current sheet (never
   * replayed); a content-identical write stores nothing under D44's suppression. */
  protected async saveReprepare() {
    const campaignId = this.store.id();
    const r = this.read();
    if (!campaignId || !r || this.reprepareSaving()) return;
    const drafts = this.reprepareDrafts();
    const sent: Record<string, string[]> = {};
    for (const row of this.editableRows()) sent[row.classUid] = drafts[row.classUid] ?? [];
    this.reprepareSaving.set(true);
    try {
      const sheet = await this.api.reprepare(campaignId, r.sheet.pageId, r.sheet.revision, sent);
      this.reprepareOpen.set(false);
      this.onSaved(sheet, 'Prepared spells updated.');
      this.focusReprepareOpen();
    } catch (err) {
      if (err instanceof StaleSheetError) await this.onStale(err.current);
      else this.alert.set(errorMessage(err));
    } finally {
      this.reprepareSaving.set(false);
    }
  }

  /** The editable classes' own spell lists with levels (C7.2), stored per class uid — each class's pick-list
   * offers its own list (D41). Cached per campaign+class like the builder's. */
  private async loadSheetClassSpells(campaignId: string, uids: readonly string[]) {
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
    if (this.store.id() !== campaignId) return;
    const byClass: Record<string, readonly { uid: string; name: string; level: number }[]> = {};
    uids.forEach((uid, i) => (byClass[uid] = lists[i] ?? []));
    this.classSpellsByClass.set(byClass);
    this.classSpellsLoading.set(false);
  }

  /** A level-up landed: adopt the answer, announce it, and let the page's live stream tell other viewers. */
  protected onLevelUpSaved(sheet: SheetDto) {
    this.alert.set('');
    this.read.update((r) => (r && r.sheet.pageId === sheet.pageId ? { ...r, sheet } : r));
    this.announce(`Level ${Number(rec(sheet.derived)['level']) || ''} reached.`);
  }

  /**
   * "Undo level-up" (C4.2): the latest level-up only, after a confirmation. The server restores the sheet
   * and the facets as a new history revision and keeps the play state; it refuses an older level-up or a
   * sheet edited since (400, shown inline) and answers a stale revision with 409 + the current sheet.
   */
  protected async undoLevelUp() {
    const campaignId = this.store.id();
    const r = this.read();
    const latest = this.latestLevelUp();
    if (!campaignId || !r || !latest) return;
    const ok = await this.confirm.ask({
      title: 'Undo the latest level-up?',
      message:
        latest.level !== null
          ? `Level ${latest.level} is undone: the sheet returns to the state before that level-up, recorded as a new history revision. Death saves, conditions, exhaustion and concentration are kept.`
          : 'The sheet returns to the state before the latest level-up, recorded as a new history revision. Death saves, conditions, exhaustion and concentration are kept.',
      confirmLabel: 'Undo level-up',
    });
    if (!ok) return;
    // The sheet may have moved while the dialog was open: never undo a different level-up than the one confirmed.
    if (this.read()?.sheet.revision !== r.sheet.revision || this.latestLevelUp()?.revision !== latest.revision) {
      this.alert.set('The sheet changed while the dialog was open; nothing was undone.');
      return;
    }
    try {
      const sheet = await this.api.undoLevelUp(campaignId, r.sheet.pageId, r.sheet.revision, latest.revision);
      this.alert.set('');
      this.read.update((cur) => (cur && cur.sheet.pageId === sheet.pageId ? { ...cur, sheet } : cur));
      this.announce('Level-up undone.');
      // The confirm returned focus to the undo button, which the now-empty log removes: move it to Level up
      // (the dialog hands focus back before it settles, so this runs after — no race).
      this.levelUpButtonRef()?.nativeElement.focus();
    } catch (err) {
      if (err instanceof StaleSheetError) await this.onStale(err.current);
      else this.alert.set(errorMessage(err));
    }
  }

  /** The band's own write landed: adopt the answer and announce the sentence (empty-then-set, so identical sentences re-announce). */
  protected onSaved(sheet: SheetDto, sentence: string) {
    this.alert.set('');
    this.read.update((r) => (r && r.sheet.pageId === sheet.pageId ? { ...r, sheet } : r));
    if (sentence) this.announce(sentence);
  }

  /** A stale write (409): the fresh values replace the edit, the alert says what happened, focus stays — the write is never replayed. */
  protected async onStale(current: SheetDto | null) {
    const campaignId = this.store.id();
    if (current) this.read.update((r) => (r ? { ...r, sheet: current } : r));
    else if (campaignId) await this.refresh(campaignId, this.page().id, false);
    this.alert.set('Changed underneath — the sheet was updated by someone else.');
  }

  protected onFailed(message: string) {
    this.alert.set(message);
  }

  protected announce(text: string) {
    this.announcement.set('');
    if (text) queueMicrotask(() => this.announcement.set(text));
  }

  protected onGmNotes(value: string) {
    this.gmDraft = value;
    clearTimeout(this.gmTimer);
    this.gmTimer = setTimeout(() => void this.flushGmNotes(), 700);
  }

  protected async flushGmNotes() {
    clearTimeout(this.gmTimer);
    const draft = this.gmDraft;
    this.gmDraft = null;
    const r = this.read();
    const campaignId = this.store.id();
    if (draft === null || !r || !campaignId || draft === (r.sheet.gmNotes ?? '')) return;
    try {
      const sheet = await this.api.updateGmNotes(campaignId, r.sheet.pageId, r.sheet.revision, draft);
      this.alert.set('');
      this.read.update((cur) => (cur && cur.sheet.pageId === sheet.pageId ? { ...cur, sheet } : cur));
      this.gmSaved.set(true);
      clearTimeout(this.gmSavedTimer);
      this.gmSavedTimer = setTimeout(() => this.gmSaved.set(false), 2000);
    } catch (err) {
      if (err instanceof StaleSheetError) {
        await this.onStale(err.current);
      } else {
        this.alert.set(errorMessage(err));
      }
    }
  }

  private async load(campaignId: string, pageId: string) {
    this.state.set('loading');
    this.alert.set('');
    this.announcement.set('');
    this.read.set(null);
    this.options.set(null);
    this.inventory.set(null);
    this.inventoryError.set('');
    this.classSpellsByClass.set({});
    this.classSpellsLoading.set(false);
    this.reprepareOpen.set(false);
    this.reprepareDrafts.set({});
    try {
      const { sheet, drift } = await this.api.read(campaignId, pageId);
      if (this.page().id !== pageId || this.store.id() !== campaignId) return;
      if (!sheet) {
        this.state.set('none');
        return;
      }
      this.read.set({ sheet, drift });
      this.state.set('ready');
      // Spell and condition names (identifiers only); a failure degrades to the honest raw uid, never a guess
      void this.api.options(campaignId).then(
        (options) => {
          if (this.page().id === pageId) this.options.set(options);
        },
        () => undefined,
      );
      // The one source of equipment (C0.4 §4): the inventory, never `derived.equipment`
      void this.play.inventory(campaignId).then(
        (inv) => {
          if (this.page().id === pageId) this.inventory.set(inv);
        },
        (err) => {
          if (this.page().id === pageId) this.inventoryError.set(errorMessage(err));
        },
      );
    } catch (err) {
      if (this.page().id !== pageId || this.store.id() !== campaignId) return;
      this.error.set(errorMessage(err));
      this.state.set('error');
    }
  }

  /** A `page-updated` pointer: refetch, then announce the tracking diff (or, for a build change, that the sheet changed). */
  private async refresh(campaignId: string, pageId: string, announceDiff: boolean) {
    const prev = this.read()?.sheet ?? null;
    try {
      const { sheet, drift } = await this.api.read(campaignId, pageId);
      if (this.page().id !== pageId || !sheet) return;
      this.read.set({ sheet, drift });
      if (!announceDiff) return;
      const name = this.page().title || 'this character';
      const sentence = diffSentence(name, prev, sheet);
      if (sentence) this.announce(sentence);
    } catch {
      /* the next event or reload finds out */
    }
  }
}

/** The live-update sentence: tracking diffs as sentences (the tracker pattern), rest diffs likewise, a build change as one honest line. */
function diffSentence(name: string, prev: SheetDto | null, next: SheetDto): string {
  const tracking = describeTrackingChanges(name, prev, next);
  if (tracking) return tracking;
  const rest = describeRestChanges(name, prev, next);
  if (rest) return rest;
  return prev && JSON.stringify(prev.derived) !== JSON.stringify(next.derived) ? `${name}'s sheet was updated.` : '';
}
