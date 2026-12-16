/**
 * `renderSheetPdf` (C0.4 §7, C0.6 §1, PROJECT §6c C5.2): the pure-function PDF renderer. It reads only
 * the structured sheet payload (the zod-validated `characterSheetSchema` shape — the stored `build` +
 * `derived` snapshot with the player projection already applied) and the ruleset object it references,
 * never the page body or any block, and never re-derives a number (the stored snapshot is the truth).
 * One documented exception (C0.6 §4.2): the ability modifier under each score is derived from the
 * score itself — ⌊(score − 10) / 2⌋ — because the snapshot stores ability scores, not per-ability
 * modifiers; every other number on the sheet comes from the snapshot as stored.
 *
 * Determinism (§11): creation and modification dates are fixed to the constant below — the renderer
 * never reads the clock — so the same payload + the same options give byte-identical output. Budget:
 * subset-embedded static fonts; the CJK face is embedded only when a run needs it.
 */
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { CharacterSheetPayload } from '@cn/shared';
import { fontBytes } from './fonts';
import { drawOps } from './draw';
import { geometry, type PaperSize } from './layout';
import { buildPlan, PdfPagesRangeError } from './plan';
import { buildView } from './view';

/** §11: the fixed creation and modification date of every exported PDF. */
export const PDF_EPOCH = new Date('2026-01-01T00:00:00Z');

export interface PdfRenderOptions {
  /** Page box, margins and flex gaps (C0.6 §1; D1). */
  size?: PaperSize;
  /**
   * Which content pages to export: 'all' (the default) or ranges — '1', '1-2', '3', comma-separated.
   * The renderer clamps the selection to the render's real page count and each selected content page
   * carries its own continuation pages (C0.5 §8); a selection that clamps to nothing throws
   * `PdfPagesRangeError` (the export route answers it with 400).
   */
  pages?: 'all' | (string & {});
  /**
   * D12 (2026-12-16): descriptions print ON by default in continuation sections (§7.5); 'off' is the
   * names-only opt-out. Page 1/2/3 boxes keep the names-only layout in both modes.
   */
  descriptions?: 'on' | 'off';
}

export interface PdfRenderResult {
  bytes: Uint8Array;
  /** The number of pages in the exported PDF (content pages plus their continuation pages). */
  pageCount: number;
  /** The §8 render log: one line per code point no shipped font covers (drawn as a placeholder rectangle). */
  warnings: string[];
}

export async function renderSheetPdf(sheet: CharacterSheetPayload, options: PdfRenderOptions = {}): Promise<PdfRenderResult> {
  const size: PaperSize = options.size === 'letter' ? 'letter' : 'a4';
  const pages: 'all' | string = options.pages ?? 'all';
  const descriptions: 'on' | 'off' = options.descriptions === 'off' ? 'off' : 'on';

  const view = buildView(sheet);
  const plan = buildPlan(view, { size, pages, descriptions });

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fontBytes('regular'), { subset: true });
  const semibold = await doc.embedFont(fontBytes('semibold'), { subset: true });
  const fonts = plan.needsNoto
    ? { regular, semibold, noto: await doc.embedFont(fontBytes('noto'), { subset: true }) }
    : { regular, semibold };

  const geo = geometry(size);
  for (const planPage of plan.pages) {
    const page = doc.addPage([geo.w, geo.h]);
    drawOps(page, planPage.ops, fonts, geo);
  }

  // §11: fixed dates, deterministic metadata; PROJECT C5.2: document title and language set
  doc.setTitle(`${view.name !== '' ? view.name : 'Character'} — character sheet`);
  doc.setLanguage('en-GB');
  doc.setCreationDate(PDF_EPOCH);
  doc.setModificationDate(PDF_EPOCH);

  const bytes = await doc.save();
  return { bytes, pageCount: plan.pages.length, warnings: plan.warnings };
}

export { PdfPagesRangeError };
