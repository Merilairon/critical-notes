import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SheetPdf } from './sheet-pdf';
import type { SheetDto } from './sheet-view';

const caster: SheetDto = {
  pageId: 'p1',
  revision: 3,
  ruleset: '2014',
  sheetVersion: 1,
  build: { spells: { cantrips: ['spell:a|phb'] } },
  derived: { slots: [2, 0, 0, 0, 0, 0, 0, 0, 0] },
  levelUpLog: [],
  deathSaves: { successes: 0, failures: 0 },
  conditions: [],
  exhaustion: 0,
  concentration: '',
};
const nonCaster: SheetDto = { ...caster, build: {}, derived: {} };

const SIZE_KEY = 'cn.sheet.pdfSize';

function mount(sheet: SheetDto) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(SheetPdf);
  fixture.componentRef.setInput('campaignId', 'c1');
  fixture.componentRef.setInput('sheet', sheet);
  const opener = document.createElement('button');
  opener.textContent = 'PDF';
  document.body.appendChild(opener);
  fixture.componentRef.setInput('opener', opener);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, opener };
}

afterEach(() => {
  localStorage.removeItem(SIZE_KEY);
  vi.unstubAllGlobals();
});

describe('SheetPdf popover', () => {
  it('offers the spells page only to a character with spells or slots (D21, C0.6 D6)', () => {
    const { el } = mount(caster);
    const labels = [...el.querySelectorAll('label')].map((l) => l.textContent!.trim());
    expect(labels).toContain('Spells page (3)');
    TestBed.resetTestingModule();
    const plain = mount(nonCaster);
    expect([...plain.el.querySelectorAll('label')].map((l) => l.textContent!.trim())).not.toContain('Spells page (3)');
  });

  it('remembers the page size per browser and sends size and pages to the export', async () => {
    localStorage.setItem(SIZE_KEY, JSON.stringify('letter'));
    const { fixture, el } = mount(caster);
    expect((el.querySelector('input[value=letter]') as HTMLInputElement).checked).toBe(true);
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return {
        ok: true,
        headers: { get: () => 'attachment; filename="wren.pdf"' },
        blob: async () => new Blob(['pdf'], { type: 'application/pdf' }),
      } as unknown as Response;
    });
    let closed = false;
    fixture.componentInstance.done.subscribe(() => (closed = true));
    el.querySelector<HTMLButtonElement>('button.cn-btn-primary')!.click(); // Export PDF
    await new Promise((resolve) => setTimeout(resolve));
    expect(urls).toEqual(['/api/campaigns/c1/pages/p1/sheet.pdf?size=letter&pages=all']);
    expect(closed).toBe(true);
  });

  it('choosing A4 stores the choice and exports with it', async () => {
    const { fixture, el } = mount(caster);
    (el.querySelector('input[value=a4]') as HTMLInputElement).click();
    fixture.detectChanges();
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return { ok: true, headers: { get: () => null }, blob: async () => new Blob(['pdf']) } as unknown as Response;
    });
    el.querySelector<HTMLButtonElement>('button.cn-btn-primary')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(urls[0]).toContain('size=a4');
    expect(JSON.parse(localStorage.getItem(SIZE_KEY)!)).toBe('a4');
  });

  it('shows the failure through the page alert instead of closing', async () => {
    const { fixture, el } = mount(caster);
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 429, statusText: 'Too Many Requests', json: async () => ({ error: 'Too many exports; wait a minute' }) }) as unknown as Response);
    const failed: string[] = [];
    fixture.componentInstance.failed.subscribe((e) => failed.push(e));
    el.querySelector<HTMLButtonElement>('button.cn-btn-primary')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(failed).toEqual(['Too many exports; wait a minute']);
    expect(el.textContent).toContain('Export PDF'); // not stuck on "Rendering…"
  });

  it('Escape closes the popover and returns focus to the opener', () => {
    const { el, opener } = mount(caster);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(opener);
    void el;
  });
});
