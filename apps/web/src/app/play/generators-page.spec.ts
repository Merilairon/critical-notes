/**
 * Component tests for the generators panel (N4.3). The three reference lists arrive through
 * HttpTestingController (httpResource is eager — they load on mount); every roll and pick is seeded
 * through the GeneratorData fake — the tests assert the data mapping and the wiring, not chance.
 */
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { EntityDto, ListItemDto } from '@cn/shared';
import { vi } from 'vitest';
import { CampaignStore } from '../campaign/campaign.store';
import { ContextService } from '../core/context.service';
import { GeneratorData } from './generators/data';
import type { LootSources } from './generators/loot';
import { GeneratorsPage } from './generators';
import { PlayApi } from './play-api';

const settle = () => new Promise((r) => setTimeout(r));
async function tick(f: ComponentFixture<unknown>) {
  await settle();
  f.detectChanges();
  await settle();
  f.detectChanges();
}

const listItem = (uid: string, name: string, source: string, summary: Record<string, unknown>): ListItemDto => ({
  uid,
  name,
  source,
  page: null,
  edition: 'classic',
  badge: null,
  summary,
  hasImage: false,
  hasToken: false,
  origin: 'official',
  alsoPrintedAs: [],
});

const LOOT_LIST = [
  listItem('loottable:challenge 5-10|dmg', 'Challenge 5-10', 'DMG', { family: 'hoard', crMin: 5, crMax: 10 }),
  listItem('loottable:10 gp gemstones|dmg', '10 gp Gemstones', 'DMG', { family: 'gems', type: 10 }),
  listItem('loottable:magic item table a|dmg', 'Magic Item Table A', 'DMG', { family: 'magicItems', type: 'A' }),
];
const NAME_LIST = [listItem('nametable:dragonborn|xge', 'Dragonborn', 'XGE', { options: ['Female', 'Male'] })];
const MONSTER_LIST = [
  listItem('monster:goblin|mm', 'Goblin', 'MM', { cr: '1/4', environment: ['forest', 'grassland'] }),
  listItem('monster:wolf|mm', 'Wolf', 'MM', { cr: '1/4', environment: ['forest'] }),
  listItem('monster:anonymous|mm', 'Anonymous', 'MM', { cr: '1' }),
];

const HOARD_ENTITY = {
  uid: 'loottable:challenge 5-10|dmg',
  data: {
    name: 'Challenge 5-10',
    source: 'DMG',
    crMin: 5,
    crMax: 10,
    coins: { gp: '6d6*100' },
    table: [{ min: 1, max: 100, gems: { type: 10, amount: '2d6' } }],
  },
} as unknown as EntityDto;

const NAME_ENTITY = {
  uid: 'nametable:dragonborn|xge',
  data: {
    name: 'Dragonborn',
    source: 'XGE',
    tables: [{ option: 'Female', diceExpression: 'd100', table: [{ min: 1, max: 100, result: 'Arjhan' }] }],
  },
} as unknown as EntityDto;

/** A GeneratorData fake: the roller keys on the roll's label (unknown labels roll 1), the rng returns a fixed sequence. */
function fakeData(rolls: Record<string, number>, rngSequence: number[] = [0.99]): GeneratorData {
  let i = 0;
  const sources: LootSources = {
    gems: [{ type: 10, source: 'DMG', table: ['{@item Azurite}', '{@item Banded agate}'] }],
    artObjects: [],
    magicItems: [],
    itemsByRarity: () => [],
  };
  return {
    roller: (expr: string, label?: string) => rolls[label ?? expr] ?? 1,
    rng: () => rngSequence[Math.min(i++, rngSequence.length - 1)]!,
    fetchEntity: (uid: string) =>
      Promise.resolve(uid === HOARD_ENTITY.uid ? HOARD_ENTITY : uid === NAME_ENTITY.uid ? NAME_ENTITY : Promise.reject(new Error(`no entity ${uid}`))),
    list: () => Promise.resolve([]),
    itemsByRarity: () => Promise.resolve(new Map()),
    lootSources: () => Promise.resolve(sources),
  } as unknown as GeneratorData;
}

interface Mounted {
  fixture: ComponentFixture<GeneratorsPage>;
  http: HttpTestingController;
  el: HTMLElement;
  playApi: { createEncounter: ReturnType<typeof vi.fn> };
  router: Router;
}

async function mount(rolls: Record<string, number>, rngSequence: number[] = [0.99]): Promise<Mounted> {
  const playApi = { createEncounter: vi.fn().mockResolvedValue({ id: 'enc1' }) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: CampaignStore, useValue: { id: signal('c1') } },
      { provide: PlayApi, useValue: playApi },
      { provide: GeneratorData, useValue: fakeData(rolls, rngSequence) },
    ],
  });
  const context = TestBed.inject(ContextService);
  context.campaign.set({ id: 'c1', name: 'C', ruleset: '2014', crossEdition: false, overrides: {}, role: 'dm' });
  const fixture = TestBed.createComponent(GeneratorsPage);
  const http = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  fixture.detectChanges();
  await tick(fixture);
  // httpResource is eager: the three list requests are already in flight
  const reqs = http.match((r) => r.url.includes('/api/reference/kinds/'));
  expect(reqs.length).toBe(3);
  for (const r of reqs) flushList(r);
  await tick(fixture);
  return { fixture, http, el: fixture.nativeElement as HTMLElement, playApi, router };
}

function flushList(r: TestRequest): void {
  const kind = decodeURIComponent(r.request.url.split('/').pop()!);
  const items = kind === 'loottable' ? LOOT_LIST : kind === 'nametable' ? NAME_LIST : kind === 'monster' ? MONSTER_LIST : [];
  r.flush({ items });
}

function setInput(el: HTMLElement, label: string, value: string, fixture: ComponentFixture<unknown>): void {
  const input = el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
}

function clickButton(el: HTMLElement, text: string): void {
  const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
  expect(button, `button "${text}"`).toBeTruthy();
  button.click();
}

describe('GeneratorsPage (N4.3)', () => {
  it('rolls treasure for a CR: picks the band, resolves the hoard and renders the result', async () => {
    const m = await mount({ 'Challenge 5-10 gp': 600, 'Challenge 5-10 treasure row': 50, 'Challenge 5-10 gems': 8, 'gems 10 gp': 2 });
    setInput(m.el, 'Challenge rating', '7', m.fixture);
    clickButton(m.el, 'Roll treasure');
    await tick(m.fixture);
    const status = m.el.querySelector('[aria-label="Treasure roll result"]')!;
    expect(status.textContent).toContain('Challenge 5-10 (DMG)');
    expect(status.textContent).toContain('600 gp');
    expect(status.textContent).toContain('10 gp gems (8)');
    expect(status.querySelector('a')!.textContent).toBe('Banded agate');
  });

  it('states an honest error when no band matches the CR', async () => {
    const m = await mount({});
    setInput(m.el, 'Challenge rating', '26', m.fixture);
    clickButton(m.el, 'Roll treasure');
    await tick(m.fixture);
    expect(m.el.querySelector('[role="alert"]')!.textContent).toContain('No treasure band matches');
  });

  it('rolls a name for the chosen race and option', async () => {
    const m = await mount({ 'Dragonborn names (Female)': 42 });
    const select = m.el.querySelector('select[aria-label="Race name table"]') as HTMLSelectElement;
    select.value = 'nametable:dragonborn|xge';
    select.dispatchEvent(new Event('change'));
    m.fixture.detectChanges();
    await tick(m.fixture);
    const optionSelect = m.el.querySelector('select[aria-label="Name table option"]') as HTMLSelectElement;
    optionSelect.value = 'Female';
    optionSelect.dispatchEvent(new Event('change'));
    m.fixture.detectChanges();
    clickButton(m.el, 'Roll a name');
    await tick(m.fixture);
    const status = m.el.querySelector('[aria-label="Name roll result"]')!;
    expect(status.textContent).toContain('Arjhan');
    expect(status.textContent).toContain('Female');
  });

  it('refuses an encounter draw without party levels', async () => {
    const m = await mount({});
    clickButton(m.el, 'Draw creatures');
    await tick(m.fixture);
    expect(m.el.querySelector('[role="alert"]')!.textContent).toContain('party levels');
  });

  it('draws an environment-filtered encounter and hands it to the encounter builder', async () => {
    // alternating picks: 0.1 → the first forest candidate (Goblin), 0.99 → the second (Wolf)
    const m = await mount({}, [0.1, 0.99, 0.1, 0.99, 0.1, 0.99, 0.1, 0.99, 0.1, 0.99, 0.1, 0.99]);
    setInput(m.el, 'Encounter party levels', '5, 5, 4', m.fixture);
    const env = m.el.querySelector('select[aria-label="Environment"]') as HTMLSelectElement;
    env.value = 'forest';
    env.dispatchEvent(new Event('change'));
    m.fixture.detectChanges();
    clickButton(m.el, 'Draw creatures');
    await tick(m.fixture);
    const status = m.el.querySelector('[aria-label="Encounter draw result"]')!;
    expect(status.textContent).toContain('Goblin');
    expect(status.textContent).toContain('Wolf');
    expect(status.textContent).not.toContain('Anonymous');
    // the coverage limit is stated
    expect(status.textContent).toContain('2 of 3');
    const navigate = vi.spyOn(m.router, 'navigate').mockResolvedValue(true);
    clickButton(m.el, 'Open in the encounter builder');
    await tick(m.fixture);
    expect(m.playApi.createEncounter).toHaveBeenCalledWith('c1', expect.objectContaining({ party: { mode: 'custom', levels: [5, 5, 4] } }));
    expect(navigate).toHaveBeenCalledWith(['/c', 'c1', 'encounters', 'enc1']);
  });
});
