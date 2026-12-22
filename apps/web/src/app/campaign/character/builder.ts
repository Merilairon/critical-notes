import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked, viewChild, type ElementRef } from '@angular/core';
import { Router } from '@angular/router';
import type { PageDto } from '@cn/shared';
import {
  ABILITY_KEYS,
  getRuleset,
  readClass,
  readStartingEquipment,
  type AbilityKey,
  type AbilityScores,
  type CharacterBuild,
  type CharacterContent,
  type RulesetId,
} from '@cn/fivetools';
import { ConfirmService } from '../../core/confirm.service';
import { DiceService } from '../../core/dice.service';
import { errorMessage } from '../../core/http.interceptor';
import { LayoutService } from '../../core/layout.service';
import { CampaignStore } from '../campaign.store';
import { BuilderData } from './builder-data';
import { RuleCheckPanel } from './rule-check-panel';
import { SheetService, StaleSheetError } from './sheet.service';
import type { OptionsDto } from './sheet-view';
import { assembleContent, EMPTY_FETCHED, equipmentBuildEntry, startingEquipmentItems, type FetchedContent } from './builder-content';
import {
  backgroundStepModel,
  classStepModel,
  featOptions,
  fixedSkillsOf,
  freeLanguagePicks,
  methodRules,
  parseGoldFormula,
  planSteps,
  speciesStepModel,
  spellsStepModel,
  stepNumber,
  stepOfField,
  type MethodRules,
} from './builder-plan';
import { checkCounts, checkSentence, runCheck, saveBlocked, type RuleCheck } from './builder-check';
import {
  clearDraft,
  DRAFT_DEBOUNCE_MS,
  draftKey,
  loadDraft,
  parseDraftValue,
  reconcileDraft,
  saveDraft,
  type DraftPayload,
} from './builder-draft';
import { applyPatch, emptyChoices, readPreparedBack, type BuilderChoices, type BuilderPatch } from './builder-choices';
import { BldAbilities, BldAlignment, BldBackground, BldClass, BldDetails, BldEquipment, BldLanguages, BldOrigin, BldSpecies, BldSpells } from './builder-steps';

/**
 * The character builder (task C3.2; docs/design/character-builder-ui.md §2–§4, §9, §10): one
 * ruleset-driven stepper for creation ("New character") and for "Build this character" over a legacy
 * page. The step list is the ruleset's `creationSteps` (D1); every option list is computed by the same
 * engine readers that validate the build; the rule check re-runs the shared validator on every change
 * (D8) and never blocks anything but a technical error (D11 warn only — warnings ride the save and stay
 * on the sheet, D9). A draft autosaves to one localStorage key per target (D10), resumes with its banner,
 * reconciles with a second tab, and is cleared by a save or a confirmed Discard. Focus follows the
 * Trash/History pattern (D23): a step change moves focus to the new step's heading and announces it; the
 * panel never steals focus; focus is never lost to `body`.
 */
@Component({
  selector: 'cn-character-builder',
  imports: [RuleCheckPanel, BldAbilities, BldAlignment, BldBackground, BldClass, BldDetails, BldEquipment, BldLanguages, BldOrigin, BldSpecies, BldSpells],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sr-only" role="status" aria-live="polite">{{ announcement() }}</div>
    @switch (state()) {
      @case ('loading') {
        <section class="mt-4 rounded-xl border border-line bg-panel p-3 sm:p-4" aria-label="Character builder">
          <div class="h-5 w-56 animate-pulse rounded bg-panel-2"></div>
          <div class="mt-3 h-24 animate-pulse rounded bg-panel-2"></div>
        </section>
      }
      @case ('error') {
        <section class="mt-4" aria-label="Character builder">
          <p class="rounded-lg border border-line bg-panel px-3 py-2 text-sm" role="alert">
            {{ error() }}
            <button type="button" class="cn-btn ml-2 px-2 py-0.5 text-sm font-normal" (click)="start()">Try again</button>
          </p>
        </section>
      }
      @case ('ready') {
        <section class="mt-4 min-w-0" aria-label="Character builder">
          @if (alert(); as a) {
            <p class="mb-3 rounded-lg border border-accent/50 bg-accent/5 px-3 py-2 text-sm" role="alert">{{ a }}</p>
          }
          @if (draftBanner(); as b) {
            <p class="mb-3 rounded-lg border border-line bg-panel px-3 py-2 text-sm">{{ b }}</p>
          }

          <header class="flex flex-wrap items-center justify-between gap-2">
            @if (existing()) {
              <p class="font-display text-xl font-bold [overflow-wrap:anywhere]">{{ headline() }}</p>
            } @else {
              <h1 class="font-display text-xl font-bold [overflow-wrap:anywhere]">{{ headline() }}</h1>
            }
            <button type="button" class="cn-btn" (click)="discard()">Discard draft</button>
          </header>

          @if (railOpen()) {
            <nav class="mt-3" aria-label="Steps">
              <ul class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                @for (s of steps(); track s.id; let i = $index) {
                  <li>
                    @if (i <= maxVisited()) {
                      <button
                        type="button"
                        class="cn-btn min-h-[44px] px-2 py-0.5"
                        [attr.aria-current]="i === stepIndex() ? 'step' : null"
                        (click)="goToStep(i)"
                      >
                        <span class="text-muted">{{ i + 1 }}</span> {{ s.label }}
                        @if (i === stepIndex()) {<span class="sr-only"> (current)</span>}
                      </button>
                    } @else {
                      <span class="inline-flex items-center gap-1 px-2 py-3 text-muted"><span>{{ i + 1 }}</span> {{ s.label }}</span>
                    }
                  </li>
                }
              </ul>
            </nav>
          } @else {
            <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span class="font-semibold">Step {{ number()!.k }} of {{ number()!.n }} · {{ currentStep().label }}</span>
              <span class="inline-flex items-center gap-1" aria-hidden="true">
                @for (s of steps(); track s.id; let i = $index) {
                  <span class="text-muted">{{ i === stepIndex() ? '●' : '○' }}</span>
                }
              </span>
              <span class="sr-only">Step {{ number()!.k }} of {{ number()!.n }}</span>
              <button type="button" class="cn-btn min-h-[44px] px-2 py-0.5" [attr.aria-expanded]="railOpen()" (click)="railOpen.set(true)">
                Steps<span class="sr-only"> — show the step list</span>
              </button>
            </p>
          }

          <div class="cn-bld-grid mt-3 items-start gap-4">
            <div class="cn-bld-main min-w-0 rounded-xl border border-line bg-panel p-3 sm:p-4">
              <h2 #stepHeading tabindex="-1" class="font-display text-lg font-bold [overflow-wrap:anywhere]">
                Step {{ number()!.k }} of {{ number()!.n }} — {{ currentStep().label }}
              </h2>

              @switch (currentStep().id) {
                @case ('species') {
                  <cn-bld-species
                    [choices]="choices()"
                    [options]="options()!.species"
                    [model]="speciesModel()"
                    [languages]="fetched().languages"
                    [allowance]="languageAllowance()"
                    [check]="check()"
                    (changed)="patch($event)"
                    (fetch)="fetchEntity($event)"
                  />
                }
                @case ('class') {
                  <cn-bld-class
                    [choices]="choices()"
                    [options]="options()!.classes"
                    [model]="classModel()"
                    [feats]="fetched().feats"
                    [backgroundFixed]="backgroundFixedSkills()"
                    [check]="check()"
                    (changed)="patch($event)"
                    (fetch)="fetchEntity($event)"
                  />
                }
                @case ('background') {
                  <cn-bld-background
                    [choices]="choices()"
                    [options]="options()!.backgrounds"
                    [model]="backgroundModel()"
                    [languages]="fetched().languages"
                    [allowance]="languageAllowance()"
                    [check]="check()"
                    (changed)="patch($event)"
                    (fetch)="fetchEntity($event)"
                  />
                }
                @case ('equipment') {
                  <cn-bld-equipment
                    [choices]="choices()"
                    [classModel]="classModel()"
                    [backgroundModel]="backgroundModel()"
                    [check]="check()"
                    (changed)="patch($event)"
                    (rollGold)="rollGold()"
                  />
                }
                @case ('languages') {
                  <cn-bld-languages [choices]="choices()" [picks]="freePicks()" [languages]="fetched().languages" (changed)="patch($event)" />
                }
                @case ('abilities') {
                  <cn-bld-abilities
                    [choices]="choices()"
                    [rules]="methodRules()"
                    [check]="check()"
                    [grantedLine]="grantedLine()"
                    (changed)="patch($event)"
                    (rollScores)="rollScores()"
                  />
                }
                @case ('spells') {
                  <cn-bld-spells
                    [choices]="choices()"
                    [model]="spellsModel()"
                    [classSpells]="classSpells()"
                    [check]="check()"
                    (changed)="patch($event)"
                  />
                }
                @case ('alignment') {
                  <cn-bld-alignment [choices]="choices()" (changed)="patch($event)" />
                }
                @case ('origin') {
                  <cn-bld-origin
                    [choices]="choices()"
                    [options]="options()!"
                    [classModel]="classModel()"
                    [backgroundModel]="backgroundModel()"
                    [speciesModel]="speciesModel()"
                    [feats]="fetched().feats"
                    [languages]="fetched().languages"
                    [freePicks]="freePicks()"
                    [allowance]="languageAllowance()"
                    [check]="check()"
                    (changed)="patch($event)"
                    (fetch)="fetchEntity($event)"
                  />
                }
                @case ('details') {
                  <cn-bld-details
                    [choices]="choices()"
                    [check]="check()"
                    [saving]="saveState() === 'saving'"
                    [canAssign]="canAssign()"
                    [players]="players()"
                    [existing]="existing()"
                    (changed)="patch($event)"
                    (save)="save()"
                  />
                }
              }

              <div class="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-between">
                <button type="button" class="cn-btn w-full sm:w-auto" [disabled]="stepIndex() === 0" (click)="goToStep(stepIndex() - 1)">Back</button>
                @if (stepIndex() < steps().length - 1) {
                  <button type="button" class="cn-btn-primary w-full sm:w-auto" (click)="goToStep(stepIndex() + 1)">Next: {{ steps()[stepIndex() + 1]!.label }}</button>
                }
              </div>
            </div>

            <div class="cn-bld-check">
              <cn-rule-check-panel [check]="check()" [counts]="counts()" [collapsible]="!desktop()" (focusField)="focusField($event)" />
            </div>
          </div>
        </section>
      }
    }
  `,
  styles: `
    /* D6: the panel is a sticky right rail from lg; below lg it is the block under the step title
       (grid areas, not a CSS order property — the DOM order is 10.3's tab order, the phone placement is D22's). */
    .cn-bld-grid {
      display: grid;
      grid-template-areas: 'main' 'check';
      grid-template-columns: minmax(0, 1fr);
    }
    .cn-bld-main {
      grid-area: main;
    }
    .cn-bld-check {
      grid-area: check;
    }
    @media (min-width: 64rem) {
      .cn-bld-grid {
        grid-template-areas: 'main check';
        grid-template-columns: minmax(0, 1fr) 18rem;
      }
      .cn-bld-check {
        position: sticky;
        top: 5rem;
      }
    }
  `,
})
export class CharacterBuilder {
  /** The legacy page this builder adopts ("Build this character"); null in creation mode. */
  readonly page = input<PageDto | null>(null);
  /** A build-from-existing save succeeded (the sheet answer travels with it). */
  readonly built = output<{ sheet: unknown }>();
  /** The embedded builder was left without saving (the draft stays, D10). */
  readonly closed = output<void>();

  private readonly store = inject(CampaignStore);
  private readonly layout = inject(LayoutService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(SheetService);
  private readonly data = inject(BuilderData);
  private readonly dice = inject(DiceService);
  private readonly router = inject(Router);
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('stepHeading');

  protected readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly error = signal('');
  protected readonly alert = signal('');
  protected readonly draftBanner = signal('');
  protected readonly announcement = signal('');
  protected readonly options = signal<OptionsDto | null>(null);
  protected readonly fetched = signal<FetchedContent>(EMPTY_FETCHED);
  protected readonly choices = signal<BuilderChoices>(emptyChoices());
  protected readonly stepIndex = signal(0);
  protected readonly railOpen = signal(true);
  protected readonly saveState = signal<'idle' | 'saving'>('idle');
  protected readonly players = signal<{ id: string; name: string }[]>([]);
  protected readonly maxVisited = signal(0);
  private interacted = false;
  private draftKeyValue = '';
  private draftTimer: ReturnType<typeof setTimeout> | undefined;
  private lastSavedDraft: DraftPayload | null = null;
  /** Set by a two-tab adopt: the autosave must not echo the just-adopted draft back (§4). */
  private skipNextWrite = false;
  /** False after a save or a confirmed Discard cleared the key: no autosave may resurrect it. */
  private draftAlive = false;
  private revision: number | null = null;
  private storageListener: (() => void) | null = null;

  protected readonly rulesetId = computed(() => (this.store.campaign()?.ruleset ?? '2014') as RulesetId);
  protected readonly ruleset = computed(() => getRuleset(this.rulesetId()));
  protected readonly steps = computed(() => planSteps(this.rulesetId()));
  protected readonly currentStep = computed(() => this.steps()[Math.min(this.stepIndex(), this.steps().length - 1)] ?? this.steps()[0]!);
  protected readonly number = computed(() => stepNumber(this.steps(), this.stepIndex()));
  protected readonly desktop = computed(() => !this.layout.phone());
  protected readonly existing = computed(() => this.page() !== null);
  protected readonly headline = computed(() => `${this.existing() ? 'Build this character' : 'New character'} · ${this.rulesetId()} ruleset`);
  protected readonly canAssign = computed(() => !this.page() && this.store.isGm());

  protected readonly build = computed<CharacterBuild>(() => this.buildOf(this.choices()));
  // The content must not read the build (the build's feats read the content — that would be a cycle):
  // its item stubs come from the chosen class/background starting equipment in the fetched entities.
  protected readonly content = computed<CharacterContent>(() => assembleContent(this.options(), this.fetched(), startingEquipmentItems([this.classEquipment(), this.backgroundEquipment()])));
  protected readonly check = computed<RuleCheck>(() => runCheck(this.build(), this.ruleset(), this.content()));
  protected readonly counts = computed(() => checkCounts(this.check()));

  protected readonly classModel = computed(() => classStepModel(this.content(), this.ruleset(), this.choices().classUid));
  protected readonly speciesModel = computed(() => speciesStepModel(this.content(), this.ruleset(), this.choices().speciesUid));
  protected readonly backgroundModel = computed(() => backgroundStepModel(this.content(), this.ruleset(), this.choices().backgroundUid));
  /** 1.6.2 (C7.3): the spells step's counts — the same engine readers the validator uses, with the
   * casting modifier of the check's derived scores (the 2014 prepared formula needs them, D36). */
  protected readonly spellsModel = computed(() => spellsStepModel(this.content(), this.ruleset(), this.choices().classUid, this.check().sheet.derived.abilities));
  /** The chosen class's own spell list with levels (the options route's `classSpells`, C7.2). */
  protected readonly classSpells = signal<readonly { uid: string; name: string; level: number }[]>([]);
  private readonly classSpellsCache = new Map<string, readonly { uid: string; name: string; level: number }[]>();
  protected readonly backgroundFixedSkills = computed(() => fixedSkillsOf(this.content(), this.choices().backgroundUid));
  protected readonly freePicks = computed(() => freeLanguagePicks(this.ruleset(), this.speciesModel().options, this.backgroundModel().options));
  /** The engine's global language allowance: species + background grants plus the 2024 free choices. */
  protected readonly languageAllowance = computed(() => this.speciesModel().languages.picks + this.backgroundModel().languagePicks + this.freePicks());
  protected readonly methodRules = computed<MethodRules>(() => methodRules(this.rulesetId()));
  protected readonly grantedLine = computed(() => {
    const picks = this.choices().abilityPicks;
    const set = this.backgroundModel().abilitySet;
    if (picks.length && set) return `${picks.map((p) => `+${p.amount} ${p.ability.toUpperCase()}`).join(' / ')} (${this.backgroundModel().options?.name ?? ''})`;
    return this.speciesModel().grantedLine;
  });

  constructor() {
    effect(() => {
      const id = this.store.id();
      if (id) untracked(() => void this.start());
    });
    // The 300 ms debounced draft write (D10); a step change saves immediately (its own effect below)
    effect(() => {
      this.choices();
      untracked(() => this.scheduleDraft());
    });
    effect(() => {
      this.stepIndex();
      untracked(() => this.writeDraft());
    });
    // The polite mirror of the rule-check counts (D8): re-set so identical states re-announce
    effect(() => {
      const sentence = checkSentence(this.check());
      untracked(() => this.announce(sentence));
    });
    // 1.6.2 (C7.3): the class's own spell list follows the class pick (cached per campaign+class)
    effect(() => {
      const classUid = this.choices().classUid;
      untracked(() => void this.loadClassSpells(classUid));
    });
    // D23's never-body guard: a re-plan that removed the focused control hands focus to the step heading
    effect(() => {
      this.check();
      untracked(() => {
        if (this.interacted && (document.activeElement === document.body || document.activeElement === null)) {
          queueMicrotask(() => this.focusHeading());
        }
      });
    });
  }

  protected async start() {
    const campaignId = this.store.id();
    const page = this.page();
    if (!campaignId) return;
    this.state.set('loading');
    this.error.set('');
    this.alert.set('');
    this.draftBanner.set('');
    this.options.set(null);
    this.fetched.set(EMPTY_FETCHED);
    this.choices.set(emptyChoices());
    this.classSpells.set([]);
    this.stepIndex.set(0);
    this.maxVisited.set(0);
    this.railOpen.set(this.desktop());
    this.revision = page?.revision ?? null;
    try {
      const [options, languages, optionalFeatures, feats] = await Promise.all([
        this.api.options(campaignId),
        this.data.languages(campaignId),
        this.data.optionalFeatures(campaignId),
        this.data.feats(campaignId),
      ]);
      if (this.store.id() !== campaignId) return;
      this.options.set(options);
      this.fetched.set({ ...EMPTY_FETCHED, byUid: new Map(), related: new Map(), optionalFeatures, feats, languages });
      // The draft (D10): one key per target; a resume jumps to its step, a ruleset change discards with the banner
      const key = draftKey(page ? { pageId: page.id } : { campaignId, userId: this.store.myId() ?? '' });
      this.draftKeyValue = key;
      const loaded = loadDraft(localStorage, key, this.rulesetId(), Date.now());
      if (loaded.kind === 'restored') {
        this.adoptChoices(loaded.payload);
        const n = stepNumber(this.steps(), this.stepIndex());
        this.draftBanner.set(`Draft from ${timeOf(loaded.payload.savedAt)} restored — Step ${n?.k ?? 1} of ${n?.n ?? 1}`);
        this.lastSavedDraft = loaded.payload;
        queueMicrotask(() => this.focusHeading());
      } else if (loaded.kind === 'discarded') {
        this.draftBanner.set(loaded.reason);
      } else if (page) {
        this.seedFromLegacy(page);
      }
      if (this.canAssign()) void this.loadPlayers();
      this.watchStorage(key);
      this.draftAlive = true;
      this.state.set('ready');
    } catch (err) {
      if (this.store.id() !== campaignId) return;
      this.error.set(errorMessage(err));
      this.state.set('error');
    }
  }

  /** The two-tab reconciliation (§4): the other tab's newer draft wins on `savedAt`. */
  private watchStorage(key: string) {
    this.storageListener?.();
    const listener = () => {
      const payload = parseDraftValue(localStorage.getItem(key));
      const newer = reconcileDraft(payload, this.lastSavedDraft);
      if (newer) {
        this.lastSavedDraft = newer;
        this.skipNextWrite = true;
        this.adoptChoices(newer);
        this.draftBanner.set('Draft updated in another tab');
      }
    };
    window.addEventListener('storage', listener);
    this.storageListener = () => window.removeEventListener('storage', listener);
  }

  /** "Build this character" over a legacy page: the facet values pre-fill the matching steps as choices where legal. */
  private seedFromLegacy(page: PageDto) {
    const facet = page.facet ?? {};
    const classes = Array.isArray(facet['classes']) ? (facet['classes'] as { classUid?: unknown; subclassUid?: unknown; level?: unknown }[]) : [];
    // C3.3: a legacy facet may hold several classes (the old form allowed five); the stepper edits the
    // first, the rest ride the build unchanged — nothing is lost, and a by-hand note says they are kept.
    // An entry with a class but no usable level still seeds as level 1 (the old form's default), never dropped.
    const valid = classes
      .filter((c): c is { classUid: string; subclassUid?: unknown; level?: unknown } => typeof c.classUid === 'string' && c.classUid !== '')
      .map((c) => ({
        classUid: c.classUid,
        subclassUid: typeof c.subclassUid === 'string' && c.subclassUid ? c.subclassUid : null,
        level: typeof c.level === 'number' && Number.isInteger(c.level) && c.level >= 1 && c.level <= 20 ? c.level : 1,
      }));
    const first = valid[0] ?? null;
    const abilities = (facet['abilities'] as Record<string, number> | null) ?? null;
    const base: Partial<Record<AbilityKey, number>> = {};
    let anyScore = false;
    for (const key of ABILITY_KEYS) {
      const score = abilities?.[key];
      if (typeof score === 'number' && Number.isInteger(score)) {
        base[key] = score;
        anyScore = true;
      }
    }
    this.choices.set({
      ...emptyChoices(),
      name: page.title,
      classUid: first ? first.classUid : null,
      subclassUid: typeof first?.subclassUid === 'string' && first.subclassUid ? first.subclassUid : null,
      classLevel: first ? first.level : 1,
      extraClasses: valid.slice(1).map((c) => ({ classUid: c.classUid, subclassUid: typeof c.subclassUid === 'string' ? c.subclassUid : null, level: c.level })),
      abilityMethod: anyScore ? 'manual' : null,
      baseAbilities: base,
      // The legacy scores win over the derivation (§13: stored wins) — a divergence is an honest △
      seededAbilities: anyScore ? (base as AbilityScores) : null,
      playerUserId: typeof facet['playerUserId'] === 'string' ? facet['playerUserId'] : null,
    });
  }

  /** A stored draft's choices (or another tab's) replace the current ones; the step follows the draft. */
  private adoptChoices(payload: DraftPayload) {
    const raw = payload.choices?.build ?? {};
    const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
    const base: Partial<Record<AbilityKey, number>> = {};
    const rawBase = (raw['baseAbilities'] ?? {}) as Record<string, unknown>;
    for (const key of ABILITY_KEYS) {
      const score = num(rawBase[key]);
      if (score != null) base[key] = score;
    }
    const classes = Array.isArray(raw['classes']) ? (raw['classes'] as { classUid?: unknown; subclassUid?: unknown; level?: unknown; order?: unknown }[]) : [];
    const first = classes[0] ?? {};
    // The adopted multiclass extras (C3.3) ride after the first class in the stored build's order
    const extraClasses = classes
      .slice(1)
      .filter(
        (c): c is { classUid: string; subclassUid: string | null; level: number } =>
          typeof c.classUid === 'string' && c.classUid !== '' && typeof c.level === 'number' && Number.isInteger(c.level) && c.level >= 1 && c.level <= 20,
      )
      .map((c) => ({ classUid: c.classUid, subclassUid: typeof c.subclassUid === 'string' ? c.subclassUid : null, level: c.level }));
    const feats = Array.isArray(raw['feats']) ? (raw['feats'] as { uid?: string; level?: number }[]) : [];
    const byHandGold = byHandNote(raw['byHand'], 'starting gold');
    this.choices.set({
      ...emptyChoices(),
      name: typeof raw['name'] === 'string' ? raw['name'] : '',
      abilityMethod: (['standard', 'pointBuy', 'roll', 'manual'] as const).find((m) => m === raw['abilityMethod']) ?? null,
      baseAbilities: base,
      abilityPicks: Array.isArray(raw['abilityPicks']) ? (raw['abilityPicks'] as BuilderChoices['abilityPicks']) : [],
      seededAbilities: (raw['abilities'] as AbilityScores | undefined) ?? null,
      speciesUid: str(raw['speciesUid']),
      backgroundUid: str(raw['backgroundUid']),
      classUid: typeof first.classUid === 'string' ? first.classUid : null,
      subclassUid: typeof first.subclassUid === 'string' ? first.subclassUid : null,
      classLevel: num(first.level) ?? 1,
      extraClasses,
      skills: Array.isArray(raw['skills']) ? (raw['skills'] as string[]) : [],
      languages: Array.isArray(raw['languages']) ? (raw['languages'] as string[]) : [],
      originFeatUid: null,
      classFeatUid: null,
      invocations: Array.isArray((raw['spells'] as { invocations?: string[] } | undefined)?.invocations) ? (raw['spells'] as { invocations: string[] }).invocations : [],
      fightingStyle: str((raw['spells'] as { fightingStyle?: string } | undefined)?.fightingStyle),
      // 1.6.2 (C7.3): the creation-time spell lists read back from the draft's build (a legacy page's
      // lists stay by hand — seedFromLegacy leaves them empty)
      cantrips: Array.isArray((raw['spells'] as { cantrips?: string[] } | undefined)?.cantrips) ? (raw['spells'] as { cantrips: string[] }).cantrips : [],
      known: Array.isArray((raw['spells'] as { known?: string[] } | undefined)?.known) ? (raw['spells'] as { known: string[] }).known : [],
      // 1.6.3 (C8.4, D41): the draft's build stores the prepared list under its class's key — read it back
      // through the engine's migration read so the round-trip loses nothing
      prepared: readPreparedBack(raw['spells'], typeof first.classUid === 'string' ? first.classUid : null),
      equipmentChoice: (raw['equipmentChoice'] as BuilderChoices['equipmentChoice']) ?? null,
      startingGold: byHandGold ? Number(byHandGold.replace(/[^\d]/g, '')) || null : null,
      alignment: byHandNote(raw['byHand'], 'alignment'),
      personality: byHandNote(raw['byHand'], 'personality'),
      playerUserId: payload.choices?.playerUserId ?? null,
    });
    // The level-1 feats return to their slots: the payload carries them (the build's list alone cannot
    // name the slots before the chosen entities are fetched again); an older draft falls back to the
    // elimination over the fetched origin-feat offers.
    const payloadOrigin = str(payload.choices?.originFeatUid ?? null);
    const payloadClass = str(payload.choices?.classFeatUid ?? null);
    const backgroundFeat = this.backgroundModel().originFeat?.uid ?? null;
    const originFeat = this.speciesModel().originFeat;
    const originOptions = originFeat ? featOptions(this.fetched().feats, originFeat.categories).map((o) => o.uid) : [];
    const picked = feats.filter((f) => f.level === 1 && f.uid && f.uid !== backgroundFeat);
    this.choices.update((c) => ({
      ...c,
      originFeatUid:
        payloadOrigin ??
        (payload.choices?.originFeatUid !== undefined || payload.choices?.classFeatUid !== undefined
          ? null
          : str(picked.find((f) => originOptions.includes(f.uid!))?.uid) ?? null),
      classFeatUid:
        payloadClass ??
        (payload.choices?.originFeatUid !== undefined || payload.choices?.classFeatUid !== undefined
          ? null
          : str(picked.find((f) => !originOptions.includes(f.uid!))?.uid) ?? null),
    }));
    this.stepIndex.set(Math.min(Math.max(0, payload.step), this.steps().length - 1));
    this.maxVisited.set(Math.max(this.maxVisited(), this.stepIndex()));
    // The draft's chosen entities are fetched again (the cache makes it one round trip per entity)
    for (const uid of [this.choices().classUid, this.choices().speciesUid, this.choices().backgroundUid]) {
      if (uid) this.fetchEntity(uid);
    }
  }

  // region choices → build → check

  /** 1.6.3 (C8.4, D41): the per-class prepared map the build stores — the first class's list under its own
   * key when the class data marks prepared casting (a progression or a formula), null otherwise. Read
   * straight from the class data, never through the spells model: the model reads the check's derived
   * scores and the check reads this build — a computed cycle. Score-independent, so the storage shape
   * never depends on the scores being filled in yet. */
  private preparedByClassOf(choices: BuilderChoices): Record<string, string[]> | null {
    const classUid = choices.classUid;
    if (!classUid) return null;
    const entity = this.content().classes.find((c) => c.uid === classUid);
    if (!entity) return null;
    const prepared = readClass(entity, this.content(), this.ruleset()).spellcasting.prepared;
    return prepared?.progression || prepared?.formula ? { [classUid]: choices.prepared } : null;
  }

  /** The build the validator consumes and the routes store: the choices plus the by-hand notes. */
  private buildOf(choices: BuilderChoices): CharacterBuild {
    const backgroundFeat = this.backgroundModel().originFeat;
    const preparedByClass = this.preparedByClassOf(choices);
    const byHand = [
      ...(choices.alignment.trim() ? [{ key: 'alignment', note: choices.alignment.trim() }] : []),
      ...(choices.personality.trim() ? [{ key: 'personality', note: choices.personality.trim() }] : []),
      ...(choices.startingGold != null ? [{ key: 'starting gold', note: `${choices.startingGold} gp — add it to the purse by hand` }] : []),
      ...(choices.extraClasses.length
        ? [
            {
              key: 'classes',
              note: `${choices.extraClasses.length} more class${choices.extraClasses.length === 1 ? ' is' : 'es are'} kept unchanged from the old form`,
            },
          ]
        : []),
    ];
    return {
      name: choices.name.trim() || undefined,
      abilityMethod: choices.abilityMethod ?? undefined,
      baseAbilities: Object.keys(choices.baseAbilities).length ? { ...choices.baseAbilities } : undefined,
      // The legacy scores win (§13): a stored `abilities` record overrides the derivation, divergence warns
      abilities: choices.seededAbilities ? { ...choices.seededAbilities } : undefined,
      abilityPicks: choices.abilityPicks.length ? choices.abilityPicks : undefined,
      speciesUid: choices.speciesUid,
      backgroundUid: choices.backgroundUid,
      classes: [
        ...(choices.classUid ? [{ classUid: choices.classUid, subclassUid: choices.subclassUid, level: choices.classLevel, order: 0 }] : []),
        ...choices.extraClasses.map((c, i) => ({ classUid: c.classUid, subclassUid: c.subclassUid, level: c.level, order: (choices.classUid ? 1 : 0) + i })),
      ],
      skills: choices.skills.length ? choices.skills : undefined,
      languages: choices.languages.length ? choices.languages : undefined,
      // The background's fixed origin feat is a grant of the choice, not a pick: it rides the build automatically
      feats: [
        ...(backgroundFeat ? [{ uid: backgroundFeat.uid, level: 1 }] : []),
        ...(choices.originFeatUid ? [{ uid: choices.originFeatUid, level: 1 }] : []),
        ...(choices.classFeatUid ? [{ uid: choices.classFeatUid, level: 1 }] : []),
      ],
      // 1.6.2 (C7.3): the creation-time spell lists ride the same build.spells object as the class step's
      // invocations and fighting style — one write path, the validator re-checks every list on save.
      // 1.6.3 (C8.4, D41): the prepared list is stored under its owning class's key — per-class lists
      // always for new writes. The stepper edits the first class only (adopted multiclass extras ride by
      // hand), so the map carries at most that one key, emitted whenever the class data marks prepared
      // casting — even for an empty pick (wholesale-list semantics; the count warns per D11).
      // C8.4 review: a resumed pre-1.6.3 draft can carry a flat prepared list under a first class that
      // is not a prepared caster (the stepper clears the picks on a class change, so only an old draft
      // reaches this leg) — the list rides flat rather than being dropped, and the server's migration
      // read warns honestly (status quo ante).
      spells:
        choices.invocations.length || choices.fightingStyle || choices.cantrips.length || choices.known.length || preparedByClass || choices.prepared.length
          ? {
              cantrips: choices.cantrips,
              known: choices.known,
              ...(preparedByClass ? { preparedByClass } : choices.prepared.length ? { prepared: choices.prepared } : {}),
              invocations: choices.invocations,
              fightingStyle: choices.fightingStyle ?? undefined,
            }
          : undefined,
      equipment: this.equipmentEntries(choices),
      equipmentChoice: choices.equipmentChoice ?? undefined,
      byHand: byHand.length ? byHand : undefined,
    };
  }

  /** The chosen lines/kit (and the 2014 background's kit) as the build's equipment list — C2.2's grant reads it. */
  private equipmentEntries(choices: BuilderChoices): { uid?: string; name?: string; count?: number }[] | undefined {
    const classEquipment = this.classEquipment();
    const backgroundEquipment = this.backgroundEquipment();
    const choice = choices.equipmentChoice;
    const out: { uid?: string; name?: string; count?: number }[] = [];
    const push = (entries: readonly unknown[] | undefined): void => {
      for (const raw of entries ?? []) {
        const built = equipmentBuildEntry(raw as Parameters<typeof equipmentBuildEntry>[0]);
        if (built) out.push(built);
      }
    };
    const modernKits = classEquipment?.shape === 'modern';
    if (classEquipment && !modernKits && choice?.gold == null) {
      for (const [index, line] of classEquipment.lines.entries()) {
        push(line.fixed);
        const pick = choice?.lines?.[String(index)];
        if (pick && line.options[pick]) push(line.options[pick]);
      }
    }
    if (modernKits && choice?.kit) {
      const kit = classEquipment.kits.find((k) => k.label === choice.kit);
      // A gold-only kit's value entries are the by-hand starting gold (`startingGold`), not equipment items
      push(kit?.entries.filter((e) => e.kind !== 'value'));
    }
    if (backgroundEquipment && classEquipment?.additionalFromBackground) {
      const classLines = classEquipment.lines.filter((l) => Object.keys(l.options).length > 0).length;
      for (const [index, line] of backgroundEquipment.lines.entries()) {
        push(line.fixed);
        const pick = choice?.lines?.[String(classLines + index)];
        if (pick && line.options[pick]) push(line.options[pick]);
      }
    }
    return out.length ? out : undefined;
  }

  /** The class's starting equipment, read from the fetched entity (never through the content — no cycle). */
  private classEquipment = computed(() => {
    const entity = this.fetched().byUid.get(this.choices().classUid ?? '');
    return entity ? readStartingEquipment(entity.data) : null;
  });

  private backgroundEquipment = computed(() => {
    const entity = this.fetched().byUid.get(this.choices().backgroundUid ?? '');
    return entity ? readStartingEquipment(entity.data) : null;
  });

  // endregion

  // region step navigation, focus and announcements (D23, §10.1)

  protected goToStep(index: number) {
    const steps = this.steps();
    if (index < 0 || index >= steps.length) return;
    this.interacted = true;
    this.skipNextWrite = false;
    this.stepIndex.set(index);
    this.maxVisited.set(Math.max(this.maxVisited(), index));
    this.railOpen.set(this.desktop());
    const n = stepNumber(steps, index);
    this.announce(`Step ${n!.k} of ${n!.n}: ${steps[index]!.label}.`);
    queueMicrotask(() => this.focusHeading());
  }

  private focusHeading() {
    const el = this.heading()?.nativeElement;
    if (el) el.focus();
  }

  /** A panel entry: navigate to the field's step first (a step change: focus + announcement), then focus the field. */
  protected focusField(entry: { field: string | null; anchor: string | null }) {
    const step = stepOfField(this.steps(), entry.field ?? undefined);
    if (step && step.id !== this.currentStep().id) {
      this.goToStep(this.steps().indexOf(step));
    }
    const target = entry.anchor ? document.getElementById(entry.anchor) : null;
    queueMicrotask(() => {
      (target ?? this.heading()?.nativeElement)?.focus();
    });
  }

  protected announce(text: string) {
    this.announcement.set('');
    if (text) queueMicrotask(() => this.announcement.set(text));
  }

  // endregion

  // region drafts (D10)

  private scheduleDraft() {
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => this.writeDraft(), DRAFT_DEBOUNCE_MS);
  }

  private writeDraft() {
    clearTimeout(this.draftTimer);
    if (!this.draftKeyValue || this.state() !== 'ready') return;
    const choices = this.choices();
    const payload: DraftPayload = {
      rulesetId: this.rulesetId(),
      savedAt: Date.now(),
      step: this.stepIndex(),
      choices: {
        build: this.buildOf(choices) as unknown as Record<string, unknown>,
        ...(this.canAssign() && choices.playerUserId ? { playerUserId: choices.playerUserId } : {}),
        ...(choices.originFeatUid ? { originFeatUid: choices.originFeatUid } : {}),
        ...(choices.classFeatUid ? { classFeatUid: choices.classFeatUid } : {}),
      },
    };
    if (!this.draftAlive || this.skipNextWrite) return;
    // A reconciled adopt (§4) re-sets the choices it just read: `skipNextWrite` keeps the autosave
    // from echoing them back as a storage event (an endless tab ping-pong); a save or a Discard
    // cleared the key and `draftAlive` keeps the autosave from resurrecting it.
    saveDraft(localStorage, this.draftKeyValue, payload);
    this.lastSavedDraft = payload;
  }

  /** "Discard draft" asks through the app's own confirm dialog and clears the key (§2.2). */
  protected async discard() {
    const confirmed = await this.confirm.ask({
      title: 'Discard this draft?',
      message: 'The choices you made here are removed from this browser. Nothing was saved to the campaign.',
      confirmLabel: 'Discard',
    });
    if (!confirmed) return;
    if (this.draftKeyValue) clearDraft(localStorage, this.draftKeyValue);
    this.lastSavedDraft = null;
    this.draftAlive = false;
    if (this.page()) {
      this.closed.emit();
      return;
    }
    this.choices.set(emptyChoices());
    this.stepIndex.set(0);
    this.maxVisited.set(0);
    this.draftBanner.set('');
    this.alert.set('');
    this.announce('Draft discarded.');
  }

  // endregion

  // region choices changes and fetches

  /** One choice change (any step): patch the choices; the derived state recomputes from them alone. */
  protected patch(patch: BuilderPatch) {
    this.interacted = true;
    this.skipNextWrite = false;
    this.draftAlive = true;
    this.choices.update((c) => applyPatch(c, patch));
  }

  /** 1.6.2 (C7.3): the class's own spell list with levels (C7.2's `classSpells`), cached per
   * campaign+class like BuilderData's caches; a cache miss clears the stale list while it loads. */
  private async loadClassSpells(classUid: string | null) {
    if (!classUid) {
      this.classSpells.set([]);
      return;
    }
    const campaignId = this.store.id();
    if (!campaignId) return;
    const key = `${campaignId}\n${classUid}`;
    const cached = this.classSpellsCache.get(key);
    if (cached) {
      this.classSpells.set(cached);
      return;
    }
    if (this.choices().classUid === classUid) this.classSpells.set([]);
    try {
      const res = await this.api.options(campaignId, classUid);
      if (this.store.id() !== campaignId) return;
      const list = res.classSpells ?? [];
      this.classSpellsCache.set(key, list);
      if (this.choices().classUid === classUid) this.classSpells.set(list);
    } catch {
      /* the step shows its empty offering; the rule check still runs over the build */
    }
  }

  /** A pick whose entity the browser has not fetched yet (class/species/background). */
  protected fetchEntity(uid: string) {
    const campaignId = this.store.id();
    if (!campaignId || this.fetched().byUid.has(uid)) return;
    void this.data.entity(campaignId, uid).then((dto) => {
      if (!dto || this.store.id() !== campaignId) return;
      const byUid = new Map(this.fetched().byUid);
      byUid.set(dto.uid, dto);
      const related = new Map(this.fetched().related);
      for (const [rUid, r] of Object.entries(dto.related ?? {})) related.set(rUid, r);
      this.fetched.set({ ...this.fetched(), byUid, related });
      // §2.1: a re-plan that changed a step's options says so politely; focus never moves
      this.announce('Step options updated — your picks are re-checked.');
    });
  }

  /** "Roll the scores" (D5): six 4d6-best-3 rolls through the shared dice log, recorded as the base scores. */
  protected rollScores() {
    const base: Partial<Record<AbilityKey, number>> = {};
    for (const ability of ABILITY_KEYS) {
      const roll = this.dice.roll('4d6kh3', `Ability scores (${ability})`);
      if (!roll) return;
      base[ability] = roll.roll.total;
    }
    this.patch({ abilityMethod: 'roll', baseAbilities: base });
    this.announce('Six scores rolled and recorded.');
  }

  /** "Roll gold" (D5): the class's gold-alternative dice through the shared dice log, or the typed amount. */
  protected rollGold() {
    const formula = parseGoldFormula(this.classEquipment()?.goldAlternative ?? null);
    if (!formula) return;
    const roll = this.dice.roll(`${formula.count}d${formula.faces}${formula.times > 1 ? `×${formula.times}` : ''}`, 'Starting gold');
    if (!roll) return;
    this.patch({ equipmentChoice: { gold: roll.roll.total } });
    this.announce(`Gold rolled: ${roll.roll.total} gp.`);
  }

  private async loadPlayers() {
    const campaignId = this.store.id();
    if (!campaignId) return;
    try {
      const members = await this.store.loadMembers();
      if (this.store.id() !== campaignId) return;
      this.players.set(members.filter((m) => m.role === 'player').map((m) => ({ id: m.userId, name: m.displayName })));
    } catch {
      /* a GM without the member list falls back to no assignment (the character is ownerless) */
    }
  }

  // endregion

  // region save (D11: only a technical error can stop it; warnings ride the sheet, D9)

  protected async save() {
    if (saveBlocked(this.check()).blocked || this.saveState() === 'saving') return;
    const campaignId = this.store.id();
    const page = this.page();
    if (!campaignId) return;
    this.saveState.set('saving');
    this.alert.set('');
    const build = this.buildOf(this.choices()) as unknown as Record<string, unknown>;
    try {
      if (page) {
        const revision = this.revision ?? (await this.api.pageRevision(campaignId, page.id));
        this.revision = revision;
        const sheet = await this.api.saveBuild(campaignId, page.id, revision, build);
        if (this.draftKeyValue) clearDraft(localStorage, this.draftKeyValue);
        this.lastSavedDraft = null;
        this.draftAlive = false;
        this.announce('Character sheet built.');
        this.built.emit({ sheet });
      } else {
        const res = await this.api.create(campaignId, {
          title: this.choices().name.trim() || undefined,
          build,
          ...(this.canAssign() && this.choices().playerUserId ? { playerUserId: this.choices().playerUserId } : {}),
        });
        if (this.draftKeyValue) clearDraft(localStorage, this.draftKeyValue);
        this.lastSavedDraft = null;
        this.draftAlive = false;
        this.store.toast.set('Character created');
        await this.router.navigate(['/c', campaignId, 'p', res.page.id]);
      }
    } catch (err) {
      if (err instanceof StaleSheetError) {
        this.alert.set('Changed underneath — the sheet was updated by someone else. Your draft is kept; save again.');
        this.revision = null;
      } else {
        // The technical-error path (§2.4): the server's shape validation refused the payload — the
        // fields are named inline, the draft is untouched, the user retries
        this.alert.set(buildErrorText(err) ?? errorMessage(err));
      }
    } finally {
      this.saveState.set('idle');
    }
  }

  // endregion
}

/** The readable line of a 400's build-error details (names and fields, never rules text). */
function buildErrorText(err: unknown): string | null {
  const details = (err as { error?: { details?: { message?: string; field?: string }[] } })?.error?.details;
  if (!Array.isArray(details) || !details.length) return null;
  return details.map((d) => `${d.message}${d.field ? ` (${d.field})` : ''}`).join(' ');
}

function byHandNote(byHand: unknown, key: string): string {
  if (!Array.isArray(byHand)) return '';
  const entry = (byHand as { key?: string; note?: string }[]).find((e) => e?.key === key);
  return entry?.note ?? '';
}

/** `14:02` — the draft banner's time (the browser's locale). */
function timeOf(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
