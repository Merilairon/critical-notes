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
import { performance } from 'node:perf_hooks';
import { restSpentSchema, sheetBuildSchema, sheetConditionsSchema, sheetDeathSavesSchema, sheetExhaustionSchema, visibilitySchema, type PageVisibility } from '@cn/shared';
import { requireUser, type AppEnv } from '../auth/session';
import { writeContext } from '../auth/write-context';
import { audit } from '../lib/audit';
import { badRequest, forbidden, notFound, validate, HttpError } from '../lib/http';
import { RateLimiter } from '../lib/rate-limit';
import { renderSheetPdf, PdfPagesRangeError, type PdfRenderResult } from '../pdf';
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

/**
 * The PDF export budget (task C5.3; C0.4 §7): 10 exports per minute per user. An export is the one
 * CPU-bound character route (a full PDF render, ~0.3 s for a level-1 sheet on the C5.1 measurements),
 * so a per-user burst cap is what keeps one user from monopolising the loop. Ten a minute is far above
 * any human need — one export per character per options change, four options at most in the popover —
 * while the render budget (below) bounds each individual render.
 */
const EXPORT_LIMIT = new RateLimiter(10, 60_000);

/** The C0.4 render budget: 5 s, then the export is abandoned with 503 so the loop stays free. */
export const RENDER_BUDGET_MS = 5_000;

/**
 * One render under the C0.4 budget. The renderer is deterministic and therefore synchronous between its
 * event-loop yields (it awaits only inside pdf-lib), so this is an AbortController-style deadline, not a
 * pre-emption: a `setTimeout` marker races the render and fires at the renderer's own yields — a render
 * that runs past 5 s of yielded time is cut off there — and the elapsed check afterwards catches the
 * remaining honest case, a render that blocked the loop for the whole budget (its result is then refused,
 * never served, and the payload's zod bounds keep that case pathological rather than routine). What no
 * single-process synchronous renderer can do is take the CPU back mid-turn; the rate limit plus the
 * payload limits are the safety net around that (C0.4 §9), not this race.
 */
export async function renderWithDeadline(
  render: () => Promise<PdfRenderResult>,
  budgetMs: number = RENDER_BUDGET_MS,
): Promise<PdfRenderResult> {
  let marker: ReturnType<typeof setTimeout> | undefined;
  const overdue = new Promise<never>((_, reject) => {
    marker = setTimeout(() => reject(new HttpError(503, 'The PDF took too long to render; try again')), budgetMs);
    marker.unref();
  });
  const started = performance.now();
  try {
    const result = await Promise.race([render(), overdue]);
    if (performance.now() - started > budgetMs) throw new HttpError(503, 'The PDF took too long to render; try again');
    return result;
  } finally {
    clearTimeout(marker);
  }
}

/**
 * The download's file name (task C5.3): the character's name, made safe for a header and for a file
 * system — ASCII-only (accents fold, everything else is dropped), no path or quote characters, no
 * leading dot, spaces folded to hyphens, capped. The `filename*` half carries the title's control-stripped
 * UTF-8 form for browsers that honour it, percent-encoded so the header stays one safe token.
 */
export function sheetPdfFileName(title: string): { ascii: string; utf8: string } {
  const ascii =
    title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9 ._-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+/, '')
      .slice(0, 60)
      .replace(/[-.]+$/, '') || 'character';
  // Control characters and DEL out by code point (a control-character regex trips the lint guard), then
  // the same name-safety: no separators, no leading dots, capped
  const utf8Name = Array.from(title)
    .filter((ch) => {
      const cp = ch.codePointAt(0)!;
      return cp > 31 && cp !== 127;
    })
    .join('')
    .trim()
    .replace(/[/\\]+/g, '')
    .replace(/^[.]+/, '');
  const utf8 = encodeURIComponent(Array.from(utf8Name).slice(0, 60).join(''));
  return { ascii: `${ascii}.pdf`, utf8 };
}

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
  rest: restSpentSchema.optional(),
});

const levelUpPreviewInput = z.object({ classUid: z.string().min(1).max(300) });

/** C4.2: the sheet revision the client saw, and the page revision of the level-up being undone (the log entry's stamp). */
const levelUpUndoInput = z.object({
  revision: z.number().int().min(1),
  levelUpRevision: z.number().int().min(1),
});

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
  /** The cantrip replacement (1.6.3, D42 as amended by D45–D47): one uid, the cantrip being replaced (the engine gates it). */
  spellsCantripsRemove: z.array(z.string().max(300)).max(1).optional(),
  spellsKnown: z.array(z.string().max(300)).max(100).optional(),
  /** The "Replace one" swap (1.6.2, D39/C7.6): one uid, the known spell being replaced (the engine gates it). */
  spellsKnownRemove: z.array(z.string().max(300)).max(1).optional(),
  spellsPrepared: z.array(z.string().max(300)).max(100).optional(),
  /** The wholesale prepared list of a level-locked caster (the engine refuses it for a restLong caster). */
  spellsPreparedSet: z.array(z.string().max(300)).max(100).optional(),
  invocations: z.array(z.string().max(300)).max(20).optional(),
  pact: z.string().max(300).optional(),
  fightingStyle: z.string().max(100).optional(),
});

const levelUpInput = z.object({ revision: z.number().int().min(1), choices: levelUpChoicesInput });

/** C3.4: the rest a character takes — the type decides the recovery, the revision is the stale-write check.
 * 1.6.2 (D37): a long rest may carry an optional wholesale `prepared` list (the re-prepare rides the same
 * transaction); a short rest refuses it (400).
 * 1.6.3 (D41): or `preparedByClass` — wholesale per-class lists under the per-class gate, bounded like the
 * standalone re-prepare input (one to twenty class lists; classes not sent keep their stored lists). */
const restInput = z.object({
  type: z.enum(['short', 'long']),
  revision: z.number().int().min(1),
  prepared: z.array(z.string().max(300)).max(100).optional(),
  preparedByClass: z
    .record(z.string().max(300), z.array(z.string().max(300)).max(100))
    .refine((r) => Object.keys(r).length >= 1 && Object.keys(r).length <= 20, 'one to twenty class lists')
    .optional(),
  /** 1.6.3 (D45): a long rest may carry an optional wholesale `cantrips` list — the surveyed long-rest
   * cantrip replacement (the Wizard's Cantrip Formulas) rides the same transaction, gated by the engine's
   * class-data marker; a short rest refuses it (400). */
  cantrips: z.array(z.string().max(300)).max(20).optional(),
});

/** 1.6.3 (D41/OD3): the standalone re-prepare — wholesale per-class prepared lists under the shared
 *  per-class gate, no rest taken. The MCP reprepare_character tool's write path. One to twenty class
 *  lists (a character has at most twenty classes), each bounded like the build schema's lists. */
const reprepareInput = z.object({
  revision: z.number().int().min(1),
  /** The legacy flat key, declared so a client sending it is SEEN and refused honestly in the service
   *  (the rest route's both-shapes 400) — never silently stripped by the validator. */
  prepared: z.array(z.string().max(300)).max(100).optional(),
  preparedByClass: z
    .record(z.string().max(300), z.array(z.string().max(300)).max(100))
    .refine((r) => Object.keys(r).length >= 1 && Object.keys(r).length <= 20, 'one to twenty class lists'),
});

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

  // region Rest (C3.4): one write path, the same permission as every sheet write; deliberately off the MCP allowlist

  app.post('/:campaignId/pages/:pageId/rest', sheetBodyLimit, validate('json', restInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    const input = c.req.valid('json');
    const { sheet, reprepare } = characters.rest(ctx.campaignId, ctx.viewer, pageId, input, writeContext(c, 'character', !ctx.viewer.gm), ctx.policy);
    audit('character.rested', {
      campaignId: ctx.campaignId,
      pageId,
      actor: uid(c),
      type: input.type,
      ...(reprepare !== 'none' ? { reprepared: true, warned: reprepare === 'warned' } : {}),
    });
    return c.json({ sheet });
  });

  // endregion

  // region Re-prepare (1.6.3, D41/OD3): the standalone per-class write path — no rest taken. The MCP
  // reprepare_character tool's route; the web's standalone editor saves through this route too (C8.4).

  app.post('/:campaignId/pages/:pageId/reprepare', sheetBodyLimit, validate('json', reprepareInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    const input = c.req.valid('json');
    const sheet = characters.reprepare(ctx.campaignId, ctx.viewer, pageId, input, writeContext(c, 'character', !ctx.viewer.gm), ctx.policy);
    audit('character.reprepared', { campaignId: ctx.campaignId, pageId, actor: uid(c), classes: Object.keys(input.preparedByClass) });
    return c.json({ sheet });
  });

  // endregion

  // region Level-up (the plan is pure and rate-limited; apply is a transactional write with a `level_up` revision)

  app.post('/:campaignId/pages/:pageId/level-up/preview', sheetBodyLimit, validate('json', levelUpPreviewInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    PREVIEW_LIMIT.hit(uid(c));
    // C4.2: the plan rides with the running-combat flag, so the wizard can warn when a level-up starts
    // mid-combat (warn only, never a block — D11's culture)
    return c.json({ plan: characters.preview(ctx.campaignId, pageId, c.req.valid('json').classUid, ctx.policy), inRunningCombat: characters.inRunningCombat(ctx.campaignId, pageId) });
  });

  app.post('/:campaignId/pages/:pageId/level-up', sheetBodyLimit, validate('json', levelUpInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    const sheet = characters.levelUp(ctx.campaignId, ctx.viewer, pageId, c.req.valid('json'), writeContext(c, 'level_up', !ctx.viewer.gm), ctx.policy);
    audit('character.level_up', { campaignId: ctx.campaignId, pageId, actor: uid(c) });
    return c.json({ sheet });
  });

  // C4.2: undo of the LATEST level-up only — a new `character_undo` history revision that restores the
  // pre-level-up build/derived/log and the facet write-through, keeping play state (tracking, GM notes)
  // and the tracker's hpCurrent exactly as they are. The same permission as the level-up itself.
  app.post('/:campaignId/pages/:pageId/level-up/undo', sheetBodyLimit, validate('json', levelUpUndoInput), (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    canEditSheet(ctx, pageId);
    const sheet = characters.undoLevelUp(ctx.campaignId, ctx.viewer, pageId, c.req.valid('json'), writeContext(c, 'character_undo', !ctx.viewer.gm), ctx.policy);
    audit('character.level_up_undone', { campaignId: ctx.campaignId, pageId, actor: uid(c) });
    return c.json({ sheet });
  });

  // endregion

  // region PDF export (task C5.3): the sheet as a download, under the sheet's read permission
  //
  // `GET .../pages/:pageId/sheet.pdf?size=a4|letter&pages=all|1|1-2|3&descriptions=on|off` — the popover
  // contract of C0.5 §8 (D21). Defaults: a4, all, on (D12). The same read permission as the sheet read
  // (a viewer exports what they can see), the player projection applied before the render (the exported
  // payload carries no `gmNotes` for a player), the renderer consumes the stored derived snapshot, and
  // the `pages` range is clamped server-side to the render's real page count — a range that clamps to
  // nothing (page 3 on a character with no spellcasting) is the renderer's `PdfPagesRangeError`, answered
  // 400 with its readable message. Never on the MCP allowlist: a file download is not a tool surface.

  app.get('/:campaignId/pages/:pageId/sheet.pdf', async (c) => {
    const ctx = member(c);
    const pageId = c.req.param('pageId');
    if (!ctx.viewer.gm && !ctx.visible.has(pageId)) throw notFound('Page not found');
    const size = c.req.query('size') ?? 'a4';
    if (size !== 'a4' && size !== 'letter') throw badRequest('The size must be "a4" or "letter"');
    const descriptions = c.req.query('descriptions') ?? 'on';
    if (descriptions !== 'on' && descriptions !== 'off') throw badRequest('The descriptions option must be "on" or "off"');
    // Spent before the export itself: a request that reaches this point and then fails (an export error, an
    // abandoned render) has still consumed the budget, so repeated failing renders stay rate-limited too.
    // Requests refused earlier — an invisible page, a bad size or descriptions value — never reach the hit
    // and spend nothing (G4.1 corrected the comment that listed them here).
    EXPORT_LIMIT.hit(uid(c));
    const { title, sheet } = characters.exportSheet(ctx.campaignId, ctx.viewer, pageId, ctx.policy);
    let rendered: PdfRenderResult;
    try {
      rendered = await renderWithDeadline(() => renderSheetPdf(sheet, { size, pages: c.req.query('pages') ?? 'all', descriptions }));
    } catch (err) {
      if (err instanceof PdfPagesRangeError) throw badRequest(err.message);
      throw err;
    }
    audit('character.sheet_exported', { campaignId: ctx.campaignId, pageId, actor: uid(c) });
    const name = sheetPdfFileName(title);
    return c.body(rendered.bytes as unknown as ArrayBuffer, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${name.ascii}"; filename*=UTF-8''${name.utf8}`,
      'cache-control': 'no-store',
    });
  });

  // endregion

  return app;
}
