import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { docLinks, MAX_BLOCK_DEPTH, mergePlayerEdit, projectDoc, queryFilterSchema, runQuery, sanitizeDoc, type BlockDocument, type BlockNode, type ProjectContext, type QueryablePage, type QueryFilterInput } from '@cn/blocks';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { generateKeyBetween } from 'fractional-indexing';
import {
  facetTypeFor,
  FACET_DM_ONLY_FIELDS,
  projectFacetForPlayers,
  FACET_FIELDS,
  FACET_SCHEMAS,
  type BlockDoc,
  type CharacterSheetPayload,
  type CreatePageInput,
  type FacetType,
  type MovePageInput,
  type PageDto,
  type PageSummaryDto,
  type PageType,
  type PageVisibility,
  type TrashEntryDto,
  type UpdatePageInput,
  type BacklinkDto,
  type QueryRowDto,
} from '@cn/shared';
import type { AppDb } from '../db';
import {
  characterFacets,
  characterSheets,
  factionFacets,
  itemFacets,
  locationFacets,
  npcFacets,
  pageLinks,
  pages,
  pagePropertyValues,
  pageTags,
  pageViewers,
  questFacets,
  sessionFacets,
} from '../db/schema';
import { badRequest, conflict, notFound } from '../lib/http';
import { newId } from '../lib/ids';
import type { PageIndexer } from './page-index';
import type { PropertyService } from './properties';
import { DEFAULT_HISTORY_COALESCE_MINUTES, recordRevision, snapshotHash, type HistorySettings, type PageSnapshot, type PreState, type WriteContext } from './revisions';
import type { Viewer } from './visibility';

/** Short random id for blocks inside documents. */
export const newBlockId = () => `b${randomBytes(6).toString('base64url')}`;

type FacetTable = SQLiteTable & { pageId: typeof npcFacets.pageId };

export const FACET_TABLES: Record<FacetType, FacetTable> = {
  npc: npcFacets,
  location: locationFacets,
  session: sessionFacets,
  quest: questFacets,
  faction: factionFacets,
  pc: characterFacets,
  item: itemFacets,
} as unknown as Record<FacetType, FacetTable>;

export const EMPTY_DOC: BlockDoc = { type: 'doc', schemaVersion: 1, content: [{ type: 'paragraph' }] };

/**
 * 1.6.3 (D44): thrown inside `update()`'s transaction when the PATCH is content-identical, rolling the
 * whole write back — no revision bump, no history row. Caught in `update()` itself; never leaves it.
 */
class IdenticalPatch extends Error {}

/** Set equality for the tag/viewer lists a PATCH carries (the write dedupes through `new Set`). */
const sameStringSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));

type PageRow = typeof pages.$inferSelect;

/** What decides who sees a page, as stored (the sanitized body, not the request body). */
export interface PageState {
  visibility: PageVisibility;
  viewers: string[];
  deletedAt: number | null;
  body: BlockDoc | null;
  /** The character sheet payload at this state, or null when the page has no sheet (C0.4 §3). */
  sheet: unknown | null;
  /** The title, so a title-only edit still queues a change (N2.4: every committed page write emits). */
  title: string;
}
/** A committed page write, delivered to `PageService.onCommitted` (the reveal detector). `before` is null for a new page. */
export interface PageChange {
  campaignId: string;
  pageId: string;
  before: PageState | null;
  after: PageState;
}

/**
 * The character sheet a `create`/`update` writes inside its own transaction (C0.4 §3): the payload (validated by the
 * character service — `pages` never interprets sheet content) plus the facet fields the sheet owns. The facet
 * write-through touches only the sheet-owned columns, so the tracker's `hpCurrent`, `hpTemp` and `inspiration` survive
 * every sheet write; `hpCurrent` and friends are never written here.
 */
export interface SheetWrite {
  payload: CharacterSheetPayload;
  facets: {
    classes: { classUid: string; subclassUid: string | null; level: number }[];
    speciesUid: string | null;
    backgroundUid: string | null;
    hpMax: number | null;
    ac: number | null;
    speed: number | null;
    abilities: Record<string, number> | null;
    passivePerception: number | null;
  };
}

export function toSummary(p: Pick<PageRow, 'id' | 'parentId' | 'sortKey' | 'type' | 'title' | 'icon' | 'visibility' | 'updatedAt'>): PageSummaryDto {
  return {
    id: p.id,
    parentId: p.parentId,
    sortKey: p.sortKey,
    type: p.type as PageType,
    title: p.title,
    icon: p.icon,
    visibility: p.visibility as PageVisibility,
    updatedAt: p.updatedAt,
  };
}

/** Anything that can run the page reads: the database or a transaction on it. */
type Reader = Pick<AppDb, 'select'>;

/** Pages removed per purge transaction, and history rows per delete transaction. */
const PURGE_PAGES_PER_TX = 100;
const REVISION_DELETE_BATCH = 1000;

/** In-memory bound for the import / instantiation fold map. */
const MAX_OPERATIONS = 20_000;
const MAX_PLAYER_BLOCK_TEXT = 100_000;

export class PageService {
  /** page id -> operation id of the call that created it (design 4.6); never stored, bounded. */
  private readonly operations = new Map<string, string>();

  constructor(
    private readonly db: AppDb,
    private readonly properties: PropertyService,
    private readonly indexer: PageIndexer,
    private readonly history: HistorySettings = { coalesceMinutes: DEFAULT_HISTORY_COALESCE_MINUTES },
  ) {}

  // region Commit hook (docs/design/reveal.md 2.2)

  /** Set by `createServices`: called with the changes of one flush, only after the outermost transaction committed. */
  onCommitted?: (changes: PageChange[]) => void;
  private batchDepth = 0;
  private queue: PageChange[] = [];

  /**
   * Runs `fn` and delivers the changes of every page write made meanwhile in ONE flush after it returns. A caller that wraps page
   * writes in its own `db.transaction` must call `batch` AROUND the transaction. If `fn` throws, nothing is delivered.
   */
  batch<T>(fn: () => T): T {
    this.batchDepth++;
    let ok = false;
    try {
      const result = fn();
      ok = true;
      return result;
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0) {
        if (ok) this.flushCommitted();
        else this.queue = [];
      }
    }
  }

  /** Delivers the queued changes (a no-op inside a batch). */
  flushCommitted(): void {
    if (this.batchDepth > 0 || !this.queue.length) return;
    if (this.db.$client.inTransaction) throw new Error('pages.batch() must wrap the transaction, not run inside it');
    const changes = this.queue;
    this.queue = [];
    try {
      this.onCommitted?.(changes);
    } catch (e) {
      console.error('Page commit hook failed', e);
    }
  }

  private viewerIds(pageId: string): string[] {
    return this.db.select({ userId: pageViewers.userId }).from(pageViewers).where(eq(pageViewers.pageId, pageId)).all().map((r) => r.userId);
  }

  private committed(change: PageChange) {
    if (!this.onCommitted) return;
    // A write inside someone else's transaction must run in a batch, or the event could describe a state that is rolled back
    if (this.batchDepth === 0 && this.db.$client.inTransaction) throw new Error('A page write inside a transaction must run in pages.batch()');
    const { before, after } = change;
    if (
      before &&
      before.visibility === after.visibility &&
      before.deletedAt === after.deletedAt &&
      before.title === after.title &&
      JSON.stringify(before.body) === JSON.stringify(after.body) &&
      JSON.stringify(before.sheet) === JSON.stringify(after.sheet) &&
      [...before.viewers].sort().join() === [...after.viewers].sort().join()
    )
      return;
    this.queue.push(change);
    this.flushCommitted();
  }

  // endregion


  /**
   * The versioned content of a page as stored: the row, its facet and its property values (by key), read with `h`
   * (the transaction handle inside a write). Never built from request input. A `pc` page's sheet payload is part of
   * the state (C0.4 §3): it joins the snapshot, its hash and the revision's `sheet_payload` column.
   */
  private snapshotOf(h: Reader, campaignId: string, pageId: string): { snapshot: PageSnapshot; revision: number; updatedAt: number } {
    const p = h.select().from(pages).where(eq(pages.id, pageId)).get();
    if (!p) throw notFound('Page not found');
    const sheet = this.sheetOf(p.type, p.id, h);
    return {
      snapshot: {
        title: p.title,
        type: p.type,
        body: p.body ?? null,
        details: this.facetOf(p.type as PageType, p.id, h),
        properties: this.properties.valuesFor(campaignId, [p.id], h).get(p.id) ?? {},
        // Undefined (not null) when the page has no sheet, so the hash omits the term (see `snapshotHash`)
        ...(sheet !== null ? { sheet } : {}),
      },
      revision: p.revision,
      updatedAt: p.updatedAt,
    };
  }

  /** The stored sheet payload of a page, or null (a legacy character has no row; a non-`pc` page never has one). */
  private sheetOf(type: string, pageId: string, h: Reader = this.db): CharacterSheetPayload | null {
    if (type !== 'pc') return null;
    const row = h.select().from(characterSheets).where(eq(characterSheets.pageId, pageId)).get();
    if (!row) return null;
    return {
      ruleset: row.ruleset as CharacterSheetPayload['ruleset'],
      sheetVersion: row.sheetVersion,
      build: row.build as CharacterSheetPayload['build'],
      derived: row.derived as CharacterSheetPayload['derived'],
      levelUpLog: row.levelUpLog as CharacterSheetPayload['levelUpLog'],
      deathSaves: row.deathSaves as CharacterSheetPayload['deathSaves'],
      conditions: row.conditions as CharacterSheetPayload['conditions'],
      exhaustion: row.exhaustion,
      concentration: row.concentration,
      gmNotes: row.gmNotes,
      restState: row.restState as CharacterSheetPayload['restState'],
    };
  }

  /**
   * Writes the sheet row and its facet write-through on the page's own transaction (C0.4 §3): the character service
   * has already validated the payload; `revision` is the page revision this write lands at. The facet write touches
   * only the sheet-owned columns, so the tracker's values (`hpCurrent`, `hpTemp`, `inspiration`) are preserved.
   */
  private writeSheet(tx: Reader & Pick<AppDb, 'insert'>, pageId: string, sheet: SheetWrite, revision: number) {
    const p = sheet.payload;
    const columns = {
      ruleset: p.ruleset,
      sheetVersion: p.sheetVersion,
      build: p.build,
      derived: p.derived,
      levelUpLog: p.levelUpLog,
      deathSaves: p.deathSaves,
      conditions: p.conditions,
      exhaustion: p.exhaustion,
      concentration: p.concentration,
      gmNotes: p.gmNotes,
      restState: p.restState,
      revision,
    };
    tx.insert(characterSheets)
      .values({ pageId, ...columns })
      .onConflictDoUpdate({ target: characterSheets.pageId, set: columns })
      .run();
    tx.insert(characterFacets)
      .values({ pageId, ...sheet.facets })
      .onConflictDoUpdate({ target: characterFacets.pageId, set: sheet.facets as never })
      .run();
  }

  private preState(h: Reader, campaignId: string, pageId: string): PreState {
    const s = this.snapshotOf(h, campaignId, pageId);
    return { snapshot: s.snapshot, hash: snapshotHash(s.snapshot), revision: s.revision, updatedAt: s.updatedAt };
  }

  /** Records the page state after a write on the transaction `tx` (see `recordRevision`). */
  private record(tx: Reader & Pick<AppDb, 'insert' | 'delete'>, campaignId: string, pageId: string, pre: PreState | null, ctx: WriteContext) {
    const post = this.snapshotOf(tx, campaignId, pageId);
    const same = !!ctx.operationId && this.operations.get(pageId) === ctx.operationId;
    recordRevision(tx, { pageId, campaignId, revision: post.revision, post: post.snapshot, pre, ctx, now: Date.now(), settings: this.history, sameOperation: same });
    if (!pre && ctx.operationId) {
      if (this.operations.size >= MAX_OPERATIONS) this.operations.delete(this.operations.keys().next().value as string);
      this.operations.set(pageId, ctx.operationId);
    }
  }

  private sanitizeBody(body: unknown) {
    return sanitizeDoc(body, { newId: newBlockId }).doc as BlockDoc;
  }

  /**
   * Reindexes the pages that hold a value for a property definition whose lifecycle changed (soft delete, restore,
   * purge): the page index keeps pageLink property links, which must follow the definition in and out of the trash.
   */
  reindexWithDef(campaignId: string, defIds: string[]) {
    if (!defIds.length) return;
    const rows = this.db
      .select({ pageId: pagePropertyValues.pageId })
      .from(pagePropertyValues)
      .innerJoin(pages, eq(pages.id, pagePropertyValues.pageId))
      .where(and(eq(pages.campaignId, campaignId), inArray(pagePropertyValues.defId, defIds)))
      .all();
    for (const r of rows) this.reindex(campaignId, r.pageId);
  }

  /** Recomputes backlinks, entity references and search text for a page. */
  reindex(campaignId: string, pageId: string) {
    const p = this.db.select().from(pages).where(and(eq(pages.id, pageId), eq(pages.campaignId, campaignId))).get();
    if (!p || p.deletedAt) return;
    this.indexer.update({
      id: p.id,
      campaignId,
      type: p.type,
      title: p.title,
      icon: p.icon,
      visibility: p.visibility,
      body: p.body,
      facet: this.facetOf(p.type as PageType, p.id),
      propertyPageLinks: this.properties.linkedPages(campaignId, p.id),
    });
  }

  /** Rebuilds derived data for every live page (startup when the search index is empty). */
  reindexAll(): number {
    const rows = this.db.select({ id: pages.id, campaignId: pages.campaignId }).from(pages).where(isNull(pages.deletedAt)).all();
    for (const r of rows) this.reindex(r.campaignId, r.id);
    return rows.length;
  }

  /** Live pages of a campaign without their bodies (no caller needs one; a body is read per page by `row`/`get`). */
  private livePageSummaries(campaignId: string) {
    return this.db
      .select({
        id: pages.id,
        parentId: pages.parentId,
        sortKey: pages.sortKey,
        type: pages.type,
        title: pages.title,
        icon: pages.icon,
        visibility: pages.visibility,
        createdAt: pages.createdAt,
        updatedAt: pages.updatedAt,
      })
      .from(pages)
      .where(and(eq(pages.campaignId, campaignId), isNull(pages.deletedAt)))
      .orderBy(asc(pages.sortKey))
      .all();
  }

  tree(campaignId: string): PageSummaryDto[] {
    return this.livePageSummaries(campaignId).map(toSummary);
  }

  private row(campaignId: string, pageId: string): PageRow {
    const row = this.db
      .select()
      .from(pages)
      .where(and(eq(pages.id, pageId), eq(pages.campaignId, campaignId), isNull(pages.deletedAt)))
      .get();
    if (!row) throw notFound('Page not found');
    return row;
  }

  private facetOf(type: PageType, pageId: string, h: Reader = this.db): Record<string, unknown> | null {
    const facetType = facetTypeFor(type);
    if (!facetType) return null;
    const table = FACET_TABLES[facetType];
    const row = h.select().from(table).where(eq(table.pageId, pageId)).get() as Record<string, unknown> | undefined;
    if (!row) return FACET_SCHEMAS[facetType].parse({}) as Record<string, unknown>;
    const { pageId: _ignored, ...rest } = row;
    return rest;
  }

  get(campaignId: string, pageId: string): PageDto {
    const p = this.row(campaignId, pageId);
    const tags = this.db.select({ tag: pageTags.tag }).from(pageTags).where(eq(pageTags.pageId, pageId)).all();
    const viewers = this.db.select({ userId: pageViewers.userId }).from(pageViewers).where(eq(pageViewers.pageId, pageId)).all();
    return {
      ...toSummary(p),
      campaignId: p.campaignId,
      cover: p.cover,
      body: (p.body as BlockDoc | null) ?? EMPTY_DOC,
      revision: p.revision,
      tags: tags.map((t) => t.tag).sort(),
      viewers: viewers.map((v) => v.userId),
      facet: this.facetOf(p.type as PageType, p.id),
      props: this.properties.valuesFor(campaignId, [p.id]).get(p.id) ?? {},
      createdAt: p.createdAt,
    };
  }

  /** Pages of one type with their facets (for the NPC list, location tree, session log, …). */
  listWithFacets(campaignId: string, type: PageType): (PageSummaryDto & { facet: Record<string, unknown> | null; tags: string[] })[] {
    const rows = this.db
      .select()
      .from(pages)
      .where(and(eq(pages.campaignId, campaignId), eq(pages.type, type), isNull(pages.deletedAt)))
      .orderBy(asc(pages.title))
      .all();
    const facetType = facetTypeFor(type);
    const facets = new Map<string, Record<string, unknown>>();
    if (facetType && rows.length) {
      const table = FACET_TABLES[facetType];
      for (const f of this.db.select().from(table).where(inArray(table.pageId, rows.map((r) => r.id))).all() as Record<string, unknown>[]) {
        const { pageId, ...rest } = f;
        facets.set(String(pageId), rest);
      }
    }
    const tags = new Map<string, string[]>();
    if (rows.length) {
      for (const t of this.db.select().from(pageTags).where(inArray(pageTags.pageId, rows.map((r) => r.id))).all()) {
        tags.set(t.pageId, [...(tags.get(t.pageId) ?? []), t.tag]);
      }
    }
    return rows.map((r) => ({
      ...toSummary(r),
      facet: facets.get(r.id) ?? (facetType ? (FACET_SCHEMAS[facetType].parse({}) as Record<string, unknown>) : null),
      tags: (tags.get(r.id) ?? []).sort(),
    }));
  }

  private siblingKeys(campaignId: string, parentId: string | null): { id: string; sortKey: string }[] {
    return this.db
      .select({ id: pages.id, sortKey: pages.sortKey })
      .from(pages)
      .where(and(eq(pages.campaignId, campaignId), parentId ? eq(pages.parentId, parentId) : isNull(pages.parentId), isNull(pages.deletedAt)))
      .orderBy(asc(pages.sortKey))
      .all();
  }

  /** With `visible` (a player's write) a page outside that set is answered exactly like a missing one, so the error is no oracle. */
  private assertPageInCampaign(campaignId: string, pageId: string | null | undefined, expectedType?: PageType, visible?: ReadonlySet<string>) {
    if (!pageId) return;
    if (visible && !visible.has(pageId)) throw badRequest(`Linked page ${pageId} not found in this campaign`);
    const row = this.db.select({ id: pages.id, type: pages.type }).from(pages).where(and(eq(pages.id, pageId), eq(pages.campaignId, campaignId), isNull(pages.deletedAt))).get();
    if (!row) throw badRequest(`Linked page ${pageId} not found in this campaign`);
    if (expectedType && row.type !== expectedType) throw badRequest(`Linked page must be a ${expectedType}`);
  }

  private validateFacet(campaignId: string, facetType: FacetType, input: unknown, visible?: ReadonlySet<string>, submitted?: ReadonlySet<string>): Record<string, unknown> {
    const parsed = FACET_SCHEMAS[facetType].safeParse(input ?? {});
    if (!parsed.success) throw badRequest('Invalid page properties', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    const data = parsed.data as Record<string, unknown>;
    for (const field of FACET_FIELDS[facetType]) {
      // A player is checked only on the links they submitted; links the DM stored are merged in and stay untouched on purpose.
      // Unreachable by players today: they edit only PC pages and a PC facet has no pageLink field.
      if (field.type === 'pageLink') this.assertPageInCampaign(campaignId, data[field.key] as string | null, field.pageType, submitted?.has(field.key) ? visible : undefined);
    }
    return data;
  }

  create(
    campaignId: string,
    userId: string,
    input: CreatePageInput & { type: PageType; parentId: string | null; visibility: PageVisibility; tags: string[]; cover?: string | null; sheet?: SheetWrite },
    ctx: WriteContext,
  ): PageDto {
    this.assertPageInCampaign(campaignId, input.parentId);
    const siblings = this.siblingKeys(campaignId, input.parentId);
    let sortKey: string;
    if (input.afterId) {
      const ix = siblings.findIndex((s) => s.id === input.afterId);
      if (ix < 0) throw badRequest('afterId is not a sibling');
      sortKey = generateKeyBetween(siblings[ix]!.sortKey, siblings[ix + 1]?.sortKey ?? null);
    } else sortKey = generateKeyBetween(siblings.at(-1)?.sortKey ?? null, null);

    const facetType = facetTypeFor(input.type);
    const facet = facetType ? this.validateFacet(campaignId, facetType, input.facet) : null;
    const id = newId();
    const now = Date.now();
    const body = this.sanitizeBody(input.body ?? EMPTY_DOC);
    this.db.transaction((tx) => {
      tx.insert(pages)
        .values({
          id,
          campaignId,
          parentId: input.parentId,
          sortKey,
          type: input.type,
          title: input.title,
          icon: input.icon ?? null,
          cover: input.cover ?? null,
          visibility: input.visibility,
          body,
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      if (facetType && facet) tx.insert(FACET_TABLES[facetType]).values({ pageId: id, ...facet } as never).run();
      // The sheet (character creation): same transaction as the page row, the facet row and the revision (C0.4 §3)
      if (input.sheet) this.writeSheet(tx, id, input.sheet, 1);
      for (const tag of new Set(input.tags)) tx.insert(pageTags).values({ pageId: id, tag }).run();
      // Same connection, same transaction: an invalid value undoes the whole page
      if (input.props) this.properties.setValues(campaignId, id, input.props, (pid) => this.assertPageInCampaign(campaignId, pid));
      this.record(tx, campaignId, id, null, ctx);
    });
    this.committed({ campaignId, pageId: id, before: null, after: { visibility: input.visibility, viewers: [], deletedAt: null, body, sheet: input.sheet?.payload ?? null, title: input.title } });
    this.reindex(campaignId, id);
    return this.get(campaignId, id);
  }

  update(campaignId: string, pageId: string, input: UpdatePageInput & { sheet?: SheetWrite }, ctx: WriteContext, playerVisible?: ReadonlySet<string>): PageDto {
    const current = this.row(campaignId, pageId);
    if (current.revision !== input.revision) {
      // A player's 409 must not hand them the unprojected page (DM-only blocks, fields, properties): project it like
      // every other player response. Found by the F1.2 e2e (the first browser test to trigger a player 409).
      const currentPage = this.get(campaignId, pageId);
      throw conflict('This page was changed by someone else', {
        current: playerVisible ? this.projectPage(campaignId, currentPage, playerVisible) : currentPage,
      });
    }
    const nextType = (input.type ?? current.type) as PageType;
    const oldFacetType = facetTypeFor(current.type as PageType);
    const newFacetType = facetTypeFor(nextType);
    let facet: Record<string, unknown> | null = null;
    if (newFacetType && (input.facet !== undefined || newFacetType !== oldFacetType)) {
      const base = newFacetType === oldFacetType ? (this.facetOf(nextType, pageId) ?? {}) : {};
      facet = this.validateFacet(campaignId, newFacetType, { ...base, ...(input.facet ?? {}) }, playerVisible, new Set(Object.keys(input.facet ?? {})));
    }
    const storedBody = input.body !== undefined ? this.sanitizeBody(input.body) : undefined;
    const viewersBefore = this.onCommitted ? this.viewerIds(pageId) : [];
    const sheetBefore = this.sheetOf(current.type, pageId);
    // 1.6.3 (D44, the :464 race fix): the fields a PATCH can change that the snapshot hash does NOT
    // cover (icon, cover, visibility, tags, viewers) are read up front for the content-identical
    // comparison inside the transaction below. The hash covers title, type, body, facet, properties
    // and the sheet payload.
    const tagsBefore =
      input.tags !== undefined
        ? new Set(this.db.select({ tag: pageTags.tag }).from(pageTags).where(eq(pageTags.pageId, pageId)).all().map((r) => r.tag))
        : null;
    const allViewersBefore = input.viewers !== undefined ? new Set(this.viewerIds(pageId)) : null;

    try {
      this.db.transaction((tx) => {
        // The state this write overwrites, before anything changes; the properties join the page and its revision in one commit
        const pre = this.preState(tx, campaignId, pageId);
        if (input.props) this.properties.setValues(campaignId, pageId, input.props, (id) => this.assertPageInCampaign(campaignId, id, undefined, playerVisible));
        const patch: Partial<typeof pages.$inferInsert> = { updatedAt: Date.now(), revision: current.revision + 1 };
        if (input.title !== undefined) patch.title = input.title;
        if (input.icon !== undefined) patch.icon = input.icon;
        if (input.cover !== undefined) patch.cover = input.cover;
        if (input.visibility !== undefined) patch.visibility = input.visibility;
        if (storedBody !== undefined) patch.body = storedBody;
        if (input.type !== undefined) patch.type = input.type;
        tx.update(pages).set(patch).where(eq(pages.id, pageId)).run();

        if (oldFacetType && oldFacetType !== newFacetType) tx.delete(FACET_TABLES[oldFacetType]).where(eq(FACET_TABLES[oldFacetType].pageId, pageId)).run();
        if (newFacetType && facet) {
          const table = FACET_TABLES[newFacetType];
          tx.insert(table)
            .values({ pageId, ...facet } as never)
            .onConflictDoUpdate({ target: table.pageId, set: facet as never })
            .run();
        }
        // The sheet (a build edit, a level-up, a tracking tick): same transaction, same revision (C0.4 §3)
        if (input.sheet) this.writeSheet(tx, pageId, input.sheet, current.revision + 1);
        if (input.tags !== undefined) {
          tx.delete(pageTags).where(eq(pageTags.pageId, pageId)).run();
          for (const tag of new Set(input.tags)) tx.insert(pageTags).values({ pageId, tag }).run();
        }
        if (input.viewers !== undefined) {
          tx.delete(pageViewers).where(eq(pageViewers.pageId, pageId)).run();
          for (const userId of new Set(input.viewers)) tx.insert(pageViewers).values({ pageId, userId }).run();
        }
        // 1.6.3 (D44): a content-identical PATCH writes nothing and bumps no revision — the :464 race
        // (the page editor's debounced autosave fires a content-identical PATCH on cold load, bumping
        // the revision out from under the adoption builder's cached one). The comparison runs on the
        // REAL post state inside this same transaction, through the same read path the history uses,
        // so no write semantic is mirrored or guessed; the sentinel rolls the whole write back. The
        // stale check above still ran first, so the 409 protection is unchanged.
        const post = this.snapshotOf(tx, campaignId, pageId);
        const extrasUnchanged =
          (input.icon === undefined || input.icon === current.icon) &&
          (input.cover === undefined || input.cover === current.cover) &&
          (input.visibility === undefined || input.visibility === current.visibility) &&
          (input.tags === undefined || sameStringSet(new Set(input.tags), tagsBefore!)) &&
          (input.viewers === undefined || sameStringSet(new Set(input.viewers), allViewersBefore!));
        if (extrasUnchanged && snapshotHash(post.snapshot) === pre.hash) throw new IdenticalPatch();
        this.record(tx, campaignId, pageId, pre, ctx);
      });
    } catch (e) {
      // The content-identical rollback: no write, no revision bump, no history row, no event, no
      // reindex. The response is the current page, revision unchanged, so the caller's cached
      // revision stays valid (D44). Note: committed() is not reached here, so its "a page write
      // inside a transaction must run in pages.batch()" guard is intentionally bypassed on this
      // path — a suppressed write persists nothing and queues no event (Code Reviewer C8.7).
      if (e instanceof IdenticalPatch) return this.get(campaignId, pageId);
      throw e;
    }
    this.committed({
      campaignId,
      pageId,
      before: { visibility: current.visibility as PageVisibility, viewers: viewersBefore, deletedAt: current.deletedAt, body: current.body as BlockDoc | null, sheet: sheetBefore, title: current.title },
      after: {
        visibility: (input.visibility ?? current.visibility) as PageVisibility,
        viewers: input.viewers !== undefined ? [...new Set(input.viewers)] : viewersBefore,
        deletedAt: current.deletedAt,
        body: storedBody ?? (current.body as BlockDoc | null),
        sheet: input.sheet ? input.sheet.payload : sheetBefore,
        title: input.title ?? current.title,
      },
    });
    this.reindex(campaignId, pageId);
    return this.get(campaignId, pageId);
  }

  move(campaignId: string, pageId: string, input: MovePageInput): PageSummaryDto {
    const page = this.row(campaignId, pageId);
    const parentId = input.parentId ?? null;
    if (parentId) {
      this.assertPageInCampaign(campaignId, parentId);
      // Prevent cycles: the new parent must not be the page itself or one of its descendants
      const all = this.livePageSummaries(campaignId);
      const parentOf = new Map(all.map((p) => [p.id, p.parentId]));
      for (let cur: string | null | undefined = parentId; cur; cur = parentOf.get(cur)) {
        if (cur === pageId) throw badRequest('Cannot move a page into itself');
      }
    }
    const siblings = this.siblingKeys(campaignId, parentId).filter((s) => s.id !== pageId);
    const keyOf = (id: string | null | undefined) => (id ? (siblings.find((s) => s.id === id)?.sortKey ?? null) : null);
    let lower: string | null;
    let upper: string | null;
    if (input.afterId) {
      lower = keyOf(input.afterId);
      if (lower == null) throw badRequest('afterId is not a sibling');
      const ix = siblings.findIndex((s) => s.id === input.afterId);
      upper = siblings[ix + 1]?.sortKey ?? null;
    } else if (input.beforeId) {
      upper = keyOf(input.beforeId);
      if (upper == null) throw badRequest('beforeId is not a sibling');
      const ix = siblings.findIndex((s) => s.id === input.beforeId);
      lower = ix > 0 ? siblings[ix - 1]!.sortKey : null;
    } else {
      lower = siblings.at(-1)?.sortKey ?? null;
      upper = null;
    }
    const sortKey = generateKeyBetween(lower, upper);
    this.db.update(pages).set({ parentId, sortKey, updatedAt: Date.now() }).where(eq(pages.id, page.id)).run();
    return toSummary({ ...page, parentId, sortKey });
  }

  /** Points NPC facets that use a homebrew statblock at its (possibly renamed) uid. */
  relinkStatblock(entityId: string, uid: string | null) {
    this.db.update(npcFacets).set({ statblockUid: uid }).where(eq(npcFacets.statblockHomebrewEntityId, entityId)).run();
  }

  /**
   * Brings back a deleted page and the subpages deleted with it. If its parent is still deleted, it comes
   * back at the top level.
   */
  restore(campaignId: string, pageId: string): string[] {
    const row = this.db.select().from(pages).where(and(eq(pages.id, pageId), eq(pages.campaignId, campaignId))).get();
    if (!row) throw notFound('Page not found');
    if (row.deletedAt === null) throw badRequest('This page is not deleted');
    const ids = this.trashTree(campaignId, pageId, row.deletedAt);
    const parentLive = row.parentId !== null && !!this.db.select({ id: pages.id }).from(pages).where(and(eq(pages.id, row.parentId), isNull(pages.deletedAt))).get();
    this.db.transaction((tx) => {
      tx.update(pages).set({ deletedAt: null, updatedAt: Date.now() }).where(inArray(pages.id, ids)).run();
      if (row.parentId !== null && !parentLive) {
        const last = this.siblingKeys(campaignId, null).filter((s) => s.id !== pageId).at(-1)?.sortKey ?? null;
        tx.update(pages).set({ parentId: null, sortKey: generateKeyBetween(last, null) }).where(eq(pages.id, pageId)).run();
      }
    });
    for (const id of ids) this.reindex(campaignId, id);
    return ids;
  }

  /** The page and the descendants deleted together with it (same `deletedAt`), parents before children. */
  private trashTree(campaignId: string, pageId: string, deletedAt: number): string[] {
    const together = this.db.select({ id: pages.id, parentId: pages.parentId }).from(pages).where(and(eq(pages.campaignId, campaignId), eq(pages.deletedAt, deletedAt))).all();
    const children = new Map<string | null, string[]>();
    for (const p of together) children.set(p.parentId, [...(children.get(p.parentId) ?? []), p.id]);
    const ids: string[] = [];
    const walk = (id: string) => {
      ids.push(id);
      for (const c of children.get(id) ?? []) walk(c);
    };
    walk(pageId);
    return ids;
  }

  /** Deleted page trees of a campaign, newest first. A root is a deleted page whose parent was not deleted with it. */
  trash(campaignId: string): TrashEntryDto[] {
    const rows = this.db
      .select({ id: pages.id, parentId: pages.parentId, title: pages.title, type: pages.type, icon: pages.icon, deletedAt: pages.deletedAt })
      .from(pages)
      .where(and(eq(pages.campaignId, campaignId), isNotNull(pages.deletedAt)))
      .all();
    const deletedAtOf = new Map(rows.map((r) => [r.id, r.deletedAt as number]));
    const children = new Map<string, string[]>();
    for (const r of rows) {
      if (r.parentId !== null && deletedAtOf.get(r.parentId) === r.deletedAt) children.set(r.parentId, [...(children.get(r.parentId) ?? []), r.id]);
    }
    const count = (id: string): number => (children.get(id) ?? []).reduce((n, c) => n + 1 + count(c), 0);
    return rows
      .filter((r) => r.parentId === null || deletedAtOf.get(r.parentId) !== r.deletedAt)
      .map((r) => ({ id: r.id, title: r.title, type: r.type as PageType, icon: r.icon, subpageCount: count(r.id), deletedAt: r.deletedAt as number }))
      .sort((a, b) => b.deletedAt - a.deletedAt || a.id.localeCompare(b.id));
  }

  /** Permanently deletes a page that is already in the trash, with the subpages deleted together with it. Returns the ids. */
  purge(campaignId: string, pageId: string): string[] {
    const row = this.db.select({ deletedAt: pages.deletedAt }).from(pages).where(and(eq(pages.id, pageId), eq(pages.campaignId, campaignId))).get();
    if (!row) throw notFound('Page not found');
    if (row.deletedAt === null) throw badRequest('Only a deleted page can be purged');
    const ids = this.trashTree(campaignId, pageId, row.deletedAt);
    this.purgeIds(ids);
    return ids;
  }

  /** The newest `updatedAt` or `deletedAt` of any page (ms; 0 when none): the purger's clock sanity check. */
  newestActivity(): number {
    const r = this.db.select({ u: sql<number>`max(${pages.updatedAt})`, d: sql<number>`max(${pages.deletedAt})` }).from(pages).get();
    return Math.max(r?.u ?? 0, r?.d ?? 0);
  }

  /** Permanently deletes every page deleted before `cutoff` (ms), in all campaigns. Returns how many. */
  purgeExpired(cutoff: number): number {
    const ids = this.db.select({ id: pages.id }).from(pages).where(and(isNotNull(pages.deletedAt), lt(pages.deletedAt, cutoff))).all().map((r) => r.id);
    this.purgeIds(ids);
    return ids.length;
  }

  /**
   * Hard delete. Foreign keys cascade tags, viewers, facets, outgoing links, entity references, property values, template usage
   * and loot awards, and null out inventory and facet references. Links FROM other pages TO these ids have no foreign key, so they
   * go explicitly, and so do the search rows (already removed at soft delete; repeated to be safe). Uploads belong to the
   * campaign, not to a page, so none is touched: an image used by a purged page stays valid for every page that still shows it.
   */
  private purgeIds(ids: string[]) {
    // 100 pages per transaction: their history goes first (below), so the foreign-key cascade has nothing left to do
    for (let i = 0; i < ids.length; i += PURGE_PAGES_PER_TX) {
      const chunk = ids.slice(i, i + PURGE_PAGES_PER_TX);
      this.deleteRevisions(chunk);
      this.db.transaction((tx) => {
        tx.delete(pageLinks).where(inArray(pageLinks.toPageId, chunk)).run();
        tx.delete(pages).where(inArray(pages.id, chunk)).run();
      });
      this.indexer.remove(chunk);
      for (const id of chunk) this.operations.delete(id);
    }
  }

  /**
   * Deletes the history of pages in short transactions of at most `REVISION_DELETE_BATCH` rows, so a purge never holds the single
   * writer for the time it takes to drop hundreds of megabytes. Not atomic with the page delete, and it does not need to be: a
   * purge only accepts a page that is already in the trash.
   */
  private deleteRevisions(pageIds: string[]) {
    for (;;) {
      const n = this.db.$client
        .prepare(`delete from page_revisions where rowid in (select rowid from page_revisions where page_id in (${pageIds.map(() => '?').join(',')}) limit ${REVISION_DELETE_BATCH})`)
        .run(...pageIds).changes;
      if (n < REVISION_DELETE_BATCH) return;
    }
  }

  /** Soft-deletes a page and its descendants. Returns the deleted ids. */
  remove(campaignId: string, pageId: string): string[] {
    this.row(campaignId, pageId);
    const all = this.livePageSummaries(campaignId);
    const children = new Map<string | null, string[]>();
    for (const p of all) children.set(p.parentId, [...(children.get(p.parentId) ?? []), p.id]);
    const ids: string[] = [];
    const walk = (id: string) => {
      ids.push(id);
      for (const c of children.get(id) ?? []) walk(c);
    };
    walk(pageId);
    this.db.update(pages).set({ deletedAt: Date.now() }).where(inArray(pages.id, ids)).run();
    this.indexer.remove(ids);
    return ids;
  }

  // region Player views

  /**
   * A page as a player may see it: DM-only and secret blocks removed, links to pages they cannot see flattened,
   * DM-only facet fields and properties left out, and the list of named viewers hidden.
   */
  projectPage(campaignId: string, page: PageDto, visible: ReadonlySet<string>): PageDto {
    const canSeePage = (id: string) => visible.has(id);
    const defs = this.properties.list(campaignId);
    const body = projectDoc(page.body as BlockDocument | null, this.playerContext(defs, visible)) as BlockDoc | null;
    const facetType = facetTypeFor(page.type);
    const props: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(page.props)) {
      const def = defs.find((d) => d.key === key);
      if (!def || def.dmOnly) continue;
      if (def.type === 'pageLink' && typeof value === 'string' && !canSeePage(value)) continue;
      props[key] = value;
    }
    return {
      ...page,
      parentId: page.parentId && canSeePage(page.parentId) ? page.parentId : null,
      body,
      facet: facetType ? projectFacetForPlayers(facetType, page.facet, canSeePage) : page.facet,
      props,
      viewers: [],
    };
  }

  /** What block projection needs to know about a player: visible pages and DM-only query fields. */
  playerContext(defs: { key: string; dmOnly: boolean }[], visible: ReadonlySet<string>): ProjectContext {
    const hiddenProps = new Set(defs.filter((d) => d.dmOnly).map((d) => d.key));
    const hiddenFacet = new Set(Object.values(FACET_DM_ONLY_FIELDS).flat());
    return {
      role: 'player',
      canSeePage: (id) => visible.has(id),
      isHiddenField: (field) => (field.startsWith('prop.') ? hiddenProps.has(field.slice(5)) : field.startsWith('facet.') ? hiddenFacet.has(field.slice(6)) : false),
    };
  }

  /** The DM's "preview as player": what a player who is shown every shared page receives. */
  projectForPlayers(campaignId: string, page: PageDto): PageDto {
    const shared = new Set(this.livePageSummaries(campaignId).filter((p) => p.visibility === 'all').map((p) => p.id));
    return this.projectPage(campaignId, page, shared);
  }

  /** The page tree a viewer sees (pages under a hidden parent move to the top level). */
  treeFor(campaignId: string, viewer: Viewer, visible: ReadonlySet<string>): PageSummaryDto[] {
    const all = this.tree(campaignId);
    if (viewer.gm) return all;
    return all.filter((p) => visible.has(p.id)).map((p) => (p.parentId && !visible.has(p.parentId) ? { ...p, parentId: null } : p));
  }

  getFor(campaignId: string, viewer: Viewer, pageId: string, visible: ReadonlySet<string>): PageDto {
    if (!viewer.gm && !visible.has(pageId)) throw notFound('Page not found');
    const page = this.get(campaignId, pageId);
    return viewer.gm ? page : this.projectPage(campaignId, page, visible);
  }

  /** Backlinks a viewer may know about: only from pages they see, and only links in what they see of them. */
  backlinksFor(campaignId: string, viewer: Viewer, pageId: string, visible: ReadonlySet<string>): BacklinkDto[] {
    const all = this.backlinks(campaignId, pageId);
    if (viewer.gm) return all;
    return all.filter((b) => {
      if (!visible.has(b.id)) return false;
      const page = this.projectPage(campaignId, this.get(campaignId, b.id), visible);
      const links = docLinks(page.body as BlockDocument | null).pages.some((l) => l.pageId === pageId);
      const facetType = facetTypeFor(page.type);
      const facetLink = !!facetType && FACET_FIELDS[facetType].some((f) => f.type === 'pageLink' && page.facet?.[f.key] === pageId);
      const propLink = Object.values(page.props).includes(pageId);
      return links || facetLink || propLink;
    });
  }

  /** Query field names whose schema type is page-link (facet fields and custom properties), for sorting by target title. */
  private pageLinkFields(defs: { key: string; type: string }[]): Set<string> {
    const out = new Set<string>();
    for (const fields of Object.values(FACET_FIELDS)) for (const f of fields) if (f.type === 'pageLink') out.add(`facet.${f.key}`);
    for (const d of defs) if (d.type === 'pageLink') out.add(`prop.${d.key}`);
    return out;
  }

  /** Query rows over what the viewer sees (players cannot filter on hidden fields either). */
  queryFor(campaignId: string, viewer: Viewer, filterInput: QueryFilterInput, ctxPageId: string | null, visible: ReadonlySet<string>): QueryRowDto[] {
    if (viewer.gm) return this.query(campaignId, filterInput, ctxPageId);
    const parsed = queryFilterSchema.safeParse(filterInput ?? {});
    if (!parsed.success) throw badRequest('Invalid query', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    const defs = this.properties.list(campaignId);
    const hiddenProps = new Set(defs.filter((d) => d.dmOnly).map((d) => d.key));
    const pageLinkProps = new Set(defs.filter((d) => d.type === 'pageLink').map((d) => d.key));
    const canSeePage = (id: string) => visible.has(id);
    const rows = this.queryable(campaignId)
      .filter((p) => visible.has(p.id))
      .map((p) => {
        const facetType = facetTypeFor(p.type as PageType);
        const props = Object.fromEntries(
          Object.entries(p.props).filter(([k, v]) => !hiddenProps.has(k) && !(pageLinkProps.has(k) && typeof v === 'string' && !canSeePage(v))),
        );
        return {
          ...p,
          parentId: p.parentId && canSeePage(p.parentId) ? p.parentId : null,
          facet: facetType ? projectFacetForPlayers(facetType, p.facet, canSeePage) : p.facet,
          props,
          summary: { ...p.summary, parentId: p.parentId && canSeePage(p.parentId) ? p.parentId : null },
        };
      });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return runQuery(rows, parsed.data, ctxPageId && canSeePage(ctxPageId) ? ctxPageId : null, { pageLinkFields: this.pageLinkFields(defs) }).map((p) => {
      const full = byId.get(p.id)!;
      return { ...full.summary, createdAt: full.createdAt, tags: full.tags, facet: full.facet, props: full.props };
    });
  }

  /**
   * A body must be a tree of block objects that the sanitizer keeps whole: a block at the sanitizer's depth limit loses its
   * children, so nothing may sit below it. Run on what the player submits (independent of what is stored) and again on the
   * merge result, because a moved container brings hidden descendants the player cannot see, and those must never be truncated away.
   */
  private checkPlayerShape(body: unknown) {
    const malformed = () => badRequest('The page body is malformed');
    const stack: [unknown, number][] = [[body, 0]];
    for (let item = stack.pop(); item; item = stack.pop()) {
      const [node, depth] = item;
      if (!node || typeof node !== 'object' || Array.isArray(node) || depth > MAX_BLOCK_DEPTH + 1) throw malformed();
      const content = (node as { content?: unknown }).content;
      if (content === undefined) continue;
      if (!Array.isArray(content)) throw malformed();
      for (const c of content) stack.push([c, depth + 1]);
    }
  }

  /**
   * A fixed limit on the text of one inline block of what the player submitted (labels of links count, as the merge turns
   * a forged link into its label; any other inline node counts 1). It never looks at hidden content: a longer block is
   * accepted only if it is the block with the same id that the player was shown (compared with their projection), so
   * existing long blocks can still be saved unchanged. Text and labels that are not strings are refused, not coerced.
   */
  private checkPlayerTextSize(stored: BlockDocument | null, submitted: BlockDocument, ctx: ProjectContext) {
    const refuse = () => badRequest(`A paragraph is too long (max ${MAX_PLAYER_BLOCK_TEXT} characters)`);
    const part = (c: BlockNode) => {
      if (c.type === 'text') {
        if (c.text !== undefined && typeof c.text !== 'string') throw refuse();
        return c.text ?? '';
      }
      if (c.type !== 'pageLink') return '\0';
      const label = c.attrs?.label;
      if (label !== undefined && typeof label !== 'string') throw refuse();
      return label ?? '';
    };
    const size = (n: BlockNode) => (n.content ?? []).reduce((sum, c) => sum + (c.type === 'text' || c.type === 'pageLink' ? part(c).length : 1), 0);
    const key = (n: BlockNode) => (n.content ?? []).map(part).join('');
    const idOf = (n: BlockNode) => (typeof n.attrs?.id === 'string' ? n.attrs.id : '');
    const over = (nodes: BlockNode[] | undefined): BlockNode[] => (nodes ?? []).flatMap((n) => [...(size(n) > MAX_PLAYER_BLOCK_TEXT ? [n] : []), ...over(n.content)]);
    const long = over([submitted as BlockNode]);
    if (!long.length) return;
    const shown = new Map<string, string>();
    const collect = (nodes: BlockNode[] | undefined) => (nodes ?? []).forEach((n) => (size(n) > MAX_PLAYER_BLOCK_TEXT && idOf(n) && shown.set(idOf(n), key(n)), collect(n.content)));
    collect(projectDoc(stored, ctx)?.content);
    if (long.some((n) => !idOf(n) || shown.get(idOf(n)) !== key(n))) throw refuse();
  }

  /**
   * A player's edit of their own character: content, details and (non-DM) properties. Blocks they cannot see
   * are kept; they cannot change type, visibility or who may see the page.
   */
  updateAsPlayer(campaignId: string, pageId: string, input: UpdatePageInput, visible: ReadonlySet<string>, ctx: WriteContext): PageDto {
    const current = this.get(campaignId, pageId);
    if (input.type !== undefined || input.visibility !== undefined || input.viewers !== undefined) throw badRequest('Only the DM can change who sees a page or its type');
    const hiddenProps = new Set(this.properties.list(campaignId).filter((d) => d.dmOnly).map((d) => d.key));
    if (input.props && Object.keys(input.props).some((k) => hiddenProps.has(k))) throw badRequest('That property is for the DM');
    const facetType = facetTypeFor(current.type);
    const dmFields = new Set(facetType ? FACET_DM_ONLY_FIELDS[facetType] : []);
    if (input.facet && Object.keys(input.facet).some((k) => dmFields.has(k) || k === 'playerUserId')) throw badRequest('Those details are for the DM');
    const projectCtx = this.playerContext(this.properties.list(campaignId), visible);
    if (input.body) this.checkPlayerShape(input.body);
    if (input.body) this.checkPlayerTextSize(current.body as BlockDocument | null, input.body as BlockDocument, projectCtx);
    const body = input.body ? (mergePlayerEdit(current.body as BlockDocument | null, input.body as BlockDocument, projectCtx) as BlockDoc) : undefined;
    if (body) this.checkPlayerShape(body);
    const saved = this.update(campaignId, pageId, { ...input, ...(body ? { body } : {}) }, ctx, visible);
    return this.projectPage(campaignId, saved, visible);
  }

  // endregion

  backlinks(campaignId: string, pageId: string): BacklinkDto[] {
    this.row(campaignId, pageId);
    const links = this.indexer.backlinks(pageId);
    const byPage = new Map<string, Set<string>>();
    for (const l of links) byPage.set(l.fromPageId, (byPage.get(l.fromPageId) ?? new Set()).add(l.kind));
    if (!byPage.size) return [];
    return this.db
      .select()
      .from(pages)
      .where(and(inArray(pages.id, [...byPage.keys()]), isNull(pages.deletedAt)))
      .orderBy(asc(pages.title))
      .all()
      .map((p) => ({ ...toSummary(p), kinds: [...(byPage.get(p.id) ?? [])] as BacklinkDto['kinds'] }));
  }

  /** All live pages of a campaign in queryable form (facets, tags, props). */
  queryable(campaignId: string): (QueryablePage & { summary: PageSummaryDto })[] {
    const rows = this.livePageSummaries(campaignId);
    const ids = rows.map((r) => r.id);
    const tags = new Map<string, string[]>();
    if (ids.length) for (const t of this.db.select().from(pageTags).where(inArray(pageTags.pageId, ids)).all()) tags.set(t.pageId, [...(tags.get(t.pageId) ?? []), t.tag]);
    const facets = new Map<string, Record<string, unknown>>();
    for (const [type, table] of Object.entries(FACET_TABLES) as [FacetType, FacetTable][]) {
      const typed = rows.filter((r) => facetTypeFor(r.type as PageType) === type).map((r) => r.id);
      if (!typed.length) continue;
      for (const f of this.db.select().from(table).where(inArray(table.pageId, typed)).all() as Record<string, unknown>[]) {
        const { pageId, ...rest } = f;
        facets.set(String(pageId), rest);
      }
    }
    const props = this.properties.valuesFor(campaignId, ids);
    return rows.map((r) => ({
      id: r.id,
      parentId: r.parentId,
      type: r.type,
      title: r.title,
      tags: tags.get(r.id) ?? [],
      facet: facets.get(r.id) ?? null,
      props: props.get(r.id) ?? {},
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      summary: toSummary(r),
    }));
  }

  query(campaignId: string, filterInput: QueryFilterInput, ctxPageId: string | null, canSee: (pageId: string) => boolean = () => true): QueryRowDto[] {
    const parsed = queryFilterSchema.safeParse(filterInput ?? {});
    if (!parsed.success) throw badRequest('Invalid query', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    const all = this.queryable(campaignId).filter((p) => canSee(p.id));
    const byId = new Map(all.map((p) => [p.id, p]));
    return runQuery(all, parsed.data, ctxPageId, { pageLinkFields: this.pageLinkFields(this.properties.list(campaignId)) }).map((p) => {
      const full = byId.get(p.id)!;
      return { ...full.summary, createdAt: full.createdAt, tags: full.tags, facet: full.facet, props: full.props };
    });
  }
}
