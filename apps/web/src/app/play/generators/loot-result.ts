/**
 * The loot roll result rendering, shared by the generators panel and the reference entity pages' table
 * roller (release 1.7, task N4.3). Outputs are names, numbers and reference links only (§4 data rule).
 */
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { EntityLink } from '../../reference/render/entity-link';
import { Inline } from '../../reference/render/inline';
import type { LootResult } from './loot';

@Component({
  selector: 'cn-loot-result',
  imports: [Inline, EntityLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rounded-lg border border-line bg-panel p-3" role="status" aria-label="Treasure roll result">
      @if (title()) {<p class="text-sm font-medium">{{ title() }}</p>}
      @if (result().coins.length) {
        <p class="mt-1 text-sm">Coins: @for (c of result().coins; track c.denomination) {<span>{{ c.amount }} {{ c.denomination }}</span>@if (!$last) {, }}</p>
      }
      @for (g of result().gems; track $index) {
        <p class="mt-1 text-sm">{{ g.gp }} gp gems ({{ g.items.length }}): @for (i of g.items; track $index) {<cn-inline [text]="i" />@if (!$last) {, }}</p>
      }
      @for (a of result().artObjects; track $index) {
        <p class="mt-1 text-sm">{{ a.gp }} gp art objects ({{ a.items.length }}): @for (i of a.items; track $index) {<cn-inline [text]="i" />@if (!$last) {, }}</p>
      }
      @for (m of result().magicItems; track $index) {
        <p class="mt-1 text-sm">Magic item (table {{ m.table }}): <cn-inline [text]="m.ref" />@if (m.spellLevel != null) {<span class="text-muted"> — spell level {{ m.spellLevel }}</span>}</p>
      }
      @for (p of result().rarityPicks; track p.uid) {
        <p class="mt-1 text-sm">Magic item ({{ p.rarity }}): <cn-entity-link [uid]="p.uid" kind="item">{{ p.name }}</cn-entity-link></p>
      }
      @for (n of result().notes; track $index) {<p class="mt-1 text-sm text-muted">{{ n }}</p>}
    </div>
  `,
})
export class LootResultView {
  readonly result = input.required<LootResult>();
  readonly title = input('');
}
