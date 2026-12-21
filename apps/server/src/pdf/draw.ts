/**
 * The render pass: executes a page plan's draw ops (layout.ts) on pdf-lib pages. This is the only module
 * that touches pdf-lib objects — the `PdfRenderer` seam of C0.4 §7: the frozen PDF-writing surface sits
 * behind the plan/draw split, so a pdf-lib problem can be swapped without touching the layout.
 *
 * Coordinates: the plan is page-absolute (§16.3, release 1.6.1 — this supersedes §2.2's content-box
 * system): x from the page left edge, y top-down from the page top edge. The conversion is
 * `pdfX = x`, `pdfY = pageHeight − y` (baselines); rectangles draw at `pageHeight − y − h`.
 */
import { rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { RECT_SIDE } from './fonts';
import type { Geometry, Ink, Op } from './layout';

/** §2.5/§16.1's inks (release 1.6.1 addendum): K, G50, zebra (0.94 grey row fills), paper (knocked-out white on K fills). G25 dropped (§16.1); removed after the §16.7 re-sign pinned the slot separators to G50. */
const INKS: Record<Ink, ReturnType<typeof rgb>> = {
  k: rgb(0, 0, 0),
  g50: rgb(0.5, 0.5, 0.5),
  zebra: rgb(0.94, 0.94, 0.94),
  paper: rgb(1, 1, 1),
};

export interface EmbeddedFonts {
  regular: PDFFont;
  semibold: PDFFont;
  /** The CJK fallback, embedded only when a run needs it (§3.1). */
  noto?: PDFFont;
}

export function drawOps(page: PDFPage, ops: Op[], fonts: EmbeddedFonts, geo: Geometry): void {
  // §16.3: page-absolute plan coordinates — px is the identity, py = pageHeight − y; rectangles draw at
  // py(op.y + op.h) = pageHeight − y − h.
  const px = (x: number): number => x;
  const py = (y: number): number => geo.h - y;
  for (const op of ops) {
    if (op.op === 'text') {
      let x = px(op.x);
      const y = py(op.y);
      const color = INKS[op.ink];
      for (const piece of op.pieces) {
        if (piece.kind === 'rect') {
          // §8.4's visible replacement: a drawn rectangle, never a notdef box
          const side = RECT_SIDE(op.size);
          page.drawRectangle({ x, y: y - side * 0.1, width: side, height: side, borderColor: color, borderWidth: 0.5 });
          x += side + 1;
          continue;
        }
        const font = piece.kind === 'noto' ? fonts.noto : piece.role === 'semibold' ? fonts.semibold : fonts.regular;
        if (!font) continue; // unreachable: the plan embeds the CJK face exactly when a noto run exists
        if (op.tracking !== undefined) {
          // §3.2's heading tracking: draw per character, advancing by the glyph width + tracking
          for (const ch of piece.text) {
            page.drawText(ch, { x, y, size: op.size, font, color });
            x += font.widthOfTextAtSize(ch, op.size) + op.tracking;
          }
        } else {
          page.drawText(piece.text, { x, y, size: op.size, font, color });
          x += font.widthOfTextAtSize(piece.text, op.size);
        }
      }
    } else if (op.op === 'rect') {
      const opts =
        op.fill === true
          ? { color: INKS[op.ink] }
          : { borderColor: INKS[op.ink], borderWidth: op.strokeWidth };
      page.drawRectangle({ x: px(op.x), y: py(op.y + op.h), width: op.w, height: op.h, ...opts });
    } else if (op.op === 'circle') {
      const cx = px(op.cx);
      const cy = py(op.cy);
      const r = op.d / 2;
      if (op.fill === true && op.half === true) {
        // §3.3 half proficiency: the left half of the disc, filled (drawn geometry, no glyph). The svg
        // path runs in pdf-lib's flipped svg space, so sweep 1 selects the left semicircle on the page.
        page.drawSvgPath(`M 0 ${r} A ${r} ${r} 0 0 1 0 ${-r} L 0 ${r} Z`, { x: cx, y: cy, color: INKS.k });
      } else if (op.fill === true) {
        page.drawCircle({ x: cx, y: cy, size: r, color: INKS[op.ink] });
      } else {
        page.drawCircle({ x: cx, y: cy, size: r, borderColor: INKS[op.ink], borderWidth: op.strokeWidth });
      }
    } else if (op.op === 'line') {
      // §16.5 (release 1.6.1): the optional dash array maps to pdf-lib's dashArray; absence = solid, byte-identical
      page.drawLine({
        start: { x: px(op.x1), y: py(op.y1) },
        end: { x: px(op.x2), y: py(op.y2) },
        thickness: op.strokeWidth,
        color: INKS[op.ink],
        ...(op.dash ? { dashArray: op.dash } : {}),
      });
    } else {
      // §3.3's overflow / by-hand marker: a 4 pt triangle on the text baseline, pointing right
      const s = op.size;
      page.drawSvgPath(`M 0 0 L ${s} ${s / 2} L 0 ${s} Z`, {
        x: px(op.x),
        y: py(op.y),
        ...(op.fill ? { color: INKS.k } : { borderColor: INKS.k, borderWidth: 0.75 }),
      });
    }
  }
}
