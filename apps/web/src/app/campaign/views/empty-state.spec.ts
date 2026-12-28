import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PageSummaryDto } from '@cn/shared';
import { CampaignStore } from '../campaign.store';
import { EmptyState } from './empty-state';

/** The parts of the campaign store the empty state uses. */
function fakeStore(gm: boolean) {
  return {
    id: signal('c1'),
    isGm: signal(gm),
    myId: signal('me'),
    pages: signal<PageSummaryDto[]>([]),
    members: signal([]),
    loadMembers: vi.fn(async () => undefined),
    createPage: vi.fn(async () => ({ id: 'p1' })),
  };
}

function mount<T>(component: Type<T>, store: ReturnType<typeof fakeStore>) {
  TestBed.configureTestingModule({
    imports: [component],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }],
  });
  const fixture = TestBed.createComponent(component);
  fixture.componentRef.setInput('copy', 'No sessions yet. A session page holds the night\'s notes and recaps.');
  fixture.componentRef.setInput('actionLabel', 'Create a session');
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('EmptyState', () => {
  it('renders the copy and the action for a game master, and emits on click', () => {
    const store = fakeStore(true);
    const { fixture, el } = mount(EmptyState, store);
    expect(el.textContent).toContain('No sessions yet. A session page holds the night\'s notes and recaps.');
    const button = el.querySelector('button')!;
    expect(button.textContent).toContain('Create a session');
    const emitted = vi.fn();
    fixture.componentInstance.action.subscribe(emitted);
    button.click();
    expect(emitted).toHaveBeenCalledOnce();
  });

  it('shows the copy without the action for a player', () => {
    const { el } = mount(EmptyState, fakeStore(false));
    expect(el.textContent).toContain('No sessions yet.');
    expect(el.querySelector('button')).toBeNull();
  });

  it('renders copy only when no action label is given', () => {
    const store = fakeStore(true);
    TestBed.configureTestingModule({
      imports: [EmptyState],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }],
    });
    const fixture = TestBed.createComponent(EmptyState);
    fixture.componentRef.setInput('copy', 'No quests yet. Track what the party has promised.');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('No quests yet.');
    expect(el.querySelector('button')).toBeNull();
  });
});
