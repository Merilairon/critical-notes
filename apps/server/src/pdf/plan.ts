/**
 * The layout pass (docs/design/character-sheet-pdf.md §4–§7, §11, as amended by §16 for release
 * 1.6.1 — the signed "masthead-and-rule" point grid): a pure function of the sheet view that fits
 * every region (the §7.1 ladder re-mapped to the §16.3 idiom type scale), queues what does not fit,
 * paginates the continuation pages in the fixed section order (§7.3), applies the `pages` selection
 * with server-side clamping (C0.5 §8), and only then numbers every page ("p N of M", §9) and resolves
 * the overflow markers ("continued on page N").
 *
 * Coordinates are page-absolute (§16.3, superseding §2.2): x from the page left edge, y top-down from
 * the page top edge; the render pass converts with pdfY = pageHeight − y. All horizontal extents
 * derive from CW = pageWidth − 72; the vertical rhythm is identical on both paper sizes (US Letter
 * binding: content ends ≤ 758 = 792 − 34; A4 carries its extra as bottom whitespace above the footer
 * band — this supersedes §2.4's flex gaps). Page 1 emits the §16.4 point grid exactly; pages 2–3 and
 * the continuation pages apply the §16.7 inventories with coordinates derived by the §16.3 rules
 * (listed in the S2 report for the legal re-sign). Capacities and the content contract are unchanged
 * (§16.8); behaviours §16 does not re-specify carry (§16.8 carry rule).
 *
 * The output is draw-op data (layout.ts) — no pdf-lib object exists yet, so the plan is cheap to build
 * and byte-deterministic; the render pass (render.ts) executes it unchanged. Ops are pure data in
 * array order: fills are emitted before their knocked-out text.
 */
import type { Geometry, Ink, Op, PaperSize } from './layout';
import {
  TYPE,
  caps,
  dottedBaseline,
  dottedLeader,
  emptyShape,
  geometry,
  hairline,
  labelPieces,
  markerExpertise,
  markerHalf,
  markerProficient,
  text,
} from './layout';
import {
  ATTACK_COLUMNS,
  BACKGROUND_ABILITIES,
  BY_HAND,
  CASTING_FIELDS,
  CONTINUED_HEADER,
  CONTINUED_ON,
  FOOTER_ATTRIBUTION,
  FULL_NAME_HEADING,
  IDENTITY_LABELS,
  IDIOM_LABELS,
  LEVEL_TAG,
  PAGE1_LABELS,
  PAGE2_LABELS,
  PAGE3_LABELS,
  PERSONALITY_BLOCKS,
  SECTION_CONTINUED,
  SECTION_TITLES,
  SHEET_PAGE_LABEL,
  SLOT_LEVELS,
  TRACKING_NOTE,
} from './labels';
import type { BodyRole } from './fonts';
import type { Piece } from './text';
import { classify, fitOneLine, fitProse, textWidth, wrapPieces, wrapText } from './text';
import type { PdfView, ViewAttack, ViewCastingClass, ViewSpell, ViewSpellList } from './view';
import { ABILITY_NAMES, PASSIVE_NAMES, PASSIVE_ROWS, SAVE_NAMES, SAVE_ROWS, SKILL_NAMES, SKILL_ROWS, SKILLS_BY_ABILITY } from './view';

/** §16.3: the content margin, page-absolute (36 pt left on both paper sizes). */
const X0 = 36;
/** §16.3: the US Letter binding envelope — content ends ≤ 758 = 792 − 34; one identical rhythm on both sizes. */
const CONTENT_BOTTOM = 758;
/** Continuation body top, page-absolute: below the masthead double rule (y 80/84). */
const CONT_BODY_TOP = 92;
/** §16.3 content-section gap. */
const CONT_GAP = 8;
/** §16.4 section-header idiom height: content starts at header y + 17. */
const HEAD_H = 17;

/** The error the export route answers with 400: a `pages` selection that clamps to nothing (C0.5 §8). */
export class PdfPagesRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfPagesRangeError';
  }
}

export interface PlanOptions {
  size: PaperSize;
  /** 'all' (the default) or content-page ranges: '1', '1-2', '3', comma-separated (C0.5 §8). */
  pages: 'all' | string;
  /** D12: descriptions print ON by default; 'off' is the names-only opt-out (§7.5). */
  descriptions: 'on' | 'off';
}

export interface PlanPage {
  contentNo: 1 | 2 | 3;
  kind: 'content' | 'continuation';
  /** 1-based page number within the export and the export's page count (the footer's N and M, §9). */
  label: number;
  ops: Op[];
}

export interface PlanResult {
  pages: PlanPage[];
  /** The §8 render log: every code point no shipped font covers (drawn as a placeholder rectangle). */
  warnings: string[];
  /** True when any run needs the CJK fallback face (the render pass embeds it only then, §3.1). */
  needsNoto: boolean;
}

// ---- the continuation flow model (§7.3) ----

type SectionId =
  | 'fullValues' | 'features' | 'attacks' | 'proficiencies' | 'equipment'
  | 'background' | 'personality' | 'appearance' | 'allies' | 'extraFeatures'
  | 'speciesTraits' | 'weaponMastery' | 'castingStats' | 'spellList';

interface FlowRun {
  pieces: Piece[];
  size: number;
  ink?: Ink;
  tracking?: number;
}

interface FlowLine {
  indent: number;
  leading: number;
  runs: FlowRun[];
  /** Optional run right-aligned to the current column's right edge on the same row (spell level-group headings). */
  right?: { pieces: Piece[]; size: number; ink?: Ink };
}

type FlowUnit =
  | { kind: 'heading'; line: FlowLine } // §7.3 section heading: repeats on every continuation page
  | { kind: 'blockHeading'; line: FlowLine } // sub-heading (spell class block, personality label)
  | { kind: 'prose'; lines: FlowLine[]; keepNext?: boolean } // full width, splits at line level
  | { kind: 'list'; lines: FlowLine[]; atomic?: boolean; keepNext?: boolean } // the two §16.7 columns
  | { kind: 'spacer'; h: number };

interface ContSection {
  id: SectionId;
  units: FlowUnit[];
}

/** One content page's fitting result: box ops, overflow sections, §7.2 full-values entries, marker slots. */
interface ContentPlan {
  ops: Op[];
  sections: ContSection[];
  fullValues: { label: string; value: string }[];
  markers: { section: SectionId; x: number; y: number }[];
}

// ---- the §8 render log ----

class RenderLog {
  private readonly rects = new Map<number, Set<string>>();

  /** Record uncovered code points and hand back the classified pieces (§8: never a silent drop). */
  pieces(value: string, role: BodyRole, field: string): Piece[] {
    const parts = classify(value, role);
    for (const p of parts) {
      if (p.kind === 'rect') {
        const cp = p.text.codePointAt(0)!;
        const contexts = this.rects.get(cp) ?? new Set<string>();
        contexts.add(field);
        this.rects.set(cp, contexts);
      }
    }
    return parts;
  }

  warnings(): string[] {
    const out: string[] = [];
    for (const [cp, contexts] of this.rects) {
      const hex = cp.toString(16).toUpperCase().padStart(4, '0');
      out.push(
        `Character U+${hex} (“${String.fromCodePoint(cp)}”) in ${[...contexts].join(', ')} is not covered by the embedded fonts; ` +
          'it prints as a placeholder rectangle.',
      );
    }
    return out;
  }
}

// ---- small helpers ----

/** Per-size page context: every §16.3 horizontal derivation reads from CW and the content right edge. */
interface PageCtx {
  geo: Geometry;
  /** Content width CW = pageWidth − 72 (§16.3). */
  cw: number;
  /** Content right edge, page-absolute x (36 + CW = pageWidth − 36). */
  right: number;
  log: RenderLog;
}

const ctxOf = (size: PaperSize, log: RenderLog): PageCtx => {
  const geo = geometry(size);
  return { geo, cw: geo.contentW, right: geo.w - X0, log };
};

/** The §16.7 continuation column width derived from CW (two list columns, gap 16). */
const colWOf = (ctx: PageCtx): number => (ctx.cw - 16) / 2;

const fmtSigned = (n: number | null): string => (n === null ? '' : n >= 0 ? `+${n}` : `${n}`);

const piecesText = (pieces: Piece[]): string => pieces.map((p) => p.text).join('');

/** Code-point count of a pieces stream (draw.ts advances tracking per code point). */
const charCount = (pieces: Piece[]): number => pieces.reduce((n, p) => n + [...p.text].length, 0);

/**
 * The measured width of a TRACKED run: textWidth does not include TextOp.tracking, so right-aligned
 * and centred tracked labels add tracking × (characterCount − 1).
 */
const trackedWidth = (pieces: Piece[], size: number, tracking: number): number =>
  textWidth(pieces, size) + tracking * (charCount(pieces) - 1);

/** A heavy K rule (the masthead double rule, the section-header heavy rule, plate heavy edges). */
const kRule = (x1: number, y: number, x2: number, strokeWidth: number): Op => ({
  op: 'line', x1, y1: y, x2, y2: y, ink: 'k', strokeWidth,
});

/** A filled rectangle (masthead band, inverted header rows, modifier/value tabs, zebra rows). */
const fillRect = (x: number, y: number, w: number, h: number, ink: Ink): Op => ({
  op: 'rect', x, y, w, h, ink, strokeWidth: 0, fill: true,
});

/** A stroked rectangle (combat-plate borders, the passive strip, the slot-table frame). */
const strokeRect = (x: number, y: number, w: number, h: number, ink: Ink, strokeWidth: number): Op => ({
  op: 'rect', x, y, w, h, ink, strokeWidth, fill: false,
});

const run = (pieces: Piece[], size: number, ink?: Ink, tracking?: number): FlowRun => ({
  pieces, size, ...(ink ? { ink } : {}), ...(tracking !== undefined ? { tracking } : {}),
});
const flowLine = (runs: FlowRun[], leading: number, indent = 0): FlowLine => ({ runs, leading, indent });

/** A §7.3 continuation section heading in the §16.4 header idiom (the writer emits label + rules). */
const headingLine = (title: string): FlowLine =>
  flowLine([run(labelPieces(SECTION_CONTINUED(title).toUpperCase()), TYPE.sectionHeader.size, 'k', TYPE.sectionHeader.tracking)], HEAD_H);

/**
 * §16.4 section-header idiom: label baseline y + 8 (7.5 pt semibold K tracked 0.6); heavy 1.2 pt K
 * rule at y + 5.5 from label end + 8 to the zone right; thin 0.5 pt G50 rule at y + 11 across the
 * zone; content starts y + 17. `rightNote` (the SL-1 combined-pool note) rides the label baseline
 * right-aligned and shortens the heavy rule so rule and note never collide.
 */
function sectionHeader(ops: Op[], x: number, y: number, w: number, label: string, rightNote?: string): void {
  const size = TYPE.sectionHeader.size;
  const tracking = TYPE.sectionHeader.tracking;
  const pieces = labelPieces(label);
  ops.push(text(x, y + 8, size, pieces, 'k', tracking));
  const labelW = trackedWidth(pieces, size, tracking);
  let ruleEnd = x + w;
  if (rightNote !== undefined) {
    const notePieces = labelPieces(rightNote, 'regular');
    const noteW = textWidth(notePieces, TYPE.small.size);
    ops.push(text(x + w - noteW, y + 8, TYPE.small.size, notePieces, 'g50'));
    ruleEnd = x + w - noteW - 8;
  }
  if (ruleEnd > x + labelW + 8) ops.push(kRule(x + labelW + 8, y + 5.5, ruleEnd, 1.2));
  ops.push(hairline(x, y + 11, x + w, y + 11));
}

/** §16.4 sub-header variant (zones within a section): label baseline y + 6 (7 pt semibold G50 tracked 0.4); 0.5 pt G50 rule at y + 9; rows start y + 13. */
function subHeader(ops: Op[], x: number, y: number, w: number, label: string): void {
  ops.push(text(x, y + 6, TYPE.label.size, labelPieces(label), 'g50', TYPE.label.tracking));
  ops.push(hairline(x, y + 9, x + w, y + 9));
}

/**
 * A centred plate label (combat plates, §16.4): 7 pt semibold G50 tracked 0.4, first baseline at
 * `firstBaseline`, wrapping to at most two lines within the plate by pure text fitting (leading 8).
 */
function plateLabel(ops: Op[], centreX: number, w: number, firstBaseline: number, label: string): void {
  const size = TYPE.label.size;
  const tracking = TYPE.label.tracking;
  const maxW = w - 8;
  const one = labelPieces(label);
  const oneW = trackedWidth(one, size, tracking);
  if (oneW <= maxW) {
    ops.push(text(centreX - oneW / 2, firstBaseline, size, one, 'g50', tracking));
    return;
  }
  const words = label.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (current === '' || trackedWidth(labelPieces(candidate), size, tracking) <= maxW) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  lines.slice(0, 2).forEach((line, i) => {
    const pieces = labelPieces(line);
    const lw = trackedWidth(pieces, size, tracking);
    ops.push(text(centreX - lw / 2, firstBaseline + i * TYPE.label.leading, size, pieces, 'g50', tracking));
  });
}

function proficiencyMarker(ops: Op[], cx: number, cy: number, p: 'none' | 'half' | 'proficient' | 'expertise'): void {
  if (p === 'proficient') ops.push(markerProficient(cx, cy));
  else if (p === 'expertise') ops.push(...markerExpertise(cx, cy));
  else if (p === 'half') ops.push(...markerHalf(cx, cy));
}

/** The §3.3 overflow marker: a 4 pt filled vector triangle + "continued on page N" (6.5 pt). */
function overflowMarker(x: number, y: number, page: number): Op[] {
  return [
    { op: 'triangle', x, y, size: 4, fill: true },
    text(x + 7, y, TYPE.small.size, [{ text: CONTINUED_ON(page), kind: 'ss3', role: 'regular' }]),
  ];
}

/** §7.2's ladder applied to a value; `field` feeds the §8 render log. */
function fitted(value: string, width: number, type: { base: number; floor: number; step: number }, log: RenderLog, field: string, role: BodyRole = 'regular') {
  log.pieces(value, role, field); // record uncovered code points even when the fit truncates them
  return fitOneLine(value, width, { ...type, role });
}

// ---- the masthead band (§16.4; pages 1–3 and, with the §7.3 wording, continuation pages) ----

/**
 * §7.2's name ladder re-mapped to the masthead (§16.4): 17 pt one line → shrink in 1 pt steps to the
 * 10 pt floor → wrap to at most 2 lines at the floor (baselines 55/67) → truncate "…" (defensive
 * branch retained; the full name prints in the §7.2 full-values block).
 */
function fitMastheadName(value: string, width: number, log: RenderLog): { lines: { pieces: Piece[]; size: number }[]; truncated: boolean } {
  if (value === '') return { lines: [], truncated: false };
  log.pieces(value, 'semibold', 'character name');
  for (let size = TYPE.mastheadName.base; size >= TYPE.mastheadName.floor; size -= TYPE.mastheadName.step) {
    const pieces = classify(value, 'semibold');
    if (textWidth(pieces, size) <= width) return { lines: [{ pieces, size }], truncated: false };
  }
  const wrapped = wrapText(value, width, TYPE.mastheadName.floor, 'semibold', 2);
  if (wrapped.rest.length === 0) {
    return { lines: wrapped.lines.map((l) => ({ pieces: l.pieces, size: TYPE.mastheadName.floor })), truncated: false };
  }
  const lines = wrapped.lines.slice(0, 2).map((l) => ({ pieces: l.pieces, size: TYPE.mastheadName.floor }));
  const last = lines[lines.length - 1]!;
  const fit = fitOneLine(piecesText(last.pieces), width, { base: TYPE.mastheadName.floor, floor: TYPE.mastheadName.floor, step: 1, role: 'semibold' });
  lines[lines.length - 1] = { pieces: fit.pieces, size: TYPE.mastheadName.floor };
  return { lines, truncated: true };
}

/**
 * §16.4 masthead band: full-width inverted K band (x 36, y 36, w CW, h 40); the character name knocked
 * out white at x 48 (name area x 48 → 36 + CW × 0.58, baseline 63, two-line floor 55/67); the right
 * block right-aligned at right − 12 ("CHARACTER SHEET" baseline 52, class/level baseline 66); the
 * heavy + thin double rule beneath (y 80 / 84). `collect` gates the §7.2 full-values entries
 * (collected from page 1 only, so pages 2–3 never duplicate them).
 */
function masthead(ctx: PageCtx, view: PdfView, collect: boolean): { ops: Op[]; fullValues: { label: string; value: string }[] } {
  const { cw, right, log } = ctx;
  const ops: Op[] = [];
  const fullValues: { label: string; value: string }[] = [];
  ops.push(fillRect(X0, 36, cw, 40, 'k'));
  const nameX = 48;
  const nameRight = X0 + cw * 0.58;
  const name = fitMastheadName(view.name, nameRight - nameX, log);
  if (name.truncated && collect) fullValues.push({ label: FULL_NAME_HEADING, value: view.name });
  name.lines.forEach((l, i) => {
    ops.push(text(nameX, name.lines.length === 1 ? 63 : 55 + i * 12, l.size, l.pieces, 'paper'));
  });
  const rightX = right - 12;
  const titlePieces = labelPieces(IDIOM_LABELS.characterSheet);
  ops.push(text(rightX - trackedWidth(titlePieces, TYPE.mastheadTitle.size, TYPE.mastheadTitle.tracking), 52, TYPE.mastheadTitle.size, titlePieces, 'paper', TYPE.mastheadTitle.tracking));
  if (view.classLine !== '') {
    const fit = fitted(view.classLine, rightX - nameRight, TYPE.mastheadClass, log, 'classes & level');
    if (fit.truncated && collect) fullValues.push({ label: IDENTITY_LABELS.classes, value: view.classLine });
    ops.push(text(rightX - textWidth(fit.pieces, fit.size), 66, fit.size, fit.pieces, 'paper'));
  }
  ops.push(kRule(X0, 80, right, 1.5));
  ops.push(hairline(X0, 84, right, 84));
  return { ops, fullValues };
}

/** §16.7 continuation masthead: "CONTINUED — {name}" knocked out white at the left, "sheet page N of M" in the right block. */
function continuationMasthead(ctx: PageCtx, view: PdfView, label: number, total: number): Op[] {
  const { cw, right, log } = ctx;
  const ops: Op[] = [];
  ops.push(fillRect(X0, 36, cw, 40, 'k'));
  const nameX = 48;
  const nameRight = X0 + cw * 0.58;
  const left = log.pieces(CONTINUED_HEADER(view.name), 'semibold', 'character name');
  const leftFit = fitOneLine(piecesText(left), nameRight - nameX, { base: TYPE.body.base, floor: TYPE.body.floor, step: TYPE.body.step, role: 'semibold' });
  ops.push(text(nameX, 63, leftFit.size, leftFit.pieces, 'paper'));
  const rightX = right - 12;
  const titlePieces = labelPieces(IDIOM_LABELS.characterSheet);
  ops.push(text(rightX - trackedWidth(titlePieces, TYPE.mastheadTitle.size, TYPE.mastheadTitle.tracking), 52, TYPE.mastheadTitle.size, titlePieces, 'paper', TYPE.mastheadTitle.tracking));
  const rightPieces = log.pieces(SHEET_PAGE_LABEL(label, total), 'regular', 'sheet page label');
  const rightFit = fitOneLine(piecesText(rightPieces), rightX - nameRight, { ...TYPE.mastheadClass, role: 'regular' });
  ops.push(text(rightX - textWidth(rightFit.pieces, rightFit.size), 66, rightFit.size, rightFit.pieces, 'paper'));
  ops.push(kRule(X0, 80, right, 1.5));
  ops.push(hairline(X0, 84, right, 84));
  return ops;
}

// ---- page 1 (§16.4 point grid, emitted exactly) ----

/** §16.4 identity line (y 92–113): four label-over-value pairs (ID-3…ID-6), pair w = (CW − 3×10)/4, gap 10, from x 36. */
function identityLine(ctx: PageCtx, view: PdfView, ops: Op[], fullValues: { label: string; value: string }[]): void {
  const { cw, log } = ctx;
  const pairW = (cw - 3 * 10) / 4;
  const pairs: { label: string; value: string; field: string; fullLabel?: string }[] = [
    { label: IDENTITY_LABELS.player, value: view.player, field: 'player' },
    // ID-4's label is ruleset.terminology.race upper-cased (§16.4); the value is the payload display string
    { label: caps(view.ruleset.terminology.race), value: view.species, field: 'species', fullLabel: view.ruleset.terminology.race },
    { label: IDENTITY_LABELS.background, value: view.background, field: 'background' },
    { label: IDENTITY_LABELS.alignment, value: view.alignment, field: 'alignment' },
  ];
  pairs.forEach((p, i) => {
    const x = X0 + i * (pairW + 10);
    ops.push(text(x, 99, TYPE.label.size, labelPieces(p.label), 'g50', TYPE.label.tracking));
    if (p.value === '') return;
    const fit = fitted(p.value, pairW, TYPE.identityValue, log, p.field);
    if (fit.truncated) fullValues.push({ label: p.fullLabel ?? p.label, value: p.value });
    ops.push(text(x, 111, fit.size, fit.pieces));
  });
  // 0.5 pt G50 vertical separators y 92–113 at the pair boundaries (gap midpoints); none after the last pair
  for (let i = 0; i < pairs.length - 1; i++) {
    const sx = X0 + (i + 1) * (pairW + 10) - 5;
    ops.push(hairline(sx, 92, sx, 113));
  }
}

/** §16.4 Size / XP write-ins (ID-7/ID-8, owner D33): two fields w = (CW − 20)/2, gap 20 — always blank. */
function sizeXpWriteIns(ctx: PageCtx, ops: Op[]): void {
  const { cw } = ctx;
  const fieldW = (cw - 20) / 2;
  const fields = [
    { x: X0, label: IDENTITY_LABELS.size },
    { x: X0 + (cw + 20) / 2, label: IDENTITY_LABELS.experiencePoints },
  ];
  for (const f of fields) {
    ops.push(text(f.x, 122, TYPE.label.size, labelPieces(f.label), 'g50', TYPE.label.tracking));
    ops.push(dottedBaseline(f.x, 131, f.x + fieldW, 131));
  }
}

/**
 * §16.4 save/passive row anatomy (list layout): marker centre (zone x + 5.5, row + 8) per §3.3; name
 * baseline row + 9 (8 pt K) at zone x + 12; dotted leader at row + 8.5 from name end + 4 to value
 * x − 5; total baseline row + 9 (8 pt semibold K) right-aligned at zone right − 3. A row whose total
 * the payload does not carry prints the name only (§14.1 behaviour preserved).
 */
function savePassiveRow(ctx: PageCtx, ops: Op[], zoneX: number, zoneW: number, rowTop: number, name: string, prof: 'none' | 'proficient', total: number | null | undefined, field: string): void {
  if (prof !== 'none') proficiencyMarker(ops, zoneX + 5.5, rowTop + 8, prof);
  const namePieces = ctx.log.pieces(name, 'regular', field);
  ops.push(text(zoneX + 12, rowTop + 9, TYPE.rowName, namePieces));
  if (typeof total === 'number') {
    const totalPieces = labelPieces(String(total));
    const totalX = zoneX + zoneW - 3 - textWidth(totalPieces, TYPE.rowTotal);
    const nameEnd = zoneX + 12 + textWidth(namePieces, TYPE.rowName);
    if (totalX - 5 > nameEnd + 4) ops.push(dottedLeader(nameEnd + 4, rowTop + 8.5, totalX - 5, rowTop + 8.5));
    ops.push(text(totalX, rowTop + 9, TYPE.rowTotal, totalPieces));
  }
}

/**
 * §16.4 list layout (ruleset.features.groupedStats = false): six ability plates (top y 160, h 48,
 * w = (CW − 5×8)/6, gap 8; heavy 1.5 pt K top rule, 0.5 pt G50 sides/bottom per §16.2), saves ∥
 * passives zones (w = (CW − 16)/2, gap 16; sub-headers y 216, rows from 229, row h 11), the marker
 * legend beneath the passives (baseline 274), and the full-width skills zone (sub-header y 302, rows
 * from 315, row h 11.5, three columns × 6 rows column-major in SKILL_ROWS order, zebra odd rows). All
 * 18 skills always print (D7/§7.4). Content ends y 384.
 */
function planStatsList(ctx: PageCtx, ops: Op[], view: PdfView): void {
  const { cw, log } = ctx;
  const plateW = (cw - 5 * 8) / 6;
  SAVE_ROWS.forEach((key, i) => {
    const x = X0 + i * (plateW + 8);
    const top = 160;
    const h = 48;
    ops.push(kRule(x, top, x + plateW, 1.5));
    ops.push(hairline(x, top, x, top + h), hairline(x + plateW, top, x + plateW, top + h), hairline(x, top + h, x + plateW, top + h));
    const name = labelPieces(ABILITY_NAMES[key]);
    const nameW = trackedWidth(name, TYPE.label.size, TYPE.label.tracking);
    ops.push(text(x + (plateW - nameW) / 2, 171, TYPE.label.size, name, 'g50', TYPE.label.tracking));
    const score = view.abilities[key];
    if (typeof score === 'number') {
      const scorePieces = log.pieces(String(score), 'semibold', 'ability score');
      ops.push(text(x + (plateW - textWidth(scorePieces, TYPE.abilityScore)) / 2, 192, TYPE.abilityScore, scorePieces));
      const modPieces = log.pieces(fmtSigned(Math.floor((score - 10) / 2)), 'semibold', 'ability modifier');
      const tabX = x + (plateW - 30) / 2;
      ops.push(fillRect(tabX, 196, 30, 11, 'k'));
      ops.push(text(tabX + (30 - textWidth(modPieces, TYPE.abilityMod)) / 2, 204.5, TYPE.abilityMod, modPieces, 'paper'));
    }
  });
  const zoneW = (cw - 16) / 2;
  const savesX = X0;
  const passX = X0 + zoneW + 16;
  subHeader(ops, savesX, 216, zoneW, PAGE1_LABELS.savingThrows);
  subHeader(ops, passX, 216, zoneW, PAGE1_LABELS.passiveScores);
  SAVE_ROWS.forEach((key, i) => {
    savePassiveRow(ctx, ops, savesX, zoneW, 229 + i * 11, SAVE_NAMES[key], view.saveProficiency[key] === true ? 'proficient' : 'none', view.saves[key], 'saving throw');
  });
  PASSIVE_ROWS.forEach((key, i) => {
    savePassiveRow(ctx, ops, passX, zoneW, 229 + i * 11, PASSIVE_NAMES[key], 'none', view.passives[key], 'passive score');
  });
  // the §16.4 marker legend beneath the passives (6.5 pt G50)
  ops.push(text(passX, 274, TYPE.small.size, labelPieces(IDIOM_LABELS.markerLegend, 'regular'), 'g50'));
  subHeader(ops, X0, 302, cw, PAGE1_LABELS.skills);
  const colW = (cw - 2 * 12) / 3;
  SKILL_ROWS.forEach((key, i) => {
    const col = Math.floor(i / 6);
    const row = i % 6;
    const x = X0 + col * (colW + 12);
    const rowTop = 315 + row * 11.5;
    if (row % 2 === 1) ops.push(fillRect(x, rowTop, colW, 11.5, 'zebra'));
    const prof = view.skillProficiency[key] ?? 'none';
    const marked = prof !== 'none';
    if (marked) proficiencyMarker(ops, x + 5.5, rowTop + 8.5, prof);
    const nameX = x + (marked ? 12 : 3);
    const namePieces = log.pieces(SKILL_NAMES[key], 'regular', 'skill');
    ops.push(text(nameX, rowTop + 9, TYPE.rowName, namePieces));
    const total = view.skills[key];
    if (typeof total === 'number') {
      const totalPieces = labelPieces(String(total));
      const totalX = x + colW - 3 - textWidth(totalPieces, TYPE.rowTotal);
      const nameEnd = nameX + textWidth(namePieces, TYPE.rowName);
      if (totalX - 5 > nameEnd + 4) ops.push(dottedLeader(nameEnd + 4, rowTop + 8.5, totalX - 5, rowTop + 8.5));
      ops.push(text(totalX, rowTop + 9, TYPE.rowTotal, totalPieces));
    }
  });
}

/**
 * §16.4 grouped layout (flag true): six group plates in two rows of three (plate w = (CW − 2×10)/3,
 * gap 10, canonical ability order STR/DEX/CON then INT/WIS/CHA), row 1 top y 160 h 87, row 2 top
 * y 255 h 109, the passive strip top y 372 h 12, and the marker legend inside the Constitution
 * plate's lower whitespace. Plate anatomy per §16.4: heavy top rule, name y0 + 9, score y0 + 24,
 * modifier tab top y0 + 27 (text y0 + 35.5), hairline y0 + 40, save row y0 + 40 → y0 + 52, then one
 * skill row h 11 per governing skill from y0 + 52. Content ends y 384.
 */
function planStatsGrouped(ctx: PageCtx, ops: Op[], view: PdfView): void {
  const { cw, log } = ctx;
  const plateW = (cw - 2 * 10) / 3;
  const rowTop = [160, 255];
  const rowH = [87, 109];
  SAVE_ROWS.forEach((key, i) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    const x = X0 + col * (plateW + 10);
    const y0 = rowTop[row]!;
    const h = rowH[row]!;
    ops.push(kRule(x, y0, x + plateW, 1.5));
    ops.push(hairline(x, y0, x, y0 + h), hairline(x + plateW, y0, x + plateW, y0 + h), hairline(x, y0 + h, x + plateW, y0 + h));
    // the grouped layout keeps its full save-name vocabulary (carry rule: §16.4 re-specifies the
    // ABILITY_NAMES vocabulary for the list layout only)
    const name = labelPieces(caps(SAVE_NAMES[key]));
    const nameW = trackedWidth(name, TYPE.label.size, TYPE.label.tracking);
    ops.push(text(x + (plateW - nameW) / 2, y0 + 9, TYPE.label.size, name, 'g50', TYPE.label.tracking));
    const score = view.abilities[key];
    if (typeof score === 'number') {
      const scorePieces = log.pieces(String(score), 'semibold', 'ability score');
      ops.push(text(x + (plateW - textWidth(scorePieces, TYPE.abilityScore)) / 2, y0 + 24, TYPE.abilityScore, scorePieces));
      const modPieces = log.pieces(fmtSigned(Math.floor((score - 10) / 2)), 'semibold', 'ability modifier');
      const tabX = x + (plateW - 30) / 2;
      ops.push(fillRect(tabX, y0 + 27, 30, 11, 'k'));
      ops.push(text(tabX + (30 - textWidth(modPieces, TYPE.abilityMod)) / 2, y0 + 35.5, TYPE.abilityMod, modPieces, 'paper'));
    }
    ops.push(hairline(x + 6, y0 + 40, x + plateW - 6, y0 + 40));
    // save row (y0 + 40 → y0 + 52): marker centre (plate x + 8, y0 + 48), label baseline y0 + 51
    if (view.saveProficiency[key] === true) proficiencyMarker(ops, x + 8, y0 + 48, 'proficient');
    const saveLabel = labelPieces(PAGE1_LABELS.save, 'regular');
    ops.push(text(x + 14, y0 + 51, TYPE.rowName, saveLabel));
    const saveTotal = view.saves[key];
    if (typeof saveTotal === 'number') {
      const totalPieces = labelPieces(String(saveTotal));
      const totalX = x + plateW - 6 - textWidth(totalPieces, TYPE.rowTotal);
      const labelEnd = x + 14 + textWidth(saveLabel, TYPE.rowName);
      if (totalX - 5 > labelEnd + 4) ops.push(dottedLeader(labelEnd + 4, y0 + 50.5, totalX - 5, y0 + 50.5));
      ops.push(text(totalX, y0 + 51, TYPE.rowTotal, totalPieces));
    }
    // one skill row h 11 per governing skill from y0 + 52 (SKILLS_BY_ABILITY — mechanics data, §4.2b)
    SKILLS_BY_ABILITY[key].forEach((skillKey, j) => {
      const skillTop = y0 + 52 + j * 11;
      const prof = view.skillProficiency[skillKey] ?? 'none';
      if (prof !== 'none') proficiencyMarker(ops, x + 8, skillTop + 8, prof);
      const namePieces = log.pieces(SKILL_NAMES[skillKey], 'regular', 'skill');
      ops.push(text(x + 14, skillTop + 9, TYPE.rowName, namePieces));
      const total = view.skills[skillKey];
      if (typeof total === 'number') {
        const totalPieces = labelPieces(String(total));
        const totalX = x + plateW - 6 - textWidth(totalPieces, TYPE.rowTotal);
        const nameEnd = x + 14 + textWidth(namePieces, TYPE.rowName);
        if (totalX - 5 > nameEnd + 4) ops.push(dottedLeader(nameEnd + 4, skillTop + 8.5, totalX - 5, skillTop + 8.5));
        ops.push(text(totalX, skillTop + 9, TYPE.rowTotal, totalPieces));
      }
    });
  });
  // the passive strip (top y 372, h 12; gap 8 from row 2): three boxes w = plateW, 0.5 pt G50 border
  const stripLabels = [PAGE1_LABELS.passivePerception, PAGE1_LABELS.passiveInvestigation, PAGE1_LABELS.passiveInsight];
  PASSIVE_ROWS.forEach((key, i) => {
    const x = X0 + i * (plateW + 10);
    ops.push(strokeRect(x, 372, plateW, 12, 'g50', 0.5));
    ops.push(text(x + 6, 380, TYPE.label.size, labelPieces(stripLabels[i]!), 'g50', TYPE.label.tracking));
    const total = view.passives[key];
    if (typeof total === 'number') {
      const totalPieces = labelPieces(String(total));
      ops.push(text(x + plateW - 6 - textWidth(totalPieces, TYPE.rowTotal), 380, TYPE.rowTotal, totalPieces));
    }
  });
  // the marker legend prints inside the Constitution plate's lower whitespace (its content is 54 of 87 pt)
  const conX = X0 + 2 * (plateW + 10);
  const conY0 = rowTop[0]!;
  const conH = rowH[0]!;
  const legendLines = wrapText(IDIOM_LABELS.markerLegend, plateW - 12, TYPE.small.size, 'regular').lines;
  legendLines.forEach((l, i) => {
    const baseline = conY0 + 62 + i * TYPE.small.leading;
    if (baseline <= conY0 + conH - 4) ops.push(text(conX + 6, baseline, TYPE.small.size, l.pieces, 'g50'));
  });
}

/** §16.4 combat write-in row: three blank fields (labels baseline 453, dotted baselines y 462). CB-5's label is ruleset.terminology.inspiration (D20); the tick note rides the same baseline at label end + 6. */
function planCombatWriteIns(ctx: PageCtx, ops: Op[], view: PdfView): void {
  const { cw } = ctx;
  const base3 = (cw - 32) / 3;
  const aW = base3 + 40;
  const bW = base3 - 20;
  const cW = base3 - 20;
  const ax = X0;
  const bx = ax + aW + 16;
  const cx = bx + bW + 16;
  const inspirationPieces = labelPieces(caps(view.ruleset.terminology.inspiration));
  ops.push(text(ax, 453, TYPE.label.size, inspirationPieces, 'g50', TYPE.label.tracking));
  const labelW = trackedWidth(inspirationPieces, TYPE.label.size, TYPE.label.tracking);
  ops.push(text(ax + labelW + 6, 453, TYPE.small.size, labelPieces(IDIOM_LABELS.tickNote, 'regular'), 'g50'));
  ops.push(text(bx, 453, TYPE.label.size, labelPieces(IDIOM_LABELS.currentHp), 'g50', TYPE.label.tracking));
  ops.push(text(cx, 453, TYPE.label.size, labelPieces(IDIOM_LABELS.tempHp), 'g50', TYPE.label.tracking));
  ops.push(dottedBaseline(ax, 462, ax + aW, 462));
  ops.push(dottedBaseline(bx, 462, bx + bW, 462));
  ops.push(dottedBaseline(cx, 462, cx + cW, 462));
}

/**
 * §16.4 combat section: header y 392 (label COMBAT); six plates top y 409, h 34, w = (CW − 5×10)/6,
 * gap 10 — 0.5 pt G50 rect border, heavy 1.5 pt K bottom rule at y 443 (inverted hierarchy vs the
 * ability plates); label first baseline 418 (wraps to ≤ 2 lines, leading 8); value baseline 438
 * (12.5 pt semibold K centred). CB-7 hit dice follows the §7.1 ladder re-mapped to the 7 pt floor.
 */
function planCombat(ctx: PageCtx, ops: Op[], view: PdfView, fullValues: { label: string; value: string }[]): void {
  const { cw, log } = ctx;
  sectionHeader(ops, X0, 392, cw, IDIOM_LABELS.combat);
  const plateW = (cw - 5 * 10) / 6;
  const plates: { label: string; value: string; byHand: boolean; field: string; ladder?: boolean }[] = [
    { label: PAGE1_LABELS.armourClass, value: view.ac !== null ? String(view.ac) : '', byHand: view.acByHand, field: 'armour class' },
    { label: PAGE1_LABELS.initiative, value: fmtSigned(view.initiativeBonus), byHand: view.initiativeByHand, field: 'initiative' },
    { label: PAGE1_LABELS.speed, value: view.speed !== null ? `${view.speed} ft` : '', byHand: false, field: 'speed' },
    { label: PAGE1_LABELS.proficiencyBonus, value: fmtSigned(view.proficiencyBonus), byHand: false, field: 'proficiency bonus' },
    { label: PAGE1_LABELS.hitPoints, value: `${PAGE1_LABELS.max} ${view.hpMax ?? ''}`.trim(), byHand: false, field: 'hit points' },
    { label: PAGE1_LABELS.hitDice, value: view.hitDice, byHand: false, field: 'hit dice', ladder: true },
  ];
  plates.forEach((p, i) => {
    const x = X0 + i * (plateW + 10);
    ops.push(strokeRect(x, 409, plateW, 34, 'g50', 0.5));
    ops.push(kRule(x, 443, x + plateW, 1.5));
    plateLabel(ops, x + plateW / 2, plateW, 418, p.label);
    if (p.value === '') return;
    if (p.ladder) {
      const fit = fitted(p.value, plateW - 8, TYPE.hitDice, log, p.field, 'semibold');
      if (fit.truncated) fullValues.push({ label: PAGE1_LABELS.hitDice.toUpperCase(), value: p.value });
      ops.push(text(x + (plateW - textWidth(fit.pieces, fit.size)) / 2, 438, fit.size, fit.pieces));
    } else {
      const pieces = log.pieces(p.value, 'semibold', p.field);
      ops.push(text(x + (plateW - textWidth(pieces, TYPE.combatValue)) / 2, 438, TYPE.combatValue, pieces));
    }
    // carry rule (§16.8): a by-hand value prints its marker (CB-1 acByHand / CB-2 initiativeByHand)
    if (p.byHand) ops.push({ op: 'triangle', x: x + plateW - 9, y: 441, size: 4, fill: false });
  });
  planCombatWriteIns(ctx, ops, view);
}

/** §16.4 tracking band (right zone): everything blank per D5/D14/D34, with the frozen snapshot note and the §3.3 markers. */
function planTrackingBand(ops: Op[], view: PdfView, rx: number, rightW: number): void {
  const note = wrapText(TRACKING_NOTE, rightW, TYPE.small.size, 'regular', 2).lines;
  note.forEach((l, i) => ops.push(text(rx, 493 + i * TYPE.small.leading, TYPE.small.size, l.pieces, 'g50')));
  // death saves per §3.3 exactly — circle successes / square failures (0.75 pt K stroke, empty)
  ops.push(text(rx, 512, TYPE.label.size, labelPieces(PAGE1_LABELS.deathSaves), 'g50', TYPE.label.tracking));
  for (let i = 0; i < 3; i++) ops.push(emptyShape(rx + 8 + i * 15, 520, 9, false));
  for (let i = 0; i < 3; i++) ops.push(emptyShape(rx + 72.5 + i * 15, 520, 9, true));
  const successes = labelPieces(IDIOM_LABELS.successes);
  ops.push(text(rx + 23 - trackedWidth(successes, TYPE.label.size, TYPE.label.tracking) / 2, 533, TYPE.label.size, successes, 'g50', TYPE.label.tracking));
  const failures = labelPieces(IDIOM_LABELS.failures);
  ops.push(text(rx + 87.5 - trackedWidth(failures, TYPE.label.size, TYPE.label.tracking) / 2, 533, TYPE.label.size, failures, 'g50', TYPE.label.tracking));
  // conditions
  ops.push(text(rx, 543, TYPE.label.size, labelPieces(PAGE1_LABELS.conditions), 'g50', TYPE.label.tracking));
  ops.push(dottedBaseline(rx + 58, 551, rx + rightW, 551));
  // exhaustion: N = ruleset.character.exhaustionCap (§10) — the PDF reads the number, never the model
  ops.push(text(rx, 562, TYPE.label.size, labelPieces(PAGE1_LABELS.exhaustion), 'g50', TYPE.label.tracking));
  const cap = view.ruleset.character.exhaustionCap;
  for (let i = 0; i < cap; i++) {
    const squareCx = rx + 58 + i * 10 + 4.5;
    ops.push(emptyShape(squareCx, 560.5, 9, true));
    const numeral = labelPieces(String(i + 1), 'regular');
    ops.push(text(squareCx - textWidth(numeral, TYPE.small.size) / 2, 573, TYPE.small.size, numeral, 'g50'));
  }
  // concentration
  ops.push(text(rx, 584, TYPE.label.size, labelPieces(PAGE1_LABELS.concentration), 'g50', TYPE.label.tracking));
  ops.push(dottedBaseline(rx + 72, 592, rx + rightW, 592));
}

/**
 * §16.4 band (zone headers y 470, content 487–592): the attacks table (left zone w = (CW − 16) × 2/3)
 * and the blank tracking band (right zone w = (CW − 16)/3, gap 16; §4.5 wording invariant).
 */
function planAttacksTracking(ctx: PageCtx, ops: Op[], view: PdfView, sections: ContSection[], markers: ContentPlan['markers']): void {
  const { cw, log } = ctx;
  const leftW = ((cw - 16) * 2) / 3;
  const rightW = (cw - 16) / 3;
  const rx = X0 + leftW + 16;
  sectionHeader(ops, X0, 470, leftW, PAGE1_LABELS.attacks);
  sectionHeader(ops, rx, 470, rightW, PAGE1_LABELS.atTheTable);
  // attacks table: inverted header row (top y 487, h 14, filled K); columns at zone fractions
  // 0/0.34/0.49/0.75/1 — D2 erratum (§16.10, signed by both rows 2026-12-21): Damage widened
  // 0.20 → 0.26 at Name's expense (0.40 → 0.34) so damage strings print in full at the 8 pt base
  ops.push(fillRect(X0, 487, leftW, 14, 'k'));
  const fracs = [0, 0.34, 0.49, 0.75, 1];
  const colX = fracs.slice(0, 4).map((f) => X0 + f * leftW);
  const colW = [0, 1, 2, 3].map((c) => (fracs[c + 1]! - fracs[c]!) * leftW);
  ATTACK_COLUMNS.forEach((label, c) => {
    ops.push(text(colX[c]! + 6, 497, TYPE.attackHead.size, labelPieces(label), 'paper', TYPE.attackHead.tracking));
  });
  // four data rows from y 501 (row h 15, capacity unchanged); zebra odd rows; G50 separator at each row bottom
  view.attacks.slice(0, 4).forEach((a, i) => {
    const rowTop = 501 + i * 15;
    if (i % 2 === 1) ops.push(fillRect(X0, rowTop, leftW, 15, 'zebra'));
    const cells: [string, string][] = [[a.name, 'attack name'], [a.bonus, 'attack bonus'], [a.damage, 'attack damage'], [a.notes, 'attack notes']];
    cells.forEach(([value, field], c) => {
      if (value === '') return;
      const role: BodyRole = c === 1 ? 'semibold' : 'regular'; // the bonus/DC cell prints semibold (§16.3)
      log.pieces(value, role, field);
      const fit = fitOneLine(value, colW[c]! - 12, { ...TYPE.attackCell, role });
      ops.push(text(colX[c]! + 6, rowTop + 10.5, fit.size, fit.pieces));
    });
    ops.push(hairline(X0, rowTop + 15, X0 + leftW, rowTop + 15));
  });
  if (view.attacks.length > 4) {
    // a fifth+ entry stops at the zone bottom with the §3.3 overflow marker + "continued on page N" (§7.1)
    markers.push({ section: 'attacks', x: X0 + 6, y: 573 });
    sections.push(attacksSection(view.attacks.slice(4), ctx));
  }
  planTrackingBand(ops, view, rx, rightW);
}

/** §16.4 proficiencies & languages: header y 600; two wrapped lines (8.5 pt K, leading 10, baselines 628/638) over the full CW; overflow continues per §7.1. */
function planProficiencies(ctx: PageCtx, ops: Op[], view: PdfView, sections: ContSection[], markers: ContentPlan['markers']): void {
  const { cw, log } = ctx;
  sectionHeader(ops, X0, 600, cw, PAGE1_LABELS.proficiencies);
  const profText = [...view.proficiencies.armour, ...view.proficiencies.weapons, ...view.proficiencies.tools, ...view.proficiencies.languages]
    .filter((s) => s !== '')
    .join(', ');
  if (profText === '') return;
  log.pieces(profText, 'regular', 'proficiencies');
  const fit = fitProse(profText, { width: cw, maxLines: 2, base: TYPE.plLine.base, floor: TYPE.plLine.floor, step: TYPE.plLine.step, role: 'regular' });
  fit.lines.forEach((l, i) => ops.push(text(X0, 628 + i * 10, fit.size, l.pieces)));
  if (fit.rest.length > 0) {
    markers.push({ section: 'proficiencies', x: X0 + 4, y: 648 });
    sections.push(proficienciesSection(fit.rest, ctx));
  }
}

/**
 * §16.4 equipment ∥ features & traits: zone headers y 649 (equipment w = (CW − 16)/3, features
 * w = 2(CW − 16)/3, gap 16); content from y 666, row h 10.5. Equipment: six item rows 666–729 with
 * dotted write-in baselines, the coins line at baseline 739. Features: six rows + the marker row
 * (capacity unchanged, §16.8); the "Lv N" tag at zone x + 3, the name at zone x + 26, baseline row + 9.
 */
function planEquipmentFeatures(ctx: PageCtx, ops: Op[], view: PdfView, sections: ContSection[], markers: ContentPlan['markers'], descriptions: 'on' | 'off'): void {
  const { cw, log } = ctx;
  const eqW = (cw - 16) / 3;
  const featW = (2 * (cw - 16)) / 3;
  const featX = X0 + eqW + 16;
  sectionHeader(ops, X0, 649, eqW, PAGE1_LABELS.equipment);
  sectionHeader(ops, featX, 649, featW, PAGE1_LABELS.features);
  view.equipment.slice(0, 6).forEach((item, i) => {
    const rowTop = 666 + i * 10.5;
    const value = item.count !== null && item.count !== 1 ? `${item.name} ×${item.count}` : item.name;
    const pieces = log.pieces(value, 'regular', 'equipment');
    ops.push(text(X0 + 3, rowTop + 9, TYPE.equipment, pieces));
    const itemEnd = X0 + 3 + textWidth(pieces, TYPE.equipment);
    const lineEnd = X0 + eqW - 3;
    if (lineEnd > itemEnd + 5) ops.push(dottedBaseline(itemEnd + 5, rowTop + 11, lineEnd, rowTop + 11));
  });
  const coinParts: string[] = [];
  for (const [key, short] of [['pp', 'pp'], ['gp', 'gp'], ['ep', 'ep'], ['sp', 'sp'], ['cp', 'cp']] as const) {
    if (view.coins[key] > 0) coinParts.push(`${view.coins[key]} ${short}`);
  }
  if (coinParts.length > 0) ops.push(text(X0 + 3, 739, TYPE.equipment, log.pieces(coinParts.join(' · '), 'regular', 'coins')));
  if (view.equipment.length > 6) {
    markers.push({ section: 'equipment', x: X0 + 3, y: 749 });
    sections.push(equipmentSection(view.equipment.slice(6), ctx));
  }
  view.features.slice(0, 6).forEach((f, i) => {
    const rowTop = 666 + i * 10.5;
    // carry rule (§16.8): ViewFeature.level null prints no tag; the name keeps its fixed column
    if (f.level !== null) ops.push(text(featX + 3, rowTop + 9, TYPE.featureTag, labelPieces(LEVEL_TAG(f.level))));
    ops.push(text(featX + 26, rowTop + 9, TYPE.featureName, log.pieces(f.name, 'regular', 'feature name')));
  });
  if (view.features.length > 6) {
    // the seventh row is replaced by the overflow marker when the list is longer (§7.3)
    markers.push({ section: 'features', x: featX + 3, y: 738 });
    sections.push(featuresSection(view.features.slice(6), ctx, descriptions));
  }
}

function planPage1(view: PdfView, size: PaperSize, log: RenderLog, descriptions: 'on' | 'off'): ContentPlan {
  const ctx = ctxOf(size, log);
  const ops: Op[] = [];
  const sections: ContSection[] = [];
  const markers: ContentPlan['markers'] = [];
  const fullValues: { label: string; value: string }[] = [];
  const mh = masthead(ctx, view, true);
  ops.push(...mh.ops);
  fullValues.push(...mh.fullValues);
  identityLine(ctx, view, ops, fullValues);
  sizeXpWriteIns(ctx, ops);
  // stats section (header y 139, shared content slot 156–384): both D16 layouts behind the flag
  sectionHeader(ops, X0, 139, ctx.cw, IDIOM_LABELS.statsHeader);
  if (view.ruleset.features.groupedStats) planStatsGrouped(ctx, ops, view);
  else planStatsList(ctx, ops, view);
  planCombat(ctx, ops, view, fullValues);
  planAttacksTracking(ctx, ops, view, sections, markers);
  planProficiencies(ctx, ops, view, sections, markers);
  planEquipmentFeatures(ctx, ops, view, sections, markers, descriptions);
  orderSections(sections, ['features', 'attacks', 'proficiencies', 'equipment']);
  return { ops, sections, fullValues, markers };
}

// ---- page 2 (§16.7 inventory; detailed coordinates derived by the §16.3 rules — listed for the S2 legal re-sign) ----

/** Fit free text into a region (§7.1 ladder in the idiom's text style); returns the marker baseline when the text continues. */
function fitProseBox(ops: Op[], x: number, top: number, width: number, avail: number, value: string, log: RenderLog, field: string): { rest: Piece[]; markerY: number } {
  log.pieces(value, 'regular', field);
  const ladder = (maxLines: number) => fitProse(value, { width, maxLines, base: TYPE.body.base, floor: TYPE.body.floor, step: TYPE.body.step, role: 'regular' });
  const full = ladder(Math.floor(avail / TYPE.body.leading));
  if (full.rest.length === 0) {
    full.lines.forEach((l, i) => ops.push(text(x, top + 9 + i * TYPE.body.leading, full.size, l.pieces)));
    return { rest: [], markerY: 0 };
  }
  // reserve the marker line and refit (never a half-cut line)
  const retry = ladder(Math.max(1, Math.floor((avail - 9) / TYPE.body.leading)));
  retry.lines.forEach((l, i) => ops.push(text(x, top + 9 + i * TYPE.body.leading, retry.size, l.pieces)));
  return { rest: retry.rest, markerY: top + 9 + retry.lines.length * TYPE.body.leading };
}

const piecesOfLines = (lines: { pieces: Piece[] }[]): Piece[] => {
  const out: Piece[] = [];
  for (const l of lines) out.push(...l.pieces);
  return out;
};

function proseUnit(textValue: string, width: number): FlowUnit {
  const lines = wrapText(textValue, width, TYPE.body.base, 'regular').lines;
  return { kind: 'prose', lines: lines.map((l) => flowLine([run(l.pieces, TYPE.body.base)], TYPE.body.leading)) };
}

/** §5 PS-1: the four personality blocks share one ladder; they shrink together and continue together. */
function planPersonality(ctx: PageCtx, ops: Op[], x: number, top: number, width: number, avail: number, view: PdfView): FlowUnit[] {
  const { log } = ctx;
  const texts = PERSONALITY_BLOCKS.map((b) => ({ label: b.label, text: view.personality[b.key] })).filter((b) => b.text !== '');
  if (texts.length === 0) return [];
  for (const t of texts) log.pieces(t.text, 'regular', 'personality');
  const labelH = 8;
  const blockH = (lineCount: number): number => labelH + lineCount * TYPE.body.leading + 4;
  const floorSize = TYPE.body.floor;
  for (let size = TYPE.body.base; size >= floorSize; size -= TYPE.body.step) {
    const wrapped = texts.map((t) => wrapText(t.text, width, size, 'regular').lines);
    const total = wrapped.reduce((h, lines) => h + blockH(lines.length), 0);
    if (total <= avail) {
      let y = top;
      for (let i = 0; i < texts.length; i++) {
        ops.push(text(x, y + 7, TYPE.label.size, labelPieces(texts[i]!.label), 'g50', TYPE.label.tracking));
        wrapped[i]!.forEach((l, j) => ops.push(text(x, y + labelH + 9 + j * TYPE.body.leading, size, l.pieces)));
        y += blockH(wrapped[i]!.length);
      }
      return [];
    }
  }
  // at the floor: fill with whole lines in block order (the marker takes the last 9 pt), then queue
  const units: FlowUnit[] = [];
  let y = top;
  let budget = avail - 9;
  const wrappedAtFloor = texts.map((t) => wrapText(t.text, width, floorSize, 'regular').lines);
  for (let i = 0; i < texts.length; i++) {
    const lines = wrappedAtFloor[i]!;
    const rest: FlowUnit[] = [];
    const blockHeading = (): FlowUnit => ({
      kind: 'blockHeading',
      line: flowLine([run(labelPieces(texts[i]!.label), TYPE.label.size, 'g50', TYPE.label.tracking)], 10),
    });
    if (budget >= labelH + 9) {
      ops.push(text(x, y + 7, TYPE.label.size, labelPieces(texts[i]!.label), 'g50', TYPE.label.tracking));
      y += labelH;
      budget -= labelH;
      let printed = 0;
      while (printed < lines.length && budget >= TYPE.body.leading) {
        ops.push(text(x, y + 9, floorSize, lines[printed]!.pieces));
        y += TYPE.body.leading;
        budget -= TYPE.body.leading;
        printed++;
      }
      if (printed < lines.length) {
        rest.push(blockHeading());
        rest.push(proseUnit(piecesText(piecesOfLines(lines.slice(printed))), ctx.cw));
      }
    } else {
      rest.push(blockHeading());
      rest.push(proseUnit(texts[i]!.text, ctx.cw));
    }
    units.push(...rest);
  }
  return units;
}

/** §5 SP-3 row value: "weapon — mastery"; an unpicked slot prints the payload's hand marker (carry rule, §16.8). */
const masteryValue = (m: { weapon: string; mastery: string }): string => `${m.weapon} — ${m.mastery !== '' ? m.mastery : BY_HAND}`;

function planPage2(view: PdfView, size: PaperSize, log: RenderLog): ContentPlan {
  const ctx = ctxOf(size, log);
  const { cw } = ctx;
  const ops: Op[] = [];
  const sections: ContSection[] = [];
  const markers: ContentPlan['markers'] = [];
  ops.push(...masthead(ctx, view, false).ops);
  const raceHeading = `${caps(view.ruleset.terminology.race)} TRAITS`;

  // Row 1 (zone headers y 92, content 109–230): SP-1 species traits ∥ SP-2 origin feat ∥ SP-3 weapon
  // mastery. Presence per ruleset.features; the §5 fill rule re-derived on CW (gap 16): SP-1 widens to
  // full CW only when neither SP-2 nor SP-3 prints. Trait names only in both descriptions modes (§7.5).
  const boxes: { id: 'sp2' | 'sp3'; label: string }[] = [];
  if (view.ruleset.features.backgroundFeat) boxes.push({ id: 'sp2', label: PAGE2_LABELS.originFeat });
  if (view.ruleset.features.weaponMastery) boxes.push({ id: 'sp3', label: PAGE2_LABELS.weaponMastery });
  const gap = 16;
  const n = boxes.length;
  const sp1W = n === 0 ? cw : n === 1 ? (cw - gap) / 2 : (cw - 2 * gap) / 2;
  const boxW = n === 0 ? 0 : n === 1 ? (cw - gap) / 2 : (cw - 2 * gap) / 4;
  const rowCap = 10; // list rows at pitch 11 from baseline 118; the overflow marker slot sits at 228
  sectionHeader(ops, X0, 92, sp1W, raceHeading);
  view.speciesTraits.slice(0, rowCap).forEach((t, i) => {
    ops.push(text(X0 + 3, 118 + i * 11, TYPE.listRow.base, log.pieces(t, 'regular', 'species trait')));
  });
  if (view.speciesTraits.length > rowCap) {
    markers.push({ section: 'speciesTraits', x: X0 + 3, y: 228 });
    sections.push(listNamesSection('speciesTraits', raceHeading, view.speciesTraits.slice(rowCap), ctx, 'species trait'));
  }
  boxes.forEach((b, bi) => {
    const x = X0 + sp1W + gap + bi * (boxW + gap);
    sectionHeader(ops, x, 92, boxW, b.label);
    if (b.id === 'sp2') {
      if (view.originFeat) {
        const nameFit = fitted(view.originFeat.name, boxW - 6, { base: TYPE.body.base, floor: TYPE.body.floor, step: TYPE.body.step }, log, 'origin feat', 'semibold');
        ops.push(text(x + 3, 118, nameFit.size, nameFit.pieces));
        if (view.originFeat.source !== '') ops.push(text(x + 3, 129, TYPE.rowName, log.pieces(view.originFeat.source, 'regular', 'origin feat source')));
      }
      return;
    }
    view.weaponMastery.slice(0, rowCap).forEach((m, i) => {
      ops.push(text(x + 3, 118 + i * 11, TYPE.rowName, log.pieces(masteryValue(m), 'regular', 'weapon mastery')));
    });
    if (view.weaponMastery.length > rowCap) {
      markers.push({ section: 'weaponMastery', x: x + 3, y: 228 });
      sections.push(listNamesSection('weaponMastery', PAGE2_LABELS.weaponMastery, view.weaponMastery.slice(rowCap).map(masteryValue), ctx, 'weapon mastery'));
    }
  });

  // Row 2 (zone headers y 238, content 255–415): BG-1 background ∥ PS-1 personality, zones w = (CW − 16)/2
  const zoneW = (cw - 16) / 2;
  const psX = X0 + zoneW + 16;
  sectionHeader(ops, X0, 238, zoneW, PAGE2_LABELS.background);
  sectionHeader(ops, psX, 238, zoneW, PAGE2_LABELS.personality);
  let by = 255;
  if (view.background !== '') {
    const bgName = fitted(view.background, zoneW - 6, { base: TYPE.body.base, floor: TYPE.body.floor, step: TYPE.body.step }, log, 'background name', 'semibold');
    ops.push(text(X0 + 3, by + 9, bgName.size, bgName.pieces));
    by += 14;
  }
  // the ability-increases line prints when the payload carries it (driven by features.backgroundAbilityScores)
  if (view.backgroundAbilityIncreases !== null) {
    ops.push(text(X0 + 3, by + 9, TYPE.body.base, [
      ...labelPieces(`${BACKGROUND_ABILITIES} `, 'semibold'),
      ...log.pieces(view.backgroundAbilityIncreases, 'regular', 'background ability increases'),
    ]));
    by += 13;
  }
  if (view.backgroundText !== '') {
    const placed = fitProseBox(ops, X0 + 3, by, zoneW - 6, 415 - by - 9, view.backgroundText, log, 'background text');
    if (placed.rest.length > 0) {
      markers.push({ section: 'background', x: X0 + 3, y: placed.markerY });
      sections.push(proseSection('background', SECTION_TITLES.background, [placed.rest], ctx));
    }
  }
  const personalityOverflow = planPersonality(ctx, ops, psX + 3, 255, zoneW - 6, 415 - 255, view);
  if (personalityOverflow.length > 0) {
    markers.push({ section: 'personality', x: psX + 3, y: 415 - 7 });
    sections.push({ id: 'personality', units: personalityOverflow });
  }

  // Row 3 (zone headers y 423, content 440–570): AP-1 appearance ∥ AL-1 allies
  sectionHeader(ops, X0, 423, zoneW, PAGE2_LABELS.appearance);
  sectionHeader(ops, psX, 423, zoneW, PAGE2_LABELS.allies);
  if (view.appearance !== '') {
    const placed = fitProseBox(ops, X0 + 3, 440, zoneW - 6, 570 - 440 - 9, view.appearance, log, 'appearance');
    if (placed.rest.length > 0) {
      markers.push({ section: 'appearance', x: X0 + 3, y: placed.markerY });
      sections.push(proseSection('appearance', SECTION_TITLES.appearance, [placed.rest], ctx));
    }
  }
  if (view.allies !== '') {
    const placed = fitProseBox(ops, psX + 3, 440, zoneW - 6, 570 - 440 - 9, view.allies, log, 'allies');
    if (placed.rest.length > 0) {
      markers.push({ section: 'allies', x: psX + 3, y: placed.markerY });
      sections.push(proseSection('allies', SECTION_TITLES.allies, [placed.rest], ctx));
    }
  }

  // Row 4 (zone headers y 578, content 595–679): the D18/D19 write-in row — PD-1 physical description
  // (six blank entries), TR-1 treasure (four blank lines, page 2 only), AT-3 attunement (three blank
  // lines matching MAX_ATTUNED = 3). All dotted baselines (§16.5); no payload field exists for any.
  const pdW = (cw - 32) / 2;
  const trW = (cw - 32) / 4;
  const atW = (cw - 32) / 4;
  const trX = X0 + pdW + 16;
  const atX = trX + trW + 16;
  sectionHeader(ops, X0, 578, pdW, PAGE2_LABELS.physicalDescription);
  sectionHeader(ops, trX, 578, trW, PAGE2_LABELS.treasure);
  sectionHeader(ops, atX, 578, atW, PAGE2_LABELS.attunement);
  const pdColumns: [number, string[]][] = [
    [X0 + 8, [PAGE2_LABELS.age, PAGE2_LABELS.height, PAGE2_LABELS.weight]],
    [X0 + pdW / 2, [PAGE2_LABELS.eyes, PAGE2_LABELS.skin, PAGE2_LABELS.hair]],
  ];
  const pdColW = pdW / 2 - 16;
  for (const [colX, labels] of pdColumns) {
    labels.forEach((label, i) => {
      const entryTop = 603 + i * 24;
      ops.push(text(colX, entryTop + 8, TYPE.label.size, labelPieces(label), 'g50', TYPE.label.tracking));
      ops.push(dottedBaseline(colX, entryTop + 11, colX + pdColW, entryTop + 11));
    });
  }
  for (let i = 0; i < 4; i++) ops.push(dottedBaseline(trX + 8, 612 + i * 18, trX + trW - 8, 612 + i * 18));
  for (let i = 0; i < 3; i++) ops.push(dottedBaseline(atX + 8, 612 + i * 18, atX + atW - 8, 612 + i * 18));

  // Row 5 (zone header y 687, content 704–758): EF-1 extra features, full width (the free-text field,
  // never FT-1's overflow)
  sectionHeader(ops, X0, 687, cw, PAGE2_LABELS.extraFeatures);
  if (view.extraFeatures !== '') {
    const placed = fitProseBox(ops, X0 + 3, 704, cw - 6, CONTENT_BOTTOM - 704 - 9, view.extraFeatures, log, 'extra features');
    if (placed.rest.length > 0) {
      markers.push({ section: 'extraFeatures', x: X0 + 3, y: placed.markerY });
      sections.push(proseSection('extraFeatures', SECTION_TITLES.extraFeatures, [placed.rest], ctx));
    }
  }

  orderSections(sections, ['background', 'personality', 'appearance', 'allies', 'extraFeatures', 'speciesTraits', 'weaponMastery']);
  return { ops, sections, fullValues: [], markers };
}

// ---- page 3 (§16.7 inventory; detailed coordinates derived by the §16.3 rules — listed for the S2 legal re-sign) ----

/**
 * §16.7 SL-1 slot table re-styled to the plate grammar: per-column heavy 1.5 pt K top rule, the total
 * in an inverted value tab, slot circles beneath (counts unchanged); G50 separators between columns
 * (the S2 pin recorded for the re-sign — G25 is dropped amendment-wide). Table region y 190–280.
 */
function planSlotTable(ctx: PageCtx, ops: Op[], x: number, w: number, sc: NonNullable<PdfView['spellcasting']>): void {
  const top = 190;
  const bottom = 280;
  const narrow = w < ctx.cw;
  const gutter = narrow ? 4.5 : 6.5;
  const colW = (w - 8 * gutter) / 9;
  const circleD = narrow ? 7 : 9;
  const circleStep = narrow ? 9 : 13;
  ops.push(strokeRect(x, top, w, bottom - top, 'g50', 0.5));
  for (let i = 0; i < 9; i++) {
    const cx = x + i * (colW + gutter);
    const ccx = cx + colW / 2;
    const total = sc.slots[i] ?? 0;
    ops.push(kRule(cx, top, cx + colW, 1.5));
    const label = labelPieces(SLOT_LEVELS[i]!);
    const labelW = trackedWidth(label, TYPE.label.size, TYPE.label.tracking);
    ops.push(text(ccx - labelW / 2, top + 10, TYPE.label.size, label, total === 0 ? 'g50' : 'k', TYPE.label.tracking));
    if (total > 0) {
      const totals = labelPieces(String(total));
      ops.push(fillRect(ccx - 15, top + 16, 30, 11, 'k'));
      ops.push(text(ccx - textWidth(totals, TYPE.abilityMod) / 2, top + 24.5, TYPE.abilityMod, totals, 'paper'));
      const shown = Math.min(total, 4);
      for (let c = 0; c < shown; c++) ops.push(emptyShape(ccx, top + 38 + c * circleStep, circleD, false));
    }
    if (i > 0) ops.push(hairline(cx - gutter / 2, top + 5, cx - gutter / 2, bottom - 5));
  }
}

/** §16.7 SL-1 pact-magic box variant (plate grammar; the slot count, level and the payload recovery label unchanged). Region y 190–280. */
function planPactBox(ctx: PageCtx, ops: Op[], x: number, w: number, pact: NonNullable<PdfView['spellcasting']>['pact']): void {
  const top = 190;
  const bottom = 280;
  const log = ctx.log;
  ops.push(kRule(x, top, x + w, 1.5));
  ops.push(hairline(x, top, x, bottom), hairline(x + w, top, x + w, bottom), hairline(x, bottom, x + w, bottom));
  const label = labelPieces(PAGE3_LABELS.pactMagic);
  const labelW = trackedWidth(label, TYPE.label.size, TYPE.label.tracking);
  ops.push(text(x + (w - labelW) / 2, top + 10, TYPE.label.size, label, 'g50', TYPE.label.tracking));
  const value = `${pact!.slots} slots · level ${pact!.level}`;
  const vp = log.pieces(value, 'semibold', 'pact magic');
  ops.push(text(x + (w - textWidth(vp, TYPE.combatValue)) / 2, top + 32, TYPE.combatValue, vp));
  for (let i = 0; i < Math.min(pact!.slots, 5); i++) ops.push(emptyShape(x + 16 + i * 18, top + 50, 11, false));
  if (pact!.recovery !== '') ops.push(text(x + 8, top + 72, TYPE.small.size, log.pieces(pact!.recovery, 'regular', 'pact recovery')));
}

/** Wrap comma-joined spell names into whole rows; report the spells that did not fit (whole spells only, §7.1). */
function fitSpellNames(spells: ViewSpell[], width: number, size: number, maxRows: number): { lines: Piece[][]; rest: ViewSpell[] } {
  const sep = classify(', ', 'regular');
  const lines: Piece[][] = [];
  let current: Piece[] = [];
  let currentStart = 0;
  for (let i = 0; i < spells.length; i++) {
    const pieces = classify(spells[i]!.name, 'regular');
    if (current.length === 0) {
      if (lines.length >= maxRows) return { lines, rest: spells.slice(i) };
      current = pieces;
      currentStart = i;
      continue;
    }
    const candidateWidth = textWidth([...current, ...sep, ...pieces], size);
    if (candidateWidth <= width) {
      current = [...current, ...sep, ...pieces];
      continue;
    }
    lines.push(current);
    current = pieces;
    currentStart = i;
    if (lines.length >= maxRows) return { lines, rest: spells.slice(currentStart) };
  }
  if (current.length > 0) {
    if (lines.length >= maxRows) return { lines, rest: spells.slice(currentStart) };
    lines.push(current);
  }
  return { lines, rest: [] };
}

/**
 * §16.7 SL-2 spell list in the attacks-table idiom: per-class blocks in payload order (sub-header
 * idiom), level groups Cantrips/1st–9th with the payload's change-timing labels right-aligned on the
 * inverted header row, zebra spell rows and thin G50 separators. Region y 305–758; overflow queues
 * for the continuation pages (§7.3).
 */
function planSpellList(ctx: PageCtx, ops: Op[], sc: NonNullable<PdfView['spellcasting']>, sections: ContSection[], markers: ContentPlan['markers'], descriptions: 'on' | 'off'): void {
  const { cw, right, log } = ctx;
  const fitBottom = CONTENT_BOTTOM - 18; // the last 18 pt belong to the overflow marker when the list continues
  let y = 305;
  const queue: ViewSpellList[] = [];
  let overflowed = false;
  for (let li = 0; li < sc.lists.length; li++) {
    const list = sc.lists[li]!;
    if (overflowed) {
      queue.push(list);
      continue;
    }
    if (y + 13 > fitBottom) {
      overflowed = true;
      queue.push(list);
      continue;
    }
    // the heading is payload-derived (class names) — through the §8 coverage scan (log.pieces),
    // not subHeader's labelPieces, which marks every string ss3 blindly (security finding
    // F-1.6.1-2, owner decision 2026-12-21: fix before tag). For covered strings the pieces are
    // identical to labelPieces, so existing output is byte-identical; uncovered code points draw
    // the §8.4 rectangle + warning instead of silent tofu.
    ops.push(text(X0, y + 6, TYPE.label.size, log.pieces(list.heading, 'semibold', 'spell list heading'), 'g50', TYPE.label.tracking));
    ops.push(hairline(X0, y + 9, X0 + cw, y + 9));
    y += 13;
    for (let gi = 0; gi < list.levels.length; gi++) {
      const group = list.levels[gi]!;
      const maxRows = Math.floor((fitBottom - y - 14 - 6) / 14);
      if (maxRows <= 0) {
        overflowed = true;
        queue.push({ heading: list.heading, ...(list.changeTiming !== undefined ? { changeTiming: list.changeTiming } : {}), levels: list.levels.slice(gi) });
        break;
      }
      const fit = fitSpellNames(group.spells, cw - 12, TYPE.attackCell.base, maxRows);
      // inverted header row (h 14, filled K): the group label left, the change-timing label right
      ops.push(fillRect(X0, y, cw, 14, 'k'));
      const headPieces = labelPieces(`${group.label.toUpperCase()} (${group.spells.length})`);
      ops.push(text(X0 + 6, y + 10, TYPE.attackHead.size, headPieces, 'paper', TYPE.attackHead.tracking));
      if (list.changeTiming) {
        log.pieces(list.changeTiming, 'regular', 'spell change timing');
        const headW = trackedWidth(headPieces, TYPE.attackHead.size, TYPE.attackHead.tracking);
        const fitTiming = fitOneLine(list.changeTiming, cw - 12 - headW - 8, { base: TYPE.small.size, floor: TYPE.small.size, step: 0.5, role: 'regular' });
        ops.push(text(right - 6 - textWidth(fitTiming.pieces, fitTiming.size), y + 10, fitTiming.size, fitTiming.pieces, 'paper'));
      }
      y += 14;
      fit.lines.forEach((linePieces, ri) => {
        const rowTop = y + ri * 14;
        if (ri % 2 === 1) ops.push(fillRect(X0, rowTop, cw, 14, 'zebra'));
        ops.push(text(X0 + 6, rowTop + 10.5, TYPE.attackCell.base, linePieces));
        ops.push(hairline(X0, rowTop + 14, X0 + cw, rowTop + 14));
      });
      y += fit.lines.length * 14 + 6;
      if (fit.rest.length > 0) {
        overflowed = true;
        queue.push({
          heading: list.heading,
          ...(list.changeTiming !== undefined ? { changeTiming: list.changeTiming } : {}),
          levels: [{ label: group.label, spells: fit.rest }, ...list.levels.slice(gi + 1)],
        });
        break;
      }
    }
  }
  if (queue.length > 0) {
    markers.push({ section: 'spellList', x: X0 + 6, y: CONTENT_BOTTOM - 9 });
    sections.push(spellListSection(queue, ctx, descriptions));
  }
}

function planPage3(view: PdfView, size: PaperSize, log: RenderLog, descriptions: 'on' | 'off'): ContentPlan {
  const ctx = ctxOf(size, log);
  const { cw } = ctx;
  const sc = view.spellcasting!;
  const ops: Op[] = [];
  const sections: ContSection[] = [];
  const markers: ContentPlan['markers'] = [];
  ops.push(...masthead(ctx, view, false).ops);

  // SC-1 casting stats (header y 92, content 109–165): one stat box per casting class, up to three;
  // the "GRANTED SPELLS" origin-line variant when a non-caster's grant carries casting stats (§6)
  sectionHeader(ops, X0, 92, cw, PAGE3_LABELS.spellcasting);
  const statBoxes: ViewCastingClass[] = sc.classes.length > 0 ? sc.classes.slice(0, 3) : sc.granted ? [sc.granted] : [];
  const boxW = (cw - 32) / 3;
  const statLabel = (c: ViewCastingClass): string => {
    const name = c.name !== '' ? c.name : sc.classes.length === 0 ? PAGE3_LABELS.grantedSpells : c.name;
    return `${name.toUpperCase()}${c.ability !== '' ? ` · ${c.ability.toUpperCase()}` : ''}`;
  };
  statBoxes.forEach((c, i) => {
    const x = X0 + i * (boxW + 16);
    const y0 = 109;
    const h = 56;
    ops.push(kRule(x, y0, x + boxW, 1.5));
    ops.push(hairline(x, y0, x, y0 + h), hairline(x + boxW, y0, x + boxW, y0 + h), hairline(x, y0 + h, x + boxW, y0 + h));
    const label = labelPieces(statLabel(c));
    const labelW = trackedWidth(label, TYPE.label.size, TYPE.label.tracking);
    ops.push(text(x + (boxW - labelW) / 2, y0 + 12, TYPE.label.size, label, 'g50', TYPE.label.tracking));
    const fieldW = boxW / 3;
    const fields = [c.abilityMod, c.saveDC, c.attackBonus];
    for (let f = 0; f < 3; f++) {
      const fcx = x + fieldW * (f + 0.5);
      const fl = labelPieces(CASTING_FIELDS[f]!);
      const flw = trackedWidth(fl, TYPE.label.size, TYPE.label.tracking);
      ops.push(text(fcx - flw / 2, y0 + 30, TYPE.label.size, fl, 'g50', TYPE.label.tracking));
      if (fields[f] !== '') {
        const vp = log.pieces(fields[f]!, 'semibold', 'casting stat');
        ops.push(text(fcx - textWidth(vp, TYPE.combatValue) / 2, y0 + 48, TYPE.combatValue, vp));
      }
    }
  });
  if (sc.classes.length > 3) {
    // baseline 168, inside the 165→173 gap: clear of the SC-1 values (descender ≈160) and the SL-1
    // header (label ascender ≈175.5) — the 174 baseline near-touched the header (CR S2 LOW-2 / legal O-2)
    markers.push({ section: 'castingStats', x: X0 + 3, y: 168 });
    sections.push(castingStatsSection(sc.classes.slice(3), ctx));
  }

  // SL-1 slots (header y 173, content 190–280): the standard nine-column table and/or the pact box
  const standard = sc.slots.some((n) => n > 0);
  const pact = sc.pact;
  if (standard || pact) {
    sectionHeader(ops, X0, 173, cw, sc.multiclass ? PAGE3_LABELS.slotsCombined : PAGE3_LABELS.slots, sc.multiclass ? PAGE3_LABELS.combinedNote : undefined);
    if (standard && !pact) planSlotTable(ctx, ops, X0, cw, sc);
    else if (standard && pact) {
      const tableW = ((cw - 16) * 2) / 3;
      planSlotTable(ctx, ops, X0, tableW, sc);
      planPactBox(ctx, ops, X0 + tableW + 16, (cw - 16) / 3, pact);
    } else if (pact) {
      planPactBox(ctx, ops, X0, (cw - 16) / 2, pact);
    }
  }

  // SL-2 spell list (header y 288, content 305–758)
  if (sc.lists.length > 0) {
    sectionHeader(ops, X0, 288, cw, SECTION_TITLES.spellList);
    planSpellList(ctx, ops, sc, sections, markers, descriptions);
  }

  orderSections(sections, ['castingStats', 'spellList']);
  return { ops, sections, fullValues: [], markers };
}

// ---- continuation section builders (§7.3 content, re-mapped to the §16.3 idiom type scale) ----

function orderSections(sections: ContSection[], order: SectionId[]): void {
  sections.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

/** §7.5: descriptions print only in continuation sections — name line + description under it. */
function featuresSection(items: { name: string; level: number | null; description?: string }[], ctx: PageCtx, descriptions: 'on' | 'off'): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(SECTION_TITLES.features) }];
  for (const f of items) {
    const nameRuns: FlowRun[] = [];
    // the trailing space is the tag/name gap (page 1's feature row reserves the tag column)
    if (f.level !== null) nameRuns.push(run(labelPieces(`${LEVEL_TAG(f.level)} `), TYPE.featureTag));
    nameRuns.push(run(ctx.log.pieces(f.name, 'semibold', 'feature name'), TYPE.featureName));
    const hasDesc = descriptions === 'on' && (f.description ?? '') !== '';
    units.push({ kind: 'list', lines: [flowLine(nameRuns, 12)], atomic: true, keepNext: hasDesc });
    if (hasDesc) {
      const descLines = wrapText(f.description!, colWOf(ctx) - 8, 8.5, 'regular').lines;
      units.push({ kind: 'list', lines: descLines.map((l) => flowLine([run(l.pieces, 8.5)], 10, 8)) });
    }
  }
  return { id: 'features', units };
}

function attacksSection(rows: ViewAttack[], ctx: PageCtx): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(SECTION_TITLES.attacks) }];
  for (const a of rows) {
    const value = [a.name, a.bonus, a.damage, a.notes].filter((s) => s !== '').join('  ');
    const lines = wrapText(value, colWOf(ctx), TYPE.body.base, 'regular').lines;
    units.push({ kind: 'list', lines: lines.map((l) => flowLine([run(ctx.log.pieces(piecesText(l.pieces), 'regular', 'attack'), TYPE.body.base)], TYPE.listRow.leading)), atomic: true });
  }
  return { id: 'attacks', units };
}

function proficienciesSection(rest: Piece[], ctx: PageCtx): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(SECTION_TITLES.proficiencies) }];
  const lines = wrapPieces(rest, colWOf(ctx), TYPE.body.base);
  for (const l of lines.lines) {
    units.push({ kind: 'list', lines: [flowLine([run(ctx.log.pieces(piecesText(l.pieces), 'regular', 'proficiencies'), TYPE.body.base)], TYPE.listRow.leading)], atomic: true });
  }
  return { id: 'proficiencies', units };
}

function equipmentSection(rows: { name: string; count: number | null }[], ctx: PageCtx): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(SECTION_TITLES.equipment) }];
  for (const item of rows) {
    const value = item.count !== null && item.count !== 1 ? `${item.name} ×${item.count}` : item.name;
    units.push({ kind: 'list', lines: [flowLine([run(ctx.log.pieces(value, 'regular', 'equipment'), TYPE.listRow.base)], TYPE.listRow.leading)], atomic: true });
  }
  return { id: 'equipment', units };
}

/** §7.3's full-width prose sections (background, appearance, allies, extra features). */
function proseSection(id: SectionId, title: string, paragraphs: Piece[][], ctx: PageCtx): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(title) }];
  for (const para of paragraphs) {
    const lines = wrapPieces(para, ctx.cw, TYPE.body.base).lines;
    units.push({ kind: 'prose', lines: lines.map((l) => flowLine([run(ctx.log.pieces(piecesText(l.pieces), 'regular', id), TYPE.body.base)], TYPE.body.leading)) });
  }
  return { id, units };
}

/** Names-only continuation rows (species traits, weapon mastery). */
function listNamesSection(id: SectionId, title: string, names: string[], ctx: PageCtx, field: string): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(title) }];
  for (const name of names) {
    units.push({ kind: 'list', lines: [flowLine([run(ctx.log.pieces(name, 'regular', field), TYPE.listRow.base)], TYPE.listRow.leading)], atomic: true });
  }
  return { id, units };
}

function castingStatsSection(stats: ViewCastingClass[], ctx: PageCtx): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(SECTION_TITLES.castingStats) }];
  for (const c of stats) {
    const left = labelPieces(`${c.name.toUpperCase()}${c.ability !== '' ? ` · ${c.ability.toUpperCase()}` : ''}`);
    const right = ctx.log.pieces([c.abilityMod, c.saveDC, c.attackBonus].filter((s) => s !== '').join(' · '), 'regular', 'casting stat');
    const lines = wrapPieces(right, colWOf(ctx) - 90, TYPE.body.base).lines;
    units.push({ kind: 'list', lines: [flowLine([run(left, TYPE.rowName), run(lines[0]?.pieces ?? [], TYPE.body.base)], TYPE.listRow.leading), ...lines.slice(1).map((l) => flowLine([run(l.pieces, TYPE.body.base)], TYPE.listRow.leading, 90))], atomic: true });
  }
  return { id: 'castingStats', units };
}

function spellListSection(queue: ViewSpellList[], ctx: PageCtx, descriptions: 'on' | 'off'): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: headingLine(SECTION_TITLES.spellList) }];
  for (const list of queue) {
    units.push({ kind: 'blockHeading', line: flowLine([run(ctx.log.pieces(list.heading, 'semibold', 'spell list heading'), TYPE.label.size, 'g50', TYPE.label.tracking)], 10) });
    for (const group of list.levels) {
      // §6: the change-timing label rides the level-group heading row, right-aligned (6.5 pt)
      const heading = labelPieces(`${group.label.toUpperCase()} (${group.spells.length})`);
      const line = flowLine([run(heading, TYPE.rowName, 'k', TYPE.label.tracking)], 12);
      if (list.changeTiming) {
        ctx.log.pieces(list.changeTiming, 'regular', 'spell change timing');
        const fit = fitOneLine(list.changeTiming, colWOf(ctx) - trackedWidth(heading, TYPE.rowName, TYPE.label.tracking) - 8, {
          base: TYPE.small.size,
          floor: TYPE.small.size,
          step: 0.5,
          role: 'regular',
        });
        line.right = { pieces: fit.pieces, size: fit.size };
      }
      units.push({ kind: 'list', lines: [line], atomic: true, keepNext: true });
      if (descriptions === 'on' && group.spells.some((s) => (s.description ?? '') !== '')) {
        for (const spell of group.spells) {
          units.push({ kind: 'list', lines: [flowLine([run(ctx.log.pieces(spell.name, 'semibold', 'spell name'), TYPE.body.base)], 12)], atomic: true, keepNext: (spell.description ?? '') !== '' });
          if ((spell.description ?? '') !== '') {
            const descLines = wrapText(spell.description!, colWOf(ctx) - 8, 8.5, 'regular').lines;
            units.push({ kind: 'list', lines: descLines.map((l) => flowLine([run(l.pieces, 8.5)], 10, 8)) });
          }
        }
      } else {
        const names = group.spells.map((s) => s.name).join(', ');
        const lines = wrapText(names, colWOf(ctx), TYPE.body.base, 'regular').lines;
        units.push({ kind: 'list', lines: lines.map((l) => flowLine([run(ctx.log.pieces(piecesText(l.pieces), 'regular', 'spell name'), TYPE.body.base)], TYPE.listRow.leading)) });
      }
    }
  }
  return { id: 'spellList', units };
}

/** §7.2: the full-values block at the top of the first continuation page. */
function fullValuesSection(entries: { label: string; value: string }[], ctx: PageCtx): ContSection {
  const units: FlowUnit[] = [];
  for (const entry of entries) {
    units.push({ kind: 'blockHeading', line: flowLine([run(labelPieces(entry.label), TYPE.label.size, 'g50', TYPE.label.tracking)], 10) });
    const lines = wrapText(entry.value, ctx.cw, TYPE.body.base, 'regular').lines;
    units.push({ kind: 'prose', lines: lines.map((l) => flowLine([run(ctx.log.pieces(piecesText(l.pieces), 'regular', entry.label), TYPE.body.base)], TYPE.body.leading)) });
    units.push({ kind: 'spacer', h: 4 });
  }
  return { id: 'fullValues', units };
}

// ---- continuation pagination (§7.3, re-mapped to the §16.3/§16.7 page-absolute grid) ----

/**
 * Flows the continuation sections onto pages below the continuation masthead: sections stack with the
 * §16.3 8 pt gap; list sections fill the two §16.7 columns (col 1 then col 2, both from the block's
 * top), prose sections span the full CW; a section that reaches the body bottom (758 — the Letter
 * binding envelope, identical on both sizes) continues on the next page under the same heading.
 * Section headings emit the §16.4 header idiom (label + heavy rule + thin rule) across the full CW.
 */
class ContinuationWriter {
  readonly pages: Op[][] = [[]];
  readonly sectionStart = new Map<SectionId, number>();
  /** The flow cursor: where the next line goes, in the current column. */
  private cursorY = CONT_BODY_TOP;
  /** Where the current section's list items began — column 2 starts here on spill (§7.3). */
  private colTop = CONT_BODY_TOP;
  private inCol2 = false;
  private currentHeading: FlowLine | null = null;

  constructor(
    private readonly bodyBottom: number,
    private readonly colX: [number, number],
    private readonly colW: number,
    private readonly right: number,
  ) {}

  private get page(): Op[] {
    return this.pages[this.pages.length - 1]!;
  }

  private emit(col: 0 | 1, y: number, line: FlowLine): void {
    let x = this.colX[col] + line.indent;
    for (const r of line.runs) {
      if (r.pieces.length > 0) this.page.push(text(x, y, r.size, r.pieces, r.ink ?? 'k', r.tracking));
      x += textWidth(r.pieces, r.size) + (r.tracking !== undefined ? r.tracking * (charCount(r.pieces) - 1) : 0);
    }
    if (line.right && line.right.pieces.length > 0) {
      const rx = this.colX[col] + this.colW - textWidth(line.right.pieces, line.right.size);
      this.page.push(text(rx, y, line.right.size, line.right.pieces, line.right.ink ?? 'k'));
    }
  }

  /** The §16.4 section-header idiom across the full CW at the cursor (label baseline y + 8). */
  private emitHeading(line: FlowLine): void {
    const y = this.cursorY;
    let x = X0;
    for (const r of line.runs) {
      if (r.pieces.length > 0) this.page.push(text(x, y + 8, r.size, r.pieces, r.ink ?? 'k', r.tracking));
      x += textWidth(r.pieces, r.size) + (r.tracking !== undefined ? r.tracking * (charCount(r.pieces) - 1) : 0);
    }
    if (this.right > x + 8) this.page.push(kRule(x + 8, y + 5.5, this.right, 1.2));
    this.page.push(hairline(X0, y + 11, this.right, y + 11));
  }

  private newPage(repeatHeading: boolean): void {
    this.pages.push([]);
    this.cursorY = CONT_BODY_TOP;
    this.colTop = CONT_BODY_TOP;
    this.inCol2 = false;
    if (repeatHeading && this.currentHeading) {
      this.emitHeading(this.currentHeading);
      this.cursorY += HEAD_H;
      this.colTop = this.cursorY;
    }
  }

  /** Record where a headingless section (the full-values block) starts; nothing repeats on new pages. */
  placeSectionStart(id: SectionId): void {
    if (!this.sectionStart.has(id)) this.sectionStart.set(id, this.pages.length - 1);
  }

  /** A §7.3 section heading — placed at the block cursor, repeated on every continuation page. */
  placeHeading(id: SectionId, line: FlowLine): void {
    if (this.inCol2 || this.cursorY + HEAD_H + CONT_GAP > this.bodyBottom) this.newPage(false);
    this.currentHeading = line;
    if (!this.sectionStart.has(id)) this.sectionStart.set(id, this.pages.length - 1);
    this.emitHeading(line);
    this.cursorY += HEAD_H;
    this.colTop = this.cursorY;
    this.inCol2 = false;
  }

  /** A sub-heading (spell class block, personality label, full-values label). */
  placeBlockHeading(line: FlowLine): void {
    if (this.inCol2 || this.cursorY + line.leading > this.bodyBottom) this.newPage(true);
    this.emit(0, this.cursorY + 7, line);
    this.cursorY += line.leading;
    this.colTop = this.cursorY;
  }

  placeSpacer(h: number): void {
    if (this.inCol2 || this.cursorY + h > this.bodyBottom) {
      this.newPage(true);
      return;
    }
    this.cursorY += h;
  }

  /** Full-width prose lines (§16.7's one full-width column); split at line level across pages. */
  placeProse(unit: Extract<FlowUnit, { kind: 'prose' }>): void {
    for (const line of unit.lines) {
      if (this.cursorY + line.leading > this.bodyBottom) this.newPage(true);
      this.emit(0, this.cursorY + 9, line);
      this.cursorY += line.leading;
    }
    this.colTop = this.cursorY;
  }

  /**
   * A list-section unit in the two §16.7 columns: column 1 fills from the block top, column 2 from the
   * same top, the next page continues under the repeated heading. `atomic` units (rows, entries) move
   * whole (§7.1 step 3: never a half-cut row); splittable units break at line level.
   */
  placeList(unit: Extract<FlowUnit, { kind: 'list' }>): void {
    const height = unit.lines.reduce((h, l) => h + l.leading, 0);
    if (unit.atomic && this.cursorY + height > this.bodyBottom) {
      if (!this.inCol2 && this.colTop + height <= this.bodyBottom) {
        this.inCol2 = true;
        this.cursorY = this.colTop;
      } else {
        this.newPage(true); // a fresh page fits any real row; the line loop below guards the pathological case
      }
    }
    for (const line of unit.lines) {
      if (this.cursorY + line.leading > this.bodyBottom) {
        if (this.inCol2) {
          this.newPage(true);
        } else {
          this.inCol2 = true;
          this.cursorY = this.colTop;
          if (this.cursorY + line.leading > this.bodyBottom) this.newPage(true);
        }
      }
      this.emit(this.inCol2 ? 1 : 0, this.cursorY + 9, line);
      this.cursorY += line.leading;
    }
  }

  /** A section ends: when the flow spilled into column 2, column 1 is full — the next section starts on a new page. */
  endSection(): void {
    this.inCol2 = false;
    this.cursorY += CONT_GAP;
    this.colTop = this.cursorY;
  }
}

function paginateSections(sections: ContSection[], size: PaperSize): { pages: Op[][]; sectionStart: Map<SectionId, number> } {
  const geo = geometry(size);
  const cw = geo.contentW;
  const colW = (cw - 16) / 2;
  const writer = new ContinuationWriter(CONTENT_BOTTOM, [X0, X0 + colW + 16], colW, geo.w - X0);
  for (const section of sections) {
    if (section.units.length === 0) continue;
    const first = section.units[0]!;
    let rest = section.units;
    if (first.kind === 'heading') {
      writer.placeHeading(section.id, first.line);
      rest = rest.slice(1);
    } else {
      writer.placeSectionStart(section.id); // §7.2's full-values block has no heading of its own
    }
    for (const unit of rest) {
      if (unit.kind === 'heading') writer.placeHeading(section.id, unit.line);
      else if (unit.kind === 'blockHeading') writer.placeBlockHeading(unit.line);
      else if (unit.kind === 'prose') writer.placeProse(unit);
      else if (unit.kind === 'list') writer.placeList(unit);
      else writer.placeSpacer(unit.h);
    }
    writer.endSection();
  }
  while (writer.pages.length > 1 && writer.pages[writer.pages.length - 1]!.length === 0) writer.pages.pop();
  return { pages: writer.pages, sectionStart: writer.sectionStart };
}

// ---- the `pages` selection (C0.5 §8): clamp to the render's real page count ----

function parseSelection(spec: 'all' | string, available: (1 | 2 | 3)[]): (1 | 2 | 3)[] {
  if (spec === 'all') return available;
  const selected = new Set<number>();
  for (const token of spec.split(',').map((t) => t.trim())) {
    const range = /^([0-9]+)-([0-9]+)$/.exec(token);
    const single = /^([0-9]+)$/.exec(token);
    if (range) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      if (lo > hi) throw new PdfPagesRangeError(`The pages value "${spec}" has a reversed range.`);
      // G6.1 F-1.6-1 (fixed in 1.6): select by testing the available pages, never by materialising the
      // user-supplied range — a huge lo-hi used to stall the event loop for minutes and a hi past 2^53
      // never terminated. Every previously-terminating input keeps its exact selection.
      for (const n of available) if (n >= lo && n <= hi) selected.add(n);
    } else if (single) {
      selected.add(Number(single[1]));
    } else {
      throw new PdfPagesRangeError(`The pages value "${spec}" is not a page range (expected "all" or ranges like "1" or "1-2")`);
    }
  }
  const clamped = available.filter((n) => selected.has(n));
  if (clamped.length === 0) {
    throw new PdfPagesRangeError(
      `None of the requested pages (${spec}) exist for this sheet; it has content pages ${available.join(' and ')}.`,
    );
  }
  return clamped;
}

// ---- the plan (§11: a deterministic first pass, then numbering) ----

export function buildPlan(view: PdfView, opts: PlanOptions): PlanResult {
  const log = new RenderLog();
  const p1 = planPage1(view, opts.size, log, opts.descriptions);
  const p2 = planPage2(view, opts.size, log);
  const p3 = view.spellcasting ? planPage3(view, opts.size, log, opts.descriptions) : null;
  const available: (1 | 2 | 3)[] = p3 ? [1, 2, 3] : [1, 2];
  const selected = parseSelection(opts.pages, available);

  const ctx = ctxOf(opts.size, log);
  const plans: Partial<Record<1 | 2 | 3, ContentPlan>> = { 1: p1, 2: p2 };
  if (p3) plans[3] = p3;
  const cont: Record<number, { pages: Op[][]; sectionStart: Map<SectionId, number> } | null> = {};
  for (const c of [1, 2, 3] as const) {
    const plan = plans[c]!;
    if (!plan) {
      cont[c] = null;
      continue;
    }
    // §7.2: the full-values block sits at the top of page 1's first continuation page
    const sections = c === 1 && p1.fullValues.length > 0
      ? [fullValuesSection(p1.fullValues, ctx), ...plan.sections]
      : plan.sections;
    cont[c] = sections.some((s) => s.units.length > 0)
      ? paginateSections(sections, opts.size)
      : { pages: [], sectionStart: new Map() };
  }

  // assemble the output pages: each selected content page carries its continuation pages (C0.5 §8)
  const out: { contentNo: 1 | 2 | 3; kind: 'content' | 'continuation'; index: number }[] = [];
  for (const c of selected) {
    out.push({ contentNo: c, kind: 'content', index: out.length });
    const contPages = cont[c]?.pages ?? [];
    contPages.forEach((_, i) => out.push({ contentNo: c, kind: 'continuation', index: i }));
  }
  const total = out.length;

  const pages: PlanPage[] = out.map((entry, pageNo) => {
    const label = pageNo + 1;
    const ops: Op[] = [];
    if (entry.kind === 'content') {
      const plan = plans[entry.contentNo]!;
      ops.push(...plan.ops);
      // This content page is output page `pageNo + 1`; its continuation pages start at output page
      // `pageNo + 2`, and `sectionStart` is the continuation-page index (0-based) where the section begins.
      const base = pageNo + 2;
      for (const marker of plan.markers) {
        const target = cont[entry.contentNo]?.sectionStart.get(marker.section) ?? 0;
        ops.push(...overflowMarker(marker.x, marker.y, base + target));
      }
    } else {
      ops.push(...continuationMasthead(ctx, view, label, total));
      ops.push(...cont[entry.contentNo]!.pages[entry.index]!);
    }
    ops.push(...footerOps(ctx, label, total, view));
    return { contentNo: entry.contentNo, kind: entry.kind, label, ops };
  });

  const needsNoto = pages.some((pg) => pg.ops.some((op) => op.op === 'text' && op.pieces.some((p) => p.kind === 'noto')));
  return { pages, warnings: log.warnings(), needsNoto };
}

/**
 * §16.4 footer (every page): the frozen §9 attribution wording at 6.5 pt G50, wrapped and centred
 * within x 36 → right − 100 (leaving the page-label corner clear), baselines stacking downward toward
 * the page bottom from 34 pt above the bottom at leading 8, capped so the lowest baseline stays ≥ 10 pt
 * above the bottom. The right-aligned §9 page label is retained (6.5 pt semibold black, baseline 26 pt
 * above the bottom, right-aligned at the right edge). The §9 footer rule line is dropped (§16.1).
 */
function footerOps(ctx: PageCtx, label: number, total: number, view: PdfView): Op[] {
  const { geo, cw, right, log } = ctx;
  const ops: Op[] = [];
  const zoneW = cw - 100;
  const lines = wrapText(FOOTER_ATTRIBUTION, zoneW, TYPE.footer, 'regular').lines;
  const maxLines = Math.floor((34 - 10) / TYPE.small.leading) + 1;
  if (lines.length > maxLines) {
    // §9: never change the wording, never drop a line — a metrics disagreement re-derives the geometry
    throw new Error('The attribution footer no longer fits its zone; re-derive the §16.4 footer geometry.');
  }
  const centreX = X0 + zoneW / 2;
  lines.forEach((l, i) => {
    ops.push(text(centreX - textWidth(l.pieces, TYPE.footer) / 2, geo.h - 34 + i * TYPE.small.leading, TYPE.footer, l.pieces, 'g50'));
  });
  // the page label: “{name ≤ 12 chars, …}” · p N of M (SS3SB 6.5, black, right-aligned)
  // sliced by code points ([...name]) so an astral character (emoji, rare CJK) is never cut mid-surrogate.
  // §16.3 invariant: 6.5 pt is the smallest text on any page — the label never shrinks below TYPE.footer;
  // a wide name truncates harder instead, and the page numbers never truncate (CR S2 LOW-1).
  const nameCps = [...view.name];
  const labelFor = (short: string) => `“${short}” · p ${label} of ${total}`;
  const fitsAt = (short: string) => textWidth(classify(labelFor(short), 'semibold'), TYPE.footer) <= 90;
  let short = nameCps.length > 12 ? `${nameCps.slice(0, 11).join('')}…` : view.name;
  if (short === '') short = '—';
  while (short !== '—' && !fitsAt(short)) {
    const cps = [...short];
    const keep = cps[cps.length - 1] === '…' ? cps.slice(0, -2) : cps.slice(0, -1);
    short = keep.length === 0 ? '—' : `${keep.join('')}…`;
  }
  log.pieces(short, 'semibold', 'character name');
  const fit = fitOneLine(labelFor(short), 90, { base: TYPE.footer, floor: TYPE.footer, step: 0.5, role: 'semibold' });
  ops.push(text(right - textWidth(fit.pieces, fit.size), geo.h - 26, fit.size, fit.pieces));
  return ops;
}
