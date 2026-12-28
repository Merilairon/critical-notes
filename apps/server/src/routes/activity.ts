/**
 * The campaign activity feed (release 1.7, task N2.2; docs/design/activity-feed.md). One endpoint, two
 * contracts: the DM feed (the default for game masters) and the player "what's new" (the default for
 * players, or `?mode=player`). Membership is checked before anything is read — 404 for non-members, so
 * campaign ids do not leak — and a player asking for the DM feed gets a uniform 403.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { requireUser, type AppEnv } from '../auth/session';
import { forbidden, validate } from '../lib/http';
import { MAX_FEED_PAGE, type ActivityService, type FeedMode } from '../services/activity';
import type { CampaignService } from '../services/campaigns';

export function activityRoutes(deps: { campaigns: CampaignService; activity: ActivityService }) {
  const { campaigns, activity } = deps;
  const app = new Hono<AppEnv>();
  app.use('*', requireUser);
  const uid = (c: { get(key: 'user'): AppEnv['Variables']['user'] }) => c.get('user')!.id;

  // Strict integers only ('1e0', '01', '+1', '0x1', ' 1' are refused), as on the history routes.
  const feedQuery = z.object({
    mode: z.enum(['dm', 'player']).optional(),
    before: z.string().min(1).max(120).optional(),
    limit: z.preprocess((v) => (typeof v === 'string' && /^(0|[1-9]\d*)$/.test(v) ? Number(v) : v), z.number().int().min(1).max(MAX_FEED_PAGE)).optional(),
  });

  app.get('/:campaignId/activity', validate('query', feedQuery), (c) => {
    const campaignId = c.req.param('campaignId');
    const viewer = campaigns.viewer(campaignId, uid(c));
    const q = c.req.valid('query');
    const mode: FeedMode = q.mode ?? (viewer.gm ? 'dm' : 'player');
    if (mode === 'dm' && !viewer.gm) throw forbidden('Only the DM can read the campaign activity feed');
    return c.json(activity.feed(campaignId, viewer, { mode, before: q.before, limit: q.limit }));
  });

  return app;
}
