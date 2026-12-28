/**
 * The generator panel (release 1.7, task N4.3; docs/design/generators.md §3, D58/D60): loot roller, name
 * roller and encounter generator — DM prep tools at `/c/:id/generators` (gmGuard). All rolls execute
 * client-side through DiceService (every roll lands in the per-browser log); uniform picks use the
 * injectable GEN_RNG so tests seed them. Reference data reads through the reference API under the campaign
 * policy, exactly like every other kind. Outputs are names, numbers and reference links only (§4 data rule).
 *
 * Party levels pick a treasure band by level range — the data's own bands (Challenge 0-4 … 17+) align with
 * the level tiers — and set the character level for XDMG `randomByLevel` magic items; a direct CR input
 * overrides the band pick. Recorded in docs/plans/notes/N4.3.md.
 */
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ListItemDto } from '@cn/shared';
import { api } from '../core/api';
import { ContextService } from '../core/context.service';
import { errorMessage } from '../core/http.interceptor';
import { CampaignStore } from '../campaign/campaign.store';
import { PlayApi } from './play-api';
import { GeneratorData } from './generators/data';
import { drawEncounter, type DrawResult, type MonsterPick } from './generators/encounter';
import { bandForCr, rollLoot, type LootEntryData, type LootResult } from './generators/loot';
import { LootResultView } from './generators/loot-result';
import { nameOptions, rollName as rollNameTable, type NameResult, type NameTableData } from './generators/names';
import { levelRange } from './generators/roller';

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : undefined);
const str = (v: unknown): string => (v == null ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : v == null || v === '' ? [] : [str(v)]);
const newId = () => Math.random().toString(36).slice(2, 10);

/** "5, 5, 4" → [5,5,4]; clamped to the encounter schema's 1..20, at most 12 levels. */
export function parseLevels(raw: string): number[] {
  return raw
    .split(/[\s,]+/)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 20)
    .map((n) => Math.floor(n))
    .slice(0, 12);
}

/** The representative CR of a level range, for picking a treasure band by party levels. */
const RANGE_CR: Record<string, number> = { '1-4': 2, '5-10': 7, '11-16': 13, '17-20': 18 };

@Component({
  selector: 'cn-generators-page',
  imports: [LootResultView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <h1 class="font-display text-3xl font-bold">Generators</h1>
      <p class="mt-1 text-sm text-muted">Prep tools that roll on the reference data this campaign has enabled. Every roll lands in the dice log.</p>

      <!-- region Loot -->
      <section class="mt-6" aria-labelledby="cn-gen-loot">
        <h2 id="cn-gen-loot" class="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Loot</h2>
        <div class="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-panel p-3">
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Treasure</span>
            <select class="cn-prop-input" [value]="family()" (change)="family.set($any($event.target).value)" aria-label="Treasure type">
              <option value="individual">Individual</option>
              <option value="hoard">Hoard</option>
              <option value="dragon">Dragon hoard</option>
            </select>
          </label>
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Challenge rating</span>
            <input class="cn-prop-input w-24" type="number" min="0" max="30" step="0.25" [value]="crInput()" (input)="crInput.set($any($event.target).value)" aria-label="Challenge rating" placeholder="e.g. 5" />
          </label>
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Or party levels</span>
            <input class="cn-prop-input w-36" [value]="levelsInput()" (input)="levelsInput.set($any($event.target).value)" aria-label="Party levels" placeholder="e.g. 5, 5, 4" />
          </label>
          <button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="rollLoot()">Roll treasure</button>
        </div>
        @if (lootError()) {<p class="mt-2 text-sm" role="alert">{{ lootError() }}</p>}
        @if (lootResult(); as r) {
          <div class="mt-3"><cn-loot-result [result]="r" [title]="lootBandName()" /></div>
        }
      </section>

      <!-- region Names -->
      <section class="mt-6" aria-labelledby="cn-gen-names">
        <h2 id="cn-gen-names" class="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Names</h2>
        <div class="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-panel p-3">
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Race</span>
            <select class="cn-prop-input" [value]="raceUid()" (change)="onRaceChange($any($event.target).value)" aria-label="Race name table">
              <option value="">Choose a race…</option>
              @for (t of nameTableItems(); track t.uid) {<option [value]="t.uid">{{ t.name }} ({{ t.source }})</option>}
            </select>
          </label>
          @if (raceOptions().length) {
            <label class="flex flex-col gap-1"><span class="text-xs text-muted">Option</span>
              <select class="cn-prop-input" [value]="nameOption()" (change)="nameOption.set($any($event.target).value)" aria-label="Name table option">
                @for (o of raceOptions(); track o) {<option [value]="o">{{ o || 'Any' }}</option>}
              </select>
            </label>
          }
          <button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" [disabled]="!raceUid()" (click)="rollName()">Roll a name</button>
        </div>
        @if (nameError()) {<p class="mt-2 text-sm" role="alert">{{ nameError() }}</p>}
        @if (nameResult(); as r) {
          <p class="mt-3 rounded-lg border border-line bg-panel p-3 text-lg" role="status" aria-label="Name roll result">
            <span class="font-display font-bold">{{ r.result }}</span>
            <span class="ml-2 text-sm text-muted">{{ r.option ? r.option + ' · ' : '' }}{{ r.expression }} → {{ r.roll }}</span>
          </p>
        }
      </section>

      <!-- region Encounter -->
      <section class="mt-6" aria-labelledby="cn-gen-enc">
        <h2 id="cn-gen-enc" class="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Random encounter</h2>
        <div class="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-panel p-3">
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Party levels</span>
            <input class="cn-prop-input w-36" [value]="encLevelsInput()" (input)="encLevelsInput.set($any($event.target).value)" aria-label="Encounter party levels" placeholder="e.g. 5, 5, 4" />
          </label>
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Environment</span>
            <select class="cn-prop-input" [value]="environment()" (change)="environment.set($any($event.target).value)" aria-label="Environment">
              <option value="">Choose…</option>
              @for (e of environments(); track e) {<option [value]="e">{{ e }}</option>}
            </select>
          </label>
          <label class="flex flex-col gap-1"><span class="text-xs text-muted">Difficulty</span>
            <select class="cn-prop-input" [value]="tierId()" (change)="tierId.set($any($event.target).value)" aria-label="Target difficulty">
              @for (t of tiers(); track t.id) {<option [value]="t.id">{{ t.label }} ({{ t.threshold }} XP)</option>}
            </select>
          </label>
          <button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="rollEncounter()">Draw creatures</button>
        </div>
        @if (encError()) {<p class="mt-2 text-sm" role="alert">{{ encError() }}</p>}
        @if (encResult(); as r) {
          <div class="mt-3 rounded-lg border border-line bg-panel p-3" role="status" aria-label="Encounter draw result">
            @if (r.creatures.length) {
              <ul class="text-sm">
                @for (c of r.creatures; track c.uid) {<li>{{ c.count }} × {{ c.name }} (CR {{ c.cr }})</li>}
              </ul>
              <p class="mt-1 text-sm text-muted">{{ r.result.difficulty }} — {{ r.result.adjustedXp }} adjusted XP of {{ r.result.creatureCount }} creatures</p>
              <button type="button" class="mt-2 rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="openInBuilder(r)">Open in the encounter builder</button>
            } @else {
              <p class="text-sm text-muted">No creatures drawn.</p>
            }
            @for (n of r.notes; track $index) {<p class="mt-1 text-sm text-muted">{{ n }}</p>}
          </div>
        }
      </section>
    </div>
  `,
})
export class GeneratorsPage {
  protected readonly store = inject(CampaignStore);
  protected readonly context = inject(ContextService);
  private readonly playApi = inject(PlayApi);
  private readonly router = inject(Router);
  private readonly data = inject(GeneratorData);

  // region reference lists (policy-filtered server-side, like every other kind)
  private readonly lootList = httpResource<{ items: ListItemDto[] }>(() => ({ url: api.list('loottable'), params: this.context.params() }));
  private readonly nameList = httpResource<{ items: ListItemDto[] }>(() => ({ url: api.list('nametable'), params: this.context.params() }));
  private readonly monsterList = httpResource<{ items: ListItemDto[] }>(() => ({ url: api.list('monster'), params: this.context.params() }));

  // region Loot
  protected readonly family = signal<'individual' | 'hoard' | 'dragon'>('hoard');
  protected readonly crInput = signal('');
  protected readonly levelsInput = signal('');
  protected readonly lootResult = signal<LootResult | null>(null);
  protected readonly lootError = signal('');
  protected readonly lootBandName = signal('');

  private lootItems = computed(() => this.lootList.value()?.items ?? []);
  private bands = computed(() =>
    this.lootItems()
      .filter((i) => str(i.summary['family']) === this.family())
      .map((i) => ({ uid: i.uid, name: i.name, source: i.source, crMin: num(i.summary['crMin']), crMax: num(i.summary['crMax']) })),
  );

  protected async rollLoot(): Promise<void> {
    this.lootError.set('');
    this.lootResult.set(null);
    try {
      const levels = parseLevels(this.levelsInput());
      const cr = this.crInput().trim() === '' ? null : Number(this.crInput());
      let band = cr != null && Number.isFinite(cr) ? bandForCr(this.bands(), cr) : null;
      if (!band && levels.length) {
        const avg = levels.reduce((a, b) => a + b, 0) / levels.length;
        band = bandForCr(this.bands(), RANGE_CR[levelRange(avg)] ?? 1);
      }
      if (!band) {
        this.lootError.set('No treasure band matches that CR or party levels in this campaign\'s sources.');
        return;
      }
      const entity = await this.data.fetchEntity(band.uid);
      const data = entity.data as unknown as LootEntryData;
      const sources = await this.data.lootSources();
      const characterLevel = levels.length ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : Math.round(((band.crMin ?? 1) + (band.crMax ?? 20)) / 2);
      this.lootBandName.set(`${band.name} (${band.source})`);
      this.lootResult.set(rollLoot(data, sources, this.data.roller, this.data.rng, { characterLevel }));
    } catch (e) {
      this.lootError.set(errorMessage(e));
    }
  }

  // region Names
  protected readonly raceUid = signal('');
  protected readonly nameOption = signal('');
  protected readonly nameResult = signal<NameResult | null>(null);
  protected readonly nameError = signal('');
  protected readonly nameTableItems = computed(() => this.nameList.value()?.items ?? []);
  private readonly raceData = signal<NameTableData | null>(null);
  protected readonly raceOptions = computed(() => (this.raceData() ? nameOptions(this.raceData()!) : []));

  protected async rollName(): Promise<void> {
    this.nameError.set('');
    this.nameResult.set(null);
    const uid = this.raceUid();
    if (!uid) return;
    try {
      let data = this.raceData();
      if (!data) {
        const entity = await this.data.fetchEntity(uid);
        data = entity.data as unknown as NameTableData;
        this.raceData.set(data);
      }
      const out = rollNameTable(data, this.data.roller, { option: this.nameOption() });
      if (!out) this.nameError.set('That name table has no row for the roll.');
      else this.nameResult.set(out);
    } catch (e) {
      this.nameError.set(errorMessage(e));
    }
  }

  /** Race change: load the table's options and clear the previous result. */
  protected onRaceChange(uid: string): void {
    this.raceUid.set(uid);
    this.nameResult.set(null);
    this.nameOption.set('');
    this.raceData.set(null);
    if (uid) void this.data.fetchEntity(uid).then((e) => this.raceData.set(e.data as unknown as NameTableData)).catch(() => this.raceData.set(null));
  }

  // region Encounter
  protected readonly encLevelsInput = signal('');
  protected readonly environment = signal('');
  protected readonly tierId = signal('medium');
  protected readonly encResult = signal<DrawResult | null>(null);
  protected readonly encError = signal('');

  private monsterItems = computed(() => this.monsterList.value()?.items ?? []);
  protected readonly environments = computed(() => {
    const set = new Set<string>();
    for (const m of this.monsterItems()) for (const e of arr(m.summary['environment'])) if (e) set.add(e);
    return [...set].sort();
  });
  protected readonly tiers = computed(() => this.context.ruleset().encounter.compute(parseLevels(this.encLevelsInput()), []).tiers);

  protected async rollEncounter(): Promise<void> {
    this.encError.set('');
    this.encResult.set(null);
    const levels = parseLevels(this.encLevelsInput());
    if (!levels.length) {
      this.encError.set('Give the party levels first (e.g. 5, 5, 4).');
      return;
    }
    if (!this.environment()) {
      this.encError.set('Choose an environment.');
      return;
    }
    try {
      const items = this.monsterItems();
      const monsters: MonsterPick[] = items.map((m) => ({ uid: m.uid, name: m.name, cr: str(m.summary['cr']), environments: arr(m.summary['environment']) }));
      const tagged = monsters.filter((m) => m.environments.length > 0).length;
      const out = drawEncounter({
        partyLevels: levels,
        environment: this.environment(),
        tierId: this.tierId(),
        monsters,
        rules: this.context.ruleset().encounter,
        rng: this.data.rng,
        coverage: { tagged, total: monsters.length },
      });
      this.encResult.set(out);
      this.encLevels = levels;
    } catch (e) {
      this.encError.set(errorMessage(e));
    }
  }

  private encLevels: number[] = [];

  protected async openInBuilder(r: DrawResult): Promise<void> {
    const id = this.store.id();
    if (!id) return;
    try {
      const enc = await this.playApi.createEncounter(id, {
        name: `Generated ${this.environment()} encounter`,
        creatures: r.creatures.map((c) => ({ id: newId(), kind: 'monster' as const, uid: c.uid, name: c.name, count: c.count })),
        party: { mode: 'custom' as const, levels: this.encLevels },
      });
      await this.router.navigate(['/c', id, 'encounters', enc.id]);
    } catch (e) {
      this.encError.set(errorMessage(e));
    }
  }
}
