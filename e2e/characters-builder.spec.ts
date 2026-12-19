/**
 * The character builder (task C3.2): the ruleset-driven stepper against the real rules data — the 2024
 * class-first happy path end to end (the class step's level-1 sub-choices, the origin step's ability
 * set, kits, the Human origin feat and the two languages), the warn-only grammar (a rule-breaking pick
 * saves and the chip persists on the sheet, D11/D9), the 2014 species-first path with the merged
 * subrace picker and roll-or-type gold, the drafts (resume after reload, the two-tab reconciliation, a
 * confirmed Discard), the player-permission entry (D9's switch and cap), the legacy "Build this
 * character" adoption, and the phone stepper (390 and 320, phone-layout §9). Seeded through the API;
 * every name is the test's own.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { PLAYER_STATE } from './env';
import { api, baseUrl, confirmDialog, PHONE_DEVICE, sharedPage } from './support';
import { expectNoSidewaysScroll, smallFields, smallTargets } from './phone-checks';

const shared = sharedPage();

let cid24 = '';
let cid14 = '';
let legacyId = '';
let inviteToken = '';
let playerContext: BrowserContext | undefined;

/** A player session: the one players.spec.ts saved when the whole suite ran, else one fresh sign-up (the limit is 8 per minute). */
async function playerSession(browser: Browser): Promise<BrowserContext> {
  if (existsSync(PLAYER_STATE)) {
    const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 1440, height: 1000 }, storageState: PLAYER_STATE });
    const me = (await (await context.request.get('/api/auth/me')).json()) as { user?: { id: string } };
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
    data: { token: inviteToken, username: `bld${run}`, displayName: `Builder Player ${run}`, password: `pw-${run}-${randomBytes(6).toString('hex')}` },
    headers: { origin: baseUrl() },
  });
  expect(res.status(), 'register').toBe(201);
  const me = (await (await context.request.get('/api/auth/me')).json()) as { user?: { id: string } };
  expect(me.user, 'the registered player is signed in').toBeDefined();
  // Share the account with the later character specs (characters-sheet, characters accept their own invites
  // with it): the sign-up budget is 8 a minute and the full run's window is already tight, so the character
  // cluster registers once, not once per file (C7.1's "share one player account")
  await context.storageState({ path: PLAYER_STATE });
  return context;
}

/** The builder on a campaign, with the loading state settled. */
async function openBuilder(campaignId: string): Promise<Locator> {
  const { page } = shared;
  await page.goto(`/c/${campaignId}/character/new`);
  const builder = page.locator('cn-character-builder');
  await expect(builder.getByRole('heading', { level: 1 })).toBeVisible();
  return builder;
}

/** The 2024 class and origin steps: the fighting-style feat, the class skills, the origin bundle. */
async function buildFighterOrigin(builder: Locator) {
  // The class step: the class, its fighting-style feat (the 2024 level-1 sub-choice), two class skills
  await builder.getByLabel('Class').selectOption({ label: 'Fighter' });
  await expect(builder.getByText('Hit die d10')).toBeVisible();
  await builder.getByRole('checkbox', { name: 'Archery', exact: true }).check();
  await builder.getByRole('checkbox', { name: 'acrobatics' }).check();
  await builder.getByRole('checkbox', { name: 'athletics' }).check();
  await builder.getByRole('button', { name: /Next: Origin/ }).click();
  // The origin step: background (with its ability set), the kit, the species (with the Human origin feat), the two languages
  await expect(builder.getByRole('heading', { name: 'Step 2 of 5 — Origin' })).toBeVisible();
  await builder.getByLabel('Background').selectOption({ label: 'Acolyte' });
  await builder.getByLabel('+2').selectOption({ label: 'Intelligence' });
  await builder.getByLabel('+1').selectOption({ label: 'Wisdom' });
  await expect(builder.getByText('Skills granted: insight, religion')).toBeVisible();
  await expect(builder.getByText('Origin feat: magic initiate; cleric')).toBeVisible();
  await builder.getByRole('checkbox', { name: /^A — chain mail/ }).check();
  await builder.getByLabel('Species').selectOption({ label: 'Human' });
  await builder.getByRole('checkbox', { name: 'Alert', exact: true }).check();
  const languages = builder.getByRole('group', { name: /Languages/ });
  await languages.getByRole('checkbox', { name: 'Dwarvish' }).check();
  await languages.getByRole('checkbox', { name: 'Gnomish' }).check();
}

/** The standard array, assigned through the six selects. */
async function assignStandardArray(builder: Locator, scores: [string, string][]) {
  await builder.getByLabel('Standard array').check();
  for (const [ability, score] of scores) {
    await builder.getByLabel(ability).selectOption({ label: score });
  }
}

/**
 * Keyboard-only selection on a STATIC option list (the class select): arrows a focused native select until the wanted
 * label is chosen — no mouse, no `selectOption`. Reads the live selection between presses. The list does not re-render
 * while arrowing, so the read-then-press loop is deterministic here.
 */
async function chooseByArrows(page: Page, select: Locator, label: string) {
  await select.focus();
  for (let i = 0; i < 30; i++) {
    const current = await select.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent ?? '');
    if (current === label) return;
    await page.keyboard.press('ArrowDown');
  }
  throw new Error(`the keyboard never reached "${label}"`);
}

/**
 * Keyboard-only selection on a DYNAMIC option list (the six ability-score selects): types the label into a focused
 * native select — the browser's type-ahead jumps to the option whose label starts with the typed text — and then
 * verifies the live selection. No mouse, no `selectOption`.
 *
 * F1.3: the ability lists are re-rendered on every change (a score taken by one ability leaves the others' lists), so
 * the old blind ArrowDown loop raced the app: a press could land on a stale option, the read-then-press loop walked a
 * moving target, and a wrap-around press on the last option landed on "—" and deleted the score from the builder
 * state — the run-4 full-suite flake left Dexterity unset while every selection call had returned success. Type-ahead
 * matches by label, not position, so the re-rendered lists cannot move the target; the poll re-verifies after the
 * re-render settles and re-types if a reset still occurred.
 */
async function chooseByTyping(page: Page, select: Locator, label: string) {
  await select.focus();
  const read = () => select.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent ?? '');
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.keyboard.type(label);
    try {
      await expect.poll(read, { timeout: 3000 }).toBe(label);
      return;
    } catch {
      // a re-render reset the selection after the type-ahead: focus and type again
      await select.focus();
    }
  }
  throw new Error(`the keyboard never reached "${label}"`);
}

test.afterAll(async () => playerContext?.close());

test('seed: a 2024 campaign with a player, a 2014 campaign with a legacy character', async ({ browser }) => {
  const { page } = shared;
  cid24 = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Builder 2024 test', ruleset: '2024' })).id;
  inviteToken = (await api<{ token: string }>(page, 'POST', `/api/campaigns/${cid24}/invites`, { role: 'player' })).token;
  playerContext = await playerSession(browser);
  cid14 = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Builder 2014 test', ruleset: '2014' })).id;
  // A legacy character: the old form's facet values (classes, abilities, the tracking numbers) — the builder adopts them
  legacyId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${cid14}/pages`, { type: 'pc', title: 'Old Timer', visibility: 'all' })).id;
  const revision = (await api<{ revision: number }>(page, 'GET', `/api/campaigns/${cid14}/pages/${legacyId}`)).revision;
  await api(page, 'PATCH', `/api/campaigns/${cid14}/pages/${legacyId}`, {
    revision,
    facet: {
      classes: [{ classUid: 'class:fighter|phb', subclassUid: null, level: 1 }],
      abilities: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 },
      hpCurrent: 7,
      hpTemp: 3,
      inspiration: true,
    },
  });
});

test('the 2024 happy path: a level-1 Fighter through the whole stepper, saved to a sheet', async () => {
  const { page } = shared;
  const builder = await openBuilder(cid24);
  await expect(builder.getByRole('heading', { level: 1 })).toHaveText('New character · 2024 ruleset');
  // The ruleset's own step list (D1): class first, the origin bundle, then scores, alignment, details
  // Only visited steps are rail buttons; the rest are plain entries until reached (the doc's honest rail)
  const rail = builder.getByRole('navigation', { name: 'Steps' });
  for (const label of ['1 Class', '2 Origin', '3 Ability scores', '4 Alignment', '5 Details']) {
    await expect(rail).toContainText(label);
  }
  await expect(builder.getByRole('heading', { name: 'Step 1 of 5 — Class' })).toBeVisible();

  await buildFighterOrigin(builder);

  // The scores step: the standard array, with the placed background increases shown as the granted line
  await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
  await expect(builder.getByText(/Granted on top:/)).toContainText('+2 INT / +1 WIS');
  await assignStandardArray(builder, [
    ['Strength', '15'],
    ['Dexterity', '14'],
    ['Constitution', '13'],
    ['Intelligence', '8'],
    ['Wisdom', '10'],
    ['Charisma', '12'],
  ]);
  await expect(builder.getByText(/Totals:/)).toContainText('Strength 15');
  // Warn-only in action (D11): the findings inform — the Human's one unoffered skill choice is an honest △ — and never block
  const panel = builder.locator('cn-rule-check-panel');
  await expect(panel).toContainText('1 skill choices not made');
  await expect(panel).toContainText('Warnings stay on the sheet.');
  await expect(page.locator('#cn-bld-save-reason')).toHaveCount(0);

  // The alignment step (typed free text), then the details
  await builder.getByRole('button', { name: /Next: Alignment/ }).click();
  await builder.getByLabel('Alignment (typed — the engine does not check it)').fill('Lawful Good');
  await builder.getByRole('button', { name: /Next: Details/ }).click();
  await builder.getByLabel('Name').fill('Wren the Bold');
  // The GM may assign a player at save (D9); nobody assigned here
  await expect(builder.getByLabel('Player')).toBeVisible();
  const save = builder.getByRole('button', { name: 'Save character' });
  await expect(save).toBeEnabled();
  await save.click();

  // "Character created": the toast, then the sheet of the new page (D9: warnings ride it as chips)
  await expect(page.getByText('Character created')).toBeVisible();
  await page.waitForURL(new RegExp(`/c/${cid24}/p/`));
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: 'Fighter 1 · Acolyte · Human' })).toBeVisible();
  await expect(sheet.getByText('2024 ruleset · Level 1 · Proficiency +2')).toBeVisible();
  // The persisted-warning summary (D9) and the honest entry that rode the build
  await expect(sheet.getByText(/^△ \d+ warnings/)).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Rule warnings' })).toBeVisible();
  // The message rides the bottom list AND the Skills heading's △ chip (its screen-reader text), so .first()
  await expect(sheet.getByText('1 skill choices not made').first()).toBeVisible();
  await expect(sheet.locator('h3', { hasText: 'Skills' }).locator('.cn-badge-plain[title="1 skill choices not made"]')).toBeVisible();
});

test('the keyboard and focus contract: a step change moves focus to the heading and announces it, the panel focuses fields', async () => {
  const builder = await openBuilder(cid24);
  await builder.getByLabel('Class').selectOption({ label: 'Fighter' });
  await expect(builder.getByText('Hit die d10')).toBeVisible(); // the fetched entity settled; no further announcements race
  // D23/§10: the step change moves focus to the new step's heading (never body) and the polite region says it
  await builder.getByRole('button', { name: /Next: Origin/ }).click();
  const heading = builder.getByRole('heading', { name: 'Step 2 of 5 — Origin' });
  await expect(heading).toBeFocused();
  expect(await shared.page.evaluate(() => document.activeElement?.tagName)).toBe('H2');
  await expect(builder.getByRole('status')).toContainText('Step 2 of 5: Origin.');
  // The panel never steals focus: its entry navigates to the field's step first, then focuses the field
  const panel = builder.locator('cn-rule-check-panel');
  await panel.getByRole('button', { name: /no species chosen/ }).click();
  await expect(builder.getByLabel('Species')).toBeFocused();
  expect(await shared.page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  // Leave nothing behind: the draft of this test must not leak into the drafts test below
  await builder.getByRole('button', { name: 'Discard draft' }).click();
  await confirmDialog(shared.page, 'Discard');
  expect(await shared.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cn-bld-')))).toEqual([]);
});

test('keyboard-only completion: a whole build through arrows, Space, Enter and typing — never a mouse', async () => {
  const { page } = shared;
  const builder = await openBuilder(cid24);
  await expect(builder.getByRole('heading', { name: 'Step 1 of 5 — Class' })).toBeVisible();

  // The class: a focused select with a static list, driven with ArrowDown until Fighter is the chosen option
  await chooseByArrows(page, builder.getByLabel('Class'), 'Fighter');
  await expect(builder.getByText('Hit die d10')).toBeVisible();
  await builder.getByRole('button', { name: /Next: Origin/ }).focus();
  await page.keyboard.press('Enter');
  await expect(builder.getByRole('heading', { name: 'Step 2 of 5 — Origin' })).toBeFocused();

  // The origin rides as warnings (warn-only, D11): straight on to the scores
  await builder.getByRole('button', { name: /Next: Ability scores/ }).focus();
  await page.keyboard.press('Enter');
  await expect(builder.getByRole('heading', { name: 'Step 3 of 5 — Ability scores' })).toBeFocused();
  await builder.getByLabel('Standard array').focus();
  await page.keyboard.press('Space');
  for (const [ability, score] of [
    ['Strength', '15'],
    ['Dexterity', '14'],
    ['Constitution', '13'],
    ['Intelligence', '8'],
    ['Wisdom', '10'],
    ['Charisma', '12'],
  ] as [string, string][]) {
    await chooseByTyping(page, builder.getByLabel(ability), score);
  }
  await expect(builder.getByText(/Totals:/)).toContainText('Strength 15');

  // Alignment and the name: focused inputs, filled by typing
  await builder.getByRole('button', { name: /Next: Alignment/ }).focus();
  await page.keyboard.press('Enter');
  await builder.getByLabel('Alignment (typed — the engine does not check it)').focus();
  await page.keyboard.type('a keyboard outlook');
  await builder.getByRole('button', { name: /Next: Details/ }).focus();
  await page.keyboard.press('Enter');
  await builder.getByLabel('Name').focus();
  await page.keyboard.type('Key the Unmouseable');

  // Save with Enter, and the sheet of the new page arrives
  const save = builder.getByRole('button', { name: 'Save character' });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Character created')).toBeVisible();
  await page.waitForURL(new RegExp(`/c/${cid24}/p/`));
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: /Fighter 1/ })).toBeVisible();
});

test('the warn-only save: a rule-breaking pick saves and the sheet carries the chip', async () => {
  const { page } = shared;
  const builder = await openBuilder(cid24);
  await buildFighterOrigin(builder);
  // Point buy with an overspend: the counter goes negative and the panel says it — a △, never a block (D11)
  await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
  await builder.getByLabel('Point buy').check();
  await builder.getByLabel('Strength').selectOption({ label: '15' });
  await builder.getByLabel('Dexterity').selectOption({ label: '15' });
  await builder.getByLabel('Constitution').selectOption({ label: '15' });
  await builder.getByLabel('Intelligence').selectOption({ label: '14' });
  await expect(builder.getByText(/Points left:/)).toHaveText('Points left: -7 of 27');
  const panel = builder.locator('cn-rule-check-panel');
  await expect(panel.getByRole('button', { name: /above the 27-point budget/ })).toBeVisible();
  // aria-invalid marks technical errors only (D7): a warned build has none
  await expect(builder.locator('[aria-invalid=true]')).toHaveCount(0);

  await builder.getByRole('button', { name: /Next: Alignment/ }).click();
  await builder.getByRole('button', { name: /Next: Details/ }).click();
  await builder.getByLabel('Name').fill('Nia the Rule-Breaker');
  const save = builder.getByRole('button', { name: 'Save character' });
  await expect(save).toBeEnabled();
  await save.click();
  await page.waitForURL(new RegExp(`/c/${cid24}/p/`));
  // The save succeeded and the warning persisted to the sheet (D9: it stays on the sheet)
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: 'Fighter 1 · Acolyte · Human' })).toBeVisible();
  await expect(sheet.getByText(/27-point budget/).first()).toBeVisible();
});

test('the 2014 path: species first, the merged subrace picker, equipment lines and rolled gold', async () => {
  const { page } = shared;
  const builder = await openBuilder(cid14);
  await expect(builder.getByRole('heading', { level: 1 })).toHaveText('New character · 2014 ruleset');
  // The 2014 step list (D1): species first, and the subrace folded into the picker (D10)
  const rail = builder.getByRole('navigation', { name: 'Steps' });
  for (const label of ['1 Species', '2 Class', '3 Ability scores', '4 Background', '5 Equipment', '6 Alignment', '7 Details']) {
    await expect(rail).toContainText(label);
  }
  const species = builder.getByLabel('Species');
  await expect(species.getByRole('option', { name: 'Elf (High)' })).toBeAttached();
  await species.selectOption({ label: 'Elf (High)' });
  await expect(builder.getByText('Languages granted: common, elvish')).toBeVisible();

  await builder.getByRole('button', { name: /Next: Class/ }).click();
  await builder.getByLabel('Class').selectOption({ label: 'Fighter' });
  await builder.getByRole('checkbox', { name: 'acrobatics' }).check();
  await builder.getByRole('checkbox', { name: 'athletics' }).check();

  await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
  await assignStandardArray(builder, [
    ['Strength', '15'],
    ['Dexterity', '14'],
    ['Constitution', '13'],
    ['Intelligence', '8'],
    ['Wisdom', '12'],
    ['Charisma', '10'],
  ]);

  // The background step: its granted skills and its language picks (the species adds one more)
  await builder.getByRole('button', { name: /Next: Background/ }).click();
  await builder.getByLabel('Background').selectOption({ label: 'Acolyte' });
  await expect(builder.getByText('Skills granted: insight, religion')).toBeVisible();
  const languages = builder.getByRole('group', { name: /Languages \(\d of 3 picked\)/ });
  await languages.getByRole('checkbox', { name: 'Dwarvish' }).check();
  await languages.getByRole('checkbox', { name: 'Gnomish' }).check();
  await languages.getByRole('checkbox', { name: 'Halfling' }).check();

  // The equipment step: one option per line of the class list — or the rolled gold instead (D5)
  await builder.getByRole('button', { name: /Next: Equipment/ }).click();
  for (const line of ['Line 1', 'Line 2', 'Line 3', 'Line 4']) {
    await builder.getByLabel(line).selectOption({ index: 1 }); // the (a) option of each line
  }
  await builder.getByRole('button', { name: 'Roll gold' }).click();
  const gold = builder.getByLabel('Gold in gold pieces');
  await expect(gold).not.toBeEmpty();
  // The alignment step exists in 2014 too (C0.3 §1): typed free text, never checked (tier B)
  await builder.getByRole('button', { name: /Next: Alignment/ }).click();
  await builder.getByLabel('Alignment (typed — the engine does not check it)').fill('a test outlook');
  await builder.getByRole('button', { name: /Next: Details/ }).click();
  await builder.getByLabel('Name').fill('Tim the Old-Fashioned');
  await builder.getByRole('button', { name: 'Save character' }).click();

  await page.waitForURL(new RegExp(`/c/${cid14}/p/`));
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: 'Fighter 1 · Acolyte · Elf (High)' })).toBeVisible();
  await expect(sheet.getByText('2014 ruleset · Level 1 · Proficiency +2')).toBeVisible();
});

test('drafts: autosave, resume after reload, the two-tab reconciliation, a confirmed Discard', async () => {
  const { page } = shared;
  const builder = await openBuilder(cid24);
  await builder.getByLabel('Class').selectOption({ label: 'Fighter' });
  await builder.getByRole('button', { name: /Next: Origin/ }).click();
  await builder.getByLabel('Background').selectOption({ label: 'Acolyte' });
  await page.waitForTimeout(700); // the 300 ms debounced write
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cn-bld-')))).toHaveLength(1);

  // A reload resumes at the saved step with the banner (D10)
  await page.reload();
  const restored = page.locator('cn-character-builder');
  await expect(restored.getByText(/Draft from .+ restored — Step 2 of 5/)).toBeVisible();
  await expect(restored.getByRole('heading', { name: 'Step 2 of 5 — Origin' })).toBeVisible();
  await expect(restored.getByLabel('Background')).toHaveValue(/acolyte/);

  // The two-tab reconciliation (§4): the other tab's newer draft wins on savedAt
  const tab2 = await page.context().newPage();
  await tab2.goto(`/c/${cid24}/character/new`);
  const builder2 = tab2.locator('cn-character-builder');
  await expect(builder2.getByText(/Draft from .+ restored/)).toBeVisible();
  await builder2.getByLabel('Background').selectOption({ label: 'Charlatan' });
  await tab2.waitForTimeout(700);
  await expect(restored.getByText('Draft updated in another tab')).toBeVisible();
  await expect(restored.getByLabel('Background')).toHaveValue(/charlatan/);
  await tab2.close();

  // "Discard draft" asks through the app's own dialog and clears the key (§2.2)
  await restored.getByRole('button', { name: 'Discard draft' }).click();
  await confirmDialog(page, 'Discard', ['The choices you made here are removed from this browser.']);
  await expect(restored.getByText(/Draft from/)).toHaveCount(0);
  await expect(restored.getByLabel('Class')).toHaveValue('');
  await page.waitForTimeout(500); // the autosave must not resurrect the discarded draft
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cn-bld-')))).toEqual([]);
});

test("the player path: D9's switch and cap govern the entry, and a player creates their own character", async ({ browser }) => {
  const player = await playerContext!.newPage();
  await player.goto(`/c/${cid24}/party`);
  // The entry is visible while the campaign allows it, with the cap counter
  await expect(player.getByRole('button', { name: '+ Character', exact: true })).toBeVisible();
  await expect(player.getByText('0 of 3 characters')).toBeVisible();
  await player.getByRole('button', { name: '+ Character', exact: true }).click();
  await player.waitForURL(`**/c/${cid24}/character/new`);
  const builder = player.locator('cn-character-builder');
  await expect(builder.getByRole('heading', { level: 1 })).toHaveText('New character · 2024 ruleset');
  // A player never sees the GM's assignment pick
  await expect(builder.getByLabel('Player')).toHaveCount(0);

  // A short but score-complete build: the class, the standard array, a name — the rest rides as warnings
  await builder.getByLabel('Class').selectOption({ label: 'Fighter' });
  await builder.getByRole('button', { name: /Next: Origin/ }).click();
  await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
  await assignStandardArray(builder, [
    ['Strength', '15'],
    ['Dexterity', '14'],
    ['Constitution', '13'],
    ['Intelligence', '12'],
    ['Wisdom', '10'],
    ['Charisma', '8'],
  ]);
  await builder.getByRole('button', { name: /Next: Alignment/ }).click();
  await builder.getByRole('button', { name: /Next: Details/ }).click();
  await builder.getByLabel('Name').fill('Perrin the Player-Owned');
  await builder.getByRole('button', { name: 'Save character' }).click();
  await player.waitForURL(new RegExp(`/c/${cid24}/p/`));
  await expect(player.locator('cn-character-sheet').getByRole('heading', { name: /Fighter 1/ })).toBeVisible();

  // The counter moved; the switch off removes the entry (D9: players see it only while allowed)
  await player.goto(`/c/${cid24}/party`);
  await expect(player.getByText('1 of 3 characters')).toBeVisible();
  await api(shared.page, 'PATCH', `/api/campaigns/${cid24}`, { playersCanCreateCharacters: false });
  await player.goto(`/c/${cid24}/party`);
  await expect(player.getByRole('button', { name: '+ Character', exact: true })).toHaveCount(0);
  // The overview's entry is gone too, and the GM still has both
  await player.goto(`/c/${cid24}`);
  await expect(player.getByRole('button', { name: /open the character builder/ })).toHaveCount(0);
  const gm = await browser.newPage({ baseURL: baseUrl(), storageState: (await shared.page.context().storageState()) });
  await gm.goto(`/c/${cid24}/party`);
  await expect(gm.getByRole('button', { name: '+ Character', exact: true })).toBeVisible();
  await gm.goto(`/c/${cid24}`);
  await expect(gm.getByRole('button', { name: /open the character builder/ })).toBeVisible();
  await gm.close();
  await player.close();
});

test("the legacy adoption: \"Build this character\" seeds the stepper from the old facet and keeps the tracking numbers", async () => {
  const { page } = shared;
  await page.goto(`/c/${cid14}/p/${legacyId}`);
  await expect(page.getByText('This character has no structured sheet.')).toBeVisible();
  // The old form's tracking numbers are the adoption's promise: they must survive the build untouched
  await expect(page.getByLabel('Current HP')).toHaveValue('7');
  await page.getByRole('button', { name: 'Build this character' }).click();
  const builder = page.locator('cn-character-builder');
  await expect(builder.getByText('Build this character · 2014 ruleset')).toBeVisible();
  // Seeded from the facet: the class and the stored abilities came over (the stored scores win, §13)
  await builder.getByRole('button', { name: /Next: Class/ }).click();
  await expect(builder.getByLabel('Class')).toHaveValue(/fighter/);
  await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
  await expect(builder.getByLabel('Enter rolled results')).toBeChecked();
  await expect(builder.getByLabel('Strength')).toHaveValue('15');
  await builder.getByRole('button', { name: /Next: Background/ }).click();
  await builder.getByRole('button', { name: /Next: Equipment/ }).click();
  await builder.getByRole('button', { name: /Next: Alignment/ }).click();
  await builder.getByRole('button', { name: /Next: Details/ }).click();
  await builder.getByRole('button', { name: 'Save character sheet' }).click();
  // The sheet replaced the legacy block in place, and the facet's tracking numbers never moved
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: /Fighter 1/ })).toBeVisible();
  await expect(page.getByLabel('Current HP')).toHaveValue('7');
  const stored = (await api<{ facet: Record<string, unknown> }>(page, 'GET', `/api/campaigns/${cid14}/pages/${legacyId}`)).facet;
  expect(stored['hpCurrent']).toBe(7);
  expect(stored['hpTemp']).toBe(3);
  expect(stored['inspiration']).toBe(true);
});

test('the C3.3 adoption: a multiclass legacy facet is adopted whole, and a half-finished adoption survives a reload', async () => {
  const { page } = shared;
  // The other shape the old form allowed: two classes, no species, odd scores — illegal parts warn, never block
  const second = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${cid14}/pages`, { type: 'pc', title: 'Two Classes', visibility: 'all' })).id;
  const rev = (await api<{ revision: number }>(page, 'GET', `/api/campaigns/${cid14}/pages/${second}`)).revision;
  await api(page, 'PATCH', `/api/campaigns/${cid14}/pages/${second}`, {
    revision: rev,
    facet: {
      classes: [
        { classUid: 'class:fighter|phb', subclassUid: null, level: 3 },
        { classUid: 'class:wizard|phb', subclassUid: null, level: 2 },
      ],
      abilities: { str: 16, dex: 10, con: 14, int: 15, wis: 9, cha: 8 },
      hpCurrent: 20,
    },
  });
  await page.goto(`/c/${cid14}/p/${second}`);
  await expect(page.getByText('This character has no structured sheet.')).toBeVisible();
  await expect(page.getByLabel('Current HP')).toHaveValue('20');
  await page.getByRole('button', { name: 'Build this character' }).click();
  const builder = page.locator('cn-character-builder');
  // The honesty line on the class step: the stepper edits the first class; the second rides unchanged (nothing silently lost)
  await builder.getByRole('button', { name: /Next: Class/ }).click();
  await expect(builder.getByText('1 more class is kept unchanged from the old form.')).toBeVisible();
  await page.waitForTimeout(700); // the debounced draft write

  // Nothing is lost halfway (C3.3): a reload resumes the adoption draft, extras intact
  await page.reload();
  await expect(page.getByText('This character has no structured sheet.')).toBeVisible();
  await page.getByRole('button', { name: 'Build this character' }).click();
  await expect(page.locator('cn-character-builder').getByText(/Draft from .+ restored/)).toBeVisible();
  await expect(page.locator('cn-character-builder').getByText('Step 2 of 7 — Class')).toBeVisible();
  await expect(page.locator('cn-character-builder').getByText('1 more class is kept unchanged from the old form.')).toBeVisible();
  // The old fields stay as they were until the user confirms
  await expect(page.getByLabel('Current HP')).toHaveValue('20');

  // Walk the seeded build to the save (the draft resumed on the class step); the missing pieces ride as warnings (D11 warn only)
  await builder.getByRole('button', { name: /Next: Ability scores/ }).click();
  await builder.getByRole('button', { name: /Next: Background/ }).click();
  await builder.getByRole('button', { name: /Next: Equipment/ }).click();
  await builder.getByRole('button', { name: /Next: Alignment/ }).click();
  await builder.getByRole('button', { name: /Next: Details/ }).click();
  await builder.getByRole('button', { name: 'Save character sheet' }).click();
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: /Fighter 3/ })).toBeVisible();
  // The whole character came over: both classes, the summed level, and the by-hand note on the sheet
  await expect(sheet.getByRole('heading', { name: /Wizard 2/ })).toBeVisible();
  await expect(sheet.getByText('2014 ruleset · Level 5')).toBeVisible();
  await expect(sheet.getByText('1 more class is kept unchanged from the old form').first()).toBeVisible();
  // The old tracking number survived the confirm-and-save (the sheet writes the facets in one transaction)
  await expect(page.getByLabel('Current HP')).toHaveValue('20');
});

test('the phone stepper: 390 and 320 px (D22: the counter, dots, Back/Next in flow, the panel under the title)', async ({ browser }) => {
  const dm = await shared.page.context().storageState();
  for (const [where, contextOptions] of [
    ['390', { ...PHONE_DEVICE }],
    ['320', { viewport: { width: 320, height: 640 } }],
  ] as const) {
    const context = await browser.newContext({ baseURL: baseUrl(), storageState: dm, ...contextOptions });
    const phone = await context.newPage();
    await phone.goto(`/c/${cid14}/character/new`);
    const builder = phone.locator('cn-character-builder');
    await expect(builder.getByRole('heading', { level: 1 })).toBeVisible();
    // The collapsed rail: "Step k of n", the dots, and the Steps button
    await expect(builder.getByText(/^Step 1 of 7 · Species$/)).toBeVisible();
    await expect(builder.getByRole('button', { name: /^Steps/ })).toBeVisible();
    // The rule-check panel is the block under the step title, collapsed to its counts line
    const panel = builder.locator('cn-rule-check-panel');
    await expect(panel.getByRole('button', { name: /^Show/ })).toBeVisible();
    await panel.getByRole('button', { name: /^Show/ }).click();
    await expect(panel.getByRole('button', { name: /^Hide/ })).toBeVisible();
    // Back/Next sit in the flow (D22): no fixed bottom bar — the buttons scroll with the step
    await expect(builder.getByRole('button', { name: /^Back/ })).toBeVisible();
    await builder.getByRole('button', { name: /Next: Class/ }).click();
    await expect(builder.getByText(/^Step 2 of 7 · Class$/)).toBeVisible();
    // No sideways scroll, every control at least 44 px, every field 16 px and 44 px tall (phone-layout §9)
    await expectNoSidewaysScroll(phone, `builder ${where}`);
    expect(await smallTargets(phone), `targets ${where}`).toEqual([]);
    expect(await smallFields(phone), `fields ${where}`).toEqual([]);
    await context.close();
  }
});
