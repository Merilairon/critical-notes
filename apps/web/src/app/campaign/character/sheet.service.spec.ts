import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { contentDispositionName, SheetService, StaleSheetError } from './sheet.service';
import type { SheetDto } from './sheet-view';

const fresh: SheetDto = {
  pageId: 'p1',
  revision: 9,
  ruleset: '2014',
  sheetVersion: 1,
  build: {},
  derived: {},
  levelUpLog: [],
  deathSaves: { successes: 3, failures: 0 },
  conditions: [],
  exhaustion: 0,
  concentration: '',
};

function setup() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  return { api: TestBed.inject(SheetService), http: TestBed.inject(HttpTestingController) };
}

describe('SheetService', () => {
  it('reads the sheet and the drift flag', async () => {
    const { api, http } = setup();
    const done = api.read('c1', 'p1');
    http.expectOne('/api/campaigns/c1/pages/p1/sheet').flush({ sheet: fresh, drift: true });
    expect(await done).toEqual({ sheet: fresh, drift: true });
  });

  it('sends the tracking section with the current revision', async () => {
    const { api, http } = setup();
    const done = api.updateTracking('c1', 'p1', 3, { deathSaves: { successes: 1, failures: 3 } });
    const req = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' });
    expect(req.request.body).toEqual({ revision: 3, tracking: { deathSaves: { successes: 1, failures: 3 } } });
    req.flush({ sheet: { ...fresh, revision: 4 } });
    expect((await done).revision).toBe(4);
  });

  it('throws the 409 as a StaleSheetError carrying the current sheet (never auto-replayed by the service)', async () => {
    const { api, http } = setup();
    const done = api.updateTracking('c1', 'p1', 3, { exhaustion: 1 });
    http
      .expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1/sheet' })
      .flush({ error: 'This character was changed by someone else', details: { current: fresh } }, { status: 409, statusText: 'Conflict' });
    await expect(done).rejects.toSatisfy((err: unknown) => err instanceof StaleSheetError && err.current === fresh && /changed by someone else/.test(err.message));
  });

  it('reprepare posts the per-class map to the standalone route (1.6.3, D41/D48)', async () => {
    const { api, http } = setup();
    const done = api.reprepare('c1', 'p1', 3, { 'class:cleric|phb': ['spell:a|phb', 'spell:b|phb'] });
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/reprepare' });
    expect(req.request.body).toEqual({ revision: 3, preparedByClass: { 'class:cleric|phb': ['spell:a|phb', 'spell:b|phb'] } });
    req.flush({ sheet: { ...fresh, revision: 4 } });
    expect((await done).revision).toBe(4);
  });

  it('reprepare throws the 409 as a StaleSheetError carrying the current sheet', async () => {
    const { api, http } = setup();
    const done = api.reprepare('c1', 'p1', 3, { 'class:cleric|phb': [] });
    http
      .expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/reprepare' })
      .flush({ error: 'This character was changed by someone else', details: { current: fresh } }, { status: 409, statusText: 'Conflict' });
    await expect(done).rejects.toSatisfy((err: unknown) => err instanceof StaleSheetError && err.current === fresh);
  });

  it('takeRest sends the per-class map only when defined, never beside the flat key', async () => {
    const { api, http } = setup();
    const withMap = api.takeRest('c1', 'p1', 3, 'long', undefined, { 'class:cleric|phb': ['spell:a|phb'] });
    const req = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req.request.body).toEqual({ type: 'long', revision: 3, preparedByClass: { 'class:cleric|phb': ['spell:a|phb'] } });
    req.flush({ sheet: fresh });
    await withMap;
    const plain = api.takeRest('c1', 'p1', 3, 'long');
    const req2 = http.expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/rest' });
    expect(req2.request.body).toEqual({ type: 'long', revision: 3 });
    req2.flush({ sheet: fresh });
    await plain;
  });

  it('refuses to adopt a page-shaped 409 as a sheet: current stays null so the caller refetches', async () => {
    const { api, http } = setup();
    // A page write racing the route answers 409 with the PAGE (pages.update's own conflict), not the sheet
    const pageShaped = { id: 'p1', type: 'pc', title: 'Wren', revision: 12, facet: {}, body: null };
    const done = api.undoLevelUp('c1', 'p1', 3, 7);
    http
      .expectOne({ method: 'POST', url: '/api/campaigns/c1/pages/p1/level-up/undo' })
      .flush({ error: 'This page was changed by someone else', details: { current: pageShaped } }, { status: 409, statusText: 'Conflict' });
    await expect(done).rejects.toSatisfy((err: unknown) => err instanceof StaleSheetError && err.current === null);
  });

  it('classSpells shares one cached request per campaign+class and retries after a failure (1.6.3, C8.6)', async () => {
    const { api, http } = setup();
    // Two consumers asking at once share the one in-flight request (the dedup's point)
    const first = api.classSpells('c1', 'class:bard|phb');
    const second = api.classSpells('c1', 'class:bard|phb');
    const req = http.expectOne((r) => r.url.includes('/options?classUid='));
    expect(decodeURIComponent(req.request.url)).toContain('classUid=class:bard|phb');
    req.flush({ classSpells: [{ uid: 'spell:a|phb', name: 'Alpha', level: 1 }] });
    const list = await first;
    expect(list).toEqual([{ uid: 'spell:a|phb', name: 'Alpha', level: 1 }]);
    expect(await second).toEqual(list);
    // A later ask for the same campaign+class reads the cache: no second request
    expect(await api.classSpells('c1', 'class:bard|phb')).toEqual(list);
    http.expectNone((r) => r.url.includes('/options'));
    // A different class is its own cache entry
    const other = api.classSpells('c1', 'class:wizard|phb');
    http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ classSpells: [] });
    expect(await other).toEqual([]);
    // A failure evicts the entry: the next ask retries instead of caching the error
    const failing = api.classSpells('c1', 'class:cleric|phb');
    http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    await expect(failing).rejects.toThrow();
    const retried = api.classSpells('c1', 'class:cleric|phb');
    http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ classSpells: [{ uid: 'spell:b|phb', name: 'Beta', level: 0 }] });
    expect(await retried).toEqual([{ uid: 'spell:b|phb', name: 'Beta', level: 0 }]);
  });

  it('classSpells purges entries at the 5-minute TTL on the next ask and refetches (1.6.3, D52)', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const { api, http } = setup();
      const TTL = 5 * 60 * 1000; // the named constant's value (CLASS_SPELLS_CACHE_TTL_MS)
      // Two keys cached at t=0
      const bard = api.classSpells('c1', 'class:bard|phb');
      http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ classSpells: [{ uid: 'spell:a|phb', name: 'Alpha', level: 1 }] });
      expect(await bard).toEqual([{ uid: 'spell:a|phb', name: 'Alpha', level: 1 }]);
      const wizard = api.classSpells('c1', 'class:wizard|phb');
      http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ classSpells: [{ uid: 'spell:w|phb', name: 'Wazir', level: 0 }] });
      expect(await wizard).toEqual([{ uid: 'spell:w|phb', name: 'Wazir', level: 0 }]);
      // One ms before the TTL the cache still answers: no request
      vi.setSystemTime(TTL - 1);
      expect(await api.classSpells('c1', 'class:bard|phb')).toEqual([{ uid: 'spell:a|phb', name: 'Alpha', level: 1 }]);
      http.expectNone((r) => r.url.includes('/options'));
      // At the TTL the entry is expired: the ask purges it and refetches
      vi.setSystemTime(TTL);
      const refetched = api.classSpells('c1', 'class:bard|phb');
      http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ classSpells: [{ uid: 'spell:b|phb', name: 'Beta', level: 2 }] });
      expect(await refetched).toEqual([{ uid: 'spell:b|phb', name: 'Beta', level: 2 }]);
      // The purge is map-wide, and this pins it: after the bard ask's sweep only the fresh bard entry
      // remains — a per-key-only purge would still hold the stale wizard entry (size 2). The map size
      // is the only observable that distinguishes the two, so the spec reads the private map.
      const cacheSize = () => (api as unknown as { classSpellsCache: Map<string, unknown> }).classSpellsCache.size;
      expect(cacheSize()).toBe(1);
      // The wizard entry was purged by that sweep, so this ask refetches with fresh data
      const wizardAgain = api.classSpells('c1', 'class:wizard|phb');
      http.expectOne((r) => r.url.includes('/options?classUid=')).flush({ classSpells: [{ uid: 'spell:w2|phb', name: 'Wazir II', level: 0 }] });
      expect(await wizardAgain).toEqual([{ uid: 'spell:w2|phb', name: 'Wazir II', level: 0 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('classSpells keeps the successor entry when a TTL-evicted in-flight request rejects late (1.6.3, D52)', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const { api, http } = setup();
      const TTL = 5 * 60 * 1000; // the named constant's value (CLASS_SPELLS_CACHE_TTL_MS)
      // R1 opens at t=0 and stays in flight past the TTL
      const first = api.classSpells('c1', 'class:bard|phb');
      const r1 = http.match((r) => r.url.includes('/options?classUid='))[0]!;
      // At the TTL the sweep evicts the in-flight entry and the ask opens R2
      vi.setSystemTime(TTL);
      const second = api.classSpells('c1', 'class:bard|phb');
      const r2 = http.match((r) => r.url.includes('/options?classUid=')).find((r) => r !== r1)!;
      // R1 rejects late: the guarded failure eviction must not delete R2's entry
      r1.flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
      await expect(first).rejects.toThrow();
      r2.flush({ classSpells: [{ uid: 'spell:b|phb', name: 'Beta', level: 2 }] });
      expect(await second).toEqual([{ uid: 'spell:b|phb', name: 'Beta', level: 2 }]);
      // The successor entry survived the late rejection: this ask hits the cache, no request.
      // expectNone precedes the await so an unguarded regression fails here, not by timeout.
      const third = api.classSpells('c1', 'class:bard|phb');
      http.expectNone((r) => r.url.includes('/options'));
      expect(await third).toEqual([{ uid: 'spell:b|phb', name: 'Beta', level: 2 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('contentDispositionName', () => {
  it('reads the file name and decodes it', () => {
    expect(contentDispositionName('attachment; filename="wren the bold.pdf"')).toBe('wren the bold.pdf');
    expect(contentDispositionName("attachment; filename*=UTF-8''wren%20the%20bold.pdf")).toBe('wren the bold.pdf');
    expect(contentDispositionName(null)).toBeNull();
  });
});
