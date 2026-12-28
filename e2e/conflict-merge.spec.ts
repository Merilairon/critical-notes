/**
 * Edit-conflict merge (release 1.7, tasks I4.2/I4.3, D55+D56; design docs/design/conflict-merge.md §5).
 * Scenario 1 (I4.2): two DM contexts edit the same page with disjoint blocks — the second save hits the 409
 * and rebases inline, both edits kept, no reload, no banner. This is the DM-path proof I4.2 requires (the
 * server takes a DM's merged save as an ordinary whole-document PATCH; only player saves go through
 * mergePlayerEdit).
 *
 * Scenarios 2-3 (I4.3): both DMs touch the same blocks — the banner shows the per-block yours/theirs view
 * and each choose button resolves it; a DM and a real write token over /mcp race — the token gets the
 * honest 409 and the DM's UI is unaffected. Scenario 4 (the player rebase path stays green) rides the
 * existing player specs, unmodified. Phone and axe legs cover the new banner.
 *
 * Since N2.4 (D62) a page edit does publish a live page-updated, but the page editor does not refetch on
 * that signal (only the activity feed and an open sheet consume it), so the second editor still provably
 * holds the stale revision — the 409 is guaranteed, not raced.
 */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { api, BASE_URL, dmState, editor, newPage, saved, sharedPage } from './support';
import { expectNoSidewaysScroll } from './phone-checks';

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

  // DM A's editor still holds the pre-B document (the page editor does not refetch on page-updated), so A's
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

test('both DMs touch the same blocks: the banner shows yours/theirs and each choose button resolves it (I4.3)', async ({ browser }) => {
  const errors: string[] = [];
  const second = await newPage(browser, dmState(), errors); // DM B, the same account
  const first = shared.page; // DM A
  const bothId = (
    await api<{ id: string }>(first, 'POST', `/api/campaigns/${campaignId}/pages`, {
      title: 'Both sides notes',
      type: 'handout',
      visibility: 'all',
      body: doc([para('a', 'Alpha original'), para('b', 'Beta original')]),
    })
  ).id;
  await first.goto(`/c/${campaignId}/p/${bothId}`);
  await second.goto(`/c/${campaignId}/p/${bothId}`);
  const edFirst = editor(first);
  const edSecond = editor(second);
  await expect(edFirst.getByText('Alpha original')).toBeVisible();
  await expect(edSecond.getByText('Beta original')).toBeVisible();

  // DM B edits both blocks and saves first (revision 1 → 2)
  await edSecond.locator('p', { hasText: 'Alpha original' }).click();
  await second.keyboard.press('End');
  await second.keyboard.type(' Alpha B version.');
  await edSecond.locator('p', { hasText: 'Beta original' }).click();
  await second.keyboard.press('End');
  await second.keyboard.type(' Beta B version.');
  await saved(second);

  // DM A's editor still holds revision 1; A edits the same two blocks — one autosave, one 409, one parked rebase
  await edFirst.locator('p', { hasText: 'Alpha original' }).click();
  await first.keyboard.press('End');
  await first.keyboard.type(' Alpha A version.');
  await edFirst.locator('p', { hasText: 'Beta original' }).click();
  await first.keyboard.press('End');
  await first.keyboard.type(' Beta A version.');
  const banner = first.getByText('Same block changed on both sides');
  await expect(banner).toBeVisible();

  // The per-block yours/theirs view: both versions of each block, with the choose buttons. The word diff
  // wraps the changed words in ins/del with sr-only labels, so assert the changed words, not whole sentences
  const cardA = first.locator('[data-conflict-block="a"]');
  const cardB = first.locator('[data-conflict-block="b"]');
  await expect(cardA).toContainText('Yours');
  await expect(cardA).toContainText('Theirs');
  await expect(cardA).toContainText('Alpha original');
  await expect(cardA).toContainText('A version.');
  await expect(cardA).toContainText('B version.');
  await expect(cardB).toContainText('Beta original');
  await expect(cardB).toContainText('A version.');
  await expect(cardB).toContainText('B version.');

  // Choose mine on block a: not every block has a choice yet, so the banner stays and nothing saves
  await cardA.locator('button', { hasText: 'Choose mine' }).click();
  await expect(banner).toBeVisible();
  await expect(cardA).toContainText('Your version kept');

  // Choose theirs on block b: every block has a choice, the rebase re-runs and saves the resolved document
  await cardB.locator('button', { hasText: 'Choose theirs' }).click();
  await expect(banner).toHaveCount(0);
  await saved(first);
  await expect(edFirst.getByText('Alpha A version')).toBeVisible();
  await expect(edFirst.getByText('Beta B version')).toBeVisible();

  // The server holds the resolved document: A's version of a, B's version of b
  const stored = JSON.stringify((await api<{ body: unknown }>(first, 'GET', `/api/campaigns/${campaignId}/pages/${bothId}`)).body);
  expect(stored).toContain('Alpha A version');
  expect(stored).toContain('Beta B version');
  expect(stored).not.toContain('Alpha B version');
  expect(stored).not.toContain('Beta A version');
  expect(errors.splice(0), 'errors in the second DM browser').toEqual([]);
  await second.context().close();
});

test('a DM and a write token over /mcp race: the token gets the honest 409, the DM UI is unaffected (I4.3)', async () => {
  const { page } = shared;
  const raceId = (
    await api<{ id: string }>(page, 'POST', `/api/campaigns/${campaignId}/pages`, {
      title: 'Race notes',
      type: 'handout',
      visibility: 'all',
      body: doc([para('r', 'Race original')]),
    })
  ).id;
  await page.goto(`/c/${campaignId}/p/${raceId}`);
  const ed = editor(page);
  await expect(ed.getByText('Race original')).toBeVisible();

  // The DM edits and saves in the browser (revision 1 → 2)
  await ed.locator('p', { hasText: 'Race original' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' DM version.');
  await saved(page);

  // A real write token over /mcp with the stale revision 1 (the rights-history.spec.ts pattern)
  const { token } = await api<{ token: string }>(page, 'POST', '/api/auth/tokens', { name: 'Conflict e2e token', scope: 'write', expiresInDays: 1 });
  const mcp = new Client({ name: 'e2e', version: '1.0.0' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const res = await mcp.callTool({ name: 'update_page', arguments: { campaignId, pageId: raceId, markdown: 'Token rewrite', revision: 1 } });
  await mcp.close();

  // The honest 409 (D56): the tool fails, names the current revision and says to re-read — no automatic merge
  expect(res.isError).toBe(true);
  const text = ((res.content ?? []) as { text?: string }[]).map((c) => c.text ?? '').join('\n');
  expect(text).toContain('The page changed since revision 1');
  expect(text).toContain('read it again with get_page');

  // The DM's UI is unaffected: no banner, and the DM keeps editing and saving; the token's write never landed
  await expect(page.getByText('Same block changed on both sides')).toHaveCount(0);
  await expect(page.getByText('Someone else changed this page')).toHaveCount(0);
  await ed.locator('p', { hasText: 'DM version.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' More from the DM.');
  // Poll the server rather than the Saved indicator: it still shows the first save's state until the next cycle
  await expect
    .poll(async () => JSON.stringify((await api<{ body: unknown }>(page, 'GET', `/api/campaigns/${campaignId}/pages/${raceId}`)).body))
    .toContain('More from the DM.');
  const stored = JSON.stringify((await api<{ body: unknown }>(page, 'GET', `/api/campaigns/${campaignId}/pages/${raceId}`)).body);
  expect(stored).not.toContain('Token rewrite');
});

/** Parks a conflict on a fresh page in `page`: the shared DM edits the same block over the API while the editor holds revision 1. */
async function parkConflict(page: Page, title: string, blockId: string, original: string, typed: string) {
  const { page: dm } = shared;
  const id = (
    await api<{ id: string }>(dm, 'POST', `/api/campaigns/${campaignId}/pages`, {
      title,
      type: 'handout',
      visibility: 'all',
      body: doc([para(blockId, original)]),
    })
  ).id;
  await page.goto(`/c/${campaignId}/p/${id}`);
  const ed = editor(page);
  await expect(ed.getByText(original)).toBeVisible();
  // The other DM edits the same block over the API (revision 1 → 2) while this editor still holds revision 1
  await api(dm, 'PATCH', `/api/campaigns/${campaignId}/pages/${id}`, { revision: 1, body: doc([para(blockId, `${original} Desktop version.`)]) });
  await ed.locator('p', { hasText: original }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(typed);
  await expect(page.getByText('Same block changed on both sides')).toBeVisible();
  return page.locator(`[data-conflict-block="${blockId}"]`);
}

test('phone: the conflict banner stacks the versions and keeps its targets 44 px (I4.3)', async ({ browser }) => {
  const errors: string[] = [];
  const phone = await newPage(browser, dmState(), errors, true); // 390x844, touch
  const card = await parkConflict(phone, 'Phone conflict', 'm', 'Phone original', ' Phone version.');
  await expect(card).toContainText('Yours');
  await expect(card).toContainText('Theirs');
  await expectNoSidewaysScroll(phone, 'the page with the conflict banner');

  // The two versions stack vertically on a phone (the grid is one column below sm)
  const panes = card.locator('.grid > div');
  const yoursBox = await panes.nth(0).boundingBox();
  const theirsBox = await panes.nth(1).boundingBox();
  expect(yoursBox).toBeTruthy();
  expect(theirsBox).toBeTruthy();
  expect(theirsBox!.y).toBeGreaterThanOrEqual(yoursBox!.y + yoursBox!.height - 1);

  // Every target in the banner is at least 44 x 44 px (the phone-checks.smallTargets rule)
  const small = await phone.evaluate(() => {
    const el = document.querySelector('[data-conflict-banner]');
    if (!el) return ['banner missing'];
    return [...el.querySelectorAll<HTMLElement>('button')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ t: `"${(e.textContent ?? '').trim().slice(0, 40)}"`, r: e.getBoundingClientRect() }))
      .filter((x) => x.r.width < 44 || x.r.height < 44)
      .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`);
  });
  expect(small, 'targets under 44 x 44 px in the conflict banner').toEqual([]);
  expect(errors.splice(0), 'errors in the phone browser').toEqual([]);
  await phone.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`axe: the conflict banner, ${theme} theme, ${width} px — 0 violations`, async ({ browser }) => {
      const errors: string[] = [];
      const page = await newPage(browser, dmState(), errors, width === 390);
      if (width !== 390) await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
      await parkConflict(page, `Axe conflict ${theme} ${width}`, 'x', 'Axe original', ' Axe version.');
      const results = await new AxeBuilder({ page }).include('[data-conflict-banner]').analyze();
      expect(results.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
      expect(errors.splice(0), 'errors in the axe browser').toEqual([]);
      await page.context().close();
    });
  }
}
