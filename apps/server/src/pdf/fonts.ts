/**
 * Fonts of the sheet PDF (docs/design/character-sheet-pdf.md §3.1, §8): the OFL static fonts vendored next
 * to this module, loaded once per process and cached (the CJK fallback is ~8.3 MB and is only parsed on
 * first use), and the per-code-point coverage scan that closes the C5.1 notdef hazard: no glyph may ever
 * render as tofu or be silently dropped. The fallback chain is Source Sans 3 → Noto Sans SC → a drawn
 * replacement rectangle (SS3 carries no U+FFFD, verified against the shipped 3.052 build), and every
 * replacement is reported to the caller as a render-log warning.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import type { Font } from '@pdf-lib/fontkit';

/** The body face: Source Sans 3 static Regular/Semibold (SIL OFL 1.1, adobe-fonts 3.052R). */
export const FONT_FILES = {
  regular: 'SourceSans3-Regular.ttf',
  semibold: 'SourceSans3-Semibold.ttf',
  /** The CJK fallback: Noto Sans SC static Regular (SIL OFL 1.1, noto-cjk Sans 2.004). Never the variable TTF. */
  noto: 'NotoSansSC-Regular.otf',
} as const;

export type BodyRole = 'regular' | 'semibold';
/** Which embedded face a piece of text renders in. */
export type GlyphFace = 'ss3' | 'noto';
/** A code point no shipped font covers: drawn as a 7 pt vector rectangle (§8.4). */
export type GlyphRect = 'rect';
export type GlyphKind = GlyphFace | GlyphRect;

interface LoadedFont {
  bytes: Uint8Array;
  font: Font;
  coverage: Set<number>;
}

/**
 * The fonts directory: next to this module — `apps/server/src/pdf/fonts/` under tsx/vitest, `dist/fonts/`
 * in the esbuild bundle (the build script copies it there, so the Docker image ships it at /app/fonts).
 */
const FONTS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fonts');

function load(fileName: string): LoadedFont {
  const bytes = new Uint8Array(readFileSync(join(FONTS_DIR, fileName)));
  const font = fontkit.create(bytes);
  return { bytes, font, coverage: new Set(font.characterSet) };
}

const cache = new Map<string, LoadedFont>();

function fontOf(role: 'regular' | 'semibold' | 'noto'): LoadedFont {
  let f = cache.get(role);
  if (!f) {
    f = load(FONT_FILES[role]);
    cache.set(role, f);
  }
  return f;
}

/** The raw font bytes, for pdf-lib `embedFont(..., { subset: true })` per render (§11: subset embedding). */
export function fontBytes(role: 'regular' | 'semibold' | 'noto'): Uint8Array {
  return fontOf(role).bytes;
}

/** The advance width of `text` in `role` at `size` pt, by the same metrics pdf-lib draws with (fontkit layout). */
export function measureText(role: BodyRole, text: string, size: number): number {
  const run = fontOf(role).font.layout(text);
  return (run.advanceWidth / fontOf(role).font.unitsPerEm) * size;
}

/**
 * The advance width of `text` in the CJK fallback face at `size` pt. Noto-kind pieces are DRAWN with
 * this face (draw.ts picks the font by kind, not role), so they must be MEASURED with it too —
 * defect D5 (S3.2, owner decision 2026-12-21: fix before tag): the role-based measurement used the
 * SS3 .notdef advance for CJK code points and under-measured every CJK run by ~2.5 pt/char, which
 * pushed right-aligned CJK text (the footer page label) past the 36 pt right margin and defeated
 * the masthead name-fit ladder's truncation guard. Pre-existing since 1.6.0, invisible until the
 * D1 patch made CJK render at all.
 */
export function measureNotoText(text: string, size: number): number {
  const f = fontOf('noto');
  return (f.font.layout(text).advanceWidth / f.font.unitsPerEm) * size;
}

const classificationCache = new Map<number, GlyphKind>();

/**
 * The §8 coverage decision for one code point. Pure data (cacheable); the caller owns the per-render
 * warning list, so replacement reporting is re-entrant and deterministic.
 */
export function classifyCodePoint(cp: number): GlyphKind {
  const cached = classificationCache.get(cp);
  if (cached) return cached;
  let kind: GlyphKind;
  if (fontOf('regular').coverage.has(cp)) kind = 'ss3';
  else if (fontOf('noto').coverage.has(cp)) kind = 'noto';
  else kind = 'rect';
  classificationCache.set(cp, kind);
  return kind;
}

/** True when the body face covers every code point of `text` — the cheap pre-check of the §8 scan. */
export function coveredByBody(text: string): boolean {
  for (const cp of text) if (classifyCodePoint(cp.codePointAt(0)!) !== 'ss3') return false;
  return true;
}

/**
 * The drawn replacement rectangle (§8.4): a ~7 pt empty vector rectangle, scaled down in the 6.5 pt
 * small print and never larger than 7 pt in display sizes. `RECT_WIDTH` is the advance the layout
 * measures for it (the side plus 1 pt of spacing).
 */
export const RECT_SIDE = (size: number): number => Math.min(Math.max(size * 0.75, 5), 7);
export const RECT_WIDTH = (size: number): number => RECT_SIDE(size) + 1;

/** The code points a shipped face covers — the glyph-gate test reads the body face's set (§8.5). */
export function fontCoverage(role: 'regular' | 'semibold' | 'noto'): Set<number> {
  return fontOf(role).coverage;
}

/** Whether the shipped Source Sans 3 build carries U+FFFD (it does not; the rectangle path is the live one). */
export function bodyHasReplacementGlyph(): boolean {
  return fontOf('regular').coverage.has(0xfffd);
}
