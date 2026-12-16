/**
 * A dependency-light PDF text extractor for the renderer tests (C5.2): parses the page content streams
 * and each embedded font's ToUnicode CMap with pdf-lib's own low-level API, so the "does every fixture
 * string survive the render" assertions run in-test — no host tools (the C5.1 spike used pdftotext on
 * the host; host tools are not test dependencies). Output: the decoded text of each page, in draw order.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

interface Token {
  kind: 'hex' | 'str' | 'name' | 'num' | 'op' | '[' | ']';
  value: string;
}

/** Tokenise a content stream (hex strings, literal strings, names, numbers, arrays, operators). */
function* tokenize(bytes: Uint8Array): Generator<Token> {
  const text = Buffer.from(bytes).toString('latin1');
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i]!;
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\u0000') {
      i++;
      continue;
    }
    if (ch === '<') {
      const j = text.indexOf('>', i);
      yield { kind: 'hex', value: text.slice(i + 1, j) };
      i = j + 1;
      continue;
    }
    if (ch === '(') {
      let j = i + 1;
      let depth = 1;
      let out = '';
      while (j < n && depth > 0) {
        const c = text[j]!;
        if (c === '\\') {
          out += text[j + 1]!;
          j += 2;
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) break;
        }
        out += c;
        j++;
      }
      yield { kind: 'str', value: out };
      i = j + 1;
      continue;
    }
    if (ch === '[' || ch === ']') {
      yield { kind: ch === '[' ? '[' : ']', value: ch };
      i++;
      continue;
    }
    if (ch === '/') {
      let j = i + 1;
      while (j < n && !'[]<>(){} \n\r\t\u0000/'.includes(text[j]!)) j++;
      yield { kind: 'name', value: text.slice(i + 1, j) };
      i = j;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '-' || ch === '+' || ch === '.') {
      let j = i + 1;
      while (j < n && '0123456789.-+'.includes(text[j]!)) j++;
      yield { kind: 'num', value: text.slice(i, j) };
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !'[]<>(){} \n\r\t\u0000/'.includes(text[j]!)) j++;
    yield { kind: 'op', value: text.slice(i, j) };
    i = j;
  }
}

/** Parse a ToUnicode CMap's bfchar/bfrange sections into a GID → string map. */
function parseCMap(bytes: Uint8Array): Map<number, string> {
  const text = Buffer.from(bytes).toString('latin1');
  const map = new Map<number, string>();
  const hex = (h: string): number => parseInt(h, 16);
  const unicode = (h: string): string =>
    h.length <= 4
      ? String.fromCodePoint(hex(h))
      : String.fromCodePoint(...(h.match(/.{4}/g) ?? []).map((quad) => hex(quad)));
  const bfchar = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfchar.exec(text))) {
    const pair = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let mm: RegExpExecArray | null;
    while ((mm = pair.exec(m[1]!))) map.set(hex(mm[1]!), unicode(mm[2]!));
  }
  const bfrange = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrange.exec(text))) {
    const range = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([\s\S]*?)\])/g;
    let mm: RegExpExecArray | null;
    while ((mm = range.exec(m[1]!))) {
      const lo = hex(mm[1]!);
      const hi = hex(mm[2]!);
      if (mm[3] !== undefined) {
        const base = hex(mm[3]!);
        for (let c = lo; c <= hi; c++) map.set(c, String.fromCodePoint(base + (c - lo)));
      } else {
        const targets = [...(mm[4] ?? '').matchAll(/<([0-9a-fA-F]+)>/g)];
        let idx = 0;
        for (let c = lo; c <= hi && idx < targets.length; c++, idx++) map.set(c, unicode(targets[idx]![1]!));
      }
    }
  }
  return map;
}

function decodeHexString(hex: string, map: Map<number, string> | undefined): string {
  if (!map) return '';
  let out = '';
  for (let i = 0; i + 3 < hex.length; i += 4) {
    const gid = parseInt(hex.slice(i, i + 4), 16);
    out += map.get(gid) ?? `\uFFFE${gid}\uFFFE`; // unmapped GID: visible in test output, never silent
  }
  return out;
}

/** Extract the text of every page, in draw order. */
export async function extractPdfText(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const pages: string[] = [];
  for (const page of doc.getPages()) {
    const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
    const maps = new Map<string, Map<number, string>>();
    if (fonts) {
      for (const [name] of fonts.entries()) {
        const fontDict = fonts.lookupMaybe(name, PDFDict);
        const toUnicode = fontDict?.get(PDFName.of('ToUnicode'));
        const stream = toUnicode ? doc.context.lookup(toUnicode) : undefined;
        if (stream instanceof PDFRawStream) {
          const decoded = stream.dict.get(PDFName.of('Filter'))
            ? decodePDFRawStream(stream).decode()
            : stream.contents;
          maps.set(name.toString().slice(1), parseCMap(decoded));
        }
      }
    }
    const contents = page.node.Contents();
    const streams: PDFRawStream[] = [];
    if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        const s = contents.lookup(i);
        if (s instanceof PDFRawStream) streams.push(s);
      }
    } else if (contents) {
      const s = doc.context.lookup(contents) ?? contents;
      if (s instanceof PDFRawStream) streams.push(s);
    }
    let pageText = '';
    for (const stream of streams) {
      const raw = stream.dict.get(PDFName.of('Filter')) ? decodePDFRawStream(stream).decode() : stream.contents;
      let font: string | null = null;
      let inArray = false;
      for (const token of tokenize(raw)) {
        if (token.kind === '[') inArray = true;
        else if (token.kind === ']') inArray = false;
        else if (token.kind === 'name') font = token.value;
        else if (token.kind === 'hex') pageText += decodeHexString(token.value, font ? maps.get(font) : undefined);
        else if (token.kind === 'str' && inArray) pageText += token.value;
      }
    }
    pages.push(pageText);
  }
  return pages;
}
