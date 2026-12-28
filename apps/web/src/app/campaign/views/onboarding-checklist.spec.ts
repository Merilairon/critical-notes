import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { MemberDto, PageSummaryDto } from '@cn/shared';
import { CampaignStore } from '../campaign.store';
import { OnboardingChecklist } from './onboarding-checklist';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const page = (id: string, type: string): PageSummaryDto => ({ id, type, title: id, updatedAt: 0 }) as PageSummaryDto;
const member = (userId: string): MemberDto => ({ userId, displayName: userId, role: 'player', joinedAt: 0, characters: [] });

/** The parts of the campaign store the checklist uses. */
function fakeStore(gm = true) {
  return {
    id: signal('c1'),
    isGm: signal(gm),
    myId: signal('me'),
    pages: signal<PageSummaryDto[]>([]),
    members: signal<MemberDto[]>([member('me')]),
    loadMembers: vi.fn(async () => undefined),
    createPage: vi.fn(async (input: { type: string; title: string }) => ({ id: `new-${input.type}`, ...input })),
  };
}

function mount(store: ReturnType<typeof fakeStore>) {
  TestBed.configureTestingModule({
    imports: [OnboardingChecklist],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }],
  });
  const fixture = TestBed.createComponent(OnboardingChecklist);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, router: TestBed.inject(Router) };
}

describe('OnboardingChecklist', () => {
  beforeEach(() => localStorage.clear());

  it('shows three undone steps for a game master with a fresh campaign', async () => {
    const store = fakeStore();
    const { el } = mount(store);
    await settle();
    const section = el.querySelector('[data-onboarding]')!;
    expect(section).toBeTruthy();
    expect(el.querySelectorAll('[data-step]')).toHaveLength(3);
    expect(el.textContent).toContain('Create a session');
    expect(el.textContent).toContain('Create an NPC');
    expect(el.textContent).toContain('Invite a player');
    expect(el.textContent).not.toContain('Done');
    expect(el.textContent).toContain('remembered on this browser only');
    expect(store.loadMembers).toHaveBeenCalled();
  });

  it('is hidden for a player', async () => {
    const { el } = mount(fakeStore(false));
    await settle();
    expect(el.querySelector('[data-onboarding]')).toBeNull();
  });

  it('derives progress from real state: a session page and a second member complete their steps', async () => {
    const store = fakeStore();
    const { fixture, el } = mount(store);
    await settle();
    store.pages.set([page('s1', 'session')]);
    store.members.set([member('me'), member('pia')]);
    fixture.detectChanges();
    await settle();
    const steps = [...el.querySelectorAll('[data-step]')];
    expect(steps[0]!.textContent).toContain('Done');
    expect(steps[1]!.textContent).not.toContain('Done');
    expect(steps[2]!.textContent).toContain('Done');
    // Not all three yet: still visible
    expect(el.querySelector('[data-onboarding]')).toBeTruthy();
  });

  it('auto-hides once all three artifacts exist', async () => {
    const store = fakeStore();
    const { fixture, el } = mount(store);
    await settle();
    store.pages.set([page('s1', 'session'), page('n1', 'npc')]);
    store.members.set([member('me'), member('pia')]);
    fixture.detectChanges();
    await settle();
    expect(el.querySelector('[data-onboarding]')).toBeNull();
  });

  it('un-completes a step honestly when its artifact is deleted', async () => {
    const store = fakeStore();
    const { fixture, el } = mount(store);
    await settle();
    store.pages.set([page('s1', 'session')]);
    fixture.detectChanges();
    await settle();
    expect(el.querySelector('[data-step="session"]')!.textContent).toContain('Done');
    store.pages.set([]);
    fixture.detectChanges();
    await settle();
    expect(el.querySelector('[data-step="session"]')!.textContent).not.toContain('Done');
  });

  it('the session step creates a session page and navigates into the editor', async () => {
    const store = fakeStore();
    const { el, router } = mount(store);
    await settle();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const button = [...el.querySelectorAll<HTMLButtonElement>('[data-step="session"] button')][0]!;
    button.click();
    await settle();
    expect(store.createPage).toHaveBeenCalledWith({ type: 'session', title: 'New Session' });
    expect(navigate).toHaveBeenCalledWith(['/c', 'c1', 'p', 'new-session']);
  });

  it('the invite step navigates to the settings page with the invite form', async () => {
    const store = fakeStore();
    const { el, router } = mount(store);
    await settle();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const button = [...el.querySelectorAll<HTMLButtonElement>('[data-step="invite"] button')][0]!;
    button.click();
    await settle();
    expect(navigate).toHaveBeenCalledWith(['/c', 'c1', 'settings']);
  });

  it('dismissal hides the checklist and persists per campaign + user in localStorage', async () => {
    const store = fakeStore();
    const { fixture, el } = mount(store);
    await settle();
    const dismiss = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Dismiss'))!;
    dismiss.click();
    fixture.detectChanges();
    await settle();
    expect(el.querySelector('[data-onboarding]')).toBeNull();
    expect(localStorage.getItem('cn.onboarding.dismissed.me.c1')).toBe('1');

    // A remount with the same campaign + user stays dismissed; another campaign shows again
    TestBed.resetTestingModule();
    const again = mount(fakeStore());
    await settle();
    expect(again.el.querySelector('[data-onboarding]')).toBeNull();
    TestBed.resetTestingModule();
    const other = fakeStore();
    other.id.set('c2');
    const elsewhere = mount(other);
    await settle();
    expect(elsewhere.el.querySelector('[data-onboarding]')).toBeTruthy();
  });
});
