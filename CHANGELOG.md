# Changelog

All notable changes to Critical Notes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Before you update, read the entries between your version and the new one, and
[make a backup](README.md#updating). Database changes are applied when the server starts and cannot be undone.

## [Unreleased]

## [1.7.1] - 2026-12-29

A patch release: the conflict-banner race fixes and copy-honesty improvements deferred from the 1.7.0
pre-push review (owner decision D63). **One app-schema migration runs automatically on start: an additive
index on `page_revisions (campaign_id, created_at)`** (SQLite `0012` + Postgres `0008`), which speeds the
activity feed's campaign-wide read. It changes no data; updating from a populated 1.7.0 volume was drilled
and loses nothing. Back up first as for any update ([Updating](README.md#updating)).

### Fixed

- **A conflict-banner choice made while a rebase was running could be applied stale** (deferred from the
  1.7.0 pre-push review): the choose buttons are now disabled while a rebase runs and the handler ignores
  clicks mid-rebase; the Reload button is guarded the same way.
- **Choices could be applied against a version the banner never showed**: if the other side saved again
  while you were choosing, the banner now re-parks with the fresh versions and says so, instead of applying
  choices made against the older one. (The check ignores revision moves caused by your own save.)
- **A "choose mine" re-insertion could write back server-owned block state** (`revealed`/`visibility`):
  re-inserted blocks now carry content and position only; the server applies its own defaults on save.
- **Conflict-banner copy could mislead**: choosing "theirs" on a block you deleted now says it restores the
  block with its whole subtree; the parked-reorder message states that Reload discards the unsaved text
  (not just the order); and the parked banner gains a Copy-my-text offer that copies the whole on-screen
  document.
- **The player feed's window was implicit**: "What's new" now names the window the server returned
  ("What's new since Today 14:32") instead of only "since your last visit".

### Changed

- The MCP `update_page` description states that a write given without a revision applies to the page's
  current version at call time (the re-apply-once-on-409 behavior itself shipped in 1.7.0 and is now
  covered by a deterministic test).

### Notes

- The remaining pre-push review findings (reference-search snippets, `fromGeneric` resolution,
  `dragonMundaneItems`, invite-step semantics and the smaller deferred items) moved to release 1.8 per
  the owner's scope decision (D63); nothing in this patch changes stored data beyond the additive index.

## [1.7.0] - 2026-12-28

Stay in sync: the campaign activity feed, generators from the 5etools data, merge on edit conflict,
snippets in players' search, and the guided first campaign. **Three changes apply when the server starts
after an update, and all three are expected and lose nothing.** (1) The page-search index rebuilds
(`INDEX_SCHEMA_VERSION` 5→6): its full-text table was contentless, so every search snippet was always
empty — it is now content-full and snippets actually render. (2) The reference index rebuilds
(`INDEXER_VERSION` 7→8) for the two new generator kinds. Both are derived indexes (`index.sqlite`), not
app-schema migrations; they rebuild on first start. (3) One app-schema migration runs automatically:
`last_seen_at` on `campaign_members` (SQLite `0011` + Postgres `0007`), the marker behind the player's
"what's new since your last visit". Back up first as for any update
([Updating](README.md#updating)); updating from a populated 1.7.0-pre volume was drilled and loses
nothing.

### Added

- **The campaign activity feed (N2, D53/D54/D62).** The campaign overview carries an Activity panel for
  game masters — who changed what recently, with author, source (web / player / via AI assistant (token
  name)) and cause, page titles as links, cursor pagination — and a "What's new since your last visit"
  section for players, filtered through the visible-page set by construction (a SQL predicate mirroring
  the search route's filter; DM-only page titles never leave the database). Live arrival rides the existing
  event stream: since N2.4 every committed page write publishes a `page-updated` pointer (regular edits
  GM-only, sheet writes to their visible players), so another GM's edit now arrives live. Quick successive
  saves fold into one entry and the feed reaches only as far back as page history retains — both stated in
  the UI copy.
- **Generators from the 5etools data (N4, D58).** A generator panel at `/c/:id/generators` (game masters):
  a loot roller (CR band or party levels → the data's own band, full resolution including XDMG
  `randomByLevel` tables and rarity picks), a name roller (race + option row), and a random-encounter draw
  (party levels + environment + target difficulty over environment-tagged monsters, both editions' math
  from the ruleset module, with the draw handed to the encounter builder). Roll-on-click tables on the new
  `loottable`/`nametable` reference entity pages, kind labels and list filters, and every roll through the
  dice service into the per-browser log. Rolls execute client-side; generator outputs are names, dice
  results and reference links, never rules text.
- **Merge on edit conflict (I4, D55/D56).** A conflicting autosave now rebases inline for every editor
  (DM, co-DM, player) instead of parking under the banner: disjoint edits merge without a reload. When
  both sides touched the same block, the banner shows a per-block yours/theirs view (both versions' text
  with the word diff) and choose-mine / choose-theirs per block; resolving every block saves the resolved
  document. A choice that cannot be applied automatically (its parent block was deleted on the other side)
  is refused honestly rather than saved over. MCP writes keep the honest 409 — the `update_page`
  description now states the re-read-and-retry contract.
- **Snippets in players' search (I5, D57).** Player search results render the snippet under the title,
  computed from the player-projected text column (DM-only and secret blocks excluded by construction,
  AppSec-verified with a planted-bug proof). This also fixed a pre-existing bug: the search index's
  full-text table was contentless, so every snippet — the DM's included — was always empty.
- **The guided first campaign (I10, D59/D61).** A first-run checklist on the campaign overview for game
  masters — create a session, create an NPC, invite a player — each a link into the existing flow, with
  progress derived from real state (no stored flags), client-side dismissal (remembered on this browser
  only, stated in the copy) and auto-hide once all three artifacts exist. Useful empty states across the
  overview, sessions, NPCs, locations, quests and the members panel, each naming the one action that fills
  it.

### Changed

- **`page-updated` now publishes for every committed page write** (D62): one pointer event per page per
  flush; regular edits are GM-only, sheet writes keep their visible-player audience. Sheet writes on pages
  no player can see now emit GM-only events where the old emitter stayed silent. Deletions, restores and
  details/properties-only writes still emit nothing (the feed still records them; only live arrival is
  silent). Measured volume: exactly one event per committed save, ~104 bytes per frame.
- The conflict banner's copy/reload buttons gained the standing 44 px touch target, and the choose
  buttons' accessible names carry the block name (an axe Label-in-Name finding, fixed).
- Role changes take effect on open event streams immediately (the hub re-resolves the member's role per
  event) — pre-existing behavior, now reachable because regular edits emit.
- **Folded history entries carry the latest save's time** (pre-push review fix): a save that folds into an
  older run now satisfies the activity feed's "new since" filter. The fold window slides with it — a
  continuous typing session folds into one entry.

### Fixed

- **Every search snippet was always empty** (found in I5.1): the page-search full-text table was
  contentless, so `snippet()` returned NULL in both modes. The index is now content-full
  (`INDEX_SCHEMA_VERSION` 5→6, derived-index rebuild on first start).
- **False conflicts between disjoint editors** (found in I4.2, pre-existing since F1.2): the rebase diff
  read the server's `textAlign: null` normalization as an edit on every block. Null-valued attrs are now
  dropped from the comparison.
- **The player activity feed could show a page's DM-era titles after a share** (found at the pre-push
  review): the feed filtered on the page's current visibility, but a visibility flip records no revision
  row. Player entries now carry the page's live title; the DM feed keeps historical titles.
- **A same-level block reorder could be silently lost by the conflict auto-rebase** (found at the pre-push
  review): the rebase matches blocks by id and records no position. A reorder now parks under the banner
  with an honest message instead of saving over it.
- **The loot roller silently dropped some magic-item rows** (found at the pre-push review): rows that
  choose from a group (`fromGeneric`/`fromGroup`/`fromItems`) now produce an honest note instead of no item.

### Notes

- Honest limits, stated in the UI where they apply: feed entries fold within the 2-minute coalesce window
  and reach only as far back as history retention; the encounter draw covers the 1456 of 4571 bestiary
  monsters that carry environment tags; `dragonMundaneItems` (25 anonymous rows) is not indexed, so
  dragon-hoard mundane-item sub-rolls are unavailable; checklist dismissal is per browser; the reference
  search's own snippets are still empty (the same contentless-table bug in `entity_fts` — a recorded
  follow-up, not smuggled into this release).

## [1.7.0-pre] - 2026-12-26

Books in the reference: books, source books and adventure books join the reference as new browsable
kinds. **No database migration** — the app schema is unchanged; the reference index (`index.sqlite`)
rebuilds on first start (`INDEXER_VERSION` 6→7), which is expected and loses nothing. Back up first as
for any update ([Updating](README.md#updating)).

### Added

- **`book` and `adventure` reference kinds.** 66 books from `books.json` and 101 adventures from
  `adventures.json` are now browsable, searchable reference entities alongside the existing 31 kinds.
  Each entity merges catalog metadata (name, source, group, cover, published, author, table of
  contents) with the full section tree from the `book/` and `adventure/` data directories — the
  complete text of every rulebook and adventure is readable in the reference detail view.
- **Cover images.** Book and adventure covers serve through the existing `/img/` route from the
  5etools image set, shown on the detail page.
- **Adventure spoiler policy (DM-only).** Adventure entities are visible only to the DM and co-DMs
  in a campaign context. Players and preview-mode (no campaign) callers cannot see adventures at
  all — the kind is omitted from the kinds panel, list/search results are filtered, and detail
  requests return 404. Books remain visible to all campaign members per the normal source/edition
  policy.
- **List filters.** Books filter by group and author; adventures filter by group, storyline, and
  level range.

### Notes

- Full-text search indexes book/adventure metadata and table-of-contents headings, not the complete
  section text (the indexer's per-entity text limit). Full-content FTS is a recorded follow-up.
- `{@book}` and `{@adventure}` inline tags in entity text are unchanged — they remain navigation
  tags (section links), not entity links.

## [1.6.3] - 2026-12-25

Character-spells follow-ups: the spell features learn their long-term model. Prepared lists become per
class — each prepared-casting class owns its list and its timing, so a mixed-timing multiclass build needs
no warning compromise; the 2014 cantrip replacement is modelled where the rules grant it; a re-prepare
write tool joins the assistant toolset; and the pre-existing phone autosave race is fixed. **No database
migration, no schema change** (`SHEET_VERSION` stays 1; the shared build schema gains one optional key,
`spells.preparedByClass`, which the bounded catchall already preserved), so updating from a populated 1.6.2
volume loses nothing; back up first as for any update ([Updating](README.md#updating)) and update as usual.

### Added

- **Per-class prepared lists (owner decision D41).** Each prepared-casting class owns its prepared list
  (`spells.preparedByClass`, keyed by class uid) with its own change timing; the flat `spells.prepared` is
  kept as a legacy read — a single prepared-casting class inherits its stored flat list silently, a
  multiclass flat list maps to the first prepared-casting class with an honest warn-only
  `spell-prepared-legacy-map` warning. The sheet's Re-prepare editor and the tracking band's long-rest
  offer edit each class's own list; level-up writes the owning class's list.
- **The 2014 cantrip replacement where the rules grant it (D42, amended D45–D47).** At ASI-granting levels
  (4/8/12/16/19) a 2014 Bard, Cleric, Druid, Sorcerer or Warlock may replace one cantrip through the
  level-up "Replace one" sub-step; the Artificer at every level gained; the Wizard's Cantrip Formulas at a
  long rest through the same shared gate. The TCE optional features are offered to every 2014 character of
  a granting class with an honest warning that the feature is optional and unrecorded (D46) — the warning
  rides the offer, apply and rest answers, not a standing sheet emission (emission timing per D51) — and
  the Versatility features offer their full "one of the following" choice — replace a cantrip or swap a
  known/pact spell (D47). An illegal removal warns, never blocks.
- **The MCP `reprepare_character` tool (D43, route per D48).** A new write tool taking the character page
  id and a wholesale per-class prepared map, through the same shared gate as the web (allowed/warned/
  refused), warn-only findings riding the sheet — the toolset is 38 tools after, AppSec-reviewed. The web
  editor saves through the new standalone `POST .../pages/:pageId/reprepare` route (no rest side effects).
- **A seeded level-locked wholesale editor (D50).** The level-up wholesale prepared editor now seeds from
  the owning class's stored list when the plan marks the list level-locked — it had never been seeded
  since C4.1, so the editor was unreachable.

### Changed

- **Mixed-timing multiclass prepared edits need no warning compromise** (D41 supersedes D38 for new
  writes): each class's list follows its own timing, and the standing `spell-timing-mixed` warning retires
  for new writes (it still fires for flat-only legacy builds).
- The level-up pick list folds onto the shared `SpellPickList`, the sheet editor's and tracking band's
  class-spell fetches fold onto one `SheetService` method (cached per campaign+class with a 5-minute TTL,
  D52), and the e2e grid-filler uses the `nth(0)` pattern — no behavior change intended; the pick grids
  now disable unchecked boxes at the count instead of silently no-opping an over-cap click.
- The Magical Secrets `additionalSpells` choose-offers stay a typed by-hand marker (deferred per D49): the
  `{choose}` filters have no engine foundation yet, so this is engine work for a future release.

### Fixed

- **The pre-existing `characters-builder.spec.ts:464` timing race (D44).** A content-identical PATCH now
  writes nothing and bumps no revision (an in-transaction post-write hash comparison rolls the transaction
  back), so a cold page load's debounced autosave can no longer invalidate the builder's cached revision;
  the stale-write 409 is unchanged. The spec is green deterministically in both e2e configurations (it
  failed 11/11 in `E2E_NO_ARTIFACTS=1` at 1.6.1).
- A no-op long rest no longer bumps the revision (same mechanism); a rest that recovers real spends still
  does.

## [1.6.2] - 2026-12-22

Character spells: creation selection, sheet management, and the long-rest re-prepare. A caster is created
with legal cantrips, known and prepared picks; the sheet manages the lists the rules say are manageable
between levels; and a long rest is the moment a rest-long caster re-prepares — while level-locked and
known-list casters stay honestly read-only. **No database migration, no schema change** (`SHEET_VERSION`
stays 1; the shared build schema gains one optional modelled key, `spells.cantrips`, which the bounded
catchall already preserved), so updating from a populated 1.6.1 volume loses nothing; back up first as for
any update ([Updating](README.md#updating)) and update as usual.

### Added

- **Spell selection in the character builder.** The creation stepper gains a Spells step after Abilities
  (eight web steps in 2014, six in 2024): cantrips, known and prepared picks offered from the class's own
  spell list (names and levels only), count-validated against the level-1 rows, slot-level filtered, with the
  prepared offering drawn from the recorded spellbook for spellbook casters and live "N of M picked"
  counters.
- **Spell management on the sheet.** The spells section renders the lists with per-class timing markers: a
  rest-long caster gets a **Re-prepare** button (an inline editor over the shared pick-list, count-validated,
  warn-only per the standing rule — an over- or under-count list saves with its warning riding the sheet); a
  level-locked or known-list caster stays read-only with its "changes at level-up" marker; cantrips are
  read-only — they change at creation and level-up.
- **Long rest with re-prepare** in the tracking band: a separate **Long rest + re-prepare** offer opens the
  same editor and posts the recovery and the new prepared list in **one** write; without picks it submits
  exactly today's body, and the plain Short rest / Long rest buttons are unchanged.
- **The 2014 known-caster "Replace one" swap at level-up**: when a known-spells caster's known count grows,
  the spells step offers picking one known spell and its replacement from the same filtered list; the swap
  applies together with the level's adds, and an illegal removal warns rather than blocks.

### Changed

- **Mixed-timing multiclass prepared edits are allowed with a warning** (owner decision D38): a build mixing
  a rest-long class and a level-locked class shares one flat prepared list; the edit is validated against the
  summed count and a standing `spell-timing-mixed` warning rides the sheet on every write path. Per-class
  prepared lists stay backlog.
- The character options route answers a `classUid` parameter with that class's spell list (uid, name, level —
  names and numbers only, policy-filtered like every other option).
- A prepared spell absent from a recorded spellbook warns (`spell-prepared-not-in-book`, warn-only).

### Fixed

- A pre-existing latent resize bug the new sheet editor exposed: the autosizing page title's ResizeObserver
  callback now defers to `requestAnimationFrame`, ending the 'ResizeObserver loop completed with undelivered
  notifications' console errors on sheets whose height changes.

## [1.6.1] - 2026-12-21

Character-sheet PDF styling: the exported sheet keeps the 1.6.0 content contract and gains the
owner-approved original "masthead-and-rule" design language — an inverted masthead band with the
knocked-out name, rule-based section headers, styled ability and combat plates, dotted write-in
baselines, zebra skill and attack rows, and the signed circle markers, on pages 1–3 and the
continuation pages alike. Presentation only — **no database migration, no schema change**
(`SHEET_VERSION` stays 1), so updating from a populated 1.6.0 volume loses nothing; back up first as
for any update ([Updating](README.md#updating)) and update as usual.

### Changed

- **Page 1 re-styled.** Inverted masthead with the knocked-out character name and class line; double
  rule; section headers as label + heavy rule + thin rule; ability plates with heavy top rules,
  inverted modifier tabs and save lines carrying the signed §3.3 circle markers (filled = proficient,
  ringed = expertise, half-filled = half); skill rows with dotted leaders and zebra banding; combat
  plates with heavy bottom rules; the attacks table with an inverted header row and zebra rows; Size,
  Experience points, Inspiration, Current/Temp HP, Conditions and Concentration as dotted write-in
  baselines. Both stats-row layouts (2014 list, 2024 grouped) are preserved.
- **Pages 2–3 and continuation pages** re-mapped to the same idiom (masthead band, section headers,
  dotted write-ins for physical description / treasure / attunement, inverted spell-list group
  headers, slot circles in the plate grammar).
- **Attacks table columns re-proportioned** (Damage widened 0.20 → 0.26 of the zone, taken from the
  Name column) so damage strings print in full on both paper sizes.

### Fixed

- **CJK names render as real glyphs in real viewers** (pre-existing since 1.6.0, found by the re-done
  golden-image evidence): a carried two-hunk patch to `@pdf-lib/fontkit` fixes two CFF-subsetting
  bugs (an invalid header `offSize` byte and a font-dict misattribution that made some glyphs
  unrenderable). CJK text is now also measured with the Noto face it is drawn in, so the footer page
  label stays inside the right margin on CJK-name exports.
- **A4 attack damage strings print in full** (the 1.6.1 restyle's first cut truncated the damage type
  on A4; 1.6.0 printed it in full on both sizes).
- **Uncovered code points in page-3 spell-list headings** now draw the placeholder rectangle and log
  the render warning instead of rendering silent tofu (a restyle regression).
- **A superlinear hard-break in text wrapping** (pre-existing): schema-legal unbroken 100-character
  entries rendered in seconds; the wrap now binary-searches the fitting prefix (worst measured
  aggregate 12.6 s → 1.1 s, under the 5 s render budget).

Unchanged, stated plainly: same payload, same sections, same ruleset-driven terminology; the
play-tracking fields and the rest state still print blank; spell descriptions still default on; the
attribution footer still prints on every page; the PDF is still **not a tagged PDF** (the web sheet
remains the accessible surface); the sheet remains clearly distinguishable from the official forms
(monochrome, own wording, own arrangement, frozen footer). Carried as recorded backlog, not fixed in
this release: the untagged-PDF limit, the unscanned `labelPieces` path (fixed labels only today), the
`getRuleset` fallback, description runs drawing the placeholder without a warning, and the character
builder not yet producing `:expertise` skill suffixes.

## [1.6.0] - 2026-12-20

Character-sheet PDF layout revision: the exported sheet's layout is re-done against the owner's sample
forms — same content contract, same renderer and route contracts, same deterministic bytes. Presentation
only — **no database migration, no schema change** (`SHEET_VERSION` stays 1), so updating from a populated
1.5.3 volume loses nothing; back up first as for any update ([Updating](README.md#updating)) and update as
usual.

### Changed

- **Page 1 — identity band.** Size and Experience points join as blank write-in boxes (always printed,
  payload-independent: the stored snapshot carries neither value, so nothing new is stored).
- **Page 1 — stats row, two layouts selected by ruleset data.** 2014 campaigns keep the list arrangement
  (ability boxes, separate saving-throws, passive-scores and skills boxes, re-proportioned); 2024 campaigns
  get the grouped layout — each ability box carries its own save row and governing skills, with a passive
  strip beneath. The choice arrives as a ruleset feature flag, never an edition string in the renderer.
- **Page 1 — combat row and attacks.** The inspiration box's label comes from ruleset terminology
  ("Inspiration" / "Heroic Inspiration") with its write-in square centred beneath the label; the attacks
  table's second column head reads "Bonus / DC" (the payload's bonus string prints as given — save DCs do
  not ride in it today).
- **Page 2 — new write-in row.** Physical description (age, height, weight, eyes, skin, hair), treasure
  (four lines) and attunement (three lines, matching the app's attunement limit of 3) print as blank
  write-in lines; Extra features moves down and shrinks to make room. Long extra-features text reaches the
  continuation pages earlier, under the same overflow ladder.
- **Fixed (found by the re-done golden-image evidence; pre-existing since 1.5):** the death-saves label no
  longer overprints the snapshot note on page 1; continuation feature rows keep the gap after the "Lv N"
  tag ("Lv 4 Bonus…", not "Lv 4Bonus…"); the combined-multiclass note no longer overprints the 8th/9th
  slot-column heads on the spellcasting page.

Unchanged, stated plainly: the PDF is still **not a tagged PDF** (the web sheet remains the accessible
surface), spell descriptions still default on, the play-tracking fields and the rest state still print
blank, and the attribution footer still prints on every page.

## [1.5.3] - 2026-12-20

Tracking-band phone compaction: on a phone, the character page's rest controls move behind a collapsed
"Rest and resources" disclosure, so the page editor starts closer to the top of the screen. Presentation
only — no database migration, no write-path change, desktop unchanged.

### Upgrade notes

1. **Back up first**, as for any update ([Updating](README.md#updating)). There is **no database migration**
   in this release — the schema is untouched, so updating from a populated 1.5.2 volume loses nothing:
   characters, sheets and play state carry over as they are.
2. Update as usual: Docker `docker compose pull && docker compose up -d`; without Docker, check out the tag,
   run `pnpm install && pnpm build`, and restart the server.

### Fixed

- **The tracking band compacts on a phone.** On a phone (a narrow window or short landscape), the combat rows
  — death saves, conditions, exhaustion, concentration — stay always visible, and the rest group (Short rest /
  Long rest and the spell-slot, pact-slot, hit-dice and class-resource steppers) moves behind a "Rest and
  resources" disclosure, collapsed by default on every load and remembered nowhere (no stored preference).
  Desktop rendering is pixel-unchanged, and every control writes through the same paths as before. Measured at
  390×844: a clean character's page editor now starts at 1062 px instead of 1164 px, and characters with many
  rest pools no longer push it further down (previously up to 2780 px). The editor still does not reach the
  first screen even for a clean character, and a heavily loaded character — many noted conditions — still
  starts lower (1626 px with ten noted conditions, 2166 px with twenty): the combat rows remain visible by
  design, and the re-baselined design figure states the worst case honestly with its seed named
  (`docs/design/character-builder-ui.md` §14.2).

## [1.5.2] - 2026-12-20

Character follow-ups: rests and resources on the sheet, MCP tools for characters, a settings-page toggle for
player character building, and the phone target-size fix for the facet form's reference links. One additive
database migration (SQLite `0010`, PostgreSQL `0006`) — back up first, then update as usual.

### Upgrade notes

1. **Back up first**, as for any update ([Updating](README.md#updating)): a database migration runs when the
   server starts (SQLite `0010`, PostgreSQL `0006`) and database changes cannot be undone. The migration only
   adds — one `rest_state` column on `character_sheets` (default `'{}'`, the spent rest state) — so updating
   from a populated 1.5.x volume loses nothing; every existing sheet keeps working and simply has nothing
   spent yet.
2. Update as usual: Docker `docker compose pull && docker compose up -d`; without Docker, check out the tag,
   run `pnpm install && pnpm build`, and restart the server.

### Added

- **Rests and resources on the character sheet.** The tracking band gains **Short rest** and **Long rest**
  buttons and spend steppers for every pool the sheet tracks: spell slots per level, pact-magic slots, hit dice
  per class, and the bounded list of class resources (rage, ki or focus points, sorcery points, bardic
  inspiration, channel divinity). The server derives every maximum from the build and the class data and
  refuses a spend beyond it; a rest applies exactly what the character's ruleset recovers (2014 and 2024
  differ: rage returns one use on a short rest only in 2024, hit dice return up to half in 2014 and all in
  2024, pact slots return on a short rest in both). Rests and spends take the same lighter history line as the
  other tracking edits. Not automated: NPC and monster rests, level down, and class resources outside that
  list. The PDF is unchanged — rest state is web-only play state and prints blank like the other tracking
  fields.
- **MCP tools for characters.** An assistant can now `get_character_sheet` (read) and `level_up_character`
  (write) through the same permission rule and player projection as the web app. The PDF export, the sheet
  writes, the level-up preview and undo and the rest route stay off the allowlist.
- **A settings-page toggle for player character building.** The campaign settings page (GM and co-DM only) gains
  a Characters section with the `playersCanCreateCharacters` switch; when it is off, the player's builder
  entries hide with an explanation and the server refuses the build, as before.

### Fixed

- **The facet form's inline reference links are 44 px targets on a phone.** The class, species, background and
  subclass links (measured 46–93 × 20 px) get the standing touch treatment — desktop rendering unchanged.

### Known limits

- The character PDF is still **not a tagged PDF**, and the play-tracking fields (including rest state) still
  print blank — the web sheet is the accessible, current surface.
- The §14.2 editor-distance figure was re-measured with the tracking band in place: the page editor's top sits
  at 1148 px at 390×844 against the 700 px design budget (the always-visible band's wrapping rows cost 530 px).
  The compaction fix is filed as a follow-up; it does not block this release.
- The G4.3 first-evening test (three outside players) was not run; the owner re-accepted the gap in writing on
  2026-12-20, and it stays open as a follow-up.

## [1.5.1] - 2026-12-19

An emergency security release: it closes every open dependency advisory and code-scanning alert that
GitHub reported on `main`, with no product change and no database migrations. The full triage, with
the reachability evidence for every alert, is in
[docs/security/advisories-1.5.1.md](docs/security/advisories-1.5.1.md). The character follow-ups
release planned as 1.5.1 renumbers to **1.5.2** (the 1.3.2/1.3.3 precedent).

### Security

- **Fixed issues that could affect a running instance.** None of these allowed remote code execution;
  at worst they let a crafted homebrew document stall parsing.
  - Four regular expressions could backtrack quadratically (CodeQL `js/polynomial-redos`, high): the
    three `{@tag …}` readers in the character parsers (`tagText`, `tagTexts`, `tagRefs`) and the
    `{@dc …}` rewrite in the `_copy` modifier engine. Their input is 5etools data and homebrew text,
    so a crafted homebrew document could stall parsing. They are rewritten to run in linear time with
    identical results on every real and edge shape (golden tables captured on the old code first);
    the adversarial shapes CodeQL named took 329–872 ms at N=10000–20000 and now finish in under
    50 ms at N=100000. Degenerate inputs whose old output came from backtracking change behaviour and
    are pinned as documented changes in `packages/fivetools/test/tag-scan-redos.test.ts`.
- **One advisory shipped in the image but was not attacker-reachable.** `semver` (moderate,
  CVE-2026-137201 / GHSA-rfgr-cjwv-66j6): ReDoS in range parsing. The vulnerable 7.8.5 copy shipped
  via `sharp` (a runtime server dependency, external in the bundle) and is loaded at startup, but
  every string sharp passes to semver is its own — a hardcoded label, its own package manifest, the
  Node version, the native libvips version — so no attacker-controlled text reached range parsing
  (evidence in the triage doc). The Angular and Babel copies are development-only. Fixed by the
  lockfile update to 7.8.6; every parent range accepted it, so no override was needed.
- **Affected versions:** the semver advisory is present in every release through 1.5.0; the three
  character-parser findings shipped in 1.5.0; the `{@dc …}` finding is present in every release
  through 1.5.0. There is no evidence any of them was exploited. A GitHub security advisory was not
  warranted: no attacker-controlled input reached the semver parsing, and the regex findings require
  a crafted homebrew document imported by a game master.
- `pnpm audit` and `pnpm audit --prod` now report no findings.

### Upgrade notes

1. **Back up first**, as for any update ([Updating](README.md#updating)). There are **no database
   migrations** in this release. Update as usual: Docker `docker compose pull && docker compose up -d`;
   without Docker, check out the tag, run `pnpm install && pnpm build`, and restart the server.

## [1.5.0] - 2026-12-19

Characters: a character sheet with hand-tracked play state, a rules-following builder, a level-up wizard with
undo, and a PDF export, plus the F1 carry-overs (a player's typing survives a DM reveal reload, the property
delete contrast, test-health hardening). Database migration 0009 (SQLite) / 0005 (PostgreSQL), additive only —
back up first, then update as usual.

### Upgrade notes

1. **Back up first**, as for any update ([Updating](README.md#updating)): a database migration runs when the
   server starts (SQLite `0009`, PostgreSQL `0005`) and database changes cannot be undone. The migration only
   adds — the `character_sheets` table, a `players_can_create_characters` campaign setting (default: on) and a
   `sheet_payload` column on page revisions — so updating from 1.3.x loses nothing. Existing character pages
   keep working as before: they have no sheet, show their old form, and offer **Build this character** to adopt
   them into the new builder.
2. Update as usual: Docker `docker compose pull && docker compose up -d`; without Docker, check out the tag,
   run `pnpm install && pnpm build`, and restart the server.

### Added

- **Characters: a sheet, a rules-following builder, a level-up wizard and a PDF export.** A page of type
  *character* can carry a structured sheet. The GM builds anyone's character; a player builds their own (at most
  3 per player per campaign — the server enforces the cap; player building can be switched off per campaign,
  today through the API only, no settings-page control yet). The builder
  walks the choices the campaign's edition and enabled sources offer (seven steps in 2014, five in 2024); an
  older character page keeps its form and offers **Build this character** to adopt it. Every choice is validated,
  computed or honestly marked: the rule-check panel shows technical errors (`✕`, the only mark that stops a
  save), warnings (`△`) and hand-typed "not checked" values (`◇`), and a rule violation never refuses a build —
  it saves with its warnings, which stay visible on the sheet. **Level up** shows what the new level grants and
  asks only for the choices it needs; **Undo** reverses the latest level-up as a new history entry. The sheet
  carries play state edited by hand (death saves, conditions, exhaustion, concentration), writes the tracker's
  fields in the same transaction, and exports a PDF (A4 or US Letter, up to three content pages) — a snapshot
  for the table, not a tagged PDF; the web sheet is the accessible surface. See
  [Using it](README.md#using-it) for the full behaviour and the list of what is not checked.

### Fixed

- **Reloading after a DM reveal now saves the player's typing.** Reload refetches the page and re-applies the
  pending changes on the new revision instead of losing them to a 409; a same-block conflict keeps the typed
  text and says which block.
- **Ability scores in the builder could wipe each other.** Changing scores in quick succession could drop an
  earlier score while the screen still showed it (the saved sheet and the totals told the truth); scores now
  apply one key at a time.
- **The property delete `✕` was too faint.** Its resting contrast is now at least 3:1 in both themes (measured
  4.11:1 light, 3.56:1 dark).

## [1.3.3] - 2026-12-15

Safer deletes: what an AI assistant or a stray click deletes can now be undone, or must be confirmed first.

### Upgrade notes

1. **Back up first**, as for any update ([Updating](README.md#updating)): a database migration runs when the
   server starts (SQLite `0008`, PostgreSQL `0004`) and database changes cannot be undone. It only adds a
   column and an index, so an update from 1.3.2 loses nothing; a database with a deleted property
   definition was tested explicitly.
2. Update as usual: Docker `docker compose pull && docker compose up -d`; without Docker, check out the
   tag, run `pnpm install && pnpm build`, and restart the server.

### Added

- **Deleted property definitions can be restored.** Deleting a property from a page's property panel no
  longer removes it for good: the definition and its value on every page go to a 30-day trash, and an
  "Undo" toast appears right after the delete. A "Deleted properties" list in the campaign's Settings
  shows what is in the trash and when it is purged, with Restore and Delete permanently. While a
  definition is deleted, its values are hidden from every view, query, search and the campaign export;
  restore brings them back. A new definition may reuse the key of a deleted one; restoring is then
  refused with a message naming both, until the trashed one is permanently deleted or the new one is
  deleted first. After 30 days the trash is purged, like pages and templates. The MCP tools follow:
  `list_trash` lists deleted definitions too and the new `restore_property` brings one back (there are
  35 tools now).

### Changed

- **The AI-assistant tools without recovery now require a confirmation.** `remove_inventory_item` (a hard
  delete), `delete_template` and `delete_encounter` refuse unless the call has `confirm: true`, like
  `delete_property`. The refusal names what would be deleted and how to confirm. Templates and encounters
  still have **no restore**: deleting them cannot be undone, and the refusal says so. Players, outsiders
  and read-only tokens get exactly the answers they got before; `delete_property` now says that its
  delete is restorable.

## [1.3.2] - 2026-12-15

An emergency security release: it closes every open dependency advisory and code-scanning alert that
GitHub reported on `main`, with no product change and no database migrations. The full triage, with
the reachability evidence for every advisory, is in
[docs/security/advisories-1.3.2.md](docs/security/advisories-1.3.2.md).

### Security

- **Fixed issues that could affect a running instance.** None of these allowed remote code execution;
  at worst they enabled memory exhaustion, request-validation bypasses and parser slowdowns.
  - `zod` (high): validating an oversized constrained collection could exhaust memory. The app validates
    every request body and homebrew document with zod, so this was reachable from the network. Fixed by
    the update to 4.6.7.
  - `hono` and `@hono/node-server` (moderate): several HTTP-layer issues (a `csrf()` gap for hyperlink
    auditing, middleware scoping in `mount()`, a RegExpRouter wildcard skip, `multipart/form-data` form
    validation, backslashes in request paths, an unhandled socket reset during a WebSocket upgrade).
    The app does not use the `css` helper named in a fifth advisory. Fixed by the updates to 4.13.27
    and 2.1.13.
  - `fast-uri` (moderate), reached through the bundled ajv that validates user-supplied homebrew: URI
    scheme and host handling could be confused by crafted references. Fixed by the update to 3.1.9.
  - Four regular expressions in the 5etools parsers (the dice-expression parser and the Legendary
    Resistance / recharge text parsers) could backtrack quadratically, letting a crafted homebrew
    statblock stall parsing (CodeQL findings). They are rewritten to run in linear time with identical
    results; pathological inputs that took about half a second now finish in under 3 ms.
  - `setPath`, which merges `_copy` modifiers from homebrew and 5etools data, now writes through
    `Object.defineProperty` and reads only own properties (CodeQL findings). It already refused the
    dangerous keys; the assignments are now provably pollution-safe.
- **Two critical advisories in `simple-git` did not affect users.** The library is a dependency of
  `5etools-utils`, whose *code* this app never imports (it reads only the package's schema JSON); the
  vulnerable functions sit in its command-line tooling and are not in the server bundle. The same
  applies to a `sanitize-html` advisory in that package. Both are updated anyway, so no vulnerable
  code ships in the image's `node_modules`.
- **The remaining advisories are development-only** and never reached a running instance: vite and
  launch-editor (dev server), undici (jsdom in tests), esbuild (the drizzle-kit loader), minimatch and
  cross-spawn (eslint tooling), css-what (the beasties CSS inliner). All are updated regardless;
  `pnpm audit` and `pnpm audit --prod` now report no findings.
- **Affected versions:** the reachable findings above are present in every release through 1.3.1.
  There is no evidence any of them was exploited. A GitHub security advisory was not warranted: no
  single issue had the impact profile of the 1.3.1 leak (GHSA-qm2w-fv23-vh3g).

### Upgrade notes

There are **no database migrations** in this release. Make a backup as usual, then update: the image
tag moves with `docker compose pull` (see [Updating](README.md#updating)). The web app is built with
a newer Angular toolchain (22.3, still within the declared range); the built app is unchanged apart
from the security fixes.

## [1.3.1] - 2026-11-01

A security and follow-up release. It closes a leak that is present in 1.3.0 and makes queries faster. **Read
[Security](#security) first.** There are no database migrations in this release (see [Upgrade notes](#upgrade-notes)
below).

### Security

- **A player who edits their own character page could read DM-only content. This is present in 1.3.0.** Before 1.3.1,
  a player's edit could reuse the identifier of an existing block for a different kind of block. The server then merged
  DM-only content from the stored page into text the player could read. The same code is in 1.3.0, so 1.3.0 is
  affected. The code that matches blocks by identifier is the same in every release since 1.0.0, so earlier releases are
  probably affected too; it was confirmed on 1.3.0 only. Players could read this content; this flaw gave them no way to
  change DM-only blocks (the next entry covers a loss of hidden links). **If any of your campaigns has a player with an
  assigned character, update to 1.3.1.**
  - A player can edit only the character page assigned to them, and there is no setting that turns this off, so no
    other page was reachable. A campaign with no assigned characters, or whose character pages hold no DM-only blocks,
    had nothing to expose.
  - 1.3.1 matches blocks across nesting levels only when their kinds agree, and it cleans the player's page body
    before merging it with the stored page.
- **Moving a paragraph between containers could silently drop the DM's hidden links.** When a player moved a paragraph
  into or out of a container (a callout, for example), a hidden link on it was lost. The hidden link now stays with
  the paragraph. This was a loss of the DM's content, not a leak.
- **Malformed or very deeply nested page bodies from a player gave a server error (HTTP 500).** The server now refuses
  them with one response, "The page body is malformed" (HTTP 400), before and after the merge.
- **A player can no longer tell a hidden page from a missing one through a page-link property.** Saving a page-link
  property with the id of a hidden page used to answer differently from an id that does not exist. Hidden, missing,
  trashed, other-campaign and chosen-for-someone-else pages now all get the same answer, in the web app and through AI
  assistants.

### Added

- **A message after a long offline gap.** If the live connection was lost and comes back without a usable position, the
  browser reloads the open page. When that page has new blocks, the player sees "New details on this page" with a
  **Show** button. The message never carries text or counts. Reveals on pages the player has not open are still not
  announced; the player sees them when they open the page.
- **A paused notice on the combat view.** A tracker view that is closed by the server because it was removed from the
  list of open streams, or because access was lost, stops and says so. It no longer keeps reconnecting.
- **`pnpm gate:drill`** for maintainers. It builds `apps/server` and runs the restore drill against the built bundle,
  which a normal test run skips. `docs/RELEASE.md` lists it as a step of the release gate.

### Changed

- **Docker Compose passes `TRUST_PROXY` and `SECURE_COOKIES` through** to the container, so a value in `.env`
  takes effect for installs behind a reverse proxy (empty means off, or derived from `PUBLIC_URL`). The example that
  pins a version now shows `CN_VERSION=1.3.0`.
- **Queries are faster.** Queries no longer read page bodies. At 2,000 pages every scenario takes at most 37 ms (it
  was 105 to 205 ms), a sort by tags takes 4 ms (it was 85 ms) and a sort by title 0.5 ms. The numbers are in
  `docs/qa/query-benchmark.md`.
- **Page-link columns in a query now sort by the target page's title** and no longer by the target's internal id. This
  changes the order of existing queries that sort on a page link. A target the viewer cannot see, a trashed target and
  a missing target sort as empty, last in both directions, and a player's order never depends on hidden titles.
- **Titles that differ only in case or accents now keep their input order** when sorted, instead of the old tie order.
- **Tracker streams count toward the stream limits** (per user, per campaign and in total). One player could open many
  of them before. See `EVENTS_MAX_CONNECTIONS` and `EVENTS_MAX_PER_CAMPAIGN`.
- **The campaign event stream now says why it closes.** When someone loses access, it ends with a `bye` message with
  the reason "access", instead of closing silently.
- **AI assistants: path ids that are `.` or `..` are rejected** by every tool.
- **AI assistants: `delete_property` now asks for confirmation.** The tool needs `confirm: true`. Without it the
  tool deletes nothing and answers with the property's name, what deleting it removes (its definition and its value
  on every page, with no undo) and how to confirm, so the assistant asks you first. A value that is not true or
  false is refused by the tool's input check before that message. Only the game master can delete a property;
  players and others get the same answers as before. The web app already asked first.
- **Tracker death-save rules** (see `docs/design/tracker-rules.md`, section 1b), four decisions:
  - Death-save failures added to a stable character make it dying again.
  - Death saves on a creature that does not make them (most monsters) are ignored.
  - Changing the lair row drops hit points, armor class and death saves; a lair row has none.
  - Hit points cannot go below 0.

### Fixed

- **History panel.** A save for the page you just left can no longer overwrite the page you opened. Closing and
  reopening the panel during a restore no longer races the restore. The list reloads once per restore, not up to three
  times. Preview, share and add-subpage wait for a running restore.
- **A block keeps its id when one common attribute is invalid.** If a client sent a valid `id` with an invalid
  `visibility` (for example `all`), the whole block was given a new id and a live reveal of it sent nothing. Each
  attribute is now checked on its own: the block keeps its id and falls back to `visibility: inherit`, and a reveal is
  announced to the players.
- **Test reliability, for maintainers.** The homebrew and campaign-import tests no longer fail on a loaded machine
  (the slow schema compile now happens before the tests). The original failure was never reproduced, so this lowers
  the risk without proving it gone.

### Known limits

- A player can learn that a visible container holds DM-only blocks nested deeper than a certain level: a save near the
  depth limit is refused. This shows only that such blocks exist and how deep, never their content.
- When an AI assistant edits a page with Markdown and moves a paragraph, the DM's hidden links on it are still lost. It
  does not leak anything.
- There is no undo for a deleted property definition. Deleting one removes its values on every page. AI assistants
  now have to confirm first, but a property deleted by mistake cannot be brought back.
- Some other AI assistant actions cannot be undone either, and do not ask for a confirmation: removing an inventory
  item is permanent, and a deleted template or encounter has no restore option in the app or for an assistant.
- If you press **Reload** on a page with unsaved typing after the DM revealed something on it, your next save ends in
  a conflict. Your text is kept.
- The tracker "dying" value of a monster saved before this version stays visible to the DM until the monster is
  edited. Players never see it.
- House rules and block templates are not cleaned like page bodies.

### Upgrade notes

1. **Back up first**, as for any update, with the version that is running now, and copy the backup off the machine:
   - Docker: `docker compose exec app node admin.mjs backup`
   - Without Docker: `node apps/server/dist/admin.mjs backup`
2. **Update.**
   - Docker: set `CN_VERSION` to the new version in `.env` (or follow `latest`), then
     `docker compose pull && docker compose up -d`.
   - Without Docker: check out the new tag, run `pnpm install && pnpm build`, and restart the server.
3. **There are no database migrations in 1.3.1.** The database is not changed on start. Backups and restores work as
   in 1.3.0. To go back, restore the backup you made before updating, as described in the 1.3.0 upgrade notes.
4. Page-link sorting changes the order of existing queries that sort on a page link. The data is not touched.

## [1.3.0] - 2026-10-26

The prep and play release. The DM gets a history of every page with compare and restore, can reveal secrets and
handouts to the players while they are reading, and gets more help at the combat table. A player's save no longer
destroys the DM's hidden links. **This release changes the database and the change cannot be undone: back up first**
(see [Upgrade notes](#upgrade-notes) below).

### Added

- **Page history (game master only).**
  - Every change to a page is saved as a version: edits in the web editor, a player's edits to their character,
    edits by an AI assistant, restores, templates, imports and edition changes. Open a page and choose **History** in
    the toolbar (it is hidden for players and in "Preview as player").
  - Saves by the same person within 2 minutes become one version, so typing does not create hundreds of entries.
    Change this with `HISTORY_COALESCE_MINUTES` (0 keeps every save).
  - Each entry shows who made the change and when. Changes made through an AI token are marked **via AI assistant**
    with the token's name.
  - **Compare** a version with the current page, or two versions with each other. Changes are shown as added and
    removed text, marked with `+` and `-`, underline and strike-through, and with spoken words for screen readers.
    Changes to the title, type, details and properties are listed under "Other changes".
  - **Restore** brings an earlier version back as a new version, so you can **Undo restore**. A restore brings back
    content only: title, type, text, details and properties. It does not change who can see the page, its parent, tags,
    icon or who owns a player character.
  - Old versions are thinned so history does not grow without end: every version is kept for 30 days, then one per
    day, then one per month after a year, and a page or campaign over its limit is thinned early (oldest first, never
    the last 30 days). The settings are `HISTORY_KEEP_ALL_DAYS`, `HISTORY_COALESCE_MINUTES`,
    `HISTORY_MONTHLY_AFTER_DAYS`, `HISTORY_MAX_PER_PAGE` and `HISTORY_MAX_MB_PER_CAMPAIGN`; the defaults are in the
    [README](README.md#configuration). Thinning stops history from growing; it does not make the database file smaller.
  - Players never see history, and a campaign export does not include it.
  - AI assistants with a game master's token get two new tools: `get_page_history` (list the versions of a page, or read
    one in full) and `restore_page_version` (needs a read and write token).
- **Reveal to players.**
  - **Reveal now** in a block's options menu (`Ctrl+.`) reveals a DM secret or a DM-only block at once, with a 15
    second **Undo**. **Share now** (and **Share with chosen players**) does the same for a handout page.
  - Players see it while they play, without reloading: a short message ("New: ...", "New details on this page"), a
    **New** label in the page tree and on the page, and a highlight on the revealed block. A player who is typing on
    that page is offered **Reload** instead of having their text replaced.
  - The message only tells the player's browser to look again. It never carries a title or text; the browser then
    asks for the page like any other request, so the usual rules about what a player may see still apply.
  - If the live connection fails for a long time, the browser falls back to checking now and then. Live updates need one
    server process, which is what the shipped `docker-compose.yml` runs. The limits are `EVENTS_MAX_CONNECTIONS` and
    `EVENTS_MAX_PER_CAMPAIGN`.
- **Combat tracker.**
  - **Death saves** for player characters: success and failure marks, a d20 field and **Roll for me**, Natural 20
    (back up at 1 HP) and Natural 1 (two failures), **Stable** and **Dead**, and extra failures for damage at 0 HP
    (two for a critical hit). Damage that brings a character past 0 HP by at least their maximum HP kills at once.
    Damage that temporary HP absorbs adds no failure; this is a table convention, and the help text in the tracker
    says so. Players see these marks for characters only.
  - **Legendary actions** (spend and undo; they refill when the creature's turn starts) and **Legendary Resistance**
    (use and give back; a new round never resets it), read from the statblock when you add the creature. Players never
    see either.
  - **Recharge** abilities: mark one as used, and at the start of the creature's turn the tracker rolls the d6 and
    shows the roll to you only.
  - **Lair actions**: a hidden row on initiative 20 that loses ties, and a toggle for creatures that are in their lair.
    While a hidden row acts, players see no highlighted turn.
  - **Ready** (with a trigger; players see it for player characters only) and **Move after**, which moves a combatant
    to just after another one. Move after is the tracker's way to handle Delay, a table convention rather than a rule
    printed in the core books. When the active creature moves, the turn passes on at once and its conditions do not
    tick.
  - A **More** section on each row, two toolbar groups, and one-key shortcuts on a row (press `?` for the list).
- **Query block views.** A query block can show its pages as a **table** or as **cards** as well as a list. A column
  picker chooses and orders the columns (type, tags, dates, details and properties). Anyone who views a table can sort
  it by clicking a header; that sorting is not saved. Players see only the rows and columns they may see.

### Changed

- Empty values in a query now sort last in both directions.
- A backup may now compress its database up to 200 to 1 instead of 50 to 1 when it is checked, because a database with
  a lot of history compresses very well. Backups and restores work as before.

### Fixed

- A player saving a page no longer destroys the game master's content on it.
  - Links to pages the player cannot see survive when the player edits another paragraph or the text around them, also
    when the link's label is bold or italic or appears more than once in the paragraph. The link comes back without
    bold or italic.
  - A callout or other container saved without its contents keeps its DM-only blocks. Repeated or reused block ids can
    no longer duplicate DM-only blocks or take over their ids.
  - A link or embed that a player adds to a page they cannot see is dropped from their save (a link becomes plain text),
    so a save cannot be used to find out which pages exist.
  - A player cannot mark a block as revealed.
  - Players still never receive the hidden pages' ids or DM-only text. To keep this safe, a player's save has limits: a
    paragraph can hold at most 100,000 characters (text plus link labels) and a page at most 2 MB. See Known issues.
- The live combat view closes when someone loses access while it is open (removed from the campaign, disabled, signed
  out, password changed, or no longer a co-DM for the DM view). It used to check only when it opened. The check runs
  at least every 25 seconds.

### Upgrade notes

1. **Back up first**, with the version that is running now, and copy the backup off the machine:
   - Docker: `docker compose exec app node admin.mjs backup`
   - Without Docker: `node apps/server/dist/admin.mjs backup`
2. **Update.**
   - Docker: set `CN_VERSION` to the new version in `.env` (or follow `latest`), then
     `docker compose pull && docker compose up -d`.
   - Without Docker: check out the new tag, run `pnpm install && pnpm build`, and restart the server.
3. **Migration 0007 adds the page history table.** It runs when the server starts and **cannot be undone**.
4. History starts empty. The first time a page is edited after the upgrade, its earlier state is stored as a
   "before history was recorded" version, so you can get back to what the page was before that edit.
5. Sessions and logins keep working. Nobody is signed out.
6. The new settings are optional and their defaults suit most tables: `HISTORY_KEEP_ALL_DAYS` (30),
   `HISTORY_COALESCE_MINUTES` (2), `HISTORY_MONTHLY_AFTER_DAYS` (365), `HISTORY_MAX_PER_PAGE` (200),
   `HISTORY_MAX_MB_PER_CAMPAIGN` (500), `EVENTS_MAX_CONNECTIONS` (500) and `EVENTS_MAX_PER_CAMPAIGN` (100). See the
   [README](README.md#configuration). With Docker, the new settings reach the container only through the new
   `docker-compose.yml`: if you changed your copy of that file, copy the new lines (`HISTORY_*`, `EVENTS_*`) into it,
   or the values you put in `.env` have no effect.
7. **There is no downgrade.** To go back, stop the app, set `CN_VERSION` back to your old version and restore the
   backup you made before updating:
   `docker compose run --rm app node admin.mjs restore /data/app/backups/<file> --yes`. This discards everything
   written since that backup, signs everyone out, and revokes API tokens and invite links.
   Starting an older version on an upgraded database is not refused, but it is not supported.
8. Backups made by 1.3 are refused by 1.2.x (exit code 66, "update first"). Backups from 1.2.x restore into 1.3 and are
   migrated on the way.

### Known issues

- If a player rewrites the label of a link to a page they cannot see, the link is lost when they save. When a link is
  kept on a bold or italic label, it comes back without bold or italic.
- A player cannot make a paragraph longer than 100,000 characters (text plus link labels). If the DM wrote a longer one, the player can still save the page as long as that paragraph is left unchanged or made shorter, but cannot edit it while it stays that long.
- Players can save pages only up to 2 MB.
- The check on page-link properties can confirm to a player who already knows a hidden page's id that the page exists.
  Planned for 1.3.1.
- When a player moves a paragraph into a container, such as a callout, it may lose the DM's hidden link. Planned
  for 1.3.1.
- Tracker streams (the live combat view) are not counted in the per-user stream limit, so one player can open many of
  them. Planned for 1.3.1.
- A player who was offline when something was revealed is not told about reveals on pages they did not have open. They
  see the change when they open the page.
- History folds saves by the same author within 2 minutes into one version, so a paste you regret can overwrite up to 2
  minutes of earlier state. Lower `HISTORY_COALESCE_MINUTES` for finer versions.

## [1.2.0] - 2026-10-22

The editor's block options can now be used from the keyboard. There is nothing to do when updating; no database change is
needed.

### Added

- The editor's block options (turn into, wrap, move up and down, duplicate, delete, DM-only) can be opened without a mouse: press `Ctrl+.` with the caret in a block, or use the new "Block options" button in the formatting toolbar. The menu works with the arrow keys, Home, End, Esc and Tab, and a screen reader is told what an action did ("Block moved down").
- Block options has "Move up" and "Move down" (before, a block could only be moved by dragging).

### Changed

- Block options (move, duplicate, wrap) add an empty paragraph when they leave a table, list, callout, embed or rule as the last block, so a caret can always go below it.
- Every page title now ends with "— Critical Notes" (Trash, the campaign pages and the campaign overview were missing it), and the title is set before the page loads where the route knows it.
- Accessibility: Trash shows its "purged in N days" text in the accent colour from 3 days left; checked for contrast in both themes (8.5:1 and 5.7:1) and the days are written out, so colour is not the only cue.

### Fixed

- On a wide window that is less than 500 px high (a laptop with a docked console, a landscape tablet, or any window in forced-colours mode), the second row of the top bar covered the page heading.

## [1.1.2] - 2026-10-22

An accessibility and size release. There is nothing to do when updating; no database change is needed. The web app loads
about a third less code on first open.

### Changed

- Accessibility: tables in pages are named after the heading above them, in the editor and in the read-only view.
- Accessibility: the editor's `/`, `[[` and `{@` menus tell screen-reader users how many results there are and which one is active.
- Accessibility: heading levels in pages, the player preview and reference entries no longer skip a level under the page title (the look is unchanged).
- Accessibility: the editor's block drag handle is at least 24 x 24 px (44 x 44 px on touch).
- Accessibility: in forced-colours (high-contrast) mode the primary buttons have a border and the selected reference row, the current menu item and the active suggestion are outlined.
- Accessibility: the reference list is a plain list of buttons (the current entry is marked) instead of a listbox with buttons inside.

### Fixed

- Ctrl+K no longer starts Firefox's own search while a confirmation dialog is open.

## [1.1.1] - 2026-10-22

An accessibility release. There is nothing to do when updating; no database change is needed.

### Changed

- Every confirmation (deleting, leaving, discarding changes, ending combat) now asks in the app's own dialog instead of the browser's confirm box: keyboard and screen-reader friendly, and it follows the dark theme.
- Accessibility: the search box and the reference pickers are proper comboboxes: arrow keys, the active result is announced, and the number of results is read out.
- Accessibility: the editor's formatting toolbar buttons are at least 24 x 24 px (44 x 44 px on touch), and the admin screens' row buttons are taller (about 34 px, 44 px on touch).
- Accessibility: the "DM" badge on secret blocks is larger (12 px) and readable in the dark theme.
- Long page titles on the campaign overview, in "Linked from" and in the sidebar wrap instead of being cut off.

## [1.1.0] - 2026-10-22

Follow-up to 1.0.0: one new account feature, an accessibility pass, and a fix for the page count players see.
There is nothing to do when updating; no database change is needed.

### Added

- **Sign out other sessions** on the Account page: ends every other browser session of your account without changing
  your password. This browser stays signed in.

### Changed

- Revoking an AI token on the Account page asks in the app's own dialog instead of the browser's confirm box.
- Accessibility: after you open another page, focus moves to its main heading (and the page is announced), so keyboard
  and screen-reader users start at the top of the new page.
- Accessibility: form fields in campaign settings, NPC lists and statblocks, the homebrew editors, the reference
  filter, the command palette and the editor blocks now have a border that meets the 3:1 contrast minimum.
- Accessibility: the campaign sidebar links and header buttons are at least 24 x 24 px on desktop.

### Fixed

- Accessibility: the phone campaign menu is a proper dialog (was an invalid role on `aside`); editors now have a page
  heading and a named editing area; read-only task items, ability scores, reference pickers and the "DM only" menu
  ticks have proper names; read-only page icons are no longer shown as disabled text boxes; primary buttons use readable
  text in the dark theme.
- The campaign list (and the AI assistant's `list_campaigns`) now counts only the pages a player can see. Before, a
  player's count included pages hidden from them (no titles or text were exposed).

## [1.0.0] - 2026-10-22

The first stable release. It adds account recovery, instance backups and restore, undo for deletions, a layout for
phone-width screens, and a published Docker image to update from.

### Before you start

- Critical Notes ships **no game content**. You clone the 5etools data yourself (about 1 GB; the optional images are
  about 13 GB) and should use it only for books you own. See [Before you start](README.md#before-you-start-the-5etools-data).
- **Backups are not encrypted.** A backup holds password hashes and DM secrets. Encrypt it before it leaves your
  machine ([Copying backups off the machine](README.md#copying-backups-off-the-machine)).
- With the shipped `docker-compose.yml`, backups are written into the same `app-data` volume as your data, so
  `docker compose down -v` deletes them too. Copy them elsewhere or set `BACKUP_DIR`.
- `GET /api/health` is public. It returns only `ok` and the version; a reverse proxy can restrict it.

### Added

- **Accounts and administration.**
  - Every user has an Account page where they change their display name and password.
  - Admins get a **Users** page (Admin > Users) to disable and enable accounts, grant and revoke the admin role,
    delete a user (you choose, per campaign they own, whether to transfer it or archive it), and create a one-time
    password reset link. Protected actions ask for the admin's own password again.
  - **Password reset links.** A link opens `/reset#<token>`, works once, expires after 24 hours, and a newer link
    replaces an older one. Anyone with shell access can create one when the only admin is locked out:
    `docker compose exec app node admin.mjs reset-link <username>`.
  - Disabled accounts cannot sign in, and their API tokens stop working.
  - Sign-in and reset attempts are rate limited. Set `TRUST_PROXY=1` only behind a reverse proxy that overwrites
    `X-Forwarded-For`.
- **Backups and restore.**
  - **Admin > Backups** makes a backup with one click, lists them, and downloads one (after you enter your password).
    `node admin.mjs backup` does the same from the command line.
  - A backup is one zip with the database and all uploads. It is made while the app runs, and read back and checked
    before it counts.
  - **Scheduled backups.** The shipped `docker-compose.yml` makes one every 24 hours and keeps the newest 7
    (`BACKUP_EVERY_HOURS`, `BACKUP_KEEP`; set `BACKUP_EVERY_HOURS=0` to turn it off). A bare install keeps them off
    until you set `BACKUP_EVERY_HOURS`. `BACKUP_DIR` puts the backups on another disk.
  - **Restore is done on the command line only**, on purpose: `node admin.mjs restore <file> --check` verifies a
    backup without changing anything, and `--yes` restores it. It signs everyone out, revokes API tokens and invite
    links, keeps your old data in a `pre-restore-<time>` folder, and rolls back if it fails. A backup from an older
    version is upgraded while restoring; a backup from a newer version is refused.
  - A written guide with recovery steps and a restore rehearsal: [Backups](README.md#backups).
- **Trash.**
  - Deleting a page moves it, with its subpages, to the Trash. The editor no longer asks for confirmation; a
    **Deleted · Undo** message appears instead.
  - A **Trash** page for DMs and co-DMs lists deleted pages, with Restore and Delete permanently. Trash is emptied
    after 30 days.
  - Deleted templates get the same treatment: a **Deleted templates** list in the template library, with Restore and
    Delete permanently, and automatic removal after 30 days.
  - AI assistants can list the trash (`list_trash`) and restore a deleted page (`restore_page`). Permanent deletion
    (purge) is not available to them.
- **Phone-width screens for players.** Below 1024 px the header is one compact row with a menu, and the campaign
  navigation opens as a drawer. Joining by invite, reading shared pages, your own character, the inventory, the dice
  log and the combat screen for players are laid out for widths from 320 to 430 px, with 44 px tap targets and 16 px
  form text, except inline dice rolls (about 29 px high), the editor's formatting toolbar (21 to 34 px) and the inline
  "Sign in" link on the invite page. A browser test runs these player flows in an emulated phone (390 x 844, touch). This was checked in
  Chrome's phone emulation only: iOS Safari, a real on-screen keyboard and notched screens have not been tried on real
  devices. The DM's prep screens (settings, encounters, the tracker controls, the admin pages) stay desktop-first and
  can still be cramped or overflow on a phone.
- **Version in the app.** The Account page shows the version, `GET /api/health` returns it (`{"ok":true,"version":...}`),
  and every backup records it.
- **Published Docker image.** `ghcr.io/merilairon/critical-notes` for `linux/amd64` and `linux/arm64`, tagged `X.Y.Z`,
  `X.Y` and `latest`. The amd64 image was tested; the arm64 image is built by the release workflow and has not been run
  on arm64 hardware. `docker-compose.yml` uses it; pin a version with `CN_VERSION`. To build from a checkout instead,
  add `-f docker-compose.build.yml`.
- **License and project files.** Critical Notes is licensed under the Apache License 2.0. The repository has a contributing
  guide (DCO sign-off, no CLA), a security policy, third-party notices, issue and pull request templates, and a CI check
  for every pull request.

### Changed

- Some screens look slightly different on a desktop as well, because the phone layout shares their code: a page title
  you can read is a heading that wraps, and an editable title wraps over several lines instead of being cut off;
  read-only fields show plain text with a dash for an empty value; the inventory is a list of cards at every width;
  placeholder text is darker for contrast.
- Deleting a page no longer asks for confirmation. Use Undo, or restore it from the Trash within 30 days.
- Changing your password signs out your other sessions (the current one stays).

### Upgrade notes

- This is the first stable release; there is nothing to migrate from a previous stable version, and no setting is required.
- If you ran a development build of Critical Notes, **make a backup first**. This release adds database migrations that
  cannot be undone, and you cannot go back to the older build with the migrated data.

## [1.0.0-rc.3] - 2026-10-22

Third release candidate. It fixes the findings of the CodeQL code scan; none of them changes what you see.

- **Security hardening:** several regular expressions that could run slowly on crafted input are now linear, and the
  helper that sets a value by path refuses `__proto__`, `constructor` and `prototype` keys.
- **Reference data:** the content hash of indexed rows is now SHA-256 instead of SHA-1. The first start after the update
  rewrites the reference rows once.

What to test is the same as for rc.1 and rc.2. A release candidate publishes only its own tag; it does not move `1.0` or
`latest`.

## [1.0.0-rc.2] - 2026-10-22

Second release candidate. It fixes one bug found while testing rc.1.

- **Backups:** two backups could, in a rare race, both think they held the backup lock after a crashed backup left a stale
  lock behind. Taking over a stale lock is now serialised.

What to test is the same as for rc.1: the image on `linux/arm64`, an update on a volume that holds data, and phone-width
screens for players on a real phone. A release candidate publishes only its own tag; it does not move `1.0` or `latest`.

## [1.0.0-rc.1] - 2026-10-22

First release candidate of 1.0.0. It exists to prove the release pipeline and the image, not to add anything.

What to test:

- The image on `linux/amd64` and, above all, `linux/arm64` (a Raspberry Pi or another arm64 machine). The arm64 build has
  never run.
- An update from a previous build on a volume that holds data, and `/api/health` showing `1.0.0-rc.1`.
- Phone-width screens for players on a real phone. They were checked in Chrome's phone emulation only.

The changes in 1.0.0 are listed in the draft above, under "Unreleased". A release candidate publishes only the tag
`1.0.0-rc.1`; it does not move `1.0` or `latest`.

[Unreleased]: https://github.com/Merilairon/critical-notes/compare/v1.6.1...HEAD
[1.6.2]: https://github.com/Merilairon/critical-notes/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/Merilairon/critical-notes/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/Merilairon/critical-notes/compare/v1.5.3...v1.6.0
[1.5.3]: https://github.com/Merilairon/critical-notes/compare/v1.5.2...v1.5.3
[1.5.2]: https://github.com/Merilairon/critical-notes/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/Merilairon/critical-notes/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/Merilairon/critical-notes/compare/v1.3.3...v1.5.0
[1.3.3]: https://github.com/Merilairon/critical-notes/compare/v1.3.2...v1.3.3
[1.3.2]: https://github.com/Merilairon/critical-notes/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/Merilairon/critical-notes/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/Merilairon/critical-notes/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Merilairon/critical-notes/compare/v1.1.2...v1.2.0
[1.1.2]: https://github.com/Merilairon/critical-notes/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/Merilairon/critical-notes/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Merilairon/critical-notes/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Merilairon/critical-notes/releases/tag/v1.0.0
[1.0.0-rc.3]: https://github.com/Merilairon/critical-notes/releases/tag/v1.0.0-rc.3
[1.0.0-rc.2]: https://github.com/Merilairon/critical-notes/releases/tag/v1.0.0-rc.2
[1.0.0-rc.1]: https://github.com/Merilairon/critical-notes/releases/tag/v1.0.0-rc.1
