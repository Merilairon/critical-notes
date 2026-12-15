/**
 * Task S2.2: deleting a property definition is recoverable. The panel asks first (H1.3), then offers
 * "Deleted · Undo"; Undo restores the definition and its value on every page. The Settings page lists
 * deleted definitions with Restore and Delete permanently; the permanent delete is for good. Players
 * get none of it: no section, and the API refuses them.
 *
 * Every test makes its own campaign and unique names. Nothing is recorded.
 */
import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { api, BASE_URL, confirmDialog, watch } from './support';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const run = Date.now().toString(36);
const errors: string[] = [];
const closers: (() => Promise<unknown>)[] = [];

test.beforeEach(({ page }) => {
  watch(page, errors);
});
test.afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close().catch(() => undefined)));
  const seen = errors.splice(0);
  expect(seen, 'errors in the browser').toEqual([]);
});

interface World {
  campaignId: string;
  pageId: string;
  moodId: string;
}

/** A campaign with a shared page, a select property with a value on it, and a text property. All through the API. */
async function world(page: Page, tag: string): Promise<World> {
  const campaignId = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: `Prop trash ${tag} ${run}`, ruleset: '2014' })).id;
  const created = await api<{ id: string; revision: number }>(page, 'POST', `/api/campaigns/${campaignId}/pages?template=0`, {
    type: 'npc',
    title: `Innkeep ${tag} ${run}`,
    visibility: 'all',
  });
  const moodId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${campaignId}/properties`, { label: 'Mood', type: 'select', options: ['tense', 'calm'] })).id;
  await api(page, 'PATCH', `/api/campaigns/${campaignId}/pages/${created.id}`, { revision: created.revision, props: { mood: 'tense' } });
  return { campaignId, pageId: created.id, moodId };
}

const section = (page: Page) => page.getByRole('region', { name: 'Deleted properties' });

test('deleting a property from the panel asks first, then offers Undo, and Undo brings the value back', async ({ page }) => {
  const w = await world(page, 'undo');
  await page.goto(`/c/${w.campaignId}/p/${w.pageId}`);
  await page.locator('summary', { hasText: 'Properties' }).click();
  await expect(page.locator('select[aria-label=Mood]')).toHaveValue('tense');

  await page.getByRole('button', { name: 'Delete property Mood', exact: true }).click();
  await confirmDialog(page, 'Delete property', ['Mood']);
  await expect(page.getByRole('status').filter({ hasText: 'Deleted the property "Mood"' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo delete of the property "Mood"' })).toBeVisible();
  await expect(page.locator('select[aria-label=Mood]'), 'the definition is gone from the panel').toHaveCount(0);

  await page.getByRole('button', { name: 'Undo delete of the property "Mood"' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Restored the property "Mood"' })).toBeVisible();
  await expect(page.locator('select[aria-label=Mood]'), 'the definition is back with its value').toHaveValue('tense');
});

test('the Settings page lists deleted properties: Restore brings the value back, Delete permanently is for good', async ({ page }) => {
  const w = await world(page, 'settings');
  const notesId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${w.campaignId}/properties`, { label: 'Notes', type: 'text' })).id;
  await api(page, 'DELETE', `/api/campaigns/${w.campaignId}/properties/${w.moodId}`);
  await api(page, 'DELETE', `/api/campaigns/${w.campaignId}/properties/${notesId}`);
  await page.goto(`/c/${w.campaignId}/settings`);
  await expect(section(page)).toContainText('(mood)');
  const moodRow = section(page).getByRole('listitem').filter({ hasText: 'Mood' });
  await expect(moodRow).toContainText(/purged in \d+ days/);

  // Restore: the definition and its value come back
  await moodRow.getByRole('button', { name: 'Restore: Mood' }).click();
  await expect(section(page).getByRole('status')).toHaveText(`Restored the property "Mood".`);
  await expect(moodRow).toHaveCount(0);
  await page.goto(`/c/${w.campaignId}/p/${w.pageId}`);
  await page.locator('summary', { hasText: 'Properties' }).click();
  await expect(page.locator('select[aria-label=Mood]')).toHaveValue('tense');

  // Delete permanently: confirmed, and for good
  await page.goto(`/c/${w.campaignId}/settings`);
  const notesRow = section(page).getByRole('listitem').filter({ hasText: 'Notes' });
  await notesRow.getByRole('button', { name: 'Delete permanently: Notes' }).click();
  await confirmDialog(page, 'Delete permanently', ['Notes']);
  await expect(section(page).getByRole('status')).toHaveText(`Permanently deleted "Notes".`);
  await expect(section(page).getByRole('listitem')).toHaveCount(0);
  const trash = await api<{ items: { id: string }[] }>(page, 'GET', `/api/campaigns/${w.campaignId}/properties/trash`);
  expect(trash.items).toEqual([]);
  const res = await page.request.post(`/api/campaigns/${w.campaignId}/properties/${notesId}/restore`);
  expect(res.status(), 'a purged definition cannot be restored').toBe(404);
});

test('a player gets no Deleted properties section, and the API refuses them', async ({ page, browser, playwright }) => {
  const w = await world(page, 'player');
  const token = (await api<{ token: string }>(page, 'POST', `/api/campaigns/${w.campaignId}/invites`, { role: 'player', expiresInDays: 1, maxUses: 1 })).token;
  const http: APIRequestContext = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { origin: BASE_URL } });
  closers.push(() => http.dispose());
  const username = `ptr${run}`;
  const reg = await http.post('/api/auth/register', { data: { token, username, displayName: `Prop Trash Player ${run}`, password: `pw-${run}-${randomBytes(6).toString('hex')}` } });
  expect(reg.status(), 'register').toBe(201);

  const context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 }, storageState: await http.storageState() });
  closers.push(() => context.close());
  const player = watch(await context.newPage(), errors);

  await player.goto(`/c/${w.campaignId}/settings`);
  await expect(player.getByRole('heading', { name: 'Campaign', exact: true })).toBeVisible();
  await expect(section(player)).toHaveCount(0);
  const res = await player.request.get(`/api/campaigns/${w.campaignId}/properties/trash`);
  expect(res.status(), 'the API refuses players too').toBe(403);
});
