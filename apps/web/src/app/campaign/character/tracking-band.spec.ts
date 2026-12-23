import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LayoutService } from '../../core/layout.service';
import { TrackingBand } from './tracking-band';
import type { SheetDto } from './sheet-view';

const sheet = (over: Record<string, unknown> = {}): SheetDto =>
  ({
    pageId: 'p1',
    revision: 3,
    ruleset: '2014',
    sheetVersion: 1,
    build: {},
    derived: {},
    levelUpLog: [],
    deathSaves: { successes: 1, failures: 2 },
    conditions: [{ uid: 'condition:poisoned|phb' }],
    exhaustion: 2,
    concentration: 'a test spell',
    ...over,
  }) as SheetDto;

const CONDITIONS = [
  { uid: 'condition:blinded|phb', name: 'Blinded', source: 'phb', edition: 'classic' },
  { uid: 'condition:poisoned|phb', name: 'Poisoned', source: 'phb', edition: 'classic' },
];

function mount(canEdit = true, value = sheet(), phone = false) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      // The phone treatment keys off LayoutService.phone; the test DOM has no matchMedia, so mock the signal
      ...(phone ? [{ provide: LayoutService, useValue: { phone: signal(true), compact: signal(false), drawerOpen: signal(false) } }] : []),
    ],
  });
  const fixture = TestBed.createComponent(TrackingBand);
  fixture.componentRef.setInput('campaignId', 'c1');
  fixture.componentRef.setInput('sheet', value);
  fixture.componentRef.setInput('canEdit', canEdit);
  fixture.componentRef.setInput('name', 'Wren');
  fixture.componentRef.setInput('conditions', CONDITIONS);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, http: TestBed.inject(HttpTestingController) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('TrackingBand anatomy (tracker 4.1)', () => {
  it('renders aria-hidden pips, the visible "2 of 3" words and 44px stepper buttons', () => {
    const { el } = mount();
    const pips = [...el.querySelectorAll('.cn-trk-pip')];
    expect(pips.length).toBeGreaterThan(0);
    expect(pips.every((p) => p.closest('[aria-hidden="true"]') !== null)).toBe(true);
    expect(el.textContent).toContain('1 of 3');
    expect(el.textContent).toContain('2 of 3');
    const steppers = [...el.querySelectorAll('button.cn-btn')];
    expect(steppers.length).toBeGreaterThan(4);
    // The steppers are the cn-btn targets (44 px on touch); the pips are not targets
    expect(pips.every((p) => !(p instanceof HTMLButtonElement))).toBe(true);
  });

  it('shows the exhaustion level against the ruleset cap', () => {
    const { el } = mount();
    expect(el.textContent).toContain('2 of 6');
  });

  it('shows the reason line and disables every control for a viewer', () => {
    const { el } = mount(false);
    expect(el.textContent).toContain('Only the owner or the GM may change this during play');
    const controls = [...el.querySelectorAll('button, input')];
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((c) => (c as HTMLButtonElement).disabled)).toBe(true);
    TestBed.inject(HttpTestingController).verify();
  });
});

describe('TrackingBand edits (no optimism; the server answer re-renders)', () => {
  it('sends a death-save tick with the current revision and announces the diff', async () => {
    const { fixture, el, http } = mount();
    el.querySelector<HTMLButtonElement>('[aria-label="Add a death-save failure to Wren"]')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    expect(req.request.body).toEqual({ revision: 3, tracking: { deathSaves: { successes: 1, failures: 3 } } });
    const saved: { sheet: SheetDto; sentence: string }[] = [];
    fixture.componentInstance.saved.subscribe((e) => saved.push(e));
    const answer = sheet({ deathSaves: { successes: 1, failures: 3 }, revision: 4 });
    req.flush({ sheet: answer });
    await settle();
    fixture.componentRef.setInput('sheet', answer); // the parent adopts the answer; the band re-renders from it
    fixture.detectChanges();
    expect(saved[0]!.sentence).toBe('Wren: 1 success, 3 failures.');
    expect(el.textContent).toContain('3 of 3');
  });

  it('announces a no-op at the end of a range and writes nothing', async () => {
    const { fixture, el, http } = mount(true, sheet({ deathSaves: { successes: 3, failures: 0 } }));
    const announced: string[] = [];
    fixture.componentInstance.announce.subscribe((e) => announced.push(e));
    el.querySelector<HTMLButtonElement>('[aria-label="Add a death-save success to Wren"]')!.click();
    await settle();
    expect(announced).toEqual(['Wren already has 3 successes.']);
    http.verify();
  });

  it('adds a condition through the picker and returns focus to the add button, never body', async () => {
    const { fixture, el, http } = mount();
    el.querySelector<HTMLButtonElement>('[aria-label="Remove condition Poisoned from Wren"]')!.focus();
    el.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click(); // "+ Condition"
    await settle();
    fixture.detectChanges();
    const select = el.querySelector<HTMLSelectElement>('select')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Blinded']); // only unused conditions
    select.value = 'condition:blinded|phb';
    el.querySelector<HTMLInputElement>('[aria-label="Note for the condition of Wren"]')!.value = 'until dawn';
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    expect(req.request.body).toMatchObject({
      tracking: { conditions: [{ uid: 'condition:poisoned|phb' }, { uid: 'condition:blinded|phb', note: 'until dawn' }] },
    });
    const added = sheet({ conditions: [{ uid: 'condition:poisoned|phb' }, { uid: 'condition:blinded|phb', note: 'until dawn' }], revision: 4 });
    req.flush({ sheet: added });
    await settle();
    await settle();
    fixture.componentRef.setInput('sheet', added);
    fixture.detectChanges();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain('+ Condition');
  });

  it('moves focus to the surviving add button when a condition chip is removed', async () => {
    const { fixture, el, http } = mount();
    el.querySelector<HTMLButtonElement>('[aria-label="Remove condition Poisoned from Wren"]')!.click();
    http
      .expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' })
      .flush({ sheet: sheet({ conditions: [], revision: 4 }) });
    await settle();
    await settle();
    fixture.componentRef.setInput('sheet', sheet({ conditions: [], revision: 4 }));
    fixture.detectChanges();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain('+ Condition');
  });

  it('hands the fresh sheet up on a 409 and never replays the write', async () => {
    const { fixture, el, http } = mount();
    el.querySelector<HTMLButtonElement>('[aria-label="Add a death-save failure to Wren"]')!.focus();
    el.querySelector<HTMLButtonElement>('[aria-label="Add a death-save failure to Wren"]')!.click();
    fixture.detectChanges();
    const stale: (SheetDto | null)[] = [];
    fixture.componentInstance.stale.subscribe((e) => stale.push(e));
    http
      .expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' })
      .flush({ error: 'stale', details: { current: sheet({ deathSaves: { successes: 3, failures: 0 }, revision: 9 }) } }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect((stale[0] as SheetDto).revision).toBe(9);
    // The band's parent adopts the fresh sheet; the next write carries the fresh revision (the old one is never replayed)
    fixture.componentRef.setInput('sheet', stale[0]!);
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[aria-label="Add a death-save failure to Wren"]')!.click();
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    expect(req.request.body).toMatchObject({ revision: 9 });
    req.flush({ sheet: sheet({ revision: 10 }) });
    await settle();
  });

  it('keeps the old value and reports a failed write', async () => {
    const { fixture, el, http } = mount();
    const failed: string[] = [];
    fixture.componentInstance.failed.subscribe((e) => failed.push(e));
    el.querySelector<HTMLButtonElement>('[aria-label="Add a death-save failure to Wren"]')!.click();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' }).flush('', { status: 503, statusText: 'Unavailable' });
    await settle();
    fixture.detectChanges();
    expect(failed.length).toBe(1);
    expect(el.textContent).toContain('2 of 3');
  });
});

describe('TrackingBand rest group (C3.4)', () => {
  const REST = {
    slots: { max: [2], spent: [0] },
    pact: null,
    hitDice: [{ classUid: 'class:bladeslinger|tst', name: 'Bladeslinger', faces: 10, max: 1, spent: 0 }],
    resources: [{ classUid: 'class:bladeslinger|tst', className: 'Bladeslinger', key: 'rage', label: 'Rage', max: 2, spent: 0, short: 'none' }],
  };
  const withRest = (over: Record<string, unknown> = {}) => sheet({ rest: REST, ...over });

  it('renders the rest buttons and one stepper per tracked pool', () => {
    const { el } = mount(true, withRest());
    expect(el.textContent).toContain('Short rest');
    expect(el.textContent).toContain('Long rest');
    expect(el.textContent).toContain('0/2'); // the slot stepper and the rage stepper
    expect(el.textContent).toContain('0/1'); // the hit-die stepper
    expect(el.querySelector('[aria-label="Spend one more 1st-level slot of Wren"]')).not.toBeNull();
    expect(el.querySelector('[aria-label="Spend one more use of Rage for Wren"]')).not.toBeNull();
    expect(el.querySelector('[title*="returns on a long rest only"]')).not.toBeNull();
  });

  it('renders no rest group when the sheet predates the field', () => {
    const { el } = mount(true, sheet());
    expect(el.textContent).not.toContain('Short rest');
  });

  it('disables every rest control for a viewer', () => {
    const { el } = mount(false, withRest());
    const controls = [...el.querySelectorAll('button')].filter((b) => /rest|slot|Rage|hit die/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((c) => (c as HTMLButtonElement).disabled)).toBe(true);
  });

  it('sends a slot spend through the sheet update and announces the diff', async () => {
    const { fixture, el, http } = mount(true, withRest());
    el.querySelector<HTMLButtonElement>('[aria-label="Spend one more 1st-level slot of Wren"]')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    expect(req.request.body).toEqual({ revision: 3, rest: { slots: [1] } });
    const saved: { sheet: SheetDto; sentence: string }[] = [];
    fixture.componentInstance.saved.subscribe((e) => saved.push(e));
    const answer = withRest({ rest: { ...REST, slots: { max: [2], spent: [1] } }, revision: 4 });
    req.flush({ sheet: answer });
    await settle();
    fixture.componentRef.setInput('sheet', answer);
    fixture.detectChanges();
    expect(saved[0]!.sentence).toBe('Wren: 1st-level slots 1 of 2 spent.');
    expect(el.textContent).toContain('1/2');
  });

  it('sends a resource spend as the whole pool, keeping the other entries', async () => {
    const two = {
      ...REST,
      resources: [
        { ...REST.resources[0]! },
        { classUid: 'class:bladeslinger|tst', className: 'Bladeslinger', key: 'ki', label: 'Ki Points', max: 3, spent: 2, short: 'all' },
      ],
    };
    const { fixture, el, http } = mount(true, withRest({ rest: two }));
    el.querySelector<HTMLButtonElement>('[aria-label="Spend one more use of Rage for Wren"]')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    expect(req.request.body).toEqual({
      revision: 3,
      rest: {
        resources: [
          { classUid: 'class:bladeslinger|tst', key: 'rage', spent: 1 },
          { classUid: 'class:bladeslinger|tst', key: 'ki', spent: 2 },
        ],
      },
    });
    req.flush({ sheet: withRest({ rest: two, revision: 4 }) });
    await settle();
  });

  it('takes a short rest through POST .../rest and names the rest in the sentence', async () => {
    const spent = withRest({ rest: { ...REST, slots: { max: [2], spent: [1] } } });
    const { fixture, el, http } = mount(true, spent);
    const saved: { sheet: SheetDto; sentence: string }[] = [];
    fixture.componentInstance.saved.subscribe((e) => saved.push(e));
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Short rest')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req.request.body).toEqual({ type: 'short', revision: 3 });
    // A 2014 short rest recovers no non-pact slots: the diff is empty and the sentence names the rest alone
    req.flush({ sheet: withRest({ rest: { ...REST, slots: { max: [2], spent: [1] } }, revision: 4 }) });
    await settle();
    expect(saved[0]!.sentence).toBe('Wren took a short rest.');
  });

  it('announces what a long rest recovered', async () => {
    const spent = withRest({ rest: { ...REST, slots: { max: [2], spent: [1] }, resources: [{ ...REST.resources[0]!, spent: 2 }] } });
    const { fixture, el, http } = mount(true, spent);
    const saved: { sheet: SheetDto; sentence: string }[] = [];
    fixture.componentInstance.saved.subscribe((e) => saved.push(e));
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' }).flush({ sheet: withRest({ revision: 4 }) });
    await settle();
    expect(saved[0]!.sentence).toBe('Wren took a long rest. Wren: 1st-level slots 0 of 2 spent. Wren: Rage 0 of 2 spent.');
  });

  it('announces a no-op at the end of a range and writes nothing', async () => {
    const full = withRest({ rest: { ...REST, slots: { max: [2], spent: [2] } } });
    const { fixture, el, http } = mount(true, full);
    const announced: string[] = [];
    fixture.componentInstance.announce.subscribe((e) => announced.push(e));
    el.querySelector<HTMLButtonElement>('[aria-label="Spend one more 1st-level slot of Wren"]')!.click();
    await settle();
    expect(announced).toEqual(['Wren has all 1st-level slots spent.']);
    http.verify();
  });

  it('hands the fresh sheet up on a 409 and never replays the rest', async () => {
    const { fixture, el, http } = mount(true, withRest());
    const stale: (SheetDto | null)[] = [];
    fixture.componentInstance.stale.subscribe((e) => stale.push(e));
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Short rest')!.click();
    fixture.detectChanges();
    http
      .expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' })
      .flush({ error: 'stale', details: { current: withRest({ revision: 9 }) } }, { status: 409, statusText: 'Conflict' });
    await settle();
    expect((stale[0] as SheetDto).revision).toBe(9);
    http.verify();
  });
});

describe('TrackingBand rest disclosure (1.5.3, D29–D31)', () => {
  const REST = {
    slots: { max: [2], spent: [0] },
    pact: null,
    hitDice: [{ classUid: 'class:bladeslinger|tst', name: 'Bladeslinger', faces: 10, max: 1, spent: 0 }],
    resources: [{ classUid: 'class:bladeslinger|tst', className: 'Bladeslinger', key: 'rage', label: 'Rage', max: 2, spent: 0, short: 'none' }],
  };
  const withRest = (over: Record<string, unknown> = {}) => sheet({ rest: REST, ...over });
  const openDisclosure = (fixture: ReturnType<typeof TestBed.createComponent<TrackingBand>>, el: HTMLElement) => {
    const details = el.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
  };

  it('renders no disclosure wrapper on desktop — the rest rows sit directly in the band', () => {
    const { el } = mount(true, withRest());
    expect(el.querySelector('details')).toBeNull();
    expect(el.querySelector('summary')).toBeNull();
    expect(el.textContent).toContain('Short rest');
    expect(el.querySelector('[aria-label="Rest of Wren"]')).not.toBeNull();
  });

  it('on phone renders the rest group inside a collapsed details with the summary and its digest', () => {
    const { el } = mount(true, withRest(), true);
    const details = el.querySelector('details')!;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false); // default collapsed on every load (D31: no stored preference)
    const summary = details.querySelector('summary')!;
    expect(summary.textContent).toContain('Rest and resources');
    expect(summary.textContent).toContain('1 slot level · 1 hit-die pool · 1 resource');
    // the combat rows stay outside the disclosure, always visible
    expect(el.querySelector('[aria-label="Death saves of Wren"]')!.closest('details')).toBeNull();
    expect(el.querySelector('[aria-label="Conditions of Wren"]')!.closest('details')).toBeNull();
    expect(details.querySelector('[aria-label="Rest of Wren"]')).not.toBeNull();
    expect(details.querySelector('[aria-label="Spell slots of Wren"]')).not.toBeNull();
  });

  it('the digest pluralizes and lists pact magic', () => {
    const rest = {
      slots: { max: [2, 3], spent: [0, 0] },
      pact: { max: 2, slotLevel: 1, spent: 0 },
      hitDice: [REST.hitDice[0]!, { classUid: 'class:warlock|tst', name: 'Warlock', faces: 8, max: 2, spent: 0 }],
      resources: [REST.resources[0]!, { ...REST.resources[0]!, key: 'ki', label: 'Ki Points' }],
    };
    const { el } = mount(true, withRest({ rest }), true);
    expect(el.querySelector('summary')!.textContent).toContain('2 slot levels · pact · 2 hit-die pools · 2 resources');
  });

  it('mirrors the native toggle into the open signal', () => {
    const { fixture, el } = mount(true, withRest(), true);
    openDisclosure(fixture, el);
    expect((fixture.componentInstance as unknown as { restOpen: () => boolean }).restOpen()).toBe(true);
    expect(el.querySelector('details')!.open).toBe(true);
  });

  it('ignores the toggle on desktop — no disclosure is rendered there', () => {
    const { fixture, el } = mount(true, withRest(), false);
    expect(el.querySelector('details')).toBeNull();
    const band = fixture.componentInstance as unknown as { onRestToggle: (open: boolean) => void; restOpen: () => boolean };
    band.onRestToggle(true);
    expect(band.restOpen()).toBe(false);
  });

  it('a write through a disclosed control keeps the disclosure open across the re-render', async () => {
    const { fixture, el, http } = mount(true, withRest(), true);
    openDisclosure(fixture, el);
    el.querySelector<HTMLButtonElement>('[aria-label="Spend one more 1st-level slot of Wren"]')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    const answer = withRest({ rest: { ...REST, slots: { max: [2], spent: [1] } }, revision: 4 });
    req.flush({ sheet: answer });
    await settle();
    fixture.componentRef.setInput('sheet', answer); // the parent adopts the answer; the band re-renders
    fixture.detectChanges();
    expect(el.querySelector('details')!.open).toBe(true);
    expect(el.textContent).toContain('1/2');
  });

  it('the never-body guard moves focus to the summary when an interacted disclosure re-renders over body', async () => {
    const { fixture, el } = mount(true, withRest(), true);
    (document.activeElement as HTMLElement | null)?.blur?.();
    expect(document.activeElement).toBe(document.body);
    // the user reached the disclosure (the template's focusin binding arms the guard)
    (fixture.componentInstance as unknown as { restFocusInside: boolean }).restFocusInside = true;
    fixture.componentRef.setInput('sheet', withRest({ revision: 4 })); // a fresh sheet re-renders the band
    fixture.detectChanges();
    await settle(); // the queueMicrotask
    expect(document.activeElement).toBe(el.querySelector('summary'));
  });

  it('the guard does not steal focus when the user never touched the disclosure', async () => {
    const { fixture } = mount(true, withRest(), true);
    (document.activeElement as HTMLElement | null)?.blur?.();
    fixture.componentRef.setInput('sheet', withRest({ revision: 4 }));
    fixture.detectChanges();
    await settle();
    expect(document.activeElement).toBe(document.body);
  });
});

describe('TrackingBand long-rest re-prepare (1.6.3, C8.4, D41)', () => {
  const PREPARED = ['spell:a|phb', 'spell:b|phb', 'spell:c|phb', 'spell:d|phb'];
  const CLASS_SPELLS = [
    { uid: 'spell:a|phb', name: 'Alpha', level: 1 },
    { uid: 'spell:b|phb', name: 'Beta', level: 1 },
    { uid: 'spell:c|phb', name: 'Gamma', level: 1 },
    { uid: 'spell:d|phb', name: 'Delta', level: 1 },
    { uid: 'spell:e|phb', name: 'Epsilon', level: 1 },
  ];
  const REST = { slots: { max: [2], spent: [1] }, pact: null, hitDice: [], resources: [] };
  const castingRow = (preparedChange: 'restLong' | 'level', classUid = 'class:cleric|phb') => ({
    classUid,
    ability: 'wis',
    saveDC: 13,
    attackBonus: 5,
    prepared: 4,
    preparedChange,
    known: null,
    knownFixed: null,
    cantrips: 3,
  });
  const casterSheet = (rows: unknown[] = [castingRow('restLong')]) =>
    sheet({
      build: { spells: { prepared: [...PREPARED], cantrips: ['spell:f|phb'] } },
      derived: { spellcasting: rows, slots: [2] },
      rest: REST,
    });
  const offerButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest + re-prepare') ?? null;
  const region = (el: HTMLElement) => el.querySelector<HTMLElement>('[role="group"][aria-label^="Re-prepare with the long rest"]');
  const openSection = async (fixture: ReturnType<typeof TestBed.createComponent<TrackingBand>>, el: HTMLElement, http: HttpTestingController) => {
    offerButton(el)!.click();
    fixture.detectChanges();
    const optReq = http.expectOne((req) => req.url.includes('/options?classUid='));
    expect(decodeURIComponent(optReq.request.url)).toContain('classUid=class:cleric|phb');
    optReq.flush({ classSpells: CLASS_SPELLS });
    await settle();
    fixture.detectChanges();
  };

  it('offers the combined flow to an editor whose gate passes', () => {
    const { el } = mount(true, casterSheet());
    expect(offerButton(el)).not.toBeNull();
  });

  it('withholds the offer from a viewer, a level-locked caster and a non-caster', () => {
    expect(offerButton(mount(false, casterSheet()).el)).toBeNull(); // viewer
    TestBed.resetTestingModule();
    expect(offerButton(mount(true, casterSheet([castingRow('level')])).el)).toBeNull(); // level-locked
    TestBed.resetTestingModule();
    expect(offerButton(mount(true, sheet({ rest: REST })).el)).toBeNull(); // no casting rows
  });

  it('the plain long rest never opens the section and posts exactly today\'s body', async () => {
    const { fixture, el, http } = mount(true, casterSheet());
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req.request.body).toEqual({ type: 'long', revision: 3 });
    req.flush({ sheet: casterSheet() });
    await settle();
    fixture.detectChanges();
    expect(region(el)).toBeNull(); // no section opened
    http.verify(); // no options request either — the offer was never touched
  });

  it('opens the section with the stored list as the draft, fetching the class list lazily', async () => {
    const { fixture, el, http } = mount(true, casterSheet());
    http.expectNone((req) => req.url.includes('/options')); // lazy: nothing before the offer is clicked
    await openSection(fixture, el, http);
    const section = region(el)!;
    expect(section).not.toBeNull();
    const pickList = section.querySelector('cn-spell-pick-list')!;
    expect(pickList.textContent).toContain('Prepared spells — pick 4');
    expect(pickList.textContent).toContain('4 of 4 picked'); // the stored list fills the count
    expect(pickList.querySelectorAll('input[type=checkbox]').length).toBe(5);
    // Focus moved into the opened section, never left on the removed offer button
    expect(document.activeElement?.id).toContain('-reprepare');
  });

  it('fetches only the editable class list and labels it per class (D41)', async () => {
    const { fixture, el, http } = mount(true, casterSheet([castingRow('restLong'), castingRow('level', 'class:bard|xphb')]));
    offerButton(el)!.click();
    fixture.detectChanges();
    // 1.6.3 (D41): only the restLong cleric is editable — the level-locked bard's list is never fetched
    const reqs = http.match((req) => req.url.includes('/options?classUid='));
    expect(reqs.length).toBe(1);
    expect(decodeURIComponent(reqs[0]!.request.url)).toContain('classUid=class:cleric|phb');
    reqs[0]!.flush({ classSpells: CLASS_SPELLS });
    await settle();
    fixture.detectChanges();
    expect(region(el)!.querySelector('[role="note"]')).toBeNull(); // D38's mixed-timing note retires
    const lists = [...region(el)!.querySelectorAll('cn-spell-pick-list')];
    expect(lists.length).toBe(1);
    // Multiclass build: the one editable list is class-named for attribution (no classes input -> raw uid)
    expect(lists[0]!.textContent).toContain('class:cleric|phb prepared spells — pick 4');
  });

  it('submits one POST with the changed class list when the draft changed (D41)', async () => {
    const { fixture, el, http } = mount(true, casterSheet());
    const saved: { sheet: SheetDto; sentence: string }[] = [];
    fixture.componentInstance.saved.subscribe((e) => saved.push(e));
    await openSection(fixture, el, http);
    // Uncheck Beta (the second box): the draft loses one uid
    const boxes = [...region(el)!.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    boxes[1]!.click();
    fixture.detectChanges();
    expect(region(el)!.querySelector('cn-spell-pick-list')!.textContent).toContain('3 of 4 picked');
    [...region(el)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    // 1.6.3 (D41): the changed class's wholesale list rides the per-class key, never the legacy flat key
    expect(req.request.body).toEqual({
      type: 'long',
      revision: 3,
      preparedByClass: { 'class:cleric|phb': ['spell:a|phb', 'spell:c|phb', 'spell:d|phb'] },
    });
    req.flush({ sheet: casterSheet() });
    await settle();
    fixture.detectChanges();
    expect(saved[0]!.sentence).toContain('Wren took a long rest and re-prepared.');
    expect(region(el)).toBeNull(); // the section closed on success
    // Focus returned to the re-created offer button, never to body
    expect(document.activeElement?.id).toContain('-reprepare-open');
  });

  it('submits exactly today\'s body when the draft is unchanged', async () => {
    const { fixture, el, http } = mount(true, casterSheet());
    await openSection(fixture, el, http);
    [...region(el)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req.request.body).toEqual({ type: 'long', revision: 3 }); // no prepared key
    req.flush({ sheet: casterSheet() });
    await settle();
  });

  it('keeps the section open on a stale 409 and never replays the write', async () => {
    const { fixture, el, http } = mount(true, casterSheet());
    const stale: (SheetDto | null)[] = [];
    fixture.componentInstance.stale.subscribe((e) => stale.push(e));
    await openSection(fixture, el, http);
    const boxes = [...region(el)!.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    boxes[1]!.click();
    fixture.detectChanges();
    [...region(el)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    http
      .expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' })
      .flush({ error: 'stale', details: { current: casterSheet() } }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect((stale[0] as SheetDto).revision).toBe(3);
    expect(region(el)).not.toBeNull(); // the section stays open with the draft — the write is never replayed
    http.verify();
  });
});

describe('TrackingBand long-rest cantrip swap (1.6.3, C8.5, D45 — review-round coverage)', () => {
  const STORED = ['spell:gust|tst', 'spell:spark|tst'];
  const CLASS_SPELLS = [
    { uid: 'spell:gust|tst', name: 'Gust', level: 0 },
    { uid: 'spell:spark|tst', name: 'Spark', level: 0 },
    { uid: 'spell:mist|tst', name: 'Mist Veil', level: 0 },
    { uid: 'spell:bolt|tst', name: 'Bolt', level: 1 }, // the level-0 filter keeps this out of the grid
  ];
  const REST = { slots: { max: [2], spent: [1] }, pact: null, hitDice: [], resources: [] };
  const swapRow = (over: Record<string, unknown> = {}) => ({
    classUid: 'class:longform|tst',
    ability: 'int',
    saveDC: 13,
    attackBonus: 5,
    prepared: 4,
    preparedChange: 'restLong',
    preparedUids: [],
    known: null,
    knownFixed: null,
    cantrips: 2,
    cantripSwap: { trigger: 'longRest', featureName: 'Cantrip Formulas', featureLevel: 3 },
    ...over,
  });
  const swapSheet = (rows: unknown[] = [swapRow()], level = 3) =>
    sheet({
      build: { classes: [{ classUid: 'class:longform|tst', level }], spells: { cantrips: [...STORED] } },
      derived: { spellcasting: rows, slots: [2] },
      rest: REST,
    });
  const offerButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest + replace a cantrip') ?? null;
  const region = (el: HTMLElement) => el.querySelector<HTMLElement>('[role="group"][aria-label^="Replace a cantrip with the long rest"]');
  const openSection = async (fixture: ReturnType<typeof TestBed.createComponent<TrackingBand>>, el: HTMLElement, http: HttpTestingController) => {
    offerButton(el)!.click();
    fixture.detectChanges();
    const optReq = http.expectOne((req) => req.url.includes('/options?classUid='));
    expect(decodeURIComponent(optReq.request.url)).toContain('classUid=class:longform|tst');
    optReq.flush({ classSpells: CLASS_SPELLS });
    await settle();
    fixture.detectChanges();
  };

  it('offers the combined flow to an editor whose row carries the long-rest marker at a sufficient level', () => {
    const { el } = mount(true, swapSheet());
    expect(offerButton(el)).not.toBeNull();
  });

  it('withholds the offer from a viewer, an asi-trigger row, a below-feature-level build and a non-caster', () => {
    expect(offerButton(mount(false, swapSheet()).el)).toBeNull(); // viewer
    TestBed.resetTestingModule();
    expect(offerButton(mount(true, swapSheet([swapRow({ cantripSwap: { trigger: 'asi', featureName: 'Bardic Versatility', featureLevel: 4 } })])).el)).toBeNull(); // not a long-rest trigger
    TestBed.resetTestingModule();
    expect(offerButton(mount(true, swapSheet([swapRow()], 2)).el)).toBeNull(); // level 2 below the feature's 3
    TestBed.resetTestingModule();
    expect(offerButton(mount(true, sheet({ rest: REST })).el)).toBeNull(); // no casting rows
  });

  it('opens the section with the stored cantrips as the draft, fetching the class list lazily', async () => {
    const { fixture, el, http } = mount(true, swapSheet());
    http.expectNone((req) => req.url.includes('/options')); // lazy: nothing before the offer is clicked
    await openSection(fixture, el, http);
    const section = region(el)!;
    expect(section).not.toBeNull();
    expect(section.textContent).toContain('Cantrip Formulas');
    const pickList = section.querySelector('cn-spell-pick-list')!;
    expect(pickList.textContent).toContain('Cantrips — pick 2');
    expect(pickList.textContent).toContain('2 of 2 picked'); // the stored list fills the count
    expect(pickList.querySelectorAll('input[type=checkbox]').length).toBe(3); // the level-1 Bolt is filtered out
    // Focus moved into the opened section, never left on the removed offer button
    expect(document.activeElement?.id).toContain('-cantrip-swap');
  });

  it('submits exactly today\'s body when the draft is unchanged', async () => {
    const { fixture, el, http } = mount(true, swapSheet());
    await openSection(fixture, el, http);
    [...region(el)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req.request.body).toEqual({ type: 'long', revision: 3 }); // no cantrips key
    req.flush({ sheet: swapSheet() });
    await settle();
  });

  it('submits the wholesale cantrips list when the draft changed and returns focus to the offer', async () => {
    const { fixture, el, http } = mount(true, swapSheet());
    const saved: { sheet: SheetDto; sentence: string }[] = [];
    fixture.componentInstance.saved.subscribe((e) => saved.push(e));
    await openSection(fixture, el, http);
    // Uncheck Gust (the first box): the draft loses one uid
    const boxes = [...region(el)!.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    boxes[0]!.click();
    fixture.detectChanges();
    expect(region(el)!.querySelector('cn-spell-pick-list')!.textContent).toContain('1 of 2 picked');
    [...region(el)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Long rest')!.click();
    fixture.detectChanges();
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req.request.body).toEqual({ type: 'long', revision: 3, cantrips: ['spell:spark|tst'] });
    req.flush({ sheet: swapSheet() });
    await settle();
    fixture.detectChanges();
    expect(saved[0]!.sentence).toContain('Wren took a long rest and replaced a cantrip.');
    expect(region(el)).toBeNull(); // the section closed on success
    // Focus returned to the re-created offer button, never to body
    expect(document.activeElement?.id).toContain('-cantrip-swap-open');
  });
});
