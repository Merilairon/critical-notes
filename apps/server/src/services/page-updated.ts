/**
 * `page-updated` for every committed page write (release 1.7, task N2.4, owner decision D62): one pointer
 * event per page per committed flush, published from the pages commit hook after the outermost transaction
 * committed. The payload is a pointer (`{pageId}`), never content.
 *
 * Audiences (docs/design/reveal.md section 3, enforced again at delivery in `EventStreamHub.allowed`):
 * - A character sheet write keeps its C0.4 §5 audience — the page's visible players — so a player sees their
 *   own sheet live.
 * - A regular page edit (body, title, visibility, viewers) is GM-only: the `gm` flag admits game masters and
 *   the empty audience admits no player, so players keep today's live picture (page-shared / block-revealed
 *   only). This is D62's signed shape.
 *
 * Game masters receive every event through the `gm` flag, including sheet writes on pages no player can see
 * (the old character-service emitter stayed silent for those; D62's "every committed page write" covers them).
 * This service replaces the character service's sheet-only emitter, so exactly one publisher owns the event
 * and a character write still emits exactly once per flush.
 *
 * Honest limit (G10.1 review): trash, restore and move writes do not pass through the pages commit hook, so
 * they emit no `page-updated` (pre-existing no-event behavior — the activity feed still records them, only
 * live arrival is silent). "Every committed page write" covers the create/update paths that run through the hook.
 */
import { eq } from 'drizzle-orm';
import { campaignMembers } from '../db/schema';
import type { AppDb } from '../db';
import type { CampaignEventBus } from './event-bus';
import type { PageChange } from './pages';
import { viewerOf, type VisibilityService } from './visibility';

export class PageUpdatedService {
  constructor(private readonly deps: { db: AppDb; visibility: VisibilityService; bus: CampaignEventBus }) {}

  /** Entry point for `PageService.onCommitted`: one flush (possibly several pages, several campaigns). */
  handleCommitted(changes: PageChange[]): void {
    // Several writes to one page in one flush are one event: the first `before`, the last `after`
    const merged = new Map<string, PageChange>();
    for (const c of changes) {
      const prev = merged.get(c.pageId);
      merged.set(c.pageId, prev ? { ...c, before: prev.before } : c);
    }
    for (const change of merged.values()) this.publish(change);
  }

  private publish(change: PageChange): void {
    const { campaignId, pageId, before, after } = change;
    const sheetChanged = JSON.stringify(before?.sheet ?? null) !== JSON.stringify(after.sheet ?? null);
    let audience: ReadonlySet<string> = new Set();
    if (sheetChanged) {
      // C0.4 §5: the sheet's visible players keep their live picture
      const players = this.deps.db
        .select({ userId: campaignMembers.userId })
        .from(campaignMembers)
        .where(eq(campaignMembers.campaignId, campaignId))
        .all()
        .map((m) => m.userId);
      audience = new Set(players.filter((userId) => this.deps.visibility.canSee(campaignId, viewerOf(userId, 'player'), pageId)));
    }
    this.deps.bus.publish(campaignId, { kind: 'page-updated', pageId, audience, gm: true });
  }
}
