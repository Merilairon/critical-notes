import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RULESET_IDS } from '@cn/fivetools';
import { isGameMaster, type CampaignDto, type CampaignRole } from '@cn/shared';
import { CampaignStore } from './campaign.store';
import { CampaignSettings } from './settings';

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The parts of the campaign store the settings page and its panels use, for a member with the given role. */
function fakeStore(role: CampaignRole, playersCanCreateCharacters = true) {
  const campaign = signal({
    id: 'c1',
    name: 'The Lantern Coast Chronicles',
    description: '',
    ruleset: RULESET_IDS[0],
    crossEdition: false,
    status: 'active',
    coverImage: null,
    houseRules: null,
    role,
    playersCanCreateCharacters,
    sourceOverrides: {},
    campaignSourceId: null,
    createdAt: 0,
  } as CampaignDto);
  return {
    campaign,
    id: computed(() => campaign().id),
    role: computed(() => campaign().role),
    isGm: computed(() => isGameMaster(campaign().role)),
    isOwner: computed(() => campaign().role === 'dm'),
    myId: signal('me'),
    members: signal([]),
    pages: signal([]),
    propertyDefs: signal([]),
    loadMembers: vi.fn(async () => []),
    updateCampaign: vi.fn(async (patch: Record<string, unknown>) => {
      campaign.update((c) => ({ ...c, ...patch }));
      return campaign();
    }),
  };
}

function mount(role: CampaignRole, playersCanCreateCharacters = true) {
  const store = fakeStore(role, playersCanCreateCharacters);
  TestBed.configureTestingModule({
    imports: [CampaignSettings],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }],
  });
  const fixture = TestBed.createComponent(CampaignSettings);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  // Every request the page and its panels fire, answered with the empty shape each expects
  for (const r of http.match(() => true)) {
    const url = r.request.url;
    if (url.endsWith('/members')) r.flush({ members: [] });
    else if (url.endsWith('/invites')) r.flush({ invites: [] });
    else if (url.endsWith('/properties/trash')) r.flush({ items: [] });
    else if (url.endsWith('/template-defaults')) r.flush({ defaults: {} });
    else if (url.includes('/api/templates')) r.flush({ templates: [] });
    else if (url.includes('/api/reference/sources') || url.includes('/api/homebrew')) r.flush({ sources: [] });
    else r.flush({});
  }
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, store, http };
}

const toggle = (el: HTMLElement) => el.querySelector<HTMLInputElement>('section[aria-label="Characters"] input[type="checkbox"]');

describe('CampaignSettings playersCanCreateCharacters toggle (F2.1)', () => {
  it('shows the GM a checked toggle that saves the switch off through the campaign PATCH', async () => {
    const { el, store } = mount('dm', true);
    const box = toggle(el);
    expect(box).not.toBeNull();
    expect(box!.checked).toBe(true);
    box!.checked = false;
    box!.dispatchEvent(new Event('change'));
    await settle();
    expect(store.updateCampaign).toHaveBeenCalledWith({ playersCanCreateCharacters: false });
    expect(store.campaign().playersCanCreateCharacters).toBe(false);
  });

  it('shows the toggle unchecked when the switch is off, and saves it back on', async () => {
    const { el, store } = mount('dm', false);
    const box = toggle(el);
    expect(box!.checked).toBe(false);
    box!.checked = true;
    box!.dispatchEvent(new Event('change'));
    await settle();
    expect(store.updateCampaign).toHaveBeenCalledWith({ playersCanCreateCharacters: true });
  });

  it('shows the toggle to a co-DM as well (any game master)', () => {
    const { el } = mount('codm', true);
    expect(toggle(el)).not.toBeNull();
  });

  it('never renders the control to a player', () => {
    const { el } = mount('player', true);
    expect(toggle(el)).toBeNull();
    expect(el.textContent).not.toContain('Players can create their own characters');
  });
});
