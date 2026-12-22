# Character builder, level-up and sheet UI design (Task C0.5)

Version 1.3, 2026-12-20 (amends 1.2 of 2026-12-17 in place; the old text stays in git history). Owner: UX Architect. Implementers: Frontend Developer (C3.1, C3.2, C3.3, C4.1, C5.3). QA: UI Designer; the acceptance checks of section 14 are for the Evidence Collector; section 13 is for the Accessibility Auditor. QA pass 1 applied (a targeted pass: the 2024 step list, the PDF `pages` option, the death-save band anatomy, the spell and class-choice steps, the phone sheet treatment, the dialog pattern). C0.7's decisions applied in this version: **D11 = (c) warn only** (decided 2026-12-16 — rule findings never block, the GM-override path does not exist) and **D12's PDF `descriptions` default ON** (§8). **Version 1.3 amendment (release 1.5.3, owner decisions D28–D32 of 2026-12-20, PROJECT.md §8):** §7's always-visible rule is amended **for the C3.4 rest group only** (D30) — on phone the rest group moves behind a disclosure, default collapsed, no stored preference (D29, D31); the combat rows stay always visible; desktop is unchanged. §14.2's editor-distance figure is **re-baselined** (D28) to the honest measured numbers with the seed stated; the measurement history (§2 baseline, B1.1 envelope) is recorded there. QA pass 2 (Product Manager, Accessibility Auditor) signed the amendment — challenge notes at the end of §7. **Version 1.4 amendment (release 1.6.2, owner decisions D36–D40 of 2026-12-21, PROJECT.md §8):** §2.1's step lists gain the Spells step after the scores step (D36); D16 and §5.2 record the implementation (tasks C7.3–C7.6) — the "Replace one" swap joins 1.6.2 (D39) and mixed-timing multiclass edits are allowed with a warning (D38); §7's Re-prepare row is marked implemented (D37); §14.2 flags the editor-distance re-measurement for after C7.3 and specifies the new step's phone treatment (pick lists scroll in their own `overflow-x-auto` wrapper, phone-layout D9). **Version 1.5 amendment (release 1.6.3, owner decisions D41–D44 of 2026-12-22, PROJECT.md §8):** D16 and §7's Re-prepare row record the per-class prepared-list model (D41) — each prepared-casting class owns its list, the flat list becomes a legacy read, mixed-timing builds need no warning compromise; D16 and §5.2 record the 2014 cantrip replacement (D42) reusing the "Replace one" sub-step pattern for the surveyed TCE optional features; §7 gains the MCP re-prepare tool note (D43, a new write tool, AppSec-reviewed); §14.2's re-measurement is scheduled as task C8.8 with the final stepper shape.
Design only: no application code changed. Inputs: [character-rules.md](character-rules.md) v1.1 (C0.3, the rules ground truth; its §12 checklist and §14.3 choose-by-hand list drive the step lists here), [character-sheet.md](character-sheet.md) (C0.4: the data model, permissions, the tracking-state home, facet write-through; §5's revision model — `character`/`level_up`/`character_tracking` causes, light in presentation, `mayFold` folding), [character-sheet-pdf.md](character-sheet-pdf.md) (C0.6: the page plan, D6's page-3 existence rule, the `options` contract), [phone-layout.md](D1–D10 and 6.2's own-`<details>` sheet treatment: 320 px, 44 px targets, no sideways scroll, lanes, tokens), [tracker-ui.md](keyboard, live regions, focus after structural changes, death saves 4 and 10.1, acceptance-check format), the Trash and History panels (focus handling), [1.5 plan](../plans/1.5.md) §4, and the owner's C0.7 decisions of 2026-12-16 ([PROJECT.md](../PROJECT.md) §8: D8–D12 all decided — D9 = (b) players may create for themselves; D10 = (a) the server PDF library; D11 = (c) warn only; D12 as stated, descriptions default ON). **D14 is decided** (play-tracking fields are in).
Rules text: this doc paraphrases and copies no rules or 5etools text (PROJECT.md §4 "Data"). Copy in this doc is the app's own short wording.
Constraints that stay: Angular standalone, signals, OnPush, zoneless, Tailwind v4.1 tokens from `styles.css` (`bg-panel`, `border-line`, `text-muted`, `text-accent`, `bg-bg`, `--control`, `--focus`), no `innerHTML`, never a hard-coded colour, light and dark through the existing tokens. New code lives in `apps/web/src/app/campaign/character/` (the 1.5 plan's folder).
All owner decisions are in ([PROJECT.md](../PROJECT.md) §8, decided 2026-12-16 at C0.7): **D9** = (b) the GM, and a player for themselves (≤ 3 per player per campaign, a GM-offable campaign setting); **D10** = (a) the server PDF library; **D11** = (c) **warn only** — rule findings never block saving or moving, and there is no GM override; **D12** as stated, with the PDF `descriptions` option defaulting **on**. The consequences this doc applies: D11 reshapes the rule-check grammar (D4, D7, D9 below) and removes every GM-override affordance; D12 sets §8's `descriptions` default. **D14 is decided** (play-tracking fields are in).

## 0. Decisions in one page

| # | Decision | Why |
|---|---|---|
| D1 | **The step list is data from the ruleset, not a hard-coded array.** `planCreation(ruleset)` (the engine's rendering of the C0.3 §1 order) returns the steps; 2014 starts at species, 2024 at class with origin before scores. | One builder serves both rulesets; no edition strings in the web app (§4 lint guard holds). |
| D2 | **The plan is recomputed after every choice.** Steps change their option lists per earlier picks (the 2014 species' granted scores; the 2024 Human origin feat; the background's three-ability set; the class's skill list and its level-1 choices). | Choices depend on earlier choices (C0.3 §1); a stale step list would offer illegal options. |
| D3 | **Every tier A/B choice is a real `<select>`/list of engine-computed options; nothing is free-typed inside a choice.** Free text appears only where the rules demand it (name, personality) or as tier C. | Tier A: "the builder offers only legal options" (§6c); typing invites illegal values the panel then has to scold. |
| D4 | **Back/Next navigation; movement is never gated by the rule check; visited steps are buttons in the step rail. Save is disabled only by a technical error (§3) — rule findings disable nothing.** | D11 = (c) warn only: a user must always be able to move, read and save; the panel's job is to inform, not to stop. |
| D5 | **Ability scores: pick the method first, then assign.** Assignment is six per-ability selects of the values still legal for the method; point buy shows points left; rolls are one "Roll" button (shared dice, the roll is in the log) or typed results validated 3–18. | Keyboard- and touch-complete without drag-and-drop; rolls stay honest (logged, or typed and range-checked). |
| D6 | **The rule-check panel is a sticky right rail from `lg`, an always-visible block under the step title below `lg`.** One list, grouped technical errors → warnings → markers, each entry a button that focuses its field. | Findings must be visible while fixing them on a 390 px phone without scrolling backwards. |
| D7 | **Rule findings are warnings — they never block saving, moving or anything else.** "Errors" remain only the technical level: malformed or unsaveable input (a payload the server's shape validation rejects, a datum the sheet cannot represent), which disables Save with the reason in text. Tier B choose-by-hand entries are warnings; "not checked" badges (tier C) are labels. | D11 = (c) warn only, decided 2026-12-16; the §6c tiers keep one grammar: the app vouches for what it computed and honestly marks what it could not — it never refuses a build on rule grounds. |
| D8 | **The rule-check panel announces changes politely** ("Rule check: 2 warnings, 1 marker"), never steals focus, and re-announces identical states (set empty, then set). | Live feedback for screen readers without disorienting a user mid-field (tracker 8.3 pattern). |
| D9 | **Rule warnings persist on the saved sheet.** Every warning that survives the save — a rule violation, an unmade required choice, a choose-by-hand entry — renders as a `△` warning chip on its field in the sheet view and rides the build/level-up history entry, exactly as it appeared in the builder. There is no GM override and no blocking: nothing the engine could not vouch for ever silently becomes clean. | D11 = (c) warn only: without a block and without an override, persistence is the honesty mechanism — the user (and every viewer) always sees what the engine could not vouch for. |
| D10 | **Drafts are client-side only: one `localStorage` draft per key** (`cn-bld-<campaignId>-<userId>` for creation, `cn-bld-<pageId>` for build-from-existing and build edits, `cn-lvl-<pageId>` for a level-up), autosaved on every change, kept 30 days, cleared on save or "Discard". | Nothing on the server is half-built: no draft pages in trash, history or export; a reload loses nothing (the success measure's 15-minute build must survive one). |
| D11 | **Save creates the PC page and the sheet in one transaction** (C2.2) and clears the draft; the facet fields are already written when the character appears. | The tracker, party view and difficulty see a complete character from the first second. |
| D12 | **The level-up entry is a "Level up" button on the sheet** (visible to the owner and the GM; a viewer sees the level, not the button). If the PC is a combatant in a live encounter, the entry shows a warning line first. | Manual entry per C0.3 C-14; the in-combat warning is C4.2's tested case. |
| D13 | **The wizard renders `planLevelUp` exactly: screen 1 "What changes at level N", then only the choice steps this level needs, then a summary with the HP result, then Confirm.** One revision per level-up; the Undo toast follows. | "Only the choices that level needs" (task spec); the checklist of C0.3 §12 is the engine's, the UI adds nothing and skips nothing. |
| D14 | **The HP method is chosen per level — average (the number shown), roll (shared dice, in the log), or manual (typed) — and the summary shows `hpMax 31 → 37 (+6)` before Confirm.** | The HP result must be visible before it is committed; the method is stored per level (C0.3 §5). |
| D15 | **Multiclass entry: the wizard start offers "Advance in <class>" or "Add a new class"; adding runs the prerequisite check first** (the needed scores shown inline against the sheet's abilities), then the class picker and a proficiencies-gained preview; no level-1 HP of the new class. | Prerequisites fail early and readably, not at Confirm; C0.3 §10. |
| D16 | **Spell choices are pick lists filtered to the class's list and the levels the character has slots for (cantrips are their own count-driven step with no slot filter), count-validated live;** 2014 known casters (Bard/Sorcerer/Ranger/Warlock) pick the new known spell and may replace one on level; 2024 level-locked lists are editable inside the wizard's spell step and read-only on the sheet between levels; re-preparing between levels is a sheet edit (restLong casters, both rulesets). **Implementation (1.6.2, tasks C7.3–C7.6, D36–D39):** the creation Spells step, the sheet Re-prepare edit and the long-rest re-prepare implement this; the "Replace one" swap joins 1.6.2 (D39, C7.6); mixed-timing multiclass edits are allowed with a warning (D38). **Implementation (1.6.3, tasks C8.2–C8.5, D41–D42):** prepared lists become per class (D41) — the wizard, sheet and band edit each class's own list and mixed-timing builds need no warning compromise; the 2014 cantrip replacement (D42) reuses the "Replace one" sub-step for the surveyed TCE optional features at ASI-granting levels. | The counts are derived (never typed); the re-prepare and change-timing differences are the engine's, not new UI rules. |
| D17 | **The sheet is a section on the PC page.** The legacy facet form stays for `playerName`, `hpCurrent`, `hpTemp` and `inspiration` (the tracker's fields); the sheet never writes them. "Edit build" reopens the stepper in edit mode; every save is a full re-validation and one new revision. | C0.4 §2 keeps two write paths disjoint; a build fix re-validates the whole character, so no edit can create an illegal sheet. |
| D18 | **Who edits what:** viewers read; the owner and the GM edit build, choices and tracking; only the GM writes GM notes; `hpCurrent`/`hpTemp`/`inspiration` only through the existing form and the tracker. The server enforces; sheet fields and tracking controls render disabled with a short reason — **two exceptions render absent, not disabled: entry buttons the user can never use** (a viewer sees no "Level up" button; the level stays visible as text) **and GM-only controls** (GM notes are absent for a player). | The permission families of C0.4 §6, with D9 = (b) for creation; a disabled field teaches the rule, a hidden one leaves the user guessing — but a "Level up" button forever greyed is noise, and a disabled GM control tells a player the shape of GM tooling. |
| D19 | **The tracking band (D14 fields) is visible to every reader of the PC page; its controls are enabled only for the owner and the GM.** Death saves: two labelled groups of 3 `aria-hidden` pips plus `−/+` steppers — tracker 4.1's anatomy, the steppers are the 44 px targets; conditions: chips from the ruleset's condition entities plus an add picker (≤ 20, optional note); exhaustion: a stepper against the ruleset's `exhaustionModel` cap (6 or 10); concentration: one line with Clear. | The tracker's player view shows PC pips too (tracker 10.1); one home, one permission family (C0.4 §2/§6); the band reuses the tested death-save pattern instead of inventing a second one. |
| D20 | **Tracking and build changes reach other viewers on the campaign live stream, through the new `page-updated` event kind (C2.2 wiring; today's stream carries only page-shared/block-revealed/resync — ordinary page edits do not reach other viewers at all);** a polite live region announces diffs only; no optimistic updates — the server answer is the truth; a 409 shows the fresh values with a notice and the editor re-applies (never auto-replayed). | The tracker's philosophy (tracker D6, 10.3) reused; replaying a write after a conflict can silently overwrite a peer. |
| D21 | **The PDF button sits in the sheet header and opens a small options popover: page size A4 / US Letter (remembered per browser), pages (a dynamic list: All, Page 1, Pages 1–2, plus the spells page only when the sheet has spells or slots), then a download with a busy state.** The choice travels as a `pages` query parameter; `descriptions` (C0.6's second option) stays at its decided default — **on** (D12, 2026-12-16) — and is not surfaced. Disabled for legacy characters with the text "Build this character first". | The page list is data (page 3 exists only for characters with spells or slots — C0.6 D6), never a static array; the only options are the renderer contract's (`size`, `pages`); remembering the size saves a pick on every sheet. |
| D22 | **On phones the stepper collapses to "Step k of n — <title>" plus a dot row; Back/Next sit in flow after the step content, never fixed to the bottom; the rule-check block sits under the step title.** 44 px targets, `.cn-input`/`.cn-btn`, 16 px inputs, no sideways scroll. | Phone-layout D1, D4, D5, D6: below `sm` nothing new may be `fixed` at the bottom; the lanes stay as they are. |
| D23 | **Focus: a step change moves focus to the new step's heading (`tabindex="-1"`) and announces it; the rule-check panel never moves focus; a control that disappears hands focus to the nearest surviving control; never `body`.** | The Trash/History focus pattern, applied to a wizard (PROJECT §6c.8's "focus handled like the Trash and History panels"). |
| D24 | **Themes and state: existing tokens only; every state carries a word and a shape, colour only reinforces.** | Tracker D3 (WCAG 1.4.1); a dark theme is not a second palette to invent. |

## 1. Where these screens live

| Screen | Route / home | Entry points |
|---|---|---|
| Builder (create) | `apps/web/src/app/campaign/character/builder.ts`, `/c/:id/character/new` (GM) and `/c/:id/character/new?for=me` (a player, per D9 = (b), decided) | "New character" on the campaign overview; the GM also picks "Build for <player>" and assigns at save; a player sees their built-so-far count ("2 of 3 characters built") against D9's cap |
| Build from an existing (legacy) character | Same component, opened with a page id | "Build this character" on a legacy PC page (C3.3) |
| Level-up wizard | `character/level-up.ts`, a panel on the PC page (no route change) | "Level up" on the sheet (D12) |
| Sheet view | A section of the existing PC page (`campaign/character/sheet.ts`) | Always visible on a sheet-backed PC page; the PDF button in its header |

All four share one state model: the current **plan** (steps and their engine-computed options), the current **choices** (a plain object, the draft payload), and the **rule check** (technical errors, warnings, markers from the local validator over `@cn/fivetools` — D7's grammar). The browser never reads the 5etools index; options come from `GET .../options` (C2.2) and the local validator re-runs on every change of `choices` (a `computed`).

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

**Amendment 2026-12-21 (release 1.6.2, D36) — the Spells step.** Both lists gain a **Spells** step after the ability-scores step: 2014 → 1 Species, 2 Class, 3 Ability scores, **4 Spells**, 5 Background, 6 Equipment, 7 Alignment, 8 Details; 2024 → 1 Class, 2 Origin, 3 Ability scores, **4 Spells**, 5 Alignment, 6 Details (the origin run is unchanged). The step offers the level-1 picks per the class model — cantrips (no slot filter), known, prepared (slot-level filter), and the spellbook for knownFixed casters, who prepare only from the book (character-rules.md §7.2's creation row). It follows the scores step because the 2014 prepared formula (`level + casting mod`) needs the casting ability modifier. The code block above and the §2.2 anatomy sketch still show the pre-1.6.2 lists; "Step k of n" numbering follows the list as it stands now.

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

The details step ends with a "Save character" button, enabled unless the draft is unsaveable as a payload (a technical error, §3 — rule findings never disable it). For a GM building for a player, a "Player" select (the campaign's players) precedes it (D9 = (b)). Saving:

1. `POST` the draft (the choices object and the ruleset id) to the create route (C2.2).
2. On success: the draft key is removed, a notice says "Character created", and the app navigates to the new PC page. Rule warnings in the draft ride the save and stay visible on the sheet (D9).
3. A rule finding only the server sees (the local check and the server disagree) is added as a warning tied to its field inline (§12, "rule violation"); the draft is untouched and the save stands. A payload the server's shape validation rejects is the technical-error path: the alert names the field, the draft is untouched, and the user retries.

## 3. The rule-check panel (D6–D9)

```
+---------------------+
| Rule check          |
| 2 warn · 1 marker   |   <- counts, words first, then colour
| ------------------- |
| ▲ Warnings          |   <- never block anything (D11 warn only)
|  △ Choose 2 skills  |   <- button; Enter/Space focuses the field
|  △ Point buy: 3     |
|    points unspent   |
|  △ Needs 13 in Dex  |
|    or Wis — a rule  |
|    violation        |
| Marks               |
|  ◇ "spellbook" is   |
|    not an item      |   <- tier C "not checked" badge lives on the
| ------------------- |      field itself, listed here too
| Warnings stay on    |
| the sheet (D9)      |
+---------------------+
```

- Grouping is fixed: **technical errors** (`✕`, rare: an unsaveable payload — D7's technical level), **warnings** (`△`: rule violations, unmade required choices, tier B choose-by-hand such as weapon mastery, non-stacking), **markers** (`◇`). Each entry's glyph differs so no state is colour alone (D24).
- Every entry is a `<button>` whose action is to focus the offending field (never to fix it). If the field is on another step, the button first navigates there (that is a step change: D23 focus and announcement apply).
- The panel is `aria-labelledby` its title; it is **not** a live region itself — the counts line is mirrored into the page's polite live region on change (D8), phrased "Rule check: 2 warnings, 1 marker." and re-set (empty, then value) so identical states re-announce.
- Warnings carry their reason in one line; they disable nothing (D4, D7) and they never disappear on their own: every warning still true at save time persists as a `△` chip on its field in the sheet view and in the build/level-up history entry (D9) — the saved character always shows what the engine could not vouch for, after reload and to every viewer.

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
| Subclass (at its level, per class) | Radio list of the class's subclasses (campaign-visible sources, tier A/B) | C0.3 §9; the step cannot be skipped (D13), but leaving the pick empty is a warning that stays on the sheet (D9), not a block |
| ASI / feat (at the class's ASI level) | Tabs "Increase scores" (two selects: +2/+1 or +1+1 as the ruleset allows) / "Take a feat" (feat list, prerequisites shown, ineligible ones disabled with the reason). **2014: the "Take a feat" tab renders only when the campaign switch is on** (the DM-approved optional variant, C0.3 §8; without it the step offers the score increase only). 2024 offers the feat list (ASI is a feat); the epic boon level offers only EB feats | C0.3 §8; the gate is the engine's campaign-switch answer, never a UI guess |
| Cantrips (when the class's cantrip count grows) | Pick list of the class's cantrips, count-validated ("2 of 3"); **no slot-level filter — cantrips have no slots** | C0.3 §7.2 (`cantripProgression`) |
| Prepared spells (restLong casters, when the prepared count grows) | Pick lists per D16: count shown as "3 of 5 prepared", add/remove buttons on each spell, slot-level filter | C0.3 §7.2; the count is derived, the picks are chosen |
| Known spells (2014 Bard/Sorcerer/Ranger/Warlock) | "Known 5 → 6: pick 1" from the class list (slot-level filter); plus the optional **"Replace one"** sub-step — pick one known spell, then its replacement from the same list — the known list changes only at level-up (C0.3 §7.2's swap rule). **Implementation note (C4.1, recorded for the owner): 1.5 ships without the "Replace one" sub-step** — the engine's `applyLevelUp` merges new known spells only, so a 2014 known-spell caster never gets a swap path in 1.5. The step's wording never promises one. Whether the swap joins 1.5.x or the backlog is the owner's call — **resolved 2026-12-21 (D39): the swap joins 1.6.2** (task C7.6: an `applyLevelUp` removal path plus this sub-step); until C7.6 ships, the wording still never promises one | The count comes from `spellsKnownProgression`, never typed |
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

A failed prerequisite shows inline (warning: "Needs 13 in Dex or Wis — Dex 12, Wis 10"); the pick stays possible (D11 warn only) and the warning travels with the choice onto the saved sheet (D9).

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

Confirm sends the level-up (with the client's current revision); success closes the wizard, writes one revision (`level_up` cause), shows the Undo toast ("Level 5 — Undo", the C4.2 path) and clears the level-up draft. Rule warnings from the wizard ride the level-up log and stay visible on the sheet (D9).

## 6. The sheet view on the PC page (D17, D18, D21)

### 6.1 Layout

```
+--------------------------------------------------------------------------+
| Brenna the Brave  ·  2024 ruleset · level 5                              |
| Rogue 5 · Urchin · Halfling                        [Level up] [PDF v]    |
| [△ Needs 13 in Dex or Wis for Ranger]   <- rule warnings persist (D9)  |
+--------------------------------------------------------------------------+
| PLAY TRACKING (band; D14 — §7 amendment: on phone the rest group is       |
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

- **§7 amendment (2026-12-20, D29–D31):** the diagram is the desktop shape. On phone the combat rows (death saves, conditions, exhaustion, concentration) stay always visible as drawn; the C3.4 rest group (not drawn here — Short/Long rest, the spend steppers) sits behind its own collapsed disclosure. The always-visible rule is amended for the rest group only (D30); the full interaction spec is at the end of §7.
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
| Prepared-spell re-prepare (restLong casters, both rulesets) | — | ✓ | ✓ | a sheet edit: the spells section's "Re-prepare" button, count-validated — **implemented 1.6.2 (C7.4/C7.5, D37)**: also inside the long-rest flow (`POST .../rest` with the optional `prepared` list, one transaction); mixed-timing builds edit with a warning (D38). **1.6.3 (D41, tasks C8.3–C8.4):** the edit is per class — each prepared-casting class's own list and timing marker; the MCP re-prepare tool (D43, C8.3) is a third write path through the same shared gate, AppSec-reviewed |
| GM notes | — | — | ✓ | the GM-only field; projected away for players |
| `hpCurrent`, `hpTemp`, `inspiration`, `playerName` | — | existing form | existing form | the legacy PC form and the tracker; the sheet never writes them |

The UI renders a field or tracking control the user may not use as **disabled with a short reason** ("Only the owner or the GM may change this during play"), never hidden — with exactly the two exceptions of D18: **entry buttons** (a viewer's page shows no "Level up" button; the level is visible as text) and **GM-only controls** (no GM notes for a player — absent, not greyed). Rule warnings render as `△` chips on their fields here exactly as in the builder (D9); the server is the authority and can still refuse a write — a refusal is an inline technical error (§10.2).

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

**Amendment 2026-12-20 (release 1.5.3, owner decisions D28–D31, PROJECT.md §8) — the rest-group disclosure on phone.** The always-visible rule above is amended **for the C3.4 rest group only** (D30): the combat rows (death saves, conditions with their add form, exhaustion, concentration) stay always visible to every reader on every width, exactly as specified above; the rest group (Short rest / Long rest buttons, the spell-slot steppers per level, pact slots, hit dice per class, the class resources) moves behind a disclosure on phone. The measured reason: the always-visible band costs 530 px on a clean level-1 character and 1606–2146 px on loaded level-20 characters at 390×844 (B1.1 envelope, `docs/qa/band-measurement-1.5.3.md`), which no in-place compaction can bring within any honest editor-distance budget; the owner chose hybrid B with a re-baselined figure (D28, D29) knowing the loaded worst case remains over (§14.2).

**The interaction, completely (D29/D31):**

- **What is disclosed by what.** On phone — the LayoutService phone query (`max-width: 639.98px` or short landscape), the same signal the sheet's own `<details>` keys off, so the page's phone treatment is one condition — the rest group renders inside a native `<details>` whose `<summary>` is one 44 px row labelled "Rest and resources" with a one-line read-only digest of the pools present (e.g. "9 slot levels · pact · 3 hit-dice pools · 2 resources", `text-muted`, wrapping, never truncated). The combat rows render outside it, unchanged. On desktop (wider than the phone query) the `<details>` wrapper is **not rendered at all** — the rest group renders exactly as in 1.5.2, so the desktop DOM and pixels are unchanged (pixel-compared against `main` at certification: byte-identical band screenshots at 1280×900).
- **Default state.** Collapsed on phone, on every page load (D31: **no stored preference** — no localStorage, no server column, no schema change; the open state lives only in a component signal for the current page view, the phone-layout 6.2 `sheetOpen` pattern). Desktop: not applicable (no disclosure rendered).
- **State across re-renders.** The band re-renders from every server answer; the disclosure's open state is held in the signal, not in the DOM default, so a write from a disclosed control does not collapse the region under the user. If a fresh sheet removes the rest group entirely (`hasRest()` false), the disclosure disappears with it.
- **Focus handling.** Toggling keeps focus on the `<summary>` (native `<details>` behaviour — no script moves it). If a re-render removes the focused control (a pool disappears), focus moves to the summary, never to `body`. Collapsing while focus is inside moves focus to the summary first.
- **Keyboard and screen reader.** Native `<details>`/`<summary>`: the summary is focusable and operable with Enter/Space, exposes `aria-expanded` natively, and collapsed content is not focusable — no re-implementation with a button + `aria-controls` (which would need a full keyboard spec of its own). The summary's accessible name comes from its content — "Rest and resources" plus the digest, the same content-derived naming as the sheet's own summary — so label-in-name holds by construction. The summary is not a heading — heading order is untouched (the band's h2 "Play tracking" still follows the page title's h1 directly).
- **Live region.** Unchanged: writes announce diffs only through the band's polite region, from disclosed controls exactly as from visible ones. Expanding or collapsing the disclosure itself is not announced through the live region (the native expanded state is the announcement).
- **The 44 px floor.** The summary is a 44 px target; every control inside keeps its existing 44 px treatment; `smallTargets` measures the summary and every disclosed control on every phone leg, no skips.
- **What does not change.** The D14 one-home write path: every control, disclosed or not, keeps writing through the existing `send`/`sendSpend`/`sendRest` paths and the one sheet-update route — no server change, no new route. The tracker's ownership of encounter-local dying state (above). The facet form (it holds tracker-owned hpCurrent/hpTemp/inspiration — out of scope). Desktop rendering. The combat rows' always-visible rule.

**QA pass 2 challenge notes (2026-12-20):** Product Manager — the summary says "Rest and resources", not just "Rest", so it never promises less than it discloses; the digest lists pools present, never spent state (spent state is play data the live region already announces as diffs; duplicating it in the summary would stale); scope check passed — no header compaction, no facet-details removal, no condition-note redesign crept into the amendment. Accessibility Auditor — native `<details>` chosen deliberately over a scripted disclosure (keyboard and expanded-state semantics come free, axe heading-order untouched); focus-never-body pinned for the re-render case; the digest wraps instead of truncating (a clipped digest hides play state); label-in-name verified on the summary. Both sign.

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
- **`descriptions` (C0.6's second renderer option): the decided default is ON** (D12, 2026-12-16 — the owner took descriptions over the C0.2 names-first recommendation, so an export prints spell/feature descriptions in the continuation sections by default). **The popover still does not surface the option in 1.5** — the export uses the default; a "turn descriptions off" checkbox is a later addition that changes nothing here (one more row in the same popover).
- D10 was decided (a) on 2026-12-16 — the server library (pdf-lib); the button is the download as designed, and the browser-print variant is not built.
- **Cross-doc:** the `pages` parameter is new; C5.3 must add it to the route contract and C0.6 to its `renderSheetPdf` options table (recorded in §15's cross-doc notes).
- Failures (rate limit, render timeout, permission, a clamped-empty `pages` value) show the page alert with `errorMessage(err)`; nothing about the PDF joins the MCP allowlist.
- The pages map to C0.6's page plan (1 identity+tracking, 2 background/traits, 3 spells); the layout itself — fonts, overflow, footer — is C0.6's, not this doc's. The tracking fields print **blank** (a PDF is a snapshot; the live values are here).

## 9. Phone layout (D22; phone-layout D1–D10)

All of phone-layout applies; the parts that are specific:

- **Stepper on phones:** the step rail collapses to one line — `Step 3 of 5 · Ability scores` — plus a dot row (current dot filled + the word "current" in `sr-only` text of the line). The full rail is behind a "Steps" button (44 px) that opens it as a list; visited steps remain directly tappable there. Back/Next are in flow after the step content, full-width (`w-full`), Next primary (`.cn-btn-primary`).
- **Rule-check panel on phones:** an always-visible block under the step title ("Rule check — 2 errors, 1 warning"), collapsible to the counts line when closed; expanded it lists the entries as buttons. It is never `fixed`, never a bottom lane (phone-layout D6).
- **Wizard on phones:** same collapse — the "what changed" list wraps (`overflow-wrap: anywhere`), wide lists (spell lists) scroll inside their own `overflow-x-auto` wrapper (phone-layout D9), the summary's HP line wraps before it truncates.
- **Sheet on phones:** single column. The build sections (abilities, skills, proficiencies, attacks, features, spells, equipment, details) get phone-layout 6.2's own-`<details>` treatment: below `sm` they sit in a **collapsed `<details>`** whose `<summary>` (44 px) carries the label "Character sheet" and the digest line `HP 24/31 · AC 16 · Level 5` (built from the facet values, `text-muted`), so the sheet does not push the page editor ~1188 px down; at `sm` and up the summary hides and the sheet is always open, unchanged. **The tracking band stays outside the sheet details** — it is live play state, not build data (D19), one compact `bg-panel`/`border-line` card. **Amended 2026-12-20 (§7 amendment, D29–D31):** on phone the combat rows (death saves, conditions, exhaustion, concentration) stay visible without opening; the C3.4 rest group sits behind its own collapsed "Rest and resources" disclosure (44 px summary, default collapsed, no stored preference). At `sm` and up nothing changes — no disclosure is rendered. The abilities grid uses `repeat(auto-fill, minmax(min(100%, 9rem), 1fr))` (phone-layout D10); the condition chips wrap; the exhaustion pips are 1.5 rem and not targets (their steppers are the 44 px targets).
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
| A field's warning appears while the user is in it | Announced politely ("Point buy: 3 points unspent"); focus stays in the field; the panel updates. |
| Save succeeds | Announcement "Character created"; navigation; focus to the new page's `h1`/sheet heading. |
| Save refused (technical only — the payload shape, never a rule finding) | The server's error appears inline on its field; focus moves to the first offending field; the panel counts update. |

Tab order equals DOM order equals visual order at every width (tracker D8): rail, step content in reading order, Back, Next, then (on `lg`) the rule-check rail last — no CSS `order`, no `flex-direction: *-reverse`.

### 10.2 Rule finding, inline

A warning is rendered **on its field first**: the `△` chip plus the message as a labelled `<p>` referenced by `aria-describedby` — **`aria-invalid` is not set for a warning** (the input is legal to save; it is warned, not invalid; D7) and in the panel second; the panel is a navigation aid, not the only place the truth lives. A rule finding only the server sees (the local check and the server disagree) uses the same inline form on the field it names — the "server's disagreement shown inline" check of the plan; it too is a warning and the save stands. `aria-invalid` marks only technical errors (an unsaveable payload), which are the only refusals.

### 10.3 Full keyboard paths (creation and level-up)

- **Creation:** Tab reaches the rail, then the step's controls in order; every choice is a `select`/radio/checkbox/button; the score selects are six `select`s; Next/Back and Save are buttons; the whole creation is completable with Tab, arrows, Space and Enter — no pointer anywhere.
- **Level-up:** the dialog opens with focus on its heading; the radio list of advance/multiclass, the pickers, the HP method radios and Confirm are all controls; Escape closes (draft kept); focus returns to the "Level up" button.
- **Never `body`:** when a control disappears (a re-plan removes the origin feat choice whose select held focus — switching the 2024 species away from Human; the wizard closes), focus moves to the nearest surviving control of the same step, else the step heading — the Trash/History rule, never `<body>`.

## 11. Themes (D24)

Light and dark come from the existing tokens only (`bg-panel`, `bg-bg`, `border-line`, `text-muted`, `text-accent`, `--control`, `--focus`); no new colours, no hard-coded values anywhere. State words + glyphs: technical error `✕`, warning `△` (rule findings, choose-by-hand, and the persisted warning chips on the sheet — D9), marker/not-checked `◇`, proficient `●`, expertise `◐`. Focus rings are the global `:focus-visible`; no component overrides them. No animation is required; any fade is 150 ms inside `@media (prefers-reduced-motion: no-preference)`.

## 12. Every state designed

| State | Where | Design |
|---|---|---|
| **Loading** | Builder open, sheet open | The existing skeleton treatment (a `bg-panel` block with pulse, no spinner text); the step rail renders only after the plan arrives (no half list). |
| **Error, retry** | Options fetch, sheet fetch, save, level-up, tracking, PDF | The page's `role="alert"` region with `errorMessage(err)` and a "Try again" button (the trash pattern); the draft is untouched; focus stays on the control used. |
| **Stale (409)** | Save, level-up, tracking, build edit | The current sheet the server returned is shown: an alert "Changed underneath — someone saved while you worked", the changed values listed inline, and a choice: "Load theirs" (discard my in-flight panel state, keep the draft choices) or "Keep mine" (re-apply onto the fresh revision once). For tracking ticks there is no "keep mine": the fresh values show, the editor re-ticks (§7). |
| **Rule violation** | Any field, builder or wizard | The warning chip `△` + message under the field, the panel entry; nothing is disabled and **saving succeeds** (D11 warn only, D4). After the save the marker persists: the `△` chip stays on the field in the sheet view and in the build/level-up history entry (D9), and survives reload — the sheet never silently turns clean. |
| **Persisted warning (a saved violation)** | The sheet view, any viewer | The `△` chip on its field with its one-line reason as title text, static (§6.1's badge pattern); "not checked" `◇` badges behave the same; both are listed in the sheet's warnings summary line ("2 warnings · 1 not checked") beside the PDF button. |
| **Legacy character** | PC page without a sheet row | The old form unchanged + "Build this character" (§6.3); PDF disabled with the reason; the tracking band is absent (there is no home for it until the sheet exists — honest, not a hidden gap). |
| **Not checked (tier C)** | Typed values: manual AC notes, `special` equipment entries, tier C trait lines | The "not checked" badge (`.cn-badge`, `◇` + the words) **on the field itself**, in the panel list, and on the sheet where the value renders — a static label with the one-line explanation as title text (§6.1; no click affordance anywhere) |
| **Draft present** | Builder/wizard open | The "Draft from <time> restored" banner (§4); a second draft for the same key is never created (one per key). |
| **In combat** | Level-up entry | The warning line "Brenna is in a live encounter — level up with care" (C4.2's case); the button stays enabled (the GM is the referee). |
| **Empty** | A non-caster's spells section; no conditions | "No spells — this character is not a spellcaster." / the conditions line reads "None" — never a blank void. |

## 13. Accessibility (for the Accessibility Auditor)

Testable claims, per screen (builder, wizard, sheet):

1. **axe-core** (wcag2a, wcag2aa, wcag21aa) at 1280 and 390, light and dark, on: the builder mid-build with warnings and a marker present, the wizard at the multiclass prereq failure (a warning, not a block), the sheet with a dying character (band mid-edit), the legacy page, the PDF popover: **0 violations**.
2. **Keyboard-only completion:** a full legal level-1 character in each ruleset, and a full level-up with a subclass choice, built with the keyboard alone (Tab, arrows, Space, Enter); the result matches the golden characters' numbers.
3. **Live regions:** the rule-check count change is announced politely; the step change is announced; a tracking edit is announced on the editing client and on a second viewer; no announcement steals focus; identical successive states re-announce (empty-then-set).
4. **Focus:** after every step change, dialog close, re-plan removal and save, focus is on a real element (never `body`); dialogs trap focus and return it to their opener; the global focus ring is visible on every control in both themes.
5. **200 % text** (`documentElement.style.fontSize = '200%'`) at 390: no sideways scroll, no clipped controls, buttons wrap; the sheet's grids reflow (rem minimums, phone-layout D10).
6. **320 px:** `scrollWidth === clientWidth` on `main` and the document for every screen of §2–§8.
7. **Targets:** every control ≥ 44 × 44 px under touch emulation; no control under 24 px; nothing under 12 px text.
8. **Names and state:** every control's accessible name contains its visible text (Playwright `ariaSnapshot`); warning messages linked by `aria-describedby` on their fields; `aria-invalid` only on technical errors, never on a warned field (§10.2); `aria-expanded` on every collapsible (the phone sheet `<details>`, the rule-check block, the "Steps" list); no state by colour alone (the glyph checks of §11; the death-save pips are `aria-hidden`, their words are the text).
9. **No `innerHTML`**, all user text by interpolation; the GM-note sentinel and any DM-only option text are absent from the player's DOM and payloads (the leak check).

## 14. Acceptance checks for the Evidence Collector

### 14.1 Matrix

| Axis | Values |
|---|---|
| Width | 1280 × 900; 390 × 844 (touch, scale 2); 320 × 640 (overflow only); 844 × 390 landscape |
| Theme | light, dark |
| Text | 100 % and 200 % |
| Screens | builder: 2014 mid-build (the merged species choice), 2024 mid-build (origin feat, background scores), rule panel with 2 warnings + 1 marker and a build saved with its warnings; wizard: plain, multiclass (prereq met and unmet — the unmet one a warning), subclass, ASI/feat tabs (2014 with the campaign switch off and on), spells (count 1 short and exact), summary, 409; sheet: healthy, dying (band mid-edit), persisted warning chips present, legacy, PDF popover open (caster and non-caster), tracking disabled for a viewer |

### 14.2 Layout

- No sideways scroll at 320/390/1280, 100 % and 200 %, on every screen above; wide lists scroll in their own wrappers only.
- **Editor distance (phone-layout 6.2's check, applied to the PC page) — re-baselined 2026-12-20 (D28).** What the figure measures: the page editor's top (`cn-block-editor`, `getBoundingClientRect().top + scrollY` at scroll 0) at 390 × 844, 100 % text, in the **default phone state** — the sheet/play-details/properties `<details>` collapsed and, since 1.5.3, the rest-group disclosure collapsed (D31) — with the method of `docs/qa/band-measurement-1.5.3.md` (the M6.3 pattern; that harness measures the band top at 424 px at 390×844, 528 px at 320×640 — its chrome offset, constant across characters, is the frame every figure here uses). **Measurement history.** (1) The original 700 px budget (phone-layout's 600 px plus a ~100 px band) assumed a band that never existed: the literal figure needs band ≤ 82 px, impossible with any visible control. (2) §2 baseline, 2026-12-20 (F2.3 + the plan's worst case, the 1.5.2 always-visible band): level-1 clean editor top 1148 px (band 530 px); level-20 multiclass clean 1488 px (band 870 px); loaded level-20 (10 noted conditions) 2224 px (band 1606 px, conditions group alone 608 px); 320×640: 1388 / 1920 / 2656 px; 200 % text, level-1: 3223 px. (3) B1.1 independent reproduction (`docs/qa/band-measurement-1.5.3.md`): every band figure reproduces exactly; editor tops carry a constant +16 px chrome offset (band top 424 px vs 408 px) — resolved, this harness's frame is the one used from here; envelope pinned: 20 noted conditions (schema max) → band 2146 px, editor 2780 px; every D23 resource + pact on one legal build → band 1234 px; the 200-char-note bound → band 3729 px, editor 4363 px. **The re-baselined figure (D28, finalised by B4.1 on 2026-12-20):** under hybrid B (D29) the always-visible part of the band on phone is the combat rows plus the collapsed disclosure summary, so the editor top is character-state-dependent only through the combat rows. Measured after-numbers (the B1.1 harness, default phone state, `docs/qa/band-measurement-1.5.3.md`): **a clean level-1 character — editor top 1062 px at 390×844 (band 428 px: combat rows 300 px + disclosure summary 44 px + band chrome), 1290 px at 320×640, 3026 px at 200 % text** — and every clean character measures the same 428 px band regardless of pool count (a 9-slot-level multiclass, or all five D23 resources plus pact on one build, measured identically), because the rest pools no longer contribute to the always-visible flow. **The loaded worst case remains over any first-screen figure and is stated as such, with its seed named:** editor top 1626 px with 10 noted conditions (25-char notes), 2166 px with 20 noted conditions (the schema maximum), 3749 px at the 200-char note bound — the conditions group alone is 608 / 1148 / 2731 px of those bands. The editor top drops by 102 px (clean level-1) to 842 px (all-resources build) against the 1.5.2 always-visible band; no sideways scroll at 320/390, 100 % and 200 %, in every state.
- The step rail on phone is one line + dots; Back/Next in flow; nothing in these screens is bottom-anchored and `fixed` below `sm` (the wizard and PDF popover are dialogs, the allowed fixed overlay).
- The tracking band fits 320: the two death-save rows, the chips and the steppers wrap; the pips grow at 200 %.
- DOM order = visual order on the step row and the sheet band.
- **Amendment 2026-12-21 (release 1.6.2, D36):** the creation stepper gains the Spells step (a longer rail, one more screen). The editor-distance figure above is **flagged for re-measurement after C7.3** — the longer stepper does not exist yet, so the F2.3/1.5.3 re-baseline pattern runs as a follow-up task (recorded in plans/1.6.2.md §7). The new step's phone treatment is specified now: its pick lists scroll inside their own `overflow-x-auto` wrapper (phone-layout D9), 44 px targets, no sideways scroll at 320/390, 100 % and 200 %.
- **Amendment 2026-12-22 (release 1.6.3, D41–D44):** the re-measurement runs as **task C8.8** (plans/1.6.3.md) against the final stepper shape after the 1.6.3 web waves (C8.4–C8.6) — the per-class prepared UI (D41) and the cantrip-swap sub-step (D42) change the sheet and level-up screens the figure measures. If the measurement lands over budget, the fix needs its own owner decision and release placement (plans/1.6.3.md §7).

### 14.3 Targets and text

- Every control ≥ 44 × 44 under touch; inputs 16 px; the score selects full-width on phone; no `truncate` on any name, spell, feature or message.

### 14.4 Keyboard and live regions

- Keyboard-only creation (both rulesets) and level-up (subclass + spells) complete and legal; the wizard opens/closes with focus correct at every point.
- The rule-check panel never takes focus; the counts line announces on change; the step heading is the focus target after Next/Back/rail navigation.
- A re-plan that removes the focused step's control hands focus to the step heading (never `body`).

### 14.5 Functional (C3.1–C4.1 repeat these)

- Draft: start a build, make choices, reload mid-step — the banner appears, the same step and choices resume; discard clears the key; save clears it; a 30-day-old draft is dropped.
- **Illegal-by-rules build saves with visible warnings (D11 warn only):** build a character with an unmet multiclass prerequisite (or 28 points spent in point buy); nothing disables — Save succeeds; the sheet shows the `△` warning chip on the field, the summary line counts it, and the history entry carries it; the chip survives a reload and a second viewer sees it too. Conversely a payload-shape rejection (planted, technical) refuses the save with a readable inline error.
- Stale: two tabs, one tracking tick each — the loser sees the 409 notice and fresh values, no silent overwrite; a level-up 409 shows the choice of §12.
- Legacy: the old form renders unchanged, "Build this character" prefills the legal steps, the facets survive untouched until save.
- Not-checked: a typed tier C value shows the badge in the panel, on the field and on the sheet.
- PDF: the popover options reach the route's query (`size` and `pages`); the spells-page option is offered for a caster and absent for a non-caster; a hand-sent `pages=3` for a non-caster answers 400 with a readable message; the button is busy during render; a rate-limited request shows the alert.
- In-combat: the level-up entry shows the warning line for a live combatant.

### 14.6 Leak check

Player context on a GM-built character: `gm_notes` sentinel and DM-only option text absent from DOM, GET payloads and SSE events; the projection tested on the sheet read, the options route and the tracking write.

### 14.7 Regression

`pnpm -s typecheck && pnpm -s lint && pnpm -s test` and `pnpm e2e` green at the desktop viewport; the sentinel tests join `visibility.test.ts`; the tracker and PC form flows unchanged (C2.3's consumer tests cover the rest).

## 15. Questions and decisions

All owner decisions landed: **D8–D12 were decided by the owner on 2026-12-16 at C0.7** ([PROJECT.md](../PROJECT.md) §8). Every question this doc had is closed; none is open.

| # | Question | Decision (2026-12-16, PROJECT.md §8) | Consequence here |
|---|---|---|---|
| Q1 | Who creates characters, and does the GM's "Build for <player>" picker exist? Is the ≤ 3-per-player cap shown as a counter? | **D9 = (b), decided**: the GM, and a player for themselves; at most 3 per player per campaign; a GM-offable campaign setting; the server enforces the cap | The player entry point and the picker are in as designed (§1, §2.4); the player's built-so-far counter renders (§1); nothing else changes. |
| Q2 | Does the GM override path exist, and is the strictness "block for players" or "warn only"? | **D11 = (c), decided: warn only.** A build that breaks a tier A rule is never refused; it saves with visible warnings. The GM-override path is not built (nothing to override); `build.overrides` is dropped from the data model; the wizard still cannot skip a step | Applied throughout this version: D4/D7/D9 redefined (warnings never block; technical errors are the only blocks; warnings persist on the saved sheet); every GM-override affordance removed (§3, §5, §6, §12, §14). |
| Q3 | Which PDF engine, and therefore is the button "Export PDF" or "Open print view"? | **D10 = (a), decided**: the server library (pdf-lib + fontkit, the C5.1 measurements) | The button is the download as designed (§8); the browser-print variant is not built. |
| Q4 | Does the builder offer tier B sources in its pickers, and how is cross-edition content labelled? | **D12 = as stated, decided**: the campaign's enabled sources, cross-edition only behind the existing switch, labelled | The pickers behave as designed (§2.1: tier A core plus enabled tier B, labelled); no change. |

**Cross-doc notes (not owner questions).** The `pages` export parameter of §8 does not yet exist in the other contracts: **C5.3** (`GET .../pages/:pid/sheet.pdf`) must accept `size` **and** `pages=all|<range>` with the clamping §8 defines (a clamped-empty range is a 400 with a readable message), and **C0.6** must add the `pages` row to `renderSheetPdf`'s `options` table beside `size` and `descriptions` — and record the decided `descriptions` default (**on**) in its own options table. Nothing else in this doc extends another task's contract.
