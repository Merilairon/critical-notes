/**
 * The character-sheet PDF renderer (PROJECT §6c task C5.2; the C0.6 layout, the C5.1 engine decision D10).
 * `renderSheetPdf(sheet, options)` reads only the structured sheet payload and returns deterministic
 * PDF bytes: fixed dates, byte-identical output for the same input, subset-embedded OFL fonts with an
 * explicit coverage scan (no tofu, no silent drops), the frozen attribution footer on every page, and
 * continuation pages in the fixed section order. Server-only; the browser never renders PDFs (C0.4 §7).
 */
export { renderSheetPdf, PdfPagesRangeError, PDF_EPOCH } from './render';
export type { PdfRenderOptions, PdfRenderResult } from './render';
export { FONT_FILES, bodyHasReplacementGlyph } from './fonts';
export { fixedLabelText, FOOTER_ATTRIBUTION } from './labels';
