/**
 * The drawing model and page geometry of the sheet PDF (docs/design/character-sheet-pdf.md §2–§3, as
 * amended by §16 for release 1.6.1): a layout pass (plan.ts) produces pure draw-op data in
 * page-absolute coordinates — x from the page left edge, y top-down from the page top edge (§16.3:
 * `pdfX = x`, `pdfY = pageHeight − y`, rectangles at `pageHeight − y − h`; this supersedes §2.2's
 * content-box-relative system) — and the render pass (draw.ts) executes the ops on pdf-lib pages. Ops
 * never touch pdf-lib, so the layout is testable and deterministic — and the fonts the plan needs are
 * known before anything is embedded.
 */
import type { BodyRole, GlyphKind } from './fonts';
import type { Piece } from './text';

/**
 * §2.5/§16.1 ink tokens (release 1.6.1 addendum, §16.5): K and G50 carried from 1.6.0; `zebra` (0.94 grey)
 * for zebra row fills only, never text; `paper` (white) for knocked-out text on K fills only, never lines,
 * borders or fills on white paper. G25 was dropped amendment-wide (§16.1); the token is removed now that
 * the §16.7 page-2/3 re-sign pinned the slot-table separator ink to G50 (zero usages remain).
 */
export type Ink = 'k' | 'g50' | 'zebra' | 'paper';

/** One run of text at a baseline. `tracking` (pt) is the §16.3 idiom tracking. */
export interface TextOp {
  op: 'text';
  x: number;
  /** The baseline, in page-absolute coordinates (y top-down from the page top edge, §16.3). */
  y: number;
  size: number;
  pieces: Piece[];
  ink: Ink;
  tracking?: number;
}

/** A rectangle. Coordinates are the top-left in page-absolute space (y down, §16.3); borders are centred on the edge. */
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

/** A circle (markers, death saves, slot circles). (cx, cy) is the centre, page-absolute; `d` the diameter. */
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

/** §3.3's overflow marker triangle (a drawn shape, never a glyph): `y` is the baseline it sits on, page-absolute. */
export interface TriangleOp {
  op: 'triangle';
  x: number;
  y: number;
  size: number;
  fill: boolean;
}

export type Op = TextOp | RectOp | CircleOp | LineOp | TriangleOp;

/** Thin rule / plate side / table separator: 0.5 pt G50 (§16.4; supersedes §2.5's fill-in hairline role). */
export const hairline = (x1: number, y1: number, x2: number, y2: number): LineOp => ({
  op: 'line', x1, y1, x2, y2, ink: 'g50', strokeWidth: 0.5,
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

/** §3.3 markers (retained by §16.6). */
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

// ---- page geometry (§2.1 page boxes/heights/T/F invariant; §16.3 margins and content width) ----

export type PaperSize = 'a4' | 'letter';

export interface Geometry {
  kind: PaperSize;
  /** Page box. */
  w: number;
  h: number;
  /** Content margin: 36 pt left, right and top on BOTH sizes (§16.3 supersedes §2.1's 37.64/46). */
  margin: number;
  /** Content width CW = pageWidth − 72 (§16.3, supersedes D1's fixed 520): 523.28 on A4, 540 on US Letter. */
  contentW: number;
  /** Content height: h − 36 − 34 (771.89 on A4, 722 on Letter; §2.1 invariant). */
  contentH: number;
  topMargin: number;
  footerBand: number;
}

export const TOP_MARGIN = 36;
export const FOOTER_BAND = 34;
export const MARGIN = 36;

export function geometry(kind: PaperSize): Geometry {
  const w = kind === 'a4' ? 595.28 : 612;
  const h = kind === 'a4' ? 841.89 : 792;
  return {
    kind,
    w,
    h,
    margin: MARGIN,
    contentW: w - 2 * MARGIN,
    contentH: h - TOP_MARGIN - FOOTER_BAND,
    topMargin: TOP_MARGIN,
    footerBand: FOOTER_BAND,
  };
}

// ---- the §16.3 idiom type scale (supersedes §3.2's display sizes) and the re-mapped §7.1/§7.2 floors ----

export const TYPE = {
  /** Masthead name: 17 pt semibold white, §7.2 ladder floor 10 in 1 pt steps (§16.3/§16.4). */
  mastheadName: { base: 17, floor: 10, step: 1 },
  /** Masthead right-block title: 7 pt semibold white tracked 0.8 (§16.3). */
  mastheadTitle: { size: 7, tracking: 0.8 },
  /** Masthead class/level: 8.5 pt white, §7.2 floor 8 (§16.3/§16.4). */
  mastheadClass: { base: 8.5, floor: 8, step: 0.5 },
  /** Section headers: 7.5 pt semibold K, tracked 0.6 (§16.3). */
  sectionHeader: { size: 7.5, tracking: 0.6 },
  /** Sub-headers and all box/field/plate labels: 7 pt semibold caps, tracked 0.4 (§16.3). */
  label: { size: 7, tracking: 0.4, leading: 8 },
  /** Small print — snapshot note, marker legend, exhaustion numerals, tick note: 6.5 pt, the smallest text on any page (§16.3). */
  small: { size: 6.5, leading: 8 },
  /** Attack-table and spell-group header labels: 6.5 pt semibold white tracked 0.5 (§16.4/§16.7). */
  attackHead: { size: 6.5, tracking: 0.5 },
  /** Row names (saves, skills, passives): 8 pt K (§16.3). */
  rowName: 8,
  /** Row totals: 8 pt semibold K (§16.3). */
  rowTotal: 8,
  /** Identity values: 8.5 pt K, §7.2 floor 8 (§16.3). */
  identityValue: { base: 8.5, floor: 8, step: 0.5 },
  /** Ability scores: 15 pt semibold K (§16.3). */
  abilityScore: 15,
  /** Modifier tab / inverted value tab text: 7.5 pt semibold white (§16.3/§16.4). */
  abilityMod: 7.5,
  /** Combat plate values: 12.5 pt semibold K (§16.3). */
  combatValue: 12.5,
  /** Attack cells: 8 pt K (bonus/DC cell semibold), §7.1 floor re-mapped to 7 (§16.3). */
  attackCell: { base: 8, floor: 7, step: 0.5 },
  /** Equipment items and the coins line: 8 pt K (§16.3). */
  equipment: 8,
  /** Feature row "Lv N" tag: 7.5 pt semibold K (§16.3). */
  featureTag: 7.5,
  /** Feature row name: 8.5 pt K (§16.3). */
  featureName: 8.5,
  /** Proficiencies & languages lines: 8.5 pt K, §7.1 floor 7 (§16.3/§16.4). */
  plLine: { base: 8.5, floor: 7, step: 0.5 },
  /** Body/free text (pages 2–3 and continuation): 8.5 pt base, §7.1 floor re-mapped to 7 (§16.3/§16.7). */
  body: { base: 8.5, floor: 7, step: 0.5, leading: 11 },
  /** List rows (continuation): 8.5 pt base, floor 7 (§16.3/§7.1 re-map). */
  listRow: { base: 8.5, floor: 7, step: 0.5, leading: 11 },
  /** Hit-dice pool: combat-value base 12.5, §7.1 floor re-mapped to 7 (§16.3). */
  hitDice: { base: 12.5, floor: 7, step: 0.5 },
  /** Footer attribution and page label: 6.5 pt (§9 invariant, §16.4). */
  footer: 6.5,
} as const;

/** §3.2 caps helper: every fixed label is stored upper-cased already; payload strings print as given. */
export const caps = (s: string): string => s.toUpperCase();

/** Semibold pieces of a fixed label (labels are body-font-covered by the glyph gate). */
export function labelPieces(label: string, role: BodyRole = 'semibold'): Piece[] {
  return [{ text: label, kind: 'ss3' as GlyphKind, role }];
}
