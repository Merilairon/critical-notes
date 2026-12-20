# Legal brief: the character sheet and its PDF export

| | |
|---|---|
| Task | C0.2 in [PROJECT.md](../PROJECT.md) §6c; input to decision D12 |
| Date | 2026-12-16, release 1.5 wave 1 |
| Status | Working brief for the owner and the designers of C0.4–C0.6. It does not decide anything; D12 does. |
| Related | [license-options.md](license-options.md) (M1.1), [PRD.md](../PRD.md) §12, [../../README.md](../../README.md) "Licensing", [DATA_NOTES.md §9](../../DATA_NOTES.md) |

**This is not legal advice.** It is a working brief by a compliance checker (an AI agent), built from public
license texts, the repository and the project's stated positions. It has not been reviewed by a lawyer. Before
promoting a hosted demo, an SRD-only mode (N11) or any public distribution of a sheet template, get advice from
a lawyer who knows software and game-content licensing in your jurisdiction. Everything below is about a
self-hosted instance serving the people the host invites.

## 1. What the question is

Release 1.5 adds a character sheet to the PC page and an "export as PDF" button. The PDF is generated on the
user's own server, from the user's own campaign and (for names and descriptions) the user's own 5etools clone,
and downloaded by the user who clicked the button. The official D&D character sheet — its artwork, layout
decoration, logos and fonts — belongs to Wizards of the Coast. Two separate questions follow:

1. **What may the exported PDF look like** so that it cannot be confused with, or read as a copy of, the
   official WotC form?
2. **What text may appear on it** — in particular rules text (feature and spell descriptions) read from the
   user's 5etools data — under the project's "bring your own data" position?

## 2. What Wizards of the Coast owns here

- The **artwork, logos, fonts and distinctive decoration** of the printed character sheet: clearly reserved.
  Trade dress (the look that says "this is an official D&D product") is protected even where individual words
  are not.
- The **character sheet form as published**: the specific arrangement, its wording where distinctive, and its
  decoration. A form's blank structure is a thin edge of copyright (blank forms are generally not
  copyrightable in the US), but *this* form's expression is covered. We do not rely on the thin edge; we make
  our own form.
- The **rules text** (feature, spell and species descriptions): owned, except the portions published in the
  System Reference Documents 5.1 and 5.2, which Wizards released under
  [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (see §5).
- The **game mechanics and numbers** (a proficiency bonus of +2 at level 1, six ability scores, a d20): not
  copyrightable as such. Computing and printing a character's derived numbers is not a reproduction of any
  text.
- The **trademarks** "Dungeons & Dragons" and "D&D": covered by the existing README notice (unofficial fan
  project, compatibility reference only, no logos).

## 3. The layout: allowed / not allowed

The PDF follows the *familiar arrangement* — ability scores, skills, saves, combat numbers, features, spells —
because that is what a player expects to find. The arrangement of section titles is an idea; the WotC form's
*expression* of it is not copied.

| Allowed | Not allowed |
|---|---|
| An original layout with the familiar sections, in our own arrangement, box styles, proportions and typography | Reproducing the WotC form's layout, ornament, corner art, decorative frames, watermarks or color scheme closely enough to be mistaken for it |
| Our own wording for labels, headings and instructions, even where the meaning is the same as the official form's | WotC's distinctive wording and slogans copied from the printed form |
| A plain black-and-white print-oriented design, A4 and US Letter | Any WotC logo, wordmark, cover art, sheet artwork or licensed font |
| Blank tracking boxes (death saves, conditions, exhaustion, concentration) as simple squares and lines, printed empty | Copying the distinctive graphics of the official form's death-save or pip boxes |
| A footer with our attribution and trademark notice (§6) | Any statement or implication that the sheet is official, licensed or endorsed by Wizards |

The UI Designer (C0.6) designs the form; the Legal Compliance Checker signs it off against this table, and the
sign-off is an acceptance criterion of C0.6.

## 4. The text: allowed / not allowed

The sheet carries three kinds of text: the character's own content (chosen names, typed notes), derived numbers
(computed by the engine, never copied from anywhere), and rules content (feature, spell, species and item
names and descriptions) read from the user's 5etools clone at export time.

| Allowed | Not allowed |
|---|---|
| The character's choices and computed numbers, with no limits: they are the user's own data | Shipping any rules text, names aside, inside the repository, the image, the tests or the fixtures (§4 data rule of PROJECT.md) |
| Rules text read from the user's own 5etools clone, placed on a PDF the user exports on their own machine — the same position as showing it in the app and the same as a campaign export ("an export that contains 5etools text or art stays under the terms of that content", README "Licensing") | The project distributing a template, sample or screenshot containing rules text publicly (screenshots in the repo must use choices and numbers only) |
| SRD 5.1/5.2 text, even without a 5etools clone, under CC-BY-4.0 **with the attribution required by that license** (§5) | Using CC-BY SRD text without the attribution statement |
| Short names of features, spells and items on the sheet, linked (in the app) to the existing reference renderer | Presenting the project or the sheet as licensed by, affiliated with or endorsed by Wizards |

**Design consequence for C0.6 (D12 answer recorded):** the owner decided at C0.7 (2026-12-16) that PDF
**descriptions default ON**, with names-only available by turning the option off. The attribution footer is
printed in both modes, so the CC-BY condition is met either way; the "include descriptions" question is settled
— descriptions print by default.

## 5. What the SRD allows without the data

The SRD 5.1 (2014) and 5.2 (2024) are CC-BY-4.0: anyone may reproduce, distribute and adapt the SRD text,
including commercially, provided they (a) attribute as the license requires (credit "Wizards of the Coast" in
the manner the SRD itself specifies, linked to the license) and (b) do not imply endorsement. For this project
that means:

- A character built only from SRD content (the `srd` / `srd52` flags in the data) could be exported with full
  descriptions, legally, even by a user who owns no books — the attribution footer is what makes it legal.
- The SRD does **not** include the WotC character sheet form, art or logos; nothing in CC-BY-4.0 permits
  copying the form. §3 applies unchanged.
- The SRD's attribution requirement attaches to the *text*, and adapted SRD text must indicate that it was
  changed (keep the footer's wording honest if descriptions are trimmed). Derived numbers and the user's own
  content carry no obligation; the footer covers the mix.

## 6. Fonts

The PDF embeds fonts (a PDF that relies on the viewer's font substitutions prints unreliably).

| Allowed | Not allowed |
|---|---|
| Fonts under the SIL Open Font License (or a license that equally permits embedding and redistribution inside a document): embed them in the PDF and in the app | WotC-licensed fonts (e.g. the fonts of the official books and sheet) |
| OFL fonts added to [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) with: the font's copyright line, the OFL name and version, and the reserved-font-names statement | Any font whose license forbids embedding or document redistribution |
| A fallback chain (OFL body font → a metric-compatible second OFL font → the renderer's built-in Helvetica) for characters the first font does not cover | |

The OFL requires the copyright notice and license text to accompany redistribution; bundling both in the
notices file and embedding in the PDF is permitted use (the OFL's own FAQ treats embedded document
distribution as allowed without the document itself becoming OFL).

## 7. The footer line

Every exported PDF carries the footer **on every page** (pages are printed and handed out separately; the attribution must travel with any single page). Suggested wording (C0.6 finalizes; keep all four elements):

> *Generated by Critical Notes, an unofficial fan project. Dungeons & Dragons and D&D are trademarks of
> Wizards of the Coast LLC; the official D&D character sheet is its property. Rules content on this sheet is
> read from your local data under its own terms. SRD portions: © Wizards of the Coast, licensed under
> CC-BY-4.0 (creativecommons.org/licenses/by/4.0).*

Elements: (1) unofficial-fan-project statement (trademark hygiene), (2) content ownership pointer, (3) the
"read from your local data" position (bring your own data), (4) the CC-BY attribution for SRD portions.

## 8. What the owner must confirm (D12)

The decision the owner takes in D12 (options in PROJECT.md §8) should settle, at minimum:

1. **Content sources on the sheet and the PDF**: the campaign's enabled sources (as the reference browser
   already works), cross-edition content only behind the campaign's existing "allow other-edition content"
   switch. Confirm, or narrow.
2. **Descriptions on the PDF**: **decided at D12 (2026-12-16) — descriptions default ON**; the option turns
   them off for a names-only sheet. Recorded here because the answer differs from §4's earlier recommendation.
3. **The attribution footer wording** (§7): accept, or supply the owner's own line.
4. **The layout review**: that the C0.6 sign-off against §3 of this brief is sufficient, or the owner wants a
   lawyer's look before release (recommended before any public promotion of the feature; not required for a
   private self-hosted release under the project's current stance).
5. **Fonts**: accept the OFL-only rule and the notices entry, or name preferred fonts.

## 9. Checklist used by later tasks

- [ ] C0.6's layout reviewed against §3 (Legal Compliance Checker, acceptance criterion of C0.6)
- [ ] The footer (§7) on every page of the exported PDF (C0.6, C5.2)
- [ ] Only OFL-equivalent fonts embedded; [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) updated
      (C5.2 acceptance criterion)
- [ ] No rules text in fixtures, traces, screenshots or docs (standing §4 rule; checked in C5.4's doc that
      screenshots stay out of the repo)
- [ ] The descriptions default follows the D12 answer (on by default; C5.2, C5.3)
- [x] The 1.6 direction reviewed against §3 (P1.2, signed 2026-12-20 — [character-sheet-pdf-1.6-direction-review.md](character-sheet-pdf-1.6-direction-review.md)); the point-grid spec re-sign (P2.1) and the built-result re-verification (G6.2) remain open exit criteria
