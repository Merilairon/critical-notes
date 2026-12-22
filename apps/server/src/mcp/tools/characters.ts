/** Characters (task C6.1): the sheet read (the web's projection) and the level-up through the same validator. */
import { z } from 'zod';
import { path } from '../api';
import type { Tools } from '../tools';
import { campaignId } from './campaign';

const pageId = z.string().min(1).max(64).describe('Character page id (from get_campaign or search_pages: a page of type pc)');

/**
 * The level-up choices: exactly the web endpoint's input (routes/characters.ts `levelUpChoicesInput`), no more.
 * The same validator runs, so an assistant cannot create an illegal character; a technical error returns its
 * error list and changes nothing. D11's warn-only culture is unchanged: a rule violation saves with its
 * warnings on the sheet. There is no GM-override input (D11 dropped the override path).
 */
const choices = z.object({
  classUid: z.string().min(1).max(300).describe('The class to advance in (or to start), e.g. "class:fighter|phb"'),
  hp: z.object({ method: z.enum(['average', 'roll', 'manual']), value: z.number().int().min(0).max(9999).optional() }).optional().describe('The hit-point method; manual needs value'),
  subclassUid: z.string().max(300).optional().describe('When the level grants a subclass choice'),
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
  spellsPreparedSet: z.array(z.string().max(300)).max(100).optional().describe('The wholesale prepared list of a level-locked caster'),
  invocations: z.array(z.string().max(300)).max(20).optional(),
  pact: z.string().max(300).optional(),
  fightingStyle: z.string().max(100).optional(),
});

export function characterTools(t: Tools) {
  t.read(
    'get_character_sheet',
    'Read a character sheet',
    "A character's structured sheet: the build, the derived numbers, the level-up log and the play state (death saves, conditions, exhaustion, concentration), with the revision a level-up needs. The same projection as the web: a player never receives the GM notes. sheet is null for a character page without a structured sheet; drift marks a sheet whose stored numbers no longer match the rules data.",
    z.object({ campaignId, pageId }),
    async ({ campaignId: cid, pageId: pid }) => {
      const res = await t.api.get<{ sheet: unknown; drift: boolean }>(path`/api/campaigns/${cid}/pages/${pid}/sheet`);
      return { data: res };
    },
  );

  t.write(
    'level_up_character',
    'Level up a character',
    "Applies one level-up through the same validator as the web wizard: read the sheet first for its revision, then send the choices the level grants (class, hit points, subclass, feat or ASI, spells…). A technical error returns the validator's error list and changes nothing; a stale revision is refused — read the sheet again. The same permission as the web: the GM, or the character's own player.",
    z.object({
      campaignId,
      pageId,
      revision: z.number().int().min(1).describe('The sheet revision from get_character_sheet'),
      choices,
    }),
    async (a) => {
      const res = await t.api.post<{ sheet: unknown }>(path`/api/campaigns/${a.campaignId}/pages/${a.pageId}/level-up`, { revision: a.revision, choices: a.choices });
      return { data: res };
    },
  );

  t.write(
    'reprepare_character',
    "Re-prepare a character's spells",
    "Sets a character's prepared spell lists WITHOUT taking a rest (no slots or hit dice recover). preparedByClass maps each prepared-casting class uid — from the sheet's derived spellcasting classes — to its WHOLESALE prepared uid list; send every class whose list changes, classes not sent keep their stored lists, and an empty list clears that class. The same per-class gate as the web: a class whose list changes only at level-up is refused, and a class the build does not have is refused. Rule findings (an over-count list) save with their warnings riding the sheet — warn only. Read the sheet first for its revision; a stale revision is refused — read it again. The same permission as the web: the GM, or the character's own player. Reversible by another call, so there is no confirm gate.",
    z.object({
      campaignId,
      pageId,
      revision: z.number().int().min(1).describe('The sheet revision from get_character_sheet'),
      preparedByClass: z
        .record(z.string().max(300), z.array(z.string().max(300)).max(100))
        .refine((r) => Object.keys(r).length >= 1 && Object.keys(r).length <= 20, 'one to twenty class lists')
        .describe('Class uid -> that class\'s wholesale prepared spell uids, e.g. { "class:cleric|phb": ["spell:guiding bolt|phb"] }'),
    }),
    async (a) => {
      const res = await t.api.post<{ sheet: unknown }>(path`/api/campaigns/${a.campaignId}/pages/${a.pageId}/reprepare`, {
        revision: a.revision,
        preparedByClass: a.preparedByClass,
      });
      return { data: res };
    },
  );
}
