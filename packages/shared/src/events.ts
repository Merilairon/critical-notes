/**
 * Campaign event stream (`GET /api/campaigns/:cid/events`): payloads are pointers ("refetch this page"), never content.
 * See docs/design/reveal.md. The web app parses every frame with these strict schemas and ignores anything else.
 */
import * as z from 'zod';

/** Most block ids one `block-revealed` event names; the page refetch covers the rest. */
export const MAX_REVEALED_BLOCK_IDS = 20;

export const pageSharedEvent = z.strictObject({ pageId: z.string().min(1) });
export const blockRevealedEvent = z.strictObject({
  pageId: z.string().min(1),
  blockIds: z.array(z.string().min(1)).max(MAX_REVEALED_BLOCK_IDS),
});
export const helloEvent = z.strictObject({ replayed: z.boolean() });
export const byeEvent = z.strictObject({ reason: z.enum(['restart', 'evicted', 'access']) });
/** A committed sheet or tracking write (release 1.5, C0.4 §5): same pointer shape as `page-shared`. */
export const pageUpdatedEvent = z.strictObject({ pageId: z.string().min(1) });

export type PageSharedEvent = z.infer<typeof pageSharedEvent>;
export type BlockRevealedEvent = z.infer<typeof blockRevealedEvent>;
export type PageUpdatedEvent = z.infer<typeof pageUpdatedEvent>;

/** Events that carry data and an `id:`; the control events are `hello`, `ping`, `resync` and `bye`. */
export const CAMPAIGN_EVENT_KINDS = ['page-shared', 'block-revealed', 'page-updated'] as const;
export type CampaignEventKind = (typeof CAMPAIGN_EVENT_KINDS)[number];
