/**
 * The axe and two-theme evidence of the character screens (tasks C3.1/C3.2; the QA round's finding 18):
 * axe-core runs 0-violation checks on the sheet view and the builder at 1280, 390 and 320 px in BOTH
 * themes (light and dark — `cn.theme` in localStorage, the `.dark` class the ThemeService sets), the
 * pass the contract names ("axe 0 violations", "1280/390/320 in both themes"). Scoped to the character
 * components themselves: the app chrome's own axe evidence lives with the screens that own it. Seeded
 * through the API; every name here is the test's own (no rules text in fixtures or screenshots).
 * axe-core is MPL-2.0 — a dev dependency, never shipped in the app or the image.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, sharedPage } from './support';
import { expectNoSidewaysScroll } from './phone-checks';

const shared = sharedPage();

let cid = '';
let charId = '';
let propPageId = '';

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
  // G4.2: a plain page with two property definitions, for the properties-panel axe run (no standing coverage before)
  propPageId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${cid}/pages`, { title: 'Barkeep', type: 'npc', visibility: 'all' })).id;
  await api(page, 'POST', `/api/campaigns/${cid}/properties`, { label: 'Mood', type: 'select', options: ['tense', 'calm'] });
  await api(page, 'POST', `/api/campaigns/${cid}/properties`, { label: 'Notes', type: 'text' });
});

/** A fresh page in the DM's context with the theme set before the first navigation, at the given size. */
async function themedPage(page: Page, theme: (typeof THEMES)[number], viewport: { name: string; width: number; height: number }): Promise<Page> {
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
  // 1.5.3: the band's rest group has its own disclosure on phone — open it too, so axe sees the disclosed
  // controls; each details is matched by its own summary text, never by DOM order
  const restSummary = sheet.locator('cn-tracking-band details > summary');
  if (await restSummary.isVisible()) await restSummary.click();
  const summary = sheet.locator('details', { hasText: 'Character sheet' }).locator('summary');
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
        await expect(builder.getByRole('heading', { name: 'Step 1 of 8 — Species' })).toBeVisible();
        await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        const results = await new AxeBuilder({ page: fresh }).include('cn-character-builder').analyze();
        expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
      } finally {
        await fresh.close();
      }
    });
  }
}

// 1.5.3 (B3.1): the new rest disclosure at 200 % text — axe clean in both themes at 390 px with the
// disclosure open (200 % text as the B1.1 harness emulates it: the root font-size doubled)
for (const theme of THEMES) {
  test(`axe: the sheet view at 200 % text, ${theme} theme, 390 px — 0 violations`, async ({ page }) => {
    const fresh = await themedPage(page, theme, { name: '390', width: 390, height: 844 });
    try {
      await fresh.addInitScript(() => {
        document.documentElement.style.fontSize = '32px';
      });
      await openSheet(fresh, `/c/${cid}/p/${charId}`);
      await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
      const results = await new AxeBuilder({ page: fresh }).include('cn-character-sheet').analyze();
      expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
}

// The level-up wizard (C4.1, extended for G4.2): EVERY dialog state axe must see — the entry phase, each choice
// step (What changes, Subclass, Spells, Hit points) and the summary — at 1280, 390 and 320 px, both themes, each
// analyzed separately (G4.2 QA: the choice steps were clicked through but never analyzed before). The keyboard
// flow itself is e2e/characters-levelup.spec.ts.
for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test(`axe: the level-up wizard, every step, ${theme} theme, ${viewport.name} px — 0 violations`, async ({ page }) => {
      const fresh = await themedPage(page, theme, viewport);
      try {
        await openSheet(fresh, `/c/${cid}/p/${charId}`);
        await fresh.locator('cn-character-sheet').getByRole('button', { name: 'Level up' }).click();
        const dialog = fresh.getByRole('dialog', { name: /Level up/ });
        await expect(dialog).toContainText('Choose how this character advances.');
        await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        const axe = async (state: string) => {
          const results = await new AxeBuilder({ page: fresh }).include('cn-level-up').analyze();
          expect(results.violations, `${state}: ${results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')}`).toEqual([]);
        };
        await axe('entry');
        // The loaded state: a subclass level (Wizard 1→2) exercises every choice step and the summary
        await dialog.getByRole('radio', { name: 'Advance in Wizard' }).click();
        await expect(dialog).toContainText('Step 1 of 5 · What changes');
        await axe('What changes');
        for (const [label, step] of [
          ['Subclass', /Step 2 of 5/],
          ['Spells', /Step 3 of 5/],
          ['Hit points', /Step 4 of 5/],
          ['Summary', /Step 5 of 5 · Summary/],
        ] as const) {
          await dialog.getByRole('button', { name: new RegExp(`Next: ${label}`) }).click();
          await expect(dialog).toContainText(step);
          await axe(label);
        }
        await fresh.keyboard.press('Escape'); // the draft is kept (D10) — harmless: this page is not reused
        await expect(dialog).toHaveCount(0);
      } finally {
        await fresh.close();
      }
    });
  }
}

/** axe on the 1.6.2 spells step with a caster chosen (C7.3): the count-driven pick grids and their legends. */
test('axe: the builder spells step with a caster chosen, light theme, 1280 px — 0 violations (C7.3)', async ({ page }) => {
  const fresh = await themedPage(page, 'light', VIEWPORTS[0]);
  try {
    await fresh.goto(`/c/${cid}/character/new`);
    const builder = fresh.locator('cn-character-builder');
    await expect(builder.getByRole('heading', { name: 'Step 1 of 8 — Species' })).toBeVisible();
    await builder.getByRole('button', { name: /Next: Class/ }).click();
    await builder.getByLabel('Class').selectOption({ label: 'Wizard' });
    await expect(builder.getByText('Hit die d6')).toBeVisible();
    await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
    await builder.getByLabel('Enter rolled results').check();
    await builder.getByLabel('Intelligence').fill('16');
    await builder.getByRole('button', { name: /Next: Spells/ }).click();
    await expect(builder.getByRole('heading', { name: 'Step 4 of 8 — Spells' })).toBeVisible();
    await expect(builder.locator('cn-bld-spells').getByText(/Cantrips — pick 3/)).toBeVisible();
    const results = await new AxeBuilder({ page: fresh }).include('cn-character-builder').analyze();
    expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
  } finally {
    await fresh.close();
  }
});

// G4.2 (wave 10 accessibility pass): the states the C3.1/C3.2 runs did not name — the rule-check panel WITH
// findings, the sheet with persisted findings, the properties panel (no standing axe coverage before, F1.1's
// note), and the 200% text-resize proxy. The keyboard path, focus and live regions are the existing specs
// (characters-builder.spec.ts "keyboard-only completion", characters-levelup.spec.ts); a screen reader is not
// available in this environment (no orca/NVDA; speech-dispatcher is TTS only) — listed as not tested in
// docs/qa/character-a11y-g4.2.md.

/** Walk the builder until the rule-check panel shows a Warnings heading (a findings state), up to 8 steps.
 *  Below lg the panel is collapsible and collapsed by default, so it is opened first: the Warnings heading only
 *  renders when the panel body is in the DOM. Returns whether findings were reached. */
async function walkToFindings(builder: Locator): Promise<boolean> {
  const panel = builder.locator('cn-rule-check-panel');
  const show = panel.getByRole('button', { name: /Show/ });
  if (await show.count()) await show.first().click();
  for (let i = 0; i < 8; i++) {
    if (await panel.getByRole('heading', { name: 'Warnings' }).count()) return true;
    const next = builder.getByRole('button', { name: /^Next:/ });
    if (!(await next.count()) || !(await next.first().isEnabled())) return false;
    await next.first().click();
  }
  return false;
}

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test(`axe: the builder with rule findings in the panel, ${theme} theme, ${viewport.name} px — 0 violations (G4.2)`, async ({ page }) => {
      const fresh = await themedPage(page, theme, viewport);
      try {
        await fresh.goto(`/c/${cid}/character/new`);
        const builder = fresh.locator('cn-character-builder');
        await expect(builder.getByRole('heading', { level: 1 })).toBeVisible();
        const found = await walkToFindings(builder);
        expect(found, 'the walk must reach a state with △ warnings in the rule-check panel').toBe(true);
        // Below lg the panel collapses; the walk opened it — assert the findings list is really in the DOM
        const panel = builder.locator('cn-rule-check-panel');
        await expect(panel.getByRole('heading', { name: 'Warnings' })).toBeVisible();
        await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        // The panel is inside cn-character-builder; including both selectors makes the coverage explicit
        const results = await new AxeBuilder({ page: fresh }).include('cn-character-builder').include('cn-rule-check-panel').analyze();
        expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
      } finally {
        await fresh.close();
      }
    });
  }

  test(`axe: the properties panel, ${theme} theme — 0 violations (G4.2)`, async ({ page }) => {
    const fresh = await themedPage(page, theme, VIEWPORTS[0]);
    try {
      await fresh.goto(`/c/${cid}/p/${propPageId}`);
      await fresh.locator('summary', { hasText: 'Properties' }).click();
      const panel = fresh.locator('cn-properties-panel');
      await expect(panel.getByLabel('Mood', { exact: true })).toBeVisible();
      await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
      const results = await new AxeBuilder({ page: fresh }).include('cn-properties-panel').analyze();
      expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
}

for (const theme of THEMES) {
  test(`axe: the sheet with persisted findings (△ and ◇ badges), ${theme} theme — 0 violations (G4.2)`, async ({ page }) => {
    // A build with an unmade required choice (no skills): warn-only, so it saves WITH its warnings (D11)
    const warned = build() as ReturnType<typeof build> & { skills: string[] };
    warned.skills = [];
    const { page: seedPage } = shared;
    const created = await api<{ page: { id: string } }>(seedPage, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Warned Wendy', build: warned });
    const fresh = await themedPage(page, theme, VIEWPORTS[0]);
    try {
      await openSheet(fresh, `/c/${cid}/p/${created.page.id}`);
      const sheet = fresh.locator('cn-character-sheet');
      await expect(fresh.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
      // The findings are really on the sheet, and the △ is the warn-only save's own: the unmade skills choice,
      // named in the badge's title attribute. The ◇ "not checked" badge is the engine's honest limit. Field badges
      // are spans; field-less findings render in the bottom Rule warnings list as list items. Poll: the sheet
      // renders asynchronously after the data arrives.
      await expect.poll(() => sheet.locator('span[title*="skill choices not made"]').count()).toBeGreaterThan(0);
      await expect.poll(() => sheet.getByText('◇', { exact: false }).count()).toBeGreaterThan(0);
      const results = await new AxeBuilder({ page: fresh }).include('cn-character-sheet').analyze();
      expect(results.violations, results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`).join('\n')).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
}

test('200% text-resize proxy: the sheet and the builder at 640 px (half of 1280) keep content and reflow (G4.2)', async ({ page }) => {
  // WCAG 1.4.4 proxy: at 200% browser zoom a 1280 px window becomes a 640 CSS-px viewport. This is a viewport
  // proxy, not a real browser zoom — stated as such in the G4.2 report's not-tested list. The overflow check is
  // the standing phone-checks helper (documentElement, main and per-element right-edge overflow).
  const fresh = await themedPage(page, 'light', { name: '640', width: 640, height: 500 });
  try {
    await openSheet(fresh, `/c/${cid}/p/${charId}`);
    await expect(fresh.locator('html')).toHaveClass(/^(?!.*dark)/);
    await expectNoSidewaysScroll(fresh, 'sheet at the 200% proxy width');
    await fresh.goto(`/c/${cid}/character/new`);
    const builder = fresh.locator('cn-character-builder');
    await expect(builder.getByRole('heading', { name: 'Step 1 of 8 — Species' })).toBeVisible();
    await expect(fresh.locator('html')).toHaveClass(/^(?!.*dark)/);
    await expectNoSidewaysScroll(fresh, 'builder at the 200% proxy width');
  } finally {
    await fresh.close();
  }
});
