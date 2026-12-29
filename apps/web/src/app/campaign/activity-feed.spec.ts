import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivityFeedComponent, type ActivityEntry, type ActivityFeed } from './activity-feed';
import { CampaignStore } from './campaign.store';
import { whenText } from './history-panel';
import { LiveService } from './live/live.service';

const settle = () => new Promise((r) => setTimeout(r));
async function tick(f: ComponentFixture<unknown>) {
  await settle();
  f.detectChanges();
  await settle();
  f.detectChanges();
}

/** A fixed clock for entry times: the dedupe key includes `at`, so repeated builds of "the same" entry must agree. */
const T0 = 1_700_000_000_000;
const entry = (extra: Partial<ActivityEntry> = {}): ActivityEntry => ({
  at: T0,
  pageId: 'p1',
  pageTitle: 'Old Harbour',
  pageType: 'location',
  cause: 'edit',
  revision: 2,
  author: { id: 'u1', displayName: 'Jan' },
  source: 'web',
  tokenName: null,
  ...extra,
});
const feed = (entries: ActivityEntry[], nextCursor: string | null = null, since: number | null = null): ActivityFeed => ({ entries, nextCursor, since });

interface Mounted {
  fixture: ComponentFixture<ActivityFeedComponent>;
  http: HttpTestingController;
  el: HTMLElement;
  id: ReturnType<typeof signal<string>>;
  isGm: ReturnType<typeof signal<boolean>>;
  pageUpdated: ReturnType<typeof signal<{ pageId: string; seq: number } | null>>;
  newPages: ReturnType<typeof signal<ReadonlySet<string>>>;
  pages: ReturnType<typeof signal<readonly unknown[]>>;
}

function mount(gm = true): Mounted {
  const id = signal('c1');
  const isGm = signal(gm);
  const pageUpdated = signal<{ pageId: string; seq: number } | null>(null);
  const newPages = signal<ReadonlySet<string>>(new Set());
  const pages = signal<readonly unknown[]>([]);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: CampaignStore, useValue: { id, isGm, pages } },
      { provide: LiveService, useValue: { pageUpdated, newPages } },
    ],
  });
  const fixture = TestBed.createComponent(ActivityFeedComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement, id, isGm, pageUpdated, newPages, pages };
}

/** The one activity request in flight (the head refetch or a page). */
function activityReq(http: HttpTestingController, cid = 'c1'): TestRequest {
  const reqs = http.match((r) => r.url.includes(`/api/campaigns/${cid}/activity`));
  expect(reqs.length, 'one activity request').toBe(1);
  return reqs[0];
}

describe('ActivityFeedComponent (N2.3)', () => {
  it('renders the DM feed: who, cause verb, page link, when — with the history panel labels', async () => {
    const m = mount(true);
    await tick(m.fixture);
    activityReq(m.http).flush(
      feed([
        entry({ cause: 'create', revision: 1, pageTitle: 'Old Harbour' }),
        entry({ pageId: 'p2', pageTitle: 'Letter for Pat', cause: 'edit', author: { id: 'u2', displayName: 'Pat' }, source: 'player' }),
        entry({ pageId: 'p3', pageTitle: 'By Scribe', cause: 'create', source: 'mcp', tokenName: 'Scribe' }),
      ]),
    );
    await tick(m.fixture);
    const items = m.el.querySelectorAll('li');
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain('Jan');
    expect(items[0].textContent).toContain('created');
    expect(items[0].textContent).toContain('Old Harbour');
    expect(items[1].textContent).toContain('Pat (player)');
    expect(items[1].textContent).toContain('edited');
    expect(items[2].textContent).toContain('Jan via AI assistant (Scribe)');
    const link = items[0].querySelector('a');
    expect(link?.getAttribute('href')).toBe('/c/c1/p/p1');
    // Phone target size (docs/design/phone-layout.md 9.3): 44 x 44 on touch, width and height
    expect(link?.classList.contains('touch:min-h-[44px]')).toBe(true);
    expect(link?.classList.contains('touch:min-w-[44px]')).toBe(true);
    expect(m.el.textContent).toContain('Quick successive saves appear as one entry');
    expect(m.el.querySelector('h2')?.textContent).toContain('Activity');
  });

  it('shows the DM empty state and no Older button without a cursor', async () => {
    const m = mount(true);
    await tick(m.fixture);
    activityReq(m.http).flush(feed([]));
    await tick(m.fixture);
    expect(m.el.textContent).toContain('No activity yet');
    expect([...m.el.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Older activity');
  });

  it('renders the player contract: the what-is-new heading and empty state when the feed was never read', async () => {
    const m = mount(false);
    await tick(m.fixture);
    activityReq(m.http).flush(feed([], null, null));
    await tick(m.fixture);
    expect(m.el.querySelector('h2')?.textContent).toContain("What's new since your last visit");
    expect(m.el.textContent).toContain('Nothing new since your last visit.');
  });

  it('names the window the server returned in the player heading and empty state (1.7.1 T5)', async () => {
    const m = mount(false);
    await tick(m.fixture);
    // While the first load is in flight no window is known: the heading stays neutral, not the implicit copy
    expect(m.el.querySelector('h2')?.textContent?.trim()).toBe("What's new");
    activityReq(m.http).flush(feed([], null, T0));
    await tick(m.fixture);
    const window = whenText(T0);
    expect(m.el.querySelector('h2')?.textContent).toContain(`What's new since ${window}`);
    expect(m.el.querySelector('h2')?.textContent).not.toContain('your last visit');
    expect(m.el.textContent).toContain(`Nothing new since ${window}.`);
  });

  it('paginates with the cursor: Older activity appends and the button follows nextCursor', async () => {
    const m = mount(true);
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry()], '1700000000000:p1:2'));
    await tick(m.fixture);
    const older = [...m.el.querySelectorAll('button')].find((b) => b.textContent?.includes('Older activity'))!;
    expect(older).toBeTruthy();
    older.click();
    await tick(m.fixture);
    const req = activityReq(m.http);
    expect(req.request.url).toContain('before=' + encodeURIComponent('1700000000000:p1:2'));
    req.flush(feed([entry({ pageId: 'p0', pageTitle: 'Older page', revision: 1 })], null));
    await tick(m.fixture);
    const items = m.el.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[1].textContent).toContain('Older page');
    expect([...m.el.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Older activity');
  });

  it('prepends live arrivals on a stream event, deduplicated, without a reload', async () => {
    const m = mount(true);
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry()]));
    await tick(m.fixture);
    expect(m.el.querySelectorAll('li')).toHaveLength(1);

    // A page-updated event arrives: the head is refetched and the new entry prepended
    m.pageUpdated.set({ pageId: 'p9', seq: 1 });
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry({ pageId: 'p9', pageTitle: 'Fresh off the press', cause: 'create', revision: 1 }), entry()]));
    await tick(m.fixture);
    const items = m.el.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Fresh off the press');

    // The same entry arriving again (a second event, overlapping head) is not duplicated
    m.newPages.set(new Set(['p9']));
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry({ pageId: 'p9', pageTitle: 'Fresh off the press', cause: 'create', revision: 1 }), entry()]));
    await tick(m.fixture);
    expect(m.el.querySelectorAll('li')).toHaveLength(2);
  });

  it('refreshes when the page tree reloads (the GM live signal for shares and reveals)', async () => {
    const m = mount(true);
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry()]));
    await tick(m.fixture);
    m.pages.set([{ id: 'p1' }]); // a tree reload: a new array reference
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry({ pageId: 'p7', pageTitle: 'Shared while you watched', cause: 'create', revision: 1 }), entry()]));
    await tick(m.fixture);
    const items = m.el.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Shared while you watched');
  });

  it('shows an error with a working Try again', async () => {
    const m = mount(true);
    await tick(m.fixture);
    activityReq(m.http).flush({}, { status: 500, statusText: 'Server Error' });
    await tick(m.fixture);
    expect(m.el.querySelector('[role="alert"]')?.textContent).toContain('Could not load the activity');
    const retry = [...m.el.querySelectorAll('button')].find((b) => b.textContent?.includes('Try again'))!;
    retry.click();
    await tick(m.fixture);
    activityReq(m.http).flush(feed([entry()]));
    await tick(m.fixture);
    expect(m.el.querySelectorAll('li')).toHaveLength(1);
    expect(m.el.querySelector('[role="alert"]')).toBeNull();
  });

  it('a stale load answer neither lands nor clears the new campaign load (1.7.1 review minor)', async () => {
    const m = mount(false);
    await tick(m.fixture);
    const stale = activityReq(m.http); // campaign c1's load in flight
    m.id.set('c2'); // the user switches campaign: c2's load starts
    await tick(m.fixture);
    expect(m.el.textContent).toContain('Loading activity');
    stale.flush(feed([entry({ pageTitle: 'Campaign A page' })])); // the stale c1 answer arrives now
    await tick(m.fixture);
    // It must not land its entries, and its finally must not clear c2's loading flag
    expect(m.el.textContent).toContain('Loading activity');
    expect(m.el.textContent).not.toContain('Campaign A page');
    expect(m.el.querySelectorAll('li')).toHaveLength(0);
    activityReq(m.http, 'c2').flush(feed([entry({ pageTitle: 'Campaign B page' })]));
    await tick(m.fixture);
    expect(m.el.textContent).toContain('Campaign B page');
    expect(m.el.textContent).not.toContain('Loading activity');
  });
});
