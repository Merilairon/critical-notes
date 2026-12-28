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

/** 1.6.3 (D41): the prepared list read tolerantly — the per-class map when one is stored, else the legacy
 * flat list. These specs are single-class, so the first map entry is that class's list (multiclass specs
 * key by class uid, like characters-levelup.spec.ts does). */
type SpellsShape = { prepared?: string[]; preparedByClass?: Record<string, string[]>; cantrips?: string[] };
const preparedOf = (sheet: { build: { spells: SpellsShape } }): string[] => {
  const spells = sheet.build.spells;
  const map = spells.preparedByClass;
  if (map && typeof map === 'object' && Object.keys(map).length) return Object.values(map)[0] ?? [];
  return spells.prepared ?? [];
};

let cid = '';
let wrenId = '';
let niaId = '';
let legacyId = '';
let brakkId = '';
let modernCid = '';
let modernBrakkId = '';
let clericId = '';
let modernBardId = '';
let mixedId = '';
let wizard3Id = '';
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

/** A legal level-1 2014 cleric: restLong prepared caster, 3 cantrips, prepared 4 = level 1 + Wis mod 3 (C7.4 e2e). */
const clericBuild = () => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 9, dex: 14, con: 15, int: 10, wis: 16, cha: 11 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:acolyte|phb',
  classes: [{ classUid: 'class:cleric|phb', level: 1 }],
  skills: ['medicine', 'persuasion'],
  languages: ['common'],
  spells: {
    cantrips: ['spell:guidance|phb', 'spell:spare the dying|phb', 'spell:thaumaturgy|phb'],
    known: [],
    prepared: ['spell:cure wounds|phb', 'spell:bless|phb', 'spell:shield of faith|phb', 'spell:detect magic|phb'],
  },
});

/** 1.6.3 (C8.5, D45): a 2014 Wizard at `level` — the surveyed long-rest cantrip replacement (Cantrip
 * Formulas at class level 3) anchor for the tracking band's offer. Level 1 reads exact (3 cantrips,
 * prepared 4 = 1 + Int mod 3); level 3 carries honest warn-only count gaps. */
const wizardBuild = (level: number) => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:acolyte|phb',
  classes: [{ classUid: 'class:wizard|phb', level }],
  skills: ['arcana', 'history'],
  languages: ['common'],
  spells: {
    cantrips: ['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:light|phb'],
    known: [],
    prepared: ['spell:magic missile|phb', 'spell:shield|phb', 'spell:sleep|phb', 'spell:detect magic|phb'],
  },
});

/** 1.6.3 (C8.4, D41): the D38 mixed-timing shape inside one edition — a restLong XPHB paladin (prepared 2
 * at level 1 with Cha 14, the R24-07 mirror's numbers) beside a level-locked XPHB bard (prepared 4 from its
 * progression), each with its own per-class prepared list (map-carrying). Both class names resolve in the
 * 2024 campaign's options vocabulary, unlike a cross-edition pair (PHB content reads as raw uids there). */
const mixedTimingBuild = () => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 17, dex: 10, con: 14, int: 8, wis: 12, cha: 14 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:acolyte|phb',
  classes: [
    { classUid: 'class:paladin|xphb', level: 1 },
    { classUid: 'class:bard|xphb', level: 1 },
  ],
  skills: ['athletics', 'persuasion'],
  languages: ['common'],
  spells: {
    cantrips: ['spell:vicious mockery|xphb', 'spell:light|xphb'],
    known: [],
    preparedByClass: {
      'class:paladin|xphb': ['spell:compelled duel|xphb', 'spell:shield of faith|xphb'],
      'class:bard|xphb': ['spell:animal friendship|xphb', 'spell:bane|xphb', 'spell:charm person|xphb', 'spell:command|xphb'],
    },
  },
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
  // C7.4: a 2014 restLong prepared caster (the re-prepare flow) and a 2024 level-locked caster (the read-only marker)
  clericId = (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Cedric the Devout', build: clericBuild() })).page.id;
  // C8.5 (D45): a level-3 wizard for the long-rest cantrip replacement offer
  wizard3Id = (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Wystan', build: wizardBuild(3) })).page.id;
  modernBardId = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${modernCid}/characters`, {
      title: 'Bardic the Modern',
      build: { ...barbarianBuild(), classes: [{ classUid: 'class:bard|xphb', level: 1 }] },
    })
  ).page.id;
  // C8.4: the mixed-timing multiclass (the D38 shape) — per-class lists, per-class timings
  mixedId = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${modernCid}/characters`, {
      title: 'Mira the Mixed',
      build: mixedTimingBuild(),
    })
  ).page.id;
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
  // (The page editor's own body autosave raced the same peer write too — since I4.2 it rebases inline instead of parking under its conflict banner)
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
  await expect(band.getByRole('button', { name: 'Long rest', exact: true })).toBeVisible();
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
  await band.getByRole('button', { name: 'Long rest', exact: true }).click();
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
  await band.getByRole('button', { name: 'Long rest', exact: true }).click();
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
  await modern.getByRole('button', { name: 'Long rest', exact: true }).click();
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
    await restDisclosure.getByRole('button', { name: 'Long rest', exact: true }).click();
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

test('the 2014 caster re-prepares on the sheet: add, remove, save, the list updates (C7.4, D37b)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${clericId}`);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: /Cleric 1/ })).toBeVisible();
  // The timing marker (character-rules line 205) and the editor's entry (D37b)
  await expect(sheet.getByText('Prepared spells re-prepare on a long rest.')).toBeVisible();
  const before = (
    await api<{ sheet: { build: { spells: SpellsShape } } }>(page, 'GET', `/api/campaigns/${cid}/pages/${clericId}/sheet`)
  ).sheet;
  expect(preparedOf(before)).toHaveLength(4);
  await sheet.getByRole('button', { name: 'Re-prepare', exact: true }).click();
  const editor = sheet.locator('#cn-reprepare-region');
  await expect(editor).toBeVisible();
  // Focus moves into the opened editor, never stays on the removed button
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('cn-reprepare-region');
  const pickList = editor.locator('cn-spell-pick-list');
  await expect(pickList).toContainText('Prepared spells — pick 4');
  await expect(pickList).toContainText('4 of 4 picked'); // the stored list fills the count
  // Swap one spell: uncheck first (the grid disables unchecked boxes at the count), then check the replacement
  await pickList.getByRole('checkbox', { name: 'Bless', exact: true }).uncheck();
  await expect(pickList).toContainText('3 of 4 picked');
  await pickList.getByRole('checkbox', { name: 'Sanctuary', exact: true }).check();
  await expect(pickList).toContainText('4 of 4 picked');
  await editor.getByRole('button', { name: 'Save prepared list' }).click();
  await expect(editor).not.toBeVisible(); // saved: the editor closes
  await expect(sheet.getByRole('button', { name: 'Re-prepare', exact: true })).toBeVisible();
  // An update sentence is announced. The component's own 'Prepared spells updated.' (unit-proven) may be
  // replaced by the live echo's diff sentence — the pre-existing behavior of every sheet write path
  await expect.poll(async () => (await sheet.locator('[role=status]').allTextContents()).join(' ')).toContain('updated');
  // Focus returns to the re-created opener button (@if destroyed the original), never to body
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('cn-reprepare-open');
  // The server stored the wholesale list; the rest of build.spells rode unchanged
  const after = (
    await api<{ sheet: { build: { spells: SpellsShape } } }>(
      page,
      'GET',
      `/api/campaigns/${cid}/pages/${clericId}/sheet`,
    )
  ).sheet;
  expect(preparedOf(after)).toEqual([
    'spell:cure wounds|phb',
    'spell:shield of faith|phb',
    'spell:detect magic|phb',
    'spell:sanctuary|phb',
  ]);
  expect(after.build.spells.cantrips).toHaveLength(3);
  await expect(sheet.locator('p', { hasText: 'Prepared:' })).toContainText('Sanctuary');
});

test('an under-count re-prepare saves with the warning riding (D11)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${clericId}`);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('button', { name: 'Re-prepare', exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Re-prepare', exact: true }).click();
  const editor = sheet.locator('#cn-reprepare-region');
  const pickList = editor.locator('cn-spell-pick-list');
  await expect(pickList).toContainText('4 of 4 picked');
  // Drop below the count: the save is NOT blocked (D11) — the warning rides the sheet instead
  await pickList.getByRole('checkbox', { name: 'Detect Magic', exact: true }).uncheck();
  await expect(pickList).toContainText('3 of 4 picked');
  await editor.getByRole('button', { name: 'Save prepared list' }).click();
  await expect(editor).not.toBeVisible();
  // The warning rides the sheet's Rule warnings list (the sr-only chip text matches too — target the list item)
  const warningItem = sheet.locator('li', { hasText: 'prepared-spell choices missing' });
  await expect(warningItem).toBeVisible();
  const short = (
    await api<{ sheet: { build: { spells: SpellsShape }; derived: { warnings?: { code?: string; message: string }[] } } }>(
      page,
      'GET',
      `/api/campaigns/${cid}/pages/${clericId}/sheet`,
    )
  ).sheet;
  expect(preparedOf(short)).toHaveLength(3);
  expect(short.derived.warnings?.some((w) => w.code === 'spell-prepared-missing')).toBe(true);
  // Completing the list again clears the warning
  await sheet.getByRole('button', { name: 'Re-prepare', exact: true }).click();
  await expect(pickList).toContainText('3 of 4 picked');
  await pickList.getByRole('checkbox', { name: 'Detect Magic', exact: true }).check();
  await expect(pickList).toContainText('4 of 4 picked');
  await editor.getByRole('button', { name: 'Save prepared list' }).click();
  await expect(editor).not.toBeVisible();
  await expect(warningItem).toHaveCount(0);
  const whole = (
    await api<{ sheet: { build: { spells: SpellsShape }; derived: { warnings?: { code?: string }[] } } }>(
      page,
      'GET',
      `/api/campaigns/${cid}/pages/${clericId}/sheet`,
    )
  ).sheet;
  expect(preparedOf(whole)).toHaveLength(4);
  expect(whole.derived.warnings?.some((w) => w.code === 'spell-prepared-missing')).toBe(false);
});

test('a stale re-prepare save (409) shows the fresh values without a second request (C7.4)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${clericId}`);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('button', { name: 'Re-prepare', exact: true })).toBeVisible(); // the initial read landed
  const current = (await api<{ sheet: { revision: number } }>(page, 'GET', `/api/campaigns/${cid}/pages/${clericId}/sheet`)).sheet;
  // The dropped-stream case: the live refetch cannot land, so the browser's revision goes stale
  await page.route('**/pages/*/sheet', (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 404 }) : route.continue()));
  // A peer's write lands between the browser's read and its save
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${clericId}/sheet`, {
    revision: current.revision,
    tracking: { concentration: 'a peer held spell' },
  });
  await sheet.getByRole('button', { name: 'Re-prepare', exact: true }).click();
  const editor = sheet.locator('#cn-reprepare-region');
  await expect(editor).toBeVisible();
  await expect(editor.locator('cn-spell-pick-list')).toContainText('4 of 4 picked');
  await editor.getByRole('button', { name: 'Save prepared list' }).click();
  await expect(sheet.locator('[role=alert]')).toContainText('Changed underneath');
  // The fresh values render from the 409 body — no refetch (the route would 404 it); the editor stays open
  await expect(sheet.getByRole('textbox', { name: /Concentration of/ })).toHaveValue('a peer held spell');
  await expect(editor).toBeVisible();
  // Focus never dropped to body: the busy state is aria-disabled, so the Save button kept it through the 409
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  await page.unroute('**/pages/*/sheet');
});

test('the 2024 level-locked caster shows the read-only marker and no Re-prepare button (C7.4)', async () => {
  const { page } = shared;
  await page.goto(`/c/${modernCid}/p/${modernBardId}`);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: /Bard 1/ })).toBeVisible();
  await expect(sheet.getByText('Prepared spells change only at level-up.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Re-prepare', exact: true })).toHaveCount(0);
});

test('the mixed-timing multiclass keeps per-class lists and edits only the editable class (C8.4, D41 — the D38 shape)', async () => {
  const { page } = shared;
  // The derived per-class counts drive the assertions (multiclass rounding is the engine's word, never a guess)
  const before = (
    await api<{
      sheet: {
        build: { spells: { preparedByClass: Record<string, string[]> } };
        derived: { spellcasting: { classes: { classUid: string; prepared: number | null; preparedChange: string | null }[] } };
      };
    }>(page, 'GET', `/api/campaigns/${modernCid}/pages/${mixedId}/sheet`)
  ).sheet;
  const rows = before.derived.spellcasting.classes;
  const paladin = rows.find((r) => r.classUid === 'class:paladin|xphb')!;
  const bard = rows.find((r) => r.classUid === 'class:bard|xphb')!;
  expect(paladin.preparedChange).toBe('restLong');
  expect(bard.preparedChange).toBe('level');
  const paladinCount = paladin.prepared ?? 0;
  const bardCount = bard.prepared ?? 0;

  await page.goto(`/c/${modernCid}/p/${mixedId}`);
  const sheet = page.locator('cn-character-sheet');
  // Each class's own timing marker, class-named in the multiclass build; D38's shared-list compromise text is gone
  await expect(sheet.getByText('Paladin: Prepared spells re-prepare on a long rest.')).toBeVisible();
  await expect(sheet.getByText('Bard: Prepared spells change only at level-up.')).toBeVisible();
  await expect(sheet.getByText(/Mixed timing/)).toHaveCount(0);
  // The display lists attribute prepared by ownership: each class's block shows its own list
  await expect(sheet.locator('p', { hasText: 'Paladin prepared:' })).toContainText('Compelled Duel');
  await expect(sheet.locator('p', { hasText: 'Bard prepared:' })).toContainText('Bane');
  // The editor offers only the editable (restLong) class, class-named; the level-locked bard has no grid
  await sheet.getByRole('button', { name: 'Re-prepare', exact: true }).click();
  const editor = sheet.locator('#cn-reprepare-region');
  await expect(editor).toBeVisible();
  const pickLists = editor.locator('cn-spell-pick-list');
  await expect(pickLists).toHaveCount(1);
  await expect(pickLists.first()).toContainText(`Paladin prepared spells — pick ${paladinCount}`);
  await expect(pickLists.first()).toContainText(`2 of ${paladinCount} picked`);
  // Swap one paladin spell: uncheck first (the grid disables unchecked boxes at the count), then check the replacement
  await pickLists.first().getByRole('checkbox', { name: 'Shield of Faith', exact: true }).uncheck();
  await expect(pickLists.first()).toContainText(`1 of ${paladinCount} picked`);
  await pickLists.first().getByRole('checkbox', { name: 'Bless', exact: true }).check();
  await expect(pickLists.first()).toContainText(`2 of ${paladinCount} picked`);
  await editor.getByRole('button', { name: 'Save prepared list' }).click();
  await expect(editor).not.toBeVisible();
  // The server merged per key: the paladin's list changed, the level-locked bard's list is untouched
  const after = (
    await api<{ sheet: { build: { spells: { preparedByClass: Record<string, string[]> } } } }>(
      page,
      'GET',
      `/api/campaigns/${modernCid}/pages/${mixedId}/sheet`,
    )
  ).sheet;
  const map = after.build.spells.preparedByClass;
  expect(map['class:paladin|xphb']).toEqual(['spell:compelled duel|xphb', 'spell:bless|xphb']);
  expect(map['class:bard|xphb']).toEqual(before.build.spells.preparedByClass['class:bard|xphb']);
  expect(bardCount).toBeGreaterThan(0); // the level-locked class really carries its own list
});

test('the phone re-prepare editor keeps its grid inside its own scroll wrapper (C7.4)', async ({ browser }) => {
  // The cleric is GM-owned: the DM's session, not the player's (a player would be a viewer here)
  const dm = await shared.page.context().storageState();
  const context = await browser.newContext({ baseURL: baseUrl(), storageState: dm, ...PHONE_DEVICE });
  const phone = await context.newPage();
  await phone.goto(`/c/${cid}/p/${clericId}`);
  const sheet = phone.locator('cn-character-sheet');
  // The build sections sit in their own collapsed details on phone
  const buildDetails = sheet.locator('details', { hasText: 'Character sheet' });
  await expect(buildDetails).toHaveJSProperty('open', false);
  await buildDetails.locator('summary').click();
  await expect(buildDetails).toHaveJSProperty('open', true);
  await sheet.getByRole('button', { name: 'Re-prepare', exact: true }).click();
  const editor = sheet.locator('#cn-reprepare-region');
  await expect(editor).toBeVisible();
  await expect(editor.locator('cn-spell-pick-list')).toContainText('4 of 4 picked');
  await expectNoSidewaysScroll(phone, 'sheet re-prepare editor');
  expect(await smallTargets(phone), 'targets re-prepare editor').toEqual([]);
  await context.close();
});

test('a long rest with re-prepare stores the list and recovers the pools in one write (C7.5, D37a)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${clericId}`);
  const sheet = page.locator('cn-character-sheet');
  const band = sheet.getByLabel('Play tracking');
  await expect(band).toBeVisible();
  const readSheet = () =>
    api<{ sheet: { revision: number; build: { spells: SpellsShape } } }>(page, 'GET', `/api/campaigns/${cid}/pages/${clericId}/sheet`).then(
      (r) => r.sheet,
    );
  const stored = preparedOf(await readSheet());
  expect(stored).toHaveLength(4);
  // Spend a slot first, so the recovery is visible in the same write
  await band.getByRole('button', { name: /Spend one more 1st-level slot of/ }).click();
  await expect(band.getByText('1/2')).toBeVisible();
  // The combined flow: the offer button opens the section inside the rest group
  await band.getByRole('button', { name: 'Long rest + re-prepare' }).click();
  const section = band.getByRole('group', { name: /Re-prepare with the long rest of/ });
  await expect(section).toBeVisible();
  const pickList = section.locator('cn-spell-pick-list');
  await expect(pickList).toContainText('4 of 4 picked'); // the stored list fills the count
  // Swap one spell: uncheck first (the grid disables unchecked boxes at the count), then check the replacement
  await pickList.getByRole('checkbox', { name: 'Sanctuary', exact: true }).uncheck();
  await expect(pickList).toContainText('3 of 4 picked');
  await pickList.getByRole('checkbox', { name: 'Bless', exact: true }).check();
  await expect(pickList).toContainText('4 of 4 picked');
  const beforeRest = await readSheet();
  await section.getByRole('button', { name: 'Long rest', exact: true }).click();
  // One write: the slots recover AND the new list is stored, one revision
  await expect(band.getByText('0/2')).toBeVisible();
  await expect(section).not.toBeVisible();
  const after = await readSheet();
  expect(after.revision).toBe(beforeRest.revision + 1);
  expect(preparedOf(after)).toEqual([...stored.filter((uid) => uid !== 'spell:sanctuary|phb'), 'spell:bless|phb']);
  // Focus returned to the re-created offer button, never to body
  await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? '')).toMatch(/-reprepare-open/);
});

test('a long rest without picks is unchanged (C7.5)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${clericId}`);
  const band = page.locator('cn-character-sheet').getByLabel('Play tracking');
  await expect(band).toBeVisible();
  const readSheet = () =>
    api<{ sheet: { revision: number; build: { spells: SpellsShape } } }>(page, 'GET', `/api/campaigns/${cid}/pages/${clericId}/sheet`).then(
      (r) => r.sheet,
    );
  // Leg a: the plain Long rest button, with nothing spent and no picks. The rest lands (the status
  // line answers) but changes nothing, so per D44 (the :464 fix) it writes nothing and bumps no
  // revision — the sheet stays byte-identical, prepared included. (A rest that recovers real spends
  // still bumps: "a rest flows" above.)
  const before = await readSheet();
  await band.getByRole('button', { name: 'Long rest', exact: true }).click();
  await expect(page.locator('cn-character-sheet [role=status]').first()).toContainText('took a long rest');
  const afterA = await readSheet();
  expect(afterA.revision).toBe(before.revision);
  expect(preparedOf(afterA)).toEqual(preparedOf(before));
  // Leg b: the combined flow opened but no picks made — still exactly today's write
  const beforeB = await readSheet();
  await band.getByRole('button', { name: 'Long rest + re-prepare' }).click();
  const section = band.getByRole('group', { name: /Re-prepare with the long rest of/ });
  await expect(section.locator('cn-spell-pick-list')).toContainText('4 of 4 picked');
  await section.getByRole('button', { name: 'Long rest', exact: true }).click();
  await expect(section).not.toBeVisible();
  await expect(page.locator('cn-character-sheet [role=status]').first()).toContainText('took a long rest');
  const afterB = await readSheet();
  expect(afterB.revision).toBe(beforeB.revision);
  expect(preparedOf(afterB)).toEqual(preparedOf(beforeB));
});

test('the re-prepare offer is absent for a level-locked caster, and a short rest never shows spell UI (C7.5)', async () => {
  const { page } = shared;
  await page.goto(`/c/${modernCid}/p/${modernBardId}`);
  const band = page.locator('cn-character-sheet').getByLabel('Play tracking');
  await expect(band).toBeVisible();
  await expect(band.getByRole('button', { name: 'Long rest + re-prepare' })).toHaveCount(0);
  const readRevision = async () =>
    (await api<{ sheet: { revision: number } }>(page, 'GET', `/api/campaigns/${modernCid}/pages/${modernBardId}/sheet`)).sheet.revision;
  const before = await readRevision();
  await band.getByRole('button', { name: 'Short rest', exact: true }).click();
  // The rest landed (the page editor's own debounced autosave may add a revision of its own — the exact
  // body is unit-proven; here only the landing matters)
  await expect.poll(readRevision).toBeGreaterThan(before);
  await expect(band.locator('cn-spell-pick-list')).toHaveCount(0);
  await expect(band.getByRole('group', { name: /Re-prepare with the long rest/ })).toHaveCount(0);
});

test('the wizard replaces a cantrip with a long rest (C8.5, D45)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid}/p/${wizard3Id}`);
  const sheet = page.locator('cn-character-sheet');
  const band = sheet.getByLabel('Play tracking');
  await expect(band).toBeVisible();
  const readSheet = () =>
    api<{ sheet: { revision: number; build: { spells: { cantrips: string[] } }; derived: { warnings?: { code?: string }[] } } }>(
      page,
      'GET',
      `/api/campaigns/${cid}/pages/${wizard3Id}/sheet`,
    ).then((r) => r.sheet);
  // The offer button is present for the level-3 wizard (Cantrip Formulas at class level 3)
  const offer = band.getByRole('button', { name: 'Long rest + replace a cantrip' });
  await expect(offer).toBeVisible();
  await offer.click();
  const section = band.getByRole('group', { name: /Replace a cantrip with the long rest of/ });
  await expect(section).toBeVisible();
  await expect(section).toContainText('Cantrip Formulas'); // the D46 honest wording
  const pickList = section.locator('cn-spell-pick-list');
  await expect(pickList).toContainText('3 of 3 picked'); // the stored cantrips fill the count
  // Swap one: uncheck first (the grid disables unchecked boxes at the count), then check the replacement
  await pickList.getByRole('checkbox', { name: 'Light', exact: true }).uncheck();
  await expect(pickList).toContainText('2 of 3 picked');
  await pickList.getByRole('checkbox', { name: 'Message', exact: true }).check();
  await expect(pickList).toContainText('3 of 3 picked');
  const before = await readSheet();
  await section.getByRole('button', { name: 'Long rest', exact: true }).click();
  await expect(section).not.toBeVisible();
  // One write: the wholesale cantrips list is stored, one revision
  const after = await readSheet();
  expect(after.revision).toBe(before.revision + 1);
  expect(after.build.spells.cantrips).toEqual(['spell:fire bolt|phb', 'spell:mage hand|phb', 'spell:message|phb']);
  // D46: the optional-feature warning rides the re-derived snapshot
  expect((after.derived.warnings ?? []).some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
  // Focus returned to the re-created offer button, never to body
  await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? '')).toMatch(/-cantrip-swap-open/);
});

test('the long-rest cantrip offer is absent without the surveyed long-rest feature (C8.5, D45)', async () => {
  const { page } = shared;
  // The cleric carries Cantrip Versatility — an ASI-level trigger, never a long-rest one
  await page.goto(`/c/${cid}/p/${clericId}`);
  const band = page.locator('cn-character-sheet').getByLabel('Play tracking');
  await expect(band).toBeVisible();
  await expect(band.getByRole('button', { name: 'Long rest + replace a cantrip' })).toHaveCount(0);
  // A wizard below the feature's class level 3: no offer either
  const id = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Wystan Ap', build: wizardBuild(1) })
  ).page.id;
  await page.goto(`/c/${cid}/p/${id}`);
  const youngBand = page.locator('cn-character-sheet').getByLabel('Play tracking');
  await expect(youngBand).toBeVisible();
  await expect(youngBand.getByRole('button', { name: 'Long rest + replace a cantrip' })).toHaveCount(0);
});

test('the phone long-rest re-prepare lives inside the rest disclosure (C7.5, 1.5.3 preserved)', async ({ browser }) => {
  // The cleric is GM-owned: the DM's session, not the player's (a player would be a viewer here)
  const dm = await shared.page.context().storageState();
  const context = await browser.newContext({ baseURL: baseUrl(), storageState: dm, ...PHONE_DEVICE });
  const phone = await context.newPage();
  await phone.goto(`/c/${cid}/p/${clericId}`);
  // The tracking band stays outside the collapsed build details on phone; the rest group has its own disclosure
  const band = phone.getByLabel('Play tracking');
  await expect(band).toBeVisible();
  const restDisclosure = band.locator('details');
  await expect(restDisclosure).toHaveJSProperty('open', false);
  await restDisclosure.locator('summary').click();
  await expect(restDisclosure).toHaveJSProperty('open', true);
  await restDisclosure.getByRole('button', { name: 'Long rest + re-prepare' }).click();
  const section = restDisclosure.getByRole('group', { name: /Re-prepare with the long rest of/ });
  await expect(section).toBeVisible();
  await expect(section.locator('cn-spell-pick-list')).toContainText('4 of 4 picked');
  await expectNoSidewaysScroll(phone, 'phone long-rest re-prepare');
  expect(await smallTargets(phone), 'targets long-rest re-prepare').toEqual([]);
  // 1.5.3 preserved: the section lives inside the disclosure, which stays open across it
  await expect(restDisclosure).toHaveJSProperty('open', true);
  await section.getByRole('button', { name: 'Cancel' }).click();
  await expect(section).not.toBeVisible();
  await expect(restDisclosure).toHaveJSProperty('open', true);
  await context.close();
});
