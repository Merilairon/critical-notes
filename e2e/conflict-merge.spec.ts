/**
 * Edit-conflict merge (release 1.7, task I4.2, D55; design docs/design/conflict-merge.md §5): two DM
 * contexts edit the same page with disjoint blocks — the second save hits the 409 and rebases inline,
 * both edits kept, no reload, no banner. This is the DM-path proof I4.2 requires (the server takes a DM's
 * merged save as an ordinary whole-document PATCH; only player saves go through mergePlayerEdit).
 *
 * Scenario 1 of the acceptance scenario; I4.3 extends this spec with the yours/theirs resolution and the
 * DM + MCP-token legs. Since N2.4 (D62) a page edit does publish a live page-updated, but the page editor
 * does not refetch on that signal (only the activity feed and an open sheet consume it), so the second
 * editor still provably holds the stale revision — the 409 is guaranteed, not raced.
 */
import { expect, test } from '@playwright/test';
import { api, dmState, editor, newPage, saved, sharedPage } from './support';

const shared = sharedPage();
let campaignId: string;
let pageId: string;

const doc = (blocks: object[]) => ({ schemaVersion: 1, type: 'doc', content: blocks });
const para = (id: string, text: string) => ({ type: 'paragraph', attrs: { id }, content: [{ type: 'text', text }] });

test('the DM prepares a page two DMs will edit', async () => {
  const { page } = shared;
  campaignId = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Conflict merge at the table', ruleset: '2014' })).id;
  pageId = (
    await api<{ id: string }>(page, 'POST', `/api/campaigns/${campaignId}/pages`, {
      title: 'Shared notes',
      type: 'handout',
      visibility: 'all',
      body: doc([para('a', 'Alpha original'), para('b', 'Beta original')]),
    })
  ).id;
});

test('two DM contexts, disjoint blocks: the second save rebases inline and keeps both edits (I4.2)', async ({ browser }) => {
  const errors: string[] = [];
  const second = await newPage(browser, dmState(), errors); // a second DM browser (the same account)
  const first = shared.page;
  await first.goto(`/c/${campaignId}/p/${pageId}`);
  await second.goto(`/c/${campaignId}/p/${pageId}`);
  const edFirst = editor(first);
  const edSecond = editor(second);
  await expect(edFirst.getByText('Alpha original')).toBeVisible();
  await expect(edSecond.getByText('Beta original')).toBeVisible();

  // DM B edits block b and saves first
  await edSecond.locator('p', { hasText: 'Beta original' }).click();
  await second.keyboard.press('End');
  await second.keyboard.type(' Beta edited by B.');
  await saved(second);

  // DM A's editor still holds the pre-B document (a page edit emits no live event until N2.4), so A's
  // autosave carries the stale revision and hits the 409
  await expect(edFirst.getByText('Beta edited by B.')).toHaveCount(0);
  await edFirst.locator('p', { hasText: 'Alpha original' }).click();
  await first.keyboard.press('End');
  await first.keyboard.type(' Alpha edited by A.');
  await saved(first);

  // The inline rebase merged A's typing onto B's revision: both edits in A's editor and on the server,
  // no conflict banner, no reload
  await expect(edFirst.getByText('Alpha edited by A.')).toBeVisible();
  await expect(edFirst.getByText('Beta edited by B.')).toBeVisible();
  await expect(first.getByText('Someone else changed this page')).toHaveCount(0);
  await expect(first.getByText('Same block changed on both sides')).toHaveCount(0);
  const stored = JSON.stringify((await api<{ body: unknown }>(first, 'GET', `/api/campaigns/${campaignId}/pages/${pageId}`)).body);
  expect(stored).toContain('Alpha edited by A.');
  expect(stored).toContain('Beta edited by B.');
  expect(errors.splice(0), 'errors in the second DM browser').toEqual([]);
  await second.context().close();
});
