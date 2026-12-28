/**
 * The generator UIs (N4.3): the panel at /c/:id/generators (loot roller, name roller, encounter draw with
 * the builder handoff) and the roll-on-click on the loottable/nametable reference entity pages. Rolls are
 * real browser rolls — the tests assert the data mapping (the band a CR picks, the row a roll lands on,
 * the link a rolled item renders), never a random face; the seeded golden tests in
 * apps/web/src/app/play/generators/generators.spec.ts assert the exact faces.
 *
 * Runs against the real 5etools data with a 2014-ruleset campaign (DMG loot tables, XGE name tables,
 * MM monsters — all enabled by default for the edition).
 */
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, dmState, newPage, sharedPage } from './support';
import { expectNoSidewaysScroll, smallFields, smallTargets } from './phone-checks';

const shared = sharedPage();
let campaignId: string;

test('the DM opens the generators panel: all three generators render', async () => {
  const { page } = shared;
  campaignId = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Prep at the table', ruleset: '2014' })).id;
  await page.goto(`/c/${campaignId}/generators`);
  await expect(page.getByRole('heading', { name: 'Generators', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Loot', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Names', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Random encounter', exact: true })).toBeVisible();
});

test('the loot roller picks the CR band and resolves the hoard', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/generators`);
  // CR 7 maps to the data's own Challenge 5-10 hoard band (DMG) — the mapping, not the face
  await page.getByRole('spinbutton', { name: 'Challenge rating' }).fill('7');
  await page.getByRole('button', { name: 'Roll treasure' }).click();
  const result = page.getByRole('status', { name: 'Treasure roll result' });
  await expect(result).toBeVisible();
  await expect(result).toContainText('Challenge 5-10 (DMG)');
  const coins = result.locator('p', { hasText: 'Coins:' });
  await expect(coins).toContainText(/\d+ (cp|sp|ep|gp|pp)/);
});

test('the name roller rolls a name for the chosen race', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/generators`);
  const race = page.getByRole('combobox', { name: 'Race name table' });
  await expect.poll(async () => (await race.locator('option').allTextContents()).length).toBeGreaterThan(1);
  await race.selectOption({ label: 'Dragonborn (XGE)' });
  const option = page.getByRole('combobox', { name: 'Name table option' });
  if (await option.isVisible()) await option.selectOption({ label: 'Female' });
  await page.getByRole('button', { name: 'Roll a name' }).click();
  const result = page.getByRole('status', { name: 'Name roll result' });
  await expect(result).toBeVisible();
  // the result carries the roll notation; the name itself is one of the table's rows (checked on the entity page)
  await expect(result).toContainText(/1d100 → \d+/);
  await expect(result.locator('.font-display')).not.toBeEmpty();
});

test('the encounter generator draws within the tier and hands the draw to the builder', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/generators`);
  await page.getByRole('textbox', { name: 'Encounter party levels' }).fill('5, 5, 4');
  const env = page.getByRole('combobox', { name: 'Environment' });
  await expect(env).toBeVisible();
  // the monster list loads async; wait for the environment options to populate (index 0 is the empty "Choose…")
  await expect.poll(async () => (await env.locator('option').allTextContents()).length).toBeGreaterThan(1);
  await env.selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Draw creatures' }).click();
  const result = page.getByRole('status', { name: 'Encounter draw result' });
  await expect(result).toBeVisible();
  await expect(result.locator('li').first()).toBeVisible();
  await expect(result).toContainText(/adjusted XP/);
  // the honest coverage limit is stated
  await expect(result).toContainText(/Environment tags cover \d+ of \d+ bestiary monsters/);
  await page.getByRole('button', { name: 'Open in the encounter builder' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${campaignId}/encounters/[a-z0-9]+`));
});

test('the name table entity page rolls on click: the result is the row the roll lands on', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/reference/nametable`);
  await expect(page.getByRole('heading', { name: 'Name Tables' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill('Dragonborn');
  await page.locator('[role=listitem]', { hasText: 'Dragonborn' }).first().locator('button, a').first().click();
  await expect(page.locator('h1', { hasText: 'Dragonborn' })).toBeVisible();
  const roller = page.locator('cn-table-roller');
  await expect(roller).toBeVisible();
  // read the rendered d100 rows, then roll and assert the mapping
  const rows = await roller.locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => {
      const [range, name] = tr.querySelectorAll('td');
      const [min, max] = (range!.textContent ?? '').split('–').map(Number);
      return { min: min ?? 0, max: max || min || 0, name: (name!.textContent ?? '').trim() };
    }),
  );
  expect(rows.length).toBeGreaterThan(10);
  await roller.getByRole('button', { name: 'Roll a name' }).click();
  const status = roller.getByRole('status', { name: 'Name roll result' });
  await expect(status).toBeVisible();
  const text = await status.textContent();
  const roll = Number(/→ (\d+)/.exec(text ?? '')?.[1]);
  expect(roll).toBeGreaterThanOrEqual(1);
  expect(roll).toBeLessThanOrEqual(100);
  const row = rows.find((r) => roll >= r.min && roll <= r.max)!;
  expect(row).toBeTruthy();
  expect(text).toContain(row.name);
});

test('a rolled loot item on the entity page links to its reference entity', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/reference/loottable`);
  await expect(page.getByRole('heading', { name: 'Loot Tables' })).toBeVisible();
  // the list filters join: filter by the Treasure family
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill('10 gp Gemstones');
  await page.locator('[role=listitem]', { hasText: '10 gp Gemstones' }).first().locator('button, a').first().click();
  await expect(page.locator('h1', { hasText: '10 gp Gemstones' })).toBeVisible();
  const roller = page.locator('cn-table-roller');
  await roller.getByRole('button', { name: 'Roll on the table' }).click();
  const status = roller.getByRole('status', { name: 'Table roll result' });
  await expect(status).toBeVisible();
  const link = status.locator('a').first();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', new RegExp(`/c/${campaignId}/reference/item/`));
  const itemName = ((await link.textContent()) ?? '').trim();
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/c/${campaignId}/reference/item/`));
  // the tag's sentence case vs the entity's title case: match case-insensitively
  await expect(page.getByRole('heading', { name: new RegExp(itemName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first()).toBeVisible();
});

test('a CR-banded hoard entity page rolls the full treasure', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/reference/loottable`);
  await page.getByRole('searchbox', { name: 'Filter by name' }).fill('Challenge 5-10');
  // individual and hoard share the name (the N4.2 identity-key finding): either rolls the full treasure
  await page.locator('[role=listitem]', { hasText: 'Challenge 5-10' }).first().locator('button, a').first().click();
  await expect(page.locator('h1', { hasText: 'Challenge 5-10' })).toBeVisible();
  const roller = page.locator('cn-table-roller');
  await roller.getByRole('button', { name: 'Roll the treasure' }).click();
  const status = roller.getByRole('status', { name: 'Treasure roll result' });
  await expect(status).toBeVisible();
  await expect(status).toContainText('Challenge 5-10 (DMG)');
});

test('phone: the generators panel and a table roller never scroll sideways and keep 44 px targets', async ({ browser }) => {
  const errors: string[] = [];
  const phone = await newPage(browser, dmState(), errors, true); // 390x844, touch
  await phone.goto(`/c/${campaignId}/generators`);
  await expect(phone.getByRole('heading', { name: 'Generators', exact: true })).toBeVisible();
  await expectNoSidewaysScroll(phone, 'the generators panel');
  expect(await smallTargets(phone), 'targets under 44 x 44 px on the generators panel').toEqual([]);
  expect(await smallFields(phone), 'text fields under 16 px font or 44 px tall').toEqual([]);
  await phone.goto(`/c/${campaignId}/reference/nametable`);
  await phone.getByRole('searchbox', { name: 'Filter by name' }).fill('Dragonborn');
  await phone.locator('[role=listitem]', { hasText: 'Dragonborn' }).first().locator('button, a').first().click();
  await expect(phone.locator('cn-table-roller')).toBeVisible();
  await expectNoSidewaysScroll(phone, 'the name table entity page');
  // scoped to the roller: the entity page's own chrome (the back link, "Copy to homebrew") is pre-existing
  // and under 44 px on phone — flagged in docs/plans/notes/N4.3.md, not this task's diff
  const small = await phone.evaluate(() => {
    const el = document.querySelector('cn-table-roller');
    if (!el) return ['roller missing'];
    return [...el.querySelectorAll<HTMLElement>('a[href],button,input:not([type=hidden]),select,textarea')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ t: `${e.tagName} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30)}"`, r: e.getBoundingClientRect() }))
      .filter((x) => x.r.width < 44 || x.r.height < 44)
      .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`);
  });
  expect(small, 'targets under 44 x 44 px in the table roller').toEqual([]);
  expect(errors.splice(0), 'errors in the phone browser').toEqual([]);
  await phone.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`axe: the generators panel, ${theme} theme, ${width} px — 0 violations`, async ({ browser }) => {
      const errors: string[] = [];
      const page = await newPage(browser, dmState(), errors, width === 390);
      if (width !== 390) await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
      await page.goto(`/c/${campaignId}/generators`);
      await expect(page.getByRole('heading', { name: 'Generators', exact: true })).toBeVisible();
      const results = await new AxeBuilder({ page }).include('cn-generators-page').analyze();
      expect(results.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
      expect(errors.splice(0), 'errors in the axe browser').toEqual([]);
      await page.context().close();
    });

    test(`axe: the name table roller, ${theme} theme, ${width} px — 0 violations`, async ({ browser }) => {
      const errors: string[] = [];
      const page = await newPage(browser, dmState(), errors, width === 390);
      if (width !== 390) await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
      await page.goto(`/c/${campaignId}/reference/nametable`);
      await page.getByRole('searchbox', { name: 'Filter by name' }).fill('Dragonborn');
      await page.locator('[role=listitem]', { hasText: 'Dragonborn' }).first().locator('button, a').first().click();
      await expect(page.locator('cn-table-roller')).toBeVisible();
      const results = await new AxeBuilder({ page }).include('cn-table-roller').analyze();
      expect(results.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
      expect(errors.splice(0), 'errors in the axe browser').toEqual([]);
      await page.context().close();
    });
  }
}
