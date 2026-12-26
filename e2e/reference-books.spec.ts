/**
 * Books and adventures in the reference (release 1.7-pre): browsable kinds, full-content detail
 * with cover and section tree, list filters, and the DM-only adventure spoiler policy (OD2).
 * Uses the real 5etools data (PHB, LMoP).
 */
import { expect, test } from '@playwright/test';
import { api, baseUrl, newPage, sharedPage, isPhone } from './support';
import { expectNoSidewaysScroll } from './phone-checks';

const shared = sharedPage();

test('books appear in the reference kinds panel', async () => {
  const { page } = shared;
  await page.goto('/reference');
  await expect(page.getByRole('heading', { name: 'Reference' })).toBeVisible();
  // Switch to 2014 rules so classic books (PHB etc.) are visible
  await page.getByRole('combobox', { name: 'Rules edition' }).selectOption('2014');
  // Books kind card is visible with a count
  const booksCard = page.locator('a', { hasText: 'Books' });
  await expect(booksCard).toBeVisible();
  await expect(booksCard.locator('span').last()).not.toHaveText('0');
});

test('browse the Books list and open a book detail with cover and sections', async () => {
  const { page } = shared;
  await page.goto('/reference');
  await page.getByRole('combobox', { name: 'Rules edition' }).selectOption('2014');
  await page.goto('/reference/book');
  await expect(page.getByRole('heading', { name: 'Books' })).toBeVisible();
  // Use the filter search box to find PHB (the list is virtual-scrolled)
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill("Player's Handbook");
  const phb = page.locator('[role=listitem]', { hasText: "Player's Handbook" }).first();
  await expect(phb).toBeVisible();
  // Open the PHB detail
  await phb.locator('button, a').first().click();
  await expect(page.locator('h1', { hasText: "Player's Handbook" })).toBeVisible();
  // Cover image is visible
  await expect(page.locator('img.book-cover, img[alt*="cover"]').first()).toBeVisible();
  // Metadata line shows author/published
  await expect(page.locator('.book-meta-line')).toContainText('Wizards');
  // TOC is rendered (collapsible)
  await expect(page.locator('details.book-toc summary', { hasText: 'Contents' })).toBeVisible();
  // Section tree is rendered
  await expect(page.locator('cn-book-block')).toBeVisible();
});

test('book list filter by name narrows the list', async () => {
  const { page } = shared;
  await page.goto('/reference');
  await page.getByRole('combobox', { name: 'Rules edition' }).selectOption('2014');
  await page.goto('/reference/book');
  await expect(page.getByRole('heading', { name: 'Books' })).toBeVisible();
  // Without filter: many books visible
  await expect(page.locator('[role=listitem]').first()).toBeVisible();
  const allCount = await page.locator('[role=listitem]').count();
  expect(allCount).toBeGreaterThan(1);
  // Filter to a specific name
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill('Acquisitions');
  // Only matching books remain
  await expect(page.locator('[role=listitem]', { hasText: 'Acquisitions Incorporated' })).toBeVisible();
  await expect(page.locator('[role=listitem]', { hasText: "Player's Handbook" })).toHaveCount(0);
});

test('adventures are visible to the DM in campaign context', async () => {
  const { page } = shared;
  // Create a campaign for this test
  const campaign = await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Book Test Campaign', ruleset: '2014' });
  await page.goto(`/c/${campaign.id}/reference`);
  // Adventures kind card is visible for the DM
  const advCard = page.locator('a', { hasText: 'Adventures' });
  await expect(advCard).toBeVisible();
  // Open the adventures list
  await advCard.click();
  await page.waitForURL(`**/c/${campaign.id}/reference/adventure`);
  // Use the filter to find LMoP (the list is virtual-scrolled)
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill('Lost Mine');
  // LMoP should be in the list
  await expect(page.locator('[role=listitem]', { hasText: 'Lost Mine' }).first()).toBeVisible();
  // Open an adventure detail
  await page.locator('[role=listitem]', { hasText: 'Lost Mine' }).first().locator('button, a').first().click();
  await expect(page.locator('h1', { hasText: 'Lost Mine' })).toBeVisible();
  // Adventure metadata shows storyline and level
  await expect(page.locator('.book-meta-line')).toContainText('Starter Set');
  await expect(page.locator('.book-meta-line')).toContainText('Levels 1');
});

test('adventures are hidden from players (DM-only spoiler policy)', async ({ browser }) => {
  // Phone project only: the desktop suite is at the 8/min sign-up rate limit and this registration
  // would push trash.spec.ts over it. The phone server has its own rate-limit state.
  test.skip(!isPhone(), 'phone project only — avoids desktop sign-up rate limit');
  const { page } = shared;
  // Create a campaign and invite a player
  const campaign = await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Spoiler Test', ruleset: '2014' });
  const invite = await api<{ token: string }>(page, 'POST', `/api/campaigns/${campaign.id}/invites`, { role: 'player' });

  // Register the player through the API (faster than the UI flow)
  const errors: string[] = [];
  const playerPage = await newPage(browser, undefined, errors, isPhone());
  const username = `bookplayer${Date.now().toString(36)}`;
  const reg = await playerPage.request.post('/api/auth/register', {
    data: {
      token: invite.token,
      username,
      displayName: 'Book Player',
      password: 'a long enough password',
    },
    headers: { origin: baseUrl() },
  });
  expect(reg.ok(), `register: ${reg.status()} ${await reg.text()}`).toBe(true);

  // Player opens the campaign reference (register sets the session cookie)
  await playerPage.goto(`/c/${campaign.id}/reference`);
  // Books are visible
  await expect(playerPage.locator('a', { hasText: 'Books' })).toBeVisible();
  // Adventures are NOT visible (DM-only)
  await expect(playerPage.locator('a', { hasText: 'Adventures' })).toHaveCount(0);

  // Direct URL to adventures list shows empty (not an error)
  await playerPage.goto(`/c/${campaign.id}/reference/adventure`);
  await expect(playerPage.locator('[role=listitem]')).toHaveCount(0);

  // Direct URL to an adventure detail returns 404
  const resp = await playerPage.request.get(`/api/reference/entities/${encodeURIComponent('adventure:lmop|lmop')}?campaignId=${campaign.id}`);
  expect(resp.status()).toBe(404);

  await playerPage.context().close();
  expect(errors).toEqual([]);
});

test('phone: book detail has no sideways scroll and adequate targets', async () => {
  test.skip(!isPhone(), 'phone project only');
  const { page } = shared;
  await page.goto('/reference');
  await page.getByRole('combobox', { name: 'Rules edition' }).selectOption('2014');
  await page.goto('/reference/book');
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill("Player's Handbook");
  await expect(page.locator('[role=listitem]').first()).toBeVisible();
  await expectNoSidewaysScroll(page, 'book list');
  // Open a book detail
  await page.locator('[role=listitem]', { hasText: "Player's Handbook" }).first().locator('button, a').first().click();
  await expect(page.locator('h1', { hasText: "Player's Handbook" })).toBeVisible();
  await expectNoSidewaysScroll(page, 'book detail');
  // Book-specific interactive elements (TOC summaries, section links) meet 44px
  const bookBlock = page.locator('cn-book-block');
  await expect(bookBlock).toBeVisible();
  const tocSummary = bookBlock.locator('summary').first();
  if (await tocSummary.isVisible().catch(() => false)) {
    const box = await tocSummary.boundingBox();
    expect(box!.height, 'TOC summary tap target').toBeGreaterThanOrEqual(44);
  }
});
