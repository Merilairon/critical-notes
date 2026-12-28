/**
 * Guided first campaign and empty states (release 1.7, task I10.2, D59+D61; docs/design/onboarding.md):
 * the first-run checklist on the campaign overview (create a session, create an NPC, invite a player — each
 * a link into the existing flow, progress derived from real state, dismissible per browser), the per-view
 * empty states with their one action, phone and axe legs.
 *
 * The DM is the shared admin account with a fresh campaign per test (the checklist state is per campaign;
 * a fresh sign-up is not needed and sign-ups are rate limited to 8 a minute). The invited player reuses
 * PLAYER_STATE when it still works, else one fresh sign-up — the activity.spec.ts pattern.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { PLAYER_STATE } from './env';
import { expectNoSidewaysScroll } from './phone-checks';
import { api, baseUrl, dmState, newPage, sharedPage } from './support';

const shared = sharedPage();
let campaignId: string;
let playerContext: BrowserContext | undefined;

test.afterAll(async () => playerContext?.close());

/** A context signed in as a player: the one players.spec.ts saved if her session still works, else a new sign-up. */
async function playerSession(browser: Browser, inviteToken: string): Promise<BrowserContext> {
  if (existsSync(PLAYER_STATE)) {
    const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 1440, height: 1000 }, storageState: PLAYER_STATE });
    const me = (await (await context.request.get('/api/auth/me')).json()) as { user: unknown };
    if (me.user) {
      const res = await context.request.post(`/api/invites/${inviteToken}/accept`, { headers: { origin: baseUrl() } });
      expect(res.ok(), `accept invite: ${res.status()}`).toBe(true);
      return context;
    }
    await context.close();
  }
  const run = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
  const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 1440, height: 1000 }, storageState: { cookies: [], origins: [] } });
  const res = await context.request.post('/api/auth/register', {
    data: { token: inviteToken, username: `onb${run}`, displayName: `Onboarding Player ${run}`, password: `pw-${run}-${randomBytes(6).toString('hex')}` },
    headers: { origin: baseUrl() },
  });
  expect(res.status(), 'register').toBe(201);
  return context;
}

/** A fresh campaign under the shared DM, opened on its overview. */
async function freshCampaign(page: Page, name: string): Promise<string> {
  const id = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name, ruleset: '2014' })).id;
  await page.goto(`/c/${id}`);
  return id;
}

const checklist = (page: Page) => page.locator('[data-onboarding]');
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);

test('a fresh campaign shows the checklist with three undone steps and the overview empty state', async () => {
  const { page } = shared;
  campaignId = await freshCampaign(page, 'Onboarding at the table');
  await expect(checklist(page)).toBeVisible();
  await expect(step(page, 'session')).toContainText('Create a session');
  await expect(step(page, 'npc')).toContainText('Create an NPC');
  await expect(step(page, 'invite')).toContainText('Invite a player');
  await expect(step(page, 'session')).not.toContainText('Done');
  // The honest limits are stated in the copy
  await expect(checklist(page)).toContainText('remembered on this browser only');
  // The overview empty state names its one action (D61 copy)
  const empty = page.locator('[data-empty-state]');
  await expect(empty).toContainText('This campaign is empty. Start with a session page for your next game night.');
  await expect(empty.getByRole('button', { name: 'Create a session' })).toBeVisible();
});

test('walking the checklist end to end: session, NPC, invited player — then it auto-hides', async ({ browser }) => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}`);
  await expect(checklist(page)).toBeVisible();

  // Step 1: create a session — the button runs the overview's quick-create and lands in the editor
  await step(page, 'session').getByRole('button', { name: 'Create a session' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${campaignId}/p/`));
  await page.goto(`/c/${campaignId}`);
  await expect(step(page, 'session')).toContainText('Done');
  await expect(step(page, 'npc')).not.toContainText('Done');

  // Step 2: create an NPC
  await step(page, 'npc').getByRole('button', { name: 'Create an NPC' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${campaignId}/p/`));
  await page.goto(`/c/${campaignId}`);
  await expect(step(page, 'npc')).toContainText('Done');
  await expect(step(page, 'invite')).not.toContainText('Done');

  // Step 3: invite a player — the step deep-links to the settings page's invite form
  await step(page, 'invite').getByRole('button', { name: 'Invite a player' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${campaignId}/settings`));
  // The solo-DM empty state names the action (D61 copy)
  await expect(page.locator('[data-empty-members]')).toContainText("You're the only one here. Invite a player to share the table.");
  await page.locator('[data-invite-form]').getByRole('button', { name: 'Create link' }).click();
  const link = page.getByLabel('Invite link');
  await expect(link).toBeVisible();
  const token = ((await link.inputValue()).split('/invite/')[1] ?? '').trim();
  expect(token).toBeTruthy();

  // The player accepts the invite with her own session (reused or one sign-up)
  playerContext = await playerSession(browser, token);

  // Back on the overview: all three artifacts exist, so the checklist auto-hides
  await page.goto(`/c/${campaignId}`);
  await expect(checklist(page)).toHaveCount(0);
  // And the members panel no longer shows the solo-DM empty state
  await page.goto(`/c/${campaignId}/settings`);
  await expect(page.locator('[data-empty-members]')).toHaveCount(0);
});

test('the per-view empty states name their one action (D61 copy)', async () => {
  const { page } = shared;
  const id = await freshCampaign(page, 'Empty states at the table');

  await page.goto(`/c/${id}/sessions`);
  let empty = page.locator('[data-empty-state]');
  await expect(empty).toContainText("No sessions yet. A session page holds the night's notes and recaps.");
  await expect(empty.getByRole('button', { name: 'Create a session' })).toBeVisible();

  await page.goto(`/c/${id}/npcs`);
  empty = page.locator('[data-empty-state]');
  await expect(empty).toContainText('No NPCs yet. Add the innkeeper, the quest giver, the rival.');
  await expect(empty.getByRole('button', { name: 'Create an NPC' })).toBeVisible();

  await page.goto(`/c/${id}/locations`);
  empty = page.locator('[data-empty-state]');
  await expect(empty).toContainText('No locations yet. Pin down where the story happens.');
  await expect(empty.getByRole('button', { name: 'Create a location' })).toBeVisible();

  await page.goto(`/c/${id}/quests`);
  empty = page.locator('[data-empty-state]');
  await expect(empty).toContainText('No quests yet. Track what the party has promised.');
  await expect(empty.getByRole('button', { name: 'Create a quest' })).toBeVisible();

  await page.goto(`/c/${id}/settings`);
  await expect(page.locator('[data-empty-members]')).toContainText("You're the only one here. Invite a player to share the table.");
  await expect(page.locator('[data-empty-members]').getByRole('button', { name: 'Invite a player' })).toBeVisible();

  // The action runs the view's own create flow: the sessions empty state creates and opens a session page
  await page.goto(`/c/${id}/sessions`);
  await page.locator('[data-empty-state]').getByRole('button', { name: 'Create a session' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${id}/p/`));
});

test('dismissing the checklist hides it and the dismissal survives a reload (this browser only)', async () => {
  const { page } = shared;
  await freshCampaign(page, 'Dismissal at the table');
  await expect(checklist(page)).toBeVisible();
  await checklist(page).getByRole('button', { name: /Dismiss/ }).click();
  await expect(checklist(page)).toHaveCount(0);
  await page.reload();
  await expect(checklist(page)).toHaveCount(0);
  // The empty state is independent of the checklist dismissal
  await expect(page.locator('[data-empty-state]')).toContainText('This campaign is empty.');
});

test('phone: the checklist and empty state never scroll sideways and keep their targets 44 px', async ({ browser }) => {
  const errors: string[] = [];
  const phone = await newPage(browser, dmState(), errors, true); // 390x844, touch
  const { page } = shared;
  const id = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Phone onboarding', ruleset: '2014' })).id;
  await phone.goto(`/c/${id}`);
  await expect(checklist(phone)).toBeVisible();
  await expect(phone.locator('[data-empty-state]')).toBeVisible();
  await expectNoSidewaysScroll(phone, 'the overview with the checklist and empty state');
  const small = await phone.evaluate(() => {
    const roots = [...document.querySelectorAll<HTMLElement>('[data-onboarding], [data-empty-state]')];
    if (!roots.length) return ['sections missing'];
    return roots
      .flatMap((root) => [...root.querySelectorAll<HTMLElement>('button')])
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ t: `"${(e.textContent ?? '').trim().slice(0, 40)}"`, r: e.getBoundingClientRect() }))
      .filter((x) => x.r.width < 44 || x.r.height < 44)
      .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`);
  });
  expect(small, 'targets under 44 x 44 px in the checklist or empty state').toEqual([]);
  expect(errors.splice(0), 'errors in the phone browser').toEqual([]);
  await phone.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`axe: the overview with the checklist and empty state, ${theme} theme, ${width} px — 0 violations`, async ({ browser }) => {
      const errors: string[] = [];
      const page = await newPage(browser, dmState(), errors, width === 390);
      if (width !== 390) await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
      const { page: dm } = shared;
      const id = (await api<{ id: string }>(dm, 'POST', '/api/campaigns', { name: `Axe onboarding ${theme} ${width}`, ruleset: '2014' })).id;
      await page.goto(`/c/${id}`);
      await expect(checklist(page)).toBeVisible();
      const results = await new AxeBuilder({ page })
        .include('[data-onboarding], [data-empty-state]')
        .analyze();
      expect(results.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
      expect(errors.splice(0), 'errors in the axe browser').toEqual([]);
      await page.context().close();
    });
  }
}
