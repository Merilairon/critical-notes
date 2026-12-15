/**
 * Task S2.2: deleting a property definition is recoverable. The panel asks first (H1.3), then offers
 * "Deleted · Undo"; Undo restores the definition and its value on every page. The Settings page lists
 * deleted definitions with Restore and Delete permanently; the permanent delete is for good.
 * (Players get none of it — no section, 403 on the API — which the sentinel crawl in
 * apps/server/test/visibility.test.ts proves.)
 *
 * Every test makes its own campaign and unique names. Nothing is recorded.
 */
import { expect, test, type Page } from '@playwright/test';
import { api, confirmDialog, watch } from './support';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const run = Date.now().toString(36);
const errors: string[] = [];

test.beforeEach(({ page }) => {
  watch(page, errors);
});
test.afterEach(() => {
  expect(errors.splice(0), 'errors in the browser').toEqual([]);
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
  // The section opens on its own: a page with property values starts with the Properties open (showProps on load)
  await expect(page.locator('select[aria-label=Mood]')).toBeVisible();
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
  await expect(page.locator('select[aria-label=Mood]')).toBeVisible();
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
