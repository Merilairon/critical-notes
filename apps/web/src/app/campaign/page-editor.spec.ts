import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { BlockEditor } from '../editor/block-editor';
import { LayoutService } from '../core/layout.service';
import { CampaignStore } from './campaign.store';
import { PageEditor } from './page-editor';
import { LiveService, type OpenPage } from './live/live.service';

// jsdom has no layout: ProseMirror's coordsAtPos and scrollIntoView need rects
const NO_RECT = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => NO_RECT as DOMRect;
Element.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A page answer for the http mock. */
const pageDto = (revision: number, body: object, title = 'Wren') => ({
  id: 'p1',
  type: 'pc',
  title,
  icon: null,
  visibility: 'all',
  tags: [],
  viewers: [],
  props: {},
  revision,
  facet: {},
  body,
});

const para = (id: string | null, text: string, attrs: Record<string, unknown> = {}) => ({
  type: 'paragraph',
  attrs: { ...(id ? { id } : {}), ...attrs },
  content: [{ type: 'text', text }],
});

const docWith = (...content: object[]) => ({ schemaVersion: 1, type: 'doc', content });

async function mount(phone: boolean, body: object = { schemaVersion: 1, type: 'doc', content: [] }, gm = false) {
  const layout = { phone: signal(phone) };
  const store = {
    id: signal('c1'),
    isGm: () => gm,
    canEdit: () => gm,
    members: signal([]),
    loadMembers: async () => undefined,
    ancestors: () => [],
    childrenOf: () => new Map(),
    campaign: signal({ name: 'C' }),
    pages: signal([]),
    pagesOfType: () => [],
    propertyDefs: signal([]),
    byId: () => new Map(),
    patchSummary: () => undefined,
  };
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }, { provide: LayoutService, useValue: layout }],
  });
  const fixture = TestBed.createComponent(PageEditor);
  fixture.componentRef.setInput('pageId', 'p1');
  fixture.detectChanges();
  await settle();
  TestBed.inject(HttpTestingController)
    .expectOne('/api/campaigns/c1/pages/p1')
    .flush({
      id: 'p1', type: 'pc', title: 'Wren', icon: null, visibility: 'all', tags: [], viewers: [], props: {}, revision: 1,
      facet: { hpCurrent: 24, hpMax: 31, ac: 16, speed: 30 }, body,
    });
  await settle();
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  // The structured character sheet (release 1.5) renders its own <details> above the legacy facet form
  return { fixture, el, layout, sheet: () => el.querySelector('details.cn-facet-details')! as HTMLDetailsElement };
}

describe('PageEditor save and reload (live toast)', () => {
  it('a stale revision rebases the typing onto the newer revision instead of losing it (F1.2)', async () => {
    const hello = para('a', 'Hello');
    const revealed = para('dm1', 'Revealed', { revealed: true });
    const { fixture, el } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      status(): string;
      page(): { body: object; revision: number } | null;
    };
    editor.onBody(docWith(para('a', 'Hello typed')));
    const done = editor.saveAndReload('p1');
    await settle();
    // The first save hits the 409 (the DM's reveal raised the revision)
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    // The rebase refetches, merges the typing onto the fresh copy and saves it on the new revision
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello, revealed)));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.revision).toBe(2);
    expect(save.request.body.body.content.map((n: { attrs?: { id?: string } }) => n.attrs?.id)).toEqual(['a', 'dm1']);
    expect(save.request.body.body.content[0].content[0].text).toBe('Hello typed');
    save.flush(pageDto(3, save.request.body.body));
    await done;
    fixture.detectChanges();
    // Adopted, not reloaded: no banner, the merged document is the page
    http.expectNone({ method: 'GET', url: '/api/campaigns/c1/pages/p1' });
    expect(el.textContent).not.toContain('Someone else changed this page');
    expect(editor.status()).toBe('saved');
    expect(editor.page()!.revision).toBe(3);
  });

  it('a block both sides changed keeps the text on screen and names the block (F1.2)', async () => {
    const hello = para('a', 'Hello');
    const { fixture, el } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      reloadAfterConflict(): Promise<void>;
      status(): string;
      conflictIds(): string[];
      page(): { body: object } | null;
    };
    editor.onBody(docWith(para('a', 'Player version')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await done;
    fixture.detectChanges();
    // No save was attempted: the block changed on both sides
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['a']);
    expect(el.textContent).toContain('Same block changed on both sides');
    expect(el.textContent).toContain('Player version');
    expect(el.textContent).toContain('Copy my text');
    expect(JSON.stringify(editor.page()!.body)).toContain('Player version');
    // The banner's Reload page now discards deliberately (after the copy offer)
    const reloading = editor.reloadAfterConflict();
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(3, docWith(para('a', 'DM version'))));
    await reloading;
    await settle();
    expect(editor.status()).toBe('idle');
    expect(editor.conflictIds()).toEqual([]);
  });

  it('choosing mine in the banner resolves the conflict and saves the user version (I4.3)', async () => {
    const hello = para('a', 'Hello');
    const { fixture, el } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      chooseConflict(id: string, choice: 'mine' | 'theirs'): Promise<void>;
      status(): string;
      conflictIds(): string[];
      conflictChoices(): Record<string, string>;
      page(): { body: object; revision: number } | null;
    };
    editor.onBody(docWith(para('a', 'Player version')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await done;
    fixture.detectChanges();
    // Parked under the banner with the per-block yours/theirs view (I4.3)
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['a']);
    expect(el.textContent).toContain('Yours');
    expect(el.textContent).toContain('Theirs');
    expect(el.textContent).toContain('Player version');
    expect(el.textContent).toContain('DM version');
    const chooseMine = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith('Choose mine'));
    expect(chooseMine).toBeTruthy();

    // Choosing mine re-runs the rebase with the choice applied and saves the user's version
    chooseMine!.click();
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.revision).toBe(2);
    expect(save.request.body.body.content[0].content[0].text).toBe('Player version');
    save.flush(pageDto(3, save.request.body.body));
    await settle();
    fixture.detectChanges();
    expect(editor.status()).toBe('saved');
    expect(editor.conflictIds()).toEqual([]);
    expect(editor.conflictChoices()).toEqual({});
    expect(el.textContent).not.toContain('Choose mine');
    expect(editor.page()!.revision).toBe(3);
  });

  it('choosing theirs in the banner resolves the conflict and saves the other side version (I4.3)', async () => {
    const hello = para('a', 'Hello');
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      chooseConflict(id: string, choice: 'mine' | 'theirs'): Promise<void>;
      status(): string;
      conflictIds(): string[];
    };
    editor.onBody(docWith(para('a', 'Player version')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await done;
    expect(editor.status()).toBe('conflict');

    const choosing = editor.chooseConflict('a', 'theirs');
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.revision).toBe(2);
    expect(save.request.body.body.content[0].content[0].text).toBe('DM version');
    save.flush(pageDto(3, save.request.body.body));
    await choosing;
    await settle();
    expect(editor.status()).toBe('saved');
    expect(editor.conflictIds()).toEqual([]);
  });

  it('typing during the rebase save merges in a second pass and keeps the new blocks (F1.2)', async () => {
    const hello = para('a', 'Hello');
    const revealed = para('dm1', 'Revealed', { revealed: true });
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as { onBody(d: object): void; saveAndReload(id: string): Promise<void>; status(): string };
    editor.onBody(docWith(para('a', 'Hello typed')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello, revealed)));
    await settle();
    const first = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(first.request.body.revision).toBe(2);
    // The player keeps typing while the save is in flight; the editor still shows the old document (no dm1)
    editor.onBody(docWith(para('a', 'Hello typed more')));
    first.flush(pageDto(3, first.request.body.body));
    await settle();
    const second = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(second.request.body.revision).toBe(3);
    expect(second.request.body.body.content.map((n: { attrs?: { id?: string } }) => n.attrs?.id)).toEqual(['a', 'dm1']);
    expect(second.request.body.body.content[0].content[0].text).toBe('Hello typed more');
    second.flush(pageDto(4, second.request.body.body));
    await done;
    expect(editor.status()).toBe('saved');
  });

  it('a DM edit to a block typed in during the save is caught as a conflict in the second pass (F1.2)', async () => {
    const hello = para('a', 'Hello');
    const world = para('b', 'World');
    const { fixture, el } = await mount(false, docWith(hello, world));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      status(): string;
      conflictIds(): string[];
    };
    // The player edited block b; the DM edited block a before the refetch
    editor.onBody(docWith(hello, para('b', 'World edited')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM edit'), world)));
    await settle();
    const first = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(first.request.body.revision).toBe(2);
    // During the save the player types into block a, whose editor copy still shows the old text
    editor.onBody(docWith(para('a', 'Hello plus keys'), para('b', 'World edited')));
    first.flush(pageDto(3, first.request.body.body));
    await done;
    fixture.detectChanges();
    // The second pass sees the DM edit the keystrokes are not based on: conflict, no second save
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['a']);
    expect(el.textContent).toContain('Same block changed on both sides');
    expect(el.textContent).toContain('Hello plus keys');
  });

  it('a debounced save that hits a 409 rebases inline: the typing merges onto the newer revision with no reload (I4.2)', async () => {
    const hello = para('a', 'Hello');
    const revealed = para('dm1', 'Revealed', { revealed: true });
    const { fixture, el } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      status(): string;
      page(): { body: object; revision: number } | null;
    };
    editor.onBody(docWith(para('a', 'Hello typed')));
    // The debounced save hits the 409 on its own (no toast involved) and the rebase takes over inline (I4.2, D55)
    const flushing = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    // The rebase refetches, merges the typing onto the fresh copy and saves it on the new revision — no banner, no click
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello, revealed)));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.revision).toBe(2);
    expect(save.request.body.body.content.map((n: { attrs?: { id?: string } }) => n.attrs?.id)).toEqual(['a', 'dm1']);
    expect(save.request.body.body.content[0].content[0].text).toBe('Hello typed');
    save.flush(pageDto(3, save.request.body.body));
    expect(await flushing).toBe(true);
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Someone else changed this page');
    expect(editor.status()).toBe('saved');
    expect(editor.page()!.revision).toBe(3);
  });

  it('an unmergeable conflict on a debounced save still parks under the banner with the typing on screen (I4.2)', async () => {
    const hello = para('a', 'Hello');
    const { fixture, el } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      status(): string;
      conflictIds(): string[];
      page(): { body: object } | null;
    };
    editor.onBody(docWith(para('a', 'Player version')));
    const flushing = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    // The inline rebase refetches and refuses the block both sides changed: everything stays pending and on screen
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    expect(await flushing).toBe(true);
    await settle();
    fixture.detectChanges();
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['a']);
    expect(el.textContent).toContain('Same block changed on both sides');
    expect(el.textContent).toContain('Player version');
    expect(el.textContent).toContain('Copy my text');
    expect(JSON.stringify(editor.page()!.body)).toContain('Player version');
  });

  it('a same-level reorder parks under the banner instead of being silently dropped (G10.1 review)', async () => {
    const a = para('a', 'One');
    const b = para('b', 'Two');
    const { fixture, el } = await mount(false, docWith(a, b));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      status(): string;
      conflictIds(): string[];
      parkedReason(): string;
      page(): { body: object } | null;
    };
    // The user reorders the two blocks (same ids, new order) — diffBlocksById reads this as an empty diff
    editor.onBody(docWith(para('b', 'Two'), para('a', 'One')));
    const flushing = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    // The rebase refetches; someone else saved meanwhile, so a merge is genuinely needed
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(a, b, para('dm1', 'DM block'))));
    expect(await flushing).toBe(true);
    await settle();
    fixture.detectChanges();
    // No save is sent: an order cannot be merged by id-matching, so it parks with the typing on screen
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual([]);
    expect(editor.parkedReason()).toContain('block order');
    expect(el.textContent).toContain('Your block order cannot be merged');
    expect(JSON.stringify(editor.page()!.body)).toContain('Two'); // the reordered document stays on screen
  });

  it('a DM editor rebases an autosave 409 the same way: disjoint blocks both kept (I4.2 two-DM proof)', async () => {
    const hello = para('a', 'Hello');
    const world = para('b', 'World');
    const { fixture } = await mount(false, docWith(hello, world), true); // a DM context, not a player
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      status(): string;
    };
    // DM A edits block a; DM B edited block b and saved first (the 409)
    editor.onBody(docWith(para('a', 'Hello typed by A'), world));
    const flushing = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello, para('b', 'World edited by B'))));
    await settle();
    // The merged save is an ordinary whole-document PATCH on the new revision — nothing player-specific gates it
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.revision).toBe(2);
    expect(save.request.body.body.content.map((n: { attrs?: { id?: string } }) => n.attrs?.id)).toEqual(['a', 'b']);
    expect(save.request.body.body.content[0].content[0].text).toBe('Hello typed by A');
    expect(save.request.body.body.content[1].content[0].text).toBe('World edited by B');
    save.flush(pageDto(3, save.request.body.body));
    expect(await flushing).toBe(true);
    expect(editor.status()).toBe('saved');
  });

  it('typing during the save is saved too before the reload, and no stale save fires afterwards', async () => {
    try {
      const { fixture } = await mount(false);
      const http = TestBed.inject(HttpTestingController);
      const editor = fixture.componentInstance as unknown as { queue(c: object): void; saveAndReload(id: string): Promise<void> };
      const reply = (rev: number, title: string) => ({ id: 'p1', type: 'pc', title, revision: rev, tags: [], viewers: [], props: {}, visibility: 'all', body: { type: 'doc', content: [] } });
      editor.queue({ title: 'One' });
      const done = editor.saveAndReload('p1');
      await settle();
      const first = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
      editor.queue({ title: 'Two' }); // typed while the first save is in flight
      first.flush(reply(2, 'One'));
      await settle();
      const second = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
      expect(second.request.body).toMatchObject({ title: 'Two', revision: 2 });
      second.flush(reply(3, 'Two'));
      await settle();
      http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(reply(4, 'Two'));
      await done;
      await new Promise((r) => setTimeout(r, 900));
      http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reloads after a successful save', async () => {
    const { fixture } = await mount(false);
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as { queue(c: object): void; saveAndReload(id: string): Promise<void> };
    editor.queue({ title: 'Wren the Bold' });
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush({ id: 'p1', type: 'pc', title: 'Wren the Bold', revision: 2, tags: [], viewers: [], props: {}, visibility: 'all', body: { type: 'doc', content: [] } });
    await settle();
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush({ id: 'p1', type: 'pc', title: 'Wren the Bold', revision: 3, tags: [], viewers: [], props: {}, visibility: 'all', body: { type: 'doc', content: [] } });
    await done;
  });

  it('navigation during a rebase never leaks the old page pending edits into the new page save (F1.2 QA)', async () => {
    const hello = para('a', 'Hello');
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      queue(c: object): void;
      flush(): Promise<void>;
      saveAndReload(id: string): Promise<void>;
    };
    const p2Dto = (revision: number, body: object, title: string) => ({ ...pageDto(revision, body, title), id: 'p2' });
    // p1 has a pending title/facet edit plus typing; the save hits a 409 and the rebase starts
    editor.queue({ title: 'A title', facet: { hpCurrent: 7 } });
    editor.onBody(docWith(para('a', 'Hello typed')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello)));
    await settle();
    // The merged save for p1 is in flight when the user navigates to p2
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    fixture.componentRef.setInput('pageId', 'p2');
    fixture.detectChanges();
    await settle();
    // The route effect's flush no-ops (the rebase owns the save); load(p2) runs and adopts p2
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p2' }).flush(p2Dto(1, docWith(para('b', 'B body')), 'B page'));
    await settle();
    fixture.detectChanges();
    // The late p1 answer must not touch p2's state or put p1's carried edits back as pending
    save.flush(pageDto(3, save.request.body.body));
    await done;
    await settle();
    fixture.detectChanges();
    // A subsequent save on p2 carries only p2's own edits: no p1 title, facet or body
    editor.queue({ title: 'B renamed' });
    const flushing = editor.flush();
    await settle();
    const p2save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p2' });
    expect(p2save.request.body.title).toBe('B renamed');
    expect(p2save.request.body.facet).toBeUndefined();
    expect(p2save.request.body.body).toBeUndefined();
    p2save.flush(p2Dto(2, docWith(para('b', 'B body')), 'B renamed'));
    await flushing;
  });

  it('navigation during the rebase refetch drops the old page carried edits instead of pending them on the new page (F1.2 QA)', async () => {
    const hello = para('a', 'Hello');
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      queue(c: object): void;
      flush(): Promise<void>;
      saveAndReload(id: string): Promise<void>;
    };
    const p2Dto = (revision: number, body: object, title: string) => ({ ...pageDto(revision, body, title), id: 'p2' });
    editor.queue({ title: 'A title', facet: { hpCurrent: 7 } });
    editor.onBody(docWith(para('a', 'Hello typed')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    // The rebase refetch for p1 is in flight when the user navigates to p2 (before any merged save is sent)
    fixture.componentRef.setInput('pageId', 'p2');
    fixture.detectChanges();
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p2' }).flush(p2Dto(1, docWith(para('b', 'B body')), 'B page'));
    await settle();
    fixture.detectChanges();
    // The late refetch answer sees the new page and must drop p1's carried edits, not pending them on p2
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello)));
    await done;
    await settle();
    fixture.detectChanges();
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    // A subsequent save on p2 carries only p2's own edits
    editor.queue({ title: 'B renamed' });
    const flushing = editor.flush();
    await settle();
    const p2save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p2' });
    expect(p2save.request.body.title).toBe('B renamed');
    expect(p2save.request.body.facet).toBeUndefined();
    expect(p2save.request.body.body).toBeUndefined();
    p2save.flush(p2Dto(2, docWith(para('b', 'B body')), 'B renamed'));
    await flushing;
  });

  it('a late save answer after navigation does not poison the new page baseline for its next rebase (F1.2 QA)', async () => {
    const hello = para('a', 'Hello');
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      queue(c: object): void;
      flush(): Promise<void>;
      saveAndReload(id: string): Promise<void>;
      reloadAfterConflict(): Promise<void>;
      status(): string;
    };
    const p2Dto = (revision: number, body: object, title: string) => ({ ...pageDto(revision, body, title), id: 'p2' });
    const ids = (body: { content: { attrs?: { id?: string } }[] }) => body.content.map((n) => n.attrs?.id);
    // Same navigation race as the leak test: the merged p1 save is in flight when the user moves to p2
    editor.queue({ title: 'A title', facet: { hpCurrent: 7 } });
    editor.onBody(docWith(para('a', 'Hello typed')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello)));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    fixture.componentRef.setInput('pageId', 'p2');
    fixture.detectChanges();
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p2' }).flush(p2Dto(1, docWith(para('b', 'B body')), 'B page'));
    await settle();
    fixture.detectChanges();
    save.flush(pageDto(3, save.request.body.body));
    await done;
    await settle();
    fixture.detectChanges();
    // p2's next save 409s (the DM edited p2 meanwhile) and rebases inline (I4.2): the diff base must be
    // p2's own document, not the late p1 answer's body — otherwise p2's blocks read as additions onto p1's
    // baseline and the merge duplicates them
    editor.onBody(docWith(para('b', 'B body edited')));
    const firstSave = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p2' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p2' }).flush(p2Dto(2, docWith(para('b', 'B body'), para('dm9', 'DM new')), 'B page'));
    await settle();
    const merged = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p2' });
    expect(merged.request.body.revision).toBe(2);
    expect(ids(merged.request.body.body)).toEqual(['b', 'dm9']);
    expect(merged.request.body.body.content[0].content[0].text).toBe('B body edited');
    merged.flush(p2Dto(3, merged.request.body.body, 'B page'));
    expect(await firstSave).toBe(true);
    await settle();
    expect(editor.status()).toBe('saved');
  });
});

describe('PageEditor character sheet', () => {
  it('on a phone it starts collapsed with a digest and toggles', async () => {
    const { fixture, el, sheet } = await mount(true);
    const summary = sheet().querySelector('summary')!;
    expect(sheet().open).toBe(false);
    expect(summary.classList.contains('hidden')).toBe(false);
    expect(summary.textContent).toContain('Play details');
    expect(summary.textContent).toContain('HP 24/31 · AC 16 · Speed 30 ft');
    expect(el.querySelector('h1')!.textContent).toBe('Wren');
    sheet().open = true;
    sheet().dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    expect(sheet().open).toBe(true);
  });

  it('on a wide window the sheet is always open and the summary is hidden; flipping to phone collapses it', async () => {
    const { fixture, layout, sheet } = await mount(false);
    expect(sheet().open).toBe(true);
    expect(sheet().querySelector('summary')!.classList.contains('hidden')).toBe(true);
    layout.phone.set(true);
    fixture.detectChanges();
    expect(sheet().open).toBe(false);
    expect(sheet().querySelector('summary')!.classList.contains('hidden')).toBe(false);
  });
});

describe('PageEditor handout sharing', () => {
  async function mountHandout(visibility: string, content: object[] = []) {
    const store = {
      id: signal('c1'), isGm: () => true, canEdit: () => true, members: signal([]), loadMembers: async () => undefined, ancestors: () => [],
      childrenOf: () => new Map(), campaign: signal({ name: 'C' }), pages: signal([]), pagesOfType: () => [], propertyDefs: signal([]),
      byId: () => new Map(), patchSummary: () => undefined,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }, { provide: LayoutService, useValue: { phone: signal(false) } }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PageEditor);
    fixture.componentRef.setInput('pageId', 'p1');
    fixture.detectChanges();
    await settle();
    const page = { id: 'p1', type: 'handout', title: 'Letter', icon: null, visibility, tags: [], viewers: ['u1'], props: {}, revision: 1, facet: {}, body: { schemaVersion: 1, type: 'doc', content } };
    http.expectOne('/api/campaigns/c1/pages/p1').flush(page);
    await settle();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const btn = (text: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
    let revision = 1;
    /** The next visibility save. A body save the editor makes on load (it adds block ids) is answered on the way. */
    const visibilityPatch = (want: (body: Record<string, unknown>) => boolean = (b) => 'visibility' in b) => patchWhere(want);
    const patchWhere = async (want: (body: Record<string, unknown>) => boolean) => {
      for (let i = 0; i < 10; i++) {
        await settle();
        for (const req of http.match((r) => r.method === 'PATCH')) {
          if (want(req.request.body)) return req;
          req.flush({ ...page, revision: ++revision });
        }
      }
      throw new Error('no visibility save');
    };
    return { fixture, http, el, btn, page, visibilityPatch };
  }

  it('Share now saves visibility all at once and Undo restores the previous visibility', async () => {
    const t = await mountHandout('dm');
    t.btn('Share now')!.click();
    let req = await t.visibilityPatch();
    expect(req.request.body).toMatchObject({ visibility: 'all' });
    req.flush({ ...t.page, visibility: 'all', revision: 20 });
    await settle();
    t.fixture.detectChanges();
    expect(t.el.textContent).toContain('Shared with all players');
    expect(t.btn('Share now')).toBeUndefined();
    t.btn('Undo')!.click();
    req = await t.visibilityPatch();
    expect(req.request.body).toMatchObject({ visibility: 'dm', viewers: ['u1'], revision: 20 });
    req.flush({ ...t.page, visibility: 'dm', revision: 21 });
  });

  it('Share with chosen players selects visibility "selected"', async () => {
    const t = await mountHandout('dm');
    t.btn('Share with chosen players')!.click();
    const req = await t.visibilityPatch();
    expect(req.request.body).toMatchObject({ visibility: 'selected', viewers: ['u1'] });
    req.flush({ ...t.page, visibility: 'selected', revision: 2 });
  });

  it('navigating to another page drops the Undo: no write lands on the new page', async () => {
    const t = await mountHandout('dm');
    t.btn('Share now')!.click();
    const req = await t.visibilityPatch();
    req.flush({ ...t.page, visibility: 'all', revision: 20 });
    await settle();
    t.fixture.detectChanges();
    expect(t.btn('Undo')).toBeDefined();
    t.fixture.componentRef.setInput('pageId', 'p2');
    t.fixture.detectChanges();
    await settle();
    t.http.expectOne('/api/campaigns/c1/pages/p2').flush({ ...t.page, id: 'p2', title: 'Other', visibility: 'dm' });
    await settle();
    t.fixture.detectChanges();
    expect(t.btn('Undo')).toBeUndefined();
    expect(t.http.match((r) => r.method === 'PATCH' && r.url.endsWith('/p2'))).toEqual([]);
  });

  it('a failed share save (500) shows no confirmation and the page goes back to DM only', async () => {
    const t = await mountHandout('dm');
    t.btn('Share now')!.click();
    const req = await t.visibilityPatch();
    req.flush({ message: 'boom' }, { status: 500, statusText: 'Failed' });
    await settle();
    t.fixture.detectChanges();
    expect(t.el.textContent).not.toContain('Shared with all players');
    const select = Array.from(t.el.querySelectorAll('select')).find((s) => s.closest('label')?.textContent?.includes('Visible to'))!;
    expect(select.selectedOptions[0]!.textContent).toContain('DM only');
    expect(t.btn('Share now')).toBeDefined();
    expect(t.el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('a share save that hits a 409 rebases inline and lands merged on the newer revision (I4.2)', async () => {
    const t = await mountHandout('dm');
    t.btn('Share now')!.click();
    const req = await t.visibilityPatch();
    // Someone else saved first: the share save 409s and the inline rebase carries the visibility change onto the fresh revision
    req.flush({ message: 'changed' }, { status: 409, statusText: 'Conflict' });
    await settle();
    t.http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush({ ...t.page, revision: 2 });
    await settle();
    const merged = await t.visibilityPatch();
    expect(merged.request.body).toMatchObject({ visibility: 'all', revision: 2 });
    merged.flush({ ...t.page, visibility: 'all', revision: 3 });
    await settle();
    t.fixture.detectChanges();
    expect(t.el.textContent).toContain('Shared with all players');
    const select = Array.from(t.el.querySelectorAll('select')).find((s) => s.closest('label')?.textContent?.includes('Visible to'))!;
    expect(select.selectedOptions[0]!.textContent).toContain('All players');
  });

  it('Reveal now in the real editor saves a PATCH with revealed:true and every block id', async () => {
    const para = (id: string, text: string) => ({ type: 'paragraph', attrs: { id }, content: [{ type: 'text', text }] });
    const t = await mountHandout('all', [{ type: 'secret', attrs: { id: 's1', revealed: false }, content: [para('c1', 'Hidden')] }, para('p9', 'After')]);
    const area = t.el.querySelector('.tiptap')!;
    // Put the caret in the secret, then open the block menu with Ctrl+.
    const be = t.fixture.debugElement.query(By.directive(BlockEditor)).componentInstance as BlockEditor;
    be.editor.chain().setTextSelection(3).run();
    area.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    t.fixture.detectChanges();
    const item = Array.from(t.el.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')).find((i) => i.textContent?.includes('Reveal now'))!;
    item.click();
    const req = await t.visibilityPatch((b) => JSON.stringify(b).includes('"revealed":true'));
    const ids = JSON.stringify(req.request.body.body).match(/"id":"(s1|c1|p9)"/g)!.sort();
    expect(ids).toEqual(['"id":"c1"', '"id":"p9"', '"id":"s1"']);
    req.flush({ ...t.page, revision: 30 });
  });

  it('offers nothing on a handout that is already shared with everyone', async () => {
    const t = await mountHandout('all');
    expect(t.btn('Share now')).toBeUndefined();
  });
});

describe('PageEditor live baseline (offline-gap comparison)', () => {
  const pageDto = (id: string, ids: string[]) => ({
    id, type: 'generic', title: id, icon: null, visibility: 'all', tags: [], viewers: [], props: {}, revision: 1,
    body: { schemaVersion: 1, type: 'doc', content: ids.map((b) => ({ type: 'paragraph', attrs: { id: b }, content: [{ type: 'text', text: 'x' }] })) },
  });

  function mountLive() {
    const handles: OpenPage[] = [];
    const live = { registerOpen: (h: OpenPage) => void handles.push(h), unregisterOpen: () => undefined, newBlocks: signal({}), isNew: () => false, clearPage: () => undefined, clearBlocks: () => undefined, pageUpdated: () => null };
    const store = {
      id: signal('c1'), isGm: () => false, canEdit: () => false, members: signal([]), loadMembers: async () => undefined, ancestors: () => [], childrenOf: () => new Map(),
      campaign: signal({ name: 'C' }), pages: signal([]), pagesOfType: () => [], propertyDefs: signal([]), byId: () => new Map(), patchSummary: () => undefined,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: CampaignStore, useValue: store }, { provide: LayoutService, useValue: { phone: signal(false) } }, { provide: LiveService, useValue: live }],
    });
    const fixture = TestBed.createComponent(PageEditor);
    fixture.componentRef.setInput('pageId', 'p1');
    fixture.detectChanges();
    return { fixture, handles, http: TestBed.inject(HttpTestingController) };
  }

  it('has the block ids once the page matches, and none while a different (stale) page is shown', async () => {
    const { fixture, handles, http } = mountLive();
    await settle();
    const last = () => handles[handles.length - 1]!;
    expect(last().id).toBe('p1');
    http.expectOne('/api/campaigns/c1/pages/p1').flush(pageDto('p1', ['b1', 'b2']));
    await settle();
    fixture.detectChanges();
    expect([...last().blockIds!()!]).toEqual(['b1', 'b2']);
    // navigate: the registered id is p2 while the editor still holds p1
    fixture.componentRef.setInput('pageId', 'p2');
    fixture.detectChanges();
    await settle();
    expect(last().id).toBe('p2');
    expect(last().blockIds!()).toBeUndefined();
    http.expectOne('/api/campaigns/c1/pages/p2').flush(pageDto('p2', ['c1']));
    await settle();
    fixture.detectChanges();
    expect([...last().blockIds!()!]).toEqual(['c1']);
  });

  it('has no baseline while the page is still loading', async () => {
    const { handles } = mountLive();
    await settle();
    expect(handles[handles.length - 1]!.blockIds!()).toBeUndefined();
  });

  it('counts a rebase in flight as dirty, so a live event takes the toast path instead of swapping the document (F1.2 QA)', async () => {
    const { fixture, handles, http } = mountLive();
    await settle();
    // The module-level pageDto is shadowed in this describe by the (id, ids) helper above
    const rev = (revision: number, body: object) => ({ id: 'p1', type: 'pc', title: 'Wren', icon: null, visibility: 'all', tags: [], viewers: [], props: {}, revision, facet: {}, body });
    const hello = para('a', 'Hello');
    http.expectOne('/api/campaigns/c1/pages/p1').flush(rev(1, docWith(hello)));
    await settle();
    fixture.detectChanges();
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
    };
    const last = () => handles[handles.length - 1]!;
    expect(last().isDirty()).toBe(false);
    editor.onBody(docWith(para('a', 'Hello typed')));
    const done = editor.saveAndReload('p1');
    await settle();
    // The save hits the 409; the rebase refetches. While it runs, pending is empty and nothing is saving,
    // yet the typing is not saved yet: the dirty flag must come from the rebase itself.
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    expect(last().isDirty()).toBe(true);
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(rev(2, docWith(hello, para('dm1', 'Revealed', { revealed: true }))));
    await settle();
    expect(last().isDirty()).toBe(true); // still rebasing while the merged save is in flight
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    save.flush(rev(3, save.request.body.body));
    await done;
    await settle();
    expect(last().isDirty()).toBe(false);
  });
});

describe('PageEditor conflict banner races (1.7.1)', () => {
  it('C4: a choice made while a rebase is in flight is ignored — the in-flight rebase owns the banner', async () => {
    const hello = para('a', 'Hello');
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      chooseConflict(id: string, choice: 'mine' | 'theirs'): Promise<void>;
      rebasing(): boolean;
      conflictChoices(): Record<string, string>;
      status(): string;
    };
    editor.onBody(docWith(para('a', 'Hello typed')));
    const flushing = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    // The 409 handed the save to the rebase: its refetch is in flight and rebasing() holds
    expect(editor.rebasing()).toBe(true);
    const refetch = http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' });
    // A choice clicked now (a stale banner, a double click) must not record anything
    await editor.chooseConflict('a', 'mine');
    expect(editor.conflictChoices()).toEqual({});
    // The in-flight rebase is untouched and completes normally
    refetch.flush(pageDto(2, docWith(hello, para('dm1', 'DM block'))));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    save.flush(pageDto(3, save.request.body.body));
    expect(await flushing).toBe(true);
    expect(editor.status()).toBe('saved');
  });

  it('C4: the banner choose buttons are disabled while the choose-triggered rebase is in flight', async () => {
    const hello = para('a', 'Hello');
    const { fixture, el } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      reloadAfterConflict(): Promise<void>;
      rebasing(): boolean;
      status(): string;
    };
    editor.onBody(docWith(para('a', 'Player version')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await done;
    fixture.detectChanges();
    expect(editor.status()).toBe('conflict');

    const chooseButtons = () =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim().startsWith('Choose'));
    const mine = chooseButtons().find((b) => b.textContent!.includes('mine'))!;
    expect(mine.disabled).toBe(false);
    mine.click();
    // The click recorded the last choice and started the rebase; the banner is still up while it runs
    expect(editor.rebasing()).toBe(true);
    fixture.detectChanges();
    for (const b of chooseButtons()) expect(b.disabled).toBe(true);
    // 1.7.1 review minor: Reload is guarded the same way — disabled in the template and a no-op in the handler
    const reload = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Reload page')!;
    expect(reload.disabled).toBe(true);
    await editor.reloadAfterConflict(); // must not clear the banner or issue a load mid-rebase
    // The rebase completes against the same revision and saves the chosen version
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.body.content[0].content[0].text).toBe('Player version');
    save.flush(pageDto(3, save.request.body.body));
    await settle();
    fixture.detectChanges();
    expect(editor.status()).toBe('saved');
  });

  it('C5: the other side saved again while choosing — the banner re-parks with the fresh theirs and cleared choices', async () => {
    const hello = para('a', 'Hello');
    const { fixture } = await mount(false, docWith(hello));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      chooseConflict(id: string, choice: 'mine' | 'theirs'): Promise<void>;
      status(): string;
      conflictChoices(): Record<string, string>;
      conflictNote(): string;
      conflictTheirsRevision(): number | null;
      conflictTheirs(): { content: object[] } | null;
      page(): { body: object } | null;
    };
    editor.onBody(docWith(para('a', 'Player version')));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'))));
    await done;
    fixture.detectChanges();
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictTheirsRevision()).toBe(2);

    // Choosing mine starts the rebase; before its refetch answers, the other side saves again (revision 3)
    const choosing = editor.chooseConflict('a', 'mine');
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(3, docWith(para('a', 'DM version newer'))));
    await choosing;
    await settle();
    fixture.detectChanges();
    // Re-parked, not saved: no PATCH went out, the choices are cleared, the note says so, the theirs is the fresh one
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictChoices()).toEqual({});
    expect(editor.conflictNote()).toContain('saved again');
    expect(editor.conflictTheirsRevision()).toBe(3);
    // The banner's theirs is the fresh revision-3 document (the rendered column is a word diff, so assert the state)
    expect(JSON.stringify(editor.conflictTheirs())).toContain('DM version newer');
    expect(JSON.stringify(editor.page()!.body)).toContain('Player version'); // the typing is still on screen

    // Choosing again against the fresh theirs resolves and saves on revision 3
    const again = editor.chooseConflict('a', 'mine');
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(3, docWith(para('a', 'DM version newer'))));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(save.request.body.revision).toBe(3);
    expect(save.request.body.body.content[0].content[0].text).toBe('Player version');
    save.flush(pageDto(4, save.request.body.body));
    await again;
    await settle();
    expect(editor.status()).toBe('saved');
  });

  it('C5 review minor: a pass-2 conflict after our own save parks with the standard banner, not the "saved again" note', async () => {
    const hello = para('a', 'Hello');
    const world = para('b', 'World');
    const { fixture, el } = await mount(false, docWith(hello, world));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      chooseConflict(id: string, choice: 'mine' | 'theirs'): Promise<void>;
      status(): string;
      conflictIds(): string[];
      conflictChoices(): Record<string, string>;
      conflictNote(): string;
      page(): { body: object } | null;
    };
    // Pass 1: the player edited a; the DM edited a (conflict) and b (disjoint, merges in)
    editor.onBody(docWith(para('a', 'Player version'), world));
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'), para('b', 'DM b edit'))));
    await done;
    fixture.detectChanges();
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['a']);

    // Choosing mine saves the resolved document; the player types into b while that save is in flight
    const choosing = editor.chooseConflict('a', 'mine');
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM version'), para('b', 'DM b edit'))));
    await settle();
    const save = http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    editor.onBody(docWith(para('a', 'Player version'), para('b', 'World plus keys')));
    save.flush(pageDto(3, save.request.body.body));
    await choosing;
    await settle();
    fixture.detectChanges();
    // Pass 2: the new keystrokes on b conflict with the DM b edit the merge brought in. The revision moved
    // because OUR save landed — the stale-choices check must not fire, so the note stays empty and the
    // standard per-block banner parks (choice for b still to make)
    http.expectNone({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' });
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['b']);
    expect(editor.conflictNote()).toBe('');
    expect(editor.conflictChoices()).toEqual({});
    expect(el.textContent).toContain('World plus keys');
    expect(el.textContent).toContain('DM b edit');
    expect(JSON.stringify(editor.page()!.body)).toContain('World plus keys');
  });

  it('C5 review minor: the reorder park clears per-block banner state left over from an earlier park', async () => {
    const a = para('a', 'One');
    const b = para('b', 'Two');
    const c = para('c', 'Three');
    const { fixture } = await mount(false, docWith(a, b, c));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      chooseConflict(id: string, choice: 'mine' | 'theirs'): Promise<void>;
      status(): string;
      conflictIds(): string[];
      conflictChoices(): Record<string, string>;
      conflictTheirsRevision(): number | null;
      parkedReason(): string;
    };
    // Park with a per-block conflict and a lingering (partial) choice
    editor.onBody(docWith(para('a', 'One edited'), para('b', 'Two edited'), c));
    const first = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM a'), para('b', 'DM b'), c)));
    expect(await first).toBe(true);
    await settle();
    expect(editor.status()).toBe('conflict');
    expect([...editor.conflictIds()].sort()).toEqual(['a', 'b']);
    await editor.chooseConflict('a', 'mine'); // partial: b still unchosen, so no rebase runs
    expect(editor.conflictChoices()).toEqual({ a: 'mine' });

    // Now a same-level reorder parks instead: the per-block state must not linger into it
    editor.onBody(docWith(c, para('a', 'One edited'), para('b', 'Two edited')));
    const second = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(para('a', 'DM a'), para('b', 'DM b'), c)));
    expect(await second).toBe(true);
    await settle();
    expect(editor.status()).toBe('conflict');
    expect(editor.parkedReason()).toContain('block order');
    expect(editor.conflictIds()).toEqual([]);
    expect(editor.conflictChoices()).toEqual({});
    expect(editor.conflictTheirsRevision()).toBeNull();
  });

  it('C9: the parked banner offers Copy my text for the whole document and says Reload discards it', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void copied.push(t) }, configurable: true });
    const a = para('a', 'One');
    const b = para('b', 'Two');
    const { fixture, el } = await mount(false, docWith(a, b));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      flush(): Promise<boolean>;
      status(): string;
      parkedReason(): string;
    };
    editor.onBody(docWith(para('b', 'Two'), para('a', 'One'))); // a same-level reorder: unmergeable, no per-block ids
    const flushing = editor.flush();
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(a, b, para('dm1', 'DM block'))));
    expect(await flushing).toBe(true);
    await settle();
    fixture.detectChanges();
    expect(editor.status()).toBe('conflict');
    expect(editor.parkedReason()).toContain('discards');
    const copy = [...el.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.trim() === 'Copy my text')!;
    expect(copy).toBeTruthy();
    copy.click();
    await settle();
    // No conflict ids in the parked state: the offer falls back to the whole document, in the on-screen order
    expect(copied).toEqual(['Two\n\nOne']);
  });

  it('C9: the yours/theirs view says choosing theirs restores a block you deleted, subtree included', async () => {
    const hello = para('a', 'Hello');
    const world = para('b', 'World');
    const { fixture, el } = await mount(false, docWith(hello, world));
    const http = TestBed.inject(HttpTestingController);
    const editor = fixture.componentInstance as unknown as {
      onBody(d: object): void;
      saveAndReload(id: string): Promise<void>;
      status(): string;
      conflictIds(): string[];
    };
    editor.onBody(docWith(hello)); // the user deleted block b
    const done = editor.saveAndReload('p1');
    await settle();
    http.expectOne({ method: 'PATCH', url: '/api/campaigns/c1/pages/p1' }).flush('', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne({ method: 'GET', url: '/api/campaigns/c1/pages/p1' }).flush(pageDto(2, docWith(hello, para('b', 'World edited by DM'))));
    await done;
    fixture.detectChanges();
    expect(editor.status()).toBe('conflict');
    expect(editor.conflictIds()).toEqual(['b']);
    expect(el.textContent).toContain('you deleted this block');
    expect(el.textContent).toContain('choosing theirs restores it with its whole subtree');
  });
});
