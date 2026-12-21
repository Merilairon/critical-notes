/**
 * Task C5.2 tests: the PDF renderer against the layout contract of docs/design/character-sheet-pdf.md.
 * Fixtures are choices and numbers only (§4 data rule) and parse through the shared sheet schema; every
 * test parses the produced bytes with pdf-lib (validity, page count, media boxes) and extracts the text
 * in-test with the dependency-light extractor (test/pdf-text.ts) — no host tools. Gates: page counts per
 * the layout rules, byte-determinism, the under-1 MB budget in both description modes, the glyph gate
 * over the fixed label set, and that every fixture string round-trips (no dropped glyphs).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { getRuleset } from '@cn/fivetools';
import type { CharacterSheetPayload } from '@cn/shared';
import { renderSheetPdf, PdfPagesRangeError, PDF_EPOCH, fixedLabelText } from '../src/pdf';
import { fontBytes, fontCoverage, RECT_WIDTH } from '../src/pdf/fonts';
import { classify, pieceWidth, wrapPieces, type Piece } from '../src/pdf/text';
import { geometry, type Op } from '../src/pdf/layout';
import { buildPlan } from '../src/pdf/plan';
import { SKILL_NAMES, SAVE_NAMES, PASSIVE_NAMES, ABILITY_NAMES, buildView } from '../src/pdf/view';
import { extractPdfText } from './pdf-text';
import {
  checkCffStructure,
  checkEmbeddedCffStreams,
  checkType2Program,
  extractCffStreams,
  parseCff,
  type ParsedCff,
  type WalkCtx,
} from './pdf-cff';
import {
  cjkAndUncovered2014,
  longClassLine2014,
  longName2024,
  pactMulticlass2024,
  simple2014,
  simple2024,
  stress40,
} from './fixtures/pdf-sheets';

const strip = (s: string): string => s.replace(/\s+/g, '');

async function render(sheet: Parameters<typeof renderSheetPdf>[0], options: Parameters<typeof renderSheetPdf>[1] = {}) {
  const result = await renderSheetPdf(sheet, options);
  // The validity gate: a parser must accept the bytes. updateMetadata stays off so the loaded
  // copy does not restamp its own modification date in memory (the file's dates stay the fixed epoch).
  const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
  expect(doc.getPageCount()).toBe(result.pageCount);
  return { ...result, doc, text: await extractPdfText(result.bytes) };
}

describe('C5.2 glyph gate (§8.5)', () => {
  it('every code point of the fixed label set is covered by the shipped Source Sans 3 build', () => {
    const coverage = fontCoverage('regular');
    const fixedVocabulary =
      fixedLabelText() +
      Object.values(SKILL_NAMES).join('') +
      Object.values(SAVE_NAMES).join('') +
      Object.values(PASSIVE_NAMES).join('') +
      Object.values(ABILITY_NAMES).join('') +
      // §10: the ruleset terminology values are labels too ('Race'/'Species', 'RACE TRAITS' headings)
      getRuleset('2014').terminology.race +
      getRuleset('2024').terminology.race +
      // §4.3 CB-5 (owner D20, release 1.6): the inspiration label is ruleset data, not fixedLabelText
      getRuleset('2014').terminology.inspiration +
      getRuleset('2024').terminology.inspiration;
    const missing = [...new Set([...fixedVocabulary])]
      .map((ch) => ch.codePointAt(0)!)
      .filter((cp) => cp !== 10 && !coverage.has(cp));
    expect(missing).toEqual([]);
  });

  it('the shipped Source Sans 3 build carries no U+FFFD, so the renderer draws the §8.4 rectangle', () => {
    // The gate documents the fallback decision: U+FFFD was verified absent, and the cjk fixture below
    // proves the replacement path (a drawn rectangle plus a render-log line), never a notdef box.
    expect(fontCoverage('regular').has(0xfffd)).toBe(false);
  });
});

describe('C5.2 simple fixtures: a non-caster (2 pages) and a caster (3 pages)', () => {
  it('a 2014 level-1 fighter exports a valid 2-page PDF on A4 and US Letter', async () => {
    for (const size of ['a4', 'letter'] as const) {
      const r = await render(simple2014, { size });
      expect(r.pageCount).toBe(2); // D6: a pure non-caster exports 2 pages, no empty spell page
      const { width, height } = r.doc.getPage(0)!.getSize();
      expect([width, height]).toEqual(size === 'a4' ? [595.28, 841.89] : [612, 792]);
      expect(r.warnings).toEqual([]);
    }
  });

  it('page 1 carries the 2014 labels: the RACE label, the RACE TRAITS heading, six exhaustion steps', async () => {
    const r = await render(simple2014);
    const page1 = strip(r.text[0]!);
    expect(page1).toContain('RACE'); // ID-4's label is ruleset.terminology.race upper-cased (§16.4), printed as given (§10)
    expect(page1).toContain('BranIronfell');
    expect(page1).toContain('CHARACTERSHEET'); // §16.4: the masthead right block; the name knocks out with no CHARACTER NAME label
    expect(page1).toContain('ATTHETABLE'); // §4.5: the tracking band prints blank, with its note
    expect(page1).toContain('Printedblank:thisPDFisasnapshot');
    expect(page1).toContain('123456'); // exhaustion squares numbered 1…6 (ruleset.character.exhaustionCap)
    expect(page1).not.toContain('78910'); // the 2014 cap is 6 — no seventh square exists
    const page2 = strip(r.text[1]!);
    expect(page2).toContain('RACETRAITS'); // SP-1's heading is the terminology value (§5)
    expect(page2).not.toContain('ORIGINFEAT'); // §5: absent, not empty, when ruleset.features.backgroundFeat is false
    expect(page2).not.toContain('WEAPONMASTERY');
  });

  it('a 2024 level-1 wizard exports 3 pages; every 2024 box prints and the exhaustion cap is 10', async () => {
    const r = await render(simple2024);
    expect(r.pageCount).toBe(3); // D6: page 3 exists because the payload has spells and slots
    const page1 = strip(r.text[0]!);
    expect(page1).toContain('SPECIES'); // 2024 terminology upper-cased (§16.4), data-driven
    expect(page1).toContain('78910'); // ruleset.character.exhaustionCap = 10 (§4.5)
    const page2 = strip(r.text[1]!);
    expect(page2).toContain('SPECIESTRAITS');
    expect(page2).toContain('ORIGINFEAT'); // §5: the 2024 boxes are present
    expect(page2).toContain('WEAPONMASTERY');
    expect(page2).toContain('byhand'); // C0.3 C-7: an unpicked mastery slot prints the hand marker
    const page3 = strip(r.text[2]!);
    expect(page3).toContain('SPELLCASTING');
    expect(page3).toContain('WIZARD·INT');
    expect(page3).toContain('CANTRIPS(3)');
    expect(page3).toContain('FireBolt,Light,Prestidigitation');
    expect(page3).toContain('changesonlevel-up'); // the payload's change-timing label, printed as given (§6)
  });

  it('the pact-magic multiclass prints the combined slot table beside the pact box (§6 SL-1)', async () => {
    const r = await render(pactMulticlass2024);
    expect(r.pageCount).toBe(3);
    const page3 = strip(r.text[2]!);
    expect(page3).toContain('SPELLSLOTS—COMBINED'); // multiclass heading + note (§6)
    expect(page3).toContain('Combinedmulticlasspool');
    expect(page3).toContain('PACTMAGIC');
    expect(page3).toContain('1slots·level1');
    expect(page3).toContain('recoversonashortrest');
  });

  it('the frozen footer prints on every page with the page label (§9)', async () => {
    // looped over the multi-page fixtures: simple2024, the 40-feature stress sheet and the truncated identity line
    const cases: [Parameters<typeof renderSheetPdf>[0], string][] = [
      [simple2024, 'Ysolde Rive…'],
      [stress40(true), 'Corah Vault'],
      [longClassLine2014, 'Sable quick'],
    ];
    for (const [sheet, shortName] of cases) {
      const r = await render(sheet);
      for (let i = 0; i < r.text.length; i++) {
        const page = strip(r.text[i]!);
        expect(page).toContain('GeneratedbyCriticalNotes,anunofficialfanproject.');
        expect(page).toContain('CC-BY-4.0(creativecommons.org/licenses/by/4.0).');
        expect(page).toContain(`“${strip(shortName)}”·p${i + 1}of${r.pageCount}`);
      }
    }
  });

  it('fixture text round-trips: no dropped glyphs in the names, features, attacks and spells', async () => {
    const r = await render(simple2014);
    const all = strip(r.text.join(''));
    for (const expected of [
      'Bran Ironfell', 'Fighter 1', 'Mountain Dwarf', 'Soldier', 'Lawful good',
      'Fighting Style', 'Second Wind', 'Greatsword', '2d6+3 slashing',
      'Dwarven resilience', 'Stonecunning', 'Smith\'s tools', 'Common, Dwarvish',
      '1d10', 'Max 12',
    ]) {
      expect(all).toContain(strip(expected));
    }
  });
});

describe('release 1.6 layout revision (§4.1–§5.1, owner D16–D20, D33)', () => {
  it('the identity band carries the Size and Experience points write-in boxes on both rulesets (§4.1 ID-7/ID-8)', async () => {
    for (const sheet of [simple2014, simple2024]) {
      const page1 = strip((await render(sheet)).text[0]!);
      expect(page1).toContain('SIZE');
      expect(page1).toContain('EXPERIENCEPOINTS');
    }
  });

  it('the 2014 stats row keeps the list layout: separate saves, passives and skills boxes (§4.2a)', async () => {
    const page1 = strip((await render(simple2014)).text[0]!);
    expect(page1).toContain('ABILITIES,SAVES&SKILLS'); // §16.4: the stats section header (IDIOM_LABELS.statsHeader)
    expect(page1).toContain('SAVINGTHROWS');
    expect(page1).toContain('PASSIVESCORES');
    expect(page1).toContain('SKILLS');
    expect(page1).toContain('INSPIRATION'); // CB-5: terminology.inspiration = 'Inspiration'
    expect(page1).not.toContain('HEROICINSPIRATION');
    expect(page1.split('Save').length - 1).toBe(0); // no grouped save-row labels in the list layout
    // partial payload: a skill the payload does not carry prints its name only, no total —
    // 'Arcana' (no total) is immediately followed by 'Athletics5' (payload total), in draw order
    expect(page1).toContain('ArcanaAthletics5');
  });

  it('the 2024 stats row prints the grouped layout: per-ability save and skill rows, passive strip (§4.2b)', async () => {
    const page1 = strip((await render(simple2024)).text[0]!);
    expect(page1).toContain('HEROICINSPIRATION'); // CB-5: terminology.inspiration = 'Heroic Inspiration'
    expect(page1.split('Save').length - 1).toBe(6); // one save-row label per ability group (§4.2b)
    expect(page1).toContain('PASSIVEPERCEPTION');
    expect(page1).toContain('PASSIVEINVESTIGATION');
    expect(page1).toContain('PASSIVEINSIGHT');
    expect(page1).not.toContain('SAVINGTHROWS'); // no separate saves box in the grouped layout
    expect(page1).not.toContain('PASSIVESCORES');
    // placement, not mere presence: each group draws header + score + modifier + save + its skills
    // in SKILL_ROWS order, and a skill the payload does not carry prints its name only (no total)
    expect(page1).toContain('STRENGTH8-1Save-1AthleticsDEXTERITY'); // STR group, then the DEX header
    expect(page1).toContain('INTELLIGENCE16+3Save5Arcana5History5Investigation5NatureReligion');
    expect(page1).toContain('WISDOM12+1Save3AnimalHandlingInsightMedicinePerception1SurvivalCHARISMA');
  });

  it('the attacks table head reads BONUS / DC on both rulesets (§4.4, direction L5)', async () => {
    for (const sheet of [simple2014, simple2024]) {
      expect(strip((await render(sheet)).text[0]!)).toContain('BONUS/DC');
    }
  });

  it('every fixture attack damage string prints in full on page 1, both paper sizes (D2 erratum §16.10)', async () => {
    // S3.1 defect D2: the signed 0.20 Damage fraction truncated '1d6+2 bludgeoning' on A4 at the
    // 7 pt floor with no recovery path (1.6.0 printed the full string on both sizes). The
    // 2026-12-21 erratum (signed narrow by both QA rows) widened Damage 0.20 → 0.26 — zone
    // fractions 0/0.34/0.49/0.75/1, the width taken from Name — so every fixture damage string
    // must now print in full at the 8 pt base on both sizes.
    const sheets = [
      simple2014, simple2024, stress40(false), stress40(true),
      longName2024, longClassLine2014, cjkAndUncovered2014, pactMulticlass2024,
    ];
    for (const size of ['a4', 'letter'] as const) {
      for (const sheet of sheets) {
        const page1 = strip((await render(sheet, { size })).text[0]!);
        for (const a of buildView(sheet).attacks) {
          if (a.damage === '') continue;
          expect(page1, `${size} ${a.name} damage`).toContain(strip(a.damage));
        }
      }
    }
  });

  it('page 2 carries the write-in row: physical description, treasure, attunement (§5.1, owner D18/D19)', async () => {
    for (const sheet of [simple2014, simple2024]) {
      const page2 = strip((await render(sheet)).text[1]!);
      expect(page2).toContain('PHYSICALDESCRIPTION');
      expect(page2).toContain('AGE');
      expect(page2).toContain('HEIGHT');
      expect(page2).toContain('WEIGHT');
      expect(page2).toContain('EYES');
      expect(page2).toContain('SKIN');
      expect(page2).toContain('HAIR');
      expect(page2).toContain('TREASURE');
      expect(page2).toContain('ATTUNEMENT');
      expect(page2).toContain('EXTRAFEATURES'); // EF-1 moved down to row 5, still present
    }
  });
});

describe('C5.2 overflow: the 40-feature stress case, the 80-character name, identity truncation', () => {
  it('descriptions off: 3 pages + one continuation page, under 1 MB (§7.3, §11)', async () => {
    const r = await render(stress40(false));
    expect(r.pageCount).toBe(4); // §7.3: FT-1 shows 6 features, the remaining 34 continue on one page
    expect(r.bytes.length).toBeLessThan(1_000_000);
    const page1 = strip(r.text[0]!);
    expect(page1).toContain('FightingStyle01');
    expect(page1).toContain('AbilityScoreImprovement06');
    expect(page1).not.toContain('BonusFixtureFeature07'); // the 7th row became the overflow marker
    expect(page1).toContain('continuedonpage2');
    const page2 = strip(r.text[1]!);
    expect(page2).toContain('FEATURES&TRAITS(CONTINUED)'); // §7.3: each continued section is headed
    expect(page2).toContain('BonusFixtureFeature07');
    expect(page2).toContain('ExtraAttack40'); // the deep feature (entry 40) prints on the continuation page
  });

  it('descriptions on (the D12 default): more continuation pages, still under 1 MB (§7.5)', async () => {
    const on = await render(stress40(true));
    expect(on.pageCount).toBeGreaterThan(4); // descriptions count against the budget: more pages
    expect(on.bytes.length).toBeLessThan(1_000_000);
    const all = strip(on.text.join(''));
    expect(all).toContain('Fixturefillertext,notrules'); // the description prints under the name, indented
  });

  it('the 40-feature budget holds on US Letter and in both description modes', async () => {
    for (const descriptions of ['on', 'off'] as const) {
      const letter = await render(stress40(descriptions === 'on'), { size: 'letter', descriptions });
      expect(letter.pageCount).toBe(descriptions === 'on' ? 5 : 4);
      expect(letter.bytes.length).toBeLessThan(1_000_000);
    }
  });

  it('an 80-character name fits ID-1’s three-line wrap and round-trips whole (§7.2)', async () => {
    const name = longName2024.build.name!;
    expect(name).toHaveLength(80);
    const r = await render(longName2024);
    expect(r.pageCount).toBe(2); // a non-caster, and the name fits: no truncation, no extra page
    expect(strip(r.text[0]!)).toContain(strip(name));
  });

  it('a truncated identity value prints in full in the full-values block (§7.2)', async () => {
    const r = await render(longClassLine2014);
    expect(r.pageCount).toBe(3); // 2 content pages + the full-values continuation
    const full = 'Fighter 5 (Champion) / Monk 5 (Way of the Open Hand) / Rogue 5 (Assassin)';
    const page1 = strip(r.text[0]!);
    expect(page1).toContain('…'); // the truncation is visibly marked
    expect(page1).not.toContain(strip(full)); // … and the box shows only the truncated prefix
    const page2 = strip(r.text[1]!);
    expect(page2).toContain('CONTINUED—Sablequick');
    expect(page2).toContain('sheetpage2of3');
    expect(page2).toContain('CLASSES&LEVEL');
    expect(page2).toContain(strip(full)); // the full value always appears somewhere in the PDF
    // §16.3 re-mapped the hit-dice floor to 7 pt and the combat plate is wider: the pool now fits on
    // page 1 well above the floor (measured 11 pt A4 / 11.5 pt Letter in the plate box; the old 52 pt
    // box truncated at its 9 pt floor), so it earns no full-values entry — the full value still prints
    expect(page1).toContain('5d10+5d8+5d8');
  });
});

describe('C5.2 font coverage: no tofu, no silent drops (§8)', () => {
  it('CJK text renders in the embedded Noto Sans SC and round-trips', async () => {
    const r = await render(cjkAndUncovered2014);
    expect(r.pageCount).toBe(2);
    expect(strip(r.text[0]!)).toContain('龍裔法師·稻妻の雷'); // ID-1 and the footer page label
    // the CJK face was needed and embedded (a subset; the byte size grows but stays tiny)
    expect(r.bytes.length).toBeGreaterThan(40_000);
  });

  it('an uncovered code point draws the placeholder rectangle and logs a render warning (§8.4)', async () => {
    const r = await render(cjkAndUncovered2014);
    const emojis = r.warnings.filter((w) => w.includes('U+1F642') || w.includes('U+1F643'));
    expect(emojis).toHaveLength(2);
    expect(emojis[0]!).toContain('placeholder rectangle');
    // the PDF stays valid and parseable with the drawn replacement
    expect(r.doc.getPageCount()).toBe(2);
  });

  it('measures noto-kind pieces with the Noto face, not the SS3 .notdef advance (defect D5)', () => {
    // CJK glyphs are full-width in Noto Sans SC (~1 em); the pre-fix role-based measurement used
    // the SS3 .notdef advance (~0.67 em) and under-measured every CJK run by ~2.5 pt/char, which
    // pushed right-aligned CJK text (the footer page label) past the 36 pt right margin.
    const w = pieceWidth({ text: '龍', kind: 'noto', role: 'regular' }, 10);
    expect(w).toBeGreaterThan(9); // ≈ 1 em = 10 pt; the SS3 .notdef advance measured ≈ 6.7 pt
    expect(w).toBeLessThan(11);
    // and the ss3 path is untouched: a Latin glyph still measures with its role's SS3 face
    const latin = pieceWidth({ text: 'A', kind: 'ss3', role: 'regular' }, 10);
    expect(latin).toBeGreaterThan(5);
    expect(latin).toBeLessThan(8);
  });

  it('keeps every text op inside the page margins on a CJK-name export, both sizes (D5 regression)', () => {
    // Pre-fix the footer page label on CJK-name exports overflowed the right margin by ~17 pt
    // (ink measured 19.2 pt from the paper edge against the 36 pt margin). The plan is pure, but
    // the op x positions are computed FROM the production measurement — so the verification must
    // use an INDEPENDENT ruler (fontkit straight from the font files), otherwise the test measures
    // with the same broken ruler and passes vacuously. Every text run's true drawn advance box
    // must stay inside x 36 → pageWidth − 36 on both paper sizes.
    const faces = new Map<string, ReturnType<typeof fontkit.create>>();
    const face = (key: 'regular' | 'semibold' | 'noto') => {
      let f = faces.get(key);
      if (!f) {
        f = fontkit.create(fontBytes(key));
        faces.set(key, f);
      }
      return f;
    };
    const trueWidth = (op: Extract<Op, { op: 'text' }>): number => {
      let w = 0;
      let cps = 0;
      for (const p of op.pieces) {
        cps += [...p.text].length;
        if (p.kind === 'rect') {
          w += RECT_WIDTH(op.size);
          continue;
        }
        const f = face(p.kind === 'noto' ? 'noto' : p.role);
        w += (f.layout(p.text).advanceWidth / f.unitsPerEm) * op.size;
      }
      return w + (op.tracking ?? 0) * Math.max(cps - 1, 0);
    };
    const view = buildView(cjkAndUncovered2014);
    for (const size of ['a4', 'letter'] as const) {
      const geo = geometry(size);
      const plan = buildPlan(view, { size, pages: 'all', descriptions: 'on' });
      for (const page of plan.pages) {
        for (const op of page.ops) {
          if (op.op !== 'text') continue;
          const where = `${size} p${page.label} y=${op.y} "${op.pieces.map((p) => p.text).join('').slice(0, 20)}"`;
          expect(op.x, `left edge ${where}`).toBeGreaterThanOrEqual(36 - 0.01);
          expect(op.x + trueWidth(op), `right edge ${where}`).toBeLessThanOrEqual(geo.w - 36 + 0.01);
        }
      }
    }
  });
});

describe('D1 embedded-CFF structural gate (the Noto subset must be renderer-valid)', () => {
  it('the cjk fixture embeds exactly one CFF stream (the Noto subset; the Source Sans 3 faces are TrueType)', async () => {
    const r = await render(cjkAndUncovered2014);
    expect(await extractCffStreams(r.bytes)).toHaveLength(1);
  });

  it('the embedded CFF stream is structurally valid: header offSize 1–4, FDSelect covers every charstring, subr calls in range', async () => {
    const r = await render(cjkAndUncovered2014);
    // D1 (fixed by the carried @pdf-lib/fontkit patch, patches/@pdf-lib__fontkit@1.1.1.patch): the
    // unpatched CFFSubset wrote header offSize 24 — poppler rejects the whole font — and attributed
    // cid00008 (雷) to the wrong font dict, resolving its local-subr calls to 11329/5123, out of
    // range. This gate fails on those bytes and passes on the patched subset (test/pdf-cff.ts).
    expect(await checkEmbeddedCffStreams(r.bytes)).toEqual([]);
  });
});

describe('D1 gate detecting power: the Type2 walker uses charstring semantics, not DICT semantics', () => {
  // Code-review MED on the first gate version: walkType2 applied CFF DICT number semantics to Type2
  // charstrings — byte 29 (callgsubr) was consumed as a 5-byte DICT longint so the callgsubr check
  // was unreachable dead code, byte 30 (vhcurveto) ran an unbounded DICT real-number nibble walk
  // that hung past the program end, byte 255 (16.16 fixed) desynced the walk into false failures,
  // and hintmask/cntrmask mask bytes were never skipped. These tests pin the corrected semantics
  // (test/pdf-cff.ts mirrors fontkit's own Type2 interpreter) in both directions: real defects are
  // detected, well-formed programs are never false-failed, and nothing hangs.
  let stream: Uint8Array;
  let cff: ParsedCff;
  let ctx: WalkCtx;

  beforeAll(async () => {
    const r = await renderSheetPdf(cjkAndUncovered2014, { size: 'a4' });
    const streams = await extractCffStreams(r.bytes);
    expect(streams).toHaveLength(1);
    stream = streams[0]!;
    cff = parseCff(stream);
    // FD 1 is the 22387-subr font dict that cid00008 (雷) and most glyphs map to; 593 global subrs
    ctx = { localSubrs: cff.localSubrs[1]!, globalSubrs: cff.globalSubrs, label: 'synthetic' };
  });

  it('detects an in-sync out-of-range callsubr', () => {
    // shortint 21256 (0x5308) then callsubr: 21256 + bias 1131 = 22387 ≥ 22387 local subrs
    const problems = checkType2Program(new Uint8Array([28, 0x53, 0x08, 10, 14]), ctx);
    expect(problems.some((p) => p.includes('callsubr') && p.includes('out of range'))).toBe(true);
  });

  it('reports a non-integer (fixed-16.16) call operand instead of crashing', () => {
    // byte 255 fixed 0.5 (0x00008000 = 32768/65536) then callsubr: index 0.5 + bias 1131 — invalid
    // Type2 for a call target; the gate must report the problem, not throw (code-review LOW).
    const problems = checkType2Program(new Uint8Array([255, 0x00, 0x00, 0x80, 0x00, 10, 14]), ctx);
    expect(problems.some((p) => p.includes('not an integer'))).toBe(true);
  });

  it('detects an out-of-range callgsubr (byte 29 is the callgsubr operator, not a DICT longint)', () => {
    // shortint 500 then callgsubr: 500 + bias 107 = 607 ≥ 593 global subrs. The old walker consumed
    // byte 29 as a 5-byte DICT longint, so this range check was unreachable dead code.
    const problems = checkType2Program(new Uint8Array([28, 0x01, 0xf4, 29, 14]), ctx);
    expect(problems.some((p) => p.includes('callgsubr') && p.includes('out of range'))).toBe(true);
  });

  it('detects an out-of-range callsubr that follows a vhcurveto operator (byte 30)', () => {
    // byte 30 consumes no operand bytes; the old walker ran an unbounded DICT real-number nibble
    // walk here and hung or desynced past the call.
    const problems = checkType2Program(new Uint8Array([30, 28, 0x53, 0x08, 10, 14]), ctx);
    expect(problems.some((p) => p.includes('callsubr') && p.includes('out of range'))).toBe(true);
  });

  it('skips hintmask mask bytes and still detects the call that follows', () => {
    // hstem with two args (1 stem), then hintmask skips ceil(1/8) = 1 mask byte (0x1c); the
    // shortint + callsubr after it must be walked in sync. The old walker never skipped the mask
    // byte and desynced past the call.
    const problems = checkType2Program(new Uint8Array([139, 139, 1, 19, 28, 28, 0x53, 0x08, 10, 14]), ctx);
    expect(problems.some((p) => p.includes('callsubr') && p.includes('out of range'))).toBe(true);
  });

  it('terminates cleanly on byte-30 and truncated programs (no unbounded walk, no hang)', () => {
    // Each of these made the old walker hang or read past the program end; the 20 s test timeout
    // is the guard. A truncated program is skipped cleanly (never false-failed).
    for (const prog of [[30], [30, 30, 30], [30, 28], [255, 0, 0], [12], [247], [28, 0x53], [251]]) {
      expect(checkType2Program(new Uint8Array(prog), ctx)).toEqual([]);
    }
  });

  it('does not false-fail a well-formed fixed-number program (byte 255 = 16.16 fixed, 4 operand bytes)', () => {
    // The four bytes after 255 are the fixed value, not operators — no call exists in this program.
    // The old walker treated 255 as a reserved operator and false-failed on the phantom call.
    expect(checkType2Program(new Uint8Array([255, 28, 0x53, 0x08, 10, 14]), ctx)).toEqual([]);
  });

  it('flags the D1 header defect on the real stream: header byte 3 flipped to offSize 24', () => {
    const broken = stream.slice();
    broken[3] = 24;
    const problems = checkCffStructure(parseCff(broken));
    expect(problems.some((p) => p.includes('offSize 24'))).toBe(true);
  });

  it('flags a corrupted FDSelect entry: cid00008 (雷) reassigned to the wrong font dict', () => {
    // fdSelect[8] = 2 reproduces the unpatched subset's mapping exactly; 雷's callsubr operands
    // (11222/5016/…) then resolve out of range under FD 2's 207 subrs (bias 107).
    const mutated: ParsedCff = { ...cff, fdSelect: cff.fdSelect!.map((fd, i) => (i === 8 ? 2 : fd)) };
    const problems = checkCffStructure(mutated);
    expect(problems.some((p) => p.includes('gid 8') && p.includes('out of range'))).toBe(true);
  });

  it('flags an FDSelect entry that points past the last font dict', () => {
    const mutated: ParsedCff = { ...cff, fdSelect: cff.fdSelect!.map((fd, i) => (i === 8 ? 9 : fd)) };
    const problems = checkCffStructure(mutated);
    expect(problems.some((p) => p.includes('FDSelect points at FD 9'))).toBe(true);
  });

  it('flags an inflated callsubr operand inside a real embedded charstring', () => {
    // cid00008's charstring carries shortint-encoded callsubr operands, e.g. [28, 0x2b, 0xd6, 10]
    // = operand 11222, in range under FD 1 (11222 + 1131 = 12353 < 22387). Inflating every such
    // operand to 0x7fff must be flagged.
    const original = cff.charStrings[8]!;
    const mutated = original.slice();
    let found = 0;
    for (let i = 0; i + 3 < mutated.length; i++) {
      if (mutated[i] === 28 && mutated[i + 3] === 10) {
        mutated[i + 1] = 0x7f;
        mutated[i + 2] = 0xff;
        found += 1;
      }
    }
    expect(found).toBeGreaterThan(0);
    const problems = checkCffStructure({
      ...cff,
      charStrings: cff.charStrings.map((cs, i) => (i === 8 ? mutated : cs)),
    });
    expect(problems.some((p) => p.includes('gid 8') && p.includes('out of range'))).toBe(true);
  });

  it('fails on the unpatched-stream shape: offSize 24 and the 雷 mis-mapping together (both D1 root causes)', () => {
    const broken = stream.slice();
    broken[3] = 24; // root cause A: the invalid CFF header offSize poppler rejected
    const parsed = parseCff(broken);
    // root cause B: cid00008 attributed to the wrong font dict (the unpatched subsetFontdict bug)
    const mutated: ParsedCff = { ...parsed, fdSelect: parsed.fdSelect!.map((fd, i) => (i === 8 ? 2 : fd)) };
    const problems = checkCffStructure(mutated);
    expect(problems.some((p) => p.includes('offSize 24'))).toBe(true);
    expect(problems.some((p) => p.includes('gid 8') && p.includes('out of range'))).toBe(true);
  });
});

describe('C5.2 determinism (§11): same input, byte-identical output', () => {
  it('two renders of the same sheet and options are byte-identical', async () => {
    // cjkAndUncovered2014 included since D1: the CFF subset path must stay byte-deterministic too
    for (const sheet of [simple2014, simple2024, stress40(true), longClassLine2014, cjkAndUncovered2014]) {
      const a = await renderSheetPdf(sheet, { size: 'letter' });
      const b = await renderSheetPdf(sheet, { size: 'letter' });
      expect(Buffer.from(b.bytes).equals(Buffer.from(a.bytes))).toBe(true);
    }
  });

  it('the creation and modification dates are the fixed constant, never the clock', async () => {
    const r = await render(simple2014);
    expect(r.doc.getCreationDate()!.toISOString()).toBe(PDF_EPOCH.toISOString());
    expect(r.doc.getModificationDate()!.toISOString()).toBe(PDF_EPOCH.toISOString());
  });

  it('the document title and language are set (PROJECT C5.2)', async () => {
    const r = await render(simple2014);
    expect(r.doc.getTitle()).toBe('Bran Ironfell — character sheet');
    expect(r.doc.catalog.lookup(PDFName.of('Lang'))?.toString()).toContain('en-GB');
  });

  it('different sizes and description modes produce different bytes', async () => {
    const a4 = await renderSheetPdf(stress40(false), { size: 'a4' });
    const letter = await renderSheetPdf(stress40(false), { size: 'letter' });
    expect(Buffer.from(a4.bytes).equals(Buffer.from(letter.bytes))).toBe(false);
  });
});

describe('C5.2 the `pages` option: server-side clamping (C0.5 §8)', () => {
  it('content-page selections export exactly those pages plus their continuation pages', async () => {
    expect((await render(simple2024, { pages: '1' })).pageCount).toBe(1);
    expect((await render(simple2024, { pages: '1-2' })).pageCount).toBe(2);
    expect((await render(simple2024, { pages: '3' })).pageCount).toBe(1);
    // a selection carries its own continuation pages: page 1 of the stress sheet owns the features flow
    const stress = await render(stress40(false), { pages: '1' });
    expect(stress.pageCount).toBe(2);
    expect(strip(stress.text[0]!)).toContain('continuedonpage2');
    expect(strip(stress.text[1]!)).toContain('BonusFixtureFeature07');
  });

  it('a range that clamps to nothing throws the range error the route answers with 400', async () => {
    await expect(renderSheetPdf(simple2014, { pages: '3' })).rejects.toThrow(PdfPagesRangeError);
    await expect(renderSheetPdf(simple2014, { pages: 'x' })).rejects.toThrow(PdfPagesRangeError);
    await expect(renderSheetPdf(simple2014, { pages: '3-9' })).rejects.toThrow(PdfPagesRangeError);
    // clamping, not erroring: '1-9' keeps the pages that exist
    expect((await renderSheetPdf(simple2014, { pages: '1-9' })).pageCount).toBe(2);
  });

  it('an oversized range clamps in bounded work instead of materialising the range (G6.1 F-1.6-1)', async () => {
    // Inherited defect fixed in 1.6: parseSelection looped lo..hi before clamping, so '1-1000000000'
    // stalled the event loop for minutes and a hi past 2^53 never terminated (this test would time
    // out on the old code). The selection now iterates the available pages, and every
    // previously-terminating input keeps its exact output — byte-identical to 'all' here.
    const all = await renderSheetPdf(simple2014, { pages: 'all' });
    for (const pages of ['1-1000000000', '1-999999999999999999999']) {
      const r = await renderSheetPdf(simple2014, { pages });
      expect(r.pageCount).toBe(all.pageCount);
      expect(Buffer.from(r.bytes).equals(Buffer.from(all.bytes))).toBe(true);
    }
  });
});

describe('golden fixtures are rules-consistent (guard, added 2026-12-21)', () => {
  // The renderer prints the stored snapshot and never re-derives a number (C5.2), so the golden
  // fixtures must be internally consistent or the sheet prints wrong numbers faithfully. Guard:
  // save = ability mod + PB when saveProficiency flags it; a carried skill total = governing mod
  // + the proficiency its build.skills entry carries ('key' = PB, 'key:half' = ⌊PB/2⌋,
  // 'key:expertise' = 2×PB — the suffix encoding view.ts parses for the §3.3 markers); a passive
  // = 10 + the carried total, else 10 + the governing mod + the same proficiency.
  const mod = (s: number) => Math.floor((s - 10) / 2);
  const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
  const SKILL_ABILITY: Record<string, (typeof ABILITIES)[number]> = {
    athletics: 'str',
    acrobatics: 'dex', sleightOfHand: 'dex', stealth: 'dex',
    arcana: 'int', history: 'int', investigation: 'int', nature: 'int', religion: 'int',
    animalHandling: 'wis', insight: 'wis', medicine: 'wis', perception: 'wis', survival: 'wis',
    deception: 'cha', intimidation: 'cha', performance: 'cha', persuasion: 'cha',
  };
  const fixtures: Record<string, CharacterSheetPayload> = {
    simple2014,
    simple2024,
    'stress40 (descriptions off)': stress40(false),
    'stress40 (descriptions on)': stress40(true),
    longName2024,
    longClassLine2014,
    cjkAndUncovered2014,
    pactMulticlass2024,
  };

  it('every save, carried skill total and passive matches rules math', () => {
    for (const [name, f] of Object.entries(fixtures)) {
      const d = f.derived;
      type AbilityKey = (typeof ABILITIES)[number];
      const abilities = d.abilities! as Record<AbilityKey, number>;
      const saves = d.saves! as Record<AbilityKey, number>;
      const saveProficiency = (d.saveProficiency ?? {}) as Partial<Record<AbilityKey, boolean>>;
      const skills = (d.skills ?? {}) as Record<string, number>;
      const passives = (d.passives ?? {}) as Record<string, number>;
      const problems: string[] = [];
      const pbRaw = d.proficiencyBonus;
      const pb = pbRaw ?? 0;
      if (pbRaw === undefined) problems.push('proficiencyBonus missing');
      const buildSkills: string[] = f.build.skills ?? [];
      // Proficiency per skill from the build.skills suffix encoding ('key' | 'key:half' |
      // 'key:expertise' — parsed by view.ts for the §3.3 markers). Owner decision 2026-12-21,
      // revised after code review: the payload models expertise after all; what does not exist
      // yet is a producer (the builder/validator never emits suffix strings) — that is the
      // backlog item, not a schema gap. The guard derives expectations from the suffix, so no
      // per-fixture carve-out is needed and a suffix/total mismatch cannot hide.
      const skillLevel = new Map<string, 'proficient' | 'half' | 'expertise'>();
      for (const raw of buildSkills) {
        const [key, level] = raw.split(':');
        if (key) skillLevel.set(key, level === 'half' || level === 'expertise' ? level : 'proficient');
      }
      for (const k of ABILITIES) {
        const expected = mod(abilities[k]) + (saveProficiency[k] ? pb : 0);
        if (saves[k] !== expected) problems.push(`${k} save ${saves[k]} != ${expected}`);
      }
      const skillExpected = (skill: string): number => {
        const ab = SKILL_ABILITY[skill]!;
        const level = skillLevel.get(skill);
        const bonus = level === 'expertise' ? 2 * pb : level === 'half' ? Math.floor(pb / 2) : level === 'proficient' ? pb : 0;
        return mod(abilities[ab]) + bonus;
      };
      for (const [skill, total] of Object.entries(skills)) {
        const expected = skillExpected(skill);
        if (total !== expected) problems.push(`skill ${skill} ${total} != ${expected}`);
      }
      for (const [p, val] of Object.entries(passives)) {
        const carried = skills[p];
        const expected = 10 + (carried ?? skillExpected(p));
        if (val !== expected) problems.push(`passive ${p} ${val} != ${expected}`);
      }
      expect(problems, name).toEqual([]);
    }
  });
});

describe('wrapPieces hard-break (security finding F-1.6.1-1, fixed 2026-12-21)', () => {
  // The pre-fix linear decrement re-measured every prefix from the top — O(n) shaping calls per
  // hard-broken line, quadratic per word — so a schema-legal unbroken 100-char language/tool entry
  // rendered in seconds (measured 12.6 s aggregate on a warn-only-saved sheet). The fix
  // binary-searches the longest fitting prefix (the fitOneLine pattern). These tests pin the
  // equivalence with the old linear scan and the termination/performance of the new search.
  const linearFit = (piece: Piece, text: string, maxWidth: number, size: number): number => {
    let fit = text.length;
    while (fit > 1 && pieceWidth({ ...piece, text: text.slice(0, fit) }, size) > maxWidth) fit--;
    return fit;
  };

  it('hard-breaks at exactly the prefix the pre-fix linear scan found', () => {
    // Single-kind ss3 words only: they form one chunk, so every width below the word's full width
    // forces the hard-break path (lines.length > 1 pins that the changed code actually ran — a
    // code-review LOW caught rows that never executed the search, e.g. noto pieces, which chunk
    // per character and never hard-break).
    const words = [
      'A'.repeat(100),
      'Wilfrederick'.repeat(8),
      'Supercalifragilisticexpialidocious'.repeat(3),
      'fi'.repeat(50), // ligature-shaped Latin
      'AVATAR'.repeat(15), // kern pairs
    ];
    for (const word of words) {
      const pieces = classify(word, 'regular');
      expect(pieces).toHaveLength(1);
      const piece = pieces[0]!;
      const size = 8;
      const full = pieceWidth(piece, size);
      for (const maxWidth of [40, 120, full * 0.5]) {
        const { lines } = wrapPieces([piece], maxWidth, size);
        expect(lines.length, `${word.slice(0, 12)}… @${maxWidth}pt must hard-break`).toBeGreaterThan(1);
        const firstLine = lines[0]!.pieces.map((p) => p.text).join('');
        expect(firstLine.length, `${word.slice(0, 12)}… @${maxWidth}pt`).toBe(linearFit(piece, word, maxWidth, size));
      }
    }
  });

  it('hard-breaks an adversarial unbroken word in milliseconds, not seconds', () => {
    // 20 words of the schema-legal maximum shape (100 unbroken chars) at a narrow column width.
    // Pre-fix this took seconds per word (O(n) shaping calls per hard-broken line); the bound
    // below is generous for slow CI but far under the pre-fix cost.
    const piece = classify('W'.repeat(100), 'regular')[0]!;
    const start = performance.now();
    for (let i = 0; i < 20; i++) wrapPieces([piece], 253, 8);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
