/**
 * Text fitting for the sheet PDF: §7.1's overflow ladder built on the §8 coverage scan. Every string is
 * classified code point by code point into runs (Source Sans 3 → Noto Sans SC → drawn rectangle), then
 * wrapped with the real fontkit metrics (never the renderer's guesses). Wrapping only ever drops trailing
 * space at a line break; a fitted layout consumes whole words, whole lines and whole rows — never half.
 */
import { classifyCodePoint, measureNotoText, measureText, RECT_WIDTH, type BodyRole, type GlyphKind } from './fonts';

/** One run of text in a single face (or a drawn rectangle standing for an uncovered code point). */
export interface Piece {
  text: string;
  kind: GlyphKind;
  /** The face weight the run renders in (rects render as shapes; the role still fixes their metrics class). */
  role: BodyRole;
}

/** A fitted line: pieces in draw order. */
export interface Line {
  pieces: Piece[];
}

/**
 * The advance width of one piece at `size` pt, measured with the face the piece is DRAWN in
 * (draw.ts picks the font by kind): rect pieces measure as their placeholder rectangle, noto pieces
 * with the Noto CJK face (defect D5 — role-based measurement used the SS3 .notdef advance for CJK
 * and under-measured every CJK run), ss3 pieces with their role's Source Sans 3 face.
 */
export const pieceWidth = (p: Piece, size: number): number =>
  p.kind === 'rect' ? RECT_WIDTH(size) : p.kind === 'noto' ? measureNotoText(p.text, size) : measureText(p.role, p.text, size);

export const lineWidth = (line: Line, size: number): number => line.pieces.reduce((w, p) => w + pieceWidth(p, size), 0);

/** Split `text` into same-face runs (the §8 scan). Preserves every character; spaces included. */
export function classify(text: string, role: BodyRole): Piece[] {
  const pieces: Piece[] = [];
  for (const ch of text) {
    const kind = classifyCodePoint(ch.codePointAt(0)!);
    const last = pieces[pieces.length - 1];
    if (last && last.kind === kind && last.role === role) last.text += ch;
    else pieces.push({ text: ch, kind, role });
  }
  return pieces;
}

/** Join a pieces stream back into maximal same-face runs (wrapping splits them; this merges them). */
export function mergePieces(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last && last.kind === p.kind && last.role === p.role) last.text += p.text;
    else out.push({ ...p });
  }
  return out;
}

interface Chunk {
  piece: Piece;
  width: number;
  space: boolean;
}

/** The atomic units of the greedy fill: space runs, words of a text face, per-character CJK, single rects. */
function chunkPieces(pieces: Piece[], size: number): Chunk[] {
  const chunks: Chunk[] = [];
  for (const p of pieces) {
    if (p.kind === 'rect') {
      chunks.push({ piece: p, width: RECT_WIDTH(size), space: false });
      continue;
    }
    for (const part of p.text.split(/(\s+)/)) {
      if (part === '') continue;
      const space = /^\s+$/.test(part);
      const sub: Piece = { text: part, kind: p.kind, role: p.role };
      if (space) chunks.push({ piece: sub, width: pieceWidth(sub, size), space });
      else if (p.kind === 'noto') {
        for (const ch of part) {
          const c: Piece = { text: ch, kind: p.kind, role: p.role };
          chunks.push({ piece: c, width: pieceWidth(c, size), space: false });
        }
      } else chunks.push({ piece: sub, width: pieceWidth(sub, size), space: false });
    }
  }
  return chunks;
}

/**
 * Wrap pieces into lines of at most `maxWidth` at `size` pt. Greedy, word-based; CJK runs break per
 * character. Returns the fitted lines plus the pieces that did not fit — the continuation queue of
 * §7.1 step 4 (empty when everything fit, or when no line cap was given).
 */
export function wrapPieces(pieces: Piece[], maxWidth: number, size: number, maxLines?: number): { lines: Line[]; rest: Piece[] } {
  const chunks = chunkPieces(pieces, size);
  const lines: Line[] = [];
  let current: Piece[] = [];
  let currentWidth = 0;
  let consumed = 0; // chunks placed on fitted lines (including their break spaces)
  let stop = false;
  let cutPiece: Piece | null = null; // a hard-broken chunk whose tail the cap cut off

  const pushLine = () => {
    lines.push({ pieces: mergePieces(current) });
    current = [];
    currentWidth = 0;
  };

  for (let i = 0; i < chunks.length && !stop; i++) {
    const chunk = chunks[i]!;
    if (maxLines !== undefined && lines.length >= maxLines && currentWidth === 0) {
      stop = true;
      break;
    }
    if (chunk.space && currentWidth === 0) {
      consumed = i + 1; // a leading space is dropped with the break
      continue;
    }
    if (currentWidth === 0 && chunk.width > maxWidth) {
      // a single chunk longer than the line: hard-break it by character
      let text = chunk.piece.text;
      let first = true;
      while (text.length > 0) {
        if (!first && maxLines !== undefined && lines.length >= maxLines) {
          cutPiece = { ...chunk.piece, text };
          stop = true;
          break;
        }
        // Binary-search the longest fitting prefix (fitOneLine uses the same search). The pre-fix
        // linear decrement re-measured every prefix from the top — O(n) shaping calls per
        // hard-broken line, quadratic per word — so schema-legal unbroken 100-char words rendered
        // in seconds (security finding F-1.6.1-1, owner decision 2026-12-21: fix before tag).
        // The found prefix is identical to the linear scan's; a test pins the equivalence.
        let lo = 1;
        let hi = text.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (measureOrRect({ ...chunk.piece, text: text.slice(0, mid) }, size) <= maxWidth) lo = mid;
          else hi = mid - 1;
        }
        const fit = lo;
        current.push({ ...chunk.piece, text: text.slice(0, fit) });
        currentWidth += measureOrRect(current[current.length - 1]!, size);
        text = text.slice(fit);
        first = false;
        if (text.length > 0) pushLine();
      }
      consumed = i + 1;
      continue;
    }
    if (currentWidth + chunk.width <= maxWidth) {
      current.push(chunk.piece);
      currentWidth += chunk.width;
      consumed = i + 1;
      continue;
    }
    // does not fit: break the line and retry this chunk at the top of the next one
    pushLine();
    if (maxLines !== undefined && lines.length >= maxLines) {
      stop = true;
      break;
    }
    i--; // re-process the chunk
    consumed = i + 1;
  }
  if (current.length > 0) pushLine();

  const restChunks = stop || (maxLines !== undefined && consumed < chunks.length) ? chunks.slice(consumed) : [];
  const rest = cutPiece ? [cutPiece, ...restChunks.map((c) => c.piece)] : mergePieces(restChunks.map((c) => c.piece));
  return { lines, rest: mergePieces(rest) };
}

const measureOrRect = (p: Piece, size: number): number => pieceWidth(p, size);

/** Wrap a raw string (paragraph breaks are hard line breaks). */
export function wrapText(text: string, maxWidth: number, size: number, role: BodyRole, maxLines?: number): { lines: Line[]; rest: Piece[] } {
  const paragraphs = text.split('\n');
  const lines: Line[] = [];
  let rest: Piece[] = [];
  for (let pi = 0; pi < paragraphs.length; pi++) {
    const para = paragraphs[pi]!;
    if (para === '') {
      if (maxLines === undefined || lines.length < maxLines) lines.push({ pieces: [] });
      else rest.push(...classify('\n', role));
      continue;
    }
    const pieces = classify(para, role);
    const cap = maxLines === undefined ? undefined : Math.max(maxLines - lines.length, 0);
    const r = wrapPieces(pieces, maxWidth, size, cap);
    lines.push(...r.lines);
    rest = rest.concat(r.rest);
    if (r.rest.length > 0) {
      // the cap hit mid-paragraph: the remaining paragraphs are all continuation content
      for (let j = pi + 1; j < paragraphs.length; j++) rest = rest.concat(classify(paragraphs[j]!, role));
      break;
    }
  }
  return { lines, rest };
}

/**
 * §7.1's ladder for free text: render at `base`, wrap to `width`; if the wrapped height exceeds
 * `maxLines`, shrink in `step` pt steps down to `floor`; at the floor keep whole lines and report the
 * remainder as continuation pieces. The caller prints the overflow marker (§3.3) when rest is non-empty.
 */
export function fitProse(
  text: string,
  opts: { width: number; maxLines: number; base: number; floor: number; step: number; role: BodyRole },
): { lines: Line[]; size: number; rest: Piece[] } {
  for (let size = opts.base; size >= opts.floor; size -= opts.step) {
    const { lines, rest } = wrapText(text, opts.width, size, opts.role, opts.maxLines);
    if (rest.length === 0) return { lines, size, rest: [] };
    if (size - opts.step < opts.floor) {
      // the floor itself is the last attempt; its lines and rest are the answer
      return { lines, size: opts.floor, rest };
    }
  }
  return { lines: [], size: opts.floor, rest: [] };
}

/**
 * §7.2's ladder for one-line values (identity fields, hit dice, attack cells): base size, shrink to the
 * floor, then truncate with "…". `truncated` reports whether the full-values block (§7.2) must print it.
 */
export function fitOneLine(
  text: string,
  width: number,
  opts: { base: number; floor: number; step: number; role: BodyRole },
): { pieces: Piece[]; size: number; truncated: boolean } {
  for (let size = opts.base; size >= opts.floor; size -= opts.step) {
    const pieces = classify(text, opts.role);
    if (pieces.reduce((acc, p) => acc + pieceWidth(p, size), 0) <= width) {
      return { pieces: mergePieces(pieces), size, truncated: false };
    }
  }
  // at the floor: binary-search the longest character prefix that fits, then append "…"
  const size = opts.floor;
  const ellipsis = classify('…', opts.role)[0]!;
  const ellW = pieceWidth(ellipsis, size);
  const widthOfPrefix = (n: number) => classify(text.slice(0, n), opts.role).reduce((acc, p) => acc + pieceWidth(p, size), 0);
  let lo = 0;
  let hi = [...text].length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (widthOfPrefix(mid) + ellW <= width) lo = mid;
    else hi = mid - 1;
  }
  const kept = classify(text.slice(0, lo), opts.role);
  while (kept.length > 0 && /^\s+$/.test(kept[kept.length - 1]!.text)) kept.pop();
  return { pieces: mergePieces(kept.length > 0 ? [...kept, ellipsis] : [ellipsis]), size, truncated: true };
}

/** Total measured width of pieces at `size` (right-aligned and centred placement). */
export const textWidth = (pieces: Piece[], size: number): number => pieces.reduce((w, p) => w + pieceWidth(p, size), 0);
