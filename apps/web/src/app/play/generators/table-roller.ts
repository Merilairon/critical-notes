/**
 * Roll-on-click for the generator reference kinds (release 1.7, task N4.3; docs/design/generators.md §3.3):
 * the loottable and nametable entity pages gain the standalone roll control the `table` kind already has
 * (entry.html's cn-roll case), driven by the same pure modules as the generators panel. All rolls execute
 * client-side through DiceService (every roll lands in the per-browser log); outputs are names, numbers
 * and reference links only (§4 data rule).
 *
 * Discrimination is on the entity's data prop: `name` (nametable), `gems`/`artObjects` (flat item lists),
 * `magicItems` (d100 rows carrying item refs or XDMG rarity chooses) and `individual`/`hoard`/`dragon`
 * (CR-banded treasure entries, resolved in full against the family sub-tables). Level-banded magic items
 * use the band midpoint as the character level — party-level-specific rolls live in the generators panel.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { EntityDto } from '@cn/shared';
import { errorMessage } from '../../core/http.interceptor';
import { EntityLink } from '../../reference/render/entity-link';
import { Inline } from '../../reference/render/inline';
import { GeneratorData } from './data';
import { rangeLabel, rollLoot, rowLabel, type LootEntryData, type LootResult, type LootRow, type MagicRow } from './loot';
import { LootResultView } from './loot-result';
import { nameOptions, rollName, type NameResult, type NameTableData } from './names';
import { pickRow, randInt } from './roller';

type MagicPick = { kind: 'ref'; ref: string; spellLevel: number | null } | { kind: 'rarity'; rarity: string; uid: string; name: string };

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : undefined);

@Component({
  selector: 'cn-table-roller',
  imports: [Inline, EntityLink, LootResultView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cn-prose">
      @switch (section()) {
        @case ('names') {
          @if (options().length > 1) {
            <label class="flex flex-col gap-1">
              <span class="text-xs text-muted">Option</span>
              <select class="cn-prop-input" [value]="option()" (change)="option.set($any($event.target).value)" aria-label="Name table option">
                @for (o of options(); track o) {<option [value]="o">{{ o || 'Any' }}</option>}
              </select>
            </label>
          }
          <p class="mt-2"><button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="roll()">Roll a name</button></p>
          @if (nameResult(); as r) {
            <p class="mt-2 text-lg" role="status" aria-label="Name roll result">
              <span class="font-display font-bold">{{ r.result }}</span>
              <span class="ml-2 text-sm text-muted">{{ r.option ? r.option + ' · ' : '' }}{{ r.expression }} → {{ r.roll }}</span>
            </p>
          }
          @if (selectedNameTable(); as t) {
            <table class="mt-3 text-sm">
              <thead><tr><th class="text-left">d100</th><th class="text-left">Name</th></tr></thead>
              <tbody>
                @for (row of t.table; track $index) {
                  <tr><td>{{ rangeLabel(row.min, row.max) }}</td><td>{{ row.result }}</td></tr>
                }
              </tbody>
            </table>
          }
        }
        @case ('flat') {
          <p class="mt-2"><button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="roll()">Roll on the table</button></p>
          @if (flatResult(); as item) {
            <p class="mt-2" role="status" aria-label="Table roll result">Roll {{ flatRoll() }}: <cn-inline [text]="item" /></p>
          }
          <ol class="mt-3 list-decimal pl-5 text-sm">
            @for (item of flatTable(); track $index) {<li><cn-inline [text]="item" /></li>}
          </ol>
        }
        @case ('magic') {
          <p class="mt-2"><button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="roll()">Roll on the table</button></p>
          @if (magicResult(); as m) {
            <p class="mt-2" role="status" aria-label="Table roll result">
              Roll {{ magicRoll() }}:
              @if (m.kind === 'ref') {
                <cn-inline [text]="m.ref" />@if (m.spellLevel != null) {<span class="text-muted"> — spell level {{ m.spellLevel }}</span>}
              } @else {
                <cn-entity-link [uid]="m.uid" kind="item">{{ m.name }}</cn-entity-link><span class="text-muted"> (random {{ m.rarity }} item)</span>
              }
            </p>
          }
          <table class="mt-3 text-sm">
            <thead><tr><th class="text-left">d100</th><th class="text-left">Result</th></tr></thead>
            <tbody>
              @for (row of magicTable(); track $index) {
                <tr>
                  <td>{{ rangeLabel(row.min, row.max) }}</td>
                  <td>
                    @if (row.item) {<cn-inline [text]="row.item" />} @else if (row.choose?.fromMatching?.rarity) {Random {{ row.choose.fromMatching.rarity }} magic item}
                    @if (row.spellLevel != null) {<span class="text-muted"> (spell level {{ row.spellLevel }})</span>}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
        @case ('treasure') {
          <p class="mt-2"><button type="button" class="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent touch:min-h-[44px]" (click)="roll()">Roll the treasure</button></p>
          @if (lootResult(); as r) {
            <div class="mt-3"><cn-loot-result [result]="r" [title]="entity().name + ' (' + entity().source + ')'" /></div>
          }
          @if (treasureRows().length) {
            <table class="mt-3 text-sm">
              <thead><tr><th class="text-left">d100</th><th class="text-left">Outcome</th></tr></thead>
              <tbody>
                @for (row of treasureRows(); track $index) {
                  <tr><td>{{ rangeLabel(row.min, row.max) }}</td><td>{{ rowLabel(row) }}</td></tr>
                }
              </tbody>
            </table>
          } @else if (treasureNotes().length) {
            @for (n of treasureNotes(); track $index) {<p class="mt-1 text-sm text-muted">{{ n }}</p>}
          }
        }
      }
      @if (error()) {<p class="mt-2 text-sm" role="alert">{{ error() }}</p>}
    </div>
  `,
})
export class TableRoller {
  readonly entity = input.required<EntityDto>();
  private readonly data = inject(GeneratorData);

  protected readonly rangeLabel = rangeLabel;
  protected readonly rowLabel = rowLabel;
  protected readonly error = signal('');
  protected readonly option = signal('');
  protected readonly nameResult = signal<NameResult | null>(null);
  protected readonly flatResult = signal<string | null>(null);
  protected readonly flatRoll = signal(0);
  protected readonly magicResult = signal<MagicPick | null>(null);
  protected readonly magicRoll = signal(0);
  protected readonly lootResult = signal<LootResult | null>(null);

  private readonly d = computed(() => this.entity().data);
  protected readonly section = computed(() => {
    const prop = this.entity().prop;
    if (this.entity().kind === 'nametable' || prop === 'name') return 'names';
    if (prop === 'gems' || prop === 'artObjects') return 'flat';
    if (prop === 'magicItems') return 'magic';
    return 'treasure';
  });

  // region names
  private readonly nameData = computed(() => (this.section() === 'names' ? (this.d() as unknown as NameTableData) : null));
  protected readonly options = computed(() => (this.nameData() ? nameOptions(this.nameData()!) : []));
  protected readonly selectedNameTable = computed(() => {
    const data = this.nameData();
    if (!data) return null;
    const wanted = this.option().toLowerCase();
    return data.tables.find((t) => (t.option ?? '').toLowerCase() === wanted) ?? data.tables[0] ?? null;
  });

  // region flat gem / art-object lists
  protected readonly flatTable = computed(() => {
    const t = this.d()['table'];
    return Array.isArray(t) ? (t as string[]) : [];
  });

  // region magic item tables
  protected readonly magicTable = computed(() => {
    const t = this.d()['table'];
    return Array.isArray(t) ? (t as MagicRow[]) : [];
  });

  // region CR-banded treasure entries
  protected readonly treasureRows = computed(() => {
    const t = this.d()['table'];
    return Array.isArray(t) && t.length && typeof t[0] === 'object' ? (t as LootRow[]) : [];
  });
  protected readonly treasureNotes = computed(() => {
    if (this.treasureRows().length) return [];
    const d = this.d();
    const notes: string[] = [];
    const coins = d['coins'] as Record<string, string> | undefined;
    if (coins) notes.push(`Coins: ${Object.entries(coins).map(([k, v]) => `${v} ${k}`).join(', ')}`);
    for (const kind of ['gems', 'artObjects'] as const) {
      const spec = d[kind] as { typeTable?: { min: number; max?: number; type: number }[]; amount?: string } | undefined;
      if (spec?.amount) notes.push(`${kind === 'gems' ? 'Gems' : 'Art objects'}: ${spec.amount}${spec.typeTable ? ' (gp value rolled on the type table)' : ''}`);
    }
    const magic = d['magicItems'] as { type?: string; amount?: string; typeTable?: unknown }[] | undefined;
    if (Array.isArray(magic)) for (const m of magic) notes.push(`Magic item${m.type ? ` (table ${m.type === 'randomByLevel' ? 'by character level' : m.type})` : m.typeTable ? ' (table rolled)' : ''}${m.amount ? ` × ${m.amount}` : ''}`);
    if (d['dragonMundaneItems']) notes.push('Dragon hoard mundane items are not available: the source rows are anonymous and not indexed (N4.2 deviation).');
    return notes;
  });

  protected async roll(): Promise<void> {
    this.error.set('');
    this.nameResult.set(null);
    this.flatResult.set(null);
    this.magicResult.set(null);
    this.lootResult.set(null);
    try {
      switch (this.section()) {
        case 'names': {
          const out = rollName(this.nameData()!, this.data.roller, { option: this.option() });
          if (!out) this.error.set('That name table has no row for the roll.');
          else this.nameResult.set(out);
          break;
        }
        case 'flat': {
          const table = this.flatTable();
          if (!table.length) {
            this.error.set('This table has no rows.');
            break;
          }
          const roll = this.data.roller(`1d${table.length}`, this.entity().name);
          this.flatRoll.set(roll);
          this.flatResult.set(table[roll - 1] ?? null);
          break;
        }
        case 'magic': {
          const roll = this.data.roller('1d100', `${this.entity().name} magic item table`);
          this.magicRoll.set(roll);
          const row = pickRow(this.magicTable(), roll);
          if (!row) {
            this.error.set(`This table has no row for a roll of ${roll}.`);
            break;
          }
          const rarity = row.choose?.fromMatching?.rarity;
          if (rarity) {
            const pool = (await this.data.itemsByRarity()).get(rarity.toLowerCase()) ?? [];
            if (!pool.length) {
              this.error.set(`No items of rarity "${rarity}" in this campaign's sources.`);
              break;
            }
            const pick = pool[randInt(this.data.rng, pool.length) - 1]!;
            this.magicResult.set({ kind: 'rarity', rarity, uid: pick.uid, name: pick.name });
          } else if (row.item) {
            this.magicResult.set({ kind: 'ref', ref: row.item, spellLevel: row.spellLevel ?? null });
          } else {
            this.error.set('That row names no item.');
          }
          break;
        }
        case 'treasure': {
          const sources = await this.data.lootSources();
          const d = this.d();
          const characterLevel = Math.round(((num(d['crMin']) ?? 1) + (num(d['crMax']) ?? 20)) / 2);
          this.lootResult.set(rollLoot(d as unknown as LootEntryData, sources, this.data.roller, this.data.rng, { characterLevel }));
          break;
        }
      }
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }
}
