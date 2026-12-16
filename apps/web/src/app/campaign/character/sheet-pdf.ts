import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, Injector, output, signal, viewChild } from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { errorMessage } from '../../core/http.interceptor';
import { inertOutside } from '../../core/inert';
import { readStored, writeStored } from '../../core/storage';
import { SheetService } from './sheet.service';
import { pdfPageOptions, type SheetDto } from './sheet-view';

/** Where the chosen page size is remembered (per browser, D21). */
const PDF_SIZE_KEY = 'cn.sheet.pdfSize';

/**
 * The PDF options popover (D21, docs/design/character-builder-ui.md §8): a small modal dialog on the
 * `cn-confirm-dialog` pattern — `z-60`, focus trap, the page behind inert, Escape closes, focus returns to
 * the opener. Page size A4 / US Letter is remembered per browser; the pages list is data from the sheet
 * payload (the spells page is offered only to a character with spells or slots, C0.6 D6). "Export PDF" calls
 * the C5.3 route through `SheetService.exportPdf` — the one seam the tests mock — with a busy state, and a
 * failure shows the page alert through `failed`.
 */
@Component({
  selector: 'cn-sheet-pdf',
  imports: [A11yModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="fixed inset-0 z-60 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:pt-[8vh]">
      <div
        cdkTrapFocus
        role="dialog"
        aria-modal="true"
        aria-labelledby="cn-sheet-pdf-title"
        class="w-full max-w-sm rounded-xl border border-line bg-panel p-4 shadow-2xl"
      >
        <h2 id="cn-sheet-pdf-title" class="font-display text-xl font-bold" tabindex="-1">Export sheet</h2>
        <fieldset class="mt-3">
          <legend class="text-xs font-semibold tracking-wide text-muted uppercase">Page size</legend>
          <div class="mt-1 flex gap-4">
            @for (size of sizes; track size) {
              <label class="flex min-h-[44px] items-center gap-2 text-sm">
                <input type="radio" name="cn-sheet-pdf-size" [value]="size" [checked]="size === chosenSize()" (change)="chosenSize.set(size)" />
                {{ size === 'a4' ? 'A4' : 'US Letter' }}
              </label>
            }
          </div>
        </fieldset>
        <fieldset class="mt-3">
          <legend class="text-xs font-semibold tracking-wide text-muted uppercase">Pages</legend>
          <div class="mt-1 flex flex-col">
            @for (page of pages(); track page.value) {
              <label class="flex min-h-[44px] items-center gap-2 text-sm">
                <input type="radio" name="cn-sheet-pdf-pages" [value]="page.value" [checked]="page.value === chosenPages()" (change)="chosenPages.set(page.value)" />
                {{ page.label }}
              </label>
            }
          </div>
        </fieldset>
        <div class="mt-4 flex flex-wrap justify-end gap-2 text-sm">
          <button #cancel type="button" class="cn-btn" (click)="close()">Cancel</button>
          <button type="button" class="cn-btn-primary" [attr.aria-disabled]="busy() || null" (click)="export()">
            @if (busy()) {Rendering…} @else {Export PDF}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class SheetPdf {
  readonly campaignId = input.required<string>();
  readonly sheet = input.required<SheetDto>();
  /** The button that opened the popover: focus returns to it. */
  readonly opener = input<HTMLElement | null>(null);
  readonly done = output<void>();
  /** The download worked: the page shows its "PDF exported" notice. */
  readonly exported = output<void>();
  readonly failed = output<string>();

  private readonly api = inject(SheetService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly cancel = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');
  protected readonly sizes = ['a4', 'letter'] as const;
  protected readonly busy = signal(false);
  protected readonly chosenSize = signal<'a4' | 'letter'>(readStored<'a4' | 'letter'>(PDF_SIZE_KEY, 'a4'));
  protected readonly chosenPages = signal('all');

  /** The page list is data from the sheet payload (D21): All, Page 1, Pages 1–2, and the spells page only for a character with spells or slots (C0.6 D6). */
  protected readonly pages = computed(() => pdfPageOptions(this.sheet()));

  private restore: (() => void) | undefined;

  constructor() {
    afterNextRender(() => {
      this.restore = inertOutside(this.host.nativeElement);
      this.cancel().nativeElement.focus();
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    };
    document.addEventListener('keydown', onKey, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', onKey, true);
      this.restore?.();
    });
  }

  protected close(): void {
    this.release();
    const opener = this.opener();
    if (opener?.isConnected) opener.focus();
    this.done.emit();
  }


  protected async export() {
    if (this.busy()) return;
    writeStored(PDF_SIZE_KEY, this.chosenSize());
    this.busy.set(true);
    try {
      await this.api.exportPdf(this.campaignId(), this.sheet().pageId, { size: this.chosenSize(), pages: this.chosenPages() });
      this.exported.emit();
      this.close();
    } catch (err) {
      this.busy.set(false);
      this.failed.emit(errorMessage(err));
    }
  }

  private release() {
    this.restore?.();
    this.restore = undefined;
  }
}
