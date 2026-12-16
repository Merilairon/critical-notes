/**
 * The axe and two-theme evidence of the character screens (tasks C3.1/C3.2; the QA round's finding 18):
 * axe-core runs 0-violation checks on the sheet view and the builder at 1280, 390 and 320 px in BOTH
 * themes (light and dark — `cn.theme` in localStorage, the `.dark` class the ThemeService sets), the
 * pass the contract names ("axe 0 violations", "1280/390/320 in both themes"). Scoped to the character
 * components themselves: the app chrome's own axe evidence lives with the screens that own it. Seeded
 * through the API; every name here is the test's own (no rules text in fixtures or screenshots).
 * axe-core is MPL-2.0 — a dev dependency, never shipped in the app or the image.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, sharedPage } from './support';

const shared = sharedPage();

let cid = '';
let charId = '';

/** A legal level-1 2014 build (the same shape the other character specs seed; identifiers only, no rules text). */
const build = () => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:acolyte|phb',
  classes: [{ classUid: 'class:wizard|phb', level: 1 }],
  skills: ['arcana', 'history'],
  languages: ['common'],
  spells: {
    cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'],
    known: [],
    prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'],
  },
});

const THEMES = ['light', 'dark'] as const;
const VIEWPORTS = [
  { name: '1280', width: 1280, height: 1000 },
  { name: '390', width: 390, height: 844 },
  { name: '320', width: 320, height: 568 },
] as const;

test('seed: a campaign with a sheet-backed character', async () => {
  const { page } = shared;
  cid = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'A11y test', ruleset: '2014' })).id;
  charId = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Ada the Audited', build: build() })
  ).page.id;
});

/** A fresh page in the DM's context with the theme set before the first navigation, at the given size. */
async function themedPage(page: Page, theme: (typeof THEMES)[number], viewport: (typeof VIEWPORTS)[number]): Promise<Page> {
  const fresh = await page.context().newPage();
  // The app JSON-stringifies its storage values (storage.ts), so the theme must be written quoted
  await fresh.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
  await fresh.setViewportSize({ width: viewport.width, height: viewport.height });
  return fresh;
}

/** The sheet view settled: the derived rows rendered, so axe sees the real content, not the loading pulse. */
async function openSheet(page: Page, path: string) {
  await page.goto(path);
  const sheet = page.locator('cn-character-sheet');
  // The band renders with the details, so by the time it is up the summary exists: phone widths collapse
  // the details (phone-layout) — open them, so axe sees the whole sheet, not just the band
  await expect(sheet.getByRole('heading', { name: 'Play tracking' })).toBeVisible();
  const summary = sheet.locator('details > summary');
  if (await summary.isVisible()) await summary.click();
  await expect(sheet.getByRole('heading', { name: 'Wizard 1 · Acolyte · Human' })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Skills' })).toBeVisible();
}

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test(`axe: the sheet view, ${theme} theme, ${viewport.name} px — 0 violations`, async ({ page }) => {
      const fresh = await themedPage(page, theme, viewport);
      try {
        await openSheet(fresh, `/c/${cid}/p/${charId}`);
        await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        const results = await new AxeBuilder({ page: fresh }).include('cn-character-sheet').analyze();
        expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
      } finally {
        await fresh.close();
      }
    });

    test(`axe: the builder, ${theme} theme, ${viewport.name} px — 0 violations`, async ({ page }) => {
      const fresh = await themedPage(page, theme, viewport);
      try {
        await fresh.goto(`/c/${cid}/character/new`);
        const builder = fresh.locator('cn-character-builder');
        await expect(builder.getByRole('heading', { name: 'Step 1 of 7 — Species' })).toBeVisible();
        await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        const results = await new AxeBuilder({ page: fresh }).include('cn-character-builder').analyze();
        expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
      } finally {
        await fresh.close();
      }
    });
  }
}

// The level-up wizard (C4.1): the dialog states axe must see — the entry phase, a choice step, the
// summary. One theme per state keeps the run short; the keyboard flow itself is e2e/characters-levelup.spec.ts.
for (const theme of THEMES) {
  test(`axe: the level-up wizard's entry and steps, ${theme} theme — 0 violations`, async ({ page }) => {
    const fresh = await themedPage(page, theme, VIEWPORTS[0]);
    try {
      await openSheet(fresh, `/c/${cid}/p/${charId}`);
      await fresh.locator('cn-character-sheet').getByRole('button', { name: 'Level up' }).click();
      const dialog = fresh.getByRole('dialog', { name: /Level up/ });
      await expect(dialog).toContainText('Choose how this character advances.');
      await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
      let results = await new AxeBuilder({ page: fresh }).include('cn-level-up').analyze();
      expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
      // The loaded state: a subclass level (Wizard 1→2) exercises the radio step, the spell step and the summary
      await dialog.getByRole('radio', { name: 'Advance in Wizard' }).click();
      await expect(dialog).toContainText('Step 1 of 5 · What changes');
      for (const label of ['Subclass', 'Spells', 'Hit points', 'Summary']) {
        await dialog.getByRole('button', { name: new RegExp(`Next: ${label}`) }).click();
      }
      await expect(dialog).toContainText('Step 5 of 5 · Summary');
      results = await new AxeBuilder({ page: fresh }).include('cn-level-up').analyze();
      expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
      await fresh.keyboard.press('Escape'); // the draft is kept (D10) — harmless: this page is not reused
      await expect(dialog).toHaveCount(0);
    } finally {
      await fresh.close();
    }
  });
}
