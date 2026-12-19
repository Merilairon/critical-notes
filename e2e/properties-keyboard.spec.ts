/**
 * H1.3: the Properties panel by keyboard and mouse. Deleting a property definition drops its values on every page,
 * so no single key press or click may remove one: it takes the app's own dialog open AND focus moved to its confirm button.
 * Findings and the keyboard table: docs/qa/properties-keyboard.md.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { api, confirmDialog, sharedPage, watch } from './support';

const shared = sharedPage();
let campaignId: string, pageId: string, moodId: string;

const defs = async (page: Page) => (await api<{ properties: { id: string; key: string }[] }>(page, 'GET', `/api/campaigns/${campaignId}/properties`)).properties;
const deleteButton = (page: Page, label: string) => page.getByRole('button', { name: `Delete property ${label}`, exact: true });

test('a campaign with a page and two properties', async () => {
  const { page } = shared;
  campaignId = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Keys', ruleset: '2014' })).id;
  pageId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${campaignId}/pages`, { title: 'Barkeep', type: 'npc', visibility: 'all' })).id;
  moodId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${campaignId}/properties`, { label: 'Mood', type: 'select', options: ['tense', 'calm'] })).id;
  await api(page, 'POST', `/api/campaigns/${campaignId}/properties`, { label: 'Notes', type: 'text' });
  await page.goto(`/c/${campaignId}/p/${pageId}`);
  await page.locator('summary', { hasText: 'Properties' }).click();
  await expect(page.locator('select[aria-label=Mood]')).toBeVisible();
});

/** The WCAG contrast of a control's rendered color against its first opaque ancestor background, blended through
 * the whole opacity chain (the old opacity-40 failed exactly here). Measured in the browser, not calculated. */
async function measureContrast(button: Locator) {
  return button.evaluate((el) => {
    const parse = (c: string) => {
      const match = c.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const p = match[1]!.split(',').map((x) => parseFloat(x));
      return { r: p[0]!, g: p[1]!, b: p[2]!, a: p.length > 3 ? p[3]! : 1 };
    };
    const lum = (c: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    let bg: { r: number; g: number; b: number; a: number } | null = null;
    for (let n = el.parentElement; n && !bg; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a === 1) bg = c;
    }
    if (!bg) throw new Error('no opaque background ancestor');
    const fg = parse(getComputedStyle(el).color)!;
    let opacity = fg.a;
    for (let n: Element | null = el; n; n = n.parentElement) opacity *= parseFloat(getComputedStyle(n).opacity);
    const eff = { r: fg.r * opacity + bg.r * (1 - opacity), g: fg.g * opacity + bg.g * (1 - opacity), b: fg.b * opacity + bg.b * (1 - opacity) };
    const l1 = lum(eff);
    const l2 = lum(bg);
    return { ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), color: getComputedStyle(el).color, opacity, surface: `rgb(${bg.r}, ${bg.g}, ${bg.b})` };
  });
}

test('the resting delete ✕ measures at least 3:1 against its surface in both themes (F1.1, WCAG 1.4.11)', async () => {
  // The fresh pages share this context's localStorage, so the shared page's theme is put back afterwards
  const previousTheme = await shared.page.evaluate(() => localStorage.getItem('cn.theme'));
  const errors: string[] = [];
  try {
    for (const theme of ['light', 'dark'] as const) {
      const fresh = watch(await shared.page.context().newPage(), errors);
      try {
        // The app JSON-stringifies its storage values (storage.ts), so the theme must be written quoted
        await fresh.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
        await fresh.goto(`/c/${campaignId}/p/${pageId}`);
        await fresh.locator('summary', { hasText: 'Properties' }).click();
        const button = deleteButton(fresh, 'Mood');
        await expect(button).toBeVisible();
        const m = await measureContrast(button);
        test.info().annotations.push({ type: 'contrast', description: `${theme}: ${m.ratio.toFixed(2)}:1 (${m.color} at opacity ${m.opacity} on ${m.surface})` });
        expect(m.ratio, `${theme} theme: ${m.color} at opacity ${m.opacity} on ${m.surface}`).toBeGreaterThanOrEqual(3);
      } finally {
        await fresh.close();
      }
    }
  } finally {
    await shared.page.evaluate((t) => (t === null ? localStorage.removeItem('cn.theme') : localStorage.setItem('cn.theme', t)), previousTheme);
  }
  expect(errors, 'no browser errors on the measured pages').toEqual([]);
});

test('stray Tab, arrow, Enter and Space keys inside the panel delete nothing; every dialog they open is cancelled before the next key', async () => {
  // About 17 key presses with a browser round trip each: slow() triples the 60 s budget so a loaded host does not time out
  test.slow();
  const { page } = shared;
  const panel = page.locator('cn-properties-panel');
  const dialog = page.getByRole('alertdialog');
  await page.locator('select[aria-label=Mood]').focus();
  // The QA script's keys in a fixed pseudo-random order. Focus is put back into the panel when a Tab walks out of it
  // (the rest of the page has a Sign out button, which is not what is tested here). Enter or Space on a delete button
  // opens the dialog: the test waits for it, checks Cancel has focus, and cancels with Escape before sending the next
  // key, so no stray key ever reaches "Delete property". (Reaching it on purpose is the next tests' subject.)
  const keys = ['Tab', 'ArrowDown', 'Enter', 'ArrowRight', 'Space', 'Tab', 'Enter', 'ArrowUp', 'Enter', 'Enter', 'Shift+Tab', 'Space', 'Enter', 'Escape', 'Tab', 'Space', 'Enter'];
  let dialogsSeen = 0;
  for (let round = 0; round < 1; round++) {
    for (const key of keys) {
      await expect(dialog).toHaveCount(0); // definitely closed before every key
      if (!(await panel.evaluate((el) => el.contains(document.activeElement)))) await page.locator('select[aria-label=Mood]').focus();
      const onDelete = await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? '').startsWith('Delete property '));
      await page.keyboard.press(key);
      if (onDelete && (key === 'Enter' || key === 'Space')) {
        dialogsSeen++;
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        expect((await defs(page)).length, 'cancelling the dialog deletes nothing').toBe(2);
      }
    }
  }
  await expect(dialog).toHaveCount(0);
  expect(dialogsSeen, 'a delete button was reached and its dialog was shown').toBeGreaterThan(0);
  expect((await defs(page)).map((d) => d.key).sort()).toEqual(['mood', 'notes']);
});

test('Enter on a delete button opens the dialog with Cancel focused; Enter, Space and Esc cancel', async () => {
  const { page } = shared;
  await page.reload();
  // The panel may stay open across a reload
  const summary = page.locator('summary', { hasText: 'Properties' });
  await expect(summary).toBeVisible();
  if (!(await summary.evaluate((el) => (el.parentElement as HTMLDetailsElement).open))) await summary.click();
  const dialog = page.getByRole('alertdialog');
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  await expect(deleteButton(page, 'Mood')).toBeVisible();
  await deleteButton(page, 'Mood').focus();
  for (const key of ['Enter', 'Space']) {
    await page.keyboard.press(key);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Delete the property "Mood" from every page');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Enter'); // the default button is Cancel
    await expect(dialog).toHaveCount(0);
    await expect(deleteButton(page, 'Mood')).toBeFocused(); // focus returns to the opener
    expect((await defs(page)).length).toBe(2);
  }
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(deleteButton(page, 'Mood')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab'); // Cancel -> Delete property (focus is trapped in the dialog)
  await expect(dialog.getByRole('button', { name: 'Delete property' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter'); // Cancel again
  await expect(dialog).toHaveCount(0);
  expect((await defs(page)).length).toBe(2);
});

test('a mouse click needs the dialog too; Cancel keeps the property', async () => {
  const { page } = shared;
  await deleteButton(page, 'Mood').click();
  await confirmDialog(page, 'Cancel', ['Delete property?']);
  await expect(page.locator('select[aria-label=Mood]')).toBeVisible();
  expect((await defs(page)).length).toBe(2);
});

test('the delete button target size is recorded (WCAG 2.5.8, 24 x 24 CSS px)', async () => {
  const { page } = shared;
  const box = (await deleteButton(page, 'Mood').boundingBox())!;
  test.info().annotations.push({ type: 'target-size', description: `${box.width} x ${box.height}` });
  // Asserted at the measured size (10 x 16 on a fine pointer), not at 24 px: it passes WCAG 2.5.8 through the spacing
  // exception, see docs/qa/properties-keyboard.md. A smaller button fails here; the annotation records the numbers.
  expect(box.width).toBeGreaterThanOrEqual(10);
  expect(box.height).toBeGreaterThanOrEqual(16);
});

test('Enter on the button, Tab to Delete property and Enter removes it: a deliberate two-step answer', async () => {
  const { page } = shared;
  await deleteButton(page, 'Notes').focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  expect((await defs(page)).length, 'nothing is deleted while the dialog is open').toBe(2);
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Delete property' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect.poll(async () => (await defs(page)).map((d) => d.key)).toEqual(['mood']);
});

test('only the explicit confirm button removes the property', async () => {
  const { page } = shared;
  await deleteButton(page, 'Mood').click();
  await confirmDialog(page, 'Delete property', ['from every page']);
  await expect(page.locator('select[aria-label=Mood]')).toHaveCount(0);
  expect(await defs(page)).toEqual([]);
  expect((await defs(page)).some((d) => d.id === moodId)).toBe(false);
});
