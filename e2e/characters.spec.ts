/**
 * The character epic's acceptance spec (task C7.1; PROJECT.md §6c.8): the cross-cutting legs the per-feature
 * specs do not repeat, plus a browser cross-check of what they walk exhaustively. Coverage map of the task's
 * list — the exhaustive UI walks live in the per-feature specs, named here so the suite stays lean:
 * - a GM builds a level-1 character in a 2014 and a 2024 campaign: characters-builder.spec.ts walks both
 *   steppers end to end; this spec seeds both through the API and cross-checks the sheets in the browser.
 * - level-ups 1 to 3 with the subclass choice and a feat or ASI: the 2014 walks (quiet, subclass, ASI,
 *   spells, multiclass) live in characters-levelup.spec.ts; the 2024 walks (1→2 quiet, 2→3 subclass,
 *   3→4 the feat with its scores) are THIS spec's legs — no other spec levels a 2024 character.
 * - a multiclass level: characters-levelup.spec.ts (the entry with the prerequisite met and unmet).
 * - a player builds and levels their own character, no GM-only fields: the build is builder.spec.ts's
 *   player path; the level-up as the owner and the GM-field absence are THIS spec's leg.
 * - the PDF downloads (valid header, expected page count, the character name present): THIS spec's leg,
 *   a real download — characters-sheet.spec.ts mocks the route for the popover contract.
 * - phone project run: this file joins the phone project (playwright.config.ts) with a phone-only leg.
 * - adoption of a legacy character: the full walk (save, tracking numbers kept) is builder.spec.ts's;
 *   this spec cross-checks the entry and the seeded stepper.
 * - the settings-page toggle for playersCanCreateCharacters (F2.1): THIS spec's leg — the GM switches
 *   player building off and on, the player's entry points explain the off state, the server refuses.
 * One shared player account (the 8 sign-ups a minute limit); every name is the test's own (no rules text).
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { PLAYER_STATE } from './env';
import { api, baseUrl, isPhone, newPage, sharedPage } from './support';
import { expectNoSidewaysScroll, smallFields, smallTargets } from './phone-checks';
import { extractPdfText } from '../apps/server/test/pdf-text';

const shared = sharedPage();

let cid14 = '';
let cid24 = '';
let aceId = ''; // the GM's 2014 Fighter
let blaiseId = ''; // the GM's 2024 Fighter — leveled 1→4 below
let perrinId = ''; // the player's own 2014 character, with a GM note on it
let legacyId = ''; // a legacy pc page (facet values only)
let inviteToken = '';
let inviteToken24 = ''; // the player also views the 2024 campaign (the phone leg is the player's read-only view)
let playerContext: BrowserContext | undefined;

const GM_NOTES = 'GM-ONLY-SENTINEL the villain behind Perrin';

/** A legal level-1 2014 Fighter (identifiers only; the shape characters-levelup.spec.ts seeds). */
const fighter2014 = () => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 13, cha: 11 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:soldier|phb',
  classes: [{ classUid: 'class:fighter|phb', level: 1 }],
  skills: ['animal handling', 'perception'],
  languages: ['common'],
  spells: { cantrips: [], known: [], prepared: [] },
});

/** A legal level-1 2024 Fighter — the shape of golden character R24-05 (choices and numbers only): the
 * standard array with the background's +2/+1 placed as creation picks, the origin and class feats, the kit. */
const fighter2024 = () => ({
  abilityMethod: 'standard' as const,
  baseAbilities: { str: 15, con: 13, dex: 14, cha: 12, wis: 10, int: 8 },
  abilities: { str: 17, con: 14, dex: 14, cha: 12, wis: 10, int: 8 },
  abilityPicks: [
    { ability: 'str', amount: 2 },
    { ability: 'con', amount: 1 },
  ],
  speciesUid: 'race:human|xphb',
  backgroundUid: 'background:soldier|xphb',
  classes: [{ classUid: 'class:fighter|xphb', level: 1 }],
  skills: ['acrobatics', 'animal handling', 'stealth'],
  languages: ['common', 'elvish'],
  feats: [
    { uid: 'feat:archery|xphb', level: 1 },
    { uid: 'feat:skilled|xphb', level: 1 },
    { uid: 'feat:savage attacker|xphb', level: 1 },
  ],
  equipment: [{ uid: 'item:chain mail|xphb', count: 1 }],
  equipmentChoice: { kit: 'A' },
  byHand: [{ key: 'weapon mastery', note: '3' }],
  name: 'Blaise the Bold',
});

/** A player session: the account players.spec.ts saved when it is valid on this server (it accepts this
 * file's invite), else one fresh sign-up — the 8-a-minute limit allows one per file run. */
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
    data: { token: inviteToken, username: `acc${run}`, displayName: `Acceptance Player ${run}`, password: `pw-${run}-${randomBytes(6).toString('hex')}` },
    headers: { origin: baseUrl() },
  });
  expect(res.status(), 'register').toBe(201);
  return context;
}

test.afterAll(async () => playerContext?.close());

test('seed: two campaigns, one shared player, a character per ruleset, the player’s own, and a legacy page', async ({ browser }) => {
  const { page } = shared;
  cid14 = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Acceptance 2014 test', ruleset: '2014' })).id;
  cid24 = (await api<{ id: string }>(page, 'POST', '/api/campaigns', { name: 'Acceptance 2024 test', ruleset: '2024' })).id;
  inviteToken = (await api<{ token: string }>(page, 'POST', `/api/campaigns/${cid14}/invites`, { role: 'player' })).token;
  inviteToken24 = (await api<{ token: string }>(page, 'POST', `/api/campaigns/${cid24}/invites`, { role: 'player' })).token;
  playerContext = await playerSession(browser);
  // The shared player joins the 2024 campaign too (no new sign-up: the same account accepts the invite)
  const joined = await playerContext.request.post(`/api/invites/${inviteToken24}/accept`, { headers: { origin: baseUrl() } });
  expect(joined.ok(), `accept the 2024 invite: ${joined.status()}`).toBe(true);
  const me = (await (await playerContext.request.get('/api/auth/me')).json()) as { user: { id: string } };
  const make = async (cid: string, title: string, build: unknown, extra: Record<string, unknown> = {}) =>
    (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title, build, ...extra })).page.id;
  aceId = await make(cid14, 'Ace', fighter2014());
  blaiseId = await make(cid24, 'Blaise the Bold', fighter2024());
  perrinId = await make(cid14, 'Perrin', fighter2014(), { playerUserId: me.user.id, gmNotes: GM_NOTES });
  // A legacy character: the old form's facet values only — the adoption's seed
  legacyId = (await api<{ id: string }>(page, 'POST', `/api/campaigns/${cid14}/pages`, { type: 'pc', title: 'Old Timer', visibility: 'all' })).id;
  const revision = (await api<{ revision: number }>(page, 'GET', `/api/campaigns/${cid14}/pages/${legacyId}`)).revision;
  await api(page, 'PATCH', `/api/campaigns/${cid14}/pages/${legacyId}`, {
    revision,
    facet: {
      classes: [{ classUid: 'class:fighter|phb', subclassUid: null, level: 1 }],
      abilities: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 },
      hpCurrent: 7,
    },
  });
});

test('both level-1 sheets render in the browser (the exhaustive UI builds live in characters-builder.spec.ts)', async () => {
  const { page } = shared;
  const sheet = page.locator('cn-character-sheet');
  await page.goto(`/c/${cid14}/p/${aceId}`);
  await expect(sheet.getByRole('heading', { name: /Fighter 1/ })).toBeVisible();
  await expect(sheet.getByText('2014 ruleset · Level 1 · Proficiency +2')).toBeVisible();
  await page.goto(`/c/${cid24}/p/${blaiseId}`);
  await expect(sheet.getByRole('heading', { name: /Fighter 1/ })).toBeVisible();
  await expect(sheet.getByText('2024 ruleset · Level 1 · Proficiency +2')).toBeVisible();
});

test('the 2024 level-ups 1 to 3: the quiet level, then the subclass choice', async () => {
  const { page } = shared;
  const sheet = page.locator('cn-character-sheet');
  const dialog = page.getByRole('dialog', { name: /Level up/ });
  const openWizard = async () => {
    await page.goto(`/c/${cid24}/p/${blaiseId}`);
    await sheet.getByRole('button', { name: 'Level up' }).click();
    await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  };
  // 1 → 2: the quiet level — what changes, hit points, summary
  const before = await api<{ sheet: { derived: { hpMax: number } } }>(page, 'GET', `/api/campaigns/${cid24}/pages/${blaiseId}/sheet`);
  await openWizard();
  await expect(dialog).toContainText('Step 1 of 3 · What changes');
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  const summary = (await dialog.getByText(/Hit points \d+ → \d+/).textContent())!.match(/Hit points (\d+) → (\d+)/)!;
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sheet.getByRole('heading', { name: /Fighter 2/ })).toBeVisible();
  await expect(sheet.getByText('2024 ruleset · Level 2 · Proficiency +2')).toBeVisible();
  // The server's sheet agrees with the summary the user saw, and the HP method was recorded (the 2014
  // counterpart in characters-levelup.spec.ts asserts the same)
  const leveled = await api<{ sheet: { derived: { hpMax: number }; build: { hpMethod?: { level: number; method: string }[] } } }>(
    page,
    'GET',
    `/api/campaigns/${cid24}/pages/${blaiseId}/sheet`,
  );
  expect(leveled.sheet.derived.hpMax).toBe(Number(summary[2]));
  expect(leveled.sheet.derived.hpMax).toBeGreaterThan(before.sheet.derived.hpMax);
  expect(leveled.sheet.build.hpMethod).toEqual([expect.objectContaining({ level: 2, method: 'average' })]);
  // 2 → 3: the subclass choice — the offered list is the plan's own (picking the first would not catch a wrong list)
  const preview = await api<{ plan: { subclassChoice: { options: { uid: string }[] } } }>(
    page,
    'POST',
    `/api/campaigns/${cid24}/pages/${blaiseId}/level-up/preview`,
    { classUid: 'class:fighter|xphb' },
  );
  const planned = preview.plan.subclassChoice.options.map((o) => o.uid).sort();
  await openWizard();
  await expect(dialog).toContainText('Step 1 of 4 · What changes');
  await dialog.getByRole('button', { name: 'Next: Subclass' }).click();
  await expect(dialog).toContainText('Step 2 of 4 · Subclass');
  const offered = await dialog
    .locator('input[name="cn-lvl-subclass"]')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).sort());
  expect(offered).toEqual(planned);
  await dialog.locator('label:has(input[name="cn-lvl-subclass"])').first().click();
  const subclassUid = await dialog.locator('input[name="cn-lvl-subclass"]:checked').evaluate((e) => (e as HTMLInputElement).value);
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 3' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sheet.getByRole('heading', { name: /Fighter 3/ })).toBeVisible();
  const after = await api<{ sheet: { build: { classes: { subclassUid: string; level: number }[] } } }>(
    page,
    'GET',
    `/api/campaigns/${cid24}/pages/${blaiseId}/sheet`,
  );
  expect(after.sheet.build.classes[0]).toMatchObject({ subclassUid, level: 3 });
});

test('the 2024 feat level: 3 to 4 takes the Ability Score Improvement feat with its scores', async () => {
  const { page } = shared;
  const sheet = page.locator('cn-character-sheet');
  const dialog = page.getByRole('dialog', { name: /Level up/ });
  await page.goto(`/c/${cid24}/p/${blaiseId}`);
  await sheet.getByRole('button', { name: 'Level up' }).click();
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await expect(dialog).toContainText('Step 1 of 4 · What changes');
  await dialog.getByRole('button', { name: 'Next: Ability scores or feat' }).click();
  await expect(dialog).toContainText('Step 2 of 4 · Ability scores or feat');
  // The 2024 feat step: a feat select; the ASI feat opens its score picks
  const featSelect = dialog.getByLabel(/^Feat \(a /);
  const asiValue = await featSelect
    .locator('option')
    .evaluateAll((opts) => opts.find((o) => /ability score improvement/i.test(o.textContent ?? ''))?.getAttribute('value') ?? '');
  expect(asiValue, 'the ASI feat is offered').not.toBe('');
  await featSelect.selectOption(asiValue);
  await dialog.getByLabel('+2 in').selectOption('str');
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 4' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sheet.getByRole('heading', { name: /Fighter 4/ })).toBeVisible();
  const after = await api<{ sheet: { derived: { abilities: Record<string, number> }; build: { feats: { uid: string; scores?: { ability: string; amount: number }[] }[] } } }>(
    page,
    'GET',
    `/api/campaigns/${cid24}/pages/${blaiseId}/sheet`,
  );
  // The feat rode along with its scores, and the derived numbers include them (17 + 2)
  expect(after.sheet.build.feats.some((f) => /ability score improvement/i.test(f.uid) && f.scores?.some((s) => s.ability === 'str' && s.amount === 2))).toBe(true);
  expect(after.sheet.derived.abilities['str']).toBe(19);
});

test('the player levels their own character, and no GM-only field ever reaches their browser', async () => {
  const player = await playerContext!.newPage();
  const leaks: string[] = [];
  // Every API response the player's browser gets is checked for the GM-only sentinel
  player.on('response', async (res) => {
    if (!res.url().includes('/api/')) return;
    const body = await res.text().catch(() => '');
    if (body.includes(GM_NOTES)) leaks.push(res.url());
  });
  await player.goto(`/c/${cid14}/p/${perrinId}`);
  const sheet = player.locator('cn-character-sheet');
  await expect(sheet.getByRole('heading', { name: /Fighter 1/ })).toBeVisible();
  // The GM-only control is absent for the player, not greyed (D18)
  await expect(sheet.locator('textarea')).toHaveCount(0);
  await expect(sheet.getByText('GM notes')).toHaveCount(0);
  // The owner levels their own character through the wizard (the quiet level)
  await sheet.getByRole('button', { name: 'Level up' }).click();
  const dialog = player.getByRole('dialog', { name: /Level up/ });
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await expect(dialog).toContainText('Step 1 of 3 · What changes');
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sheet.getByRole('heading', { name: /Fighter 2/ })).toBeVisible();
  // A direct read as the player carries no GM notes either
  const read = await player.request.get(`/api/campaigns/${cid14}/pages/${perrinId}/sheet`);
  expect(read.ok()).toBe(true);
  expect(await read.text()).not.toContain(GM_NOTES);
  expect(leaks, 'GM-only content in a player response').toEqual([]);
  await player.close();
});

test('the PDF downloads for real: a valid header, the expected pages, the character name in the text layer', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid24}/p/${blaiseId}`);
  await page.getByRole('button', { name: /PDF/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export sheet' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('A4')).toBeChecked(); // the remembered default, as characters-sheet.spec.ts asserts
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Export PDF' }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const path = await download.path();
  expect(path, 'the download landed on disk').toBeTruthy();
  const bytes = readFileSync(path!);
  // A valid PDF header, then the renderer's own extractor for the page count and the text layer
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const pages = await extractPdfText(bytes);
  // A level-4 fighter with its feats and features: the sheet page, the features overflow and their
  // continuation — deterministic for this seeded character (the renderer's determinism is server-tested)
  expect(pages.length, 'the page count').toBe(4);
  const text = pages.join('').replace(/\s+/g, '');
  expect(text).toContain('Blaise the Bold'.replace(/\s+/g, ''));
});

test('the legacy adoption entry (the full walk — save, tracking numbers kept — lives in characters-builder.spec.ts)', async () => {
  const { page } = shared;
  await page.goto(`/c/${cid14}/p/${legacyId}`);
  await expect(page.getByText('This character has no structured sheet.')).toBeVisible();
  await page.getByRole('button', { name: 'Build this character' }).click();
  const builder = page.locator('cn-character-builder');
  await expect(builder.getByText('Build this character · 2014 ruleset')).toBeVisible();
  // Seeded from the facet: the stored class came over
  await builder.getByRole('button', { name: /Next: Class/ }).click();
  await expect(builder.getByLabel('Class')).toHaveValue(/fighter/);
  // Leave without saving (the draft stays local to this page; no later test reopens it)
  await page.goto(`/c/${cid14}/p/${aceId}`);
});

test('the settings-page toggle (F2.1): off explains and refuses player building, on restores the 1.5 behaviour', async () => {
  const { page } = shared;
  const settings = `/c/${cid14}/settings`;
  const box = page.locator('section[aria-label="Characters"]').getByRole('checkbox', { name: 'Players can create their own characters' });

  // The GM sees the toggle, on (the 1.5 default)
  await page.goto(settings);
  await expect(box).toBeChecked();

  // Off: the save announces itself, then the player's world changes
  await box.uncheck();
  await expect(page.locator('p[role="status"]')).toHaveText('Saved');

  const player = await playerContext!.newPage();
  // The entry points hide with an explanation, on the overview and the party page
  await player.goto(`/c/${cid14}`);
  await expect(player.getByRole('button', { name: /\+ Character/ })).toHaveCount(0);
  await expect(player.getByText(/Character creation is turned off in this campaign/)).toBeVisible();
  await player.goto(`/c/${cid14}/party`);
  await expect(player.getByRole('button', { name: '+ Character' })).toHaveCount(0);
  await expect(player.getByText(/Character creation is turned off in this campaign/)).toBeVisible();
  // The player never sees the control on the settings page
  await player.goto(settings);
  await expect(player.locator('section[aria-label="Characters"]')).toHaveCount(0);
  // The server still refuses a direct build — a valid build, so the refusal is the switch, not the validator
  const refused = await playerContext!.request.post(`/api/campaigns/${cid14}/characters`, {
    data: { title: 'Refused', build: fighter2014() },
    headers: { origin: baseUrl() },
  });
  expect(refused.status(), 'the switch off refuses the player at the API too').toBe(403);
  await player.close();

  // On again: the 1.5 behaviour returns
  await page.goto(settings);
  await box.check();
  await expect(page.locator('p[role="status"]')).toHaveText('Saved');
  const player2 = await playerContext!.newPage();
  await player2.goto(`/c/${cid14}/party`);
  await expect(player2.getByRole('button', { name: '+ Character' })).toBeVisible();
  await player2.close();
});

test.describe('the phone project leg', () => {
  test.skip(() => !isPhone(), 'phone project only');

  test('the sheet as the player on an emulated phone (the wizard at 390 px is characters-levelup.spec.ts’s phone leg)', async ({ browser }) => {
    const errors: string[] = [];
    // The player's read-only view, as characters-sheet.spec.ts's phone leg measures it (DM tools are desktop-first)
    const statePath = test.info().outputPath('player-phone-state.json');
    await playerContext!.storageState({ path: statePath });
    const phone = await newPage(browser, statePath, errors, true);
    await phone.goto(`/c/${cid24}/p/${blaiseId}`);
    const sheet = phone.locator('cn-character-sheet');
    // The tracking band sits outside the collapsed build sections on the phone
    await expect(sheet.locator('cn-tracking-band')).toBeVisible();
    // The build section is collapsed on the phone (its heading is hidden, so not in the a11y tree yet):
    // open the details that holds it — matched by DOM text — then the heading is reachable
    await sheet.locator('details', { hasText: 'Character sheet' }).locator('summary').click();
    await expect(sheet.getByRole('heading', { name: /Fighter/ })).toBeVisible();
    await expectNoSidewaysScroll(phone, 'character sheet');
    // `cn-facet-form` is skipped for targets, as in characters-sheet.spec.ts's phone leg: its inline reference
    // links (class/species/background) are the pre-existing secondary text links under 44 px — the known gap
    // listed in docs/STATUS.md (Characters section), not hidden here.
    expect(await smallTargets(phone, 'cn-facet-form'), 'targets').toEqual([]);
    expect(await smallFields(phone), 'fields').toEqual([]);
    // A viewer gets no Level up button (D18) but keeps the PDF entry
    await expect(sheet.getByRole('button', { name: 'Level up' })).toHaveCount(0);
    await sheet.getByRole('button', { name: /PDF/ }).click();
    await expect(phone.getByRole('dialog', { name: 'Export sheet' })).toBeVisible();
    await phone.keyboard.press('Escape');
    expect(errors, 'errors in the browser').toEqual([]);
    await phone.context().close();
  });
});
