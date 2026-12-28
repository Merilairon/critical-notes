/**
 * The campaign activity feed (N2.3): the DM feed on the overview, the player's "what's new since your last
 * visit", live arrival over the existing event stream, and the browser sentinel leg — a DM-only page never
 * reaches the player's feed, DOM or API responses. Live arrival rides the events that exist today:
 * page-shared reaches the player (and the GM's page tree); since N2.4 every committed page write also
 * publishes a GM-only page-updated, so the co-DM leg asserts the feed live, without a reload.
 *
 * The player session is reused from PLAYER_STATE when it still works (sign-ups are rate limited to 8 a
 * minute), else one fresh sign-up — the same pattern as reveal.spec.ts.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { PLAYER_STATE } from './env';
import { expectNoSidewaysScroll } from './phone-checks';
import { api, baseUrl, dmState, newPage, sharedPage, watch } from './support';

const DM_ONLY_TITLE = 'ACTIVITY-SECRET: the baron is a vampire';
const HANDOUT = 'Activity handout: the ferryman';
const LIVE_HANDOUT = 'Activity live handout: the midnight bell';
const LIMITS_COPY = 'Quick successive saves appear as one entry';

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const section = (page: Page) => page.locator('cn-activity-feed');

const shared = sharedPage();
let playerContext: BrowserContext;
let player: Page;
const playerErrors: string[] = [];
const leaks: string[] = [];
// The leak sentinel's premise is "this browser belongs to a player". The co-DM leg promotes her mid-file;
// from that moment the server correctly serves this browser GM content (the role is re-resolved per event
// and per request), so the sentinel stops applying — see the co-DM leg.
let promoted = false;
let campaignId: string;
let handoutId: string;
let playerName: string;

test.afterAll(async () => playerContext?.close());
test.afterEach(() => {
  expect(playerErrors.splice(0), "errors in the player's browser").toEqual([]);
  expect(leaks.splice(0), 'DM-only content in a player response').toEqual([]);
});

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
    data: { token: inviteToken, username: `act${run}`, displayName: `Activity Player ${run}`, password: `pw-${run}-${randomBytes(6).toString('hex')}` },
    headers: { origin: baseUrl() },
  });
  expect(res.status(), 'register').toBe(201);
  return context;
}

test('the DM prepares a campaign, and the player what-is-new shows only what she may see', async ({ browser }) => {
  const { page } = shared;
  campaignId = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Activity at the table', ruleset: '2014' })).id;
  handoutId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${campaignId}/pages`, { title: HANDOUT, type: 'handout', visibility: 'all', body: doc('Meet at the ferry at dawn.') })).id;
  await api(page, 'POST', `/api/campaigns/${campaignId}/pages`, { title: DM_ONLY_TITLE, type: 'npc', visibility: 'dm', body: doc('Hidden from players.') });

  const token = (await api<{ token: string }>(page, 'POST', `/api/campaigns/${campaignId}/invites`, { role: 'player', expiresInDays: 1, maxUses: 1 })).token;
  playerContext = await playerSession(browser, token);
  player = watch(await playerContext.newPage(), playerErrors);
  // Every API response the player's browser gets is checked for the DM-only title (until she is promoted)
  player.on('response', (res) => {
    if (promoted || !res.url().includes('/api/') || res.url().endsWith('/events')) return;
    void res.text().then(
      (body) => {
        if (body.includes(DM_ONLY_TITLE)) leaks.push(`${DM_ONLY_TITLE} in ${res.url()}`);
      },
      () => {},
    );
  });
  playerName = ((await (await playerContext.request.get('/api/auth/me')).json()) as { user: { displayName: string } }).user.displayName;

  await player.goto(`/c/${campaignId}`);
  const feed = section(player);
  await expect(feed.getByRole('heading', { name: "What's new since your last visit" })).toBeVisible();
  await expect(feed).toContainText(HANDOUT);
  await expect(feed).toContainText('created');
  await expect(feed).not.toContainText(DM_ONLY_TITLE);
  await expect(feed).toContainText(LIMITS_COPY);
});

test('the DM feed shows who changed what, with the honest limits stated', async () => {
  const { page } = shared;
  await page.goto(`/c/${campaignId}`);
  const feed = section(page);
  await expect(feed.getByRole('heading', { name: 'Activity' })).toBeVisible();
  await expect(feed).toContainText('Jan'); // the DM's own writes
  await expect(feed).toContainText('created');
  await expect(feed).toContainText(HANDOUT);
  await expect(feed).toContainText(DM_ONLY_TITLE); // the DM sees everything
  await expect(feed).toContainText(LIMITS_COPY);
  // The page title links into the page
  await expect(feed.getByRole('link', { name: HANDOUT })).toHaveAttribute('href', `/c/${campaignId}/p/${handoutId}`);
});

test('live arrival: a newly shared handout prepends in the player what-is-new without a reload', async () => {
  const { page } = shared;
  // The player's overview from the first test is still open. The DM writes a DM-only page, then shares it:
  // the share publishes page-shared, which the player's stream receives.
  const live = (await api<{ id: string; revision: number }>(page, 'POST', `/api/campaigns/${campaignId}/pages`, { title: LIVE_HANDOUT, type: 'handout', visibility: 'dm', body: doc('The bell rings at midnight.') })).id;
  await api(page, 'PATCH', `/api/campaigns/${campaignId}/pages/${live}`, { revision: 1, visibility: 'all' });

  const feed = section(player);
  await expect(feed).toContainText(LIVE_HANDOUT, { timeout: 5_000 });
  await expect(feed).not.toContainText(DM_ONLY_TITLE);
});

test('a co-DM edit arrives in the DM feed live, with the right author', async () => {
  const { page } = shared;
  // The DM's overview, open with its event stream (the shell starts one per campaign).
  await page.goto(`/c/${campaignId}`);
  const feed = section(page);
  await expect(feed.getByRole('heading', { name: 'Activity' })).toBeVisible();
  await expect(feed).not.toContainText(playerName);

  // Promote the player to co-DM (the owner may change roles), then she edits the handout with her own session.
  const { members } = await api<{ members: { userId: string; displayName: string; role: string }[] }>(page, 'GET', `/api/campaigns/${campaignId}/members`);
  const her = members.find((m) => m.displayName === playerName)!;
  expect(her).toBeTruthy();
  await api(page, 'PATCH', `/api/campaigns/${campaignId}/members/${her.userId}`, { role: 'codm' });
  // From here she is a co-DM: the server re-resolves the role per event and per request, so her open
  // stream and feed correctly switch to GM content — the player-era leak sentinel no longer applies.
  promoted = true;

  const current = await api<{ revision: number }>(player, 'GET', `/api/campaigns/${campaignId}/pages/${handoutId}`);
  await api(player, 'PATCH', `/api/campaigns/${campaignId}/pages/${handoutId}`, { revision: current.revision, body: doc('Edited by the co-DM.') });

  // No reload: the committed edit publishes a GM-only page-updated (N2.4) and the feed refetches its head live.
  await expect(feed).toContainText(playerName, { timeout: 5_000 });
  await expect(feed).toContainText('edited');
  await expect(feed.getByRole('link', { name: HANDOUT }).first()).toBeVisible();
});

test('phone: the activity section never scrolls sideways and keeps its targets 44 px', async ({ browser }) => {
  const errors: string[] = [];
  const phone = await newPage(browser, dmState(), errors, true); // 390x844, touch
  await phone.goto(`/c/${campaignId}`);
  const feed = section(phone);
  await expect(feed.getByRole('heading', { name: 'Activity' })).toBeVisible();
  await expect(feed.locator('li').first()).toBeVisible();
  await expectNoSidewaysScroll(phone, 'the overview with the activity feed');
  const small = await phone.evaluate(() => {
    const el = document.querySelector('cn-activity-feed');
    if (!el) return ['section missing'];
    // The same rule as phone-checks.smallTargets: 44 x 44, width and height
    return [...el.querySelectorAll<HTMLElement>('a[href],button')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ t: `${e.tagName} "${(e.textContent ?? '').trim().slice(0, 40)}"`, r: e.getBoundingClientRect() }))
      .filter((x) => x.r.width < 44 || x.r.height < 44)
      .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`);
  });
  expect(small, 'targets under 44 x 44 px in the activity section').toEqual([]);
  expect(errors.splice(0), 'errors in the phone browser').toEqual([]);
  await phone.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`axe: the activity section, ${theme} theme, ${width} px — 0 violations`, async ({ browser }) => {
      const errors: string[] = [];
      const page = await newPage(browser, dmState(), errors, width === 390);
      if (width !== 390) await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript((t) => localStorage.setItem('cn.theme', JSON.stringify(t)), theme);
      await page.goto(`/c/${campaignId}`);
      const feed = section(page);
      await expect(feed.locator('li').first()).toBeVisible();
      const results = await new AxeBuilder({ page }).include('cn-activity-feed').analyze();
      expect(results.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
      expect(errors.splice(0), 'errors in the axe browser').toEqual([]);
      await page.context().close();
    });
  }
}
