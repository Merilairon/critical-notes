# Character sheet: architecture and data model

| | |
|---|---|
| Task | C0.4 in [PROJECT.md](../PROJECT.md) §6c; [1.5 plan](../plans/1.5.md) §4 wave 2 |
| Date | 2026-12-16; inputs: [character-rules.md](character-rules.md) (C0.3), [pdf-engine-spike.md](../qa/pdf-engine-spike.md) (C5.1), the code map at `v1.3.3` |
| Owner / QA | Software Architect / Database Reliability Engineer, Security Architect |
| Status | Design for wave 3+. D9-dependent parts are marked and conditional; C0.7 answers D8–D12 before any code. D14 is decided (play-tracking fields are in). |

## 0. Non-negotiables

1. **The server is the authority.** The same pure functions run in the browser for live feedback, but only the
   server's result is stored.
2. **One ruleset per character**, recorded on the sheet, never rewritten by a campaign edition change (a mapping
   is I14, later).
3. **`character_facets` stays the tracker's contract** and stays small: the tracker, party view and encounter
   difficulty keep reading it unchanged. The sheet writes it; it never grows sheet-only fields.
4. **No edition-string comparison outside `packages/fivetools/src/ruleset/**` and `edition/**`** (the §4 lint
   guard). This doc decides where the new engine lives so the guard holds without being weakened elsewhere.
5. **Never guess** ([character-rules.md §14.3](character-rules.md)): what the data does not describe is a
   "choose by hand" marker (tier B) or a typed "not checked" value (tier C).
6. **GM override** (D11 pending, recommended: block for players, GM override with a visible note and a history
   entry) is an explicit recorded input of the validator, never a silent bypass.

## 1. Where the rules engine lives

**Decision: pure functions in a new `packages/fivetools/src/character/` folder; all edition branching in
`ruleset/`.**

| Piece | Home | Rules |
|---|---|---|
| Ruleset character section (C1.1): modifiers, proficiency, saves, skills, HP, slots, DC, per-ruleset differences | `packages/fivetools/src/ruleset/character.ts` beside `encounter.ts`; exposed as `Ruleset.character` | The only place edition differences live. Extends `RulesetFeatures` where a new difference needs a flag (e.g. ASI-as-feat, epic boon level), as the spec allows |
| Content readers (C1.2): typed options model from the 5etools data | `packages/fivetools/src/character/` (new folder) | **No I/O**: readers take already-loaded dataset objects; the server feeds them from the index. Reprints and both data shapes go through the existing `edition` module (`makePolicy`, `pickRepresentative`) and `expand` loaders |
| Validator and level-up engine (C1.3): `validateBuild`, `planLevelUp`, `applyLevelUp` | `packages/fivetools/src/character/` | Pure: `(build, ruleset, content) → sheet, errors, warnings`. Invalid input returns errors, never throws. The GM override is an explicit input recorded in the result |
| Zod schemas of the stored sheet (limits on every string and array) | `packages/shared/src/` | One schema shared by server, browser and export; `sheetVersion` for evolution (§3) |

**The lint guard:** `eslint.config.js`'s edition rule ignores only `ruleset/**` and `edition/**`. The commit that
introduces `packages/fivetools/src/character/` extends the two ignore lists with
`packages/fivetools/src/character/**` in the same commit (the plan's §1 requirement). The guard stays armed
everywhere else; nothing else may silence it.

**Browser vs server:** the browser never reads the 5etools index. It receives computed options from
`GET .../options` (C2.2) and runs the same validator locally for live rule-check feedback; the server
re-validates every save. The ruleset object itself travels as data (its `id`, `terminology`, feature flags), so
the UI never branches on edition strings.

## 2. Data model

**Decision: a new `character_sheets` table next to `character_facets`, one row per PC page, nullable in both
directions** (a legacy character has no row; a row is never deleted while the page exists — it follows the page
into trash and back, like a facet row).

| Column | Type (SQLite / Postgres) | Meaning |
|---|---|---|
| `page_id` | text / uuid, PK, FK to `pages` | The PC page this sheet belongs to |
| `ruleset` | text, `'2014' \| '2024'` | Recorded at creation; never changed by a campaign edition switch |
| `sheet_version` | integer | The JSON schema version of `build` and `derived` (§3) |
| `build` | jsonb/text(json) | The **choices**: ability method and scores, species/background uids, class entries (uid, subclass uid, level, order), skill/tool/language picks, feats, spell choices (known/prepared lists, pact, invocations, fighting style), equipment choices, HP method per level, choose-by-hand entries, GM overrides. Everything C1.3's validator consumes |
| `derived` | jsonb/text(json) | The **computed snapshot** the validator returned for that `build` (numbers, lists, warnings, markers). Recomputed on every read and compared; stored so the PDF, history and undo are stable and cheap |
| `level_up_log` | jsonb/text(json) | One entry per level-up: level, class, the choices made, HP result, revision it produced, overrides. Feeds the undo (C4.2) and the level-up summary |
| `death_saves` | jsonb/text(json) | D14: `{ successes: 0–3, failures: 0–3 }` bounded counters |
| `conditions` | jsonb/text(json) | D14: array (max 20) of uniform objects `{ uid, note? }` — `uid` from a fixed vocabulary (the `condition` entities of the campaign's ruleset, validated server-side like facet validation, not by the schema), `note` ≤ 200 chars |
| `exhaustion` | integer, 0–10 | D14: level, validated against the ruleset's `exhaustionModel` (`levels6` → cap 6, `d20Penalty` → cap 10; the mapping is a constant in `ruleset/character.ts` — `exhaustionModel` carries no numeric cap today) |
| `concentration` | text, ≤ 200 chars | D14: what the character concentrates on, or empty |
| `gm_notes` | text, ≤ 2000 chars | GM-only free text; **projected away for players** — the sentinel field for `visibility.test.ts` |
| `revision` | integer | The page revision this sheet row was written at; the stale-write check (409) compares it with the client's |

Bounds are enforced twice: zod in `packages/shared` (every string and array limited) and the route validation
(body size limit, field limits) — defence in depth, per the §6c threat list.

**Migrations:** SQLite `0009`, Postgres `0005` (`pnpm --filter @cn/server db:generate`; both `schema.ts` and
`schema.pg.ts`, parity test green). Existing characters keep working with no row (legacy sheet: the old facet
fields stay valid — C2.3 tests every consumer with both). The migration also adds the history column of §3
(`page_revisions.sheet_payload`), so both changes ship as one upgrade.

**A character's page type and the sheet row:** a type change away from `pc` (pages can change type today)
keep the sheet row inert rather than deleting it like a facet row — a built character is expensive to
recreate and "nothing a user writes is lost" outranks symmetry with facets. Changing back to `pc` reactivates
it (the inert row keeps its last content). A restore into a non-`pc` type drops the sheet from the *restored
state* (restore maps by type, like facets; the inert row is untouched) and the restore's existing
post-restore warnings channel says so. C2.3 tests both.

**Facet write-through (the tracker contract):** create, sheet update and level-up write the `pc` facet fields
— `classes`, `speciesUid`, `backgroundUid`, `hpMax`, `ac`, `speed`, `abilities`, `passivePerception` — **in the
same transaction** as the sheet row. `hpCurrent`, `hpTemp` and `inspiration` stay owned by the tracker and the
existing PC form; the sheet never writes them. Tracker edits of `hpCurrent` never touch the sheet row: the two
write paths share a transaction only at sheet-write time, so "edited by the tracker and the sheet at once" is
defined as: tracker facet writes only fields the sheet does not write, and the sheet's transactional facet
write preserves the tracker's `hpCurrent` value (C2.3 tests this case).

## 3. The sheet in page history and the sheet JSON version

The sheet payload is **part of the revisioned page state**, so history, undo and export work without a second
history system:

- `page_revisions` gains a nullable `sheet_payload` column (json; set only for `pc` pages with a sheet). The
  revision machinery's pre/post hash gains a `sheetHash` term, so a change to the sheet alone (a tracking tick,
  a spell re-prepare) produces a real revision row instead of falling through `recordRevision`'s
  unchanged-snapshot early return. The history pruner counts `sheet_payload` bytes inside its per-revision
  budget. This column is new machinery in C2.1/C2.2's scope.
- `sheet_version` (starts at 1) bumps only when `build`/`derived` shapes change incompatibly. The shared zod
  schema has a `sheetVersion` discriminator; `upgradeSheet(old)` in `packages/shared` is the only place old
  versions are converted. Old revisions keep their original version; undo and compare convert on demand.
- `derived` is the **stored** snapshot: the PDF and history always render/restore the stored snapshot, never a
  re-derivation. On read the server recomputes from `build` and, on drift (the 5etools data changed under the
  sheet), logs it and shows a "numbers differ from the current data" warning on the sheet — it never rewrites
  the stored snapshot silently. A real write (edit or level-up) replaces the snapshot with the fresh
  derivation.
- Export/import carries `sheet_version` and upgrades on import.

**Transactionality (C2.2 scope, named):** `pages.create` and `pages.update` each own one `db.transaction`
(with revision recording inside it; the `onCommitted` flush and the reindex run only after it commits).
They gain an optional `sheet` input — the character service validates the sheet with C1.3, then hands the
payload to `pages.create`/`pages.update`, which write the `character_sheets` row, the facet write-through and
the revision inside that transaction (no nested transactions; better-sqlite3/drizzle cannot nest). The facet
write merges over the live facet, so the tracker's `hpCurrent` value is preserved on every sheet write
(testable today, `pages.ts:428–429`). `character` and `level_up` rows never fold (`mayFold` stays
`edit`-only plus the `character_tracking` extension below): every sheet edit is its own revision row.

## 4. Equipment and the inventory (one source)

The sheet has **no equipment list of its own**. Character creation grants starting equipment and gold **into
the character's inventory** through the existing inventory service (the same items/coins structure the loot
blocks write). The sheet's equipment and attacks sections are **views over the inventory**, and the level-up
wizard's "grant equipment" step writes there too. Attunement, unidentified items and coins keep their existing
behaviour. Consequence: deleting an item in the inventory is the only way to change equipment; no second
source can drift.

## 5. Page history, audit, undo, transfer, export/import

- **Sheet edits, level-ups and tracking edits are all page-history revisions** written through
  `pages.create`/`pages.update` with the server-side `WriteContext` (`auth/write-context.ts`) and the `sheet`
  input of §3. New `RevisionCause` values: `character` (creation and build/sheet edits), `level_up`, and
  `character_tracking`. Because the revision hash includes `sheetHash` (§3), a sheet-only change produces a
  real revision row with the sheet payload — it cannot fall through `recordRevision`'s unchanged-snapshot early
  return.
- **Play-tracking edits (D14)** — death-save ticks, conditions, exhaustion, concentration — write a revision
  with cause `character_tracking`. The tracker's HP write-back is the precedent and the honest description: it
  is a **full revision row** (facet HP is part of the snapshot) with cause `tracker`, stored once at combat
  end (`trackers.ts:163`, `routes/play.ts:129`) — there is no lighter storage mechanism in the code today.
  The plan's "lighter audit line" recommendation assumed one; QA of this design found the assumption wrong, so
  the decision here is: **light in presentation, not in storage.** The history UI shows `character_tracking`
  rows as compact one-liners (who, when, what changed — not a content diff), and `mayFold`
  (`revisions.ts:84–90`) is extended to fold consecutive `character_tracking` rows into the newest (as
  consecutive `edit` rows fold today), so a dying character's ten ticks leave one row. They go through the same
  route and permission rule as sheet updates (C2.2), never a second write path.
- **Undo a level-up (C4.2):** the latest `level_up` revision is undone by writing a new revision whose sheet
  payload is the previous one (never a rewrite); it reuses the existing restore cause (`'restore'` with
  `restoredFrom` pointing at the `level_up` revision, the `page-history.ts` pattern). The facets are restored
  in the same transaction; the `level_up_log` entry is marked undone. Undo of an older (non-latest) level-up
  is refused with a message pointing at the newest.
- **Ownership transfer:** the sheet row carries no user ids, so account-deletion transfer
  (`services/users.ts`) needs no new code — the page, its facets and its sheet row stay together. The D14
  "owner" is the facet's `playerUserId` (the same permission family as the tracker: `canEdit`); campaign export
  strips `playerUserId`, so an imported campaign's characters are ownerless until reassigned and tracking
  permission degrades to GM-only — existing behaviour, noted so C2.3's tests cover it.
- **Live updates:** sheet and tracking writes publish a page-content event on the existing campaign stream.
  This is **new wiring, named as C2.2 scope**: `CampaignEventKind` gains a kind (e.g. `page-updated` with
  `pageId`, audience = the page's visible players plus GMs), published from the committed flush; the web client
  refetches the open page as it does for reveal events. Today's stream carries only
  `page-shared`/`block-revealed`/`resync`, and ordinary page edits do not reach other viewers at all — C0.5's
  D20 assumption depends on this new event kind, not on existing code.
- **Campaign export/import:** pages carry `facet` generically today; **the sheet table needs explicit code**
  in `services/campaign-transfer.ts` (export: the sheet row travels with its character page; import: remap and
  insert, preserving `sheet_version`, upgrading when needed). Export then import must give an identical sheet
  (C2.3's round-trip test).

## 6. Permissions and the player projection

- **Read:** anyone who can read the PC page, minus `gm_notes` for players (the projection removes it from every
  sheet response, and the sentinel test plants a marker in it on every new route — C2.2). The DM-only *content*
  rule of §4 applies to any rule text the sheet might embed; options payloads for players are built from
  player-visible sources only.
- **Create/build/level-up:** D9's answer decides (recommended: the GM, and a player for themselves, ≤ 3 per
  player per campaign with a GM off switch, cap enforced by the server — C2.1 adds the campaign setting only if
  D9 says players may create). The design here is agnostic: the route takes a permission check function decided
  by D9.
- **Play tracking (D14):** the character's owner (its player, or the GM) and the GM — the same permission family
  as the tracker's write-back, enforced by the server.
- **Rule strictness (D11 pending, recommended: block for players, GM override recorded and visible).** An
  illegal build is refused for a player with readable errors; a GM may save it with an override note that is
  recorded in `build.overrides`, shown on the sheet as a visible note, and written into the history entry.

## 7. PDF pipeline

- **Engine:** pdf-lib + `@pdf-lib/fontkit` (the C5.1 recommendation; MIT, no Apache-2.0 problem; the frozen
  PDF-writing surface sits behind a `PdfRenderer` seam so a dormancy problem in pdf-lib can be swapped without
  touching the layout). **Home: `apps/server/src/pdf/`** (server-only; the browser never renders PDFs).
- **Fonts:** OFL-only, embedded, **static weights** (the C5.1 hazard: variable fonts embed their default
  instance — Source Sans 3 static TTFs measured fine), with a coverage scan per render: characters the body
  font does not cover fall back to a second OFL font (Noto-family), and a final fallback that still renders
  readable text; the CJK tofu hazard is a must-fix carried by C0.6's fallback rules. Font notices go into
  `THIRD_PARTY_NOTICES.md`.
- **Layout:** the C0.6 point grid, A4 and US Letter; the attribution footer on every page
  ([character-sheet.md §7](../legal/character-sheet.md)).
- **Budgets:** valid, parser-checked PDF under 1 MB for a 40-feature character; render time limit (5 s, then
  abort and 503) so the loop stays free; per-user rate limit on the export route; 20 parallel renders must
  leave the loop free for 200 ms (the C5.3 test, I2.3 method). Deterministic bytes apart from the creation date.
- **Never on the MCP allowlist** (`mcp/api.ts` `ROUTES`): the PDF route is a file download, not a tool surface.

## 8. MCP surface (C6.1, stretch)

Only if scheduled after everything else: `get_character_sheet` and `level_up_character` as new tools over
exactly the two corresponding routes added to the allowlist — nothing more. The PDF route is excluded by
design (§7). The tools inherit the caller's permission (the MCP model: same permissions as the user).

## 9. Threats and mitigations

| Threat | Mitigation |
|---|---|
| DM-only data leaks through the sheet or PDF (projection gap on a new route) | The projection removes `gm_notes` and any DM-only option text; a sentinel in `gm_notes` on every new route joins `visibility.test.ts`; the crawl re-runs per release |
| Oversized fields (sheet JSON, tracking strings, crafted names) | Zod limits on every string and array (§2); route body limits; PDF renders through the same validated payload, so nothing unbounded reaches the renderer |
| Crafted names/characters in PDF text | pdf-lib writes text as text with the embedded fonts — no HTML, no evaluation; character coverage fallback (§7); the 200-char caps bound every printed string; names render as-is, no markup |
| Request flooding the renderer (loop starvation, memory) | Render time limit + per-user rate limit + the 20-parallel-renders loop check; the renderer is synchronous on purpose (determinism), so the limits are the safety net |
| Two homes for play state (sheet vs facet) | One home: the sheet table's tracking columns (§2). A consumer that needs conditions (party view, later) gets a **deliberately added** facet column plus a write-through — decided then, never a silent second path |
| The sheet drifts from the facets | Facet write-through in the same transaction (§2); C2.3 tests every consumer with a sheet-backed and a legacy character |
| Stale concurrent writes (two editors, tracker during level-up) | `revision` on the sheet row; a write with an old revision returns 409 with the current sheet; the facet write-through is transactional |

## 10. Open questions for the owner

None new beyond what C0.7 already carries (D8–D12; D14 decided). Two D-dependent notes:

- **D9** decides the create-permission function and whether the campaign setting + player cap columns exist in
  C2.1.
- **D11** decides whether the GM-override path exists in C1.3/C2.2 at all (recommended) — the design above
  assumes it.

The C0.1 QA round found one wording conflict inside the PRD (its §4 non-goal text vs the promoted N18/N19);
since C0.1 froze the rest of the PRD, the owner settles it at C0.7: scope the non-goal to the tiers the engine
does not enforce, or keep the contradiction for the PRD's next scheduled edit.
