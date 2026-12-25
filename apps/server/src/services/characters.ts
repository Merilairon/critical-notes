/**
 * The character service (task C2.2; docs/design/character-sheet.md sections 2, 3, 5, 6): create, read, build
 * update, level-up and options for character sheets. The rules engine (`@cn/fivetools` character package, C1.2/C1.3)
 * is pure — this service feeds it from the reference index like the other 5etools consumers, filtered through the
 * campaign's edition policy. The server is the authority: every write re-validates the build server-side, and only
 * the server's result is stored.
 *
 * D11 (warn only): a build that breaks a rule is NEVER refused — it saves with visible warnings that stay on the
 * sheet. Only technical problems (malformed input, unknown entity uids, out-of-range numbers) are refused, with a
 * readable list. There is no GM-override path.
 *
 * D9 (permissions, enforced here): the GM (and co-DM) may create characters for anyone; a player may create only
 * for themselves, at most `MAX_PLAYER_CHARACTERS` per campaign, and only while the campaign's
 * `players_can_create_characters` switch is on. A player edits, levels and tracks only their own character; the
 * character service projects `gmNotes` out of every player-facing response (the visibility sentinel field).
 */
import { and, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import {
  applyLevelUp,
  applyRest,
  classReprepareGate,
  classSpellList,
  getRuleset,
  RULESET_IDS,
  indexCharacterContent,
  isEntityVisible,
  listAvailable,
  listSubclasses,
  makeEditionContext,
  materializePreparedLists,
  mergeSpent,
  planLevelUp,
  readClass,
  readSpell,
  reprepareGate,
  restViewOf,
  selectableSpecies,
  stableStringify,
  validateBuild,
  validateSpent,
  type BuildError,
  type CampaignPolicy,
  type CharacterBuild,
  type CharacterContent,
  type CharacterSheet as EngineSheet,
  type ClassOptions,
  type DerivedSheet,
  type EditionContext,
  type LevelUpChoices,
  type LevelUpPlan,
  type ResolvedEntity,
  type RestView,
  type Ruleset,
  type RulesetId,
  type SourceInfo,
} from '@cn/fivetools';

/** The ruleset id of a stored campaign/sheet string; an unknown value falls back to the first ruleset. */
const rulesetIdOf = (value: string): RulesetId => ((RULESET_IDS as readonly string[]).includes(value) ? (value as RulesetId) : RULESET_IDS[0]!);
import { SHEET_VERSION, type CharacterSheetPayload, type RestSpent, type SheetCondition } from '@cn/shared';
import type { AppDb } from '../db';
import { characterFacets, characterSheets, campaignMembers, pageRevisions, pages, trackers } from '../db/schema';
import { audit } from '../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../lib/http';
import type { IndexDb } from '../reference/index-db';
import type { CampaignEventBus } from './event-bus';
import type { InventoryService } from './inventory';
import type { PageChange, PageService, SheetWrite } from './pages';
import type { RevisionCause, WriteContext } from './revisions';
import type { Viewer } from './visibility';
import { viewerOf, type VisibilityService } from './visibility';

/** D9: the per-player, per-campaign character cap, enforced by the server. */
export const MAX_PLAYER_CHARACTERS = 3;

/**
 * The marker a granted equipment entry carries when its uid does not resolve in the data (C0.4 §4): the item is
 * still granted, and the inventory row itself says what is wrong — never an exception, never a refused character.
 */
export const EQUIPMENT_UNRESOLVED_MARKER = 'Granted by the character builder; this item is not in the data';

/** The entity kinds the character readers consume (C1.2's `CharacterContent`) plus `condition` (the D14 vocabulary). */
const CONTENT_KINDS = [
  'class',
  'classFeature',
  'subclass',
  'subclassFeature',
  'optionalfeature',
  'feat',
  'spell',
  'item',
  'race',
  'background',
  'language',
  'skill',
  'itemMastery',
  'condition',
] as const;

/** One option of the builder: identifiers only, never rule text (the DM-only content rule of §4/§6). */
export interface CharacterOptionDto {
  uid: string;
  name: string;
  source: string;
  edition: string;
}

/** `GET .../options`: what the builder may offer this campaign (C1.2 readers over the enabled sources). */
export interface CharacterOptionsDto {
  ruleset: RulesetId;
  classes: CharacterOptionDto[];
  species: CharacterOptionDto[];
  backgrounds: CharacterOptionDto[];
  feats: CharacterOptionDto[];
  spells: CharacterOptionDto[];
  optionalFeatures: CharacterOptionDto[];
  /** The D14 condition vocabulary. */
  conditions: CharacterOptionDto[];
  /** Present when `?classUid=` was given: the subclasses that class offers. */
  subclasses?: CharacterOptionDto[];
  /** Present when `?classUid=` was given: the class's own spell list with levels (1.6.2, C7.2) — the same
   * policy-visible content view the level-up preview offers; names and numbers only (§4). */
  classSpells?: { uid: string; name: string; level: number }[];
}

/** The sheet as an API response. `gmNotes` is GM-only: the player projection removes it (§6). */
export interface CharacterSheetDto {
  pageId: string;
  /** The page revision this sheet row was written at; the stale-write check (409) compares the client's against it. */
  revision: number;
  ruleset: CharacterSheetPayload['ruleset'];
  sheetVersion: number;
  build: unknown;
  derived: unknown;
  levelUpLog: unknown;
  deathSaves: CharacterSheetPayload['deathSaves'];
  conditions: SheetCondition[];
  exhaustion: number;
  concentration: string;
  /** C3.4: the rest state as the sheet answers it — maxima derived from the build and the class data, spent from `restState`. */
  rest: RestView;
  /** Never present in a player's response. */
  gmNotes?: string;
}

type SheetRow = typeof characterSheets.$inferSelect;
type Campaign = { id: string; ruleset: string; playersCanCreateCharacters: boolean };

const payloadOf = (row: SheetRow): CharacterSheetPayload => ({
  ruleset: row.ruleset as CharacterSheetPayload['ruleset'],
  sheetVersion: row.sheetVersion,
  build: row.build as unknown as CharacterSheetPayload['build'],
  derived: row.derived as unknown as CharacterSheetPayload['derived'],
  levelUpLog: row.levelUpLog as unknown as CharacterSheetPayload['levelUpLog'],
  deathSaves: row.deathSaves as unknown as CharacterSheetPayload['deathSaves'],
  conditions: row.conditions as unknown as SheetCondition[],
  exhaustion: row.exhaustion,
  concentration: row.concentration,
  gmNotes: row.gmNotes,
  restState: row.restState as CharacterSheetPayload['restState'],
});

/** The engine's sheet (build + derived + level-up log) from a stored payload. */
const engineSheetOf = (payload: CharacterSheetPayload): EngineSheet => ({
  build: payload.build as unknown as CharacterBuild,
  derived: payload.derived as unknown as EngineSheet['derived'],
  levelUpLog: payload.levelUpLog as unknown as EngineSheet['levelUpLog'],
});

/** The facet write-through of a validated build (C0.4 §2): only the sheet-owned fields, never `hpCurrent` and friends. */
const facetWriteOf = (sheet: EngineSheet): SheetWrite['facets'] => {
  const build = sheet.build as unknown as CharacterBuild;
  const derived = sheet.derived;
  return {
    classes: (build.classes ?? []).map((c) => ({ classUid: c.classUid, subclassUid: c.subclassUid ?? null, level: c.level })),
    speciesUid: build.speciesUid ?? null,
    backgroundUid: build.backgroundUid ?? null,
    hpMax: derived.hpMax ?? null,
    ac: derived.ac ?? null,
    speed: derived.speed ?? null,
    abilities: derived.abilities as unknown as Record<string, number> | null,
    passivePerception: derived.passivePerception ?? null,
  };
};

/**
 * The facet write-through of a STORED sheet payload — the one mapping from `derived` to the `pc` facet fields, shared
 * by every sheet write (create, build edit, level-up and campaign import, C2.3), so the write-through can never drift
 * between paths. Pure; only the sheet-owned columns, so the tracker's `hpCurrent`, `hpTemp` and `inspiration` survive.
 */
export function sheetFacetWrite(payload: CharacterSheetPayload): SheetWrite['facets'] {
  return facetWriteOf(engineSheetOf(payload));
}

/** Technical problems (D11): a 400 with a readable list, never a throw and never a stored sheet. */
const buildErrors = (errors: readonly BuildError[]) =>
  badRequest('The character build cannot be saved', errors.map((e) => ({ code: e.code, field: e.field ?? null, message: e.message })));

export interface CreateCharacterInput {
  title?: string;
  parentId?: string | null;
  visibility?: 'all' | 'dm' | 'selected';
  icon?: string | null;
  tags?: string[];
  build: unknown;
  /** The player the character belongs to; a player can only pass their own id (the route enforces it). */
  playerUserId?: string | null;
  /** GM-only free text; refused when a player sends it (the route enforces that). */
  gmNotes?: string;
}

export interface SheetUpdateInput {
  revision: number;
  build?: unknown;
  gmNotes?: string;
  tracking?: {
    deathSaves?: { successes: number; failures: number };
    conditions?: SheetCondition[];
    exhaustion?: number;
    concentration?: string;
  };
  /** C3.4: partial rest spends — omitted fields keep their current values; each spend is validated against the derived maxima. */
  rest?: RestSpent;
}

export class CharacterService {
  constructor(
    private readonly db: AppDb,
    private readonly indexDb: IndexDb,
    private readonly deps: { pages: PageService; visibility: VisibilityService; bus: CampaignEventBus; inventory: InventoryService },
  ) {}

  /**
   * The page set a player may see, for projecting the 409 answer of a player-reachable write (F1.2: a stale sheet
   * write's pages.update 409 must not hand the player the unprojected page). Undefined for game masters.
   */
  private playerVisible(campaignId: string, viewer: Viewer): ReadonlySet<string> | undefined {
    return viewer.gm ? undefined : this.deps.visibility.visiblePageIds(campaignId, viewer);
  }

  // region Content (the index as the readers see it, through the campaign's policy)

  /** Raw per-kind entities and source registry of the index; rebuilt lazily after `invalidate()`. */
  private cache: { entities: ResolvedEntity[]; editions: Map<string, string>; sources: Map<string, SourceInfo> } | null = null;

  /** Called whenever the index changes (the same `reload` hook that refreshes the reference service's sources). */
  invalidate(): void {
    this.cache = null;
  }

  private load() {
    if (this.cache) return this.cache;
    const kinds = CONTENT_KINDS.map(() => '?').join(',');
    const rows = this.indexDb
      .prepare(`SELECT uid, kind, prop, identity, name, source, edition, data, raw, fluff, generated_from, file FROM entity WHERE deleted = 0 AND kind IN (${kinds})`)
      .all(...CONTENT_KINDS) as {
      uid: string;
      kind: string;
      prop: string;
      identity: string;
      name: string;
      source: string;
      edition: string;
      data: string;
      raw: string | null;
      fluff: string | null;
      generated_from: string | null;
      file: string | null;
    }[];
    const entities: ResolvedEntity[] = rows.map((r) => ({
      kind: r.kind as ResolvedEntity['kind'],
      prop: r.prop,
      identity: r.identity,
      uid: r.uid,
      name: r.name,
      source: r.source,
      data: JSON.parse(r.data) as never,
      raw: r.raw ? (JSON.parse(r.raw) as never) : null,
      file: r.file,
      generatedFrom: r.generated_from,
      fluff: r.fluff ? (JSON.parse(r.fluff) as never) : null,
    }));
    const editions = new Map(rows.map((r) => [r.uid, r.edition]));
    const sources = new Map<string, SourceInfo>(
      (this.indexDb.prepare('SELECT id, name, abbreviation, grp, published, kind, edition, edition_reason, legacy FROM source').all() as {
        id: string;
        name: string;
        abbreviation: string;
        grp: string | null;
        published: string | null;
        kind: string;
        edition: string;
        edition_reason: string;
        legacy: number;
      }[]).map((s) => [
        s.id,
        {
          id: s.id,
          name: s.name,
          abbreviation: s.abbreviation,
          group: s.grp,
          published: s.published,
          kind: s.kind as SourceInfo['kind'],
          edition: s.edition as SourceInfo['edition'],
          editionReason: s.edition_reason as SourceInfo['editionReason'],
          legacy: !!s.legacy,
        },
      ]),
    );
    this.cache = { entities, editions, sources };
    return this.cache;
  }

  /** The campaign's window over the character content: entities the policy allows (the same rule as the reference API). */
  private visibleEntities(policy: CampaignPolicy): ResolvedEntity[] {
    const { entities, editions, sources } = this.load();
    return entities.filter((e) => isEntityVisible({ source: e.source, edition: (editions.get(e.uid) ?? 'classic') as 'classic' | 'one' | 'any' }, policy, sources));
  }

  private contentFor(policy: CampaignPolicy): CharacterContent {
    return indexCharacterContent(this.visibleEntities(policy));
  }

  /** The character's own ruleset, recorded on the sheet and never rewritten by a campaign edition change (§2). */
  private rulesetOf(ruleset: string): Ruleset {
    return getRuleset(rulesetIdOf(ruleset));
  }

  // endregion

  // region Rows and DTOs

  private pcPage(campaignId: string, pageId: string) {
    const row = this.db
      .select({ id: pages.id, title: pages.title, type: pages.type, revision: pages.revision, deletedAt: pages.deletedAt, campaignId: pages.campaignId })
      .from(pages)
      .where(and(eq(pages.id, pageId), eq(pages.campaignId, campaignId), isNull(pages.deletedAt)))
      .get();
    if (!row) throw notFound('Page not found');
    if (row.type !== 'pc') throw badRequest('Only a character page has a sheet');
    return row;
  }

  private sheetRow(pageId: string): SheetRow | undefined {
    return this.db.select().from(characterSheets).where(eq(characterSheets.pageId, pageId)).get();
  }

  /** The player projection (§6): a player never receives `gmNotes`. */
  private dto(pageId: string, row: SheetRow | undefined, gm: boolean, policy: CampaignPolicy): CharacterSheetDto | null {
    if (!row) return null;
    const payload = payloadOf(row);
    const sheet: CharacterSheetDto = {
      pageId,
      revision: row.revision,
      ruleset: payload.ruleset,
      sheetVersion: payload.sheetVersion,
      build: payload.build,
      derived: payload.derived,
      levelUpLog: payload.levelUpLog,
      deathSaves: payload.deathSaves,
      conditions: payload.conditions,
      exhaustion: payload.exhaustion,
      concentration: payload.concentration,
      rest: this.restView(payload, policy),
      ...(gm ? { gmNotes: payload.gmNotes } : {}),
    };
    return sheet;
  }

  /**
   * The rest view of a stored payload (C3.4): the maxima derived on every read from the build and the class
   * data (through the campaign's policy, like every character read), the spent state from `restState`. A class
   * the data no longer has resolves to null and its resources are simply not tracked — an honest gap, never a
   * guess. The per-call cache keeps one `readClass` per class uid.
   */
  private restView(payload: CharacterSheetPayload, policy: CampaignPolicy): RestView {
    const ruleset = this.rulesetOf(payload.ruleset);
    const content = this.contentFor(policy);
    const cache = new Map<string, ClassOptions | null>();
    const resolveClass = (uid: string): ClassOptions | null => {
      if (!cache.has(uid)) {
        const entity = content.classes.find((e) => e.uid === uid) ?? null;
        cache.set(uid, entity ? readClass(entity, content, ruleset) : null);
      }
      return cache.get(uid) ?? null;
    };
    return restViewOf({
      build: payload.build as unknown as CharacterBuild,
      derived: payload.derived as unknown as Pick<DerivedSheet, 'slots' | 'pact' | 'abilities'>,
      spent: payload.restState,
      resolveClass,
      rules: ruleset.character,
    });
  }

  /**
   * The read (§3): the stored snapshot is returned as-is; the server recomputes from `build` and reports drift (the
   * 5etools data changed under the sheet) as a warning — it never rewrites the stored snapshot silently.
   */
  read(campaignId: string, viewer: Viewer, pageId: string, policy: CampaignPolicy): { sheet: CharacterSheetDto | null; drift: boolean } {
    this.pcPage(campaignId, pageId);
    const row = this.sheetRow(pageId);
    const sheet = this.dto(pageId, row, viewer.gm, policy);
    if (!row) return { sheet, drift: false };
    const payload = payloadOf(row);
    const ruleset = this.rulesetOf(payload.ruleset);
    const validation = validateBuild(payload.build as unknown as CharacterBuild, ruleset, this.contentFor(policy));
    const drift = JSON.stringify(validation.sheet.derived as unknown) !== JSON.stringify(payload.derived as unknown);
    if (drift) audit('character.sheet_drift', { campaignId, pageId });
    return { sheet, drift };
  }

  /**
   * The export read (task C5.3): the stored snapshot as the renderer's input, with the player projection
   * already applied through the same `dto` as the read (§6: `gmNotes` never reaches the renderer for a
   * player — one projection, no second path), plus the page's title for the download's file name. No
   * drift recompute: the renderer consumes the stored derived snapshot exactly as written (§3), so an
   * export costs one render, not a re-validation. A PC page without a sheet row (a legacy character) is
   * refused with the builder's own words — the web disables the button the same way (C0.5 §6.3).
   */
  exportSheet(campaignId: string, viewer: Viewer, pageId: string, policy: CampaignPolicy): { title: string; sheet: CharacterSheetPayload } {
    const page = this.pcPage(campaignId, pageId);
    const row = this.sheetRow(pageId);
    if (!row) throw badRequest('This character has no sheet yet; build this character first');
    const sheet = this.dto(pageId, row, viewer.gm, policy)!;
    return {
      title: page.title,
      sheet: {
        ruleset: sheet.ruleset,
        sheetVersion: sheet.sheetVersion,
        build: sheet.build as unknown as CharacterSheetPayload['build'],
        derived: sheet.derived as unknown as CharacterSheetPayload['derived'],
        levelUpLog: sheet.levelUpLog as unknown as CharacterSheetPayload['levelUpLog'],
        deathSaves: sheet.deathSaves,
        conditions: sheet.conditions,
        exhaustion: sheet.exhaustion,
        concentration: sheet.concentration,
        restState: payloadOf(row).restState,
        // Always empty: the PDF never carries GM notes, whoever exports (the renderer ignores the
        // field; hardening so the documented input contract holds for a GM export too).
        gmNotes: '',
      },
    };
  }

  // endregion

  // region Create (D9)

  /** Characters a player already has in this campaign (live pages assigned to them). */
  playerCharacterCount(campaignId: string, userId: string): number {
    const row = this.db
      .select({ n: sql<number>`count(*)` })
      .from(characterFacets)
      .innerJoin(pages, eq(pages.id, characterFacets.pageId))
      .where(and(eq(characterFacets.playerUserId, userId), eq(pages.campaignId, campaignId), isNull(pages.deletedAt)))
      .get();
    return row?.n ?? 0;
  }

  create(campaignId: string, viewer: Viewer, input: CreateCharacterInput, ctx: WriteContext, policy: CampaignPolicy, campaign: Campaign): { page: unknown; sheet: CharacterSheetDto } {
    const ruleset = this.rulesetOf(campaign.ruleset);
    const validation = validateBuild(input.build as unknown as CharacterBuild, ruleset, this.contentFor(policy));
    if (validation.errors.length) throw buildErrors(validation.errors);

    // D9: a player creates for themselves only, within the cap, while the switch is on; a GM may assign anyone (cap holds)
    const playerUserId = viewer.gm ? (input.playerUserId ?? null) : viewer.userId;
    if (!viewer.gm && !campaign.playersCanCreateCharacters) throw forbidden('The GM has turned character creation off for players');
    if (playerUserId && this.playerCharacterCount(campaignId, playerUserId) >= MAX_PLAYER_CHARACTERS) {
      throw forbidden(`A player can have at most ${MAX_PLAYER_CHARACTERS} characters in a campaign`);
    }

    const payload: CharacterSheetPayload = {
      ruleset: rulesetIdOf(campaign.ruleset),
      sheetVersion: SHEET_VERSION,
      build: validation.sheet.build as unknown as CharacterSheetPayload['build'],
      derived: validation.sheet.derived as unknown as CharacterSheetPayload['derived'],
      levelUpLog: [],
      deathSaves: { successes: 0, failures: 0 },
      conditions: [],
      exhaustion: 0,
      concentration: '',
      gmNotes: input.gmNotes ?? '',
      restState: {},
    };
    const title = input.title?.trim() || (validation.sheet.build as unknown as CharacterBuild).name?.trim() || 'New character';
    const page = this.deps.pages.create(
      campaignId,
      viewer.userId,
      {
        type: 'pc',
        title,
        parentId: input.parentId ?? null,
        visibility: input.visibility ?? 'all',
        tags: input.tags ?? [],
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        facet: { playerUserId },
        sheet: { payload, facets: facetWriteOf(validation.sheet) },
      },
      ctx,
    );
    // One source of equipment (C0.4 §4): the chosen starting equipment and gold go into the inventory
    this.grantEquipment(campaignId, page.id, validation.sheet.build as unknown as CharacterBuild);
    return { page, sheet: this.dto(page.id, this.sheetRow(page.id), viewer.gm, policy)! };
  }

  // endregion

  // region Starting equipment and gold (C0.4 §4: the inventory is the one source)

  /**
   * Grants the build's chosen starting equipment and gold into the character's inventory through the inventory
   * service — the same items/coins structure loot blocks write — so the sheet never keeps a second copy of what a
   * character owns (C2.3). The build's `equipment` list and `equipmentChoice.gold` ARE the choices; the builder
   * (C3.2) assembles them from the class lines/kits and the background. The sheet UI (C3.1) must render its
   * equipment and attacks section from the INVENTORY, never from `derived.equipment` — that list is the choices, a
   * view; the inventory is the one source, and deleting an item there is the only way to change equipment.
   *
   * The grant rule: an entry is granted only if the character does not already hold it (the inventory) AND the
   * previous build had not already recorded it. Consequences, by design: a build edit that REMOVES a choice never
   * deletes the item (the inventory is the source); re-adding a removed choice later grants nothing while the
   * character still holds the item; a count change on an existing key grants nothing; and a deletion in the
   * inventory is not resurrected by a re-save, because the choice was recorded in the previous build. Only gold
   * that is newly recorded (the delta over the previous build's `equipmentChoice.gold`) is granted; lowering the
   * recorded gold spends nothing — the purse is the source.
   *
   * Called at creation (no previous build: everything is granted), after a build edit and after a level-up. The
   * level-up engine (C1.3's `applyLevelUp`) never changes equipment: a level-up grants no gear, and a multiclass
   * entry deliberately grants no starting equipment either (C0.3 §10 "Not gained" — the wizard's honest list);
   * the grant call after a level-up is therefore a structural no-op today, kept so that any future level-up
   * that ever records equipment entries is granted exactly the new ones under this same rule.
   *
   * An entry whose uid does not resolve in the data (the index changed under the sheet between validation and the
   * grant; the validator refuses unknown uids, so the routes cannot reach this) is granted ANYWAY, with a marker in
   * the item's notes saying it is not in the data — a marker, never an exception, never a refused character.
   */
  grantEquipment(campaignId: string, pageId: string, build: CharacterBuild, previous?: CharacterBuild): void {
    const entries = Array.isArray(build.equipment) ? build.equipment : [];
    const gold = build.equipmentChoice?.gold;
    const oldGold = previous?.equipmentChoice?.gold ?? 0;
    if (!entries.length && !(typeof gold === 'number' && gold > oldGold)) return;
    const keyOf = (uid: string | undefined, name: string | undefined) => (uid ? `uid:${uid}` : `name:${(name ?? '').trim()}`);
    // The one source decides: what the character already holds is never granted again …
    const held = new Set(this.deps.inventory.get(campaignId).items.filter((i) => i.ownerPageId === pageId).map((i) => keyOf(i.itemUid ?? undefined, i.name)));
    // … and neither is a choice the previous build had already recorded (a deletion in the inventory must stick)
    const before = new Set((Array.isArray(previous?.equipment) ? previous.equipment : []).map((e) => keyOf(e.uid, e.name)));
    const known = new Set(this.load().entities.filter((e) => e.kind === 'item').map((e) => e.uid));
    this.db.transaction(() => {
      for (const entry of entries) {
        if (before.has(keyOf(entry.uid, entry.name)) || held.has(keyOf(entry.uid, entry.name))) continue;
        const unresolved = entry.uid != null && !known.has(entry.uid);
        if (unresolved) audit('character.equipment_unresolved', { campaignId, pageId, itemUid: entry.uid });
        this.deps.inventory.addItem(campaignId, {
          ownerPageId: pageId,
          itemUid: entry.uid ?? null,
          name: entry.name ?? '',
          quantity: Math.max(1, entry.count ?? 1),
          notes: unresolved ? EQUIPMENT_UNRESOLVED_MARKER : '',
        });
      }
      if (typeof gold === 'number' && gold > oldGold) this.deps.inventory.changeCoins(campaignId, { ownerPageId: pageId, change: { gp: gold - oldGold } });
    });
  }

  // endregion

  // region Update (build edits and D14 tracking, one route, one write path)

  /**
   * The build/sheet update (§5): re-validated server-side, then written as ONE `pages.update` transaction with the
   * facet write-through and a page-history revision. A tracking-only edit (the `tracking` body section) rides the
   * same route with the lighter `character_tracking` cause; it is never a second write path.
   */
  update(campaignId: string, viewer: Viewer, pageId: string, input: SheetUpdateInput, ctx: WriteContext, policy: CampaignPolicy, campaign: Campaign): CharacterSheetDto {
    const page = this.pcPage(campaignId, pageId);
    const row = this.sheetRow(pageId);
    // The stale check (§9): the revision the client edited against the sheet row's; the current sheet travels with the 409
    const expected = row ? row.revision : page.revision;
    if (input.revision !== expected) {
      throw conflict('This character was changed by someone else', { current: this.dto(pageId, row, viewer.gm, policy) });
    }

    let payload: CharacterSheetPayload | null = row ? payloadOf(row) : null;
    const previousBuild = row ? (payloadOf(row).build as unknown as CharacterBuild) : undefined;
    let cause: RevisionCause = 'character';
    if (input.build !== undefined) {
      const ruleset = this.rulesetOf(payload?.ruleset ?? campaign.ruleset);
      const validation = validateBuild(input.build as unknown as CharacterBuild, ruleset, this.contentFor(policy));
      if (validation.errors.length) throw buildErrors(validation.errors);
      payload = {
        ruleset: payload?.ruleset ?? rulesetIdOf(campaign.ruleset),
        sheetVersion: payload?.sheetVersion ?? SHEET_VERSION,
        build: validation.sheet.build as unknown as CharacterSheetPayload['build'],
        derived: validation.sheet.derived as unknown as CharacterSheetPayload['derived'],
        levelUpLog: payload?.levelUpLog ?? [],
        deathSaves: payload?.deathSaves ?? { successes: 0, failures: 0 },
        conditions: payload?.conditions ?? [],
        exhaustion: payload?.exhaustion ?? 0,
        concentration: payload?.concentration ?? '',
        gmNotes: payload?.gmNotes ?? '',
        restState: payload?.restState ?? {},
      };
    }
    if (input.tracking) {
      if (!payload) throw notFound('This character has no sheet yet');
      payload = {
        ...payload,
        ...(input.tracking.deathSaves !== undefined ? { deathSaves: input.tracking.deathSaves } : {}),
        ...(input.tracking.conditions !== undefined ? { conditions: this.validateConditions(input.tracking.conditions, payload.ruleset, policy) } : {}),
        ...(input.tracking.exhaustion !== undefined ? { exhaustion: this.validateExhaustion(input.tracking.exhaustion, payload.ruleset) } : {}),
        ...(input.tracking.concentration !== undefined ? { concentration: input.tracking.concentration } : {}),
      };
      if (input.build === undefined) cause = 'character_tracking';
    }
    if (input.rest !== undefined) {
      if (!payload) throw notFound('This character has no sheet yet');
      // C3.4: a spend is refused when it exceeds the derived maximum (an honest refusal, never a silent
      // clamp); a partial input keeps the omitted fields (mergeSpent). Validated against the payload as it
      // stands now — a build edit in the same request has already replaced it, so the maxima are the new ones.
      const problem = validateSpent(this.restView(payload, policy), input.rest);
      if (problem) throw badRequest(problem);
      payload = { ...payload, restState: mergeSpent(payload.restState, input.rest) as CharacterSheetPayload['restState'] };
      if (input.build === undefined && input.tracking === undefined) cause = 'character_tracking';
    }
    if (!payload) throw badRequest('Nothing to update: send a build, tracking fields, rest spends or GM notes');
    if (input.gmNotes !== undefined) payload = { ...payload, gmNotes: input.gmNotes };

    // TWO 409 payload shapes can leave a sheet write (C4.2's level-up reload UI must handle both; `levelUp` below shares them):
    // 1. the stale check above compares the client's `revision` against the SHEET row and answers
    //    `{ error, details: { current: <sheet DTO> } }` — `gmNotes` projected out for players;
    // 2. the `pages.update` below can still 409 when the PAGE row moved on between the read and the write
    //    (a body edit landed meanwhile), and answers `{ error, details: { current: <page DTO> } }` — the
    //    sheet is not in that body, so a client that needs it refetches `GET .../sheet`.
    this.deps.pages.update(
      campaignId,
      pageId,
      { revision: page.revision, sheet: { payload, facets: facetWriteOf(engineSheetOf(payload)) } },
      { ...ctx, cause },
      this.playerVisible(campaignId, viewer),
    );
    // One source of equipment: a build edit grants only what the previous build did not already carry
    // (an adopted legacy character — no row — gets its chosen starting equipment granted in full)
    if (input.build !== undefined) this.grantEquipment(campaignId, pageId, payload!.build as unknown as CharacterBuild, previousBuild);
    return this.dto(pageId, this.sheetRow(pageId), viewer.gm, policy)!;
  }

  /** D14: the condition list is validated against the campaign's condition entities (the fixed vocabulary), like facet validation. */
  private validateConditions(conditions: SheetCondition[], ruleset: string, policy: CampaignPolicy): SheetCondition[] {
    const known = new Set(this.visibleEntities(policy).filter((e) => e.kind === 'condition').map((e) => e.uid));
    for (const c of conditions) {
      if (!known.has(c.uid)) throw badRequest(`Unknown condition ${c.uid}`);
    }
    return conditions;
  }

  /** D14: the exhaustion level is capped by the ruleset's `exhaustionModel` (6 in 2014, 10 in 2024), never by the schema. */
  private validateExhaustion(level: number, ruleset: string): number {
    const cap = this.rulesetOf(ruleset).character.exhaustionCap;
    if (level > cap) throw badRequest(`Exhaustion only goes up to ${cap} in these rules`);
    return level;
  }

  // endregion

  // region Rest (C3.4: spends ride the sheet update above; the rest itself is one write path)

  /**
   * 1.6.3 (D41/OD3): the per-class re-prepare write shared by the standalone route and the long rest.
   * Each key of `preparedByClass` is that class's own WHOLESALE list; classes not sent keep their
   * stored lists (the applyLevelUp merge — no stored list is ever deleted unread, and a class is
   * cleared by sending its own empty list). A legacy flat list is materialised into the map first
   * through the shared engine helper (the migration read of validate.ts made explicit; a multiclass
   * materialisation rides its honest warning). The gate answers per SENT key from the FRESH
   * derivation (the 850c765 pattern): a key naming no prepared-casting class of the build, or a class
   * whose list does not re-prepare on a long rest, is a 400 invalid-field (a write-path violation,
   * like the level-up set gate); rule findings (over-count etc.) stay warn-only and ride (D11).
   */
  private perClassReprepare(
    current: CharacterBuild,
    preparedByClass: Record<string, string[]>,
    ruleset: Ruleset,
    policy: CampaignPolicy,
  ): { build: CharacterSheetPayload['build']; derived: CharacterSheetPayload['derived'] } {
    const content = this.contentFor(policy);
    // The prepared casters read from a derivation, tolerant of both stored spellcasting shapes (a
    // plain array before the align fix) — the same tolerance the web's castingRows has.
    const castersOf = (derived: unknown): { classUid: string; prepared: number | null; preparedChange: 'restLong' | 'level' | null }[] => {
      const sc = (derived as { spellcasting?: unknown } | null)?.spellcasting;
      const rows = (Array.isArray(sc) ? sc : ((sc as { classes?: unknown } | null)?.classes ?? [])) as {
        classUid?: unknown;
        prepared?: unknown;
        preparedChange?: unknown;
      }[];
      return (Array.isArray(rows) ? rows : [])
        .map((r) => ({
          classUid: typeof r?.classUid === 'string' ? r.classUid : '',
          prepared: typeof r?.prepared === 'number' ? r.prepared : null,
          preparedChange: (r?.preparedChange === 'restLong' || r?.preparedChange === 'level' ? r.preparedChange : null) as 'restLong' | 'level' | null,
        }))
        .filter((r) => r.classUid !== '' && r.prepared != null);
    };
    // The materialisation target comes from a FRESH derivation of the stored build (the counts and
    // timing do not depend on the chosen lists, so the fresh read answers the same rules question).
    const currentValidation = validateBuild(current, ruleset, content);
    if (currentValidation.errors.length) throw buildErrors(currentValidation.errors);
    const currentCasters = castersOf(currentValidation.sheet.derived);

    // Materialise the stored lists through the shared engine helper (the applyLevelUp pattern): the
    // stored map entries are kept, a legacy flat list is copied into the first prepared caster before
    // its key is cleared, and a flat list stored beside a map is never deleted unread.
    const spells = { ...(current.spells ?? {}) };
    const named = currentCasters.map((c) => ({ classUid: c.classUid, name: content.classes.find((x) => x.uid === c.classUid)?.name ?? c.classUid }));
    const { map, clearFlat, warning } = materializePreparedLists(spells, named);
    if (clearFlat) delete spells.prepared;
    // Each SENT key is that class's wholesale list; classes not sent keep their stored lists.
    for (const [k, v] of Object.entries(preparedByClass)) map[k] = [...new Set(v.filter((u): u is string => typeof u === 'string'))];
    spells.preparedByClass = map;

    const validation = validateBuild({ ...current, spells }, ruleset, content);
    if (validation.errors.length) throw buildErrors(validation.errors);
    // The gate reads the FRESHLY derived snapshot of the candidate. Only SENT keys are gated: an
    // unsent class's list did not change.
    const casters = new Map(castersOf(validation.sheet.derived).map((r) => [r.classUid, r] as const));
    for (const key of Object.keys(preparedByClass)) {
      const row = casters.get(key);
      if (!row) {
        throw badRequest('No such prepared-casting class on this character', [
          { code: 'invalid-field', field: `preparedByClass.${key}`, message: 'not a prepared-casting class of this build' },
        ]);
      }
      if (classReprepareGate(row.prepared, row.preparedChange) !== 'allowed') {
        const levelLocked = row.preparedChange === 'level';
        throw badRequest(levelLocked ? 'That class changes its prepared list only at level-up' : 'That class has no re-prepare timing in this ruleset', [
          {
            code: 'invalid-field',
            field: `preparedByClass.${key}`,
            message: levelLocked ? 'the list changes only at level-up for this class' : 'no re-prepare timing is declared for this class',
          },
        ]);
      }
    }
    // The multiclass materialisation warning rides the re-derived sheet (D11): the candidate stores a
    // map, so the validator no longer emits the read-side leg on its own.
    const derivedRaw = validation.sheet.derived as unknown as Record<string, unknown> & { warnings?: unknown };
    const riding = Array.isArray(derivedRaw.warnings) ? (derivedRaw.warnings as { code: string; message: string; field?: string }[]) : [];
    const extra =
      warning && !riding.some((w) => w.code === warning.code && w.message === warning.message && w.field === warning.field) ? [warning] : [];
    const derived = (extra.length ? { ...derivedRaw, warnings: [...riding, ...extra] } : derivedRaw) as unknown as CharacterSheetPayload['derived'];
    return {
      build: validation.sheet.build as unknown as CharacterSheetPayload['build'],
      derived,
    };
  }

  /**
   * 1.6.3 (D41/OD3): the standalone re-prepare — the MCP reprepare_character tool's write path. No
   * rest is taken: the wholesale per-class lists ride ONE `pages.update` transaction with the
   * `character` cause (a build write, like the sheet edit), the stale check is the sheet row's
   * revision, and the per-class gate answers from the fresh derivation (perClassReprepare).
   */
  reprepare(
    campaignId: string,
    viewer: Viewer,
    pageId: string,
    input: { revision: number; preparedByClass: Record<string, string[]>; prepared?: string[] },
    ctx: WriteContext,
    policy: CampaignPolicy,
  ): CharacterSheetDto {
    const page = this.pcPage(campaignId, pageId);
    const row = this.requireSheet(campaignId, pageId);
    if (input.revision !== row.revision) throw conflict('This character was changed by someone else', { current: this.dto(pageId, row, viewer.gm, policy) });
    if (input.prepared !== undefined) {
      // Both shapes at once (the flat key rides beside the map): refused exactly as the rest route
      // refuses it — an honest refusal, never a silent strip of the flat key.
      throw badRequest('Send either the legacy flat prepared list or the per-class lists, not both', [
        { code: 'invalid-field', field: 'preparedByClass', message: 'ambiguous prepared input' },
      ]);
    }
    if (!Object.keys(input.preparedByClass).length) {
      throw badRequest('No prepared lists sent', [{ code: 'invalid-field', field: 'preparedByClass', message: 'empty' }]);
    }
    const payload = payloadOf(row);
    const ruleset = this.rulesetOf(payload.ruleset);
    const answered = this.perClassReprepare(payload.build as unknown as CharacterBuild, input.preparedByClass, ruleset, policy);
    const nextPayload: CharacterSheetPayload = { ...payload, build: answered.build, derived: answered.derived };
    this.deps.pages.update(
      campaignId,
      pageId,
      { revision: page.revision, sheet: { payload: nextPayload, facets: facetWriteOf(engineSheetOf(nextPayload)) } },
      { ...ctx, cause: 'character' },
      this.playerVisible(campaignId, viewer),
    );
    return this.dto(pageId, this.sheetRow(pageId), viewer.gm, policy)!;
  }

  /**
   * A short or long rest (C3.4): the recovery the ruleset declares is applied to the spent state and written
   * as ONE `pages.update` transaction with the lighter `character_tracking` cause (D24: rests and spends take
   * the D14 tracking line, not history revisions of their own). The maxima are derived on every read, never
   * stored, so a rest cannot drift from the rules data; a rest that spends nothing recovers nothing and is
   * still recorded. The stale check is the sheet row's revision, like every sheet write.
   *
   * 1.6.2 (D37/D38): a LONG rest may carry an optional wholesale `prepared` list — the re-prepare rides the
   * same transaction as the recovery, through the engine's one shared gate: `refused` (no prepared-casting
   * class re-prepares on a long rest) and short rests are 400s; `warned` (mixed timing, D38) proceeds and
   * the standing warning rides the re-derived sheet (D11); `allowed` replaces the list wholesale. The build
   * re-validates on every write, so an over-count list saves with its warning, exactly like a build edit.
   * 1.6.3 (D41): the rest may instead carry `preparedByClass` — wholesale per-class lists under the
   * per-class gate (perClassReprepare); classes not sent keep their stored lists. The legacy flat
   * list is refused for a build that already stores per-class lists (the flat write would be ignored
   * — an honest 400, not a silent no-op).
   * 1.6.3 (D45): a long rest may also carry a wholesale `cantrips` list — the surveyed long-rest
   * cantrip replacement (the Wizard's Cantrip Formulas), gated on the class-data marker through the
   * campaign's policy; the D46 optional-feature warning rides the re-derived snapshot.
   */
  rest(
    campaignId: string,
    viewer: Viewer,
    pageId: string,
    input: { revision: number; type: 'short' | 'long'; prepared?: string[]; preparedByClass?: Record<string, string[]>; cantrips?: string[] },
    ctx: WriteContext,
    policy: CampaignPolicy,
  ): { sheet: CharacterSheetDto; reprepare: 'none' | 'allowed' | 'warned' } {
    const page = this.pcPage(campaignId, pageId);
    const row = this.requireSheet(campaignId, pageId);
    if (input.revision !== row.revision) throw conflict('This character was changed by someone else', { current: this.dto(pageId, row, viewer.gm, policy) });

    const payload = payloadOf(row);
    const ruleset = this.rulesetOf(payload.ruleset);
    let reprepare: 'none' | 'allowed' | 'warned' = 'none';
    let build = payload.build;
    let derived = payload.derived;
    if (input.preparedByClass != null && Object.keys(input.preparedByClass).length === 0) {
      throw badRequest('No prepared lists sent', [{ code: 'invalid-field', field: 'preparedByClass', message: 'empty' }]);
    }
    const hasMapInput = input.preparedByClass != null;
    // Review round (C8.5): a combined write (prepared lists + cantrips in one rest) is refused
    // honestly — the two legs would inject their findings into one derived snapshot and the second
    // leg's fresh validation cannot re-emit the first leg's write-injected warnings (e.g. the
    // materialisation's spell-prepared-legacy-map), so merging them would either drop or re-emit
    // stale findings. The web never sends both (two separate flows); two sequential rests express
    // the intent without ambiguity — the same precedent as the flat-vs-map refusal below.
    if (input.cantrips != null && (input.prepared !== undefined || hasMapInput)) {
      throw badRequest('Send either the prepared lists or the cantrips list with this rest, not both', [
        { code: 'invalid-field', field: 'cantrips', message: 'ambiguous combined rest write — send the prepared lists or the cantrips list, not both' },
      ]);
    }
    if (input.prepared !== undefined || hasMapInput) {
      if (input.type !== 'long') {
        throw badRequest('A short rest never changes spell lists; re-prepare on a long rest', [
          { code: 'invalid-field', field: 'prepared', message: 'prepared is only accepted with a long rest' },
        ]);
      }
      if (input.prepared !== undefined && hasMapInput) {
        throw badRequest('Send either the legacy flat prepared list or the per-class lists, not both', [
          { code: 'invalid-field', field: 'preparedByClass', message: 'ambiguous prepared input' },
        ]);
      }
      const current = payload.build as unknown as CharacterBuild;
      if (hasMapInput) {
        // 1.6.3 (D41): per-class wholesale lists — each key is that class's own list, gated per class.
        const answered = this.perClassReprepare(current, input.preparedByClass!, ruleset, policy);
        reprepare = 'allowed';
        build = answered.build;
        derived = answered.derived;
      } else {
        // Legacy flat list (1.6.2, D37): refused for a build that already stores per-class lists —
        // the flat write would be ignored (the map wins), so the refusal is honest, not a silent no-op.
        const storedMap = (current.spells as { preparedByClass?: unknown } | undefined)?.preparedByClass;
        if (storedMap != null && typeof storedMap === 'object' && !Array.isArray(storedMap) && Object.keys(storedMap).length > 0) {
          throw badRequest('This character keeps per-class prepared lists; send preparedByClass', [
            { code: 'invalid-field', field: 'prepared', message: 'per-class lists required for this character' },
          ]);
        }
        const validation = validateBuild({ ...current, spells: { ...current.spells, prepared: input.prepared } }, ruleset, this.contentFor(policy));
        if (validation.errors.length) throw buildErrors(validation.errors);
        // The gate reads the FRESHLY derived snapshot, never the stored one: legacy sheets carry older
        // spellcasting snapshot shapes (a plain array before the align fix) whose rows can predate
        // preparedChange, and the web tolerates both shapes when it offers the re-prepare — the server must
        // answer the same rules question from the current derivation (the counts and timing do not depend on
        // the chosen prepared list, so the new build's validation carries the same gate input).
        const classes = (validation.sheet.derived as unknown as DerivedSheet).spellcasting?.classes ?? [];
        const gate = reprepareGate(classes.map((c) => ({ prepared: c.prepared, preparedChange: c.preparedChange })));
        if (gate === 'refused') {
          throw badRequest('No prepared-casting class of this character re-prepares on a long rest', [
            { code: 'invalid-field', field: 'prepared', message: 'the prepared list changes only at level-up for this character' },
          ]);
        }
        reprepare = gate;
        build = validation.sheet.build as unknown as CharacterSheetPayload['build'];
        derived = validation.sheet.derived as unknown as CharacterSheetPayload['derived'];
      }
    }

    // 1.6.3 (D45): a long rest may carry a wholesale cantrips list — the surveyed long-rest cantrip
    // replacement (the Wizard's Cantrip Formulas). The gate reads the class data through the campaign's
    // policy like every character read: the ruleset models the rule, and a build class carries the
    // surveyed feature at a sufficient level. A short rest or a character without the feature is an
    // honest 400, never a silent no-op.
    if (input.cantrips != null) {
      if (input.type !== 'long') {
        throw badRequest('A short rest never changes spell lists; replace a cantrip on a long rest', [
          { code: 'invalid-field', field: 'cantrips', message: 'cantrips are only accepted with a long rest' },
        ]);
      }
      const content = this.contentFor(policy);
      const current = build as unknown as CharacterBuild;
      const entries = Array.isArray(current.classes) ? current.classes : [];
      let featureName: string | null = null;
      let optional = false;
      for (const entry of entries) {
        const entity = content.classes.find((e) => e.uid === entry.classUid);
        if (!entity) continue;
        const swap = readClass(entity, content, ruleset).cantripSwap;
        const level = typeof entry.level === 'number' ? entry.level : 0;
        if (swap != null && swap.trigger === 'longRest' && level >= swap.featureLevel) {
          featureName = swap.featureName;
          optional = swap.optional;
          break;
        }
      }
      if (!ruleset.character.cantripSwapAtLevel || featureName == null) {
        throw badRequest('No class of this character replaces a cantrip at a long rest', [
          { code: 'invalid-field', field: 'cantrips', message: 'no long-rest cantrip replacement for this character' },
        ]);
      }
      const validation = validateBuild(
        { ...current, spells: { ...current.spells, cantrips: [...new Set(input.cantrips.filter((u): u is string => typeof u === 'string'))] } },
        ruleset,
        content,
      );
      if (validation.errors.length) throw buildErrors(validation.errors);
      // D46: the optional feature's taken-state is unrecorded — the honest warning rides the re-derived
      // snapshot like every apply-time finding (D11). Skipped where the marker is not an optional
      // add-on (marker.optional — the Artificer's core Spellcasting owes no such warning).
      const rideWarnings = [
        ...validation.warnings,
        ...(optional
          ? [
              {
                code: 'spell-cantrip-swap-optional',
                message: `${featureName} is a TCE optional feature and the build records no taken-state; the swap was applied on the offer's honesty`,
                field: 'spells.cantrips',
              },
            ]
          : []),
      ];
      build = validation.sheet.build as unknown as CharacterSheetPayload['build'];
      derived = { ...validation.sheet.derived, warnings: rideWarnings } as unknown as CharacterSheetPayload['derived'];
    }

    const next = applyRest(this.restView({ ...payload, build, derived }, policy), input.type, ruleset.character);
    const nextPayload: CharacterSheetPayload = { ...payload, build, derived, restState: next as CharacterSheetPayload['restState'] };
    this.deps.pages.update(
      campaignId,
      pageId,
      { revision: page.revision, sheet: { payload: nextPayload, facets: facetWriteOf(engineSheetOf(nextPayload)) } },
      { ...ctx, cause: 'character_tracking' },
      this.playerVisible(campaignId, viewer),
    );
    return { sheet: this.dto(pageId, this.sheetRow(pageId), viewer.gm, policy)!, reprepare };
  }

  // endregion

  // region Level-up (§5/§12)

  /** The plan for the next level of `classUid` (rate-limited by the route); technical problems are a 400 with the list. */
  preview(campaignId: string, pageId: string, classUid: string, policy: CampaignPolicy): LevelUpPlan {
    const row = this.requireSheet(campaignId, pageId);
    const payload = payloadOf(row);
    const plan = planLevelUp(engineSheetOf(payload), classUid, this.contentFor(policy), this.rulesetOf(payload.ruleset));
    if (plan.errors.length) throw buildErrors(plan.errors);
    return plan;
  }

  /**
   * Applies one level-up: `applyLevelUp` re-derives through the same validator, the log gains its entry (stamped with
   * the revision it produced), and the write is one transaction: sheet row, facet write-through (preserving
   * `hpCurrent`), `level_up` revision.
   */
  levelUp(campaignId: string, viewer: Viewer, pageId: string, input: { revision: number; choices: LevelUpChoices }, ctx: WriteContext, policy: CampaignPolicy): CharacterSheetDto {
    const page = this.pcPage(campaignId, pageId);
    const row = this.requireSheet(campaignId, pageId);
    if (input.revision !== row.revision) throw conflict('This character was changed by someone else', { current: this.dto(pageId, row, viewer.gm, policy) });

    const payload = payloadOf(row);
    const result = applyLevelUp(engineSheetOf(payload), input.choices, this.contentFor(policy), this.rulesetOf(payload.ruleset));
    if (result.errors.length) throw buildErrors(result.errors);

    const newRevision = page.revision + 1;
    const log = result.sheet.levelUpLog as unknown[];
    const levelUpLog = [...log.slice(0, -1), { ...(log.at(-1) as object), revision: newRevision }];
    const next: CharacterSheetPayload = {
      ...payload,
      build: result.sheet.build as unknown as CharacterSheetPayload['build'],
      derived: result.sheet.derived as unknown as CharacterSheetPayload['derived'],
      levelUpLog: levelUpLog as CharacterSheetPayload['levelUpLog'],
    };
    this.deps.pages.update(campaignId, pageId, { revision: page.revision, sheet: { payload: next, facets: facetWriteOf(result.sheet) } }, { ...ctx, cause: 'level_up' }, this.playerVisible(campaignId, viewer));
    // One source of equipment: a level-up whose merged build gained equipment entries or gold (a new class's
    // starting kit/lines) grants exactly those; an unchanged equipment list grants nothing
    this.grantEquipment(campaignId, pageId, result.sheet.build as unknown as CharacterBuild, payload.build as unknown as CharacterBuild);
    return this.dto(pageId, this.sheetRow(pageId), viewer.gm, policy)!;
  }

  /**
   * Undoes the LATEST level-up (C4.2): build, derived numbers and the level-up log return to the state the
   * history stored just before that level-up, and the facet write-through follows — one `pages.update`
   * transaction with a `character_undo` cause, a new history revision, never a rewrite. Play state is NOT
   * rewound: death saves, conditions, exhaustion, concentration, GM notes and the rest state (C3.4) stay as
   * they are now (the
   * level-up never touched them, and a tick made after it must survive the undo); `hpCurrent` is the
   * tracker's and is never written here either. Equipment is untouched too — a level-up grants none
   * (see `grantEquipment`), so there is nothing to take back.
   *
   * Refusals, each with a readable message: no level-up logged; the asked-for level-up is not the latest;
   * the sheet was edited after that level-up (build/derived/log compared against what the `level_up`
   * revision stored — a body edit or a tracking tick does NOT refuse, they leave those untouched); the
   * client's revision is stale (409 with the current sheet, the same shape `levelUp` answers).
   */
  undoLevelUp(campaignId: string, viewer: Viewer, pageId: string, input: { revision: number; levelUpRevision: number }, ctx: WriteContext, policy: CampaignPolicy): CharacterSheetDto {
    const page = this.pcPage(campaignId, pageId);
    const row = this.requireSheet(campaignId, pageId);
    if (input.revision !== row.revision) throw conflict('This character was changed by someone else', { current: this.dto(pageId, row, viewer.gm, policy) });

    const payload = payloadOf(row);
    const log = (payload.levelUpLog ?? []) as { revision?: unknown }[];
    const latest = log.at(-1);
    if (!latest || typeof latest.revision !== 'number') throw badRequest('This character has no level-up to undo');
    if (input.levelUpRevision !== latest.revision) throw badRequest('Only the latest level-up can be undone; a newer level-up came after this one');

    // The sheet must still be exactly what that level-up produced. Tracking fields and GM notes are
    // deliberately not compared: they may have changed since, and the undo keeps them (see above).
    // stableStringify, so a rebuilt payload with a different key order is not a false "edited after".
    const atLevelUp = this.revisionSheet(campaignId, pageId, latest.revision);
    const sheetTerms = (p: CharacterSheetPayload) => stableStringify({ build: p.build, derived: p.derived, levelUpLog: p.levelUpLog });
    if (!atLevelUp) throw badRequest('The state this level-up produced is not in the history; nothing was undone');
    if (sheetTerms(atLevelUp) !== sheetTerms(payload))
      throw badRequest('The sheet was edited after this level-up; only an untouched latest level-up can be undone');

    const before = this.revisionSheetBefore(campaignId, pageId, latest.revision);
    if (!before) throw badRequest('The state before this level-up is not in the history; nothing was undone');

    const restored: CharacterSheetPayload = { ...payload, build: before.build, derived: before.derived, levelUpLog: before.levelUpLog };
    this.deps.pages.update(campaignId, pageId, { revision: page.revision, sheet: { payload: restored, facets: facetWriteOf(engineSheetOf(restored)) } }, { ...ctx, cause: 'character_undo' }, this.playerVisible(campaignId, viewer));
    return this.dto(pageId, this.sheetRow(pageId), viewer.gm, policy)!;
  }

  /** The sheet payload a page revision stored, or null when that revision carries none. */
  private revisionSheet(campaignId: string, pageId: string, revision: number): CharacterSheetPayload | null {
    const r = this.db
      .select({ sheet: pageRevisions.sheetPayload })
      .from(pageRevisions)
      .where(and(eq(pageRevisions.campaignId, campaignId), eq(pageRevisions.pageId, pageId), eq(pageRevisions.revision, revision)))
      .get();
    return (r?.sheet as CharacterSheetPayload | null | undefined) ?? null;
  }

  /** The most recent sheet payload stored BEFORE `revision` (revisions are not necessarily contiguous). */
  private revisionSheetBefore(campaignId: string, pageId: string, revision: number): CharacterSheetPayload | null {
    const r = this.db
      .select({ sheet: pageRevisions.sheetPayload })
      .from(pageRevisions)
      .where(and(eq(pageRevisions.campaignId, campaignId), eq(pageRevisions.pageId, pageId), lt(pageRevisions.revision, revision), isNotNull(pageRevisions.sheetPayload)))
      .orderBy(desc(pageRevisions.revision))
      .limit(1)
      .get();
    return (r?.sheet as CharacterSheetPayload | null | undefined) ?? null;
  }

  /**
   * Whether the character is a combatant of a running (active) initiative tracker — C4.2's level-up warning.
   * A tracker is active from creation, so a drafted-but-never-run combat still counts (warn-only, D11); the
   * flag is read when the plan loads, so a combat that ends mid-wizard clears on the next open.
   */
  inRunningCombat(campaignId: string, pageId: string): boolean {
    const rows = this.db
      .select({ state: trackers.state })
      .from(trackers)
      .where(and(eq(trackers.campaignId, campaignId), eq(trackers.status, 'active')))
      .all();
    return rows.some((r) => {
      const state = r.state as { combatants?: { kind?: unknown; ref?: unknown }[] };
      return (state.combatants ?? []).some((c) => c.kind === 'pc' && c.ref === pageId);
    });
  }

  private requireSheet(campaignId: string, pageId: string): SheetRow {
    this.pcPage(campaignId, pageId);
    const row = this.sheetRow(pageId);
    if (!row) throw notFound('This character has no sheet yet');
    return row;
  }

  // endregion

  // region Options (what the builder may offer; names and sources only, never rule text)

  options(policy: CampaignPolicy, classUid: string | null): CharacterOptionsDto {
    const entities = this.visibleEntities(policy);
    const sources = this.load().sources;
    const ctx: EditionContext = makeEditionContext(entities, sources, policy);
    const content = indexCharacterContent(entities);
    const list = (of: readonly ResolvedEntity[]): CharacterOptionDto[] => {
      const seen = new Set<string>();
      const out: CharacterOptionDto[] = [];
      for (const e of listAvailable(of, ctx)) {
        if (seen.has(e.uid)) continue;
        seen.add(e.uid);
        out.push({ uid: e.uid, name: e.name, source: e.source, edition: String(ctx.editions.get(e.uid) ?? 'classic') });
      }
      return out;
    };
    const classEntity = classUid ? content.classes.find((c) => c.uid === classUid) : null;
    return {
      ruleset: policy.ruleset,
      classes: list(content.classes),
      species: list(selectableSpecies(content)),
      backgrounds: list(content.backgrounds),
      feats: list(content.feats),
      spells: list(content.spells),
      optionalFeatures: list(content.optionalFeatures),
      conditions: list(entities.filter((e) => e.kind === 'condition')),
      ...(classEntity
        ? {
            subclasses: list(listSubclasses(classEntity, content, ctx)),
            // 1.6.2 (C7.2): the class's own spells with their levels — the same mapping the level-up
            // preview builds (classSpellList over the policy-visible content), names and numbers only.
            classSpells: classSpellList(classEntity.name, classEntity.source, content).map((spell) => ({
              uid: spell.uid,
              name: spell.name,
              level: readSpell(spell).level ?? 0,
            })),
          }
        : {}),
    };
  }

  // endregion

  // region The committed flush: `page-updated` events (§5)

  /**
   * Entry point for the `PageService.onCommitted` chain: every committed flush whose sheet changed publishes a
   * `page-updated` pointer (audience: the page's visible players; GMs receive it through the event's `gm` flag) so
   * the web client refetches the open page. Runs only after the outermost transaction committed.
   */
  handleCommitted(changes: PageChange[]): void {
    // Several writes to one page in one flush are one event: the first `before`, the last `after`
    const merged = new Map<string, PageChange>();
    for (const c of changes) {
      const prev = merged.get(c.pageId);
      merged.set(c.pageId, prev ? { ...c, before: prev.before } : c);
    }
    for (const change of merged.values()) {
      const before = change.before?.sheet ?? null;
      const after = change.after.sheet ?? null;
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      this.publishPageUpdated(change.campaignId, change.pageId);
    }
  }

  private publishPageUpdated(campaignId: string, pageId: string) {
    const players = this.db
      .select({ userId: campaignMembers.userId })
      .from(campaignMembers)
      .where(eq(campaignMembers.campaignId, campaignId))
      .all()
      .map((m) => m.userId);
    const audience = new Set(players.filter((userId) => this.deps.visibility.canSee(campaignId, viewerOf(userId, 'player'), pageId)));
    if (!audience.size) return;
    this.deps.bus.publish(campaignId, { kind: 'page-updated', pageId, audience, gm: true });
  }

  // endregion
}
