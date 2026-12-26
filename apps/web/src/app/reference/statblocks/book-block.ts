import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { isObject } from '@cn/fivetools';
import type { JsonObject } from '@cn/fivetools';
import type { EntityDto } from '@cn/shared';
import { imgUrl } from '../../core/urls';
import { Entries } from '../render/entries';

/**
 * Renders a book or adventure entity: cover, metadata header, table of contents,
 * and the full section tree. Section entries use the shared Entry renderer
 * (section/chapter types map to the entries kind).
 */
@Component({
  selector: 'cn-book-block',
  imports: [Entries],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="cn-prose">
    @if (coverUrl(); as cover) {
      <img [src]="cover" [alt]="entity().name + ' cover'" class="book-cover" loading="lazy" />
    }
    <div class="book-metadata">
      @if (metaLine(); as meta) {
        <p class="book-meta-line">{{ meta }}</p>
      }
    </div>
    @if (toc().length) {
      <details class="book-toc">
        <summary>Contents</summary>
        <ul>
          @for (item of toc(); track $index) {
            <li>{{ item }}</li>
          }
        </ul>
      </details>
    }
    @if (sections().length) {
      <cn-entries [entries]="sections()" [depth]="1" />
    }
  </div>`,
  styles: [`
    .book-cover { max-width: 300px; height: auto; margin-bottom: 1rem; border-radius: 4px; }
    .book-meta-line { color: var(--color-text-muted, #666); font-size: 0.9em; margin: 0.25rem 0; }
    .book-toc { margin: 1rem 0; }
    .book-toc summary { cursor: pointer; font-weight: 600; }
    @media (pointer: coarse), (max-width: 639.98px) {
      .book-toc summary { min-height: 44px; display: flex; align-items: center; }
    }
    .book-toc ul { margin: 0.5rem 0; padding-left: 1.5rem; }
    .book-toc li { margin: 0.25rem 0; }
  `],
})
export class BookBlock {
  readonly entity = input.required<EntityDto>();

  protected readonly d = computed(() => this.entity().data as JsonObject);

  protected readonly coverUrl = computed(() => {
    const path = this.entity().imagePath;
    return path ? imgUrl(path) : null;
  });

  protected readonly metaLine = computed(() => {
    const d = this.d();
    const parts: string[] = [];
    if (typeof d['author'] === 'string') parts.push(d['author']);
    if (typeof d['published'] === 'string') parts.push(d['published']);
    if (typeof d['group'] === 'string') parts.push(d['group']);
    if (typeof d['storyline'] === 'string') parts.push(d['storyline']);
    const level = d['level'];
    if (isObject(level) && typeof level['start'] === 'number' && typeof level['end'] === 'number') {
      parts.push(`Levels ${level['start']}–${level['end']}`);
    }
    return parts.length ? parts.join(' · ') : null;
  });

  protected readonly toc = computed(() => {
    const contents = this.d()['contents'];
    if (!Array.isArray(contents)) return [];
    return contents
      .map((c) => (isObject(c) && typeof c['name'] === 'string' ? c['name'] : null))
      .filter((n): n is string => n !== null);
  });

  protected readonly sections = computed(() => {
    const s = this.d()['sections'];
    return Array.isArray(s) ? s : [];
  });
}
