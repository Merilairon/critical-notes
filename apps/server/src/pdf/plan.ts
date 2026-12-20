/**
 * The layout pass (docs/design/character-sheet-pdf.md §4–§7, §11): a pure function of the sheet view that
 * fits every box (the §7.1 ladder), queues what does not fit, paginates the continuation pages in the
 * fixed section order (§7.3), applies the `pages` selection with server-side clamping (C0.5 §8), and only
 * then numbers every page ("p N of M", §9) and resolves the overflow markers ("continued on page N").
 * The output is draw-op data (layout.ts) — no pdf-lib object exists yet, so the plan is cheap to build
 * and byte-deterministic; the render pass (render.ts) executes it unchanged.
 *
 * Continuation model (§7.3): each content page owns its continuation pages. A continuation page is a
 * vertical stack of section blocks with a 12 pt gap; list-type sections lay their rows out in the two
 * §7.3 columns (x 0 and x 264, w 256 each, filling column 1 then column 2, then the next page), prose
 * sections span the full 520 pt width. A section that reaches the page bottom continues on the next
 * continuation page under the same heading. Species traits and weapon mastery rows are not in §7.3's
 * fixed section list; their (payload-bounded, rare) overflow continues under their own headings right
 * after "EXTRA FEATURES", before the page-3 sections — a documented extension of the fixed order.
 *
 * Release 1.6 (P3.1, owner D16–D22 + D33/D34): the page-1 stack is [104, 260, 78, 104, 40, 96] — the
 * identity band's write-in row (+36) and the shared stats slot (−36) cancel, so every row below keeps
 * its 1.5 y; the stats row branches on ruleset.features.groupedStats (§4.2a list / §4.2b grouped);
 * CB-5's label is ruleset.terminology.inspiration (D20); attacks carry the combined Bonus / DC column
 * (L5); page 2 carries the §5.1 write-in row and moves extra features down (4 flex gaps). render.ts,
 * draw.ts, layout.ts, text.ts and fonts.ts are untouched — the op model covers the revised spec.
 */
import type { Ink, Op, PaperSize } from './layout';
import {
  TYPE,
  boxBorder,
  caps,
  emptyShape,
  geometry,
  hairline,
  labelPieces,
  markerExpertise,
  markerHalf,
  markerProficient,
  rowTops,
  separator,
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
  LEGEND,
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
import type { PdfView, ViewCastingClass, ViewSpellList, ViewSpell } from './view';
import { ABILITY_NAMES, PASSIVE_NAMES, PASSIVE_ROWS, SAVE_NAMES, SAVE_ROWS, SKILL_NAMES, SKILL_ROWS, SKILLS_BY_ABILITY } from './view';

const CONTENT_W = 520;
const CONT_COL_X = [0, 264] as const;
const CONT_COL_W = 256;
const CONT_BODY_TOP = 44;
const CONT_GAP = 12;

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
  | { kind: 'list'; lines: FlowLine[]; atomic?: boolean; keepNext?: boolean } // the two §7.3 columns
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

const fmtSigned = (n: number | null): string => (n === null ? '' : n >= 0 ? `+${n}` : `${n}`);

const run = (pieces: Piece[], size: number, ink?: Ink): FlowRun => ({ pieces, size, ...(ink ? { ink } : {}) });
const flowLine = (runs: FlowRun[], leading: number, indent = 0): FlowLine => ({ runs, leading, indent });

function boxLabel(ops: Op[], x: number, y: number, w: number, label: string): void {
  // §3.2 box labels: SS3SB 7 caps at the top; a label wider than the box wraps to two centred lines
  const size = TYPE.boxLabel.size;
  const pieces = labelPieces(label);
  if (textWidth(pieces, size) <= w) {
    ops.push(text(x + (w - textWidth(pieces, size)) / 2, y + size, size, pieces));
    return;
  }
  const words = label.split(' ');
  const mid = Math.ceil(words.length / 2);
  const l1 = labelPieces(words.slice(0, mid).join(' '));
  const l2 = labelPieces(words.slice(mid).join(' '));
  ops.push(text(x + (w - textWidth(l1, size)) / 2, y + size, size, l1));
  ops.push(text(x + (w - textWidth(l2, size)) / 2, y + size + TYPE.boxLabel.leading, size, l2));
}

function sectionHeading(ops: Op[], x: number, y: number, title: string): void {
  ops.push(text(x, y + TYPE.heading.size, TYPE.heading.size, labelPieces(title), 'k', TYPE.heading.tracking));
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

// ---- page 1 (§4) ----

function planPage1(view: PdfView, size: PaperSize, log: RenderLog, descriptions: 'on' | 'off'): ContentPlan {
  const geo = geometry(size);
  // 1.6 §4: [104, 260, 78, 104, 40, 96] — identity +36 / stats −36 cancel, rows below keep their 1.5 y
  const tops = rowTops([104, 260, 78, 104, 40, 96], geo.flex(5));
  const ops: Op[] = [];
  const sections: ContSection[] = [];
  const markers: ContentPlan['markers'] = [];
  const fullValues: { label: string; value: string }[] = [];

  // Identity band (§4.1). ID-1's ladder is §7.2's name ladder; ID-2…ID-6 shrink to 8 pt then truncate.
  ops.push(boxBorder(0, tops[0]!, CONTENT_W, 68));
  boxLabel(ops, 2, tops[0]! + 2, 204, IDENTITY_LABELS.name);
  const name = fitName(view.name, log);
  if (name.truncated) fullValues.push({ label: FULL_NAME_HEADING, value: view.name });
  placeFittedName(ops, 0, tops[0]!, 208, 68, name);
  const idFields: { x: number; y: number; w: number; label: string; value: string; field: string }[] = [
    { x: 216, y: tops[0]!, w: 176, label: IDENTITY_LABELS.classes, value: view.classLine, field: 'classes & level' },
    { x: 400, y: tops[0]!, w: 120, label: IDENTITY_LABELS.player, value: view.player, field: 'player' },
    { x: 216, y: tops[0]! + 36, w: 120, label: view.ruleset.terminology.race, value: view.species, field: 'species' },
    { x: 344, y: tops[0]! + 36, w: 112, label: IDENTITY_LABELS.background, value: view.background, field: 'background' },
    { x: 464, y: tops[0]! + 36, w: 56, label: IDENTITY_LABELS.alignment, value: view.alignment, field: 'alignment' },
  ];
  for (const f of idFields) {
    boxLabel(ops, f.x, f.y + 1, f.w, f.label);
    if (f.value === '') continue;
    const fit = fitted(f.value, f.w - 4, TYPE.classValue, log, f.field);
    if (fit.truncated) fullValues.push({ label: f.label, value: f.value });
    ops.push(text(f.x + 2, f.y + 26, fit.size, fit.pieces));
  }
  // §4.1 row 3 (owner D33, release 1.6): ID-7/ID-8 blank write-in boxes — always printed empty (the
  // payload carries neither value, verified at v1.5.3); no ladder, no overflow, never in fullValues.
  const wr = tops[0]! + 72;
  ops.push(boxBorder(0, wr, 256, 32), boxBorder(264, wr, 256, 32));
  ops.push(text(6, wr + 8, TYPE.boxLabel.size, labelPieces(IDENTITY_LABELS.size)));
  ops.push(hairline(6, wr + 24, 250, wr + 24));
  ops.push(text(270, wr + 8, TYPE.boxLabel.size, labelPieces(IDENTITY_LABELS.experiencePoints)));
  ops.push(hairline(270, wr + 24, 514, wr + 24));

  // Stats row (§4.2, owner D16): two layouts behind ruleset.features.groupedStats in one shared slot
  const st = tops[1]!;
  if (view.ruleset.features.groupedStats) planStatsGrouped(ops, st, view, log);
  else planStatsList(ops, st, view, log);

  // Combat row (§4.3): label at top, value centred below
  const cb = tops[2]!;
  // §4.3 combat row (1.6): seven boxes — x {0, 72, 144, 216, 288, 360, 464}, widths
  // {64, 64, 64, 64, 64, 96, 56}, all h 78. CB-5's label is the ruleset's inspiration term (D20).
  const cbBoxes: [number, number][] = [[0, 64], [72, 64], [144, 64], [216, 64], [288, 64], [360, 96], [464, 56]];
  for (const [x, w] of cbBoxes) ops.push(boxBorder(x, cb, w, 78));
  const bigValue = (x: number, w: number, value: string, byHand: boolean, field: string): void => {
    if (value === '') return;
    const pieces = log.pieces(value, 'regular', field);
    ops.push(text(x + (w - textWidth(pieces, TYPE.bigValue)) / 2, cb + 58, TYPE.bigValue, pieces));
    if (byHand) ops.push({ op: 'triangle', x: x + w - 12, y: cb + 66, size: 4, fill: false });
  };
  boxLabel(ops, 0, cb + 2, 64, PAGE1_LABELS.armourClass);
  if (view.ac !== null) bigValue(0, 64, String(view.ac), view.acByHand, 'armour class');
  boxLabel(ops, 72, cb + 2, 64, PAGE1_LABELS.initiative);
  bigValue(72, 64, fmtSigned(view.initiativeBonus), view.initiativeByHand, 'initiative');
  boxLabel(ops, 144, cb + 2, 64, PAGE1_LABELS.speed);
  if (view.speed !== null) bigValue(144, 64, `${view.speed} ft`, false, 'speed');
  boxLabel(ops, 216, cb + 2, 64, PAGE1_LABELS.proficiencyBonus);
  if (view.proficiencyBonus !== null) bigValue(216, 64, fmtSigned(view.proficiencyBonus), false, 'proficiency bonus');
  // CB-5: ruleset data (D20) — caps(terminology.inspiration). boxLabel wraps a
  // wide label to two lines; the write-in square is centred in the space beneath the label.
  const inspirationLabel = caps(view.ruleset.terminology.inspiration);
  boxLabel(ops, 288, cb + 2, 64, inspirationLabel);
  const inspirationLines = textWidth(labelPieces(inspirationLabel), TYPE.boxLabel.size) <= 64 ? 1 : 2;
  const inspirationLabelBottom = cb + 2 + TYPE.boxLabel.size + (inspirationLines - 1) * TYPE.boxLabel.leading;
  ops.push(emptyShape(288 + 32, inspirationLabelBottom + (cb + 78 - inspirationLabelBottom) / 2, 12, true));
  boxLabel(ops, 360, cb + 2, 96, PAGE1_LABELS.hitPoints);
  ops.push(text(364, cb + 26, TYPE.rowTotal, labelPieces(`${PAGE1_LABELS.max} ${view.hpMax ?? ''}`.trim())));
  ops.push(text(364, cb + 46, TYPE.boxLabel.size, labelPieces(PAGE1_LABELS.current)));
  ops.push(hairline(360 + 44, cb + 48, 360 + 92, cb + 48));
  ops.push(text(364, cb + 66, TYPE.boxLabel.size, labelPieces(PAGE1_LABELS.temp)));
  ops.push(hairline(360 + 28, cb + 68, 360 + 92, cb + 68));
  boxLabel(ops, 464, cb + 2, 56, PAGE1_LABELS.hitDice);
  if (view.hitDice !== '') {
    log.pieces(view.hitDice, 'regular', 'hit dice');
    const fit = fitOneLine(view.hitDice, 52, { ...TYPE.hitDice, role: 'regular' });
    if (fit.truncated) fullValues.push({ label: PAGE1_LABELS.hitDice.toUpperCase(), value: view.hitDice });
    ops.push(text(464 + (56 - textWidth(fit.pieces, fit.size)) / 2, cb + 58, fit.size, fit.pieces));
  }

  // Attacks (§4.4): four rows; a fifth+ entry stops at the box edge with the marker
  const at = tops[3]!;
  ops.push(boxBorder(0, at, 344, 104), boxBorder(352, at, 168, 104));
  sectionHeading(ops, 4, at, PAGE1_LABELS.attacks);
  // §4.4 (1.6, L5): columns re-proportioned — x {4, 120, 180, 274}, widths {112, 56, 90, 66}; the
  // bonus column head reads 'BONUS / DC'. Save DCs do not ride in derived.attacks[].bonus (the
  // validator builds attacks from equipment weapons only), so the column prints the payload as-is.
  const colX = [4, 120, 180, 274];
  const colW = [112, 56, 90, 66];
  for (let c = 0; c < 4; c++) ops.push(text(colX[c]!, at + 26, TYPE.boxLabel.size, labelPieces(ATTACK_COLUMNS[c]!)));
  if (view.attacks.length > 4) {
    // §4.4's marker slot (y 566) needs the rows tightened when the list overflows; rows never overlap the marker
    for (let i = 0; i < 4; i++) attackRow(ops, at + 28 + 11 + i * 16, view.attacks[i]!, colX, colW, log);
    markers.push({ section: 'attacks', x: 4, y: at + 100 });
    sections.push(attacksSection(view.attacks.slice(4), log));
  } else {
    for (let i = 0; i < view.attacks.length; i++) attackRow(ops, at + 28 + 13 + i * 18, view.attacks[i]!, colX, colW, log);
  }
  planTrackingBand(ops, at, view);

  // Proficiencies & languages (§4.6): two wrapped lines, §7.1 ladder
  const pl = tops[4]!;
  ops.push(boxBorder(0, pl, CONTENT_W, 40));
  sectionHeading(ops, 4, pl, PAGE1_LABELS.proficiencies);
  const profText = [...view.proficiencies.armour, ...view.proficiencies.weapons, ...view.proficiencies.tools, ...view.proficiencies.languages]
    .filter((s) => s !== '')
    .join(', ');
  if (profText !== '') {
    log.pieces(profText, 'regular', 'proficiencies');
    const fit = fitProse(profText, { width: 512, maxLines: 2, base: TYPE.rowName, floor: TYPE.body.floor, step: 0.5, role: 'regular' });
    if (fit.rest.length === 0) {
      fit.lines.forEach((l, i) => ops.push(text(4, pl + 22 + i * 11, fit.size, l.pieces)));
    } else {
      // overflow: the two lines tighten to leading 10 so the marker line fits inside the 40 pt box
      fit.lines.forEach((l, i) => ops.push(text(4, pl + 20 + i * 10, fit.size, l.pieces)));
      markers.push({ section: 'proficiencies', x: 4, y: pl + 37.5 });
      sections.push(proficienciesSection(fit.rest, log));
    }
  }

  // Equipment & features (§4.7)
  const eq = tops[5]!;
  ops.push(boxBorder(0, eq, 168, 96), boxBorder(176, eq, 344, 96));
  sectionHeading(ops, 4, eq, PAGE1_LABELS.equipment);
  const eqRows = view.equipment.length > 6 ? view.equipment.slice(0, 6) : view.equipment;
  for (let i = 0; i < eqRows.length; i++) {
    const item = eqRows[i]!;
    const value = item.count !== null && item.count !== 1 ? `${item.name} ×${item.count}` : item.name;
    ops.push(text(4, eq + 24 + i * 10, TYPE.rowName, log.pieces(value, 'regular', 'equipment')));
  }
  const coinParts: string[] = [];
  for (const [key, short] of [['pp', 'pp'], ['gp', 'gp'], ['ep', 'ep'], ['sp', 'sp'], ['cp', 'cp']] as const) {
    if (view.coins[key] > 0) coinParts.push(`${view.coins[key]} ${short}`);
  }
  ops.push(text(4, eq + 84, TYPE.rowName, log.pieces(coinParts.join(' · '), 'regular', 'coins')));
  if (view.equipment.length > 6) {
    markers.push({ section: 'equipment', x: 4, y: eq + 93 });
    sections.push(equipmentSection(view.equipment.slice(6), log));
  }
  sectionHeading(ops, 180, eq, PAGE1_LABELS.features);
  if (view.features.length > 7) {
    for (let i = 0; i < 6; i++) featureRow(ops, 180, eq + 24 + i * 11, view.features[i]!, log);
    markers.push({ section: 'features', x: 180, y: eq + 24 + 6 * 11 });
    sections.push(featuresSection(view.features.slice(6), log, descriptions));
  } else {
    for (let i = 0; i < view.features.length; i++) featureRow(ops, 180, eq + 24 + i * 11, view.features[i]!, log);
  }

  orderSections(sections, ['features', 'attacks', 'proficiencies', 'equipment']);
  return { ops, sections, fullValues, markers };
}

/**
 * §4.2a (owner D16, flag false — the list layout): the 1.5 arrangement, re-proportioned into the shared
 * 260 pt slot (y st..st+260). Type sizes unchanged; only box heights and row pitches tightened.
 */
function planStatsList(ops: Op[], st: number, view: PdfView, log: RenderLog): void {
  ops.push(boxBorder(0, st, 168, 260), boxBorder(176, st, 168, 164), boxBorder(176, st + 172, 168, 88), boxBorder(352, st, 168, 260));
  sectionHeading(ops, 4, st, PAGE1_LABELS.abilityScores);
  const abilityX = [0, 88];
  // §4.2a ST-1: six boxes 80 × 76 at x {0, 88}, y offsets {20, 100, 180} — an 80 pt pitch (76 box + 4 gap)
  const abilityY = [st + 20, st + 100, st + 180];
  let ai = 0;
  for (const key of SAVE_ROWS) {
    const bx = abilityX[ai % 2]!;
    const by = abilityY[Math.floor(ai / 2)]!;
    ops.push(boxBorder(bx, by, 80, 76));
    // name, score and modifier are centred on the box centreline (x = bx + 40)
    const cx = bx + 40;
    const name = labelPieces(ABILITY_NAMES[key]);
    ops.push(text(cx - textWidth(name, 8) / 2, by + 12, 8, name));
    const score = view.abilities[key];
    if (typeof score === 'number') {
      const scorePieces = log.pieces(String(score), 'regular', 'ability score');
      ops.push(text(cx - textWidth(scorePieces, TYPE.bigValue) / 2, by + 50, TYPE.bigValue, scorePieces));
      const modPieces = log.pieces(fmtSigned(Math.floor((score - 10) / 2)), 'regular', 'ability modifier');
      ops.push(text(cx - textWidth(modPieces, TYPE.abilityMod) / 2, by + 70, TYPE.abilityMod, modPieces));
    }
    ai++;
  }
  sectionHeading(ops, 180, st, PAGE1_LABELS.savingThrows);
  for (let i = 0; i < SAVE_ROWS.length; i++) {
    const key = SAVE_ROWS[i]!;
    const top = st + 18 + i * 24;
    if (view.saveProficiency[key] === true) proficiencyMarker(ops, 184, top + 12, 'proficient');
    ops.push(text(196, top + 16, TYPE.rowName, log.pieces(SAVE_NAMES[key], 'regular', 'saving throw')));
    const total = view.saves[key];
    if (typeof total === 'number') {
      const pieces = labelPieces(String(total));
      ops.push(text(176 + 160 - textWidth(pieces, TYPE.rowTotal), top + 16, TYPE.rowTotal, pieces));
    }
  }
  sectionHeading(ops, 180, st + 172, PAGE1_LABELS.passiveScores);
  for (let i = 0; i < PASSIVE_ROWS.length; i++) {
    const key = PASSIVE_ROWS[i]!;
    const top = st + 190 + i * 22;
    ops.push(text(184, top + 15, TYPE.rowName, log.pieces(PASSIVE_NAMES[key], 'regular', 'passive score')));
    const total = view.passives[key];
    if (typeof total === 'number') {
      const pieces = labelPieces(String(total));
      ops.push(text(176 + 160 - textWidth(pieces, TYPE.rowTotal), top + 15, TYPE.rowTotal, pieces));
    }
  }
  sectionHeading(ops, 356, st, PAGE1_LABELS.skills);
  for (let i = 0; i < SKILL_ROWS.length; i++) {
    const key = SKILL_ROWS[i]!;
    const top = st + 18 + i * 12.5;
    proficiencyMarker(ops, 360, top + 6.5, view.skillProficiency[key] ?? 'none');
    ops.push(text(368, top + 10, TYPE.rowName, log.pieces(SKILL_NAMES[key], 'regular', 'skill')));
    const total = view.skills[key];
    if (typeof total === 'number') {
      const pieces = labelPieces(String(total));
      ops.push(text(352 + 160 - textWidth(pieces, TYPE.rowTotal), top + 10, TYPE.rowTotal, pieces));
    }
  }
  // the §3.3 legend: the same vector shapes + the legend words, 6.5 pt (1.6: baseline st + 250)
  const legendY = st + 250;
  ops.push(markerProficient(356, legendY - 2));
  ops.push(...markerHalf(418, legendY - 2));
  ops.push(...markerExpertise(478, legendY - 2));
  // each word starts past its own marker's edge (marker.x + d/2 + 4), so no word can touch a shape
  const legendWords: [number, number, string][] = [
    [356, 4, LEGEND.proficient],
    [418, 5, LEGEND.half],
    [478, 6.5, LEGEND.expertise],
  ];
  for (const [mx, d, word] of legendWords) {
    const pieces = [{ text: word, kind: 'ss3' as const, role: 'regular' as const }];
    ops.push(text(mx + d / 2 + 4, legendY, TYPE.small.size, pieces));
  }
}

/**
 * §4.2b (owner D16, flag true — the grouped layout): each ability box carries its own save and governing skills.
 * Two grid rows (h 96 / h 124) on the 168 pt spans plus the passive strip (h 24) — st..st+260 total.
 */
function planStatsGrouped(ops: Op[], st: number, view: PdfView, log: RenderLog): void {
  const rowTop = [st, st + 104];
  const rowH = [96, 124];
  SAVE_ROWS.forEach((key, i) => {
    planAbilityGroup(ops, [0, 176, 352][i % 3]!, rowTop[Math.floor(i / 3)]!, rowH[Math.floor(i / 3)]!, key, view, log);
  });
  // the passive strip: the same three passives as the list layout's ST-3, values unchanged (§4.2b)
  const stripLabels = [PAGE1_LABELS.passivePerception, PAGE1_LABELS.passiveInvestigation, PAGE1_LABELS.passiveInsight];
  PASSIVE_ROWS.forEach((key, i) => {
    const bx = [0, 176, 352][i]!;
    const top = st + 236;
    ops.push(boxBorder(bx, top, 168, 24));
    ops.push(text(bx + 6, top + 16, TYPE.boxLabel.size, labelPieces(stripLabels[i]!)));
    const total = view.passives[key];
    if (typeof total === 'number') {
      const pieces = labelPieces(String(total));
      ops.push(text(bx + 162 - textWidth(pieces, TYPE.rowTotal), top + 16, TYPE.rowTotal, pieces));
    }
  });
}

/**
 * §4.2b group anatomy (w 168): header h 34 (ability name, then score + modifier on one baseline),
 * a G50 hairline, one save row h 16, then one skill row h 13 per governing skill. Content is
 * top-aligned; boxes in a grid row share the row height, so shorter groups keep whitespace below.
 */
function planAbilityGroup(
  ops: Op[],
  bx: number,
  top: number,
  h: number,
  key: (typeof SAVE_ROWS)[number],
  view: PdfView,
  log: RenderLog,
): void {
  ops.push(boxBorder(bx, top, 168, h));
  const name = labelPieces(caps(SAVE_NAMES[key]));
  ops.push(text(bx + (168 - textWidth(name, 8)) / 2, top + 12, 8, name));
  const score = view.abilities[key];
  if (typeof score === 'number') {
    const scorePieces = log.pieces(String(score), 'regular', 'ability score');
    const modPieces = log.pieces(fmtSigned(Math.floor((score - 10) / 2)), 'regular', 'ability modifier');
    const pairW = textWidth(scorePieces, TYPE.bigValue) + 4 + textWidth(modPieces, TYPE.abilityMod);
    const startX = bx + (168 - pairW) / 2;
    ops.push(text(startX, top + 30, TYPE.bigValue, scorePieces));
    ops.push(text(startX + textWidth(scorePieces, TYPE.bigValue) + 4, top + 30, TYPE.abilityMod, modPieces));
  }
  ops.push(hairline(bx + 8, top + 34, bx + 160, top + 34));
  // save row h 16
  if (view.saveProficiency[key] === true) proficiencyMarker(ops, bx + 8, top + 42, 'proficient');
  ops.push(text(bx + 18, top + 46, TYPE.rowName, labelPieces(PAGE1_LABELS.save, 'regular')));
  const saveTotal = view.saves[key];
  if (typeof saveTotal === 'number') {
    const pieces = labelPieces(String(saveTotal));
    ops.push(text(bx + 160 - textWidth(pieces, TYPE.rowTotal), top + 46, TYPE.rowTotal, pieces));
  }
  // one skill row h 13 per governing skill (SKILLS_BY_ABILITY — mechanics data, §4.2b)
  SKILLS_BY_ABILITY[key].forEach((skillKey, i) => {
    const rowTop = top + 50 + i * 13;
    proficiencyMarker(ops, bx + 8, rowTop + 6.5, view.skillProficiency[skillKey] ?? 'none');
    ops.push(text(bx + 18, rowTop + 10, TYPE.rowName, log.pieces(SKILL_NAMES[skillKey], 'regular', 'skill')));
    const total = view.skills[skillKey];
    if (typeof total === 'number') {
      const pieces = labelPieces(String(total));
      ops.push(text(bx + 160 - textWidth(pieces, TYPE.rowTotal), rowTop + 10, TYPE.rowTotal, pieces));
    }
  });
}

function attackRow(ops: Op[], baseline: number, a: ViewAttackRow, colX: number[], colW: number[], log: RenderLog): void {
  const cells: [string, string, number][] = [
    [a.name, 'attack name', 0],
    [a.bonus, 'attack bonus', 1],
    [a.damage, 'attack damage', 2],
    [a.notes, 'attack notes', 3],
  ];
  for (const [value, field, c] of cells) {
    if (value === '') continue;
    log.pieces(value, 'regular', field);
    const fit = fitOneLine(value, colW[c]! - 2, { base: TYPE.attackRow.base, floor: TYPE.attackRow.floor, step: TYPE.attackRow.step, role: 'regular' });
    ops.push(text(colX[c]!, baseline, fit.size, fit.pieces));
  }
}

type ViewAttackRow = { name: string; bonus: string; damage: string; notes: string };

function featureRow(ops: Op[], x: number, baseline: number, f: { name: string; level: number | null }, log: RenderLog): void {
  let cx = x;
  if (f.level !== null) {
    const tag = labelPieces(LEVEL_TAG(f.level));
    ops.push(text(cx, baseline, 8, tag));
    cx += textWidth(tag, 8) + 4;
  }
  ops.push(text(cx, baseline, TYPE.body.base, log.pieces(f.name, 'regular', 'feature name')));
}

/** §4.5: the play-tracking band — everything prints blank (D5/D14); N exhaustion squares from the ruleset. */
function planTrackingBand(ops: Op[], at: number, view: PdfView): void {
  const x0 = 358; // inner padding 6 (content spans 358–514)
  ops.push(text(x0, at + 10, TYPE.heading.size, labelPieces(PAGE1_LABELS.atTheTable), 'k', TYPE.heading.tracking));
  const note = wrapText(TRACKING_NOTE, 156, TYPE.small.size, 'regular').lines;
  note.forEach((l, i) => ops.push(text(x0, at + 12 + 8 + i * TYPE.small.leading, TYPE.small.size, l.pieces)));
  // death saves — §4.5 places the label box at y 494–502 (baseline at its bottom, the row
  // convention); 1.5 drew the baseline at at + 30, overprinting the snapshot note's second line
  // (found by the P4.1 golden-image evidence, brought back to the signed grid)
  ops.push(text(x0, at + 36, TYPE.boxLabel.size, labelPieces(PAGE1_LABELS.deathSaves)));
  for (let i = 0; i < 3; i++) {
    ops.push(emptyShape(414 + i * 12, at + 32.5, 9, false));
    ops.push(emptyShape(458 + i * 12, at + 32.5, 9, true));
  }
  ops.push(text(426, at + 45, TYPE.small.size, labelPieces(PAGE1_LABELS.success, 'regular')));
  ops.push(text(470, at + 45, TYPE.small.size, labelPieces(PAGE1_LABELS.failure, 'regular')));
  // conditions
  ops.push(text(x0, at + 58, TYPE.boxLabel.size, labelPieces(PAGE1_LABELS.conditions)));
  ops.push(hairline(412, at + 61, 514, at + 61));
  // exhaustion: N = ruleset.character.exhaustionCap (§10) — the PDF reads the number, never the model
  ops.push(text(x0, at + 74, TYPE.boxLabel.size, labelPieces(PAGE1_LABELS.exhaustion)));
  const cap = view.ruleset.character.exhaustionCap;
  for (let i = 0; i < cap; i++) {
    ops.push(emptyShape(416.5 + i * 10, at + 70.5, 9, true));
    ops.push(text(416.5 + i * 10, at + 82.5, TYPE.small.size, labelPieces(String(i + 1), 'regular')));
  }
  // concentration
  ops.push(text(x0, at + 92, TYPE.boxLabel.size, labelPieces(PAGE1_LABELS.concentration)));
  ops.push(hairline(424, at + 95, 514, at + 95));
}

/** §7.2's name ladder: 20 pt one line → shrink in 1 pt steps to 10 → up to 3 lines at 10/12. */
function fitName(value: string, log: RenderLog): { lines: { pieces: Piece[]; size: number }[]; truncated: boolean } {
  if (value === '') return { lines: [], truncated: false };
  log.pieces(value, 'regular', 'character name');
  for (let size = TYPE.name.base; size >= TYPE.name.floor; size -= TYPE.name.step) {
    const pieces = classify(value, 'regular');
    if (textWidth(pieces, size) <= 208) return { lines: [{ pieces, size }], truncated: false };
  }
  const wrapped = wrapText(value, 208, TYPE.name.floor, 'regular', 3);
  if (wrapped.rest.length === 0) {
    return { lines: wrapped.lines.map((l) => ({ pieces: l.pieces, size: TYPE.name.floor })), truncated: false };
  }
  // beyond three lines (impossible under the sheet's 80-char cap, but honest if it ever happens):
  // truncate the third line with "…" — the full name prints in the full-values block
  const lines = wrapped.lines.slice(0, 3).map((l) => ({ pieces: l.pieces, size: TYPE.name.floor }));
  const last = lines[lines.length - 1]!;
  const fit = fitOneLine(piecesText(last.pieces), 204, { base: TYPE.name.floor, floor: TYPE.name.floor, step: 1, role: 'regular' });
  lines[lines.length - 1] = { pieces: fit.pieces, size: TYPE.name.floor };
  return { lines, truncated: true };
}

const piecesText = (pieces: Piece[]): string => pieces.map((p) => p.text).join('');

function placeFittedName(ops: Op[], x: number, top: number, w: number, h: number, fitted: { lines: { pieces: Piece[]; size: number }[] }): void {
  if (fitted.lines.length === 0) return;
  const blockH = fitted.lines.length === 1 ? TYPE.name.leading : (fitted.lines.length - 1) * 12 + TYPE.name.leading;
  let baseline = top + 12 + 8 + (h - 20 - blockH) / 2 + TYPE.name.leading - 4;
  for (const l of fitted.lines) {
    ops.push(text(x + (w - textWidth(l.pieces, l.size)) / 2, baseline, l.size, l.pieces));
    baseline += fitted.lines.length === 1 ? 0 : 12;
  }
}

// ---- page 2 (§5) ----

function planPage2(view: PdfView, size: PaperSize, log: RenderLog): ContentPlan {
  const geo = geometry(size);
  const tops = rowTops([132, 188, 156, 96, 118], geo.flex(4));
  const ops: Op[] = [];
  const sections: ContSection[] = [];
  const markers: ContentPlan['markers'] = [];
  const raceHeading = `${view.ruleset.terminology.race.toUpperCase()} TRAITS`;

  // Row 1 (§5): SP-1 widens to 520 only when neither SP-2 nor SP-3 prints (the fill rule)
  const hasOriginFeat = view.ruleset.features.backgroundFeat;
  const hasMastery = view.ruleset.features.weaponMastery;
  const r1 = tops[0]!;
  const sp1W = hasOriginFeat || hasMastery ? 256 : 520;
  ops.push(boxBorder(0, r1, sp1W, 132));
  sectionHeading(ops, 4, r1, raceHeading);
  const traitRows = Math.floor((132 - 16 - 2) / 11);
  const traitsFit = view.speciesTraits.slice(0, traitRows);
  for (let i = 0; i < traitsFit.length; i++) {
    ops.push(text(4, r1 + 16 + 8 + i * 11, TYPE.body.base, log.pieces(traitsFit[i]!, 'regular', 'species trait')));
  }
  if (view.speciesTraits.length > traitRows) {
    markers.push({ section: 'speciesTraits', x: 4, y: r1 + 16 + 8 + traitRows * 11 });
    sections.push(listNamesSection('speciesTraits', SECTION_TITLES.speciesTraits === 'SPECIES TRAITS' ? raceHeading : raceHeading, view.speciesTraits.slice(traitRows), log, 'species trait'));
  }
  if (hasOriginFeat) {
    ops.push(boxBorder(264, r1, 120, 132));
    sectionHeading(ops, 268, r1, PAGE2_LABELS.originFeat);
    if (view.originFeat) {
      const nameFit = fitted(view.originFeat.name, 112, { base: TYPE.body.base, floor: TYPE.body.floor, step: 0.5 }, log, 'origin feat', 'semibold');
      ops.push(text(268, r1 + 28, nameFit.size, nameFit.pieces));
      if (view.originFeat.source !== '') {
        ops.push(text(268, r1 + 40, TYPE.columnHead, log.pieces(view.originFeat.source, 'regular', 'origin feat source')));
      }
    }
  }
  if (hasMastery) {
    ops.push(boxBorder(392, r1, 128, 132));
    sectionHeading(ops, 396, r1, PAGE2_LABELS.weaponMastery);
    const masteryRows = Math.floor((132 - 16 - 2) / 11);
    const rows = view.weaponMastery.slice(0, masteryRows);
    for (let i = 0; i < rows.length; i++) {
      const m = rows[i]!;
      const value = `${m.weapon} — ${m.mastery !== '' ? m.mastery : BY_HAND}`;
      ops.push(text(396, r1 + 16 + 8 + i * 11, TYPE.rowName, log.pieces(value, 'regular', 'weapon mastery')));
    }
    if (view.weaponMastery.length > masteryRows) {
      markers.push({ section: 'weaponMastery', x: 396, y: r1 + 16 + 8 + masteryRows * 11 });
      sections.push(listNamesSection('weaponMastery', PAGE2_LABELS.weaponMastery, view.weaponMastery.slice(masteryRows).map((m) => `${m.weapon} — ${m.mastery !== '' ? m.mastery : BY_HAND}`), log, 'weapon mastery'));
    }
  }

  // Row 2 (§5): background and personality
  const r2 = tops[1]!;
  ops.push(boxBorder(0, r2, 256, 188), boxBorder(264, r2, 256, 188));
  sectionHeading(ops, 4, r2, PAGE2_LABELS.background);
  let by = r2 + 16;
  if (view.background !== '') {
    const bgName = fitted(view.background, 248, { base: TYPE.heading.size, floor: TYPE.body.floor, step: 0.5 }, log, 'background name', 'semibold');
    ops.push(text(4, by + 10, bgName.size, bgName.pieces));
    by += 16;
  }
  if (view.backgroundAbilityIncreases !== null) {
    ops.push(text(4, by + 9, TYPE.body.base, [
      ...labelPieces(`${BACKGROUND_ABILITIES} `, 'semibold'),
      ...log.pieces(view.backgroundAbilityIncreases, 'regular', 'background ability increases'),
    ]));
    by += 14;
  }
  if (view.backgroundText !== '') {
    const avail = r2 + 188 - by - 4;
    const placed = fitProseBox(ops, 4, by, 248, avail, view.backgroundText, log, 'background text');
    if (placed.rest.length > 0) {
      markers.push({ section: 'background', x: 4, y: placed.markerY });
      sections.push(proseSection('background', SECTION_TITLES.background, [placed.rest], log));
    }
  }
  sectionHeading(ops, 268, r2, PAGE2_LABELS.personality);
  const personalityOverflow = planPersonality(ops, 268, r2, 256 - 8, 188 - 16 - 4, view, log);
  if (personalityOverflow.length > 0) {
    markers.push({ section: 'personality', x: 268, y: r2 + 188 - 7 });
    sections.push({ id: 'personality', units: personalityOverflow });
  }

  // Row 3 (§5): appearance and allies
  const r3 = tops[2]!;
  ops.push(boxBorder(0, r3, 256, 156), boxBorder(264, r3, 256, 156));
  sectionHeading(ops, 4, r3, PAGE2_LABELS.appearance);
  if (view.appearance !== '') {
    const placed = fitProseBox(ops, 4, r3 + 16, 248, 156 - 16 - 4, view.appearance, log, 'appearance');
    if (placed.rest.length > 0) {
      markers.push({ section: 'appearance', x: 4, y: placed.markerY });
      sections.push(proseSection('appearance', SECTION_TITLES.appearance, [placed.rest], log));
    }
  }
  sectionHeading(ops, 268, r3, PAGE2_LABELS.allies);
  if (view.allies !== '') {
    const placed = fitProseBox(ops, 268, r3 + 16, 248, 156 - 16 - 4, view.allies, log, 'allies');
    if (placed.rest.length > 0) {
      markers.push({ section: 'allies', x: 268, y: placed.markerY });
      sections.push(proseSection('allies', SECTION_TITLES.allies, [placed.rest], log));
    }
  }

  // Row 4 (§5.1, owner D18/D19): the write-in row — physical description, treasure, attunement.
  // All blank write-in lines (no payload field exists for any of them, verified at v1.5.3).
  planWriteInRow(ops, tops[3]!);

  // Row 5 (§5): extra features (the free-text field, never FT-1's overflow); h 118 since 1.6
  const r4 = tops[4]!;
  ops.push(boxBorder(0, r4, CONTENT_W, 118));
  sectionHeading(ops, 4, r4, PAGE2_LABELS.extraFeatures);
  if (view.extraFeatures !== '') {
    const placed = fitProseBox(ops, 4, r4 + 16, 512, 118 - 16 - 4, view.extraFeatures, log, 'extra features');
    if (placed.rest.length > 0) {
      markers.push({ section: 'extraFeatures', x: 4, y: placed.markerY });
      sections.push(proseSection('extraFeatures', SECTION_TITLES.extraFeatures, [placed.rest], log));
    }
  }

  orderSections(sections, ['background', 'personality', 'appearance', 'allies', 'extraFeatures', 'speciesTraits', 'weaponMastery']);
  return { ops, sections, fullValues: [], markers };
}

/**
 * §5.1 (owner D18/D19, release 1.6): the page-2 write-in row, h 96. Three plain boxes on the
 * 256 + 8 + 128 + 8 + 120 = 520 rhythm. Every entry is a label plus a 0.5 pt G50 hairline — the
 * D14 write-in idiom (label box h 8, baseline at its bottom, hairline 3 pt beneath). All lines
 * print blank: no payload field exists for any of these values (verified at v1.5.3); the boxes
 * never overflow and never enter the continuation order (§7.3).
 */
function planWriteInRow(ops: Op[], top: number): void {
  // PD-1 physical description (0, top, 256, 96): six entries in two columns, pitch 24
  ops.push(boxBorder(0, top, 256, 96));
  sectionHeading(ops, 4, top, PAGE2_LABELS.physicalDescription);
  const pdColumns: [number, string[]][] = [
    [8, [PAGE2_LABELS.age, PAGE2_LABELS.height, PAGE2_LABELS.weight]],
    [136, [PAGE2_LABELS.eyes, PAGE2_LABELS.skin, PAGE2_LABELS.hair]],
  ];
  for (const [colX, labels] of pdColumns) {
    labels.forEach((label, i) => {
      const entryTop = top + 18 + i * 24;
      ops.push(text(colX, entryTop + 8, TYPE.boxLabel.size, labelPieces(label)));
      ops.push(hairline(colX, entryTop + 11, colX + 112, entryTop + 11));
    });
  }
  // TR-1 treasure (264, top, 128, 96): four blank hairlines (owner D19, payload-independent)
  ops.push(boxBorder(264, top, 128, 96));
  sectionHeading(ops, 268, top, PAGE2_LABELS.treasure);
  for (let i = 0; i < 4; i++) ops.push(hairline(272, top + 22 + i * 18, 384, top + 22 + i * 18));
  // AT-3 attunement (400, top, 120, 96): three blank hairlines — matching the app's attunement
  // limit (MAX_ATTUNED = 3, packages/shared/src/inventory.ts); no number is printed
  ops.push(boxBorder(400, top, 120, 96));
  sectionHeading(ops, 404, top, PAGE2_LABELS.attunement);
  for (let i = 0; i < 3; i++) ops.push(hairline(408, top + 22 + i * 18, 512, top + 22 + i * 18));
}

/** Fit free text into a box region (§7.1 ladder); returns the marker baseline when the text continues. */
function fitProseBox(
  ops: Op[],
  x: number,
  top: number,
  width: number,
  avail: number,
  value: string,
  log: RenderLog,
  field: string,
): { rest: Piece[]; markerY: number } {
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

/** §5 PS-1: the four personality blocks share one ladder; they shrink together and continue together. */
function planPersonality(ops: Op[], x: number, top: number, width: number, avail: number, view: PdfView, log: RenderLog): FlowUnit[] {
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
        ops.push(text(x, y + 7, TYPE.boxLabel.size, labelPieces(texts[i]!.label)));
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
    if (budget >= labelH + 9) {
      ops.push(text(x, y + 7, TYPE.boxLabel.size, labelPieces(texts[i]!.label)));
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
        rest.push({ kind: 'blockHeading', line: flowLine([run(labelPieces(texts[i]!.label), TYPE.boxLabel.size)], 10) });
        rest.push(proseUnit(piecesText(piecesOfLines(lines.slice(printed)))));
      }
    } else {
      rest.push({ kind: 'blockHeading', line: flowLine([run(labelPieces(texts[i]!.label), TYPE.boxLabel.size)], 10) });
      rest.push(proseUnit(texts[i]!.text));
    }
    units.push(...rest);
  }
  return units;
}

const piecesOfLines = (lines: { pieces: Piece[] }[]): Piece[] => {
  const out: Piece[] = [];
  for (const l of lines) out.push(...l.pieces);
  return out;
};

function proseUnit(text: string): FlowUnit {
  const lines = wrapText(text, CONTENT_W, TYPE.body.base, 'regular').lines;
  return { kind: 'prose', lines: lines.map((l) => flowLine([run(l.pieces, TYPE.body.base)], TYPE.body.leading)) };
}

// ---- page 3 (§6) ----

function planPage3(view: PdfView, size: PaperSize, log: RenderLog, descriptions: 'on' | 'off'): ContentPlan {
  const geo = geometry(size);
  const tops = rowTops([88, 120, 498], geo.flex(2));
  const sc = view.spellcasting!;
  const ops: Op[] = [];
  const sections: ContSection[] = [];
  const markers: ContentPlan['markers'] = [];

  // SC-1: casting stats. A non-caster's granted spells replace the class triplet (§6 existence rule).
  ops.push(boxBorder(0, tops[0]!, CONTENT_W, 88));
  sectionHeading(ops, 4, tops[0]!, PAGE3_LABELS.spellcasting);
  const statBoxes: ViewCastingClass[] = sc.classes.length > 0 ? sc.classes.slice(0, 3) : sc.granted ? [sc.granted] : [];
  const statLabel = (c: ViewCastingClass): string => {
    const name = c.name !== '' ? c.name : sc.classes.length === 0 ? PAGE3_LABELS.grantedSpells : c.name;
    return `${name.toUpperCase()}${c.ability !== '' ? ` · ${c.ability.toUpperCase()}` : ''}`;
  };
  statBoxes.forEach((c, i) => {
    const bx = [0, 176, 352][i]!;
    ops.push(boxBorder(bx, tops[0]! + 16, 168, 62));
    ops.push(text(bx + 4, tops[0]! + 28, 8, labelPieces(statLabel(c))));
    const fields = [c.abilityMod, c.saveDC, c.attackBonus];
    for (let f = 0; f < 3; f++) {
      const fx = bx + 4 + f * 60;
      ops.push(text(fx, tops[0]! + 44, TYPE.boxLabel.size, labelPieces(CASTING_FIELDS[f]!)));
      if (fields[f] !== '') ops.push(text(fx, tops[0]! + 60, 13, log.pieces(fields[f]!, 'regular', 'casting stat')));
    }
  });
  if (sc.classes.length > 3) {
    markers.push({ section: 'castingStats', x: 4, y: tops[0]! + 84 });
    sections.push(castingStatsSection(sc.classes.slice(3), log));
  }

  // SL-1: slots (§6). Standard table = the payload's slot array; the pact box sits beside it when present.
  const standard = sc.slots.some((n) => n > 0);
  const pact = sc.pact;
  const s1 = tops[1]!;
  if (standard || pact) {
    if (standard && !pact) planSlotTable(ops, 0, 520, s1, sc, log);
    else if (standard && pact) {
      planSlotTable(ops, 0, 344, s1, sc, log);
      planPactBox(ops, 352, 168, s1, pact, log);
    } else if (pact) {
      planPactBox(ops, 0, 256, s1, pact, log);
    }
  }

  // SL-2: the spell list, grouped by level, sections per class (§6)
  const s2 = tops[2]!;
  if (sc.lists.length > 0) {
    ops.push(boxBorder(0, s2, CONTENT_W, 498));
    const fitBottom = s2 + 498 - 18; // the last 18 pt belong to the overflow marker when the list continues
    let y = s2 + 16;
    const queue: { heading: string; changeTiming?: string; levels: { label: string; spells: ViewSpell[] }[] }[] = [];
    let overflowed = false;
    for (let li = 0; li < sc.lists.length; li++) {
      const list = sc.lists[li]!;
      if (overflowed) {
        queue.push({ heading: list.heading, changeTiming: list.changeTiming, levels: list.levels.map((g) => ({ label: g.label, spells: g.spells })) });
        continue;
      }
      ops.push(text(4, y + 12, TYPE.heading.size, log.pieces(list.heading, 'semibold', 'spell list heading'), 'k', TYPE.heading.tracking));
      y += 16;
      for (let gi = 0; gi < list.levels.length; gi++) {
        const group = list.levels[gi]!;
        if (y + 14 + 13 > fitBottom) {
          overflowed = true;
          queue.push({
            heading: list.heading,
            changeTiming: list.changeTiming,
            levels: list.levels.slice(gi).map((g) => ({ label: g.label, spells: g.spells })),
          });
          break;
        }
        ops.push(...spellGroupHeadingOps(4, y + 9.5, 516, group.label, group.spells.length, list.changeTiming ?? '', log));
        y += 14;
        log.pieces(group.spells.map((sp) => sp.name).join(', '), 'regular', 'spell name');
        const fit = fitSpellNames(group.spells, 512, y, fitBottom);
        fit.lines.forEach((l) => {
          ops.push(text(4, y + 9.5, TYPE.body.base, l));
          y += TYPE.body.leading + 1;
        });
        if (fit.rest.length > 0) {
          overflowed = true;
          queue.push({
            heading: list.heading,
            changeTiming: list.changeTiming,
            levels: [
              { label: group.label, spells: fit.rest },
              ...list.levels.slice(gi + 1).map((g) => ({ label: g.label, spells: g.spells })),
            ],
          });
          break;
        }
      }
    }
    if (queue.length > 0) {
      markers.push({ section: 'spellList', x: 4, y: s2 + 498 - 8 });
      sections.push(spellListSection(queue, log, descriptions));
    }
  }

  orderSections(sections, ['castingStats', 'spellList']);
  return { ops, sections, fullValues: [], markers };
}

/**
 * §6 SL-2 level-group heading row: the "CANTRIPS (4)"-style label (SS3SB 9.5 caps) on the left, the
 * change-timing label (6.5 pt) right-aligned on the same row — dropped when the payload has none
 * (C0.6 §6: "right the change-timing label"). The timing is fitted to the space that remains left
 * of the right edge (§7.2's one-line ladder), so it can never collide with the label.
 */
function spellGroupHeadingOps(
  x: number,
  baseline: number,
  rightEdge: number,
  label: string,
  count: number,
  changeTiming: string,
  log: RenderLog,
): Op[] {
  const heading = labelPieces(`${label.toUpperCase()} (${count})`);
  const ops: Op[] = [text(x, baseline, TYPE.spellLevelHeading.size, heading)];
  if (changeTiming !== '') {
    log.pieces(changeTiming, 'regular', 'spell change timing');
    const fit = fitOneLine(changeTiming, rightEdge - x - textWidth(heading, TYPE.spellLevelHeading.size) - 8, {
      base: TYPE.small.size,
      floor: TYPE.small.size,
      step: 0.5,
      role: 'regular',
    });
    ops.push(text(rightEdge - textWidth(fit.pieces, fit.size), baseline, fit.size, fit.pieces));
  }
  return ops;
}

/** Wrap comma-joined spell names into whole lines; report the spells that did not fit (whole spells only). */
function fitSpellNames(spells: ViewSpell[], width: number, y: number, bottom: number): { lines: Piece[][]; rest: ViewSpell[] } {
  const sep = classify(', ', 'regular');
  const lines: Piece[][] = [];
  let current: Piece[] = [];
  for (let i = 0; i < spells.length; i++) {
    const pieces = classify(spells[i]!.name, 'regular');
    if (current.length === 0) {
      if (y + TYPE.body.leading > bottom) return { lines, rest: spells.slice(i) };
      current = pieces;
      continue;
    }
    const candidateWidth = textWidth([...current, ...sep, ...pieces], TYPE.body.base);
    if (candidateWidth <= width) {
      current = [...current, ...sep, ...pieces];
      continue;
    }
    lines.push(current);
    y += TYPE.body.leading + 1;
    if (y + TYPE.body.leading > bottom) return { lines, rest: spells.slice(i) };
    current = pieces;
  }
  if (current.length > 0) lines.push(current);
  return { lines, rest: [] };
}

function planSlotTable(ops: Op[], x: number, w: number, top: number, sc: NonNullable<PdfView['spellcasting']>, log: RenderLog): void {
  ops.push(boxBorder(x, top, w, 120));
  const heading = sc.multiclass ? PAGE3_LABELS.slotsCombined : PAGE3_LABELS.slots;
  ops.push(text(x + 4, top + TYPE.heading.size, TYPE.heading.size, labelPieces(heading), 'k', TYPE.heading.tracking));
  const narrow = w < 520;
  const colW = narrow ? 34 : 52;
  const gutter = narrow ? 4.5 : 6.5;
  const leftPad = narrow ? 2 : 0;
  const circleD = narrow ? 7 : 9;
  const circleStep = narrow ? 9 : 13;
  const columns = 9;
  for (let i = 0; i < columns; i++) {
    const cx = x + leftPad + i * (colW + gutter);
    const total = sc.slots[i] ?? 0;
    const labelPieces_ = labelPieces(SLOT_LEVELS[i]!);
    ops.push(text(cx, top + 22, TYPE.boxLabel.size, labelPieces_, total === 0 ? 'g50' : 'k'));
    if (total > 0) {
      const totals = labelPieces(String(total));
      ops.push(text(cx + (colW - textWidth(totals, TYPE.slotTotal)) / 2, top + 36, TYPE.slotTotal, totals));
    }
    const shown = Math.min(total, 4);
    for (let c = 0; c < shown; c++) {
      ops.push(emptyShape(cx + colW / 2, top + 46 + c * circleStep, circleD, false));
    }
    if (i > 0) ops.push(separator(cx - gutter / 2, top + 14, cx - gutter / 2, top + 116));
  }
  if (sc.multiclass) {
    // §6 SL-1: the note belongs to the heading row ("SPELL SLOTS — COMBINED" plus the note); 1.5
    // drew it on the column-head row (top + 22), right-aligned into the 8TH/9TH heads (found by
    // the P4.1 golden-image evidence, brought back to the signed grid)
    ops.push(text(x + w - 4 - textWidth(labelPieces(PAGE3_LABELS.combinedNote), TYPE.small.size), top + TYPE.heading.size, TYPE.small.size, labelPieces(PAGE3_LABELS.combinedNote, 'regular'), 'g50'));
  }
  void log;
}

function planPactBox(ops: Op[], x: number, w: number, top: number, pact: NonNullable<PdfView['spellcasting']>['pact'], log: RenderLog): void {
  ops.push(boxBorder(x, top, w, 120));
  boxLabel(ops, x + 2, top + 2, w - 4, PAGE3_LABELS.pactMagic);
  const value = `${pact!.slots} slots · level ${pact!.level}`;
  ops.push(text(x + 4, top + 32, 13, log.pieces(value, 'regular', 'pact magic')));
  for (let i = 0; i < Math.min(pact!.slots, 5); i++) {
    ops.push(emptyShape(x + 12 + i * 16, top + 52, 11, false));
  }
  if (pact!.recovery !== '') {
    ops.push(text(x + 4, top + 78, TYPE.small.size, log.pieces(pact!.recovery, 'regular', 'pact recovery')));
  }
}

// ---- continuation section builders (§7.3 content) ----

function orderSections(sections: ContSection[], order: SectionId[]): void {
  sections.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

/** §7.5: descriptions print only in continuation sections — name line (SB 9.5, h 14) + description under it. */
function featuresSection(items: { name: string; level: number | null; description?: string }[], log: RenderLog, descriptions: 'on' | 'off'): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(SECTION_TITLES.features).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const f of items) {
    const nameRuns: FlowRun[] = [];
    // the trailing space is the tag/name gap (page 1's featureRow advances 4 pt); without it the
    // text layer reads "Lv 4Bonus…" (found by the P4.1 golden-image evidence)
    if (f.level !== null) nameRuns.push(run(labelPieces(`${LEVEL_TAG(f.level)} `), 8));
    nameRuns.push(run(log.pieces(f.name, 'semibold', 'feature name'), TYPE.body.base));
    const hasDesc = descriptions === 'on' && (f.description ?? '') !== '';
    units.push({ kind: 'list', lines: [flowLine(nameRuns, 14)], atomic: true, keepNext: hasDesc });
    if (hasDesc) {
      const descLines = wrapText(f.description!, CONT_COL_W - 8, 8.5, 'regular').lines;
      units.push({ kind: 'list', lines: descLines.map((l) => flowLine([run(l.pieces, 8.5)], 10, 8)) });
    }
  }
  return { id: 'features', units };
}

function attacksSection(rows: ViewAttackRow[], log: RenderLog): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(SECTION_TITLES.attacks).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const a of rows) {
    const value = [a.name, a.bonus, a.damage, a.notes].filter((s) => s !== '').join('  ');
    const lines = wrapText(value, CONT_COL_W, TYPE.body.base, 'regular').lines;
    units.push({ kind: 'list', lines: lines.map((l) => flowLine([run(log.pieces(piecesText(l.pieces), 'regular', 'attack'), TYPE.body.base)], TYPE.listRow.leading)), atomic: true });
  }
  return { id: 'attacks', units };
}

function proficienciesSection(rest: Piece[], log: RenderLog): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(SECTION_TITLES.proficiencies).toUpperCase()), TYPE.heading.size)], 16) }];
  const lines = wrapPieces(rest, CONT_COL_W, TYPE.body.base);
  for (const l of lines.lines) {
    units.push({ kind: 'list', lines: [flowLine([run(log.pieces(piecesText(l.pieces), 'regular', 'proficiencies'), TYPE.body.base)], TYPE.listRow.leading)], atomic: true });
  }
  return { id: 'proficiencies', units };
}

function equipmentSection(rows: { name: string; count: number | null }[], log: RenderLog): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(SECTION_TITLES.equipment).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const item of rows) {
    const value = item.count !== null && item.count !== 1 ? `${item.name} ×${item.count}` : item.name;
    units.push({ kind: 'list', lines: [flowLine([run(log.pieces(value, 'regular', 'equipment'), TYPE.body.base)], TYPE.listRow.leading)], atomic: true });
  }
  return { id: 'equipment', units };
}

/** §7.3's full-width prose sections (background, appearance, allies, extra features). */
function proseSection(id: SectionId, title: string, paragraphs: Piece[][], log: RenderLog): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(title).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const para of paragraphs) {
    const lines = wrapPieces(para, CONTENT_W, TYPE.body.base).lines;
    units.push({ kind: 'prose', lines: lines.map((l) => flowLine([run(log.pieces(piecesText(l.pieces), 'regular', id), TYPE.body.base)], TYPE.body.leading)) });
  }
  return { id, units };
}

/** Names-only continuation rows (species traits, weapon mastery). */
function listNamesSection(id: SectionId, title: string, names: string[], log: RenderLog, field: string): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(title).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const name of names) {
    units.push({ kind: 'list', lines: [flowLine([run(log.pieces(name, 'regular', field), TYPE.body.base)], TYPE.listRow.leading)], atomic: true });
  }
  return { id, units };
}

function castingStatsSection(stats: ViewCastingClass[], log: RenderLog): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(SECTION_TITLES.castingStats).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const c of stats) {
    const left = labelPieces(`${c.name.toUpperCase()}${c.ability !== '' ? ` · ${c.ability.toUpperCase()}` : ''}`);
    const right = log.pieces([c.abilityMod, c.saveDC, c.attackBonus].filter((s) => s !== '').join(' · '), 'regular', 'casting stat');
    const lines = wrapPieces(right, CONT_COL_W - 90, TYPE.body.base).lines;
    units.push({ kind: 'list', lines: [flowLine([run(left, 8), run(lines[0]?.pieces ?? [], TYPE.body.base, undefined)], TYPE.listRow.leading), ...lines.slice(1).map((l) => flowLine([run(l.pieces, TYPE.body.base)], TYPE.listRow.leading, 90))], atomic: true });
  }
  return { id: 'castingStats', units };
}

function spellListSection(queue: ViewSpellList[], log: RenderLog, descriptions: 'on' | 'off'): ContSection {
  const units: FlowUnit[] = [{ kind: 'heading', line: flowLine([run(labelPieces(SECTION_CONTINUED(SECTION_TITLES.spellList).toUpperCase()), TYPE.heading.size)], 16) }];
  for (const list of queue) {
    units.push({ kind: 'blockHeading', line: flowLine([run(log.pieces(list.heading, 'semibold', 'spell list heading'), TYPE.heading.size)], 16) });
    for (const group of list.levels) {
      // §6: the change-timing label rides the level-group heading row, right-aligned (6.5 pt)
      const heading = labelPieces(`${group.label.toUpperCase()} (${group.spells.length})`);
      const line = flowLine([run(heading, TYPE.spellLevelHeading.size)], 14);
      if (list.changeTiming) {
        log.pieces(list.changeTiming, 'regular', 'spell change timing');
        const fit = fitOneLine(list.changeTiming, CONT_COL_W - textWidth(heading, TYPE.spellLevelHeading.size) - 8, {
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
          units.push({ kind: 'list', lines: [flowLine([run(log.pieces(spell.name, 'semibold', 'spell name'), TYPE.body.base)], 14)], atomic: true, keepNext: (spell.description ?? '') !== '' });
          if ((spell.description ?? '') !== '') {
            const descLines = wrapText(spell.description!, CONT_COL_W - 8, 8.5, 'regular').lines;
            units.push({ kind: 'list', lines: descLines.map((l) => flowLine([run(l.pieces, 8.5)], 10, 8)) });
          }
        }
      } else {
        const names = group.spells.map((s) => s.name).join(', ');
        const lines = wrapText(names, CONT_COL_W, TYPE.body.base, 'regular').lines;
        units.push({ kind: 'list', lines: lines.map((l) => flowLine([run(log.pieces(piecesText(l.pieces), 'regular', 'spell name'), TYPE.body.base)], 13)) });
      }
    }
  }
  return { id: 'spellList', units };
}

/** §7.2: the full-values block at the top of the first continuation page. */
function fullValuesSection(entries: { label: string; value: string }[], log: RenderLog): ContSection {
  const units: FlowUnit[] = [];
  for (const entry of entries) {
    units.push({ kind: 'blockHeading', line: flowLine([run(labelPieces(entry.label), TYPE.boxLabel.size)], 10) });
    const lines = wrapText(entry.value, CONTENT_W, TYPE.body.base, 'regular').lines;
    units.push({ kind: 'prose', lines: lines.map((l) => flowLine([run(log.pieces(piecesText(l.pieces), 'regular', entry.label), TYPE.body.base)], TYPE.body.leading)) });
    units.push({ kind: 'spacer', h: 4 });
  }
  return { id: 'fullValues', units };
}

// ---- continuation pagination (§7.3) ----

interface PlacedText {
  x: number;
  y: number;
  size: number;
  pieces: Piece[];
  ink: Ink;
  tracking?: number;
}

/**
 * Flows the continuation sections onto pages: sections stack vertically with a 12 pt gap; list sections
 * fill the two §7.3 columns (col 1 then col 2, both from the block's top), prose sections span the full
 * width; a section that reaches the bottom continues on the next page under the same heading.
 */
class ContinuationWriter {
  readonly pages: PlacedText[][] = [[]];
  readonly sectionStart = new Map<SectionId, number>();
  /** The flow cursor: where the next line goes, in the current column. */
  private cursorY = CONT_BODY_TOP;
  /** Where the current section's list items began — column 2 starts here on spill (§7.3). */
  private colTop = CONT_BODY_TOP;
  private inCol2 = false;
  private currentHeading: FlowLine | null = null;

  constructor(private readonly bodyBottom: number) {}

  private emit(col: 0 | 1, y: number, line: FlowLine): void {
    let x = CONT_COL_X[col] + line.indent;
    for (const r of line.runs) {
      if (r.pieces.length > 0) {
        this.pages[this.pages.length - 1]!.push({ x, y, size: r.size, pieces: r.pieces, ink: r.ink ?? 'k' });
      }
      x += textWidth(r.pieces, r.size);
    }
    if (line.right && line.right.pieces.length > 0) {
      const rx = CONT_COL_X[col] + CONT_COL_W - textWidth(line.right.pieces, line.right.size);
      this.pages[this.pages.length - 1]!.push({ x: rx, y, size: line.right.size, pieces: line.right.pieces, ink: line.right.ink ?? 'k' });
    }
  }

  private newPage(repeatHeading: boolean): void {
    this.pages.push([]);
    this.cursorY = CONT_BODY_TOP;
    this.colTop = CONT_BODY_TOP;
    this.inCol2 = false;
    if (repeatHeading && this.currentHeading) {
      this.emit(0, this.cursorY, this.currentHeading);
      this.cursorY += this.currentHeading.leading;
      this.colTop = this.cursorY;
    }
  }

  /** Record where a headingless section (the full-values block) starts; nothing repeats on new pages. */
  placeSectionStart(id: SectionId): void {
    if (!this.sectionStart.has(id)) this.sectionStart.set(id, this.pages.length - 1);
  }

  /** A §7.3 section heading — placed at the block cursor, repeated on every continuation page. */
  placeHeading(id: SectionId, line: FlowLine): void {
    if (this.inCol2 || this.cursorY + line.leading + CONT_GAP > this.bodyBottom) this.newPage(false);
    this.currentHeading = line;
    if (!this.sectionStart.has(id)) this.sectionStart.set(id, this.pages.length - 1);
    this.emit(0, this.cursorY, line);
    this.cursorY += line.leading;
    this.colTop = this.cursorY;
    this.inCol2 = false;
  }

  /** A sub-heading (spell class block, personality label, full-values label). */
  placeBlockHeading(line: FlowLine): void {
    if (this.inCol2 || this.cursorY + line.leading > this.bodyBottom) this.newPage(true);
    this.emit(0, this.cursorY, line);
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

  /** Full-width prose lines (§7.3's one full-width column); split at line level across pages. */
  placeProse(unit: Extract<FlowUnit, { kind: 'prose' }>): void {
    for (const line of unit.lines) {
      if (this.cursorY + line.leading > this.bodyBottom) this.newPage(true);
      this.emit(0, this.cursorY, line);
      this.cursorY += line.leading;
    }
    this.colTop = this.cursorY;
  }

  /**
   * A list-section unit in the two §7.3 columns: column 1 fills from the block top, column 2 from the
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
      this.emit(this.inCol2 ? 1 : 0, this.cursorY, line);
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

function paginateSections(sections: ContSection[], size: PaperSize): { pages: PlacedText[][]; sectionStart: Map<SectionId, number> } {
  const writer = new ContinuationWriter(geometry(size).contentH);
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
      throw new PdfPagesRangeError(`The pages value "${spec}" is not a page range (expected "all" or ranges like "1" or "1-2").`);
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

  const plans: Partial<Record<1 | 2 | 3, ContentPlan>> = { 1: p1, 2: p2 };
  if (p3) plans[3] = p3;
  const cont: Record<number, { pages: PlacedText[][]; sectionStart: Map<SectionId, number> } | null> = {};
  for (const c of [1, 2, 3] as const) {
    const plan = plans[c]!;
    if (!plan) {
      cont[c] = null;
      continue;
    }
    // §7.2: the full-values block sits at the top of page 1's first continuation page
    const sections = c === 1 && p1.fullValues.length > 0
      ? [fullValuesSection(p1.fullValues, log), ...plan.sections]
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
    const geo = geometry(opts.size);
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
      const placed = cont[entry.contentNo]!.pages[entry.index]!;
      const header = fittedHeader(view, label, total, log);
      ops.push(...header);
      for (const p of placed) ops.push(text(p.x, p.y, p.size, p.pieces, p.ink));
    }
    ops.push(...footerOps(geo, label, total, view, log));
    return { contentNo: entry.contentNo, kind: entry.kind, label, ops };
  });

  const needsNoto = pages.some((pg) => pg.ops.some((op) => op.op === 'text' && op.pieces.some((p) => p.kind === 'noto')));
  return { pages, warnings: log.warnings(), needsNoto };
}

/** §7.3's continuation header: "CONTINUED — {name}" and "sheet page N of M". */
function fittedHeader(view: PdfView, label: number, total: number, log: RenderLog): Op[] {
  const left = log.pieces(CONTINUED_HEADER(view.name), 'semibold', 'character name');
  const leftFit = fitOneLine(piecesText(left), 410, { base: TYPE.body.base, floor: TYPE.body.floor, step: 0.5, role: 'semibold' });
  const right = log.pieces(SHEET_PAGE_LABEL(label, total), 'regular', 'sheet page label');
  const rightFit = fitOneLine(piecesText(right), 90, { base: TYPE.body.base, floor: TYPE.body.floor, step: 0.5, role: 'regular' });
  return [
    text(0, 20, leftFit.size, leftFit.pieces),
    text(CONTENT_W - textWidth(rightFit.pieces, rightFit.size), 20, rightFit.size, rightFit.pieces),
  ];
}

/** §9: the footer — the frozen C0.2 attribution (3 lines, G50), the rule line and the page label. */
function footerOps(geo: ReturnType<typeof geometry>, label: number, total: number, view: PdfView, log: RenderLog): Op[] {
  const ops: Op[] = [];
  const bottomOf = (pdfY: number): number => geo.h - geo.topMargin - pdfY;
  ops.push({ op: 'line', x1: 0, y1: bottomOf(30), x2: CONTENT_W, y2: bottomOf(30), ink: 'g50', strokeWidth: 0.5 });
  const lines = wrapText(FOOTER_ATTRIBUTION, 430, TYPE.small.size, 'regular').lines;
  if (lines.length > 3) {
    // §9: if the metrics ever disagree, widen the attribution zone and re-derive the page-label cap —
    // never change the wording, never drop a line. A third line of slack exists today (measured: the
    // 356-character wording wraps to exactly 3 × 430 pt lines at 6.5 pt); failing loudly beats lying.
    throw new Error('The attribution footer no longer fits its three-line zone; re-derive §9 geometry.');
  }
  const baselines = [bottomOf(26), bottomOf(18), bottomOf(10)];
  lines.forEach((l, i) => ops.push(text(0, baselines[i]!, TYPE.small.size, l.pieces, 'g50')));
  // the page label: “{name ≤ 12 chars}” · p N of M (SS3SB 6.5, black, right-aligned)
  // sliced by code points ([...name]) so an astral character (emoji, rare CJK) is never cut mid-surrogate
  const nameCps = [...view.name];
  let short = nameCps.length > 12 ? `${nameCps.slice(0, 11).join('')}…` : view.name;
  if (short === '') short = '—';
  log.pieces(short, 'semibold', 'character name');
  const labelValue = `“${short}” · p ${label} of ${total}`;
  const fit = fitOneLine(labelValue, 90, { base: TYPE.small.size, floor: 5, step: 0.5, role: 'semibold' });
  ops.push(text(CONTENT_W - textWidth(fit.pieces, fit.size), baselines[0]!, fit.size, fit.pieces));
  return ops;
}
