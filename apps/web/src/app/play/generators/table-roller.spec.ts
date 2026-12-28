/**
 * Component tests for the reference entity pages' table roller (N4.3). The GeneratorData fake seeds every
 * roll and pick — the tests assert the data mapping and the rendering, not chance.
 */
import { provideHttpClient } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { EntityDto } from '@cn/shared';
import { ContextService } from '../../core/context.service';
import { GeneratorData } from './data';
import type { LootSources } from './loot';
import { TableRoller } from './table-roller';

const settle = () => new Promise((r) => setTimeout(r));
async function tick(f: ComponentFixture<unknown>) {
  await settle();
  f.detectChanges();
  await settle();
  f.detectChanges();
}

/** A GeneratorData fake: the roller keys on the roll's label (unknown labels roll 1), the rng returns a fixed sequence. */
function fakeData(rolls: Record<string, number>, rngSequence: number[] = [0]): GeneratorData {
  let i = 0;
  const sources: LootSources = {
    gems: [{ type: 10, source: 'DMG', table: ['{@item Azurite}', '{@item Banded agate}'] }],
    artObjects: [],
    magicItems: [{ type: 'A', source: 'DMG', table: [{ min: 1, max: 100, item: '{@item Potion of Healing}' }] }],
    itemsByRarity: (rarity) => (rarity === 'common' ? [{ uid: 'item:potion of healing|phb', name: 'Potion of Healing' }] : []),
  };
  return {
    roller: (expr: string, label?: string) => rolls[label ?? expr] ?? 1,
    rng: () => rngSequence[Math.min(i++, rngSequence.length - 1)]!,
    fetchEntity: () => Promise.reject(new Error('not used')),
    list: () => Promise.resolve([]),
    itemsByRarity: () =>
      Promise.resolve(
        new Map([['common', [{ uid: 'item:potion of healing|phb', name: 'Potion of Healing' }]]]),
      ),
    lootSources: () => Promise.resolve(sources),
  } as unknown as GeneratorData;
}

function entity(partial: Partial<EntityDto> & { data: Record<string, unknown> }): EntityDto {
  return {
    uid: 'loottable:x|dmg',
    kind: 'loottable',
    name: 'Test Table',
    source: 'DMG',
    sourceInfo: null,
    page: null,
    edition: 'classic',
    badge: null,
    visible: true,
    origin: 'official',
    homebrewEntityId: null,
    raw: null,
    fluff: null,
    imagePath: null,
    tokenPath: null,
    summary: {},
    generatedFrom: null,
    reprintedAs: [],
    reprintGroup: [],
    preferredUid: 'loottable:x|dmg',
    ...partial,
  } as EntityDto;
}

function mount(e: EntityDto, rolls: Record<string, number>, rngSequence: number[] = [0]) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      { provide: GeneratorData, useValue: fakeData(rolls, rngSequence) },
    ],
  });
  // The real ContextService: EntityLink and Inline read the reference base from it.
  TestBed.inject(ContextService);
  const fixture = TestBed.createComponent(TableRoller);
  fixture.componentRef.setInput('entity', e);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const NAMES = entity({
  kind: 'nametable',
  prop: 'name',
  name: 'Dragonborn',
  data: {
    name: 'Dragonborn',
    source: 'XGE',
    tables: [
      { option: 'Female', diceExpression: 'd100', table: [{ min: 1, max: 50, result: 'Arjhan' }, { min: 51, max: 100, result: 'Balasar' }] },
      { option: 'Male', diceExpression: 'd100', table: [{ min: 1, max: 100, result: 'Donovan' }] },
    ],
  },
});

describe('TableRoller (N4.3)', () => {
  it('rolls a name on the selected option table and renders the result with the roll', async () => {
    const { fixture, el } = mount(NAMES, { 'Dragonborn names (Female)': 75 });
    const select = el.querySelector('select')!;
    select.value = 'Female';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    const status = el.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Balasar');
    expect(status.textContent).toContain('Female');
    expect(status.textContent).toContain('1d100 → 75');
    // the read-only table of the selected option renders too
    expect(el.querySelectorAll('tbody tr').length).toBe(2);
  });

  it('rolls a flat gem list and renders the picked item as a reference link', async () => {
    const gems = entity({ prop: 'gems', name: '10 gp Gemstones', data: { name: '10 gp Gemstones', source: 'DMG', type: 10, table: ['{@item Azurite}', '{@item Banded agate}'] } });
    const { fixture, el } = mount(gems, { '10 gp Gemstones': 2 });
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    const status = el.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Roll 2');
    expect(status.querySelector('a')!.textContent).toBe('Banded agate');
    expect(el.querySelectorAll('ol li').length).toBe(2);
  });

  it('rolls a magic item table row and renders the item ref with its spell level', async () => {
    const magic = entity({
      prop: 'magicItems',
      name: 'Magic Item Table A',
      data: {
        name: 'Magic Item Table A',
        source: 'DMG',
        type: 'A',
        table: [
          { min: 1, max: 50, item: '{@item Potion of Healing}' },
          { min: 51, max: 60, item: '{@item Spell Scroll (Cantrip)}', spellLevel: 0 },
        ],
      },
    });
    const { fixture, el } = mount(magic, { 'Magic Item Table A magic item table': 55 });
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    const status = el.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Spell Scroll (Cantrip)');
    expect(status.textContent).toContain('spell level 0');
  });

  it('resolves an XDMG rarity-choose row to a reference item link', async () => {
    const byLevel = entity({
      prop: 'magicItems',
      name: 'By Level - Levels 1-4',
      source: 'XDMG',
      data: { name: 'By Level - Levels 1-4', source: 'XDMG', type: 'byLevel.1-4', table: [{ min: 1, max: 100, choose: { fromMatching: { rarity: 'common' } } }] },
    });
    const { fixture, el } = mount(byLevel, { 'By Level - Levels 1-4 magic item table': 42 });
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    const status = el.querySelector('[role="status"]')!;
    const link = status.querySelector('a')!;
    expect(link.textContent).toBe('Potion of Healing');
    expect(status.textContent).toContain('random common item');
  });

  it('rolls a CR-banded hoard in full and states the dragon mundane-items limit', async () => {
    const hoard = entity({
      prop: 'hoard',
      name: 'Challenge 5-10',
      data: {
        name: 'Challenge 5-10',
        source: 'DMG',
        crMin: 5,
        crMax: 10,
        coins: { gp: '6d6*100' },
        table: [{ min: 1, max: 100, gems: { type: 10, amount: '2d6' }, magicItems: [{ type: 'A', amount: '1' }] }],
      },
    });
    const { fixture, el } = mount(hoard, {
      'Challenge 5-10 gp': 600,
      'Challenge 5-10 treasure row': 50,
      'Challenge 5-10 gems': 8,
      'gems 10 gp': 1,
      'Challenge 5-10 magic items': 1,
      'Magic item table A': 20,
    });
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    const status = el.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('600 gp');
    expect(status.textContent).toContain('10 gp gems (8)');
    expect(status.textContent).toContain('Potion of Healing');
    // the read-only d100 rows render with their outcome labels
    expect(el.querySelector('tbody')!.textContent).toContain('2d6 × 10 gp gems');
  });

  it('states the dragon mundane-items limit instead of fabricating it', async () => {
    const dragon = entity({
      prop: 'dragon',
      name: 'Wyrmling',
      data: { name: 'Wyrmling', source: 'FTD', coins: { cp: '12d6*100' }, dragonMundaneItems: { amount: '1d6' }, gems: { amount: '2d8', typeTable: [{ min: 1, max: 100, type: 10 }] } },
    });
    const { fixture, el } = mount(dragon, { 'Wyrmling cp': 100, 'Wyrmling gems type': 50, 'Wyrmling gems': 4, 'gems 10 gp': 2 });
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    expect(el.querySelector('[role="status"]')!.textContent).toContain('not available');
    expect(el.textContent).toContain('anonymous and not indexed');
  });

  it('shows an honest error when the roll lands on no row', async () => {
    const magic = entity({ prop: 'magicItems', name: 'Magic Item Table A', data: { name: 'Magic Item Table A', source: 'DMG', type: 'A', table: [{ min: 1, max: 50, item: '{@item Potion of Healing}' }] } });
    const { fixture, el } = mount(magic, { 'Magic Item Table A magic item table': 99 });
    (el.querySelector('button') as HTMLButtonElement).click();
    await tick(fixture);
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('no row for a roll of 99');
  });
});
