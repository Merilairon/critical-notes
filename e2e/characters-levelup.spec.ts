/**
 * The level-up wizard (task C4.1; docs/design/character-builder-ui.md §5, D12–D16): a legal level-up through
 * the browser — exactly the steps that level needs (D13), the multiclass honesty lines and the warn-only
 * prerequisite that stays on the sheet (D15, D11), the stored HP method (D14), the 409 flow that keeps the
 * choices, the 30-day draft, keyboard-only use, and the phone treatment (phone-layout §9). Task C4.2 adds the
 * undo of the latest level-up (the sheet button, its confirmations and refusals, the stale flow) and the
 * in-combat warning. The characters are seeded through the API inside the test; every name here is the test's
 * own (no rules text).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { api, baseUrl, confirmDialog, sharedPage } from './support';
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
let bardId = ''; // Bard 1 (R14-02): the "Replace one" swap
let swapBardId = ''; // Bard 3: the cantrip replacement at an ASI level (C8.5, D42)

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

/** A legal level-1 2014 Bard build (the R14-02 golden shape: 2 cantrips, 4 known) — the swap's anchor (C7.6). */
const bard = () => ({
  abilityMethod: 'standard' as const,
  abilities: { str: 13, dex: 15, con: 14, int: 9, wis: 11, cha: 16 },
  speciesUid: 'race:human|phb',
  backgroundUid: 'background:acolyte|phb',
  classes: [{ classUid: 'class:bard|phb', level: 1 }],
  skills: ['insight', 'persuasion', 'deception'],
  languages: ['common'],
  spells: {
    cantrips: ['spell:vicious mockery|phb', 'spell:light|phb'],
    known: ['spell:charm person|phb', 'spell:healing word|phb', 'spell:sleep|phb', 'spell:thunderwave|phb'],
  },
});

/** A level-3 2014 Bard (the R14-02 shape at its level-3 rows: 2 cantrips, 6 known) — the cantrip
 * replacement's anchor (1.6.3, C8.5, D42): 3 → 4 is an ASI level carrying Bardic Versatility. */
const bardAt3 = () => ({
  ...bard(),
  classes: [{ classUid: 'class:bard|phb', level: 3 }],
  spells: {
    cantrips: ['spell:vicious mockery|phb', 'spell:light|phb'],
    known: [
      'spell:charm person|phb',
      'spell:healing word|phb',
      'spell:sleep|phb',
      'spell:thunderwave|phb',
      'spell:detect magic|phb',
      'spell:silent image|phb',
    ],
  },
});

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

/** The spells step is driven by its legends (D16): every "pick N" list gets N checks, whatever the plan offered.
 * 1.6.3 (C8.6): the checks take nth(0) every time — the live `:not(:checked)` locator re-evaluates after
 * each check, so nth(i) would skip boxes as the set shrinks (and starve when the list holds fewer than
 * 2·need−1 boxes); nth(0) always takes the first remaining box, the C7.3 fillPickGrids pattern. The loop
 * runs exactly `need` iterations, so it also stays clear of the shared pick-list's disable-at-count,
 * which first engages only after the final check (C8.6.1 folded the grids onto SpellPickList). */
async function fillSpellsStep(dialog: Locator): Promise<void> {
  for (const fieldset of await dialog.locator('fieldset').all()) {
    const legend = (await fieldset.locator('legend').textContent().catch(() => null)) ?? '';
    const need = /pick (\d+)/.exec(legend)?.[1];
    if (!need) continue; // a whole-list edit or a list that did not grow: nothing to pick
    const boxes = fieldset.locator('input[type=checkbox]:not(:checked)');
    for (let i = 0; i < Number(need); i++) await boxes.nth(0).check();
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
  bardId = await make('Mar', bard());
  swapBardId = await make('Sorin', bardAt3());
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
  const build = after.sheet.build as {
    classes: { subclassUid: string; level: number }[];
    spells: { prepared?: string[]; preparedByClass?: Record<string, string[]>; cantrips: string[] };
  };
  expect(build.classes[0]).toMatchObject({ subclassUid, level: 2 });
  expect(build.spells.cantrips).toHaveLength(3);
  // 1.6.3 (D41): a level-up writes the owning class's own list (`preparedByClass`) and clears the legacy
  // flat key on materialisation — read the wizard's list tolerantly (per class when the map is present,
  // else the flat legacy read), so the assertion holds for both storage shapes.
  const prepared =
    build.spells.preparedByClass && Object.keys(build.spells.preparedByClass).length
      ? (build.spells.preparedByClass['class:wizard|phb'] ?? [])
      : (build.spells.prepared ?? []);
  expect(prepared.length).toBeGreaterThan(4); // the prepared list grew with the level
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
  // The build section is collapsed on the phone; the entry lives inside it (matched by its own summary
  // text — 1.5.3 added the band's rest disclosure as another details inside the sheet)
  await sheet.locator('details', { hasText: 'Character sheet' }).locator('summary').click();
  await sheet.getByRole('button', { name: 'Level up' }).click();
  const dialog = phone.getByRole('dialog', { name: /Level up/ });
  await expect(dialog).toContainText('Choose how this character advances.');
  await expectNoSidewaysScroll(phone, 'level-up entry');
  expect(await smallTargets(phone), 'targets entry').toEqual([]);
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
  expect(await smallTargets(phone), 'targets feat').toEqual([]);
  expect(await smallFields(phone), 'fields feat').toEqual([]);
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: 'Type the gain' }).click();
  await expect(dialog.getByLabel('The HP gain of this level')).toBeVisible();
  expect(await smallFields(phone), 'fields hp').toEqual([]);
  await phone.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await context.close();
});

/** A sheet read that also carries the level-up log (the undo's stamp lives on its latest entry). */
type SheetWithLog = SheetApi & { sheet: SheetApi['sheet'] & { levelUpLog: { level: number; revision?: number }[] } };

/** A raw call for the refusal cases: the status and the body are the assertion, so `api`'s ok-check would throw. */
const raw = (page: Page, method: string, path: string, data?: unknown) =>
  page.request.fetch(path, { method, ...(data === undefined ? {} : { data }), headers: { origin: baseUrl() } });

test('the undo (C4.2): a level-up undone from the sheet restores the build and the facets and keeps the play state', async () => {
  const { page } = shared;
  const id = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Wren', build: fighter(14) })
  ).page.id;
  const sheet = page.locator('cn-character-sheet');
  await page.goto(`/c/${cid}/p/${id}`);
  const before = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  const facetBefore = (await api<{ facet: Record<string, unknown> }>(page, 'GET', `/api/campaigns/${cid}/pages/${id}`)).facet;
  // A quiet level-up through the wizard
  await sheet.getByRole('button', { name: 'Level up' }).click();
  const dialog = page.getByRole('dialog', { name: /Level up/ });
  await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sheet.getByText('Fighter 2 · Soldier · Human')).toBeVisible();
  // Play state after the level-up: a concentration line through the tracking route
  const leveled = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${id}/sheet`, {
    revision: leveled.sheet.revision,
    tracking: { concentration: 'a held spell' },
  });
  // A fresh load, so the undo starts from the revision the server has now
  await page.reload();
  const undo = sheet.getByRole('button', { name: 'Undo level-up' });
  await expect(undo).toBeVisible();
  await undo.click();
  await confirmDialog(page, 'Undo level-up', ['Level 2 is undone', 'concentration are kept']);
  // The sheet is back at level 1 with exactly the pre-level-up build; the play state survived
  await expect(sheet.getByText('Fighter 1 · Soldier · Human')).toBeVisible();
  await expect(undo).toHaveCount(0); // the log is empty again: no button
  const after = await api<SheetWithLog>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  expect(after.sheet.build).toEqual(before.sheet.build);
  expect(after.sheet.derived).toEqual(before.sheet.derived);
  expect(after.sheet.levelUpLog).toEqual([]);
  expect(after.sheet.concentration).toBe('a held spell');
  // A new revision, never a rewrite; the facet write-through followed: every facet field exactly as before
  expect(after.sheet.revision).toBeGreaterThan(leveled.sheet.revision);
  expect((await api<{ facet: Record<string, unknown> }>(page, 'GET', `/api/campaigns/${cid}/pages/${id}`)).facet).toEqual(facetBefore);
});

test('the undo refusals (C4.2): no level-up, an older one, and a sheet edited after, all answer a readable 400', async () => {
  const { page } = shared;
  const make = async (title: string) =>
    (await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title, build: fighter(14) })).page.id;
  const getSheet = (id: string) => api<SheetWithLog>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  const levelUpViaApi = async (id: string) => {
    const current = await getSheet(id);
    // The plan says what this level needs (fighter 3 chooses a subclass); answer it from the plan itself
    const preview = await api<{ plan: { subclassChoice: { options: { uid: string }[] } } }>(
      page,
      'POST',
      `/api/campaigns/${cid}/pages/${id}/level-up/preview`,
      { classUid: 'class:fighter|phb' },
    );
    const subclassUid = preview.plan.subclassChoice.options[0]?.uid;
    const res = await api<{ sheet: SheetWithLog['sheet'] }>(page, 'POST', `/api/campaigns/${cid}/pages/${id}/level-up`, {
      revision: current.sheet.revision,
      choices: { classUid: 'class:fighter|phb', hp: { method: 'average' }, ...(subclassUid ? { subclassUid } : {}) },
    });
    return res.sheet;
  };
  const undo = (id: string, revision: number, levelUpRevision: number) =>
    raw(page, 'POST', `/api/campaigns/${cid}/pages/${id}/level-up/undo`, { revision, levelUpRevision });

  // No level-up at all
  const fresh = await make('Fresh');
  const none = await undo(fresh, (await getSheet(fresh)).sheet.revision, 1);
  expect(none.status()).toBe(400);
  expect((await none.json()).error).toMatch(/no level-up to undo/);

  // Two level-ups: the older one is refused with a message, the latest still undoes
  const twice = await make('Twice');
  const first = await levelUpViaApi(twice);
  const firstRevision = first.levelUpLog.at(-1)!.revision!;
  const second = await levelUpViaApi(twice);
  const secondRevision = second.levelUpLog.at(-1)!.revision!;
  expect(secondRevision).toBeGreaterThan(firstRevision);
  const older = await undo(twice, second.revision, firstRevision);
  expect(older.status()).toBe(400);
  expect((await older.json()).error).toMatch(/Only the latest level-up/);
  expect((await undo(twice, second.revision, secondRevision)).status()).toBe(200);

  // A build edit after the level-up refuses the undo
  const edited = await make('Edited');
  const leveled = await levelUpViaApi(edited);
  const levelUpRevision = leveled.levelUpLog.at(-1)!.revision!;
  const current = await getSheet(edited);
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${edited}/sheet`, {
    revision: current.sheet.revision,
    build: { ...current.sheet.build, name: 'Renamed After' },
  });
  const refused = await undo(edited, (await getSheet(edited)).sheet.revision, levelUpRevision);
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error).toMatch(/edited after this level-up/);
});

test('the stale undo (C4.2): a peer edit between the dialog and the confirm undoes nothing, and the retry lands', async () => {
  const { page } = shared;
  const id = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Ashley', build: fighter(14) })
  ).page.id;
  // Level up through the API (the quiet level), then open the sheet
  const current = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  await api(page, 'POST', `/api/campaigns/${cid}/pages/${id}/level-up`, {
    revision: current.sheet.revision,
    choices: { classUid: 'class:fighter|phb', hp: { method: 'average' } },
  });
  await page.goto(`/c/${cid}/p/${id}`);
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.getByText('Fighter 2 · Soldier · Human')).toBeVisible();
  await sheet.getByRole('button', { name: 'Undo level-up' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  // A peer's tracking edit lands while the dialog is open
  const now = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  await api(page, 'PATCH', `/api/campaigns/${cid}/pages/${id}/sheet`, {
    revision: now.sheet.revision,
    tracking: { concentration: 'a peer spell' },
  });
  await dialog.getByRole('button', { name: 'Undo level-up', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // Either the live refetch beat the click (the client refuses) or the server answered 409 — both say no
  await expect(sheet.getByRole('alert')).toContainText(/nothing was undone|Changed underneath/);
  await expect(sheet.getByText('Fighter 2 · Soldier · Human')).toBeVisible();
  // The retry: a fresh dialog over the revision the server has now — lands, and the peer's edit survived
  await sheet.getByRole('button', { name: 'Undo level-up' }).click();
  await confirmDialog(page, 'Undo level-up');
  await expect(sheet.getByText('Fighter 1 · Soldier · Human')).toBeVisible();
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${id}/sheet`);
  expect(after.sheet.concentration).toBe('a peer spell');
});

test('the in-combat warning (C4.2): a running combat banners the wizard, warn-only, and ending it clears the banner', async () => {
  const { page } = shared;
  const id = (
    await api<{ page: { id: string } }>(page, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Bram', build: fighter(14) })
  ).page.id;
  await page.goto(`/c/${cid}/p/${id}`);
  const sheet = page.locator('cn-character-sheet');
  const dialog = page.getByRole('dialog', { name: /Level up/ });
  // Cancel (a deliberate stop) clears the draft, so every open starts at the entry
  const openWizard = async () => {
    await sheet.getByRole('button', { name: 'Level up' }).click();
    await dialog.getByRole('radio', { name: 'Advance in Fighter' }).click();
    await expect(dialog).toContainText('Step 1 of 3 · What changes');
  };
  const closeWizard = async () => {
    // The header's Close keeps the draft; clear it so the next open starts at the entry (the debounced
    // draft write lands within 300 ms of the last change, so wait it out before removing the key)
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.evaluate((key) => localStorage.removeItem(key), `cn-lvl-${id}`);
  };
  // No combat: no banner
  await openWizard();
  await expect(dialog.getByText(/running combat/)).toHaveCount(0);
  await closeWizard();
  // A tracker with this character as a pc combatant is a running combat (trackers start active)
  const tracker = await api<{ id: string }>(page, 'POST', `/api/campaigns/${cid}/trackers`, {
    name: 'Ambush',
    combatants: [{ kind: 'pc', ref: id, name: 'Bram', initBonus: 2, hp: 12, hpMax: 12, ac: 15 }],
  });
  await openWizard();
  await expect(dialog.getByText(/This character is in a running combat/)).toBeVisible();
  // Warn only: the level-up still walks its steps
  await expect(dialog).toContainText('Step 1 of 3 · What changes');
  await closeWizard();
  // Ending the combat clears the flag
  await api(page, 'POST', `/api/campaigns/${cid}/trackers/${tracker.id}/actions`, { type: 'end' });
  await openWizard();
  await expect(dialog.getByText(/running combat/)).toHaveCount(0);
  await closeWizard();
});

test('the 2014 known caster replaces one known spell on the level-up (C7.6, D39)', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, bardId);
  await dialog.getByRole('radio', { name: 'Advance in Bard' }).click();
  await dialog.getByRole('button', { name: 'Next: Spells' }).click();
  await expect(dialog).toContainText('· Spells');
  // The known count grows 4 → 5: one new pick from the class list
  const known = dialog.locator('fieldset', { hasText: 'Spells known' });
  await expect(known).toContainText('Spells known — pick 1');
  await known.getByRole('checkbox', { name: 'Detect Magic', exact: true }).check();
  await expect(known).toContainText('1 of 1 picked');
  // The "Replace one" sub-step is offered (D39): pick the known spell, then its replacement
  const swap = dialog.locator('fieldset', { hasText: 'Replace one' });
  await expect(swap).toBeVisible();
  await swap.getByLabel('Spell to replace').selectOption({ label: 'Sleep' });
  await swap.getByLabel('Replacement spell').selectOption({ label: 'Silent Image' });
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 2' }).click();
  await expect(dialog).toHaveCount(0);
  // The server's sheet: Sleep is gone, the pick and the replacement landed, the count is the level-2 row
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${bardId}/sheet`);
  const known_ = (after.sheet.build as { spells: { known: string[] } }).spells.known;
  expect(known_).toHaveLength(5);
  expect(known_).not.toContain('spell:sleep|phb');
  expect(known_).toContain('spell:detect magic|phb');
  expect(known_).toContain('spell:silent image|phb');
  // No count finding rides: the swap kept the count honest (D11 — a finding would ride, not block)
  const warnings = (after.sheet.derived as { warnings?: { code?: string }[] }).warnings ?? [];
  expect(warnings.some((w) => w.code === 'spell-known-over' || w.code === 'spell-known-missing')).toBe(false);
  // The sheet shows the new list (the paragraph that carries the "Known:" label, not the label span itself)
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.locator('p', { hasText: 'Known:' })).toContainText('Silent Image');
  await expect(sheet.locator('p', { hasText: 'Known:' })).not.toContainText('Sleep');
  await expect(sheet.getByText('Bard 2 · Acolyte · Human')).toBeVisible();
});

test('the 2014 caster replaces one cantrip at an ASI level (C8.5, D42 as amended by D45–D47)', async () => {
  const { page } = shared;
  const dialog = await wizardOf(page, swapBardId);
  await dialog.getByRole('radio', { name: 'Advance in Bard' }).click();
  // 3 → 4 is an ASI level: the ability-score step comes before the spells
  await dialog.getByRole('button', { name: 'Next: Ability scores or feat' }).click();
  const asi = dialog.getByRole('group', { name: 'Ability score improvement' });
  await asi.getByRole('radio', { name: '+2 in one ability' }).click();
  await asi.locator('select').selectOption('cha');
  await dialog.getByRole('button', { name: 'Next: Spells' }).click();
  await expect(dialog).toContainText('· Spells');
  // The cantrip count grows 2 → 3: one grid pick
  const cantrips = dialog.locator('fieldset', { hasText: 'Cantrips — pick' });
  await expect(cantrips).toContainText('Cantrips — pick 1');
  await cantrips.getByRole('checkbox', { name: 'Mage Hand', exact: true }).check();
  await expect(cantrips).toContainText('1 of 1 picked');
  // The known count grows 6 → 7: one grid pick (the D39 known sub-step stays untouched in this test)
  const known = dialog.locator('fieldset', { hasText: 'Spells known' });
  await known.getByRole('checkbox', { name: 'Disguise Self', exact: true }).check();
  await expect(known).toContainText('1 of 1 picked');
  // The cantrip replacement sub-step (D42): offered at the ASI level, count-unchanged by design.
  // D46/D47: the honest optional-feature wording and the feature's one-of-the-two note ride along.
  const swap = dialog.locator('fieldset', { hasText: 'Replace one cantrip' });
  await expect(swap).toBeVisible();
  await expect(swap).toContainText('Bardic Versatility');
  await swap.getByLabel('Cantrip to replace').selectOption({ label: 'Light' });
  await swap.getByLabel('Replacement cantrip').selectOption({ label: 'Message' });
  await dialog.getByRole('button', { name: 'Next: Hit points' }).click();
  await dialog.getByRole('radio', { name: /Average/ }).click();
  await dialog.getByRole('button', { name: 'Next: Summary' }).click();
  await dialog.getByRole('button', { name: 'Confirm level 4' }).click();
  await expect(dialog).toHaveCount(0);
  // The server's sheet: Light is gone, the grid pick and the replacement landed, the count is the level-4 row
  const after = await api<SheetApi>(page, 'GET', `/api/campaigns/${cid}/pages/${swapBardId}/sheet`);
  const storedCantrips = (after.sheet.build as { spells: { cantrips: string[] } }).spells.cantrips;
  expect(storedCantrips).toHaveLength(3);
  expect(storedCantrips).not.toContain('spell:light|phb');
  expect(storedCantrips).toContain('spell:mage hand|phb');
  expect(storedCantrips).toContain('spell:message|phb');
  // D46: the optional-feature warning rides; no count finding (the swap kept the count honest, D11)
  const warnings = (after.sheet.derived as { warnings?: { code?: string }[] }).warnings ?? [];
  expect(warnings.some((w) => w.code === 'spell-cantrip-swap-optional')).toBe(true);
  expect(warnings.some((w) => w.code === 'cantrip-over')).toBe(false);
  // The sheet shows the new list (the paragraph that carries the "Cantrips:" label)
  const sheet = page.locator('cn-character-sheet');
  await expect(sheet.locator('p', { hasText: 'Cantrips:' })).toContainText('Message');
  await expect(sheet.locator('p', { hasText: 'Cantrips:' })).not.toContainText('Light');
  await expect(sheet.getByText('Bard 4 · Acolyte · Human')).toBeVisible();
});

test('the phone swap sub-step keeps every target 44 px and never scrolls sideways (C7.6)', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  // This test's own level-1 bard: the desktop swap test above leaves the shared page sitting on Mar with a
  // pending debounced autosave, and a peer write on the same character would stale this page mid-dialog
  const id = (
    await api<{ page: { id: string } }>(phone, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Mira', build: bard() })
  ).page.id;
  await phone.goto(`/c/${cid}/p/${id}`);
  const sheet = phone.locator('cn-character-sheet');
  await sheet.locator('details', { hasText: 'Character sheet' }).locator('summary').click();
  await sheet.getByRole('button', { name: 'Level up' }).click();
  const dialog = phone.getByRole('dialog', { name: /Level up/ });
  await dialog.getByRole('radio', { name: 'Advance in Bard' }).click();
  await dialog.getByRole('button', { name: 'Next: Spells' }).click();
  const swap = dialog.locator('fieldset', { hasText: 'Replace one' });
  await expect(swap).toBeVisible();
  await swap.getByLabel('Spell to replace').selectOption({ label: 'Sleep' });
  await expect(swap.getByLabel('Replacement spell')).toBeVisible();
  await expectNoSidewaysScroll(phone, 'level-up swap');
  expect(await smallTargets(phone), 'targets swap').toEqual([]);
  expect(await smallFields(phone), 'fields swap').toEqual([]);
  await phone.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await context.close();
});

test('the phone cantrip sub-step keeps every target 44 px and never scrolls sideways (C8.5)', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: baseUrl(), viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  // This test's own level-3 bard: the desktop cantrip test above leaves the shared page sitting on Sorin
  const id = (
    await api<{ page: { id: string } }>(phone, 'POST', `/api/campaigns/${cid}/characters`, { title: 'Mirabel', build: bardAt3() })
  ).page.id;
  await phone.goto(`/c/${cid}/p/${id}`);
  const sheet = phone.locator('cn-character-sheet');
  await sheet.locator('details', { hasText: 'Character sheet' }).locator('summary').click();
  await sheet.getByRole('button', { name: 'Level up' }).click();
  const dialog = phone.getByRole('dialog', { name: /Level up/ });
  await dialog.getByRole('radio', { name: 'Advance in Bard' }).click();
  await dialog.getByRole('button', { name: 'Next: Ability scores or feat' }).click();
  const asi = dialog.getByRole('group', { name: 'Ability score improvement' });
  await asi.getByRole('radio', { name: '+2 in one ability' }).click();
  await asi.locator('select').selectOption('cha');
  await dialog.getByRole('button', { name: 'Next: Spells' }).click();
  const swap = dialog.locator('fieldset', { hasText: 'Replace one cantrip' });
  await expect(swap).toBeVisible();
  await swap.getByLabel('Cantrip to replace').selectOption({ label: 'Light' });
  await expect(swap.getByLabel('Replacement cantrip')).toBeVisible();
  await expectNoSidewaysScroll(phone, 'level-up cantrip swap');
  expect(await smallTargets(phone), 'targets cantrip swap').toEqual([]);
  expect(await smallFields(phone), 'fields cantrip swap').toEqual([]);
  await phone.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await context.close();
});
