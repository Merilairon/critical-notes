/**
 * The character sheet view (task C3.1): the structured sheet section of a PC page — the D14 tracking band's
 * writes and their server answers, the 409 stale flow, the viewer-permission states, focus handling (never
 * `body`), the live `page-updated` announcements on a second viewer, the legacy character, the PDF popover's
 * dynamic page list against the C5.3 contract, the C3.4 rest group's spend → short rest → long rest flows on
 * both rulesets, and the phone-width checks (390 and 320) from docs/design/phone-layout.md §9. The characters
 * are seeded through the API inside the test; every name here is the test's own (no rules text in fixtures or
 * screenshots).
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { PLAYER_STATE } from './env';
import { api, baseUrl, PHONE_DEVICE, sharedPage } from './support';
import { expectNoSidewaysScroll, smallFields, smallTargets } from './phone-checks';

const shared = sharedPage();
/** How long a live-stream change may take to reach a second viewer. */
const LIVE = 5_000;

let cid = '';
let wrenId = '';
let niaId = '';
let legacyId = '';
let brakkId = '';
let modernCid = '';
let modernBrakkId = '';
let inviteToken = '';
let playerContext: BrowserContext | undefined;
let playerId = '';

/** A legal level-1 2014 build (the same shape the engine's real-data tests use; only identifiers, no rules text). */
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

/** A legal level-1 barbarian (C3.4: the rage resource makes the rulesets' short-rest recovery visibly differ). */
const barbarianBuild = () => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 16, dex: 14, con: 15, int: 9, wis: 13, cha: 11 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:acolyte|phb',
  classes: [{ classUid: 'class:barbarian|phb', level: 1 }],
  skills: ['athletics', 'intimidation'],
  languages: ['common'],
});

/** A player session: the one players.spec.ts saved when the whole suite ran, else one fresh sign-up (the limit is 8 per minute). */
async function playerSession(browser: Browser): Promise<BrowserContext> {
  if (existsSync(PLAYER_STATE)) {
    const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 1440, height: 1000 }, storageState: PLAYER_STATE });
    const me = (await (await context.request.get('/api/auth/me')).json()) as { user?: { id: string } };
    if (me.user) {
      const res = await context.request.post(`/api/invites/${inviteToken}/accept`, { headers: { origin: baseUrl() } });
      expect(res.ok(), `accept invite: ${res.status()}`).toBe(true);
      playerId = me.user.id;
      return context;
    }
    await context.close();
  }
  const run = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
  const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 1440, height: 1000 }, storageState: { cookies: [], origins: [] } });
  const res = await context.request.post('/api/auth/register', {
    data: { token: inviteToken, username: `chr${run}`, displayName: `Sheet Player ${run}`, password: `pw-${run}-${randomBytes(6).toString('hex')}` },
    headers: { origin: baseUrl() },
  });
  expect(res.status(), 'register').toBe(201);
  playerId = ((await (await context.request.get('/api/auth/me')).json()) as { user: { id: string } }).user.id;
  return context;
}

test.afterAll(async () => playerContext?.close());

test('seed: a campaign with a sheet-backed character, an ownerless one and a legacy page', async ({ browser }) => {
  const { page } = shared;
  cid = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Sheet test', ruleset: '2014' })).id;
  inviteToken = (await api<{ token: string }>(page, 'POST', `/api/campaigns/${cid}/invites`, { role: 'player' })).token;
  playerContext = await playerSession(browser);
  // Wren belongs to the player (the owner case); Nia to nobody (the viewer case for a player)
  wrenId = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, {
      title: 'Wren the Bold',
      playerUserId: playerId,
      build: build(),
      gmNotes: 'GM-ONLY-SENTINEL the villain behind this character',
    })
  ).page.id;
  niaId = (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Nia the Quiet', build: build() })).page.id;
  legacyId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${cid}/pages`, { type: 'pc', title: 'Old Timer' })).id;
  // C3.4: a barbarian for the rage resource, and a 2024-ruleset campaign (legacy content allowed) with its own
  brakkId = (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Brakk', build: barbarianBuild() })).page.id;
  modernCid = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Sheet test modern', ruleset: '2024', crossEdition: true })).id;
  modernBrakkId = (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${modernCid}/characters`, { title: 'Brakk the Modern', build: barbarianBuild() })).page.id;
});

test('the sheet renders for a sheet-backed character', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${wrenId}`);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: 'Wizard 1 · Acolyte · Human' })).toBeVisible();
  await expect(sheet.getByText('2014 ruleset · Level 1 · Proficiency +2')).toBeVisible();
  await expect(sheet.getByLabel('Play tracking')).toBeVisible();
  await expect(sheet.getByText('0 of 3').first()).toBeVisible(); // both death-save groups start empty
  await expect(sheet.getByText('save DC 13')).toBeVisible();
  await expect(sheet.getByText('Slots:')).toContainText('1st 2');
  await expect(sheet.getByText('Fire Bolt')).toBeVisible();
  // Every derived number shows the rule behind it as title text
  await expect(sheet.locator('[title*="modifier"]')).not.toHaveCount(0);
  // The GM sees the GM notes; the Level up entry is live for an editor (C4.1, D12)
  await expect(sheet.getByRole('heading', { name: 'GM notes' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Level up' })).toBeEnabled();
  // Equipment is a view over the inventory (C0.4 §4): an empty one says so, and the inventory is linked
  await expect(sheet.getByRole('link', { name: 'inventory' })).toBeVisible();
  await expect(sheet.getByText('Nothing yet.')).toBeVisible();
});

test('a tracking band edit flows to the server and back', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${wrenId}`);
  const band = page.getByLabel('Play tracking');
  const before = (await api<{ sheet: { revision: number } }>(page, 'GET', `/api/campaigns/${cid}/pages/${wrenId}/sheet`)).sheet;

  // A death-save tick: no optimism — the pip fills from the server's answer
  await band.getByRole('button', { name: 'Add a death-save failure to Wren the Bold' }).click();
  await expect(band.getByText('1 of 3')).toBeVisible();
  // The editing client hears its own change in the live region (the latest sentence, not the whole sheet)
  await expect(page.locator('cn-character-sheet [role=status]').first()).toContainText(/failure/);
  // A condition through the picker, with a note
  await band.getByRole('button', { name: '+ Condition' }).click();
  await band.locator('select').selectOption({ label: 'Blinded' });
  await band.getByLabel('Note for the condition of Wren the Bold').fill('until dawn');
  await band.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(band.getByText('Blinded')).toBeVisible();
  await expect(band.getByText('(until dawn)')).toBeVisible();

  // It survives a reload, and the server agrees
  await page.reload();
  await expect(page.getByLabel('Play tracking').getByText('1 of 3')).toBeVisible();
  const after = (await api<{ sheet: { revision: number; deathSaves: { failures: number } } }>(page, 'GET', `/api/campaigns/${cid}/pages/${wrenId}/sheet`)).sheet;
  expect(after.revision).toBeGreaterThan(before.revision);
  expect(after.deathSaves.failures).toBe(1);

  // The owner edits through the same route from their own browser
  const playerPage = await playerContext!.newPage();
  await playerPage.goto(`/c/${cid}/p/${wrenId}`);
  await expect(playerPage.getByLabel('Play tracking')).toBeVisible();
  await playerPage.getByRole('button', { name: 'Remove a death-save failure from Wren the Bold' }).click();
  await expect(playerPage.getByLabel('Play tracking').getByText('0 of 3')).toBeVisible();
  await playerPage.close();
});

test('a stale tracking edit (409) shows the fresh values and keeps focus', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${wrenId}`);
  const band = page.getByLabel('Play tracking');
  await expect(band).toBeVisible(); // the initial read landed before the test blocks any refetch
  const current = (await api<{ sheet: { revision: number } }>(page, 'GET', `/api/campaigns/${cid}/pages/${wrenId}/sheet`)).sheet;
  // A live client normally refreshes on the peer's `page-updated` pointer before a stale click can leave; the 409
  // path is what happens when that refetch cannot land (a dropped stream, a slow answer). The test blocks it.
  await page.route('**/pages/*/sheet', (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 404 }) : route.continue()));
  // A peer's write lands between the browser's read and its click: the browser's revision is now stale
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${wrenId}/sheet`, {
    revision: current.revision,
    tracking: { deathSaves: { successes: 2, failures: 0 }, conditions: [{ uid: 'condition:poisoned|phb' }] },
  });
  const stepper = band.getByRole('button', { name: 'Add a death-save failure to Wren the Bold' });
  await stepper.focus();
  await stepper.click();
  // (The page editor's own body autosave may show its conflict banner too — its save raced the same peer write)
  await expect(page.locator('cn-character-sheet [role=alert]')).toContainText('Changed underneath');
  // The fresh values show (the peer's write), focus stays on the control used, never body
  await expect(band.getByText('2 of 3')).toBeVisible();
  await expect(band.getByText('Poisoned')).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  await expect(stepper).toBeFocused();
  // The editor re-applies on the fresh revision; the old write was never replayed
  await stepper.click();
  await expect(band.getByText('1 of 3')).toBeVisible();
  const settled = (await api<{ sheet: { deathSaves: { failures: number } } }>(page, 'GET', `/api/campaigns/${cid}/pages/${wrenId}/sheet`)).sheet;
  expect(settled.deathSaves.failures).toBe(1);
  await page.unroute('**/pages/*/sheet');
});

test('the viewer-permission states (D18) and focus handling', async () => {
  const { page } = shared;
  // A GM on the ownerless character: full edit, GM notes present (a GM sees every GM-only field)
  await page.goto(`/c/${cid}/p/${niaId}`);
  await expect(page.getByRole('button', { name: 'Add a death-save success to Nia the Quiet' })).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'GM notes' })).toBeVisible();

  // A player on the ownerless character: a viewer — controls disabled with the reason, no Level up, no GM notes
  const viewer = await playerContext!.newPage();
  await viewer.goto(`/c/${cid}/p/${niaId}`);
  const band = viewer.getByLabel('Play tracking');
  await expect(band.getByRole('button', { name: 'Add a death-save success to Nia the Quiet' })).toBeDisabled();
  await expect(band.getByText('Only the owner or the GM may change this during play.')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Level up' })).toHaveCount(0); // entry buttons render absent, not greyed
  await expect(viewer.locator('textarea')).toHaveCount(0); // GM notes are absent, not disabled

  // The same player on their own character: the owner's controls are enabled, and the GM-only field is still absent
  await viewer.goto(`/c/${cid}/p/${wrenId}`);
  await expect(viewer.getByRole('button', { name: 'Add a death-save success to Wren the Bold' })).toBeEnabled();
  await expect(viewer.locator('cn-character-sheet')).not.toContainText('GM-ONLY-SENTINEL');
  // A chip removal moves focus to the nearest surviving control, never body
  const chip = viewer.getByRole('button', { name: /Remove condition Blinded/ });
  if (await chip.count()) {
    await chip.focus();
    await chip.click();
    await expect(viewer.getByRole('button', { name: /Remove condition Blinded/ })).toHaveCount(0);
    expect(await viewer.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  }
  await viewer.close();
});

test("a peer tracking change reaches a second viewer live, announced as a diff", async () => {
  const viewer = await playerContext!.newPage();
  await viewer.goto(`/c/${cid}/p/${wrenId}`);
  await expect(viewer.getByLabel('Play tracking')).toBeVisible();
  const before = (await api<{ sheet: { revision: number } }>(shared.page, 'GET', `/api/campaigns/${cid}/pages/${wrenId}/sheet`)).sheet;
  // The GM (the API) concentrates the character: the viewer's sheet refetches and the live region says the diff only
  await api(shared.page, 'PATCH', `/api/campaigns/${cid}/pages/${wrenId}/sheet`, { revision: before.revision, tracking: { concentration: 'a held spell' } });
  await expect(viewer.locator('cn-character-sheet [role=status]').first()).toContainText('concentrates on', { timeout: LIVE });
  await expect(viewer.getByRole('textbox', { name: 'Concentration of Wren the Bold' })).toHaveValue('a held spell', { timeout: LIVE });
  await viewer.close();
});

test('a legacy character shows the old form, the honest prompt and the builder entry', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${legacyId}`);
  // The old PC form stays exactly where it was (the "Play details" label itself is the phone summary, hidden on desktop)
  await expect(page.locator('cn-facet-form')).toBeVisible();
  await expect(page.getByLabel('Current HP')).toBeVisible();
  // The sheet section says what is missing and offers the builder entry (live since C3.2)
  await expect(page.getByText('This character has no structured sheet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Build this character' })).toBeEnabled();
  await expect(page.getByTitle('Build this character first')).toBeDisabled();
  // The entry opens the stepper in place, seeded from the legacy facets (a <p> headline over the page, not an <h1>)
  await page.getByRole('button', { name: 'Build this character' }).click();
  await expect(page.locator('cn-character-builder')).toBeVisible();
  await expect(page.locator('cn-character-builder')).toContainText('Build this character · 2014 ruleset');
});

test('the PDF popover: a dynamic page list and the C5.3 download contract', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${wrenId}`);
  await page.getByRole('button', { name: /PDF/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export sheet' });
  await expect(dialog).toBeVisible();
  // The pages list is data from the sheet: this character has spells, so the spells page is offered
  await expect(dialog.getByText('Spells page (3)')).toBeVisible();
  await expect(dialog.getByLabel('A4')).toBeChecked(); // the remembered default

  // The C5.3 route is built in parallel: the test answers the contract itself
  await page.route('**/sheet.pdf*', (route) =>
    route.fulfill({ status: 200, headers: { 'Content-Disposition': 'attachment; filename="wren.pdf"', 'Content-Type': 'application/pdf' }, body: 'PDF-TEST-BYTES' }),
  );
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('sheet.pdf')) asked.push(request.url());
  });
  await dialog.getByRole('button', { name: 'Export PDF' }).click();
  await expect(page.locator('cn-character-sheet [role=status]').first()).toContainText('PDF exported.');
  expect(asked[0]).toContain('size=a4');
  expect(asked[0]).toContain('pages=all');

  // A failure shows the page alert with the server's readable message (a 404 is today's honest case: C5.3 is not in the tree yet)
  await page.getByRole('button', { name: /PDF/ }).click();
  await page.route('**/sheet.pdf*', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'The PDF export is not available here' }) }));
  await page.getByRole('dialog', { name: 'Export sheet' }).getByRole('button', { name: 'Export PDF' }).click();
  await expect(page.locator('cn-character-sheet [role=alert]')).toContainText('The PDF export is not available here');
});

test('a rest flows: spend, short rest, long rest (C3.4, 2014 ruleset)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${wrenId}`);
  const band = page.getByLabel('Play tracking');
  const slots = band.getByRole('group', { name: 'Spell slots of Wren the Bold' });
  const dice = band.getByRole('group', { name: 'Hit dice of Wren the Bold' });

  // The rest group renders with the pools this wizard has — slots and hit dice, no class resources
  await expect(band.getByRole('button', { name: 'Short rest' })).toBeVisible();
  await expect(band.getByRole('button', { name: 'Long rest' })).toBeVisible();
  await expect(slots.getByText('0/2')).toBeVisible();
  await expect(dice.getByText('0/1')).toBeVisible();
  await expect(band.getByRole('group', { name: 'Class resources of Wren the Bold' })).toHaveCount(0);

  // Spend a slot and the hit die: no optimism, the server's answer re-renders the stepper
  await slots.getByRole('button', { name: 'Spend one more 1st-level slot of Wren the Bold' }).click();
  await expect(slots.getByText('1/2')).toBeVisible();
  await dice.getByRole('button', { name: 'Spend one more Wizard hit die of Wren the Bold' }).click();
  await expect(dice.getByText('1/1')).toBeVisible();

  // A short rest (2014): non-pact slots and hit dice stay spent
  await band.getByRole('button', { name: 'Short rest' }).click();
  await expect(page.locator('cn-character-sheet [role=status]').first()).toContainText('took a short rest');
  await expect(slots.getByText('1/2')).toBeVisible();
  await expect(dice.getByText('1/1')).toBeVisible();

  // A long rest: everything returns, and the state survives a reload
  await band.getByRole('button', { name: 'Long rest' }).click();
  await expect(slots.getByText('0/2')).toBeVisible();
  await expect(dice.getByText('0/1')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Play tracking').getByRole('group', { name: 'Spell slots of Wren the Bold' }).getByText('0/2')).toBeVisible();
  const sheet = (await api<{ sheet: { rest: { slots: { max: number[]; spent: number[] }; hitDice: { spent: number }[] } } }>(page, 'GET', `/api/campaigns/${cid}/pages/${wrenId}/sheet`)).sheet;
  // The real slot table pads to nine levels; every level is back to unspent
  expect(sheet.rest.slots.spent).toEqual(sheet.rest.slots.max.map(() => 0));
  expect(sheet.rest.hitDice[0]!.spent).toBe(0);
});

test('rage recovers on a short rest only in the 2024 ruleset (C3.4)', async () => {
  const { page } = shared;
  // 2014: a short rest recovers no rage
  await page.goto(`/c/${cid}/p/${brakkId}`);
  const band = page.getByLabel('Play tracking');
  const resources = band.getByRole('group', { name: 'Class resources of Brakk' });
  await expect(resources.getByText('0/2')).toBeVisible();
  await resources.getByRole('button', { name: 'Spend one more use of Rage for Brakk' }).click();
  await expect(resources.getByText('1/2')).toBeVisible();
  await resources.getByRole('button', { name: 'Spend one more use of Rage for Brakk' }).click();
  await expect(resources.getByText('2/2')).toBeVisible();
  await band.getByRole('button', { name: 'Short rest' }).click();
  await expect(page.locator('cn-character-sheet [role=status]').first()).toContainText('took a short rest');
  await expect(resources.getByText('2/2')).toBeVisible(); // 2014 rage: no short-rest recovery
  await band.getByRole('button', { name: 'Long rest' }).click();
  await expect(resources.getByText('0/2')).toBeVisible();

  // 2024: one use returns on a short rest, all on a long rest
  await page.goto(`/c/${modernCid}/p/${modernBrakkId}`);
  const modern = page.getByLabel('Play tracking');
  const modernResources = modern.getByRole('group', { name: 'Class resources of Brakk the Modern' });
  await expect(modernResources.getByText('0/2')).toBeVisible();
  await modernResources.getByRole('button', { name: 'Spend one more use of Rage for Brakk the Modern' }).click();
  await expect(modernResources.getByText('1/2')).toBeVisible();
  await modernResources.getByRole('button', { name: 'Spend one more use of Rage for Brakk the Modern' }).click();
  await expect(modernResources.getByText('2/2')).toBeVisible();
  await modern.getByRole('button', { name: 'Short rest' }).click();
  await expect(modernResources.getByText('1/2')).toBeVisible(); // 2024 rage: one use returns on a short rest
  await modern.getByRole('button', { name: 'Long rest' }).click();
  await expect(modernResources.getByText('0/2')).toBeVisible();
});

test('the phone treatment: 390 and 320 px (as the character owner sees it)', async ({ browser }) => {
  const player = await playerContext!.storageState();
  for (const [where, contextOptions] of [
    ['390', { ...PHONE_DEVICE }],
    ['320', { viewport: { width: 320, height: 640 } }],
  ] as const) {
    const context = await browser.newContext({ baseURL: baseUrl(), storageState: player, ...contextOptions });
    const phone = await context.newPage();
    await phone.goto(`/c/${cid}/p/${wrenId}`);
    const sheet = phone.locator('cn-character-sheet');
    const band = sheet.getByLabel('Play tracking');
    // The build sections sit in their own collapsed details; the tracking band stays outside them, visible
    const buildDetails = sheet.locator('details', { hasText: 'Character sheet' });
    await expect(buildDetails).toHaveJSProperty('open', false);
    await expect(buildDetails.locator('summary')).toContainText('Character sheet');
    await expect(buildDetails.locator('summary')).toContainText('AC');
    await expect(band).toBeVisible();
    await expect(buildDetails.getByLabel('Play tracking')).toHaveCount(0);
    // 1.5.3 (D29–D31): the combat rows stay always visible; the rest group sits behind its own disclosure
    // inside the band — default collapsed on every load, no stored preference
    await expect(band.getByRole('group', { name: 'Death saves of Wren the Bold' })).toBeVisible();
    const restDisclosure = band.locator('details');
    await expect(restDisclosure).toHaveCount(1);
    await expect(restDisclosure).toHaveJSProperty('open', false);
    const restSummary = restDisclosure.locator('summary');
    await expect(restSummary).toContainText('Rest and resources');
    await expect(restSummary).toContainText('slot level'); // the digest lists the pools present
    await expect(restDisclosure.getByRole('button', { name: 'Short rest' })).not.toBeVisible();
    // No sideways scroll, every control at least 44 px, every field 16 px and 44 px tall (phone-layout §9),
    // measured with the disclosure closed (the default) and open (the disclosed controls measured too).
    // The facet form's inline reference links are measured too (F2.2 gave them the 44 px touch target).
    await expectNoSidewaysScroll(phone, `sheet ${where}`);
    expect(await smallTargets(phone), `targets ${where} closed`).toEqual([]);
    expect(await smallFields(phone), `fields ${where} closed`).toEqual([]);
    // Open the disclosure: the rest group appears, every disclosed control still meets the floor
    await restSummary.click();
    await expect(restDisclosure).toHaveJSProperty('open', true);
    await expect(restDisclosure.getByRole('button', { name: 'Short rest' })).toBeVisible();
    await expectNoSidewaysScroll(phone, `sheet ${where} open`);
    expect(await smallTargets(phone), `targets ${where} open`).toEqual([]);
    // A write through a disclosed control: the same one write path, and the disclosure stays open
    // across the answer's re-render (the open state is signal-held, not a DOM default)
    const slots = restDisclosure.getByRole('group', { name: 'Spell slots of Wren the Bold' });
    await slots.getByRole('button', { name: 'Spend one more 1st-level slot of Wren the Bold' }).click();
    await expect(slots.getByText('1/2')).toBeVisible();
    await expect(restDisclosure).toHaveJSProperty('open', true);
    // The write persists; a reload returns the disclosure to its collapsed default (D31)
    await phone.reload();
    await expect(restDisclosure).toHaveJSProperty('open', false);
    await restSummary.click();
    await expect(slots.getByText('1/2')).toBeVisible();
    // A long rest through the disclosed button resets the pools, so the next width's leg starts clean
    await restDisclosure.getByRole('button', { name: 'Long rest' }).click();
    await expect(slots.getByText('0/2')).toBeVisible();
    // Keyboard operation: Enter on the focused summary toggles (native details semantics), focus never body.
    // The disclosure is open here (opened above): Enter closes it, Enter opens it again.
    await restSummary.focus();
    await phone.keyboard.press('Enter');
    await expect(restDisclosure).toHaveJSProperty('open', false);
    await phone.keyboard.press('Enter');
    await expect(restDisclosure).toHaveJSProperty('open', true);
    expect(await phone.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
    // Click toggles too, and focus stays on the summary, never body
    await restSummary.click();
    await expect(restDisclosure).toHaveJSProperty('open', false);
    expect(await phone.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
    await context.close();
  }
});
