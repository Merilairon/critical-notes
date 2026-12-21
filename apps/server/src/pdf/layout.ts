/**
 * The drawing model and page geometry of the sheet PDF (docs/design/character-sheet-pdf.md §2–§3): a
 * layout pass (plan.ts) produces pure draw-op data in content-box coordinates (origin at the content
 * top-left, y down; `pdfX = margin + x`, `pdfY = pageHeight − 36 − y`, §2.2), and the render pass
 * (draw.ts) executes the ops on pdf-lib pages. Ops never touch pdf-lib, so the layout is testable and
 * deterministic — and the fonts the plan needs are known before anything is embedded.
 */
import type { BodyRole, GlyphKind } from './fonts';
import type { Piece } from './text';

/**
 * §2.5/§16.1 ink tokens. Release 1.6.1 addendum (§16.5): `zebra` (0.94 grey) for zebra row fills only,
 * never text; `paper` (white) for knocked-out text on K fills only, never lines/borders/fills on white
 * paper. `g25` is deprecated — §16.1 dropped G25 amendment-wide; the token stays until the S2 page-2/3
 * coordinate re-sign pins the slot-table separator ink (addendum review nit), then it is removed.
 */
export type Ink = 'k' | 'g50' | 'g25' | 'zebra' | 'paper';

/** One run of text at a baseline. `tracking` (pt) is §3.2's heading tracking. */
export interface TextOp {
  op: 'text';
  x: number;
  /** The baseline, in content coordinates (y down). */
  y: number;
  size: number;
  pieces: Piece[];
  ink: Ink;
  tracking?: number;
}

/** A rectangle. Coordinates are the top-left in content space (y down); borders are centred on the edge. */
export interface RectOp {
  op: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  ink: Ink;
  strokeWidth: number;
  /** Fill instead of stroke. */
  fill: boolean;
}

/** A circle (markers, death saves, slot circles). (cx, cy) is the centre; `d` the diameter. */
export interface CircleOp {
  op: 'circle';
  cx: number;
  cy: number;
  d: number;
  ink: Ink;
  strokeWidth: number;
  fill: boolean;
  /** §3.3 half proficiency: fill the left half of the circle instead of the whole disc. */
  half?: boolean;
  /** §3.3 expertise: draw a ring (outline) instead of a filled/outline disc. */
  ring?: boolean;
}

/** A hairline. `dash` is the §16.5 dotted primitive (release 1.6.1): a dash array in pt, e.g. [1, 2]; absent = solid. */
export interface LineOp {
  op: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ink: Ink;
  strokeWidth: number;
  /** §16.5: optional dash array in pt; absence reproduces the 1.6.0 solid line byte-for-byte. */
  dash?: number[];
}

/** §3.3's overflow marker triangle (a drawn shape, never a glyph): `y` is the baseline it sits on. */
export interface TriangleOp {
  op: 'triangle';
  x: number;
  y: number;
  size: number;
  fill: boolean;
}

export type Op = TextOp | RectOp | CircleOp | LineOp | TriangleOp;

/** Box border: 0.75 pt black, centred on the edge (§2.2, D3). */
export const boxBorder = (x: number, y: number, w: number, h: number): RectOp => ({
  op: 'rect', x, y, w, h, ink: 'k', strokeWidth: 0.75, fill: false,
});

/** Fill-in hairline: 0.5 pt G50 (§2.5). */
export const hairline = (x1: number, y1: number, x2: number, y2: number): LineOp => ({
  op: 'line', x1, y1, x2, y2, ink: 'g50', strokeWidth: 0.5,
});

/** Table separator: 0.5 pt G25 (§2.5). */
export const separator = (x1: number, y1: number, x2: number, y2: number): LineOp => ({
  op: 'line', x1, y1, x2, y2, ink: 'g25', strokeWidth: 0.5,
});

/** §16.5 (release 1.6.1): dotted write-in baseline — 0.7 pt K, dash [1, 2]. */
export const dottedBaseline = (x1: number, y1: number, x2: number, y2: number): LineOp => ({
  op: 'line', x1, y1, x2, y2, ink: 'k', strokeWidth: 0.7, dash: [1, 2],
});

/** §16.5 (release 1.6.1): dotted row leader — 0.5 pt G50, dash [1, 2]. */
export const dottedLeader = (x1: number, y1: number, x2: number, y2: number): LineOp => ({
  op: 'line', x1, y1, x2, y2, ink: 'g50', strokeWidth: 0.5, dash: [1, 2],
});

export const text = (x: number, y: number, size: number, pieces: Piece[], ink: Ink = 'k', tracking?: number): TextOp => ({
  op: 'text', x, y, size, pieces, ink, ...(tracking !== undefined ? { tracking } : {}),
});

/** §3.3 markers. */
export const markerProficient = (cx: number, cy: number): CircleOp => ({ op: 'circle', cx, cy, d: 4, ink: 'k', strokeWidth: 0, fill: true });
export const markerExpertise = (cx: number, cy: number): CircleOp[] => [
  { op: 'circle', cx, cy, d: 6.5, ink: 'k', strokeWidth: 0.75, fill: false, ring: true },
  { op: 'circle', cx, cy, d: 3.5, ink: 'k', strokeWidth: 0, fill: true },
];
export const markerHalf = (cx: number, cy: number): CircleOp[] => [
  { op: 'circle', cx, cy, d: 5, ink: 'k', strokeWidth: 0.75, fill: false },
  { op: 'circle', cx, cy, d: 5, ink: 'k', strokeWidth: 0, fill: true, half: true },
];
export const emptyShape = (cx: number, cy: number, d: number, square: boolean): CircleOp | RectOp =>
  square
    ? { op: 'rect', x: cx - d / 2, y: cy - d / 2, w: d, h: d, ink: 'k', strokeWidth: 0.75, fill: false }
    : { op: 'circle', cx, cy, d, ink: 'k', strokeWidth: 0.75, fill: false };

// ---- page geometry (§2) ----

export type PaperSize = 'a4' | 'letter';

export interface Geometry {
  kind: PaperSize;
  /** Page box. */
  w: number;
  h: number;
  margin: number;
  /** Content width (520 on both, D1). */
  contentW: number;
  /** Content height: 722 on Letter (the binding envelope), 771.89 on A4. */
  contentH: number;
  /** The A4 flex-gap extra per inter-row gap count (§2.4). */
  flex(n: number): number;
  topMargin: number;
  footerBand: number;
}

export const TOP_MARGIN = 36;
export const FOOTER_BAND = 34;
export const CONTENT_W = 520;
const A4_EXTRA = 49.89;

export function geometry(kind: PaperSize): Geometry {
  const h = kind === 'a4' ? 841.89 : 792;
  const contentH = h - TOP_MARGIN - FOOTER_BAND;
  return {
    kind,
    w: kind === 'a4' ? 595.28 : 612,
    h,
    margin: kind === 'a4' ? 37.64 : 46,
    contentW: CONTENT_W,
    contentH,
    topMargin: TOP_MARGIN,
    footerBand: FOOTER_BAND,
    flex: (n) => (kind === 'a4' ? 8 + A4_EXTRA / n : 8),
  };
}

/** Row tops for a stack of row heights with `gap` between them (§2.4). */
export function rowTops(heights: number[], gap: number): number[] {
  const tops: number[] = [];
  let y = 0;
  for (const h of heights) {
    tops.push(y);
    y += h + gap;
  }
  return tops;
}

// ---- the type scale (§3.2) and the §7.1 floors ----

export const TYPE = {
  /** Character name: 20, shrink in 1 pt steps, floor 10 (§7.2). */
  name: { base: 20, floor: 10, step: 1, leading: 22 },
  bigValue: 20,
  abilityMod: 13,
  classValue: { base: 10, floor: 8, step: 0.5 },
  slotTotal: 12,
  rowTotal: 10,
  /** Section and box headings: Semibold caps, +0.4 pt tracking, 10/12. */
  heading: { size: 10, leading: 12, tracking: 0.4 },
  spellLevelHeading: { size: 9.5, leading: 14 },
  /** Body and free text: 9.5, floor 7, leading 12. */
  body: { base: 9.5, floor: 7, step: 0.5, leading: 12 },
  /** List rows: 9.5, floor 7, leading 11 (names-only continuation rows). */
  listRow: { base: 9.5, floor: 7, step: 0.5, leading: 11 },
  /** Attack rows: 9 with §7.1's ladder floor 9 (§3.2 lists floor 7 for the type; the ladder section governs fitting). */
  attackRow: { base: 9, floor: 9, step: 0.5, rowH: 18 },
  rowName: 8.5,
  columnHead: 8,
  boxLabel: { size: 7, leading: 8 },
  small: { size: 6.5, leading: 8 },
  hitDice: { base: 13, floor: 9, step: 0.5 },
} as const;

/** §3.2 caps helper: every fixed label is stored upper-cased already; payload strings print as given. */
export const caps = (s: string): string => s.toUpperCase();

/** Semibold pieces of a fixed label (labels are body-font-covered by the glyph gate). */
export function labelPieces(label: string, role: BodyRole = 'semibold'): Piece[] {
  return [{ text: label, kind: 'ss3' as GlyphKind, role }];
}
