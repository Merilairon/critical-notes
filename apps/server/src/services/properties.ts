import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { normalizePropertyValue, type CreatePropertyInput, type PageType, type PropertyDefDto, type PropertyTrashDto, type PropertyType, type UpdatePropertyInput } from '@cn/shared';
import type { AppDb } from '../db';
import { pagePropertyValues, propertyDefs } from '../db/schema';
import { badRequest, notFound } from '../lib/http';
import { newId } from '../lib/ids';

type DefRow = typeof propertyDefs.$inferSelect;

function toDto(d: DefRow): PropertyDefDto {
  return {
    id: d.id,
    key: d.key,
    label: d.label,
    type: d.type as PropertyType,
    options: (d.options as string[] | null) ?? null,
    appliesTo: (d.appliesTo as PageType[] | null) ?? null,
    dmOnly: d.dmOnly,
    refKind: d.refKind,
  };
}

function slugify(label: string): string {
  return (
    label
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'property'
  );
}

/** Campaign-wide custom properties (Notion-style typed fields) and their per-page values. */
export class PropertyService {
  private linksChanged: ((campaignId: string, defIds: string[]) => void) | null = null;

  constructor(private readonly db: AppDb) {}

  /** Wired in createServices: the page index keeps pageLink property links, which a lifecycle change must update. */
  onLinksChanged(handler: (campaignId: string, defIds: string[]) => void) {
    this.linksChanged = handler;
  }

  /** Live definitions (the trash is not included), so deleted ones and their values stay out of every read path. */
  list(campaignId: string): PropertyDefDto[] {
    return this.db
      .select()
      .from(propertyDefs)
      .where(and(eq(propertyDefs.campaignId, campaignId), isNull(propertyDefs.deletedAt)))
      .orderBy(asc(propertyDefs.sortKey))
      .all()
      .map(toDto);
  }

  /** Live definitions only: a deleted one answers "not found" to edits and delete. */
  private def(campaignId: string, id: string): DefRow {
    const d = this.db
      .select()
      .from(propertyDefs)
      .where(and(eq(propertyDefs.id, id), eq(propertyDefs.campaignId, campaignId), isNull(propertyDefs.deletedAt)))
      .get();
    if (!d) throw notFound('Property not found');
    return d;
  }

  create(campaignId: string, input: CreatePropertyInput & { type: PropertyType }): PropertyDefDto {
    const existing = this.list(campaignId);
    let key = slugify(input.label);
    for (let i = 2; existing.some((e) => e.key === key); i++) key = `${slugify(input.label)}_${i}`;
    if ((input.type === 'select' || input.type === 'multiselect') && !input.options?.length) throw badRequest('Select properties need options');
    const last = this.db.select({ k: propertyDefs.sortKey }).from(propertyDefs).where(eq(propertyDefs.campaignId, campaignId)).orderBy(asc(propertyDefs.sortKey)).all().at(-1);
    const id = newId();
    this.db
      .insert(propertyDefs)
      .values({
        id,
        campaignId,
        key,
        label: input.label,
        type: input.type,
        options: input.options ?? null,
        appliesTo: input.appliesTo ?? null,
        dmOnly: input.dmOnly ?? false,
        refKind: input.refKind ?? null,
        sortKey: generateKeyBetween(last?.k ?? null, null),
      })
      .run();
    return toDto(this.def(campaignId, id));
  }

  update(campaignId: string, id: string, input: UpdatePropertyInput): PropertyDefDto {
    this.def(campaignId, id);
    const patch: Partial<typeof propertyDefs.$inferInsert> = {};
    if (input.label !== undefined) patch.label = input.label;
    if (input.options !== undefined) patch.options = input.options;
    if (input.appliesTo !== undefined) patch.appliesTo = input.appliesTo;
    if (input.dmOnly !== undefined) patch.dmOnly = input.dmOnly;
    if (Object.keys(patch).length) this.db.update(propertyDefs).set(patch).where(eq(propertyDefs.id, id)).run();
    return toDto(this.def(campaignId, id));
  }

  /**
   * Soft delete: sets `deletedAt`; the definition and its page values stay (hidden from every view) and restore
   * brings them back. The permanent delete goes through `purge`, where the value cascade fires.
   */
  remove(campaignId: string, id: string) {
    this.def(campaignId, id);
    this.db.update(propertyDefs).set({ deletedAt: Date.now() }).where(eq(propertyDefs.id, id)).run();
    this.linksChanged?.(campaignId, [id]);
  }

  /** Deleted definitions of a campaign, newest first (GM trash). */
  trash(campaignId: string): PropertyTrashDto[] {
    return this.db
      .select({ id: propertyDefs.id, key: propertyDefs.key, label: propertyDefs.label, type: propertyDefs.type, dmOnly: propertyDefs.dmOnly, deletedAt: propertyDefs.deletedAt })
      .from(propertyDefs)
      .where(and(eq(propertyDefs.campaignId, campaignId), isNotNull(propertyDefs.deletedAt)))
      .all()
      .map((r) => ({ id: r.id, key: r.key, label: r.label, type: r.type as PropertyType, dmOnly: r.dmOnly, deletedAt: r.deletedAt as number }))
      .sort((a, b) => b.deletedAt - a.deletedAt || a.id.localeCompare(b.id));
  }

  /**
   * Brings back a deleted definition and its values on every page. Refused while a live definition has the same
   * key (the check runs inside the transaction that clears `deletedAt`, so a same-key create cannot slip in; the
   * partial unique index is the last line of defence).
   */
  restore(campaignId: string, id: string): PropertyDefDto {
    const row = this.db.select().from(propertyDefs).where(and(eq(propertyDefs.id, id), eq(propertyDefs.campaignId, campaignId))).get();
    if (!row) throw notFound('Property not found');
    if (row.deletedAt === null) throw badRequest('This property is not deleted');
    this.db.transaction((tx) => {
      const clash = tx
        .select({ id: propertyDefs.id, label: propertyDefs.label })
        .from(propertyDefs)
        .where(and(eq(propertyDefs.campaignId, campaignId), eq(propertyDefs.key, row.key), isNull(propertyDefs.deletedAt)))
        .get();
      if (clash) throw badRequest(`Cannot restore "${row.label}": a live property with the key "${row.key}" (${clash.label}) already exists; permanently delete the trashed one, or delete the new one first`);
      tx.update(propertyDefs).set({ deletedAt: null }).where(eq(propertyDefs.id, id)).run();
    });
    this.linksChanged?.(campaignId, [id]);
    return toDto(this.def(campaignId, id));
  }

  /** Permanently deletes a definition that is in the trash; its values go with it (the cascade). Returns the id. */
  purge(campaignId: string, id: string): string {
    const row = this.db.select({ deletedAt: propertyDefs.deletedAt }).from(propertyDefs).where(and(eq(propertyDefs.id, id), eq(propertyDefs.campaignId, campaignId))).get();
    if (!row) throw notFound('Property not found');
    if (row.deletedAt === null) throw badRequest('Only a deleted property can be purged');
    this.db.delete(propertyDefs).where(eq(propertyDefs.id, id)).run();
    this.linksChanged?.(campaignId, [id]);
    return id;
  }

  /** The newest `deletedAt` or `createdAt` of any definition (ms; 0 when none): the purger's clock sanity check. */
  newestActivity(): number {
    const r = this.db.select({ d: sql<number>`max(${propertyDefs.deletedAt})`, c: sql<number>`max(${propertyDefs.createdAt})` }).from(propertyDefs).get();
    return Math.max(r?.d ?? 0, r?.c ?? 0);
  }

  /** Permanently deletes every definition deleted before `cutoff` (ms), in all campaigns. Returns how many. */
  purgeExpired(cutoff: number): number {
    const rows = this.db
      .select({ id: propertyDefs.id, campaignId: propertyDefs.campaignId })
      .from(propertyDefs)
      .where(and(isNotNull(propertyDefs.deletedAt), lt(propertyDefs.deletedAt, cutoff)))
      .all();
    if (!rows.length) return 0;
    const byCampaign = new Map<string, string[]>();
    for (const r of rows) byCampaign.set(r.campaignId, [...(byCampaign.get(r.campaignId) ?? []), r.id]);
    this.db.delete(propertyDefs).where(inArray(propertyDefs.id, rows.map((r) => r.id))).run();
    for (const [campaignId, ids] of byCampaign) this.linksChanged?.(campaignId, ids);
    return rows.length;
  }

  /** Values for pages, keyed by page id then property key. */
  valuesFor(campaignId: string, pageIds: string[], h: Pick<AppDb, 'select'> = this.db): Map<string, Record<string, unknown>> {
    const out = new Map<string, Record<string, unknown>>();
    if (!pageIds.length) return out;
    const keys = new Map(this.list(campaignId).map((d) => [d.id, d.key]));
    const rows = h.select().from(pagePropertyValues).where(inArray(pagePropertyValues.pageId, pageIds)).all();
    for (const r of rows) {
      const key = keys.get(r.defId);
      if (!key) continue;
      const map = out.get(r.pageId) ?? {};
      map[key] = r.value;
      out.set(r.pageId, map);
    }
    return out;
  }

  /** Validates and stores values by key (null clears). Returns page ids referenced by pageLink values. */
  setValues(campaignId: string, pageId: string, values: Record<string, unknown>, assertPage: (id: string) => void) {
    const defs = new Map(this.list(campaignId).map((d) => [d.key, d]));
    const issues: string[] = [];
    const writes: { defId: string; value: unknown }[] = [];
    for (const [key, raw] of Object.entries(values)) {
      const def = defs.get(key);
      if (!def) {
        issues.push(`Unknown property "${key}"`);
        continue;
      }
      try {
        const value = normalizePropertyValue(def, raw);
        if (def.type === 'pageLink' && typeof value === 'string') assertPage(value);
        writes.push({ defId: def.id, value });
      } catch (err) {
        issues.push(`${def.label}: ${(err as Error).message.split('\n')[0]}`);
      }
    }
    if (issues.length) throw badRequest('Invalid property values', issues);
    this.db.transaction((tx) => {
      for (const w of writes) {
        if (w.value === null) tx.delete(pagePropertyValues).where(and(eq(pagePropertyValues.pageId, pageId), eq(pagePropertyValues.defId, w.defId))).run();
        else
          tx.insert(pagePropertyValues)
            .values({ pageId, defId: w.defId, value: w.value })
            .onConflictDoUpdate({ target: [pagePropertyValues.pageId, pagePropertyValues.defId], set: { value: w.value } })
            .run();
      }
    });
  }

  /** Page ids referenced by pageLink property values of a page. */
  linkedPages(campaignId: string, pageId: string): string[] {
    const linkDefs = this.list(campaignId).filter((d) => d.type === 'pageLink');
    const values = this.valuesFor(campaignId, [pageId]).get(pageId) ?? {};
    return linkDefs.map((d) => values[d.key]).filter((v): v is string => typeof v === 'string');
  }
}
