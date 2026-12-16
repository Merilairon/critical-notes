/**
 * The level-up wizard (task C4.1; docs/design/character-builder-ui.md §5, D12–D16): a legal level-up through
 * the browser — exactly the steps that level needs (D13), the multiclass honesty lines and the warn-only
 * prerequisite that stays on the sheet (D15, D11), the stored HP method (D14), the 409 flow that keeps the
 * choices, the 30-day draft, keyboard-only use, and the phone treatment (phone-layout §9). The characters
 * are seeded through the API inside the test; every name here is the test's own (no rules text).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { api, baseUrl, sharedPage } from './support';
import { expectNoSidewaysScroll, smallFields, smallTargets } from './phone-checks';

const shared = sharedPage();

let cid = '';
let fenId = ''; // Fighter: the quiet level, then the keyboard level
let briarId = ''; // Fighter, dex 14: the multiclass entry, prerequisites met
let lowId = ''; // Fighter, dex 10: the unmet prerequisite that warns and stays
let roanId = ''; // Fighter 3: the ability-score level
let emberId = ''; // Wizard 1: the subclass-and-spells level
let ashId = ''; // Fighter 1: the 409 flow
let vesId = ''; // Fighter 1: the draft

/** A legal 2014 Fighter build (identifiers only; the same shape the engine's real-data tests use). */
const fighter = (dex: number, level = 1) => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 16, dex, con: 15, int: 10, wis: 13, cha: 11 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:soldier|phb',
  classes: [{ classUid: 'class:fighter|phb', level }],
  skills: ['animal handling', 'perception'],
  languages: ['common'],
  spells: { cantrips: [], known: [], prepared: [] },
});

/** A legal level-1 2014 Wizard build (the same shape characters-sheet.spec.ts seeds). */
const wizard = () => ({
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

type SheetApi = { sheet: { revision: number; build: Record<string, unknown>; derived: Record<string, unknown>; concentration?: string } };

const wizardOf = async (page: Page, id: string) => {
  const dialog = page.getByRole('dialog', { name: /Level up/ });
  await page.goto(`/c/${cid}/p/${id}`);
  await page.locator('cn-character-sheet').getByRole('button', { name: 'Level up' }).click();
  await expect(dialog).toContainText('Choose how this character advances.');
  return dialog;
};

/** Tab until `target` holds the keyboard focus — the honest way a keyboard user reaches anything. */
async function tabUntil(page: Page, target: Locator, max = 30): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((e) => document.activeElement === e)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('the keyboard never reached the target');
}

/** The spells step is driven by its legends (D16): every "pick N" list gets N checks, whatever the plan offered. */
async function fillSpellsStep(dialog: Locator): Promise<void> {
  for (const fieldset of await dialog.locator('fieldset').all()) {
    const legend = (await fieldset.locator('legend').textContent().catch(() => null)) ?? '';
    const need = /pick (\d+)/.exec(legend)?.[1];
    if (!need) continue; // a whole-list edit or a list that did not grow: nothing to pick
    const boxes = fieldset.locator('input[type=checkbox]:not(:checked)');
    for (let i = 0; i < Number(need); i++) await boxes.nth(i).check();
    await expect(fieldset).toContainText(`${need} of ${need} picked`);
  }
}

test('seed: a 2014 campaign with a fighter for every level-up case, a wizard, and a 409 target', async ({ page: owner }) => {
  cid = (await api<{ id: string }>(owner, 'POST', '/api/campaigns', { name: 'Level-up test', ruleset: '2014' })).id;
  const make = async (title: string, build: unknown) =>
    (await api<{ page: { id: string } }>(owner, 'POST', `/api/campaigns/${cid}/characters`, { title, build })).page.id;
  fenId = await make('Fen', fighter(14));
  briarId = await make('Briar', fighter(14));
  lowId = await make('Low', fighter(10));
  roanId = await make('Roan', fighter(14, 3));
  ashId = await make('Ash', fighter(14));
  vesId = await make('Ves', fighter(14));
  emberId = await make('Ember', wizard());
});

test('the quiet level: a Fighter 1 to 2 walks exactly the three universal steps, and the summary matches the server', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, fenId);
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  // D13: what changes, hit points, summary — no subclass, no spells, no feat at this level
  await expect(dialog).toContainText('Step 1 of 3 · What changes');
  await expect(dialog).not.toContainText('Subclass');
  await expect(dialog).not.toContainText('Spells');
  await expect(dialog).toContainText('Proficiency bonus +2 → +2');
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  // The stored method (D14): the average, with the number shown
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await expect(dialog).toContainText('Step 3 of 3 · Summary');
  const summary = (await dialog.getByText(/Hit points \d+ → \d+/).textContent())!.match(/Hit points (\d+) → (\d+)/)!;
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  // The server's sheet agrees with the summary the user saw (C4.1's acceptance: same numbers both sides)
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${fenId}/sheet`);
  expect((after.sheet.derived as { hpMax?: number }).hpMax).toBe(Number(summary[2]));
  const build = after.sheet.build as { classes: { classUid: string; level: number }[]; hpMethod?: { level: number; method: string }[] };
  expect(build.classes[0]).toMatchObject({ classUid: 'class:fighter|phb', level: 2 });
  expect(build.hpMethod).toEqual([{ classUid: 'class:fighter|phb', level: 2, method: 'average' }]);
  // The facets were written in the same transaction (C0.4 §2): the page's hpMax matches the sheet's
  const pageRow = await api<{ facet: { hpMax: number } }>(page, 'GET', `/api/campaigns/${cid}/pages/${fenId}`);
  expect(pageRow.facet.hpMax).toBe(Number(summary[2]));
});

test('keyboard-only: Escape closes with the opener refocused, and a Fighter 2 to 3 levels up without a mouse', async () => {
  const { page } = shared;
  const sheet = page.locator('cn-character-sheet');
  await page.goto(`/c/${cid}/p/${fenId}`);
  const levelUp = sheet.getByRole('button', { name: 'Level up' });
  await levelUp.click();
  const dialog = page.getByRole('dialog', { name: /Level up/ });
  await expect(dialog.locator('h2')).toBeFocused();
  // Escape at the entry phase: the draft was never written, the focus goes back to the opener
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(levelUp).toBeFocused();
  await levelUp.click();
  await expect(dialog).toContainText('Choose how this character advances.');
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  // Level 3 chooses the subclass (D13): what, subclass, hit points, summary
  await expect(dialog).toContainText('Step 1 of 4 · What changes');
  await expect(dialog.locator('h3')).toBeFocused();
  await tabUntil(page, dialog.getByRole('button', { name: 'Next: Subclass' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Step 2 of 4 · Subclass');
  await expect(dialog.locator('h3')).toBeFocused();
  const radios = dialog.locator('input[name="cn-lvl-subclass"]');
  await tabUntil(page, radios.first());
  await page.keyboard.press('ArrowDown'); // the radio group is one tab stop; arrows move inside it
  await page.keyboard.press('Space');
  const subclassUid = await dialog.locator('input[name="cn-lvl-subclass"]:checked').evaluate((e) => (e as HTMLInputElement).value);
  await tabUntil(page, dialog.getByRole('button', { name: 'Next: Hit points' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Step 3 of 4 · Hit points');
  await tabUntil(page, dialog.getByRole('radio', { name: /Average/ }));
  await page.keyboard.press('Space');
  await tabUntil(page, dialog.getByRole('button', { name: 'Next: Summary' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Step 4 of 4 · Summary');
  await tabUntil(page, dialog.getByRole('button', { name: 'Confirm level 3' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(levelUp).toBeFocused();
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${fenId}/sheet`);
  const build = after.sheet.build as { classes: { subclassUid: string; level: number }[] };
  expect(build.classes[0]).toMatchObject({ subclassUid, level: 3 });
});

test('the multiclass entry with the prerequisite met: the honesty lines of D15, nothing written', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, briarId);
  await dialog.getByRole('radio', { name: 'Add a new class' }).click();
  await dialog.getByRole('combobox').selectOption({ label: 'Rogue' });
  // D15: the prerequisite check with the character's own score, the proficiencies preview, the NOT-gained line
  await expect(dialog).toContainText('Step 1 of 3 · What changes');
  await expect(dialog).toContainText('Multiclass entry');
  await expect(dialog.getByText(/DEX 14 \(needs 13\) ✓/)).toBeVisible();
  await expect(dialog.getByText(/^You gain:/)).toBeVisible();
  await expect(dialog.getByText(/You do NOT gain: the new class's level-1 hit die maximum, saving throws, or starting equipment/)).toBeVisible();
  await expect(dialog).not.toContainText('The prerequisite is not met');
  // Closing at the what step writes nothing
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('cn-character-sheet').getByText('Fighter 1 · Soldier · Human')).toBeVisible();
});

test('the unmet prerequisite warns and stays on the sheet after the level-up (D11 warn only)', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, lowId);
  await dialog.getByRole('radio', { name: 'Add a new class' }).click();
  await dialog.getByRole('combobox').selectOption({ label: 'Rogue' });
  await expect(dialog.getByText(/DEX 10 \(needs 13\) ✗/)).toBeVisible();
  await expect(dialog.getByText(/The prerequisite is not met — you can continue, and the warning stays on the sheet/)).toBeVisible();
  // Warn only: the level-up goes through
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByText('Fighter 1 · Rogue 1 · Soldier · Human')).toBeVisible();
  // The warning rides the sheet for every later viewer
  await expect(sheet.getByRole('heading', { name: 'Rule warnings' })).toBeVisible();
  await expect(sheet.locator('h3', { hasText: 'Rule warnings' }).locator('..')).toContainText(/unmet multiclass prerequisite/);
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${lowId}/sheet`);
  const classes = (after.sheet.build as { classes: { classUid: string; level: number }[] }).classes;
  expect(classes).toEqual([
    expect.objectContaining({ classUid: 'class:fighter|phb', subclassUid: null, level: 1 }),
    expect.objectContaining({ classUid: expect.stringMatching(/^class:rogue\|/), subclassUid: null, level: 1 }),
  ]);
});

test('the ability-score level: the 2014 ASI step, the sheet gains the score', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, roanId);
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await expect(dialog).toContainText('Step 1 of 4 · What changes');
  await dialog.getByRole('button', { name: 'Next: Ability scores or feat' }).click();
  await expect(dialog).toContainText('Step 2 of 4 · Ability scores or feat');
  // The two 2014 modes (D16): +2 in one ability or +1 in two
  const asi = dialog.getByRole('group', { name: 'Ability score improvement' });
  await asi.getByRole('radio', { name: '+2 in one ability' }).click();
  await asi.locator('select').selectOption('str');
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 4' }).click();
  await expect(dialog).toHaveCount(0);
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${roanId}/sheet`);
  const build = after.sheet.build as { abilities: Record<string, number>; classes: { level: number }[] };
  expect(build.abilities.str).toBe(18);
  expect(build.classes[0]?.level).toBe(4);
});

test('the wizard level: the subclass and the spells the plan asked for, applied together', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, emberId);
  await dialog.getByRole('radio', { name: 'Advance in Wizard' }).click();
  await expect(dialog).toContainText('Step 1 of 5 · What changes');
  await dialog.getByRole('button', { name: 'Next: Subclass' }).click();
  // The subclass step offers the class's own list; Evocation if the data names it, else the first option
  const subclassLabels = dialog.locator('label:has(input[name="cn-lvl-subclass"])');
  const evocation = subclassLabels.filter({ hasText: /evocation/i });
  const pick = (await evocation.count()) ? evocation.first() : subclassLabels.first();
  await pick.click();
  const subclassUid = await dialog.locator('input[name="cn-lvl-subclass"]:checked').evaluate((e) => (e as HTMLInputElement).value);
  await dialog.getByRole('button', { name: 'Next: Spells' }).click();
  await expect(dialog).toContainText('Step 3 of 5 · Spells');
  await fillSpellsStep(dialog);
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByText('Wizard 2 · Acolyte · Human')).toBeVisible();
  await expect(sheet.getByText('Slots:')).toContainText('1st 3');
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${emberId}/sheet`);
  const build = after.sheet.build as { classes: { subclassUid: string; level: number }[]; spells: { prepared: string[]; cantrips: string[] } };
  expect(build.classes[0]).toMatchObject({ subclassUid, level: 2 });
  expect(build.spells.cantrips).toHaveLength(3);
  expect(build.spells.prepared.length).toBeGreaterThan(4); // the prepared list grew with the level
});

test('the 409 flow: a stale confirm keeps the choices, the second confirm lands, the mid-edit survives', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, ashId);
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  // A peer's tracking edit lands between the wizard's read and its confirm
  const current = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${ashId}/sheet`);
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${ashId}/sheet`, { revision: current.sheet.revision, tracking: { concentration: 'a held spell' } });
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Changed underneath');
  await expect(dialog.getByRole('alert')).toContainText('Your choices are kept; confirm again.');
  // The choices survived: the summary still shows the average the user picked (the wizard sits on the summary step)
  await expect(dialog.getByText('— average')).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('cn-character-sheet').getByText('Fighter 2 · Soldier · Human')).toBeVisible();
  // The peer's tracking edit was never clobbered by the level-up
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${ashId}/sheet`);
  expect(after.sheet.concentration).toBe("a held spell");
});

test('the draft: Escape keeps it, a reload restores it, Cancel clears it', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, vesId);
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await page.waitForTimeout(700); // the debounced draft write
  await page.keyboard.press('Escape'); // the accidental close: the draft is kept (D10)
  await expect(dialog).toHaveCount(0);
  // Restored on reopen: the same step, the same choice
  await page.locator('cn-character-sheet').getByRole('button', { name: 'Level up' }).click();
  await expect(dialog.getByText(/Draft from .+ restored/)).toBeVisible();
  await expect(dialog).toContainText('Step 2 of 3 · Hit points');
  await expect(dialog.getByRole('radio', { name: /Average/ })).toBeChecked();
  // It survives a reload too (localStorage, the 30-day TTL)
  await page.reload();
  await page.locator('cn-character-sheet').getByRole('button', { name: 'Level up' }).click();
  await expect(dialog.getByText(/Draft from .+ restored/)).toBeVisible();
  await expect(dialog).toContainText('Step 2 of 3 · Hit points');
  // Cancel (a deliberate stop) clears it; the next open starts at the entry
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('cn-character-sheet').getByRole('button', { name: 'Level up' }).click();
  await expect(dialog).toContainText('Choose how this character advances.');
  await expect(dialog.getByText(/Draft from/)).toHaveCount(0);
});

test('a page-body or title save while the wizard is open never resets it (the sheet stays mounted)', async () => {
  const { page } = shared;
  const pikeId = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Pike', build: fighter(14) })
  ).page.id;
  const dialog = await wizardOf(page, pikeId);
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await expect(dialog).toContainText('Step 2 of 3 · Hit points');
  // A peer's page save (here: the title) swaps the page object the sheet section receives; the section
  // must stay mounted — an open wizard is never destroyed by an unrelated page edit
  const revision = (await api<{ revision: number }>(page, 'GET', `/api/campaigns/${cid}/pages/${pikeId}`)).revision;
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${pikeId}`, { revision, title: 'Pike the Patient' });
  await page.waitForTimeout(1_000);
  await expect(dialog).toContainText('Step 2 of 3 · Hit points');
  await expect(dialog.getByRole('radio', { name: /Average/ })).toBeVisible();
  // No remount happened: the draft banner a fresh mount would have shown is absent
  await expect(dialog.getByText(/Draft from/)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('the phone treatment: the wizard at 390 px keeps every target 44 px and never scrolls sideways', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await phone.goto(`/c/${cid}/p/${fenId}`);
  const sheet = phone.locator('cn-character-sheet');
  // The build section is collapsed on the phone; the entry lives inside it
  await sheet.locator('details').locator('summary').click();
  await sheet.getByRole('button', { name: 'Level up' }).click();
  const dialog = phone.getByRole('dialog', { name: /Level up/ });
  await expect(dialog).toContainText('Choose how this character advances.');
  await expectNoSidewaysScroll(phone, 'level-up entry');
  expect(await smallTargets(phone, 'cn-facet-form'), 'targets entry').toEqual([]);
  expect(await smallFields(phone), 'fields entry').toEqual([]);
  // The steps too: the what-changes screen, the feat step's selects, and the manual HP input
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await expect(dialog).toContainText('Step 1 of 4 · What changes'); // fen is at level 3: the ASI level follows
  await expectNoSidewaysScroll(phone, 'level-up what');
  await dialog.getByRole('button', { name: 'Next: Ability scores or feat' }).click();
  const asiPhone = dialog.getByRole('group', { name: 'Ability score improvement' });
  await asiPhone.getByRole('radio', { name: '+1 in two abilities' }).click();
  await expect(asiPhone.locator('select').first()).toBeVisible();
  await expectNoSidewaysScroll(phone, 'level-up feat');
  expect(await smallTargets(phone, 'cn-facet-form'), 'targets feat').toEqual([]);
  expect(await smallFields(phone), 'fields feat').toEqual([]);
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: 'Type the gain' }).click();
  await expect(dialog.getByLabel('The HP gain of this level')).toBeVisible();
  expect(await smallFields(phone), 'fields hp').toEqual([]);
  await phone.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await context.close();
});
