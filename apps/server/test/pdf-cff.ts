/**
 * A dependency-light structural gate for embedded CFF (FontFile3) streams (defect D1): parses each
 * embedded CFF subset with pdf-lib's own low-level API plus a minimal CFF/Type2 reader, so the
 * "the embedded font subset is renderer-valid" assertions run in-test — no host tools (the same
 * convention as pdf-text.ts; host rasterisers remain release evidence, not test dependencies).
 *
 * The gate checks the three structural properties that D1 broke in @pdf-lib/fontkit's CFFSubset:
 *   1. the CFF header offSize (header byte 3) is within the spec's 1–4 — fontkit wrote
 *      `offSize: this.cff.length`, a stray CFFIndex.decode side-effect (24 for Noto Sans SC),
 *      which made poppler reject the whole font;
 *   2. the FDSelect maps every charstring (its per-glyph list is exactly as long as CharStrings);
 *   3. every callsubr/callgsubr operand reachable from every charstring resolves in range under
 *      the subr count and bias of the font dict (FD) that FDSelect assigns to that glyph —
 *      fontkit's subsetFontdict attributed glyphs to the last pushed FD instead of their own,
 *      which sent cid00008 (雷) to a 207-subr FD and resolved its calls to 11329/5123, out of range.
 *
 * The Type2 walk uses a simplified operand stack (cleared at each operator); a call whose operand
 * is not on that simplified stack is skipped rather than flagged, so the gate never false-fails a
 * valid font — the range check fires whenever the operand is immediately before the call, which is
 * how well-formed charstrings (and the D1 defect) encode it.
 *
 * The walk implements TRUE Type2 charstring semantics (Adobe TN #5176), not CFF DICT semantics —
 * the two formats reuse byte values 28/29/30 with different meanings, and confusing them was a real
 * defect in the first version of this gate (code-review MED): byte 29 is the callgsubr OPERATOR
 * (the DICT longint reading made the callgsubr check unreachable dead code), byte 30 is vhcurveto
 * (Type2 has no real numbers; the DICT nibble walk here was unbounded and hung past the program
 * end), byte 255 is a 16.16 fixed number with 4 operand bytes, and hintmask/cntrmask (19/20) are
 * followed by ceil(stems/8) mask bytes. The stem count accumulates floor(stack/2) per stem operator
 * across the whole charstring including subr recursion, mirroring fontkit's own Type2 interpreter
 * (CFFGlyph._getPath in @pdf-lib/fontkit), which is the reference the renderer actually uses. Every
 * read is bounded by the program length, so a truncated program is skipped cleanly, never hangs.
 */
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

/** The embedded CFF (FontFile3) streams of a PDF, decoded. TrueType subsets (FontFile2) are ignored. */
export async function extractCffStreams(pdfBytes: Uint8Array): Promise<Uint8Array[]> {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const streams: Uint8Array[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const subtype = obj.dict.get(PDFName.of('Subtype'));
    const kind = subtype ? String(subtype) : '';
    if (kind !== '/CIDFontType0C' && kind !== '/Type1C') continue;
    streams.push(obj.dict.get(PDFName.of('Filter')) ? decodePDFRawStream(obj).decode() : obj.contents);
  }
  return streams;
}

/** One CFF INDEX: count (u16), offSize (u8), count+1 offsets, then the item data. */
interface CffIndex {
  items: Uint8Array[];
  end: number;
}

function readIndex(data: Uint8Array, pos: number): CffIndex {
  const count = (data[pos]! << 8) | data[pos + 1]!;
  pos += 2;
  if (count === 0) return { items: [], end: pos };
  const offSize = data[pos]!;
  pos += 1;
  if (offSize < 1 || offSize > 4) throw new Error(`bad INDEX offSize ${offSize}`);
  const offsets: number[] = [];
  for (let i = 0; i <= count; i++) {
    let v = 0;
    for (let b = 0; b < offSize; b++) v = v * 256 + data[pos + b]!;
    offsets.push(v);
    pos += offSize;
  }
  const base = pos;
  const items: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    items.push(data.slice(base + offsets[i]! - 1, base + offsets[i + 1]! - 1));
  }
  return { items, end: base + offsets[count]! - 1 };
}

/** A parsed DICT operator: single-byte op, or [12, x] for escaped ops. */
type DictOp = number | [number, number];

interface DictEntry {
  op: DictOp;
  operands: (number | null)[];
}

/** Parse a CFF DICT's raw bytes into ordered operator entries (real numbers become null operands). */
function parseDict(d: Uint8Array): DictEntry[] {
  const entries: DictEntry[] = [];
  let operands: (number | null)[] = [];
  let i = 0;
  while (i < d.length) {
    const b = d[i]!;
    if (b <= 21) {
      if (b === 12) {
        entries.push({ op: [12, d[i + 1]!], operands });
        i += 2;
      } else {
        entries.push({ op: b, operands });
        i += 1;
      }
      operands = [];
    } else if (b === 28) {
      const v = (d[i + 1]! << 8) | d[i + 2]!;
      operands.push((v << 16) >> 16); // sign-extend the int16
      i += 3;
    } else if (b === 29) {
      operands.push((d[i + 1]! << 24) | (d[i + 2]! << 16) | (d[i + 3]! << 8) | d[i + 4]!);
      i += 5;
    } else if (b === 30) {
      // real number: nibbles until the 0xF terminator; value irrelevant for offsets
      operands.push(null);
      i += 1;
      for (;;) {
        const nib = d[i]!;
        i += 1;
        if ((nib & 0x0f) === 0x0f || (nib >> 4) === 0x0f) break;
      }
    } else if (b >= 32 && b <= 246) {
      operands.push(b - 139);
      i += 1;
    } else if (b >= 247 && b <= 250) {
      operands.push((b - 247) * 256 + d[i + 1]! + 108);
      i += 2;
    } else if (b >= 251 && b <= 254) {
      operands.push(-(b - 251) * 256 - d[i + 1]! - 108);
      i += 2;
    } else {
      operands.push(null); // 22–27, 31, 255: reserved
      i += 1;
    }
  }
  return entries;
}

/** The operands of the last entry with the given op (null when absent). */
function findOp(entries: DictEntry[], op: DictOp): (number | null)[] | null {
  const want = Array.isArray(op) ? op : [op];
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    const got = Array.isArray(e.op) ? e.op : [e.op];
    if (got.length === want.length && got.every((v, j) => v === want[j])) return e.operands;
  }
  return null;
}

/** The parsed structure of one embedded CFF stream — everything the gate needs. */
export interface ParsedCff {
  offSize: number;
  charStrings: Uint8Array[];
  globalSubrs: Uint8Array[];
  /** FD index per glyph id; null when the font carries no FDSelect (non-CID). */
  fdSelect: number[] | null;
  /** Local subr programs per font dict (index 0 is the top-dict Private for non-CID fonts). */
  localSubrs: Uint8Array[][];
}

export function parseCff(data: Uint8Array): ParsedCff {
  if (data.length < 4 || data[0] !== 1) throw new Error('not a CFF1 stream');
  const offSize = data[3]!;
  let pos = data[2]!; // hdrSize
  readIndex(data, pos); // NAME
  pos = readIndex(data, pos).end;
  const topDict = readIndex(data, pos).items[0]!;
  pos = readIndex(data, pos).end;
  pos = readIndex(data, pos).end; // String INDEX
  const globalSubrs = readIndex(data, pos).items;

  const top = parseDict(topDict);
  const charStringsOffset = findOp(top, 17)?.[0];
  if (charStringsOffset == null) throw new Error('top dict has no CharStrings');
  const charStrings = readIndex(data, charStringsOffset).items;

  let localSubrs: Uint8Array[][] = [];
  let fdSelect: number[] | null = null;
  const fdArrayOffset = findOp(top, [12, 36])?.[0];
  const fdSelectOffset = findOp(top, [12, 37])?.[0];
  if (fdArrayOffset != null) {
    const fdDicts = readIndex(data, fdArrayOffset).items;
    for (const fdDict of fdDicts) {
      const priv = findOp(parseDict(fdDict), 18);
      if (!priv || priv[0] == null || priv[1] == null) {
        localSubrs.push([]);
        continue;
      }
      const size = priv[0]!;
      const offset = priv[1]!;
      // the Private DICT's own offsets (Subrs) are relative to the start of that Private DICT,
      // while the Top DICT's offsets (CharStrings, FDArray, FDSelect, Private) are absolute
      const subrsOp = findOp(parseDict(data.slice(offset, offset + size)), 19);
      localSubrs.push(subrsOp && subrsOp[0] != null ? readIndex(data, offset + subrsOp[0]!).items : []);
    }
  } else {
    const priv = findOp(top, 18);
    if (priv && priv[0] != null && priv[1] != null) {
      const subrsOp = findOp(parseDict(data.slice(priv[1]!, priv[1]! + priv[0]!)), 19);
      localSubrs = [subrsOp && subrsOp[0] != null ? readIndex(data, priv[1]! + subrsOp[0]!).items : []];
    } else {
      localSubrs = [[]];
    }
  }

  if (fdSelectOffset != null) {
    const format = data[fdSelectOffset]!;
    if (format === 0) {
      fdSelect = Array.from(data.slice(fdSelectOffset + 1, fdSelectOffset + 1 + charStrings.length));
    } else if (format === 3) {
      const nRanges = (data[fdSelectOffset + 1]! << 8) | data[fdSelectOffset + 2]!;
      const ranges: [number, number][] = [];
      let p = fdSelectOffset + 3;
      for (let i = 0; i < nRanges; i++) {
        ranges.push([(data[p]! << 8) | data[p + 1]!, data[p + 2]!]);
        p += 3;
      }
      const sentinel = (data[p]! << 8) | data[p + 1]!;
      fdSelect = [];
      for (let gid = 0; gid < charStrings.length; gid++) {
        let fd = -1;
        for (let i = 0; i < ranges.length; i++) {
          const next = i + 1 < ranges.length ? ranges[i + 1]![0] : sentinel;
          if (ranges[i]![0] <= gid && gid < next) {
            fd = ranges[i]![1];
            break;
          }
        }
        fdSelect.push(fd);
      }
    } else {
      throw new Error(`unsupported FDSelect format ${format}`);
    }
  }

  return { offSize, charStrings, globalSubrs, fdSelect, localSubrs };
}

/** The Type2 subr-call bias for a subr array of the given length (spec §9.9 / Type2 §4.5). */
function subrBias(count: number): number {
  return count < 1240 ? 107 : count < 33900 ? 1131 : 32768;
}

export interface WalkCtx {
  localSubrs: Uint8Array[];
  globalSubrs: Uint8Array[];
  label: string;
}

/** State shared across a charstring walk and its subr recursion: fontkit keeps the stem count in
 *  the same closure across callsubr/callgsubr recursion, and the hintmask mask length depends on
 *  it, so this walker must too. */
interface WalkState {
  stems: number;
}

/**
 * Walk one Type2 program with true Type2 charstring semantics, range-checking every callsubr/
 * callgsubr whose operand is on the simplified operand stack, and recursing into the called subrs
 * (cycle-guarded). Numbers: 32–246 (b−139), 247–250/251–254 (two-byte), 28 shortint (2 operand
 * bytes), 255 fixed 16.16 (4 operand bytes) — Type2 has NO real numbers. Operators consume no
 * operand bytes: 29 is callgsubr, 30/31 are vhcurveto/hvcurveto, 12 is escape + second byte, and
 * 19/20 hintmask/cntrmask are followed by ceil(stems/8) mask bytes (stems accumulate
 * floor(stack/2) per stem operator: hstem 1, vstem 3, hstemhm 18, vstemhm 23, plus any stem args
 * on the hintmask/cntrmask stack itself). `isSubr` stops the walk at `return`; top-level
 * charstrings stop at `endchar`. Every read is bounded by bytes.length.
 */
function walkType2(
  bytes: Uint8Array,
  ctx: WalkCtx,
  problems: string[],
  visited: Set<string>,
  isSubr: boolean,
  depth: number,
  state: WalkState,
): void {
  if (depth > 64) {
    problems.push(`${ctx.label}: subr nesting deeper than 64`);
    return;
  }
  const stack: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i]!;
    if (b >= 32 && b <= 246) {
      stack.push(b - 139);
      i += 1;
      continue;
    }
    if (b >= 247 && b <= 250) {
      if (i + 1 >= bytes.length) break; // truncated operand: skip cleanly
      stack.push((b - 247) * 256 + bytes[i + 1]! + 108);
      i += 2;
      continue;
    }
    if (b >= 251 && b <= 254) {
      if (i + 1 >= bytes.length) break;
      stack.push(-(b - 251) * 256 - bytes[i + 1]! - 108);
      i += 2;
      continue;
    }
    if (b === 28) {
      // shortint: 2 operand bytes follow
      if (i + 2 >= bytes.length) break;
      stack.push(((bytes[i + 1]! << 8) | bytes[i + 2]!) << 16 >> 16);
      i += 3;
      continue;
    }
    if (b === 255) {
      // fixed 16.16: 4 operand bytes follow; the value is irrelevant to call targets
      if (i + 4 >= bytes.length) break;
      stack.push(((bytes[i + 1]! << 24) | (bytes[i + 2]! << 16) | (bytes[i + 3]! << 8) | bytes[i + 4]!) / 65536);
      i += 5;
      continue;
    }
    // operator byte — no operand bytes follow (except the escape second byte and hint masks)
    let op = b;
    i += 1;
    if (b === 12) {
      if (i >= bytes.length) break;
      op = 1200 + bytes[i]!;
      i += 1;
    }
    if (op === 10 || op === 29) {
      // callsubr / callgsubr
      const isLocal = op === 10;
      const subrs = isLocal ? ctx.localSubrs : ctx.globalSubrs;
      const operand = stack.length > 0 ? stack[stack.length - 1]! : null;
      stack.length = 0;
      if (operand === null) continue; // operand not on the simplified stack: skip, never false-fail
      const bias = subrBias(subrs.length);
      const index = operand + bias;
      if (!Number.isInteger(index)) {
        // a fractional fixed-16.16 operand (byte 255) is invalid Type2 for a call target — report,
        // never crash (code-review LOW: subrs[107.5] would throw a TypeError and fail the suite
        // loudly but without a problem report)
        problems.push(
          `${ctx.label}: call${isLocal ? 'subr' : 'gsubr'} operand ${operand} is not an integer — invalid Type2 call target`,
        );
        continue;
      }
      if (index < 0 || index >= subrs.length) {
        problems.push(
          `${ctx.label}: call${isLocal ? 'subr' : 'gsubr'} operand ${operand} resolves to index ${index} ` +
            `(${isLocal ? 'local' : 'global'} subrs: ${subrs.length}, bias ${bias}) — out of range`,
        );
        continue;
      }
      const key = `${isLocal ? 'L' : 'G'}${index}`;
      if (!visited.has(key)) {
        visited.add(key);
        walkType2(subrs[index]!, ctx, problems, visited, true, depth + 1, state);
      }
      continue;
    }
    if (op === 11 && isSubr) return; // return
    if (op === 14) return; // endchar
    if (op === 1 || op === 3 || op === 18 || op === 23 || op === 19 || op === 20) {
      // stem operators; hintmask/cntrmask may also carry stem args on the stack (fontkit parseStems)
      state.stems += Math.floor(stack.length / 2);
      stack.length = 0;
      if (op === 19 || op === 20) {
        // hintmask/cntrmask: skip ceil(stems/8) mask bytes, bounded by the program end
        i = Math.min(i + ((state.stems + 7) >> 3), bytes.length);
      }
      continue;
    }
    stack.length = 0; // every other operator (incl. 30/31 vhcurveto/hvcurveto): no operand bytes
  }
}

/** Range-check the subr calls of one (synthetic) Type2 program against the given subr context. */
export function checkType2Program(bytes: Uint8Array, ctx: WalkCtx): string[] {
  const problems: string[] = [];
  walkType2(bytes, ctx, problems, new Set(), false, 0, { stems: 0 });
  return problems;
}

/**
 * The structural gate for one parsed CFF stream: returns the list of problems (empty = valid).
 * Covers the D1 root causes: header offSize outside 1–4, an FDSelect that does not cover every
 * charstring, and subr calls resolving out of range under the FD FDSelect assigns to the glyph.
 */
export function checkCffStructure(cff: ParsedCff): string[] {
  const problems: string[] = [];
  if (cff.offSize < 1 || cff.offSize > 4) {
    problems.push(`CFF header offSize ${cff.offSize} is outside the spec's 1–4 (poppler rejects the font)`);
  }
  if (cff.fdSelect && cff.fdSelect.length !== cff.charStrings.length) {
    problems.push(`FDSelect covers ${cff.fdSelect.length} glyphs but CharStrings has ${cff.charStrings.length}`);
  }
  for (let gid = 0; gid < cff.charStrings.length; gid++) {
    const fd = cff.fdSelect ? cff.fdSelect[gid]! : 0;
    const localSubrs = cff.localSubrs[fd] ?? [];
    if (cff.fdSelect && (fd < 0 || fd >= cff.localSubrs.length)) {
      problems.push(`gid ${gid}: FDSelect points at FD ${fd}, but only ${cff.localSubrs.length} font dicts exist`);
      continue;
    }
    walkType2(
      cff.charStrings[gid]!,
      { localSubrs, globalSubrs: cff.globalSubrs, label: `gid ${gid} (FD ${fd})` },
      problems,
      new Set(),
      false,
      0,
      { stems: 0 },
    );
  }
  return problems;
}

/** Extract every embedded CFF stream of a PDF and run the structural gate over each. */
export async function checkEmbeddedCffStreams(pdfBytes: Uint8Array): Promise<string[]> {
  const problems: string[] = [];
  const streams = await extractCffStreams(pdfBytes);
  for (let i = 0; i < streams.length; i++) {
    let parsed: ParsedCff;
    try {
      parsed = parseCff(streams[i]!);
    } catch (e) {
      problems.push(`CFF stream ${i}: unparseable (${(e as Error).message})`);
      continue;
    }
    for (const p of checkCffStructure(parsed)) problems.push(`CFF stream ${i}: ${p}`);
  }
  return problems;
}
