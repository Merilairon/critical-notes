/**
 * Character routes (task C2.2; docs/design/character-sheet.md §6): create a character, read/update a sheet,
 * level-up preview/apply, and the builder's options — all under `/api/campaigns/:campaignId`.
 *
 * Permissions (D9/D14, enforced with the campaign service and the visibility service, matching the page routes):
 * game masters do everything; a player creates only for themselves (cap 3, the campaign's
 * `players_can_create_characters` switch), and edits/builds/levels/tracks only their own character; anyone who can
 * read a PC page may read its sheet — minus `gmNotes` (the player projection); anonymous requests are refused by
 * `requireUser` and non-members see the campaign as not found, exactly like the other campaign routes.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { sheetBuildSchema, sheetConditionsSchema, sheetDeathSavesSchema, sheetExhaustionSchema, visibilitySchema, type PageVisibility } from '@cn/shared';
import { requireUser, type AppEnv } from '../auth/session';
import { writeContext } from '../auth/write-context';
import { audit } from '../lib/audit';
import { badRequest, forbidden, notFound, validate } from '../lib/http';
import { RateLimiter } from '../lib/rate-limit';
import type { CampaignService } from '../services/campaigns';
import type { CharacterService, SheetUpdateInput } from '../services/characters';
import type { VisibilityService, Viewer } from '../services/visibility';

/**
 * Room for a maximally detailed bounded sheet (the zod tree limits cap every string and array); the campaign import
 * limit is 20 MB, so a sheet write's slice of a request body is far smaller than this.
 */
const MAX_SHEET_BODY_BYTES = 512 * 1024;

/** The level-up preview is a pure computation, but a plan is a full grant/choice list: bound the ask rate per user. */
const PREVIEW_LIMIT = new RateLimiter(30, 60_000);

const trackingInput = z
  .object({
    deathSaves: sheetDeathSavesSchema,
    conditions: sheetConditionsSchema,
    exhaustion: sheetExhaustionSchema,
    concentration: z.string().max(200),
  })
  .partial();

const createCharacterInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  parentId: z.string().max(64).nullable().optional(),
  visibility: visibilitySchema.optional(),
  icon: z.string().max(16).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(30).optional(),
  build: sheetBuildSchema,
  playerUserId: z.string().max(64).nullable().optional(),
  gmNotes: z.string().max(2000).optional(),
});

const sheetUpdateInput = z.object({
  revision: z.number().int().min(1),
  build: sheetBuildSchema.optional(),
  gmNotes: z.string().max(2000).optional(),
  tracking: trackingInput.optional(),
});

const levelUpPreviewInput = z.object({ classUid: z.string().min(1).max(300) });

const levelUpChoicesInput = z.object({
  classUid: z.string().min(1).max(300),
  hp: z.object({ method: z.enum(['average', 'roll', 'manual']), value: z.number().int().min(0).max(9999).optional() }).optional(),
  subclassUid: z.string().max(300).optional(),
  feat: z
    .object({
      uid: z.string().max(300).optional(),
      name: z.string().max(200).optional(),
      scores: z.array(z.object({ ability: z.string().max(10), amount: z.number().int().min(-10).max(10) })).max(6).optional(),
    })
    .optional(),
  asi: z.array(z.object({ ability: z.string().max(10), amount: z.number().int().min(-10).max(10) })).max(6).optional(),
  cantrips: z.array(z.string().max(300)).max(20).optional(),
  spellsKnown: z.array(z.string().max(300)).max(100).optional(),
  spellsPrepared: z.array(z.string().max(300)).max(100).optional(),
  invocations: z.array(z.string().max(300)).max(20).optional(),
  pact: z.string().max(300).optional(),
  fightingStyle: z.string().max(100).optional(),
});

const levelUpInput = z.object({ revision: z.number().int().min(1), choices: levelUpChoicesInput });

const sheetBodyLimit = bodyLimit({
  maxSize: MAX_SHEET_BODY_BYTES,
  onError: () => {
    throw badRequest('That character sheet is too large to save');
  },
});

/** What the member routes share: the asking member, the campaign's policy, and the pages they may see. */
interface MemberCtx {
  campaignId: string;
  campaign: { id: string; ruleset: string; playersCanCreateCharacters: boolean };
  viewer: Viewer;
  policy: Parameters<CharacterService['options']>[0];
  visible: ReadonlySet<string>;
}

export function characterRoutes(deps: { campaigns: CampaignService; characters: CharacterService; visibility: VisibilityService }) {
  const { campaigns, characters, visibility } = deps;
  const app = new Hono<AppEnv>();
  app.use('*', requireUser);
  const uid = (c: { get(key: 'user'): AppEnv['Variables']['user'] }) => c.get('user')!.id;
  /** The member asking (404 for anyone else, like every campaign route), plus their policy and visible pages. */
  const member = (c: { get(key: 'user'): AppEnv['Variables']['user']; req: { param(k: string): string } }): MemberCtx => {
    const campaignId = c.req.param('campaignId');
    const viewer = campaigns.viewer(campaignId, uid(c));
    return {
      campaignId,
      campaign: campaigns.access(campaignId, uid(c)).campaign,
      viewer,
      policy: campaigns.policy(campaignId, uid(c)),
      visible: visibility.visiblePageIds(campaignId, viewer),
    };
  };

  /** The write permission of every sheet route (D9/D14): game masters, and the character's own player. */
  const canEditSheet = ({ campaignId, viewer, visible }: MemberCtx, pageId: string) => {
    if (viewer.gm || visibility.canEdit(campaignId, viewer, pageId)) return;
    if (visible.has(pageId)) throw forbidden('Only the GM or the character\u2019s player can change this sheet');
    throw notFound('Page not found');
  };

  // region Create (D9: GM always; a player for themselves, within the cap, while the switch is on)

  app.post('/:campaignId/characters', sheetBodyLimit, validate('json', createCharacterInput), (c) => {
    const ctx = member(c);
    const input = c.req.valid('json');
    if (!ctx.viewer.gm) {
      if (input.playerUserId !== undefined && input.playerUserId !== null && input.playerUserId !== uid(c)) {
        throw forbidden('A player can only create their own character');
      }
      if (input.visibility !== undefined && (input.visibility as PageVisibility) !== 'all') {
        throw forbidden('Only the DM chooses who may see a page');
      }
      // The GM-only sheet field is refused at creation exactly as at update (`updateSheet` below)
      if (input.gmNotes !== undefined) throw forbidden('The GM notes are for the GM');
      // No existence oracle: a parent the player cannot see is answered like one that does not exist
      // (the same message `assertPageInCampaign` gives the player edit path)
      if (input.parentId && !ctx.visible.has(input.parentId)) throw badRequest(`Linked page ${input.parentId} not found in this campaign`);
    }
    const { page, sheet } = characters.create(ctx.campaignId, ctx.viewer, input, writeContext(c, 'character', !ctx.viewer.gm), ctx.policy, ctx.campaign);
    audit('character.created', { campaignId: ctx.campaignId, pageId: (page as { id: string }).id, actor: uid(c), ruleset: ctx.campaign.ruleset });
    campaigns.touch(ctx.campaignId);
    return c.json({ page, sheet }, 201);
  });

  // endregion

  // region Options (what the builder may offer; identifiers only, never rule text)

  app.get('/:campaignId/options', (c) => {
    const { campaignId, policy } = member(c);
    const classUid = c.req.query('classUid')?.trim() || null;
    return c.json({ ...characters.options(policy, classUid), campaignId });
  });

  // endregion

  // region The sheet (read; update: build edits and D14 tracking, one route, one write path)

  app.get('/:campaignId/pages/:pageId/sheet', (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    if (!ctx.viewer.gm && !ctx.visible.has(pageId)) throw notFound('Page not found');
    return c.json(characters.read(ctx.campaignId, ctx.viewer, pageId, ctx.policy));
  });

  const updateSheet = (c: Context<AppEnv>, input: SheetUpdateInput) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId')!;
    canEditSheet(ctx, pageId);
    if (!ctx.viewer.gm && input.gmNotes !== undefined) throw forbidden('The GM notes are for the GM');
    const sheet = characters.update(ctx.campaignId, ctx.viewer, pageId, input, writeContext(c, 'character', !ctx.viewer.gm), ctx.policy, ctx.campaign);
    audit('character.sheet_updated', { campaignId: ctx.campaignId, pageId, actor: uid(c), tracking: input.tracking !== undefined && input.build === undefined });
    return c.json({ sheet });
  };
  app.patch('/:campaignId/pages/:pageId/sheet', sheetBodyLimit, validate('json', sheetUpdateInput), (c) => updateSheet(c, c.req.valid('json')));
  app.put('/:campaignId/pages/:pageId/sheet', sheetBodyLimit, validate('json', sheetUpdateInput), (c) => updateSheet(c, c.req.valid('json')));

  // endregion

  // region Level-up (the plan is pure and rate-limited; apply is a transactional write with a `level_up` revision)

  app.post('/:campaignId/pages/:pageId/level-up/preview', sheetBodyLimit, validate('json', levelUpPreviewInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    PREVIEW_LIMIT.hit(uid(c));
    return c.json({ plan: characters.preview(ctx.campaignId, pageId, c.req.valid('json').classUid, ctx.policy) });
  });

  app.post('/:campaignId/pages/:pageId/level-up', sheetBodyLimit, validate('json', levelUpInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    const sheet = characters.levelUp(ctx.campaignId, ctx.viewer, pageId, c.req.valid('json'), writeContext(c, 'level_up', !ctx.viewer.gm), ctx.policy);
    audit('character.level_up', { campaignId: ctx.campaignId, pageId, actor: uid(c) });
    return c.json({ sheet });
  });

  // endregion

  return app;
}
