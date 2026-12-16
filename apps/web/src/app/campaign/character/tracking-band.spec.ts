import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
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

function mount(canEdit = true, value = sheet()) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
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
