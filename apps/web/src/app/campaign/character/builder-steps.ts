import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ABILITY_KEYS as ENGINE_ABILITY_KEYS, signedNumber, type AbilityKey, type ClassicEquipmentLine } from '@cn/fivetools';
import type { BuilderChoices, BuilderPatch } from './builder-choices';
import { fieldAnchor, technicallyInvalid, type RuleCheck } from './builder-check';
import { BldCheck, BldFieldNotes } from './builder-controls';
import { equipmentEntryLabel, type EquipmentEntry } from './builder-content';
import { featOptions, pointBuyOptions, pointBuySpent, poolOffering, standardLeftovers, type BackgroundStepModel, type ClassStepModel, type MethodRules, type PickOption, type SpeciesStepModel, type SpellsStepModel } from './builder-plan';
import { SpellPickList } from './spell-pick-list';
import { ABILITY_LABELS, type OptionDto, type OptionsDto } from './sheet-view';

/** The abilities of the scores step, in engine order. */
const SCORE_KEYS: readonly AbilityKey[] = ENGINE_ABILITY_KEYS;

/** A shared language-pick group: every grant writes the same flat list; the count is the engine's global allowance. */
@Component({
  selector: 'cn-bld-language-picks',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldCheck],
  template: `
    <fieldset class="mt-1">
      <legend class="text-sm">Languages <span class="text-muted">({{ chosen().length }} of {{ allowance() }} picked)</span></legend>
      <div class="mt-1 grid gap-0 sm:grid-cols-2">
        @for (name of languages(); track name) {
          <cn-bld-check
            [label]="name"
            [checked]="chosen().includes(name)"
            [disabled]="!chosen().includes(name) && chosen().length >= allowance()"
            (toggled)="toggle(name, $event)"
          />
        }
      </div>
    </fieldset>
  `,
})
export class BldLanguagePicks {
  readonly choices = input.required<BuilderChoices>();
  readonly languages = input.required<readonly string[]>();
  /** The engine's total language allowance for this build (species + background + the 2024 free choices). */
  readonly allowance = input(0);
  readonly changed = output<Partial<BuilderChoices>>();
  protected readonly chosen = computed(() => this.choices().languages);
  protected toggle(name: string, on: boolean) {
    const list = this.chosen().filter((l) => l !== name);
    this.changed.emit({ languages: on ? [...list, name] : list });
  }
}

/** The species step (2014): the merged race+subrace picker (D10 — the subrace is folded into the name). */
@Component({
  selector: 'cn-bld-species',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes, BldLanguagePicks],
  template: `
    <label class="block text-sm">
      <span class="text-muted">Species</span>
      <select
        class="cn-input mt-1"
        [id]="anchor('speciesUid')"
        [attr.aria-describedby]="described('speciesUid')"
        [attr.aria-invalid]="invalid('speciesUid') || null"
        (change)="pick($any($event.target).value)"
      >
        <option value="">— choose a species —</option>
        @for (o of options(); track o.uid) {
          <option [value]="o.uid" [selected]="o.uid === choices().speciesUid">{{ o.name }}</option>
        }
      </select>
    </label>
    <cn-bld-fieldnotes [check]="check()" field="speciesUid" />
    @if (model().options; as m) {
      @if (identityLine(); as line) {
        <p class="mt-2 text-sm text-muted">{{ line }}</p>
      }
      @if (model().languages.fixed.length) {
        <p class="mt-2 text-sm"><span class="text-muted">Languages granted:</span> {{ model().languages.fixed.join(', ') }}</p>
      }
      @if (model().languages.picks > 0) {
        <cn-bld-language-picks [choices]="choices()" [languages]="languages()" [allowance]="allowance()" (changed)="changed.emit($event)" />
      }
    }
  `,
})
export class BldSpecies {
  readonly choices = input.required<BuilderChoices>();
  readonly options = input.required<OptionDto[]>();
  readonly model = input.required<SpeciesStepModel>();
  readonly languages = input.required<readonly string[]>();
  /** The engine's global language allowance (every language group shares the flat list). */
  readonly allowance = input(0);
  readonly check = input.required<RuleCheck>();
  readonly changed = output<Partial<BuilderChoices>>();
  readonly fetch = output<string>();

  protected pick(uid: string) {
    this.changed.emit({ speciesUid: uid || null });
    if (uid) this.fetch.emit(uid);
  }

  protected readonly identityLine = computed(() => {
    const m = this.model().options;
    if (!m) return '';
    const parts: string[] = [];
    if (m.size.length) parts.push(`Size ${m.size.map((s) => s.toUpperCase()).join('/')}`);
    if (m.speed != null) parts.push(`Speed ${m.speed} ft`);
    if (m.darkvision != null) parts.push(`Darkvision ${m.darkvision} ft`);
    if (this.model().grantedLine) parts.push(this.model().grantedLine);
    return parts.join(' · ');
  });

  protected anchor(field: string) {
    return fieldAnchor(field);
  }
  protected described(field: string) {
    return `cn-bld-note-${field.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  }
  protected invalid(field: string) {
    return technicallyInvalid(this.check(), field);
  }
}

/** The class step: the class, and its level-1 sub-choices (§2.3) — subclass, fighting style, invocations, the skill pools. */
@Component({
  selector: 'cn-bld-class',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes, BldCheck],
  template: `
    <label class="block text-sm">
      <span class="text-muted">Class</span>
      <select class="cn-input mt-1" [id]="anchor('classes')" (change)="pickClass($any($event.target).value)">
        <option value="">— choose a class —</option>
        @for (o of options(); track o.uid) {
          <option [value]="o.uid" [selected]="o.uid === choices().classUid">{{ o.name }}</option>
        }
      </select>
    </label>
    <cn-bld-fieldnotes [check]="check()" field="classes" />
    @if (choices().extraClasses.length) {
      <p class="mt-2 text-sm text-muted" title="Adopted from the old form; the stepper edits only the class above">
        {{ choices().extraClasses.length }} more class{{ choices().extraClasses.length === 1 ? ' is' : 'es are' }} kept unchanged from the old form.
      </p>
    }
    @if (model().options; as m) {
      <p class="mt-2 text-sm text-muted">
        @if (model().hitDie) {<span>Hit die d{{ model().hitDie }}</span>} @if (m.saves.length) {<span> · Saves {{ m.saves.map(upper).join(' ') }}</span>}
      </p>

      @if (model().subclass.required) {
        <fieldset class="mt-3">
          <legend class="text-sm">Subclass <span class="text-muted">(this class chooses it at level 1)</span></legend>
          <div class="mt-1 grid gap-0 sm:grid-cols-2">
            @for (s of model().subclass.options; track s.uid) {
              <cn-bld-check [label]="s.name" [checked]="choices().subclassUid === s.uid" (toggled)="changed.emit({ subclassUid: $event ? s.uid : null })" />
            }
          </div>
        </fieldset>
      }

      @if (model().fightingStyles.length) {
        <label class="mt-3 block text-sm">
          <span class="text-muted">Fighting style</span>
          <select
            class="cn-input mt-1"
            [id]="anchor('spells.fightingStyle')"
            [attr.aria-describedby]="described('spells.fightingStyle')"
            (change)="changed.emit({ fightingStyle: $any($event.target).value || null })"
          >
            <option value="">— not chosen —</option>
            @for (f of model().fightingStyles; track f.uid) {
              <option [value]="f.uid" [selected]="choices().fightingStyle === f.uid">{{ f.name }}</option>
            }
          </select>
        </label>
        <cn-bld-fieldnotes [check]="check()" field="spells.fightingStyle" />
      }

      @if (model().invocations.count > 0) {
        <fieldset class="mt-3">
          <legend class="text-sm">Invocations <span class="text-muted">({{ chosenInvocations().length }} of {{ model().invocations.count }})</span></legend>
          <div class="mt-1 grid gap-0 sm:grid-cols-2">
            @for (i of model().invocations.options; track i.uid) {
              <cn-bld-check [label]="i.name" [checked]="chosenInvocations().includes(i.uid)" (toggled)="toggleInvocation(i.uid, $event)" />
            }
          </div>
        </fieldset>
      }

      @for (offer of featOffers(); track offer.name) {
        @if (offerOptions(offer).length) {
          <fieldset class="mt-3">
            <legend class="text-sm">{{ offer.name }}</legend>
            <div class="mt-1 grid gap-0 sm:grid-cols-2">
              @for (f of offerOptions(offer); track f.uid) {
                <cn-bld-check [label]="f.name" [checked]="chosenFeat() === f.uid" (toggled)="pickFeat(f.uid, $event)" />
              }
            </div>
          </fieldset>
        }
      }

      @for (pool of skillPools(); track pool.label) {
        <fieldset class="mt-3">
          <legend class="text-sm">Skills <span class="text-muted">({{ poolChosen(pool) }} of {{ pool.count }})</span></legend>
          <div class="mt-1 grid gap-0 sm:grid-cols-2">
            @for (skill of poolOffering(pool, backgroundFixed()); track skill) {
              <cn-bld-check
                [label]="skill"
                [checked]="choices().skills.includes(skill)"
                [disabled]="!choices().skills.includes(skill) && poolChosen(pool) >= pool.count"
                (toggled)="toggleSkill(skill, $event)"
              />
            }
          </div>
        </fieldset>
      }
      <cn-bld-fieldnotes [check]="check()" field="skills" />
    }
  `,
})
export class BldClass {
  readonly choices = input.required<BuilderChoices>();
  readonly options = input.required<OptionDto[]>();
  readonly model = input.required<ClassStepModel>();
  /** The fetched feats with their 2024 categories — the level-1 feat offers filter on them. */
  readonly feats = input.required<readonly { uid: string; name: string; categories: readonly string[] }[]>();
  readonly backgroundFixed = input<readonly string[]>([]);
  readonly check = input.required<RuleCheck>();
  readonly changed = output<Partial<BuilderChoices>>();
  readonly fetch = output<string>();

  protected readonly chosenInvocations = computed(() => this.choices().invocations);
  protected readonly chosenFeat = computed(() => this.choices().classFeatUid);
  /** Only offers whose category resolves to at least one fetched feat render (the panel carries the rest). */
  protected readonly featOffers = computed(() => this.model().featOffers.filter((o) => featOptions(this.feats(), o.categories).length > 0));

  protected pickClass(uid: string) {
    this.changed.emit({ classUid: uid || null, subclassUid: null, skills: [], invocations: [], fightingStyle: null, cantrips: [], known: [], prepared: [] });
    if (uid) this.fetch.emit(uid);
  }

  protected offerOptions(offer: { categories: readonly string[] }): PickOption[] {
    return featOptions(this.feats(), offer.categories);
  }

  protected pickFeat(uid: string, on: boolean) {
    this.changed.emit({ classFeatUid: on ? uid : null });
  }

  protected toggleInvocation(uid: string, on: boolean) {
    const list = this.chosenInvocations().filter((i) => i !== uid);
    this.changed.emit({ invocations: on ? [...list, uid] : list });
  }

  protected readonly skillPools = computed(() => this.model().skills);
  protected readonly poolOffering = poolOffering;
  protected poolChosen(pool: { from: readonly string[]; count: number }): number {
    return pool.from.filter((s) => this.choices().skills.includes(s)).length;
  }
  protected toggleSkill(skill: string, on: boolean) {
    const list = this.choices().skills.filter((s) => s !== skill);
    this.changed.emit({ skills: on ? [...list, skill] : list });
  }

  protected anchor(field: string) {
    return fieldAnchor(field);
  }
  protected described(field: string) {
    return `cn-bld-note-${field.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  }
  protected upper = (code: string) => code.toUpperCase();
}

/** The spells step (1.6.2, C7.3, D16): the level-1 cantrips, known (the spellbook of a knownFixed
 * caster) and prepared picks — count-driven grids over the class's own spell list with the slot-level
 * filter, the same engine readers the validator uses for the counts (builder-plan spellsStepModel). */
@Component({
  selector: 'cn-bld-spells',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes, SpellPickList],
  template: `
    @if (!model().options) {
      <p class="mt-2 text-sm text-muted">Choose a class first — its level-1 spell lists appear here.</p>
    } @else if (!hasLists()) {
      <p class="mt-2 text-sm text-muted">{{ model().options!.name }} has no spell lists at level 1.</p>
    } @else {
      @if (model().cantrips > 0) {
        <cn-spell-pick-list
          legend="Cantrips — pick {{ model().cantrips }}"
          [options]="classSpells()"
          [chosen]="choices().cantrips"
          [count]="model().cantrips"
          [minLevel]="0"
          [maxLevel]="0"
          field="spells.cantrips"
          (changed)="changed.emit({ cantrips: $event })"
        />
        <cn-bld-fieldnotes [check]="check()" field="spells.cantrips" />
      }
      @if (model().knownFixed != null) {
        <cn-spell-pick-list
          legend="Spellbook — pick {{ model().knownFixed }} spells (prepared spells come from this book)"
          [options]="classSpells()"
          [chosen]="choices().known"
          [count]="model().knownFixed!"
          [maxLevel]="model().maxSlot"
          field="spells.known"
          (changed)="changed.emit({ known: $event })"
        />
        <cn-bld-fieldnotes [check]="check()" field="spells.known" />
      } @else if (model().known != null && model().known! > 0) {
        <cn-spell-pick-list
          legend="Spells known — pick {{ model().known }} (up to {{ model().maxSlot }}{{ ordinal(model().maxSlot) }} level)"
          [options]="classSpells()"
          [chosen]="choices().known"
          [count]="model().known!"
          [maxLevel]="model().maxSlot"
          field="spells.known"
          (changed)="changed.emit({ known: $event })"
        />
        <cn-bld-fieldnotes [check]="check()" field="spells.known" />
      }
      @if (model().prepared != null && model().prepared! > 0) {
        <cn-spell-pick-list
          [legend]="preparedLegend()"
          [options]="preparedOptions()"
          [chosen]="choices().prepared"
          [count]="model().prepared!"
          [maxLevel]="model().maxSlot"
          field="spells.prepared"
          (changed)="changed.emit({ prepared: $event })"
        />
        <!-- 1.6.3 (D41): the build stores this list under its class's key, so the count warnings carry
             spells.preparedByClass-dot-classuid fields; the grid's own anchor stays spells.prepared. -->
        <cn-bld-fieldnotes [check]="check()" field="spells.preparedByClass" />
        <!-- C8.4 review: bare spells.prepared fields (spell-timing-mixed, spell-prepared-legacy-map,
             count warnings on a legacy flat read) still render inline. The two prefixes are disjoint:
             fieldWarnings matches the head plus '.', and preparedByClass never starts with prepared. -->
        <cn-bld-fieldnotes [check]="check()" field="spells.prepared" />
        <p class="mt-1 text-sm text-muted">{{ timingLine() }}</p>
      }
      @if (model().granted.length) {
        <p class="mt-2 text-sm"><span class="text-muted">Granted spells:</span> {{ model().granted.join(', ') }}</p>
      }
      @if (model().chooseOffers > 0) {
        <p class="mt-2 text-sm text-muted">
          {{ model().chooseOffers }} additional spell{{ model().chooseOffers === 1 ? '' : 's' }} a feature offers
          {{ model().chooseOffers === 1 ? 'is' : 'are' }} chosen by hand — the rule check carries the marker.
        </p>
      }
    }
  `,
})
export class BldSpells {
  readonly choices = input.required<BuilderChoices>();
  readonly model = input.required<SpellsStepModel>();
  /** The class's own spell list with levels (the options route's `classSpells`, C7.2). */
  readonly classSpells = input.required<readonly { uid: string; name: string; level: number }[]>();
  readonly check = input.required<RuleCheck>();
  readonly changed = output<Partial<BuilderChoices>>();

  protected readonly hasLists = computed(() => {
    const m = this.model();
    return m.cantrips > 0 || m.known != null || m.knownFixed != null || m.prepared != null || m.granted.length > 0 || m.chooseOffers > 0;
  });
  /** A knownFixed caster prepares from its recorded spellbook (the C7.1 spell-prepared-not-in-book warning). */
  protected readonly preparedOptions = computed(() => {
    if (this.model().knownFixed == null) return this.classSpells();
    const book = new Set(this.choices().known);
    return this.classSpells().filter((s) => book.has(s.uid));
  });
  protected readonly preparedLegend = computed(() => {
    const m = this.model();
    const where = m.knownFixed != null ? 'from the spellbook' : `up to ${m.maxSlot}${this.ordinal(m.maxSlot)} level`;
    return `Prepared spells — pick ${m.prepared} (${where})`;
  });
  protected readonly timingLine = computed(() => {
    const change = this.model().preparedChange;
    if (change === 'restLong') return 'This list re-prepares on a long rest.';
    if (change === 'level') return 'This list changes only at level-up.';
    return 'When this list may change is not in the class data — the rule check says so.';
  });
  protected ordinal = (n: number): string => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
}

/** The background step (2014): the background, its skills and its language picks. */
@Component({
  selector: 'cn-bld-background',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes, BldCheck, BldLanguagePicks],
  template: `
    <label class="block text-sm">
      <span class="text-muted">Background</span>
      <select class="cn-input mt-1" [id]="anchor('backgroundUid')" (change)="pick($any($event.target).value)">
        <option value="">— choose a background —</option>
        @for (o of options(); track o.uid) {
          <option [value]="o.uid" [selected]="o.uid === choices().backgroundUid">{{ o.name }}</option>
        }
      </select>
    </label>
    <cn-bld-fieldnotes [check]="check()" field="backgroundUid" />
    @if (model().options; as m) {
      @if (m.skills.fixed.length) {
        <p class="mt-2 text-sm"><span class="text-muted">Skills granted:</span> {{ m.skills.fixed.join(', ') }}</p>
      }
      @for (pool of model().skillPools; track pool.label) {
        <fieldset class="mt-3">
          <legend class="text-sm">Skills <span class="text-muted">({{ poolChosen(pool) }} of {{ pool.count }})</span></legend>
          <div class="mt-1 grid gap-0 sm:grid-cols-2">
            @for (skill of pool.from; track skill) {
              <cn-bld-check [label]="skill" [checked]="choices().skills.includes(skill)" [disabled]="!choices().skills.includes(skill) && poolChosen(pool) >= pool.count" (toggled)="toggleSkill(skill, $event)" />
            }
          </div>
        </fieldset>
      }
      @if (m.languages.fixed.length) {
        <p class="mt-3 text-sm"><span class="text-muted">Languages granted:</span> {{ m.languages.fixed.join(', ') }}</p>
      }
      @if (model().languagePicks > 0) {
        <cn-bld-language-picks [choices]="choices()" [languages]="languages()" [allowance]="allowance()" (changed)="changed.emit($event)" />
      }
      @if (m.featureNames.length) {
        <p class="mt-3 text-sm text-muted" title="The background feature's effect is not modelled; it is yours to play">
          Feature: {{ m.featureNames.join(', ') }}
        </p>
      }
    }
  `,
})
export class BldBackground {
  readonly choices = input.required<BuilderChoices>();
  readonly options = input.required<OptionDto[]>();
  readonly model = input.required<BackgroundStepModel>();
  readonly languages = input.required<readonly string[]>();
  readonly allowance = input(0);
  readonly check = input.required<RuleCheck>();
  readonly changed = output<Partial<BuilderChoices>>();
  readonly fetch = output<string>();

  protected pick(uid: string) {
    this.changed.emit({ backgroundUid: uid || null });
    if (uid) this.fetch.emit(uid);
  }
  protected poolChosen(pool: { from: readonly string[]; count: number }): number {
    return pool.from.filter((s) => this.choices().skills.includes(s)).length;
  }
  protected toggleSkill(skill: string, on: boolean) {
    const list = this.choices().skills.filter((s) => s !== skill);
    this.changed.emit({ skills: on ? [...list, skill] : list });
  }
  protected anchor(field: string) {
    return fieldAnchor(field);
  }
}

/** The equipment step (2014): each (a)/(b) line of the class list, or gold (D5's roll-or-type). */
@Component({
  selector: 'cn-bld-equipment',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes],
  template: `
    @if (lines().length) {
      <p class="text-sm text-muted">Choose one option per line of the class list — or take gold instead.</p>
      @for (line of lines(); track $index; let i = $index) {
        <label class="mt-3 block text-sm">
          <span class="text-muted">Line {{ i + 1 }}</span>
          <select class="cn-input mt-1" (change)="pickLine(i, $any($event.target).value)">
            <option value="">— not chosen —</option>
            @for (letter of letters(line); track letter) {
              <option [value]="letter" [selected]="choices().equipmentChoice?.lines?.[i] === letter">{{ letter }}) {{ labelOf(line.options[letter]) }}</option>
            }
          </select>
        </label>
      }
      <cn-bld-fieldnotes [check]="check()" field="equipmentChoice" />
    }
    @if (goldFormula()) {
      <div class="mt-3 rounded-lg border border-line p-2 text-sm">
        <p class="text-muted">Or take gold instead of the class list:</p>
        <div class="mt-1 flex flex-wrap items-center gap-2">
          <button type="button" class="cn-btn" (click)="rollGold.emit()">Roll gold</button>
          <span class="text-muted">or</span>
          <label class="flex items-center gap-1">
            <span class="sr-only">Gold in gold pieces</span>
            <input
              type="number"
              class="cn-input w-28"
              min="1"
              step="1"
              placeholder="gp"
              [value]="choices().equipmentChoice?.gold ?? ''"
              (input)="typeGold($any($event.target).value)"
            />
            <span class="text-muted">gp</span>
          </label>
        </div>
        <cn-bld-fieldnotes [check]="check()" field="equipmentChoice" />
      </div>
    }
    @if (backgroundKit().length) {
      <div class="mt-4 border-t border-line pt-3 text-sm">
        <p class="text-muted">From your background (added on top):</p>
        <ul class="mt-1 space-y-1">
          @for (entry of backgroundKit(); track $index) {<li>{{ entry }}</li>}
        </ul>
      </div>
    }
  `,
})
export class BldEquipment {
  readonly choices = input.required<BuilderChoices>();
  readonly classModel = input.required<ClassStepModel>();
  readonly backgroundModel = input.required<BackgroundStepModel>();
  readonly check = input.required<RuleCheck>();
  readonly changed = output<Partial<BuilderChoices>>();
  readonly rollGold = output<void>();

  protected readonly lines = computed(() => (this.classModel().options?.startingEquipment.lines ?? []).filter((l) => Object.keys(l.options).length > 0));
  protected readonly goldFormula = computed(() => this.classModel().options?.startingEquipment.goldAlternative ?? null);
  protected readonly backgroundKit = computed(() => {
    const equipment = this.backgroundModel().options?.equipment;
    if (!equipment || !(this.classModel().options?.startingEquipment.additionalFromBackground)) return [];
    return equipment.lines.flatMap((l) => [...l.fixed, ...Object.values(l.options).flat()]).map((e) => equipmentEntryLabel(e as EquipmentEntry));
  });

  protected letters(line: ClassicEquipmentLine): string[] {
    return Object.keys(line.options).sort();
  }

  protected labelOf(entries: readonly unknown[] | undefined): string {
    return (entries ?? []).map((e) => equipmentEntryLabel(e as EquipmentEntry)).join(', ');
  }

  protected pickLine(index: number, letter: string) {
    const lines = { ...(this.choices().equipmentChoice?.lines ?? {}), [String(index)]: letter };
    for (const key of Object.keys(lines)) if (!lines[key]) delete lines[key];
    this.changed.emit({ equipmentChoice: { lines, gold: undefined } });
  }

  protected typeGold(value: string) {
    const gold = Number(value);
    this.changed.emit({ equipmentChoice: Number.isInteger(gold) && gold > 0 ? { gold } : { lines: this.choices().equipmentChoice?.lines ?? {} } });
  }
}

/** The 2024 languages step: the two free choices of the origin (engine-side when the ruleset has the step). */
@Component({
  selector: 'cn-bld-languages',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldLanguagePicks],
  template: `
    <p class="text-sm text-muted">Your origin grants {{ picks() }} language choices — pick them from the campaign's languages.</p>
    <cn-bld-language-picks [choices]="choices()" [languages]="languages()" [allowance]="picks()" (changed)="changed.emit($event)" />
  `,
})
export class BldLanguages {
  readonly choices = input.required<BuilderChoices>();
  readonly picks = input(0);
  readonly languages = input.required<readonly string[]>();
  readonly changed = output<Partial<BuilderChoices>>();
}

/** The alignment step of both rulesets: typed free text the build records as a by-hand note (tier B, D7). */
@Component({
  selector: 'cn-bld-alignment',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="block text-sm">
      <span class="text-muted">Alignment (typed — the engine does not check it)</span>
      <input type="text" class="cn-input mt-1" maxlength="80" [value]="choices().alignment" (input)="changed.emit({ alignment: $any($event.target).value })" />
    </label>
  `,
})
export class BldAlignment {
  readonly choices = input.required<BuilderChoices>();
  readonly changed = output<Partial<BuilderChoices>>();
}

/** The ability-scores step (D5): pick the method first, then assign; point buy carries the counter; rolls are honest. */
@Component({
  selector: 'cn-bld-abilities',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes],
  template: `
    <fieldset>
      <legend class="text-sm text-muted">Method</legend>
      <div class="mt-1 grid gap-0 sm:grid-cols-2">
        @for (m of methods; track m.id) {
          <label class="flex min-h-[44px] items-center gap-2 rounded px-1 text-sm touch:py-2">
            <input type="radio" name="cn-bld-method" class="size-6 shrink-0 accent-[var(--accent)]" [value]="m.id" [checked]="choices().abilityMethod === m.id" (change)="changed.emit({ abilityMethod: m.id })" />
            <span>{{ m.label }}</span>
          </label>
        }
      </div>
    </fieldset>
    <cn-bld-fieldnotes [check]="check()" field="baseAbilities" />

    @if (grantedLine()) {
      <p class="mt-2 text-sm text-muted">Granted on top: {{ grantedLine() }}</p>
    }

    @switch (choices().abilityMethod) {
      @case ('standard') {
        <p class="mt-3 text-sm text-muted">Assign the standard array ({{ rules().standardArray.join(', ') }}).</p>
        <div class="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          @for (key of scoreKeys; track key) {
            <label class="text-sm">
              <span class="text-muted">{{ label(key) }}</span>
              <select
                class="cn-input mt-1"
                [id]="anchor('baseAbilities.' + key)"
                [attr.aria-describedby]="described('baseAbilities.' + key)"
                [attr.aria-invalid]="invalid('baseAbilities.' + key) || null"
                (change)="score(key, $any($event.target).value)"
              >
                <option value="">—</option>
                @for (v of standardLeft(key); track v) {
                  <option [value]="v" [selected]="choices().baseAbilities[key] === v">{{ v }}</option>
                }
              </select>
            </label>
          }
        </div>
      }
      @case ('pointBuy') {
        <p class="mt-3 text-sm">Points left: <span class="font-mono">{{ pointsLeft() }}</span> of {{ rules().pointBuy.budget }}</p>
        <div class="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          @for (key of scoreKeys; track key) {
            <label class="text-sm">
              <span class="text-muted">{{ label(key) }}</span>
              <select
                class="cn-input mt-1"
                [id]="anchor('baseAbilities.' + key)"
                [attr.aria-describedby]="described('baseAbilities.' + key)"
                [attr.aria-invalid]="invalid('baseAbilities.' + key) || null"
                (change)="score(key, $any($event.target).value)"
              >
                <option value="">—</option>
                @for (v of pointOptions(key); track v) {
                  <option [value]="v" [selected]="choices().baseAbilities[key] === v">{{ v }}</option>
                }
              </select>
            </label>
          }
        </div>
      }
      @case ('roll') {
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" class="cn-btn" (click)="rollScores.emit()">Roll the scores</button>
          <span class="text-sm text-muted">4d6 best 3 each, recorded in the shared dice log.</span>
        </div>
        <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          @for (key of scoreKeys; track key) {
            <label class="text-sm">
              <span class="text-muted">{{ label(key) }}</span>
              <input
                type="number"
                class="cn-input mt-1"
                min="3"
                max="18"
                step="1"
                [value]="choices().baseAbilities[key] ?? ''"
                [id]="anchor('baseAbilities.' + key)"
                (input)="score(key, $any($event.target).value)"
              />
            </label>
          }
        </div>
      }
      @case ('manual') {
        <p class="mt-3 text-sm text-muted">Type the rolled results (3 to 18 each) — the engine does not check them.</p>
        <div class="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          @for (key of scoreKeys; track key) {
            <label class="text-sm">
              <span class="text-muted">{{ label(key) }}</span>
              <input
                type="number"
                class="cn-input mt-1"
                min="3"
                max="18"
                step="1"
                [value]="choices().baseAbilities[key] ?? ''"
                [id]="anchor('baseAbilities.' + key)"
                (input)="score(key, $any($event.target).value)"
              />
            </label>
          }
        </div>
      }
    }

    @if (totals().length === scoreKeys.length) {
      <p class="mt-3 text-sm">Totals: @for (t of totals(); track t.key) {<span class="mr-3">{{ label(t.key) }} {{ t.score }} ({{ t.mod }})</span>}</p>
    }
  `,
})
export class BldAbilities {
  readonly choices = input.required<BuilderChoices>();
  readonly rules = input.required<MethodRules>();
  readonly check = input.required<RuleCheck>();
  readonly grantedLine = input('');
  readonly changed = output<BuilderPatch>();
  readonly rollScores = output<void>();

  protected readonly scoreKeys = SCORE_KEYS;
  protected readonly methods = [
    { id: 'standard' as const, label: 'Standard array' },
    { id: 'pointBuy' as const, label: 'Point buy' },
    { id: 'roll' as const, label: 'Roll 4d6' },
    { id: 'manual' as const, label: 'Enter rolled results' },
  ];

  protected readonly pointsLeft = computed(() => this.rules().pointBuy.budget - pointBuySpent(this.choices().baseAbilities, this.rules()));
  protected readonly totals = computed(() => {
    const abilities = this.check().sheet.derived.abilities;
    return SCORE_KEYS.filter((key) => abilities[key] != null).map((key) => ({ key, score: abilities[key]!, mod: signedNumber(Math.floor((abilities[key]! - 10) / 2)) }));
  });

  protected standardLeft(key: AbilityKey): number[] {
    return standardLeftovers(this.choices().baseAbilities, this.rules(), key);
  }
  protected pointOptions(key: AbilityKey): number[] {
    return pointBuyOptions(this.choices().baseAbilities, this.rules(), key);
  }

  protected score(key: AbilityKey, value: string) {
    const n = Number(value);
    // Emit the single-key delta, not a map rebuilt from this input: the input can lag the builder's state by a
    // change-detection tick, and a whole-map emit replaces the state and wipes the keys set in between (F1.3:
    // the keyboard-only e2e flake lost scores that way while the DOM still showed them).
    this.changed.emit({ baseAbility: { key, score: value === '' || !Number.isInteger(n) ? null : n } });
  }

  protected label(key: string) {
    return ABILITY_LABELS[key] ?? key.toUpperCase();
  }
  protected anchor(field: string) {
    return fieldAnchor(field);
  }
  protected described(field: string) {
    return `cn-bld-note-${field.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  }
  protected invalid(field: string) {
    return technicallyInvalid(this.check(), field);
  }
}

/** The 2024 origin step: background (with its ability set and skills), equipment kits, species, the two languages. */
@Component({
  selector: 'cn-bld-origin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BldFieldNotes, BldCheck, BldLanguagePicks],
  template: `
    <h3 class="mt-2 text-xs font-semibold tracking-wide text-muted uppercase">Background</h3>
    <label class="mt-1 block text-sm">
      <span class="sr-only">Background</span>
      <select class="cn-input" [id]="anchor('backgroundUid')" (change)="pickBackground($any($event.target).value)">
        <option value="">— choose a background —</option>
        @for (o of options().backgrounds; track o.uid) {
          <option [value]="o.uid" [selected]="o.uid === choices().backgroundUid">{{ o.name }}</option>
        }
      </select>
    </label>
    <cn-bld-fieldnotes [check]="check()" field="backgroundUid" />
    @if (backgroundModel().options; as bg) {
      @if (backgroundModel().abilitySet; as set) {
        <p class="mt-2 text-sm text-muted">Place the ability increases ({{ set.shape.join(' and ') }}) in the background's set.</p>
        <div class="mt-1 flex flex-wrap gap-2">
          @for (pick of set.shape; track $index; let i = $index) {
            <label class="text-sm">
              <span class="text-muted">+{{ pick }}</span>
              <select class="cn-input mt-1" [id]="anchor('abilityPicks' + i)" (change)="placePick(i, $any($event.target).value, pick)">
                <option value="">—</option>
                @for (a of set.abilities; track a) {
                  <option [value]="a" [selected]="picks()[i]?.ability === a">{{ ABILITY_LABELS[a] ?? a }}</option>
                }
              </select>
            </label>
          }
        </div>
        <cn-bld-fieldnotes [check]="check()" field="abilityPicks" />
      }
      @if (bg.skills.fixed.length) {
        <p class="mt-2 text-sm"><span class="text-muted">Skills granted:</span> {{ bg.skills.fixed.join(', ') }}</p>
      }
      @for (pool of backgroundModel().skillPools; track pool.label) {
        <fieldset class="mt-2">
          <legend class="text-sm">Skills <span class="text-muted">({{ poolChosen(pool) }} of {{ pool.count }})</span></legend>
          <div class="mt-1 grid gap-0 sm:grid-cols-2">
            @for (skill of pool.from; track skill) {
              <cn-bld-check [label]="skill" [checked]="choices().skills.includes(skill)" [disabled]="!choices().skills.includes(skill) && poolChosen(pool) >= pool.count" (toggled)="toggleSkill(skill, $event)" />
            }
          </div>
        </fieldset>
      }
      @if (backgroundModel().originFeat; as feat) {
        <p class="mt-2 text-sm"><span class="text-muted">Origin feat:</span> {{ feat.name }}</p>
      }
    }

    <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">Starting equipment</h3>
    @if (kits().length) {
      <div class="mt-1 grid gap-0 sm:grid-cols-2">
        @for (kit of kits(); track kit.label) {
          <cn-bld-check [label]="kit.label + ' — ' + kitLabel(kit)" [checked]="choices().equipmentChoice?.kit === kit.label" (toggled)="pickKit(kit.label, $event)" />
        }
      </div>
      <cn-bld-fieldnotes [check]="check()" field="equipmentChoice" />
    }

    <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">Species</h3>
    <label class="mt-1 block text-sm">
      <span class="sr-only">Species</span>
      <select class="cn-input" [id]="anchor('speciesUid')" (change)="pickSpecies($any($event.target).value)">
        <option value="">— choose a species —</option>
        @for (o of options().species; track o.uid) {
          <option [value]="o.uid" [selected]="o.uid === choices().speciesUid">{{ o.name }}</option>
        }
      </select>
    </label>
    <cn-bld-fieldnotes [check]="check()" field="speciesUid" />
    @if (speciesModel().options; as sp) {
      @if (identityLine(); as line) {
        <p class="mt-2 text-sm text-muted">{{ line }}</p>
      }
      @if (speciesModel().originFeat; as offer) {
        @if (originFeatOptions().length) {
          <fieldset class="mt-2">
            <legend class="text-sm">Origin feat <span class="text-muted">(this species chooses one)</span></legend>
            <div class="mt-1 grid gap-0 sm:grid-cols-2">
              @for (f of originFeatOptions(); track f.uid) {
                <cn-bld-check [label]="f.name" [checked]="chosenOriginFeat() === f.uid" (toggled)="pickOriginFeat(f.uid, $event)" />
              }
            </div>
          </fieldset>
        }
      }
    }

    <h3 class="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">Languages</h3>
    @if (freePicks() > 0) {
      <cn-bld-language-picks [choices]="choices()" [languages]="languages()" [allowance]="allowance()" (changed)="changed.emit($event)" />
    }
  `,
})
export class BldOrigin {
  readonly choices = input.required<BuilderChoices>();
  readonly options = input.required<OptionsDto>();
  readonly classModel = input.required<ClassStepModel>();
  readonly backgroundModel = input.required<BackgroundStepModel>();
  readonly speciesModel = input.required<SpeciesStepModel>();
  readonly feats = input.required<readonly { uid: string; name: string; categories: readonly string[] }[]>();
  readonly languages = input.required<readonly string[]>();
  readonly freePicks = input(0);
  readonly allowance = input(0);
  readonly check = input.required<RuleCheck>();
  readonly changed = output<Partial<BuilderChoices>>();
  readonly fetch = output<string>();

  protected readonly ABILITY_LABELS = ABILITY_LABELS;
  protected readonly kits = computed(() => this.classModel().options?.startingEquipment.kits ?? []);
  protected readonly picks = computed(() => this.choices().abilityPicks);
  protected readonly chosenOriginFeat = computed(() => this.choices().originFeatUid);
  protected readonly originFeatOptions = computed(() => (this.speciesModel().originFeat ? featOptions(this.feats(), this.speciesModel().originFeat!.categories) : []));
  protected readonly identityLine = computed(() => {
    const m = this.speciesModel().options;
    if (!m) return '';
    const parts: string[] = [];
    if (m.size.length) parts.push(`Size ${m.size.map((s) => s.toUpperCase()).join('/')}`);
    if (m.speed != null) parts.push(`Speed ${m.speed} ft`);
    if (m.darkvision != null) parts.push(`Darkvision ${m.darkvision} ft`);
    return parts.join(' · ');
  });

  protected pickBackground(uid: string) {
    this.changed.emit({ backgroundUid: uid || null, abilityPicks: [] });
    if (uid) this.fetch.emit(uid);
  }
  protected pickSpecies(uid: string) {
    this.changed.emit({ speciesUid: uid || null });
    if (uid) this.fetch.emit(uid);
  }
  protected placePick(index: number, ability: string, amount: number) {
    const picks = [...this.picks()];
    picks[index] = { ability, amount };
    this.changed.emit({ abilityPicks: picks.filter((p) => p && p.ability) });
  }
  protected pickOriginFeat(uid: string, on: boolean) {
    this.changed.emit({ originFeatUid: on ? uid : null });
  }
  protected pickKit(label: string, on: boolean) {
    if (!on) {
      this.changed.emit({ equipmentChoice: null });
      return;
    }
    const kit = this.kits().find((k) => k.label === label);
    // A gold-only kit: the engine has no home for 2024 gold, so the purse is filled by hand (tier B, D7)
    const goldOnly = !!kit && kit.entries.length > 0 && kit.entries.every((e) => e.kind === 'value');
    const gold = goldOnly ? Math.round(kit.entries.reduce((n, e) => n + (e.kind === 'value' ? e.valueCp : 0), 0) / 100) : null;
    this.changed.emit({ equipmentChoice: { kit: label }, startingGold: gold });
  }
  protected toggleSkill(skill: string, on: boolean) {
    const list = this.choices().skills.filter((s) => s !== skill);
    this.changed.emit({ skills: on ? [...list, skill] : list });
  }
  protected poolChosen(pool: { from: readonly string[]; count: number }): number {
    return pool.from.filter((s) => this.choices().skills.includes(s)).length;
  }
  protected kitLabel(kit: { entries: readonly unknown[] }): string {
    return kit.entries.map((e) => equipmentEntryLabel(e as EquipmentEntry)).join(', ');
  }
  protected anchor(field: string) {
    return fieldAnchor(field);
  }
}

/** The details step (§2.4): name, personality, the GM's player assignment, and Save. */
@Component({
  selector: 'cn-bld-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="block text-sm">
      <span class="text-muted">Name</span>
      <input type="text" class="cn-input mt-1" maxlength="80" [value]="choices().name" (input)="changed.emit({ name: $any($event.target).value })" />
    </label>
    <label class="mt-3 block text-sm">
      <span class="text-muted">Personality (typed — the engine does not check it)</span>
      <textarea class="cn-input mt-1" rows="3" maxlength="500" [value]="choices().personality" (input)="changed.emit({ personality: $any($event.target).value })"></textarea>
    </label>
    @if (canAssign()) {
      <label class="mt-3 block text-sm">
        <span class="text-muted">Player</span>
        <select class="cn-input mt-1" (change)="changed.emit({ playerUserId: $any($event.target).value || null })">
          <option value="">— no player (a GM character) —</option>
          @for (p of players(); track p.id) {
            <option [value]="p.id" [selected]="choices().playerUserId === p.id">{{ p.name }}</option>
          }
        </select>
      </label>
    }
    <div class="mt-4">
      <button
        type="button"
        class="cn-btn-primary min-h-[44px] w-full sm:w-auto sm:px-6"
        [disabled]="blocked()"
        [attr.aria-disabled]="saving() || null"
        [attr.aria-describedby]="blocked() ? 'cn-bld-save-reason' : null"
        (click)="save.emit()"
      >
        {{ saving() ? 'Saving…' : existing() ? 'Save character sheet' : 'Save character' }}
      </button>
      @if (blocked()) {
        <p id="cn-bld-save-reason" class="mt-1 text-sm [overflow-wrap:anywhere]">
          <span aria-hidden="true">✕</span> {{ reason() }}
        </p>
      } @else {
        <p class="mt-1 text-xs text-muted">Rule findings never block the save — they stay on the sheet.</p>
      }
    </div>
  `,
})
export class BldDetails {
  readonly choices = input.required<BuilderChoices>();
  readonly check = input.required<RuleCheck>();
  readonly saving = input(false);
  readonly canAssign = input(false);
  readonly players = input<readonly { id: string; name: string }[]>([]);
  readonly existing = input(false);
  readonly changed = output<Partial<BuilderChoices>>();
  readonly save = output<void>();

  protected readonly blocked = computed(() => this.check().technical.length > 0);
  protected readonly reason = computed(() => this.check().technical.map((e) => e.message).join(' '));
}
