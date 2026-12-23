import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SpellPickList } from './spell-pick-list';

const OPTIONS = [
  { uid: 'spell:a|phb', name: 'Alpha', level: 0 },
  { uid: 'spell:b|phb', name: 'Beta', level: 1 },
  { uid: 'spell:c|phb', name: 'Gamma', level: 2 },
];

function mount(over: { chosen?: string[]; count?: number; minLevel?: number; maxLevel?: number } = {}) {
  TestBed.configureTestingModule({});
  const fixture = TestBed.createComponent(SpellPickList);
  fixture.componentRef.setInput('legend', 'Spells — pick 2');
  fixture.componentRef.setInput('options', OPTIONS);
  fixture.componentRef.setInput('chosen', over.chosen ?? []);
  fixture.componentRef.setInput('count', over.count ?? 2);
  if (over.minLevel != null) fixture.componentRef.setInput('minLevel', over.minLevel);
  if (over.maxLevel != null) fixture.componentRef.setInput('maxLevel', over.maxLevel);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const boxes = (el: HTMLElement) => [...el.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];

describe('SpellPickList edges (1.6.3, C8.6 review round — the edges the level-up fold relies on)', () => {
  it('filters inclusively on [minLevel, maxLevel] and shows the honest empty state when nothing qualifies', () => {
    const { el } = mount({ minLevel: 1, maxLevel: 1 });
    expect(boxes(el).length).toBe(1); // only Beta (level 1): both bounds inclusive
    expect(el.textContent).toContain('Beta');
    expect(el.textContent).not.toContain('Alpha');
    TestBed.resetTestingModule();
    // minLevel > maxLevel: nothing qualifies — the empty state, not a blank grid
    const empty = mount({ minLevel: 2, maxLevel: 1 });
    expect(boxes(empty.el).length).toBe(0);
    expect(empty.el.textContent).toContain('No spells are offered at this level yet.');
  });

  it('disables only the UNCHECKED boxes at the count — an over-count chosen keeps its checked boxes enabled', () => {
    // At the cap: the unchecked box is disabled, the checked ones stay enabled (uncheck-down always works)
    const atCap = mount({ chosen: ['spell:a|phb', 'spell:b|phb'], count: 2, minLevel: 0, maxLevel: 9 });
    const capped = boxes(atCap.el);
    expect(capped.find((b) => !b.checked)!.disabled).toBe(true);
    expect(capped.filter((b) => b.checked).every((b) => !b.disabled)).toBe(true);
    TestBed.resetTestingModule();
    // A resumed over-count draft (3 chosen against a count of 2): every box is checked and enabled
    const over = mount({ chosen: ['spell:a|phb', 'spell:b|phb', 'spell:c|phb'], count: 2, minLevel: 0, maxLevel: 9 });
    const overBoxes = boxes(over.el);
    expect(overBoxes.every((b) => b.checked)).toBe(true);
    expect(overBoxes.every((b) => !b.disabled)).toBe(true);
  });

  it('preserves chosen uids outside the options through a toggle, appends a new pick at the end, and rides the counter in the legend', () => {
    const { fixture, el } = mount({ chosen: ['spell:unknown|phb', 'spell:b|phb'], count: 3, minLevel: 0, maxLevel: 9 });
    const emitted: string[][] = [];
    fixture.componentInstance.changed.subscribe((list: string[]) => emitted.push(list));
    expect(el.textContent).toContain('(2 of 3 picked)'); // the counter rides the legend
    // Uncheck Beta: the unknown uid (not in the options, not rendered) survives the write
    boxes(el)[1]!.click();
    fixture.detectChanges();
    expect(emitted[0]).toEqual(['spell:unknown|phb']);
    TestBed.resetTestingModule();
    // Check Alpha with Beta already chosen: the new pick appends at the end, nothing is reordered
    const second = mount({ chosen: ['spell:b|phb'], count: 3, minLevel: 0, maxLevel: 9 });
    const emitted2: string[][] = [];
    second.fixture.componentInstance.changed.subscribe((list: string[]) => emitted2.push(list));
    boxes(second.el)[0]!.click();
    second.fixture.detectChanges();
    expect(emitted2[0]).toEqual(['spell:b|phb', 'spell:a|phb']);
  });
});
