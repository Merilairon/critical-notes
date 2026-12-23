import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { abilityModifier, getRuleset, signedNumber, type RulesetId } from '@cn/fivetools';
import { DiceService } from '../../core/dice.service';
import { errorMessage } from '../../core/http.interceptor';
import { inertOutside } from '../../core/inert';
import { BuilderData } from './builder-data';
import { featOptions } from './builder-plan';
import { SheetService, StaleSheetError } from './sheet.service';
import {
  averageHpGain,
  emptyWizardChoices,
  hpGain,
  maxSlotLevel,
  offerOptions,
  ownCantripsOf,
  payloadChoices,
  planOf,
  wizardSteps,
  type LevelUpPlanDto,
  type SpellCounts,
  type WizardChoices,
  type WizardStep,
} from './level-up-view';
import { castingRows, storedPreparedByClassOf, type OptionsDto, type SheetDto } from './sheet-view';

const DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The level-up draft (D10's third key family): one per page, kept 30 days, cleared by a confirmed level-up. */
const draftKeyOf = (pageId: string): string => `cn-lvl-${pageId}`;

/**
 * The level-up wizard (task C4.1; docs/design/character-builder-ui.md §5, D12–D16): a modal dialog on the
 * PC page. The entry offers "Advance in <class>" or "Add a new class" (D15); the plan comes from the
 * server's preview (its option lists are computed over the campaign's visible content); the wizard then
 * renders EXACTLY the steps that level needs (D13) — what-changes, the choice steps, the HP method
 * (always, D14), the summary with the HP result — and Confirm sends one `level_up` revision. Warn-only
 * (D11): an unmet multiclass prerequisite is a warning that rides the sheet, never a block. The draft
 * survives an accidental close (Escape keeps it, D10); a 409 keeps the choices and re-asks.
 */
@Component({
  selector: 'cn-level-up',
  imports: [A11yModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="fixed inset-0 z-60 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:pt-[8vh]">
      <div
        cdkTrapFocus
        role="dialog"
        aria-modal="true"
        aria-labelledby="cn-lvl-title"
        class="w-full max-w-lg rounded-xl border border-line bg-panel p-4 shadow-2xl"
      >
        <div class="flex items-start justify-between gap-2">
          <h2 #heading id="cn-lvl-title" class="font-display text-xl font-bold" tabindex="-1">
            Level up — {{ name() }}@if (plan(); as p) { ({{ levelFrom() }} → {{ p.level }})}
          </h2>
          <button #cancelButton type="button" class="cn-btn px-2 py-0.5" (click)="close(true)">Close</button>
        </div>
        <div class="sr-only" role="status" aria-live="polite">{{ announcement() }}</div>
        @if (alert(); as a) {
          <p class="mt-2 rounded-lg border border-accent/50 bg-accent/5 px-3 py-2 text-sm" role="alert">{{ a }}</p>
        }
        @if (inRunningCombat()) {
          <p class="mt-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm" role="status">
            △ This character is in a running combat. Leveling up does not pause or change it.
          </p>
        }
        @if (draftBanner()) {
          <p class="mt-2 text-sm text-muted">{{ draftBanner() }}</p>
        }

        @if (phase() === 'entry') {
          <p class="mt-2 text-sm text-muted">Choose how this character advances.</p>
          <fieldset class="mt-3">
            <legend class="text-xs font-semibold tracking-wide text-muted uppercase">Advance</legend>
            <div class="mt-1 flex flex-col">
              @for (c of currentClasses(); track c.uid) {
                <label class="flex min-h-[44px] items-center gap-2 text-sm">
                  <input type="radio" name="cn-lvl-advance" [value]="c.uid" [checked]="choices().classUid === c.uid" (change)="pickAdvance(c.uid)" />
                  Advance in {{ c.name }}
                </label>
              }
              <label class="flex min-h-[44px] items-center gap-2 text-sm">
                <input type="radio" name="cn-lvl-advance" value="__new" [checked]="addingNew()" (change)="startAdd()" />
                Add a new class
              </label>
            </div>
            @if (addingNew()) {
              <label class="mt-2 block text-sm">
                <span class="text-muted">New class</span>
                <select class="cn-input mt-1" (change)="pickNewClass($any($event.target).value)">
                  <option value="">— choose a class —</option>
                  @for (o of newClassOptions(); track o.uid) {
                    <option [value]="o.uid">{{ o.name }}</option>
                  }
                </select>
              </label>
            }
          </fieldset>
        } @else if (plan(); as p) {
          <ol class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            @for (s of steps(); track s.id; let i = $index) {
              <li>
                @if (i === stepIndex()) {<span class="font-semibold text-ink">Step {{ i + 1 }} of {{ steps().length }} · {{ s.label }}</span>}
                @else if (i < stepIndex()) {<span>{{ s.label }} ✓</span>}
                @else {<span>{{ s.label }}</span>}
              </li>
            }
          </ol>
          <h3 class="mt-3 font-semibold" tabindex="-1" #stepHeading>
            {{ steps()[stepIndex()]!.label }}
            @if (steps()[stepIndex()]!.id !== 'what' && steps()[stepIndex()]!.id !== 'summary') {<span class="ml-2 text-sm font-normal text-muted">Step {{ stepIndex() + 1 }} of {{ steps().length }}</span>}
          </h3>

          @switch (steps()[stepIndex()]!.id) {
            @case ('what') {
              <p class="mt-1 text-sm"><span class="text-muted">Proficiency bonus</span> {{ pbFrom() }} → {{ pbTo() }}</p>
              @for (f of p.features; track f.name) {
                <p class="mt-1 text-sm">{{ f.name }}@if (f.byHand) { <span class="text-muted" title="This feature's effect is by hand">△</span> }</p>
              } @empty {<p class="mt-1 text-sm text-muted">No new features at this level.</p>}
              @if (p.spells.newSlots.length) {
                <p class="mt-1 text-sm"><span class="text-muted">Slots after this level:</span> {{ slotLine(p) }}</p>
              }
              @if (p.hitDieFaces; as faces) {<p class="mt-1 text-sm text-muted">+1 hit die d{{ faces }}</p>}
              @if (p.subclass.required) {<p class="mt-1 text-sm text-muted">This level chooses the subclass.</p>}
              @if (p.multiclass; as mc) {
                <p class="mt-2 text-sm font-semibold">Multiclass entry</p>
                @if (mc.requirements.length) {
                  <p class="mt-1 text-sm">
                    Prerequisites:
                    @for (r of mc.requirements; track r.ability) {
                      <span class="mr-2">{{ abilityLabel(r.ability) }} {{ score(r.ability) }} (needs {{ r.score }}) {{ score(r.ability) >= r.score ? '✓' : '✗' }}</span>
                    }
                  </p>
                } @else {
                  <p class="mt-1 text-sm text-muted">Prerequisites: none recorded — the check is by hand.</p>
                }
                @if (mc.met === false) {<p class="mt-1 text-sm" title="A warning that stays on the sheet (warn only)">△ The prerequisite is not met — you can continue, and the warning stays on the sheet.</p>}
                @if (mc.gained.length) {<p class="mt-1 text-sm"><span class="text-muted">You gain:</span> {{ mc.gained.join(', ') }}</p>}
                <p class="mt-1 text-sm text-muted">You do NOT gain: the new class's level-1 hit die maximum, saving throws, or starting equipment.</p>
              }
              @for (w of p.warnings; track w.message) {<p class="mt-1 text-sm" title="A rule the engine could not vouch for">△ {{ w.message }}</p>}
            }
            @case ('subclass') {
              <fieldset class="mt-2">
                <legend class="text-sm text-muted">Choose the subclass (leaving it empty saves a warning instead)</legend>
                <div class="mt-1 flex flex-col">
                  @for (o of p.subclass.options; track o.uid) {
                    <label class="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="radio" name="cn-lvl-subclass" [value]="o.uid" [checked]="choices().subclassUid === o.uid" (change)="patch({ subclassUid: o.uid })" />
                      {{ o.name }}
                    </label>
                  }
                </div>
              </fieldset>
            }
            @case ('feat') {
              @if (p.asiChoice) {
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Ability score improvement</legend>
                  <div class="mt-1 flex flex-col gap-2">
                    <label class="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="radio" name="cn-lvl-asi" value="single" [checked]="choices().asiMode === 'single'" (change)="patch({ asiMode: 'single' })" />
                      +2 in one ability
                    </label>
                    @if (choices().asiMode === 'single') {
                      <label class="block text-sm">Ability
                        <select class="cn-input mt-1" (change)="patch({ asiOne: $any($event.target).value })">
                          <option value="">— choose —</option>
                          @for (a of abilities; track a) {<option [value]="a">{{ a.toUpperCase() }}</option>}
                        </select>
                      </label>
                    }
                    <label class="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="radio" name="cn-lvl-asi" value="split" [checked]="choices().asiMode === 'split'" (change)="patch({ asiMode: 'split' })" />
                      +1 in two abilities
                    </label>
                    @if (choices().asiMode === 'split') {
                      <div class="grid grid-cols-2 gap-2">
                        <label class="block text-sm">First
                          <select class="cn-input mt-1" (change)="patch({ asiTwoA: $any($event.target).value })">
                            <option value="">— choose —</option>
                            @for (a of abilities; track a) {<option [value]="a">{{ a.toUpperCase() }}</option>}
                          </select>
                        </label>
                        <label class="block text-sm">Second
                          <select class="cn-input mt-1" (change)="patch({ asiTwoB: $any($event.target).value })">
                            <option value="">— choose —</option>
                            @for (a of abilities; track a) {<option [value]="a">{{ a.toUpperCase() }}</option>}
                          </select>
                        </label>
                      </div>
                    }
                  </div>
                </fieldset>
              }
              @if (p.featChoice; as fc) {
                <label class="mt-2 block text-sm">
                  <span class="text-muted">Feat (a {{ fc.categories.join(' / ') }} feat)</span>
                  <select class="cn-input mt-1" (change)="pickFeat($any($event.target).value)">
                    <option value="">— choose a feat —</option>
                    @for (o of featList(); track o.uid) {
                      <option [value]="o.uid">{{ o.name }}</option>
                    }
                  </select>
                </label>
                @if (asiFeatChosen()) {
                  <p class="mt-2 text-sm text-muted">This feat increases ability scores:</p>
                  <div class="mt-1 grid grid-cols-2 gap-2">
                    <label class="block text-sm">+2 in
                      <select class="cn-input mt-1" (change)="pickFeatScore(0, $any($event.target).value, 2)">
                        <option value="">— choose —</option>
                        @for (a of abilities; track a) {<option [value]="a">{{ a.toUpperCase() }}</option>}
                      </select>
                    </label>
                    <label class="block text-sm">+1 in one more
                      <select class="cn-input mt-1" (change)="pickFeatScore(1, $any($event.target).value, 1)">
                        <option value="">— none —</option>
                        @for (a of abilities; track a) {<option [value]="a">{{ a.toUpperCase() }}</option>}
                      </select>
                    </label>
                  </div>
                }
              }
            }
            @case ('spells') {
              @if (cantripNeed() > 0) {
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Cantrips — pick {{ cantripNeed() }} (no slot filter)</legend>
                  <div class="mt-1 grid gap-0 sm:grid-cols-2">
                    @for (s of spellOptions(0); track s.uid) {
                      <label class="flex min-h-[44px] items-center gap-2 text-sm">
                        <input type="checkbox" [checked]="choices().cantrips.includes(s.uid)" (change)="togglePick('cantrips', s.uid, cantripNeed(), $any($event.target).checked)" />
                        {{ s.name }}
                      </label>
                    }
                  </div>
                  <p class="mt-1 text-sm text-muted">{{ choices().cantrips.length }} of {{ cantripNeed() }} picked</p>
                </fieldset>
              }
              @if (knownNeed() > 0) {
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Spells known — pick {{ knownNeed() }} (up to {{ maxSlot() }}{{ ordinal(maxSlot()) }} level)</legend>
                  <div class="mt-1 grid gap-0 sm:grid-cols-2">
                    @for (s of spellOptions(99); track s.uid) {
                      <label class="flex min-h-[44px] items-center gap-2 text-sm">
                        <input type="checkbox" [checked]="choices().knownAdds.includes(s.uid)" (change)="togglePick('knownAdds', s.uid, knownNeed(), $any($event.target).checked)" />
                        {{ s.name }}
                      </label>
                    }
                  </div>
                  <p class="mt-1 text-sm text-muted">{{ choices().knownAdds.length }} of {{ knownNeed() }} picked</p>
                </fieldset>
              }
              @if (knownReplaceOffered()) {
                <!-- 1.6.2 (C7.6, D39): the optional "Replace one" sub-step — pick one known spell, then its
                     replacement from the same filtered list (design §5.2's decided shape). -->
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Replace one (optional — the known list changes only at level-up)</legend>
                  <div class="mt-1 flex flex-wrap items-end gap-x-3 gap-y-2">
                    <label class="flex min-h-[44px] flex-col justify-center gap-1 text-sm">
                      <span class="text-muted">Spell to replace</span>
                      <select class="cn-input min-h-[44px]" [value]="choices().knownRemove ?? ''" (change)="setKnownRemove($any($event.target).value)" aria-label="Spell to replace">
                        <option value="">— none —</option>
                        @for (uid of currentKnown(); track uid) {
                          <option [value]="uid">{{ spellNameOf(uid) }}</option>
                        }
                      </select>
                    </label>
                    @if (choices().knownRemove) {
                      <label class="flex min-h-[44px] flex-col justify-center gap-1 text-sm">
                        <span class="text-muted">Replacement</span>
                        <select class="cn-input min-h-[44px]" [value]="choices().knownReplaceWith ?? ''" (change)="setKnownReplaceWith($any($event.target).value)" aria-label="Replacement spell">
                          <option value="">— pick —</option>
                          @for (s of replaceOptions(); track s.uid) {
                            <option [value]="s.uid">{{ s.name }}</option>
                          }
                        </select>
                      </label>
                    }
                  </div>
                  @if (choices().knownRemove && !choices().knownReplaceWith) {
                    <p class="mt-1 text-sm text-muted">No replacement picked — the known list loses one spell (the count warning rides the sheet).</p>
                  }
                </fieldset>
              }
              @if (cantripReplaceOffered()) {
                <!-- 1.6.3 (C8.5, D42 as amended by D45–D47): the cantrip replacement sub-step — the
                     C7.6 two-select pattern. D46: an optional feature's taken-state is unrecorded,
                     so the offer says so honestly (the legend says "optional" only where the marker
                     carries it — the Artificer's core Spellcasting is not optional). D47: where the
                     feature lists the known swap beside the cantrip one, the note says so; the two
                     sub-steps stay independent writes (no exclusivity is enforced engine-side). -->
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Replace one cantrip{{ cantripReplaceFeature() ? ' — ' + cantripReplaceFeature() : '' }}{{ cantripReplaceOptional() ? ' (optional)' : '' }}</legend>
                  @if (cantripReplaceKnownAlternative()) {
                    <p class="mt-1 text-sm text-muted">
                      {{ cantripReplaceFeature() ?? 'The feature' }} lists both swaps at this level — a cantrip replacement or a known/pact-spell swap; the feature is optional and its taken-state is not recorded (the warning rides the sheet).
                    </p>
                  }
                  <div class="mt-1 flex flex-wrap items-end gap-x-3 gap-y-2">
                    <label class="flex min-h-[44px] flex-col justify-center gap-1 text-sm">
                      <span class="text-muted">Cantrip to replace</span>
                      <select class="cn-input min-h-[44px]" [value]="choices().cantripRemove ?? ''" (change)="setCantripRemove($any($event.target).value)" aria-label="Cantrip to replace">
                        <option value="">— none —</option>
                        @for (uid of currentCantrips(); track uid) {
                          <option [value]="uid">{{ spellNameOf(uid) }}</option>
                        }
                      </select>
                    </label>
                    @if (choices().cantripRemove) {
                      <label class="flex min-h-[44px] flex-col justify-center gap-1 text-sm">
                        <span class="text-muted">Replacement cantrip</span>
                        <select class="cn-input min-h-[44px]" [value]="choices().cantripReplaceWith ?? ''" (change)="setCantripReplaceWith($any($event.target).value)" aria-label="Replacement cantrip">
                          <option value="">— pick —</option>
                          @for (s of replaceCantripOptions(); track s.uid) {
                            <option [value]="s.uid">{{ s.name }}</option>
                          }
                        </select>
                      </label>
                    }
                  </div>
                  @if (choices().cantripRemove && !choices().cantripReplaceWith) {
                    <p class="mt-1 text-sm text-muted">No replacement picked — the cantrips list loses one (the count warning rides the sheet).</p>
                  }
                </fieldset>
              }
              @if (preparedWhole() != null) {
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Prepared spells — the whole list, {{ preparedTotal() }} (this list changes only at level-up)</legend>
                  <div class="mt-1 flex flex-wrap gap-2">
                    @for (uid of preparedWhole()!; track uid) {
                      <span class="cn-badge-plain">{{ spellNameOf(uid) }} <button type="button" class="ml-1 inline-flex h-11 w-11 items-center justify-center text-muted" (click)="removePrepared(uid)" aria-label="Remove {{ spellNameOf(uid) }} from the prepared list">×</button></span>
                    }
                  </div>
                  <p class="mt-2 text-sm text-muted">Add from the class list:</p>
                  <div class="mt-1 grid gap-0 sm:grid-cols-2">
                    @for (s of spellOptions(99); track s.uid) {
                      @if (!preparedWhole()!.includes(s.uid)) {
                        <label class="flex min-h-[44px] items-center gap-2 text-sm">
                          <input type="checkbox" [checked]="choices().preparedAdds.includes(s.uid)" (change)="addPrepared(s.uid, $any($event.target).checked)" />
                          {{ s.name }}
                        </label>
                      }
                    }
                  </div>
                  <p class="mt-1 text-sm text-muted">{{ preparedWhole()!.length }} of {{ preparedTotal() }} prepared</p>
                </fieldset>
              } @else if (preparedNeed() > 0) {
                <fieldset class="mt-2">
                  <legend class="text-sm text-muted">Prepared spells — pick {{ preparedNeed() }} more (up to {{ maxSlot() }}{{ ordinal(maxSlot()) }} level)</legend>
                  <div class="mt-1 grid gap-0 sm:grid-cols-2">
                    @for (s of spellOptions(99); track s.uid) {
                      <label class="flex min-h-[44px] items-center gap-2 text-sm">
                        <input type="checkbox" [checked]="choices().preparedAdds.includes(s.uid)" (change)="togglePick('preparedAdds', s.uid, preparedNeed(), $any($event.target).checked)" />
                        {{ s.name }}
                      </label>
                    }
                  </div>
                  <p class="mt-1 text-sm text-muted">{{ choices().preparedAdds.length }} of {{ preparedNeed() }} picked</p>
                </fieldset>
              }
            }
            @case ('invocations') {
              <fieldset class="mt-2">
                <legend class="text-sm text-muted">Invocations — pick {{ invocationNeed() }}</legend>
                <div class="mt-1 flex flex-col">
                  @for (o of offerOptions(p, 'ei'); track o.uid) {
                    <label class="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="checkbox" [checked]="choices().invocations.includes(o.uid)" (change)="togglePick('invocations', o.uid, invocationNeed(), $any($event.target).checked)" />
                      {{ o.name }}
                    </label>
                  }
                </div>
                <p class="mt-1 text-sm text-muted">{{ choices().invocations.length }} of {{ invocationNeed() }} picked</p>
              </fieldset>
            }
            @case ('pact') {
              <fieldset class="mt-2">
                <legend class="text-sm text-muted">Choose the pact</legend>
                <div class="mt-1 flex flex-col">
                  @for (o of offerOptions(p, 'pb'); track o.uid) {
                    <label class="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="radio" name="cn-lvl-pact" [value]="o.uid" [checked]="choices().pact === o.uid" (change)="patch({ pact: o.uid })" />
                      {{ o.name }}
                    </label>
                  }
                </div>
              </fieldset>
            }
            @case ('fightingStyle') {
              <fieldset class="mt-2">
                <legend class="text-sm text-muted">Choose the fighting style</legend>
                <div class="mt-1 flex flex-col">
                  @for (o of offerOptions(p, 'fs'); track o.uid) {
                    <label class="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="radio" name="cn-lvl-fs" [value]="o.uid" [checked]="choices().fightingStyle === o.uid" (change)="patch({ fightingStyle: o.uid })" />
                      {{ o.name }}
                    </label>
                  }
                </div>
              </fieldset>
            }
            @case ('hp') {
              <fieldset class="mt-2">
                <legend class="text-sm text-muted">Hit points — the method is stored per level</legend>
                <div class="mt-1 flex flex-col gap-2">
                  <label class="flex min-h-[44px] items-center gap-2 text-sm">
                    <input type="radio" name="cn-lvl-hp" value="average" [checked]="choices().hpMethod === 'average'" (change)="patch({ hpMethod: 'average' })" />
                    Average ({{ averageGain() }})
                  </label>
                  <label class="flex min-h-[44px] items-center gap-2 text-sm">
                    <input type="radio" name="cn-lvl-hp" value="roll" [checked]="choices().hpMethod === 'roll'" (change)="patch({ hpMethod: 'roll' })" />
                    Roll
                  </label>
                  @if (choices().hpMethod === 'roll') {
                    <div class="flex flex-wrap items-center gap-2 text-sm">
                      <button type="button" class="cn-btn" (click)="rollHp()">Roll d{{ plan()?.hitDieFaces }}</button>
                      @if (choices().hpRoll != null) {<span role="status">{{ choices().hpRoll }}</span>}
                    </div>
                  }
                  <label class="flex min-h-[44px] items-center gap-2 text-sm">
                    <input type="radio" name="cn-lvl-hp" value="manual" [checked]="choices().hpMethod === 'manual'" (change)="patch({ hpMethod: 'manual' })" />
                    Type the gain
                  </label>
                  @if (choices().hpMethod === 'manual') {
                    <input type="number" inputmode="numeric" class="cn-input max-w-24" [value]="choices().hpManual ?? ''" (input)="patch({ hpManual: toInt($any($event.target).value) })" aria-label="The HP gain of this level" />
                  }
                </div>
              </fieldset>
            }
            @case ('summary') {
              <p class="mt-1 text-sm">
                <span class="text-muted">Hit points</span> {{ hpMaxFrom() }} → {{ hpMaxTo() }}
                @if (gain(); as g) { ({{ signed(g) }})}
                @if (choices().hpMethod === 'average') { — average } @else if (choices().hpMethod === 'roll') { — rolled {{ choices().hpRoll }} } @else { — typed }
              </p>
              <p class="mt-1 text-sm"><span class="text-muted">Proficiency</span> {{ pbFrom() }} → {{ pbTo() }}</p>
              @for (f of p.features; track f.name) {<p class="mt-1 text-sm">{{ f.name }}</p>}
              <p class="mt-1 text-sm text-muted">Facets written in the same transaction: classes, hpMax, abilities, speed, passive perception.</p>
            }
          }

          <div class="mt-4 flex flex-wrap justify-between gap-2 text-sm">
            <button type="button" class="cn-btn" [attr.aria-disabled]="stepIndex() === 0 ? '' : null" (click)="back()">Back</button>
            <div class="flex flex-wrap gap-2">
              @if (steps()[stepIndex()]!.id === 'summary') {
                <button #cancelButton2 type="button" class="cn-btn" (click)="close(false)">Cancel</button>
                <button type="button" class="cn-btn-primary" [attr.aria-disabled]="confirming() || null" (click)="confirm()">
                  @if (confirming()) {Confirming…} @else {Confirm level {{ p.level }}}
                </button>
              } @else {
                <button type="button" class="cn-btn-primary" (click)="next()">Next: {{ nextLabel() }}</button>
              }
            </div>
          </div>
        } @else {
          <p class="mt-3 text-sm text-muted">Loading the level's plan…</p>
        }
      </div>
    </div>
  `,
})
export class LevelUp {
  readonly campaignId = input.required<string>();
  readonly sheet = input.required<SheetDto>();
  readonly options = input.required<OptionsDto>();
  /** The button that opened the wizard: focus returns to it. */
  readonly opener = input<HTMLElement | null>(null);
  readonly done = output<void>();
  /** The level-up landed: the fresh sheet travels with it (the section re-renders from the answer). */
  readonly saved = output<SheetDto>();
  /** A 409: the fresh sheet travels (the section adopts it); the wizard keeps the choices and re-asks. */
  readonly stale = output<SheetDto | null>();
  readonly failed = output<string>();

  private readonly api = inject(SheetService);
  private readonly data = inject(BuilderData);
  private readonly dice = inject(DiceService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');

  protected readonly phase = signal<'entry' | 'steps'>('entry');
  protected readonly plan = signal<LevelUpPlanDto | null>(null);
  /** C4.2: the character is a combatant of a running tracker — the wizard warns, never blocks. */
  protected readonly inRunningCombat = signal(false);
  protected readonly stepIndex = signal(0);
  protected readonly choices = signal<WizardChoices>(emptyWizardChoices(''));
  protected readonly alert = signal('');
  protected readonly announcement = signal('');
  protected readonly draftBanner = signal('');
  protected readonly confirming = signal(false);
  private readonly feats = signal<readonly { uid: string; name: string; categories: readonly string[] }[]>([]);
  private restore: (() => void) | undefined;
  private revision: number | null = null;
  private draftTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly abilities = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

  constructor() {
    afterNextRender(() => {
      this.restore = inertOutside(this.host.nativeElement);
      this.heading().nativeElement.focus();
      // Boot (inputs are set by now): the feats for a feat step, a surviving draft. No pre-selected
      // advance — the choice is an explicit click that loads the plan (a pre-checked radio would
      // swallow the click and the wizard would sit in the entry phase forever).
      const sheet = this.sheet();
      this.choices.set(emptyWizardChoices(''));
      const raw = readLevelDraft(draftKeyOf(sheet.pageId));
      if (raw) {
        this.draftBanner.set(`Draft from ${timeOf(raw.savedAt)} restored`);
        this.adoptDraft(raw);
      }
      void this.data
        .feats(this.campaignId())
        .then((feats) => this.feats.set(feats))
        .catch(() => undefined);
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    };
    document.addEventListener('keydown', onKey, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', onKey, true);
      this.restore?.();
    });
  }

  private readonly build = computed(() => rec(this.sheet().build));
  private readonly derived = computed(() => rec(this.sheet().derived));

  protected readonly name = computed(() => this.build()['name'] || str(this.build()['classes']) || 'this character');
  protected readonly currentClasses = computed(() => {
    const options = this.options();
    const uids = list(this.build()['classes']).map((c) => str(rec(c)['classUid'])).filter(Boolean);
    return uids.map((uid) => ({ uid, name: options.classes.find((o) => o.uid === uid)?.name ?? uid }));
  });
  protected readonly newClassOptions = computed(() => {
    const current = new Set(this.currentClasses().map((c) => c.uid));
    return this.options().classes.filter((o) => !current.has(o.uid));
  });
  protected readonly steps = computed<readonly WizardStep[]>(() => (this.plan() ? wizardSteps(this.plan()!, this.currentCounts()) : []));
  protected readonly levelFrom = computed(() => number(this.derived()['level']) ?? 1);
  protected readonly pbFrom = computed(() => this.pb(this.levelFrom()));
  protected readonly pbTo = computed(() => (this.plan() ? this.pb(this.plan()!.level) : this.pbFrom()));
  protected readonly hpMaxFrom = computed(() => number(this.derived()['hpMax']));
  protected readonly gain = computed(() => (this.plan() ? hpGain(this.choices(), this.plan()!.hitDieFaces, this.conMod()) : null));
  protected readonly hpMaxTo = computed(() => (this.hpMaxFrom() != null && this.gain() != null ? this.hpMaxFrom()! + this.gain()! : null));
  protected readonly averageGain = computed(() => (this.plan() ? averageHpGain(this.plan()!.hitDieFaces, this.conMod()) : null));
  protected readonly conMod = computed(() => {
    const con = number(rec(this.derived()['abilities'])['con']);
    return con != null ? abilityModifier(con) : null;
  });
  protected readonly featList = computed(() => {
    const categories = this.plan()?.featChoice?.categories ?? [];
    return featOptions(this.feats().map((f) => ({ uid: f.uid, name: f.name, categories: [...f.categories] })), categories);
  });
  protected readonly asiFeatChosen = computed(() => {
    const uid = this.choices().featUid;
    const feat = this.feats().find((f) => f.uid === uid);
    return !!feat && feat.name.toLowerCase().includes('ability score improvement');
  });
  protected readonly cantripNeed = computed(() => (this.plan()?.spells.cantrips ?? 0) - this.currentCounts().cantrips);
  protected readonly knownNeed = computed(() => (this.plan()?.spells.known ?? 0) - this.currentCounts().known);
  /** The stored known list — the swap's "spell to replace" options (a tolerant read of the build). */
  protected readonly currentKnown = computed(() => list(rec(this.build()['spells'])['known']).map(str).filter(Boolean));
  /** The "Replace one" sub-step is offered (1.6.2, D39/C7.6) — the engine plan's word, never a UI guess. */
  protected readonly knownReplaceOffered = computed(() => this.plan()?.spells.knownReplace ?? false);
  /** The replacement offering: the same filtered class list, minus the spells already known. */
  protected readonly replaceOptions = computed(() => this.spellOptions(99).filter((s) => !this.currentKnown().includes(s.uid)));
  /** 1.6.3 (C8.5, D42 as amended by D45–D47): the cantrip replacement offer — the engine plan's word. */
  protected readonly cantripReplaceOffered = computed(() => this.plan()?.spells.cantripReplace ?? false);
  protected readonly cantripReplaceKnownAlternative = computed(() => this.plan()?.spells.cantripReplaceKnownAlternative ?? false);
  protected readonly cantripReplaceFeature = computed(() => this.plan()?.spells.cantripReplaceFeature ?? null);
  protected readonly cantripReplaceOptional = computed(() => this.plan()?.spells.cantripReplaceOptional ?? false);
  /** The stored cantrips of the LEVELED class — the swap's "cantrip to replace" options. The build's
   * list is flat and build-wide, so the select filters it to the plan's class-list uids (review round:
   * a multiclass build's other classes' cantrips are not this class feature's to replace). */
  protected readonly currentCantrips = computed(() => ownCantripsOf(this.build()['spells'], (this.plan()?.spells.list ?? []).map((s) => s.uid)));
  /** The replacement offering: the class list's cantrips (level 0), minus the cantrips already chosen. */
  protected readonly replaceCantripOptions = computed(() => this.spellOptions(0).filter((s) => !this.currentCantrips().includes(s.uid)));
  protected readonly preparedNeed = computed(() => (this.plan()?.spells.prepared ?? 0) - this.currentCounts().prepared);
  protected readonly preparedWhole = computed<string[] | null>(() => this.choices().preparedWhole);
  protected readonly preparedTotal = computed(() => this.plan()?.spells.prepared ?? 0);
  protected readonly invocationNeed = computed(() => (this.plan()?.spells.invocations ?? 0) - this.currentCounts().invocations);
  protected readonly maxSlot = computed(() => (this.plan() ? maxSlotLevel(this.plan()!) : 0));
  /** The Next button's label (the step that follows the current one; empty on the summary). */
  protected readonly nextLabel = computed(() => {
    const steps = this.steps();
    const i = this.stepIndex();
    return i + 1 < steps.length ? steps[i + 1]!.label : '';
  });
  /** The entry's mode: advance in an existing class, or pick a brand-new one (a signal, not a computed —
   * the new-class select shows BEFORE a class is picked, while `classUid` is still empty). */
  protected readonly addingNew = signal(false);

  private currentCounts(): SpellCounts {
    const spells = rec(this.build()['spells']);
    return {
      cantrips: list(spells['cantrips']).length,
      known: list(spells['known']).length,
      // 1.6.3 (C8.4, D41): the prepared count is the LEVELED class's own list, read through the engine's
      // migration read — never the raw flat key, which a map-carrying build has cleared (a builder-created
      // caster stores preparedByClass from birth, and a level-up materialises the flat list into the map).
      prepared: this.storedPreparedForClass().length,
      invocations: list(spells['invocations']).length,
    };
  }

  /** 1.6.3 (C8.4, D41): the stored prepared list of the class being leveled, read through the same
   * migration read the engine's validator applies (storedPreparedByClassOf): a stored map wins (the
   * class's own entry; absent reads empty), no map → the legacy flat list (a single prepared caster
   * inherits it; a multiclass flat list maps to the first prepared caster, the server's warning riding
   * the stored sheet). Returns empty for a class that is not a prepared caster. */
  private storedPreparedForClass(classUid: string = this.choices().classUid): string[] {
    const byClass = storedPreparedByClassOf(this.sheet(), castingRows(rec(this.sheet().derived)));
    return classUid ? (byClass[classUid] ?? []) : [];
  }

  private pb(level: number): string {
    const pb = getRuleset(this.sheet().ruleset as RulesetId).character.proficiencyBonus(level);
    return pb == null ? '—' : signedNumber(pb);
  }

  protected signed = signedNumber;
  protected offerOptions = offerOptions;
  protected toInt = (raw: string): number | null => {
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  protected score = (ability: string): number => number(rec(this.derived()['abilities'])[ability]) ?? 0;
  protected abilityLabel = (ability: string): string => ability.toUpperCase();
  protected ordinal = (n: number): string => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

  protected slotLine(p: LevelUpPlanDto): string {
    const cells = p.spells.newSlots.map((n, i) => (n > 0 ? `${this.ordinal(i + 1)} ${n}` : null)).filter(Boolean);
    return cells.join(' · ') || 'none';
  }

  protected spellOptions(maxLevel: number): readonly { uid: string; name: string; level: number }[] {
    const p = this.plan();
    if (!p) return [];
    if (maxLevel === 0) return p.spells.list.filter((s) => s.level === 0);
    return p.spells.list.filter((s) => s.level > 0 && s.level <= this.maxSlot());
  }

  /** Focus the step heading once the new step has rendered (a microtask would beat change detection). */
  private focusStep() {
    setTimeout(() => this.stepHeading()?.nativeElement.focus());
  }

  protected spellNameOf = (uid: string): string => this.plan()?.spells.list.find((s) => s.uid === uid)?.name ?? uid;

  // region entry and plan

  protected pickAdvance(uid: string) {
    this.draftBanner.set('');
    this.addingNew.set(false);
    this.choices.set(emptyWizardChoices(uid));
    void this.loadPlan(uid);
  }

  protected startAdd() {
    this.draftBanner.set('');
    this.addingNew.set(true);
    this.choices.update((c) => ({ ...c, classUid: '' }));
    this.plan.set(null);
    this.phase.set('entry');
  }

  protected pickNewClass(uid: string) {
    if (!uid) return;
    this.choices.update((c) => ({ ...c, classUid: uid }));
    void this.loadPlan(uid);
  }

  private async loadPlan(classUid: string) {
    this.alert.set('');
    this.plan.set(null);
    this.phase.set('steps');
    try {
      const raw = await this.api.levelUpPreview(this.campaignId(), this.sheet().pageId, classUid);
      const plan = planOf(raw.plan);
      // C4.2: a running combat warns on every step — warn only, the level-up is never blocked (D11)
      this.inRunningCombat.set(!!raw.inRunningCombat);
      if (plan.level === 0) {
        this.phase.set('entry');
        this.alert.set('That class cannot be taken here — ' + (plan.warnings[0]?.message ?? 'check the choice.'));
        return;
      }
      this.plan.set(plan);
      // 1.6.3 (C8.4, D50): the level-locked wholesale editor seeds from the owning class's stored list
      // (the engine's migration read) — reachable at last; it had never been seeded since C4.1. An
      // adopted draft's own edit wins over the seed. A restLong list keeps the pick-more grid (the
      // seed only fires for preparedSet, the level-locked wholesale shape). C8.4 review: a resumed
      // 1.6.2 draft carries its picks in preparedAdds — seeding preparedWhole would replace the
      // pick-more grid and the payload would ignore the adds (preparedWhole wins in payloadChoices),
      // evaporating them; old drafts keep their grid and adds intact.
      if (plan.spells.preparedSet && plan.spells.prepared != null && this.choices().preparedWhole == null && this.choices().preparedAdds.length === 0) {
        this.patch({ preparedWhole: this.storedPreparedForClass(classUid) });
      }
      this.stepIndex.set(0);
      // The plan was drawn against this revision: the confirm sends it (a change underneath — a peer's
      // tracking edit, a build fix — answers 409 and the choices are kept for a deliberate re-confirm).
      this.revision = this.sheet().revision;
      this.announce(`Level ${plan.level}: ${wizardSteps(plan, this.currentCounts()).length} steps.`);
      this.focusStep();
      this.scheduleDraft();
    } catch (err) {
      this.phase.set('entry');
      this.alert.set(errorMessage(err));
    }
  }

  // endregion

  // region steps, choices and the draft

  protected patch(patch: Partial<WizardChoices>) {
    this.choices.update((c) => ({ ...c, ...patch }));
    this.scheduleDraft();
  }

  protected togglePick(field: 'cantrips' | 'knownAdds' | 'preparedAdds' | 'invocations', uid: string, need: number, on: boolean) {
    this.choices.update((c) => {
      const current = c[field];
      if (on && !current.includes(uid) && current.length < need) return { ...c, [field]: [...current, uid] };
      if (!on && current.includes(uid)) return { ...c, [field]: current.filter((u) => u !== uid) };
      return c;
    });
    this.scheduleDraft();
  }

  /** The "Replace one" swap picks (1.6.2, D39/C7.6): changing the removed spell resets the replacement. */
  protected setKnownRemove(uid: string) {
    this.patch({ knownRemove: uid || null, knownReplaceWith: null });
  }

  protected setKnownReplaceWith(uid: string) {
    this.patch({ knownReplaceWith: uid || null });
  }

  /** The cantrip replacement picks (1.6.3, D42 as amended by D45–D47): changing the removed cantrip
   * resets the replacement — the same reset-on-change as the known swap. */
  protected setCantripRemove(uid: string) {
    this.patch({ cantripRemove: uid || null, cantripReplaceWith: null });
  }

  protected setCantripReplaceWith(uid: string) {
    this.patch({ cantripReplaceWith: uid || null });
  }

  protected addPrepared(uid: string, on: boolean) {
    this.choices.update((c) => {
      const whole = c.preparedWhole ?? [];
      // The whole list is capped at the plan's prepared count, like every other pick list (D16)
      if (on && !whole.includes(uid) && whole.length < this.preparedTotal()) return { ...c, preparedWhole: [...whole, uid] };
      if (!on && whole.includes(uid)) return { ...c, preparedWhole: whole.filter((u) => u !== uid) };
      return c;
    });
    this.scheduleDraft();
  }

  protected removePrepared(uid: string) {
    this.choices.update((c) => ({ ...c, preparedWhole: (c.preparedWhole ?? []).filter((u) => u !== uid) }));
    this.scheduleDraft();
  }

  protected pickFeat(uid: string) {
    this.patch({ featUid: uid || null, featScores: [] });
  }

  protected pickFeatScore(index: number, ability: string, amount: number) {
    this.choices.update((c) => {
      const scores = [...c.featScores];
      scores[index] = { ability, amount };
      return { ...c, featScores: scores.filter(Boolean) };
    });
    this.scheduleDraft();
  }

  protected rollHp() {
    const faces = this.plan()?.hitDieFaces;
    if (!faces) return;
    const roll = this.dice.roll(`1d${faces}`, `Hit points (${this.name()})`);
    if (!roll) return;
    this.patch({ hpRoll: roll.roll.total });
    this.announce(`Hit die roll: ${roll.roll.total}.`);
  }

  protected next() {
    if (this.stepIndex() >= this.steps().length - 1) return;
    this.stepIndex.update((i) => i + 1);
    this.announce(`${this.steps()[this.stepIndex()]!.label}.`);
    this.focusStep();
    this.scheduleDraft();
  }

  protected back() {
    if (this.stepIndex() === 0) return;
    this.stepIndex.update((i) => i - 1);
    this.announce(`${this.steps()[this.stepIndex()]!.label}.`);
    this.focusStep();
    this.scheduleDraft();
  }

  // endregion

  // region confirm

  protected async confirm() {
    const plan = this.plan();
    if (!plan || this.confirming()) return;
    if (this.choices().hpMethod == null) {
      this.alert.set('Choose the hit-points method first.');
      return;
    }
    this.confirming.set(true);
    this.alert.set('');
    try {
      const revision = this.revision ?? this.sheet().revision;
      const sheet = await this.api.levelUp(this.campaignId(), this.sheet().pageId, revision, payloadChoices(this.choices()));
      clearLevelDraft(draftKeyOf(this.sheet().pageId));
      this.announce(`Level ${plan.level} confirmed.`);
      this.saved.emit(sheet);
      this.close(false);
    } catch (err) {
      this.confirming.set(false);
      if (err instanceof StaleSheetError) {
        this.revision = err.current?.revision ?? null;
        this.stale.emit(err.current);
        this.alert.set('Changed underneath — the sheet was updated by someone else. Your choices are kept; confirm again.');
      } else {
        this.alert.set(buildErrorText(err) ?? errorMessage(err));
      }
    }
  }

  // endregion

  protected close(keepDraft: boolean) {
    if (!keepDraft) clearLevelDraft(draftKeyOf(this.sheet().pageId));
    else if (this.phase() === 'steps' && this.plan()) this.announce('Draft kept.');
    // The inert goes first: focusing the opener while it is still inert is a no-op (the sheet-pdf pattern)
    this.restore?.();
    this.restore = undefined;
    const opener = this.opener();
    if (opener?.isConnected) opener.focus();
    this.done.emit();
  }

  protected announce(text: string) {
    this.announcement.set('');
    if (text) queueMicrotask(() => this.announcement.set(text));
  }

  private scheduleDraft() {
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => {
      if (this.phase() !== 'steps') return;
      writeLevelDraft(draftKeyOf(this.sheet().pageId), {
        savedAt: Date.now(),
        step: this.stepIndex(),
        choices: { ...this.choices() },
      });
    }, 300);
  }

  private adoptDraft(raw: { step: number; choices: WizardChoices }) {
    this.choices.set({ ...emptyWizardChoices(''), ...raw.choices });
    this.addingNew.set(this.choices().classUid !== '' && !this.currentClasses().some((c) => c.uid === this.choices().classUid));
    if (this.choices().classUid)
      void this.loadPlan(this.choices().classUid).then(() => {
        // Clamped: a level-up in another browser may have shrunk the step list since the draft was saved
        this.stepIndex.set(Math.min(Math.max(0, raw.step), Math.max(0, this.steps().length - 1)));
      });
  }
}

function number(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The readable line of a 400's build-error details (fields named, never rules text). */
function buildErrorText(err: unknown): string | null {
  const details = (err as { error?: { details?: { message?: string; field?: string }[] } })?.error?.details;
  if (!Array.isArray(details) || !details.length) return null;
  return details.map((d) => `${d.message}${d.field ? ` (${d.field})` : ''}`).join(' ');
}

interface LevelDraft {
  savedAt: number;
  step: number;
  choices: WizardChoices;
}

function readLevelDraft(key: string): LevelDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = rec(JSON.parse(raw));
    const savedAt = typeof parsed['savedAt'] === 'number' ? parsed['savedAt'] : 0;
    if (!savedAt || Date.now() - savedAt > DRAFT_TTL_MS) return null;
    return { savedAt, step: typeof parsed['step'] === 'number' ? parsed['step'] : 0, choices: parsed['choices'] as WizardChoices };
  } catch {
    return null;
  }
}

function writeLevelDraft(key: string, draft: LevelDraft) {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    /* private mode or blocked storage: the wizard still works, only the draft is lost */
  }
}

function clearLevelDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function timeOf(ts: number): string {
  return new Date(ts).toLocaleString();
}
