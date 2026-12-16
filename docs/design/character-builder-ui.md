# Character builder, level-up and sheet UI design (Task C0.5)

Version 1.1, 2026-12-17. Owner: UX Architect. Implementers: Frontend Developer (C3.1, C3.2, C3.3, C4.1, C5.3). QA: UI Designer; the acceptance checks of section 14 are for the Evidence Collector; section 13 is for the Accessibility Auditor. QA pass 1 applied (a targeted pass: the 2024 step list, the PDF `pages` option, the death-save band anatomy, the spell and class-choice steps, the phone sheet treatment, the dialog pattern).
Design only: no application code changed. Inputs: [character-rules.md](character-rules.md) v1.1 (C0.3, the rules ground truth; its §12 checklist and §14.3 choose-by-hand list drive the step lists here), [character-sheet.md](character-sheet.md) (C0.4: the data model, permissions, the tracking-state home, facet write-through; §5's revision model — `character`/`level_up`/`character_tracking` causes, light in presentation, `mayFold` folding), [character-sheet-pdf.md](character-sheet-pdf.md) (C0.6: the page plan, D6's page-3 existence rule, the `options` contract), [phone-layout.md](D1–D10 and 6.2's own-`<details>` sheet treatment: 320 px, 44 px targets, no sideways scroll, lanes, tokens), [tracker-ui.md](keyboard, live regions, focus after structural changes, death saves 4 and 10.1, acceptance-check format), the Trash and History panels (focus handling), [1.5 plan](../plans/1.5.md) §4.
Rules text: this doc paraphrases and copies no rules or 5etools text (PROJECT.md §4 "Data"). Copy in this doc is the app's own short wording.
Constraints that stay: Angular standalone, signals, OnPush, zoneless, Tailwind v4.1 tokens from `styles.css` (`bg-panel`, `border-line`, `text-muted`, `text-accent`, `bg-bg`, `--control`, `--focus`), no `innerHTML`, never a hard-coded colour, light and dark through the existing tokens. New code lives in `apps/web/src/app/campaign/character/` (the 1.5 plan's folder).
Pending decisions assumed as recommended, marked where they bite: **D9** (who creates characters — recommended: the GM, and a player for themselves, ≤ 3 per player), **D11** (rule strictness — recommended: block for players, GM override with a visible note), **D10** (PDF engine — recommended: server-side library). **D14 is decided** (play-tracking fields are in). C0.7 answers D8–D12 before any of this is built.

## 0. Decisions in one page

| # | Decision | Why |
|---|---|---|
| D1 | **The step list is data from the ruleset, not a hard-coded array.** `planCreation(ruleset)` (the engine's rendering of the C0.3 §1 order) returns the steps; 2014 starts at species, 2024 at class with origin before scores. | One builder serves both rulesets; no edition strings in the web app (§4 lint guard holds). |
| D2 | **The plan is recomputed after every choice.** Steps change their option lists per earlier picks (the 2014 species' granted scores; the 2024 Human origin feat; the background's three-ability set; the class's skill list and its level-1 choices). | Choices depend on earlier choices (C0.3 §1); a stale step list would offer illegal options. |
| D3 | **Every tier A/B choice is a real `<select>`/list of engine-computed options; nothing is free-typed inside a choice.** Free text appears only where the rules demand it (name, personality) or as tier C. | Tier A: "the builder offers only legal options" (§6c); typing invites illegal values the panel then has to scold. |
| D4 | **Back/Next navigation; Next is enabled only when the current step has zero errors; visited steps are buttons in the step rail.** Warnings never gate movement. | Errors block, warnings inform (the strictness rule); a user must always be able to go back and read. |
| D5 | **Ability scores: pick the method first, then assign.** Assignment is six per-ability selects of the values still legal for the method; point buy shows points left; rolls are one "Roll" button (shared dice, the roll is in the log) or typed results validated 3–18. | Keyboard- and touch-complete without drag-and-drop; rolls stay honest (logged, or typed and range-checked). |
| D6 | **The rule-check panel is a sticky right rail from `lg`, an always-visible block under the step title below `lg`.** One list, grouped errors → warnings → markers, each entry a button that focuses its field. | Errors must be visible while fixing them on a 390 px phone without scrolling backwards. |
| D7 | **Errors block (Next and Save disabled, with the reason in text); warnings (tier B choose-by-hand, non-stacking) inform; "not checked" badges (tier C) are labels, never warnings.** | The three tiers of §6c, one visible grammar: block / warn / mark. |
| D8 | **The rule-check panel announces changes politely** ("Rule check: 2 errors, 1 warning"), never steals focus, and re-announces identical states (set empty, then set). | Live feedback for screen readers without disorienting a user mid-field (tracker 8.3 pattern). |
| D9 | **GM override (D11 assumed (b)): at the final step a GM sees "Save with override" beside each error group; a note (≤ 200 chars) is required; the saved sheet shows a persistent "GM override" note.** Players never see the control, only the note. | The recommendation of D11; the override is an explicit recorded input, never a silent bypass (C0.4 §0.6). |
| D10 | **Drafts are client-side only: one `localStorage` draft per key** (`cn-bld-<campaignId>-<userId>` for creation, `cn-bld-<pageId>` for build-from-existing and build edits, `cn-lvl-<pageId>` for a level-up), autosaved on every change, kept 30 days, cleared on save or "Discard". | Nothing on the server is half-built: no draft pages in trash, history or export; a reload loses nothing (the success measure's 15-minute build must survive one). |
| D11 | **Save creates the PC page and the sheet in one transaction** (C2.2) and clears the draft; the facet fields are already written when the character appears. | The tracker, party view and difficulty see a complete character from the first second. |
| D12 | **The level-up entry is a "Level up" button on the sheet** (visible to the owner and the GM; a viewer sees the level, not the button). If the PC is a combatant in a live encounter, the entry shows a warning line first. | Manual entry per C0.3 C-14; the in-combat warning is C4.2's tested case. |
| D13 | **The wizard renders `planLevelUp` exactly: screen 1 "What changes at level N", then only the choice steps this level needs, then a summary with the HP result, then Confirm.** One revision per level-up; the Undo toast follows. | "Only the choices that level needs" (task spec); the checklist of C0.3 §12 is the engine's, the UI adds nothing and skips nothing. |
| D14 | **The HP method is chosen per level — average (the number shown), roll (shared dice, in the log), or manual (typed) — and the summary shows `hpMax 31 → 37 (+6)` before Confirm.** | The HP result must be visible before it is committed; the method is stored per level (C0.3 §5). |
| D15 | **Multiclass entry: the wizard start offers "Advance in <class>" or "Add a new class"; adding runs the prerequisite check first** (the needed scores shown inline against the sheet's abilities), then the class picker and a proficiencies-gained preview; no level-1 HP of the new class. | Prerequisites fail early and readably, not at Confirm; C0.3 §10. |
| D16 | **Spell choices are pick lists filtered to the class's list and the levels the character has slots for (cantrips are their own count-driven step with no slot filter), count-validated live;** 2014 known casters (Bard/Sorcerer/Ranger/Warlock) pick the new known spell and may replace one on level; 2024 level-locked lists are editable inside the wizard's spell step and read-only on the sheet between levels; re-preparing between levels is a sheet edit (restLong casters, both rulesets). | The counts are derived (never typed); the re-prepare and change-timing differences are the engine's, not new UI rules. |
| D17 | **The sheet is a section on the PC page.** The legacy facet form stays for `playerName`, `hpCurrent`, `hpTemp` and `inspiration` (the tracker's fields); the sheet never writes them. "Edit build" reopens the stepper in edit mode; every save is a full re-validation and one new revision. | C0.4 §2 keeps two write paths disjoint; a build fix re-validates the whole character, so no edit can create an illegal sheet. |
| D18 | **Who edits what:** viewers read; the owner and the GM edit build, choices and tracking; only the GM overrides and writes GM notes; `hpCurrent`/`hpTemp`/`inspiration` only through the existing form and the tracker. The server enforces; sheet fields and tracking controls render disabled with a short reason — **two exceptions render absent, not disabled: entry buttons the user can never use** (a viewer sees no "Level up" button; the level stays visible as text) **and GM-only controls** (the override control and GM notes are absent for a player). | The permission families of C0.4 §6 (D9 for creation); a disabled field teaches the rule, a hidden one leaves the user guessing — but a "Level up" button forever greyed is noise, and a disabled GM control tells a player the shape of GM tooling. |
| D19 | **The tracking band (D14 fields) is visible to every reader of the PC page; its controls are enabled only for the owner and the GM.** Death saves: two labelled groups of 3 `aria-hidden` pips plus `−/+` steppers — tracker 4.1's anatomy, the steppers are the 44 px targets; conditions: chips from the ruleset's condition entities plus an add picker (≤ 20, optional note); exhaustion: a stepper against the ruleset's `exhaustionModel` cap (6 or 10); concentration: one line with Clear. | The tracker's player view shows PC pips too (tracker 10.1); one home, one permission family (C0.4 §2/§6); the band reuses the tested death-save pattern instead of inventing a second one. |
| D20 | **Tracking and build changes reach other viewers on the campaign live stream, through the new `page-updated` event kind (C2.2 wiring; today's stream carries only page-shared/block-revealed/resync — ordinary page edits do not reach other viewers at all);** a polite live region announces diffs only; no optimistic updates — the server answer is the truth; a 409 shows the fresh values with a notice and the editor re-applies (never auto-replayed). | The tracker's philosophy (tracker D6, 10.3) reused; replaying a write after a conflict can silently overwrite a peer. |
| D21 | **The PDF button sits in the sheet header and opens a small options popover: page size A4 / US Letter (remembered per browser), pages (a dynamic list: All, Page 1, Pages 1–2, plus the spells page only when the sheet has spells or slots), then a download with a busy state.** The choice travels as a `pages` query parameter; `descriptions` (C0.6's second option) stays at its D12 default and is not surfaced. Disabled for legacy characters with the text "Build this character first". | The page list is data (page 3 exists only for characters with spells or slots — C0.6 D6), never a static array; the only options are the renderer contract's (`size`, `pages`); remembering the size saves a pick on every sheet. |
| D22 | **On phones the stepper collapses to "Step k of n — <title>" plus a dot row; Back/Next sit in flow after the step content, never fixed to the bottom; the rule-check block sits under the step title.** 44 px targets, `.cn-input`/`.cn-btn`, 16 px inputs, no sideways scroll. | Phone-layout D1, D4, D5, D6: below `sm` nothing new may be `fixed` at the bottom; the lanes stay as they are. |
| D23 | **Focus: a step change moves focus to the new step's heading (`tabindex="-1"`) and announces it; the rule-check panel never moves focus; a control that disappears hands focus to the nearest surviving control; never `body`.** | The Trash/History focus pattern, applied to a wizard (PROJECT §6c.8's "focus handled like the Trash and History panels"). |
| D24 | **Themes and state: existing tokens only; every state carries a word and a shape, colour only reinforces.** | Tracker D3 (WCAG 1.4.1); a dark theme is not a second palette to invent. |

## 1. Where these screens live

| Screen | Route / home | Entry points |
|---|---|---|
| Builder (create) | `apps/web/src/app/campaign/character/builder.ts`, `/c/:id/character/new` (GM) and `/c/:id/character/new?for=me` (a player, per D9) | "New character" on the campaign overview; the GM also picks "Build for <player>" and assigns at save (D9-dependent, §15 Q1) |
| Build from an existing (legacy) character | Same component, opened with a page id | "Build this character" on a legacy PC page (C3.3) |
| Level-up wizard | `character/level-up.ts`, a panel on the PC page (no route change) | "Level up" on the sheet (D12) |
| Sheet view | A section of the existing PC page (`campaign/character/sheet.ts`) | Always visible on a sheet-backed PC page; the PDF button in its header |

All four share one state model: the current **plan** (steps and their engine-computed options), the current **choices** (a plain object, the draft payload), and the **rule check** (errors, warnings, markers from the local validator over `@cn/fivetools`). The browser never reads the 5etools index; options come from `GET .../options` (C2.2) and the local validator re-runs on every change of `choices` (a `computed`).

## 2. The builder: a ruleset-driven stepper

### 2.1 Step lists per ruleset (D1, D2)

The engine returns the ordered step list; the UI renders it. The two tier A lists (C0.3 §1):

```
2014 (PHB order)                       2024 (XPHB order)
1  Species        (the merged           1  Class          (hit die, saves,
   race+subrace entity, see              proficiencies, features, and
   the note below; grants                its level-1 class choices —
   scores, size, speed,                 e.g. a 2024 Fighter's
   traits, languages)                    fighting-style feat, a 2024
2  Class          (hit die, saves,        Warlock's first invocation)
   proficiencies, features,
   its level-1 subclass for
   Cleric/Sorcerer/Warlock)
3  Ability scores (method, assign;      2  Origin         (background →
   species increases                     starting equipment →
   shown on top)                        species → 2 languages)
4  Background     (2 skills, tools,    3  Ability scores (method,
   2 languages, kit)                     assign; background
5  Equipment      (each (a)/(b) line     increases shown on top)
   or gold)                            4  Alignment
6  Alignment                            5  Details         (HP method
7  Details        (HP method at 1,         at 1, attack rows,
   attack rows, personality)             personality)
```

**The 2014 subrace has no step of its own.** The 2014 species picker offers the merged entities the engine's `mergeRacesAndSubraces` produces — "Elf (Drow)", "Elf (High)" — so the subrace is part of the species choice; the engine records the split back into the build's choices. This is C0.3 §1's engine order ("2014 species → class → scores → …"), and it keeps C1.3 and this doc on one list. The 2014 equipment step's gold option follows D5's roll-or-type pattern: one "Roll gold" button (the engine rolls the class's `goldAlternative` dice, the result recorded in the build) or a typed amount, validated as a positive number.

Numbering shown to the user is "Step k of n" for the list as it stands **now**; a re-plan can change a step's option lists (2024: the origin feat choice appears inside the origin step only for the Human species) and, when the rules ask for it, the step's own count of choices. When a re-plan drops a choice the user had already made (switching the 2024 species away from Human removes the origin feat pick), the draft keeps the choice and re-validates it on the next re-plan; the panel reports the consequence ("The equipment step changed — your picks are re-checked").

Each step shows only the options the engine computed for the current choices: the skill list is the class's minus what the background already granted (duplicates removed, per the engine, never by the UI); the species list is the campaign's visible sources (tier A core plus enabled tier B, labelled); a tier B entity whose shape the reader could not parse appears as a "choose by hand" entry instead (C1.2 markers, D7).

### 2.2 Stepper anatomy (desktop, `lg` and up)

```
+------------------------------------------------------------------------------+
| New character · 2024 ruleset                              [Discard draft]    |
|                                                                              |
|  1 Class*  2 Origin*  3 Scores  4 Alignment  5 Details      (* = done)      |
|  +----------------------------------------------------------------+ +-----+ |
|  | Step 3 of 5 — Ability scores          (h2, tabindex="-1")     | |Rule | |
|  |                                                                | |check| |
|  |  Method  ( ) Standard array  ( ) Point buy  ( ) Roll 4d6        | | 2   | |
|  |          ( ) Enter rolled results                              | |err  | |
|  |                                                                | | 1   | |
|  |  STR [15 v]  DEX [14 v]  CON [13 v]   points left: 0            | |warn | |
|  |  INT [12 v]  WIS [10 v]  CHA [ 8 v]   species: — background:    | |
|  |                                       +2 WIS / +1 INT (Acolyte)| |
|  |  Totals: STR 15 (+2) … CON 13 (+1)     [shown with the granted  | |
|  |                                       increases, labelled]      | |
|  |                                                                | |
|  |  [Back]                                       [Next: Alignment]| |
|  +----------------------------------------------------------------+ +-----+ |
+------------------------------------------------------------------------------+
```

- The step rail is a row of buttons (visited steps) and plain labels (unvisited); the current step is `aria-current="step"` and carries the visible word "current" for the dot's colour-blind reading (D24).
- The step heading is an `h2` with `tabindex="-1"` — the focus target of D23.
- "Discard draft" asks through `ConfirmService.ask()` → the shell's `cn-confirm-dialog` (`role="alertdialog"`, z-60, focus trap, Escape) and clears the `localStorage` key. The app's own dialog, never `window.confirm` (a native confirm is an e2e error, `e2e/support.ts`'s watch).

### 2.3 Dependent choices (D2, D3)

| Earlier choice | What changes later | UI consequence |
|---|---|---|
| Species (2014, a merged race+subrace entity) | Its granted scores change the score panel's "granted" line | The "granted" line recomputes; the panel re-checks the totals |
| Species (2024, Human) | An origin feat choice appears in the origin step | The step's option list grows |
| Background (2024) | Its three-ability set defines the +2/+1 (or three +1s) choice; that choice's legality is checked against the set | The set's abilities are the only ones selectable |
| Class | The skill list, save proficiencies, equipment lines (2014 (a)/(b) or 2024 A/B), spell steps at level 1 — **and the class's own level-1 choices appear inside the class step as sub-choices**: a 2024 Fighter's fighting-style feat, a 2024 Warlock's first invocation, a 2014 Cleric/Sorcerer/Warlock's subclass at level 1 (C0.3 §9) | Lists recomputed; the class step grows its sub-choices |
| Ability method | The legal values in the six selects (array leftovers / point costs / rolled results) | Selects rebuilt |

No step's options are fetched or computed by the component itself; a re-plan is one call to the engine, so the UI cannot drift from the validator.

### 2.4 Final step and Save (D9, D10, D11)

The details step ends with a "Save character" button, enabled when the whole draft has zero errors. For a GM building for a player, a "Player" select (the campaign's players) precedes it (D9-dependent). Saving:

1. `POST` the draft (the choices object, the ruleset id, the override note if any) to the create route (C2.2).
2. On success: the draft key is removed, a notice says "Character created", and the app navigates to the new PC page.
3. On a rule failure that only the server sees (the local check and the server disagree): the panel gains the server's error, tied to its field inline (§12, "rule violation"); the draft is untouched.

## 3. The rule-check panel (D6–D9)

```
+---------------------+
| Rule check          |
| 2 errors · 1 warning|   <- counts, words first, then colour
| ------------------- |
| ▲ Errors  (blocks)  |
|  ✕ Choose 2 skills  |   <- button; Enter/Space focuses the field
|  ✕ Point buy: 3     |
|    points unspent   |
| ▲ Warnings          |
|  △ Weapon mastery   |
|    is chosen by     |
|    hand             |   <- tier B (C0.3 §14.3 C-7)
| Marks               |
|  ◇ "spellbook" is   |
|    not an item      |   <- tier C "not checked" badge lives on the
| ------------------- |      field itself, listed here too
| GM: [Save with     |
|      override]      |   <- GM only, final step only, note required
+---------------------+
```

- Grouping is fixed: errors, warnings, markers (D7's grammar). Each entry's glyph differs (`✕` `△` `◇`) so no state is colour alone (D24).
- Every entry is a `<button>` whose action is to focus the offending field (never to fix it). If the field is on another step, the button first navigates there (that is a step change: D23 focus and announcement apply).
- The panel is `aria-labelledby` its title; it is **not** a live region itself — the counts line is mirrored into the page's polite live region on change (D8), phrased "Rule check: 2 errors, 1 warning." and re-set (empty, then value) so identical states re-announce.
- Warnings carry their reason in one line; they never disable anything.
- The GM override control (D9) appears only on the final step and only for a GM, beside the error list; activating it reveals a required note field (≤ 200 chars). The saved sheet shows "GM override: <note>" as a chip in the sheet header and in the level-up/build history entry.

## 4. Drafts: save, resume, reload (D10, D11)

- **Home:** `localStorage`, one key per target (`cn-bld-<campaignId>-<userId>` for creation, `cn-bld-<pageId>` for build-from-existing and build edits, `cn-lvl-<pageId>` for a level-up), payload `{ rulesetId, savedAt, step, choices }` — choices only, never derived data (those are recomputed; the draft stays small and schema-tolerant). The `cn-bld-<pageId>` key is shared by "Build this character" and "Edit build" **on purpose**: they are the same stepper over the same page, so a draft left half-finished in one resumes in the other, and nothing is lost (the legacy facet fields keep working until the first save writes the sheet).
- **When:** every choice change debounced at 300 ms; step changes immediately. No network writes.
- **Resume:** opening the builder with a stored draft shows the banner "Draft from 14:02 restored — Step 3 of 5" and jumps to the saved step (focus to the step heading, D23). A stale ruleset id (the campaign switched edition) discards the draft with the banner "Draft discarded: the campaign's ruleset changed" (a character keeps one ruleset, C0.4 §0.2).
- **Reload:** nothing is lost — on reload the banner appears as above; the wizard state (a level-up in progress) resumes the same way.
- **Two tabs:** the `storage` event refreshes an open builder from the other tab's newer draft (last write wins on `savedAt`); the banner says "Draft updated in another tab".
- **Expiry:** drafts older than 30 days are discarded silently on next open; each key holds one draft, so storage is bounded.
- **Discard:** the "Discard draft" button (confirmed through `ConfirmService.ask()` → `cn-confirm-dialog`), and a successful save, both clear the key.
- Nothing about a draft is on the server: no draft pages in trash, history, export or the MCP surface. A draft does not survive a browser data wipe — the banner on a cold open simply does not appear, which is honest ("nothing lost" means within the browser's own lifetime).

## 5. The level-up wizard (D12–D16)

### 5.1 Shape

A panel on the PC page (z-index 60 dialog semantics: `role="dialog"`, `aria-modal="true"`, focus trapped, Escape closes with a "Draft kept" notice — the level-up draft key survives an accidental close). Entry checks permission client-side and the server re-checks (D18).

```
+---------------------------------------------------------------+
| Level up — Brenna the Brave (Rogue 4 → 5)         [x close]   |
|                                                               |
| What changes at level 5                                      |
|   Proficiency bonus  +2 → +3                                 |
|   Sneak Attack 3d6 · Uncanny Dodge          <- names only    |
|   (class feature names, no rules text)                       |
|   4th-level spell slots: none (not a caster)                 |
|                                                               |
| This level needs choices:                                    |
|   1. Hit points method      2. (none other)                  |
|                                                               |
| [Back]                                     [Next: Hit points]|
+---------------------------------------------------------------+
```

Screen 1 ("what changed at this level") lists the engine's grants — PB, feature names, slot and prepared-count changes, hit dice — names and numbers only. Below it, the wizard shows **only** the choice steps this level needs (a plain Fighter 4→5 has exactly one: the HP method). Everything else on the checklist (C0.3 §12) is automatic and is listed here so the user can see it happen.

### 5.2 The choice steps

| Step | Control | Rule |
|---|---|---|
| Hit points (always) | Average (number shown) / Roll (shared dice, result in the log) / Manual (typed) | D14; the choice is stored per level |
| Subclass (at its level, per class) | Radio list of the class's subclasses (campaign-visible sources, tier A/B) | C0.3 §9; the panel blocks until one is picked |
| ASI / feat (at the class's ASI level) | Tabs "Increase scores" (two selects: +2/+1 or +1+1 as the ruleset allows) / "Take a feat" (feat list, prerequisites shown, ineligible ones disabled with the reason). **2014: the "Take a feat" tab renders only when the campaign switch is on** (the DM-approved optional variant, C0.3 §8; without it the step offers the score increase only). 2024 offers the feat list (ASI is a feat); the epic boon level offers only EB feats | C0.3 §8; the gate is the engine's campaign-switch answer, never a UI guess |
| Cantrips (when the class's cantrip count grows) | Pick list of the class's cantrips, count-validated ("2 of 3"); **no slot-level filter — cantrips have no slots** | C0.3 §7.2 (`cantripProgression`) |
| Prepared spells (restLong casters, when the prepared count grows) | Pick lists per D16: count shown as "3 of 5 prepared", add/remove buttons on each spell, slot-level filter | C0.3 §7.2; the count is derived, the picks are chosen |
| Known spells (2014 Bard/Sorcerer/Ranger/Warlock) | "Known 5 → 6: pick 1" from the class list (slot-level filter); plus the optional **"Replace one"** sub-step — pick one known spell, then its replacement from the same list — the known list changes only at level-up (C0.3 §7.2's swap rule) | The count comes from `spellsKnownProgression`, never typed |
| Level-locked lists (2024 Bard/Sorcerer/Warlock) | **Editable inside this step** — the wizard's spell step is where a level-locked list changes; on the sheet between levels the same list renders read-only with the "changes at level-up" marker | C0.3 §7.2 (`preparedSpellsChange: level`) |
| Fighting style (at the class's Fighting Style feature) | Radio list of the FS options — 2024: an FS-category feat (Fighter at 1, Paladin/Ranger at 2, from `featProgression`); 2014: the offer from the engine's hand-curated map (C0.3 C-8) | C0.3 §8; a chosen value (C0.3 §13), not a slot cost |
| Invocations (Warlock, when the pact table's count grows) | Pick list, count-validated against the table's invocation count for the class level (2024 grants 1 at level 1) | C0.3 §7.1; a chosen value (C0.3 §13) |
| Pact choice (Warlock, at 3) | Radio list of the pact options (the golden set's Pact of the Tome, R14-19) | C0.3 §13 (chosen); one pick, no count |
| Multiclass entry (new class) | Per D15 below | C0.3 §10 |

### 5.3 The five flows (sketched)

**a) Plain level-up** (Rogue 4→5, no choices beyond HP): what-changed → HP method → summary → Confirm. Two clicks and a roll.

**b) Multiclass entry** (Sorcerer 5 adding Ranger):

```
Advance in Sorcerer 5 → 6          [ ]  <- radio
Add a new class                     [x]
  Prerequisite check (shown first)
    Dex 17 ✓  (needs 13 in one primary ability)
    Cha 15 ✓  (one of each current class's)
  New class [Ranger v]
  You gain: light armor, shields,
    simple weapons, one skill,
    survival skill …              <- proficienciesGained, names only
  You do NOT gain: the Ranger's
    level-1 hit die max, saving
    throws, starting equipment    <- honest list, C0.3 §10
```

A failed prerequisite blocks the class picker (error, inline: "Needs 13 in Dex or Wis — Dex 12, Wis 10"), and the GM override (D9) is available to a GM.

**c) Subclass choice** (Wizard 2→3): what-changed names "Arcane Tradition (subclass)" → the subclass list → the subclass's own level-3 grant is listed as automatic → summary.

**d) ASI/feat** (Fighter 5→6): the tabs of 5.2; choosing a feat with a prerequisite shows it met or unmet; a feat that grants a score increase shows its own picks.

**e) Spell choices** (Wizard 4→5): "Prepared spells 6 → 8: pick 2 more" — the current 6 shown as removable, the class list filterable by slot level, count live-validated. A cantrip count that grows the same level is its own sub-step with no slot filter. A 2014 Bard 2→3 shows "Known 5 → 6: pick 1" plus the optional "Replace one known spell"; a 2024 Bard/Sorcerer/Warlock's level-locked list is **edited here** (this is the step where it changes) and renders read-only on the sheet between levels. The ranger's long-rest re-prepare is not this screen (it is a sheet edit).

### 5.4 Summary and Confirm (D13, D14)

```
+---------------------------------------------------------------+
| Summary — Brenna the Brave, level 4 → 5                       |
|                                                               |
| Hit points   31 → 37 (+6)   average d8: 5 + Con 1          |
| Proficiency  +2 → +3        Sneak Attack 3d6 · Uncanny Dodge |
| Facets written: classes, hpMax, abilities, speed, PP          |
|                                                               |
| [Back]                             [Confirm level 5]  [Cancel]|
+---------------------------------------------------------------+
```

Confirm sends the level-up (with the client's current revision); success closes the wizard, writes one revision (`level_up` cause), shows the Undo toast ("Level 5 — Undo", the C4.2 path) and clears the level-up draft. A GM override, if used, is in the payload and shown afterwards on the sheet.

## 6. The sheet view on the PC page (D17, D18, D21)

### 6.1 Layout

```
+--------------------------------------------------------------------------+
| Brenna the Brave  ·  2024 ruleset · level 5                              |
| Rogue 5 · Urchin · Halfling                        [Level up] [PDF v]    |
| [GM override: allowed Dex 12 for multiclass]  <- visible note, if any   |
+--------------------------------------------------------------------------+
| PLAY TRACKING (band, always visible; D14)                                 |
| Death saves   Successes ✓ ✓ ○ [−] 2 of 3 [+]  Failures ✕ ○ ○ [−] 1 of 3 [+]|
| Conditions    [Poisoned x] [Frightened x]            [+ Condition]        |
| Exhaustion    [−] 2 of 10 [+]  ◆◆◇◇◇◇◇◇◇◇                                |
| Concentration [ Hunter's Mark (on the ogre)     ] [Clear]                 |
+--------------------------------------------------------------------------+
| Abilities   STR 15 (+2)  DEX 20 (+5)  CON 13 (+1) …                      |
|             (each with the saves row; proficient saves marked ●)          |
| Skills      ● Acrobatics +9  ○ History +2 … (● proficient, ◐ expertise)  |
| Proficiencies  thieves' tools · simple weapons …                         |
| Attacks     Rapier +8, 1d8+5 · Shortbow +8, 1d6+5   (from the inventory)  |
| Features    Sneak Attack · Uncanny Dodge …   (names; "by hand" marked △)  |
| Spells      none (this character) — or: ability, DC, attack, slots, list |
| Equipment   (view over the character's inventory, existing blocks)        |
| Details     personality · appearance · allies (free text, owner + GM)    |
|             [Edit build]   [Build history]                               |
+--------------------------------------------------------------------------+
```

- Every derived number shows the rule behind it on demand (title text: "proficient +3 PB + Dex +4"): the §6c risk "a wrong rule looks authoritative" is answered by showing the arithmetic, not by hiding it.
- Tier C values carry the "not checked" badge (`.cn-badge`, visible word + `◇` glyph); tier B "by hand" items carry the `△` warning chip; both are **static labels** on the sheet with the one-line explanation as title text ("This value is typed, not validated" / "The data does not describe this choice; it is yours to make by hand") — no click affordance, no popover; the rule-check panel is the builder's surface.
- Features and spells list names and numbers only — no rules text is fetched or shown (the §4 data rule; the reader that wants the text has the book or the reference screen).
- Equipment is a view over the inventory (C0.4 §4): the section links to the inventory blocks, adds no second item list, and the attacks rows are derived from equipped item data.

### 6.2 Who may edit what (D18)

| Field group | Viewer | Owner (player) | GM | Path |
|---|---|---|---|---|
| Read the sheet (no `gm_notes`) | ✓ | ✓ | ✓ | the projection (C0.4 §6) |
| Play tracking (death saves, conditions, exhaustion, concentration) | — | ✓ | ✓ | the tracking band (§7) |
| Details free text (personality, appearance, allies) | — | ✓ | ✓ | inline edit on the sheet section |
| Build and choices (scores, skills, spells, equipment picks) | — | ✓ | ✓ | "Edit build" (the stepper in edit mode) or level-up; never direct field typing |
| Prepared-spell re-prepare (restLong casters, both rulesets) | — | ✓ | ✓ | a sheet edit: the spells section's "Re-prepare" button, count-validated |
| GM notes | — | — | ✓ | the GM-only field; projected away for players |
| GM override at save / level-up | — | — | ✓ | the rule-check panel (D9) |
| `hpCurrent`, `hpTemp`, `inspiration`, `playerName` | — | existing form | existing form | the legacy PC form and the tracker; the sheet never writes them |

The UI renders a field or tracking control the user may not use as **disabled with a short reason** ("Only the owner or the GM may change this during play"), never hidden — with exactly the two exceptions of D18: **entry buttons** (a viewer's page shows no "Level up" button; the level is visible as text) and **GM-only controls** (no override control, no GM notes for a player — absent, not greyed). The server is the authority and can still refuse — a refusal is an inline rule violation (§10.2).

### 6.3 Legacy characters (C3.3)

A PC page without a sheet row shows the existing PC form exactly as today, plus one button:

```
+---------------------------------------------+
| Brenna the Brave                            |
| (the current PC form: classes, hp, ac …)   |
|                                             |
| This character has no structured sheet.    |
| [Build this character]                      |
+---------------------------------------------+
```

"Build this character" opens the builder in build-from-existing mode: the ruleset is picked once (the campaign's), the current facet values pre-fill the matching steps as **choices where legal** (e.g. `classes` maps to the class picker) and as typed "not checked" values where they cannot be validated; the old facet fields keep working until the sheet is saved, and saving writes the sheet and the facets in one transaction (C0.4 §2). The PDF button is disabled here with "Build this character first" (D21).

## 7. Play tracking: edits and live updates (D19, D20, D14)

**One home.** The band edits the sheet row's tracking columns (C0.4 §2) through the sheet-update route; the edit writes a **full page-history revision with cause `character_tracking`** — light in presentation, not in storage (C0.4 §5): the history UI shows tracking rows as compact one-liners and folds consecutive `character_tracking` rows via `mayFold`. There is no second write path, and the band does not touch the tracker's encounter-local dying state — the tracker's combat state stays the tracker's; a deliberate sync, if ever wanted, is a separately designed feature (a note for §7 of PROJECT, not this release).

**Controls.**

- **Death saves:** tracker 4.1's anatomy exactly — two labelled groups ("Successes", "Failures"), each a row of three `aria-hidden` pips (success circle `✓`, failure square `✕`, filled; outline with no glyph when empty; `--control`/`--ink`/`--accent` tokens) plus `[−] 2 of 3 [+]` steppers. **The steppers are the 44 px targets; the pips are not** (1.25–1.5 rem, `aria-hidden`, so an element is never both a checkbox and hidden). The visible words "2 of 3" are what a screen reader reads — no `sr-only` duplicate, no `role="checkbox"`. **Fill interaction:** a pip fills only from the server's answer — the stepper sends the count, the band re-renders, and the pip gains its glyph and fill in the same paint; no optimistic fill (D20), so a pip and its words can never disagree. Steppers stay enabled at the ends (never `disabled`, which drops focus); the server clamps, a no-op is announced ("Brenna already has 3 successes").
- **Conditions:** chips from the ruleset's condition entities; "+ Condition" opens a picker (a filtered list of the campaign's ruleset conditions, tier A vocabulary; free-text note ≤ 200 chars optional); "×" on a chip removes it; max 20 (the schema bound), the picker says why it is disabled at the cap.
- **Exhaustion:** a `[−] 2 of 10 [+]` stepper (or "of 6" — the cap comes from the ruleset's `exhaustionModel` flag in the payload, never an edition string in the app); a pip row shows the level; the pip shape (diamonds) differs from the death-save pips' circles and squares. No effect text (data rule).
- **Concentration:** one `.cn-input` line, "Clear" button, ≤ 200 chars, saved debounced at 500 ms with a saved tick, or on blur.

**Flow of one edit:** control → optimistic **nothing** (tracker D6): the button shows a busy state (`aria-disabled`), the server answers, the band re-renders from the answer, and the live region says the sentence ("Brenna: 2 death-save failures. Concentration cleared."). A slow answer leaves the old value visible; a failed answer leaves the old value and raises the page alert; focus stays on the control used.

**Other viewers:** the PC page already listens to the campaign live stream (the SSE event-stream of `campaign/live`); a tracking or build change arrives as the new `page-updated` event (D20 — new C2.2 wiring, not an existing event kind), the sheet section re-renders, and the page's polite live region announces diffs only ("Brenna: 2 death-save failures." — never a re-announcement of the whole sheet; tracker 10.3 pattern). A viewer who cannot edit sees the same band with disabled controls.

**Stale (409):** the write carried the sheet's revision; a 409 returns the current sheet. The band re-renders with the fresh values, the alert says "Changed underneath — the sheet was updated by someone else", focus stays on the control used, and the editor re-applies (D20; no auto-replay).

## 8. The PDF button (D21)

```
[PDF v]  ->  +------------------------------+
             | Export sheet                 |
             | Page size ( ) A4 ( ) US Letter |  <- remembered (localStorage, per user+browser)
             | Pages     (x) All             |
             |            ( ) Page 1 only    |
             |            ( ) Pages 1-2      |
             |            ( ) Spells page (3)|  <- offered only when the sheet has
             |                                 |     spells or slots (C0.6 D6)
             | [Export PDF]  (busy: "Rendering…") |
             +------------------------------+
```

- The popover is a small dialog (`z-60`, focus trap, Escape); "Export PDF" calls `GET .../pages/:pid/sheet.pdf?size=a4|letter&pages=<choice>` (C5.3), the browser downloads it, the button returns to normal, and a notice says "PDF exported".
- **The `pages` parameter:** `all` (the default) or a range list of content pages — `1`, `1-2`, `3` — comma-separated or hyphenated. The server **clamps the range to the real page count of this render, continuation pages included**: each selected content page carries its own continuation pages (they are that page's overflow, C0.6 §7.3), and "All" is every page. A range that clamps to nothing (page 3 for a non-caster) is a 400 with a readable message; the client's dynamic list never sends one.
- **The option list is dynamic from the sheet payload, never a static array:** the spells-page option appears only when the character has any spells or slots of any origin (C0.6 D6's existence rule — class casting, pact magic, or feat/species grants); a non-caster's list is All / Page 1 / Pages 1–2, and "All" exports the 2-page PDF C0.6 D6 defines. Ranges are capped at the real page count, so a 2-page character is never offered "3", and a range can name a continuation page only through the content page it continues.
- **`descriptions` (C0.6's second renderer option, off by default, D12 decides): the popover does not surface it in 1.5** — the export uses the default and the checkbox is a later addition that changes nothing here (it would be one more row in the same popover).
- **Cross-doc:** the `pages` parameter is new; C5.3 must add it to the route contract and C0.6 to its `renderSheetPdf` options table (recorded in §15's cross-doc notes).
- Failures (rate limit, render timeout, permission, a clamped-empty `pages` value) show the page alert with `errorMessage(err)`; nothing about the PDF joins the MCP allowlist.
- The pages map to C0.6's page plan (1 identity+tracking, 2 background/traits, 3 spells); the layout itself — fonts, overflow, footer — is C0.6's, not this doc's. The tracking fields print **blank** (a PDF is a snapshot; the live values are here).
- If D10 lands on the browser-print option (not recommended), this button becomes "Open print view" with the same popover minus the busy state — the only D10-dependent shape change (§15 Q3).

## 9. Phone layout (D22; phone-layout D1–D10)

All of phone-layout applies; the parts that are specific:

- **Stepper on phones:** the step rail collapses to one line — `Step 3 of 5 · Ability scores` — plus a dot row (current dot filled + the word "current" in `sr-only` text of the line). The full rail is behind a "Steps" button (44 px) that opens it as a list; visited steps remain directly tappable there. Back/Next are in flow after the step content, full-width (`w-full`), Next primary (`.cn-btn-primary`).
- **Rule-check panel on phones:** an always-visible block under the step title ("Rule check — 2 errors, 1 warning"), collapsible to the counts line when closed; expanded it lists the entries as buttons. It is never `fixed`, never a bottom lane (phone-layout D6).
- **Wizard on phones:** same collapse — the "what changed" list wraps (`overflow-wrap: anywhere`), wide lists (spell lists) scroll inside their own `overflow-x-auto` wrapper (phone-layout D9), the summary's HP line wraps before it truncates.
- **Sheet on phones:** single column. The build sections (abilities, skills, proficiencies, attacks, features, spells, equipment, details) get phone-layout 6.2's own-`<details>` treatment: below `sm` they sit in a **collapsed `<details>`** whose `<summary>` (44 px) carries the label "Character sheet" and the digest line `HP 24/31 · AC 16 · Level 5` (built from the facet values, `text-muted`), so the sheet does not push the page editor ~1188 px down; at `sm` and up the summary hides and the sheet is always open, unchanged. **The tracking band stays outside the details, visible without opening** — it is live play state, not build data (D19), one compact `bg-panel`/`border-line` card that wraps to about four lines at 390. The abilities grid uses `repeat(auto-fill, minmax(min(100%, 9rem), 1fr))` (phone-layout D10); the condition chips wrap; the exhaustion pips are 1.5 rem and not targets (their steppers are the 44 px targets).
- **Targets:** every control ≥ 44 × 44 px under `touch:`/`< 640 px`; the death-save steppers are the targets (the pips are 1.5 rem, `aria-hidden`, never targets), the two groups wrap on their own lines; inputs 16 px; checkboxes 24 px inside 44 px label rows.
- **No sideways scroll** at 320 in every screen of §2–§8, at 100 % and 200 % text; `main.scrollWidth === main.clientWidth` is the check (§13).
- **Lanes:** phone-layout D6's real rule — below `sm` nothing in the builder or sheet is bottom-anchored and `fixed`; the bottom lane stays the toast's alone. The level-up wizard and the PDF popover are modal dialogs and follow the `cn-confirm-dialog` pattern (`z-60`, fixed, focus trap, Escape) — the allowed fixed overlay, like every other dialog.

## 10. Keyboard and screen-reader behaviour (D8, D23)

### 10.1 The stepper

| Event | Behaviour |
|---|---|
| Next / Back activated | The new step renders; focus moves to its `h2` (`tabindex="-1"`); the polite live region says "Step 3 of 5: Ability scores." |
| A step re-plan changes the list | The live region says "Step list changed: 5 steps. Now on step 3." Focus does not move. |
| Rail step button | Navigates like Next (it is a visited step); the same focus + announcement. |
| A field's error appears while the user is in it | Announced politely ("Point buy: 3 points unspent"); focus stays in the field; the panel updates. |
| Save succeeds | Announcement "Character created"; navigation; focus to the new page's `h1`/sheet heading. |
| Save refused | The server's error appears inline on its field; focus moves to the first offending field; the panel counts update. |

Tab order equals DOM order equals visual order at every width (tracker D8): rail, step content in reading order, Back, Next, then (on `lg`) the rule-check rail last — no CSS `order`, no `flex-direction: *-reverse`.

### 10.2 Rule violation, inline

An error is rendered **on its field first** (`aria-invalid="true"`, the message as a labelled `<p>` referenced by `aria-describedby`) and in the panel second; the panel is a navigation aid, not the only place the truth lives. A server disagreement (the local check passed, the server's failed) uses the same inline form on the field it names — the "server's disagreement shown inline" check of the plan.

### 10.3 Full keyboard paths (creation and level-up)

- **Creation:** Tab reaches the rail, then the step's controls in order; every choice is a `select`/radio/checkbox/button; the score selects are six `select`s; Next/Back are buttons; the override note field and Save are buttons/fields; the whole creation is completable with Tab, arrows, Space and Enter — no pointer anywhere.
- **Level-up:** the dialog opens with focus on its heading; the radio list of advance/multiclass, the pickers, the HP method radios and Confirm are all controls; Escape closes (draft kept); focus returns to the "Level up" button.
- **Never `body`:** when a control disappears (a re-plan removes the origin feat choice whose select held focus — switching the 2024 species away from Human; the wizard closes), focus moves to the nearest surviving control of the same step, else the step heading — the Trash/History rule, never `<body>`.

## 11. Themes (D24)

Light and dark come from the existing tokens only (`bg-panel`, `bg-bg`, `border-line`, `text-muted`, `text-accent`, `--control`, `--focus`); no new colours, no hard-coded values anywhere. State words + glyphs: error `✕`, warning `△`, marker/not-checked `◇`, override chip "GM override" with `▲`, proficient `●`, expertise `◐`. Focus rings are the global `:focus-visible`; no component overrides them. No animation is required; any fade is 150 ms inside `@media (prefers-reduced-motion: no-preference)`.

## 12. Every state designed

| State | Where | Design |
|---|---|---|
| **Loading** | Builder open, sheet open | The existing skeleton treatment (a `bg-panel` block with pulse, no spinner text); the step rail renders only after the plan arrives (no half list). |
| **Error, retry** | Options fetch, sheet fetch, save, level-up, tracking, PDF | The page's `role="alert"` region with `errorMessage(err)` and a "Try again" button (the trash pattern); the draft is untouched; focus stays on the control used. |
| **Stale (409)** | Save, level-up, tracking, build edit | The current sheet the server returned is shown: an alert "Changed underneath — someone saved while you worked", the changed values listed inline, and a choice: "Load theirs" (discard my in-flight panel state, keep the draft choices) or "Keep mine" (re-apply onto the fresh revision once). For tracking ticks there is no "keep mine": the fresh values show, the editor re-ticks (§7). |
| **Rule violation** | Any field, builder or wizard | Inline: `aria-invalid`, the message under the field, the panel entry; Next/Confirm disabled with the reason in text (D4, D7). |
| **GM override** | Final step (builder), Confirm step (wizard), afterwards on the sheet | The control (GM only) + required note; afterwards a visible "GM override: <note>" chip in the sheet header, listed in the build history entry, and the overridden rule's field keeps its error text with the chip beside it — the override is visible, never a silent green. |
| **Legacy character** | PC page without a sheet row | The old form unchanged + "Build this character" (§6.3); PDF disabled with the reason; the tracking band is absent (there is no home for it until the sheet exists — honest, not a hidden gap). |
| **Not checked (tier C)** | Typed values: manual AC notes, `special` equipment entries, tier C trait lines | The "not checked" badge (`.cn-badge`, `◇` + the words) **on the field itself**, in the panel list, and on the sheet where the value renders — a static label with the one-line explanation as title text (§6.1; no click affordance anywhere) |
| **Draft present** | Builder/wizard open | The "Draft from <time> restored" banner (§4); a second draft for the same key is never created (one per key). |
| **In combat** | Level-up entry | The warning line "Brenna is in a live encounter — level up with care" (C4.2's case); the button stays enabled (the GM is the referee). |
| **Empty** | A non-caster's spells section; no conditions | "No spells — this character is not a spellcaster." / the conditions line reads "None" — never a blank void. |

## 13. Accessibility (for the Accessibility Auditor)

Testable claims, per screen (builder, wizard, sheet):

1. **axe-core** (wcag2a, wcag2aa, wcag21aa) at 1280 and 390, light and dark, on: the builder mid-build with errors and warnings present, the wizard at the multiclass prereq failure, the sheet with a dying character (band mid-edit), the legacy page, the PDF popover: **0 violations**.
2. **Keyboard-only completion:** a full legal level-1 character in each ruleset, and a full level-up with a subclass choice, built with the keyboard alone (Tab, arrows, Space, Enter); the result matches the golden characters' numbers.
3. **Live regions:** the rule-check count change is announced politely; the step change is announced; a tracking edit is announced on the editing client and on a second viewer; no announcement steals focus; identical successive states re-announce (empty-then-set).
4. **Focus:** after every step change, dialog close, re-plan removal and save, focus is on a real element (never `body`); dialogs trap focus and return it to their opener; the global focus ring is visible on every control in both themes.
5. **200 % text** (`documentElement.style.fontSize = '200%'`) at 390: no sideways scroll, no clipped controls, buttons wrap; the sheet's grids reflow (rem minimums, phone-layout D10).
6. **320 px:** `scrollWidth === clientWidth` on `main` and the document for every screen of §2–§8.
7. **Targets:** every control ≥ 44 × 44 px under touch emulation; no control under 24 px; nothing under 12 px text.
8. **Names and state:** every control's accessible name contains its visible text (Playwright `ariaSnapshot`); `aria-invalid` on violating fields; `aria-expanded` on every collapsible (the phone sheet `<details>`, the rule-check block, the "Steps" list); no state by colour alone (the glyph checks of §11; the death-save pips are `aria-hidden`, their words are the text).
9. **No `innerHTML`**, all user text by interpolation; the GM-note sentinel and any DM-only option text are absent from the player's DOM and payloads (the leak check).

## 14. Acceptance checks for the Evidence Collector

### 14.1 Matrix

| Axis | Values |
|---|---|
| Width | 1280 × 900; 390 × 844 (touch, scale 2); 320 × 640 (overflow only); 844 × 390 landscape |
| Theme | light, dark |
| Text | 100 % and 200 % |
| Screens | builder: 2014 mid-build (the merged species choice), 2024 mid-build (origin feat, background scores), rule panel with 2 errors + 1 warning + 1 marker, GM override open; wizard: plain, multiclass (pass and fail), subclass, ASI/feat tabs (2014 with the campaign switch off and on), spells (count 1 short and exact), summary, 409; sheet: healthy, dying (band mid-edit), GM-override note present, legacy, PDF popover open (caster and non-caster), tracking disabled for a viewer |

### 14.2 Layout

- No sideways scroll at 320/390/1280, 100 % and 200 %, on every screen above; wide lists scroll in their own wrappers only.
- **Editor distance (phone-layout 6.2's check, applied to the PC page):** with the sheet `<details>` collapsed at 390 × 844, the page editor's top is within the first screen height — at most 700 px from the top of the document (phone-layout's 600 px budget plus the visible tracking band), where today's always-open sheet pushes it to ~1188 px.
- The step rail on phone is one line + dots; Back/Next in flow; nothing in these screens is bottom-anchored and `fixed` below `sm` (the wizard and PDF popover are dialogs, the allowed fixed overlay).
- The tracking band fits 320: the two death-save rows, the chips and the steppers wrap; the pips grow at 200 %.
- DOM order = visual order on the step row and the sheet band.

### 14.3 Targets and text

- Every control ≥ 44 × 44 under touch; inputs 16 px; the score selects full-width on phone; no `truncate` on any name, spell, feature or message.

### 14.4 Keyboard and live regions

- Keyboard-only creation (both rulesets) and level-up (subclass + spells) complete and legal; the wizard opens/closes with focus correct at every point.
- The rule-check panel never takes focus; the counts line announces on change; the step heading is the focus target after Next/Back/rail navigation.
- A re-plan that removes the focused step's control hands focus to the step heading (never `body`).

### 14.5 Functional (C3.1–C4.1 repeat these)

- Draft: start a build, make choices, reload mid-step — the banner appears, the same step and choices resume; discard clears the key; save clears it; a 30-day-old draft is dropped.
- GM override: a GM saves a build with one error + note; the sheet shows the "GM override" chip; a player's attempt to do the same is refused with a readable error and no override control.
- Stale: two tabs, one tracking tick each — the loser sees the 409 notice and fresh values, no silent overwrite; a level-up 409 shows the choice of §12.
- Legacy: the old form renders unchanged, "Build this character" prefills the legal steps, the facets survive untouched until save.
- Not-checked: a typed tier C value shows the badge in the panel, on the field and on the sheet.
- PDF: the popover options reach the route's query (`size` and `pages`); the spells-page option is offered for a caster and absent for a non-caster; a hand-sent `pages=3` for a non-caster answers 400 with a readable message; the button is busy during render; a rate-limited request shows the alert.
- In-combat: the level-up entry shows the warning line for a live combatant.

### 14.6 Leak check

Player context on a GM-built character: `gm_notes` sentinel and DM-only option text absent from DOM, GET payloads and SSE events; the projection tested on the sheet read, the options route and the tracking write.

### 14.7 Regression

`pnpm -s typecheck && pnpm -s lint && pnpm -s test` and `pnpm e2e` green at the desktop viewport; the sentinel tests join `visibility.test.ts`; the tracker and PC form flows unchanged (C2.3's consumer tests cover the rest).

## 15. Open questions

D-dependent items only; everything else this design settles itself.

| # | Question | Depends on | What changes if the owner decides otherwise |
|---|---|---|---|
| Q1 | Who creates characters, and does the GM's "Build for <player>" picker (with the player assignment at save) exist? Is the ≤ 3-per-player cap shown to the player as a counter ("2 of 3 characters built")? | **D9** (C0.7) | If only the GM creates: the player entry point and the picker are dropped; the cap counter never renders. The builder itself is unchanged. |
| Q2 | Does the GM override path exist at all, and is the strictness "block for players" or "warn only"? | **D11** (C0.7) | If (a) block-for-all: the "Save with override" control is removed everywhere; the note chip becomes dead markup never shown. If (c) warn-only: Next/Save stop being error-gated (D4 changes) and errors degrade to warnings. |
| Q3 | Which PDF engine, and therefore is the button "Export PDF" (a download) or "Open print view" (the browser's dialog)? | **D10** (C5.1's answer, confirmed at C0.7) | §8's popover keeps its options minus the busy state; the layout questions move to `window.print`. |
| Q4 | Does the builder offer tier B sources (the campaign's enabled non-core content) in its pickers, and how is cross-edition content labelled there? | **D12** (C0.7, content sources) | The option lists' filtering and the tier B label wording (D12's "labelled" clause); tier A/C behaviour is unaffected. |

**Cross-doc notes (not owner questions).** The `pages` export parameter of §8 does not yet exist in the other contracts: **C5.3** (`GET .../pages/:pid/sheet.pdf`) must accept `size` **and** `pages=all|<range>` with the clamping §8 defines (a clamped-empty range is a 400 with a readable message), and **C0.6** must add the `pages` row to `renderSheetPdf`'s `options` table beside `size` and `descriptions`. Nothing else in this doc extends another task's contract.
