import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PageDto } from '@cn/shared';
import { LayoutService } from '../../core/layout.service';
import { ConfirmService } from '../../core/confirm.service';
import { CampaignStore } from '../campaign.store';
import { LiveService } from '../live/live.service';
import { CharacterSheet } from './sheet';
import type { SheetDto } from './sheet-view';

const SHEET: SheetDto = {
  pageId: 'p1',
  revision: 3,
  ruleset: '2014',
  sheetVersion: 1,
  build: {
    classes: [{ classUid: 'class:wizard|phb', level: 1 }],
    speciesUid: 'race:human|phb',
    backgroundUid: 'background:acolyte|phb',
    spells: { cantrips: ['spell:fire bolt|phb'], known: [], prepared: ['spell:magic missile|phb'] },
    // The equipment CHOICES: the sheet must never render these (C0.4 §4 — the inventory is the one source)
    equipment: [{ uid: 'item:never-rendered|phb', name: 'A Choice, Not An Item' }],
  },
  derived: {
    level: 1,
    proficiencyBonus: 2,
    abilities: { str: 9, dex: 14, con: 15, int: 16, wis: 13, cha: 11 },
    saves: { str: -1, dex: 2, con: 2, int: 5, wis: 3, cha: 0 },
    skills: { arcana: 5, perception: 1 },
    slots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
    spellcasting: [{ classUid: 'class:wizard|phb', ability: 'int', saveDC: 13, attackBonus: 5 }],
    features: [{ name: 'A Test Feature', level: 1 }],
    armorProficiencies: ['a test armour group'],
    weaponProficiencies: ['a test weapon group'],
    tools: ['a test kit'],
    languages: ['common'],
    warnings: [
      { code: 'creation-step-missing', message: 'no species chosen', field: 'speciesUid' },
      { code: 'special-equipment', message: 'a typed item is not checked', field: 'equipment' },
    ],
  },
  levelUpLog: [],
  deathSaves: { successes: 1, failures: 2 },
  conditions: [],
  exhaustion: 0,
  concentration: '',
  gmNotes: 'GM-ONLY-SENTINEL a note only the GM sees',
};

const OPTIONS = {
  campaignId: 'c1',
  ruleset: '2014',
  classes: [{ uid: 'class:wizard|phb', name: 'Wizard', source: 'phb', edition: 'classic' }],
  species: [{ uid: 'race:human|phb', name: 'Human', source: 'phb', edition: 'classic' }],
  backgrounds: [{ uid: 'background:acolyte|phb', name: 'Acolyte', source: 'phb', edition: 'classic' }],
  feats: [],
  spells: [
    { uid: 'spell:fire bolt|phb', name: 'A Test Cantrip', source: 'phb', edition: 'classic' },
    { uid: 'spell:magic missile|phb', name: 'A Test Missile', source: 'phb', edition: 'classic' },
  ],
  optionalFeatures: [],
  conditions: [{ uid: 'condition:blinded|phb', name: 'Blinded', source: 'phb', edition: 'classic' }],
};

const INVENTORY = {
  owners: [{ pageId: 'p1', name: 'Wren' }],
  items: [{ id: 'i1', ownerPageId: 'p1', itemUid: 'item:rope|phb', name: 'A Held Item', quantity: 2, attuned: false, identified: true, notes: '', sessionPageId: null }],
  coins: { p1: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 } },
};

const page = (): PageDto =>
  ({
    id: 'p1',
    type: 'pc',
    title: 'Wren',
    icon: null,
    visibility: 'all',
    revision: 5,
    tags: [],
    viewers: [],
    props: {},
    facet: { hpCurrent: 24, hpMax: 31, ac: 16, classes: [{ classUid: 'class:wizard|phb', subclassUid: null, level: 1 }] },
    body: { type: 'doc', content: [] },
  }) as unknown as PageDto;

/** Mounts the section; `live` (when given) is the fake live service whose `pageUpdated` signal the sheet listens to. */
function mount(gm = false, canEdit = true, live: { pageUpdated: ReturnType<typeof signal> } | null = null) {
  const store = {
    id: signal('c1'),
    campaign: signal({ ruleset: '2014' }),
    myId: () => 'u1',
    isGm: () => gm,
    canEdit: () => canEdit,
    loadMembers: () => Promise.resolve([]),
    toast: signal<string | null>(null),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: CampaignStore, useValue: store },
      { provide: LayoutService, useValue: { phone: signal(false) } },
      ...(live ? [{ provide: LiveService, useValue: live }] : []),
    ],
  });
  const fixture = TestBed.createComponent(CharacterSheet);
  fixture.componentRef.setInput('page', page());
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, http: TestBed.inject(HttpTestingController) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Everything the ready state needs: the sheet read, the options and the inventory (the options request leaves after the read resolves). */
async function flushReady(http: HttpTestingController, drift = false, sheet: SheetDto = SHEET) {
  http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet, drift });
  await settle();
  http.expectOne('/api/campaigns/c1/options').flush(OPTIONS);
  http.expectOne('/api/campaigns/c1/inventory').flush(INVENTORY);
}

describe('CharacterSheet states', () => {
  it('shows the loading skeleton while the sheet is on its way', () => {
    const { el } = mount();
    expect(el.querySelector('[aria-label="Character sheet"]')!.querySelector('.animate-pulse')).not.toBeNull();
  });

  it('shows the error with a retry that reloads', async () => {
    const { fixture, el, http } = mount();
    http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush('', { status: 500, statusText: 'Broken' });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('500');
    el.querySelector<HTMLButtonElement>('button')!.click(); // Try again
    http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: SHEET, drift: false });
    await settle();
    http.expectOne('/api/campaigns/c1/options').flush(OPTIONS);
    http.expectOne('/api/campaigns/c1/inventory').flush(INVENTORY);
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('Wizard 1 · Acolyte · Human');
  });

  it('renders the legacy block when there is no sheet: the honest prompt, the Build entry and a disabled PDF', async () => {
    const { fixture, el, http } = mount(true, true);
    http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: null, drift: false });
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('This character has no structured sheet.');
    // The builder entry is live (task C3.2): it opens the stepper in place, seeded from the legacy facets
    const build = [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Build this character'))!;
    expect(build.disabled).toBe(false);
    expect([...el.querySelectorAll('button')].find((b) => b.textContent!.includes('PDF'))!.disabled).toBe(true);
    build.click();
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('cn-character-builder')).not.toBeNull();
    // The embedded builder boots (its own surface has its own specs): options plus the three kinds lists
    http.expectOne('/api/campaigns/c1/options').flush(OPTIONS);
    http.expectOne('/api/reference/kinds/language?campaignId=c1').flush({ items: [] });
    http.expectOne('/api/reference/kinds/optionalfeature?campaignId=c1').flush({ items: [] });
    http.expectOne('/api/reference/kinds/feat?campaignId=c1').flush({ items: [] });
    await settle();
    fixture.detectChanges();
    // Seeded from the legacy facet: the wizard class came over (a step heading renders)
    expect(el.querySelector('cn-character-builder')).not.toBeNull();
    expect(el.textContent).toContain('Build this character');
    // A viewer sees the text but not the Build entry button (D18: entry buttons render absent, not disabled)
    TestBed.resetTestingModule();
    const viewer = mount(false, false);
    viewer.http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: null, drift: false });
    await settle();
    viewer.fixture.detectChanges();
    expect(viewer.el.textContent).toContain('This character has no structured sheet.');
    expect([...viewer.el.querySelectorAll('button')].find((b) => b.textContent!.includes('Build this character'))).toBeUndefined();
  });
});

describe('CharacterSheet ready state', () => {
  it('renders the tracking band, the derived rows and the warnings summary line', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http);
    await settle();
    fixture.detectChanges();
    // The band is outside the details and always visible
    expect(el.querySelector('cn-tracking-band')).not.toBeNull();
    expect(el.textContent).toContain('Play tracking');
    expect(el.textContent).toContain('1 warning · 1 not checked');
    // Abilities with their arithmetic as title text
    expect(el.textContent).toContain('STR');
    expect(el.querySelector('[title*="modifier"]')).not.toBeNull();
    // Spells with the options' names
    expect(el.textContent).toContain('A Test Cantrip');
    expect(el.textContent).toContain('A Test Missile');
    // The equipment section is the inventory, never the build's equipment choices
    expect(el.textContent).toContain('A Held Item');
    expect(el.textContent).not.toContain('A Choice, Not An Item');
    // The persisted warning and the not-checked badge are static labels with title text
    const warning = [...el.querySelectorAll('li')].find((li) => li.textContent!.includes('no species chosen'))!;
    expect(warning.getAttribute('title')).toContain('could not vouch');
    expect(el.textContent).toContain('a typed item is not checked');
    // The proficiencies line prints the PL-1 grouping the PDF prints: armour, weapons, tools, languages
    const proficiencies = [...el.querySelectorAll('h3')].find((h) => h.textContent!.includes('Proficiencies'))!.parentElement!;
    expect(proficiencies.textContent).toContain('a test armour group · a test weapon group · a test kit · common');
    // §6.1: each finding renders its △/◇ chip on its field, with the explanation as title text
    const chips = [...el.querySelectorAll('.cn-badge-plain')];
    expect(chips.length).toBeGreaterThanOrEqual(2);
    const identityChip = chips.find((c) => c.getAttribute('title') === 'no species chosen')!;
    expect(identityChip.textContent).toContain('△');
    const equipmentChip = chips.find((c) => c.getAttribute('title') === 'a typed item is not checked')!;
    expect(equipmentChip.textContent).toContain('◇');
    // The chip carries its message to screen readers too
    expect(identityChip.textContent).toContain('no species chosen');
  });

  it('shows the drift warning when the read reports it', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http, true);
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('The numbers differ from the current data.');
  });

  it('renders the GM notes for the GM only, and no Level up button for a viewer', async () => {
    const { fixture: f1, el: el1, http: h1 } = mount(true, true);
    await flushReady(h1);
    await settle();
    f1.detectChanges();
    expect(el1.textContent).toContain('GM notes');
    expect(el1.querySelector('textarea')!.value).toContain('GM-ONLY-SENTINEL');
    expect([...el1.querySelectorAll('button')].some((b) => b.textContent!.includes('Level up'))).toBe(true);
    TestBed.resetTestingModule();
    const { fixture: f2, el: el2, http: h2 } = mount(false, false);
    await flushReady(h2);
    await settle();
    f2.detectChanges();
    expect(el2.querySelector('textarea')).toBeNull(); // the GM-only control is absent for a player, not greyed
    expect(el2.textContent).not.toContain('GM notes');
    expect([...el2.querySelectorAll('button')].some((b) => b.textContent!.includes('Level up'))).toBe(false);
    // A viewer's tracking controls are disabled with the reason
    expect(el2.querySelector('cn-tracking-band')!.textContent).toContain('Only the owner or the GM may change this during play');
  });

  it('opens the level-up wizard for an editor (C4.1), not for a viewer (D18)', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http);
    await settle();
    fixture.detectChanges();
    const levelUp = [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Level up'))!;
    expect(levelUp.disabled).toBe(false);
    levelUp.click();
    await settle();
    fixture.detectChanges();
    // The wizard dialog opens with the entry phase (the plan has not been asked for yet)
    expect(el.querySelector('cn-level-up')).not.toBeNull();
    expect(el.textContent).toContain('Choose how this character advances.');
    TestBed.resetTestingModule();
    const viewer = mount(false, false);
    await flushReady(viewer.http);
    await settle();
    viewer.fixture.detectChanges();
    expect([...viewer.el.querySelectorAll('button')].some((b) => b.textContent!.includes('Level up'))).toBe(false);
  });
});

describe('CharacterSheet undo level-up (C4.2)', () => {
  /** A sheet whose latest level-up the server stamped with its page revision (they move together). */
  const LOGGED: SheetDto = { ...SHEET, revision: 7, levelUpLog: [{ level: 2, classUid: 'class:wizard|phb', hp: 5, revision: 7 }] };

  async function mountLogged(gm = true, canEdit = true, sheet: SheetDto = LOGGED) {
    const m = mount(gm, canEdit);
    m.http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet, drift: false });
    await settle();
    m.http.expectOne('/api/campaigns/c1/options').flush(OPTIONS);
    m.http.expectOne('/api/campaigns/c1/inventory').flush(INVENTORY);
    await settle();
    m.fixture.detectChanges();
    return m;
  }

  const undoButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Undo level-up'));

  it('shows no undo button while the log is empty or unstamped, and none for a viewer', async () => {
    const empty = await mountLogged(true, true, SHEET);
    expect(undoButton(empty.el)).toBeUndefined();
    TestBed.resetTestingModule();
    const unstamped = await mountLogged(true, true, { ...SHEET, levelUpLog: [{ level: 2, classUid: 'class:wizard|phb' }] });
    expect(undoButton(unstamped.el)).toBeUndefined();
    TestBed.resetTestingModule();
    const viewer = await mountLogged(false, false);
    expect(undoButton(viewer.el)).toBeUndefined();
    expect([...viewer.el.querySelectorAll('button')].some((b) => b.textContent!.includes('Level up'))).toBe(false);
  });

  it('undoes the latest level-up after the confirmation and adopts the answer', async () => {
    const { fixture, el, http } = await mountLogged();
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    undoButton(el)!.click();
    await settle();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Undo level-up' }));
    const req = http.expectOne('/api/campaigns/c1/pages/p1/level-up/undo');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ revision: 7, levelUpRevision: 7 });
    req.flush({ sheet: { ...SHEET, revision: 8 } });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(el.querySelector('[aria-live=polite]')!.textContent).toContain('Level-up undone.');
    // The restored sheet has an empty log: the button is gone, and focus moved to Level up, not to BODY
    expect(undoButton(el)).toBeUndefined();
    const levelUp = [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Level up'))!;
    expect(document.activeElement).toBe(levelUp);
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const { el, http } = await mountLogged();
    vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
    undoButton(el)!.click();
    await settle();
    http.expectNone('/api/campaigns/c1/pages/p1/level-up/undo');
  });

  it('undoes nothing when the sheet moved while the dialog was open', async () => {
    const live = { pageUpdated: signal<{ pageId: string; seq: number } | null>(null) };
    const m = mount(true, true, live);
    m.http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: LOGGED, drift: false });
    await settle();
    m.http.expectOne('/api/campaigns/c1/options').flush(OPTIONS);
    m.http.expectOne('/api/campaigns/c1/inventory').flush(INVENTORY);
    await settle();
    m.fixture.detectChanges();
    let confirm!: (ok: boolean) => void;
    vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockImplementation(() => new Promise<boolean>((resolve) => (confirm = resolve)));
    undoButton(m.el)!.click();
    await settle();
    // A peer's write lands while the dialog is open: the pointer refetches the sheet at a new revision
    live.pageUpdated.set({ pageId: 'p1', seq: 1 });
    await settle();
    m.http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: { ...LOGGED, revision: 8 }, drift: false });
    await settle();
    m.fixture.detectChanges();
    confirm(true);
    await settle();
    m.fixture.detectChanges();
    m.http.expectNone('/api/campaigns/c1/pages/p1/level-up/undo');
    expect(m.el.querySelector('[role=alert]')!.textContent).toContain('nothing was undone');
  });

  it('shows the server refusal inline (an older level-up, a sheet edited since)', async () => {
    const { fixture, el, http } = await mountLogged();
    vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    undoButton(el)!.click();
    await settle();
    http
      .expectOne('/api/campaigns/c1/pages/p1/level-up/undo')
      .flush({ error: 'Only the latest level-up can be undone; a newer level-up came after this one' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Only the latest level-up can be undone');
  });

  it('adopts the current sheet on a stale 409 and says so', async () => {
    const { fixture, el, http } = await mountLogged();
    vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    undoButton(el)!.click();
    await settle();
    http.expectOne('/api/campaigns/c1/pages/p1/level-up/undo').flush(
      { error: 'This character was changed by someone else', details: { current: { ...SHEET, revision: 9 } } },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Changed underneath');
  });
});

describe('CharacterSheet phone treatment (6.2)', () => {
  it('collapses the build sections behind their own details with the digest line, the band outside', async () => {
    const store = { id: signal('c1'), isGm: () => false, canEdit: () => false };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CampaignStore, useValue: store },
        { provide: LayoutService, useValue: { phone: signal(true) } },
      ],
    });
    const fixture = TestBed.createComponent(CharacterSheet);
    fixture.componentRef.setInput('page', page());
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: SHEET, drift: false });
    await settle();
    fixture.detectChanges();
    const details = fixture.nativeElement.querySelector('details')!;
    expect(details.open).toBe(false);
    const summary = details.querySelector('summary')!;
    expect(summary.textContent).toContain('Character sheet');
    expect(summary.textContent).toContain('HP 24/31 · AC 16 · Level 1');
    // The tracking band sits outside the details, visible without opening them
    expect(details.querySelector('cn-tracking-band')).toBeNull();
    expect(fixture.nativeElement.querySelector('cn-tracking-band')).not.toBeNull();
  });
});

describe('CharacterSheet live updates (page-updated)', () => {
  it('refetches the sheet on a pointer for this page and announces the diff only', async () => {
    const live = { pageUpdated: signal<{ pageId: string; seq: number } | null>(null) };
    const { fixture, el, http } = mount(true, true, live);
    await flushReady(http);
    await settle();
    fixture.detectChanges();
    // A peer's committed tracking write: the pointer names this page
    live.pageUpdated.set({ pageId: 'p1', seq: 1 });
    await settle();
    fixture.detectChanges();
    const req = http.expectOne('/api/campaigns/c1/pages/p1/sheet');
    expect(req.request.method).toBe('GET');
    req.flush({ sheet: { ...SHEET, deathSaves: { successes: 1, failures: 3 }, revision: 4 }, drift: false });
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('3 of 3');
    expect(el.querySelector('[aria-live=polite]')!.textContent).toContain('Wren: 1 success, 3 failures.');
    // A pointer for another page is not this sheet's business: no refetch
    live.pageUpdated.set({ pageId: 'p9', seq: 2 });
    await settle();
    http.expectNone('/api/campaigns/c1/pages/p1/sheet');
  });

  it('announces a build change as one honest line, never the whole sheet', async () => {
    const live = { pageUpdated: signal<{ pageId: string; seq: number } | null>(null) };
    const { fixture, el, http } = mount(true, true, live);
    await flushReady(http);
    await settle();
    fixture.detectChanges();
    live.pageUpdated.set({ pageId: 'p1', seq: 1 });
    await settle();
    fixture.detectChanges();
    http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({
      sheet: { ...SHEET, revision: 4, derived: { ...(SHEET.derived as object), level: 2 } },
      drift: false,
    });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[aria-live=polite]')!.textContent).toContain("Wren's sheet was updated.");
  });
});

describe('CharacterSheet re-prepare (1.6.3, C8.4, D41)', () => {
  /** A restLong prepared caster: the derived classes carry the counts and the change timing (the current snapshot shape). */
  const CASTER: SheetDto = {
    ...SHEET,
    derived: {
      ...(SHEET.derived as object),
      spellcasting: {
        classes: [{ classUid: 'class:wizard|phb', ability: 'int', saveDC: '13', attackBonus: '+5', prepared: 4, preparedChange: 'restLong', knownFixed: 6, cantrips: 3 }],
      },
    },
  };
  const LOCKED: SheetDto = {
    ...CASTER,
    derived: {
      ...(CASTER.derived as object),
      spellcasting: { classes: [{ classUid: 'class:bard|phb', ability: 'cha', prepared: 4, preparedChange: 'level' }] },
    },
  };
  const MIXED: SheetDto = {
    ...CASTER,
    derived: {
      ...(CASTER.derived as object),
      spellcasting: {
        classes: [
          { classUid: 'class:wizard|phb', ability: 'int', prepared: 4, preparedChange: 'restLong' },
          { classUid: 'class:bard|phb', ability: 'cha', prepared: 2, preparedChange: 'level' },
        ],
      },
    },
  };
  const CLASS_SPELLS = {
    ...OPTIONS,
    classSpells: [
      { uid: 'spell:magic missile|phb', name: 'A Test Missile', level: 1 },
      { uid: 'spell:shield|phb', name: 'A Test Shield', level: 1 },
    ],
  };

  const reprepareButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Re-prepare'));
  /** The lazy classSpells request (the query rides the URL string, so match urlWithParams exactly). */
  const classSpellsReq = (http: HttpTestingController, classUid: string) =>
    http.expectOne(`/api/campaigns/c1/options?classUid=${encodeURIComponent(classUid)}`);

  it('shows the button and the re-preparable marker for an editor of a restLong caster, and none for a viewer', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http, false, CASTER);
    await settle();
    fixture.detectChanges();
    expect(reprepareButton(el)).toBeDefined();
    expect(el.textContent).toContain('Prepared spells re-prepare on a long rest.');
    TestBed.resetTestingModule();
    const viewer = mount(false, false);
    await flushReady(viewer.http, false, CASTER);
    await settle();
    viewer.fixture.detectChanges();
    expect(reprepareButton(viewer.el)).toBeUndefined();
  });

  it('shows the level-locked marker and no button for a caster that changes only at level-up', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http, false, LOCKED);
    await settle();
    fixture.detectChanges();
    expect(reprepareButton(el)).toBeUndefined();
    expect(el.textContent).toContain('Prepared spells change only at level-up.');
  });

  it('attributes the timing markers per class and edits only the editable class (D41)', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http, false, MIXED);
    await settle();
    fixture.detectChanges();
    // D38's mixed-timing compromise retires: each class's own timing, class-named in a multiclass build
    expect(el.textContent).not.toContain('Mixed timing');
    expect(el.textContent).toContain('Wizard: Prepared spells re-prepare on a long rest.');
    expect(el.textContent).toContain('class:bard|phb: Prepared spells change only at level-up.');
    reprepareButton(el)!.click();
    await settle();
    fixture.detectChanges();
    // Only the restLong wizard is editable: its own list is fetched, the level-locked bard's never is
    classSpellsReq(http, 'class:wizard|phb').flush(CLASS_SPELLS);
    http.expectNone(`/api/campaigns/c1/options?classUid=${encodeURIComponent('class:bard|phb')}`);
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[role=note]')).toBeNull();
    const lists = [...el.querySelectorAll('cn-spell-pick-list')];
    expect(lists.length).toBe(1);
    // Multiclass build: the one editable list is class-named for attribution
    expect(lists[0]!.textContent).toContain('Wizard prepared spells — pick 4');
  });

  it('re-prepares through the shared pick-list and saves the per-class list (D41)', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http, false, CASTER);
    await settle();
    fixture.detectChanges();
    reprepareButton(el)!.click();
    await settle();
    fixture.detectChanges();
    // The offering arrives lazily (no request until the editor opens)
    classSpellsReq(http, 'class:wizard|phb').flush(CLASS_SPELLS);
    await settle();
    fixture.detectChanges();
    const pickList = el.querySelector('cn-spell-pick-list')!;
    expect(pickList.textContent).toContain('Prepared spells — pick 4');
    expect(pickList.textContent).toContain('1 of 4 picked'); // the stored flat list: the single caster inherits it
    // Pick one more (the first unchecked box), then save
    const boxes = [...pickList.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    boxes.find((b) => !b.checked)!.click();
    await settle();
    fixture.detectChanges();
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Save prepared list'))!.click();
    await settle();
    // 1.6.3 (D41/D48): the standalone re-prepare route carries the class's wholesale list; the server
    // materialises the legacy flat list and merges per key, so the rest of the build rides untouched
    const req = http.expectOne('/api/campaigns/c1/pages/p1/reprepare');
    expect(req.request.method).toBe('POST');
    const body = req.request.body as { revision: number; preparedByClass: Record<string, string[]> };
    expect(body.revision).toBe(3);
    expect(body.preparedByClass).toEqual({ 'class:wizard|phb': ['spell:magic missile|phb', 'spell:shield|phb'] });
    req.flush({ sheet: { ...CASTER, revision: 4 } });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('cn-spell-pick-list')).toBeNull(); // the editor closed
    expect(el.querySelector('[aria-live=polite]')!.textContent).toContain('Prepared spells updated.');
    // Focus returns to the re-created opener button (@if destroyed the original), never to body
    const opener = el.querySelector<HTMLButtonElement>('#cn-reprepare-open');
    expect(opener).not.toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('adopts the current sheet on a stale 409 without a second request', async () => {
    const { fixture, el, http } = mount(true, true);
    await flushReady(http, false, CASTER);
    await settle();
    fixture.detectChanges();
    reprepareButton(el)!.click();
    await settle();
    fixture.detectChanges();
    classSpellsReq(http, 'class:wizard|phb').flush(CLASS_SPELLS);
    await settle();
    fixture.detectChanges();
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Save prepared list'))!.click();
    await settle();
    http.expectOne('/api/campaigns/c1/pages/p1/reprepare').flush(
      { error: 'This character was changed by someone else', details: { current: { ...CASTER, revision: 9 } } },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Changed underneath');
    http.expectNone('/api/campaigns/c1/pages/p1/reprepare'); // the 409 body carried the fresh sheet; no refetch
  });
});
