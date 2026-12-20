# Sample-analysis verification — release 1.6, task P1.1 QA pass

| | |
|---|---|
| Date | 2026-12-20 |
| Task | P1.1 step 2 of [plans/1.6.md](../plans/1.6.md): QA challenge of [design/character-sheet-pdf-1.6.md](../design/character-sheet-pdf-1.6.md) |
| QA roles | Product Manager, UI Designer (executed in the owner's session) |
| Method | poppler `pdfinfo` / `pdftotext` / `pdftoppm` (26.12.0) and pypdf 7.4.2 field enumeration, all with `env -u LD_LIBRARY_PATH`; page renders inspected in-session under `/tmp` only — never committed, never evidence (handling rule §1 of the design doc) |
| Data rule | this note records facts and verdicts only; no sample artwork, coordinates, arrangement drawings or footer wording is reproduced here (section names are mechanics terminology per C0.2 §3) |

## Claim-by-claim verdicts

| Claim (design doc §1–§3) | Verdict | Evidence |
|---|---|---|
| 2014: 3 pages | verified | `pdfinfo`: Pages 3 |
| 2014: 612 × 792 pt (US Letter) | verified | `pdfinfo`: Page size 612 x 792 pts (letter) |
| 2014: InDesign CS6, May 2014 | verified, row relabelled | Creator "Adobe InDesign CS6 (Macintosh)", CreationDate 2014-05-30; the doc's row said "Producer" but held the Creator value — corrected (F2) |
| 2014: AcroForm with JavaScript | verified | `pdfinfo`: Form AcroForm, JavaScript yes |
| 2014: 334 fields = 212 named text/button + 122 checkboxes | verified exactly | pypdf: 334 fields = 210 `/Tx` + 2 pushbuttons (`/Btn` with the pushbutton flag) + 122 checkboxes; 210 + 2 = 212 |
| 2014: tagged | verified | `pdfinfo`: Tagged yes; `/MarkInfo /Marked true` |
| 2014: 356 KB | verified | 355,826 bytes |
| 2014: footer on every page | verified | the trademark/copyright + photocopy-permission line extracts from pages 1, 2 and 3 |
| 2014 §2 inventory (p1 identity/abilities/saves/skills/passive/combat/HP/hit dice/death saves/attacks/personality/features/proficiencies/equipment+coins; p2 description band AGE/HEIGHT/WEIGHT/EYES/SKIN/HAIR, appearance, allies, backstory, additional features, treasure; p3 spellcasting header, cantrips, levels 1–9 with slots total/expended) | verified | per-page `pdftotext` label greps; p3 three-column level arrangement confirmed by render inspection |
| 2024: 2 pages | verified | `pdfinfo`: Pages 2 |
| 2024: 603 × 774 pt (neither A4 nor Letter) | verified | `pdfinfo`: Page size 603 x 774 pts |
| 2024: InDesign 19.3, May 2024 | verified, row relabelled | Creator "Adobe InDesign 19.3 (Macintosh)", CreationDate 2024-05-22; same Producer/Creator mislabel as 2014 — corrected (F2) |
| 2024: print-only, no AcroForm, no JavaScript | verified | `pdfinfo`: Form none, JavaScript no; pypdf: no `/AcroForm` |
| 2024: untagged | verified | `pdfinfo`: Tagged no |
| 2024: 16.4 MB | verified | 16,396,247 bytes |
| 2024: footer on every page | **not reproduced — corrected (F1)** | the footer text extracts from page 2 only; page 1 has no extractable footer text and a 150-dpi render of its bottom strip shows only the tools box and corner ornaments |
| 2024 §3 inventory (p1 identity band incl. species/subclass/level/XP, AC + shield, HP temp/current/max, hit dice, death saves, proficiency bonus, abilities each with own save + governing skills, initiative/speed/size/passive Perception, weapons & damage cantrips with combined Atk Bonus/DC column, class features, heroic inspiration, equipment training, species traits, feats; p2 spellcasting header, spell slots, flat cantrips & prepared spells table with Casting/Range/Concentration-Ritual-Material columns, appearance, backstory & personality with alignment, languages, equipment with magic-item attunement, coins CP/SP/EP/GP/PP) | verified | per-page `pdftotext` label greps |
| §4 lessons each trace to a sample fact | verified | every lesson row cites facts confirmed above; no lesson rests on an unverified claim |
| No sample expression reproduced in the doc | **one breach — corrected (F3)** | the §1 table quoted the 2014 footer's permission sentence verbatim while handling rule 3 states no footer wording is reproduced; the cell now paraphrases |

## Findings and resolutions

- **F1 — 2024 footer placement.** The doc claimed the 2024 footer appears on every page; it appears on page 2 only. Resolved: the §1 table cell now states page 2 only, with the verification method named.
- **F2 — Producer/Creator mislabel.** The metadata row held the Creator strings under a "Producer" label (the actual Producers are Adobe PDF Library 10.0.1 and 17.0). Resolved: the row is relabelled "Creator / producer" with both values.
- **F3 — Verbatim footer quote vs handling rule 3.** Resolved: the 2014 footer cell paraphrases the permission sentence instead of quoting it; rule 3 now holds for the whole document.

Two stale facts were also corrected in the same pass (not sample claims): the OD7 row now records the D32 refinement (1.5.3 first, then 1.6 — both shipped 2026-12-20), and the §8 route line reference updated from 313 to 331 (1.5.2's C3.4 rest route shifted it).

**Verdict:** with F1–F3 corrected, every factual claim in the analysis document reproduces against the sample files. The document is ready for the owner's acceptance (P1.1 step 3) and the P1.2 legal boundary review.
