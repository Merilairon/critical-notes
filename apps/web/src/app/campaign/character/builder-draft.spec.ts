import { clearDraft, draftKey, DRAFT_TTL_MS, loadDraft, parseDraftValue, reconcileDraft, saveDraft, type DraftPayload, type DraftStorage } from './builder-draft';

/** A localStorage-shaped map, so the draft logic is tested without the browser. */
const storageOf = (): DraftStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
};

const payload = (over: Partial<DraftPayload> = {}): DraftPayload => ({
  rulesetId: '2024',
  savedAt: 1_000,
  step: 2,
  choices: { build: { name: 'Wren', classes: [{ classUid: 'class:fighter|xphb', level: 1 }] } },
  ...over,
});

describe('draftKey (D10: one localStorage key per target)', () => {
  it('creation is keyed by campaign and user; build-from-existing by page', () => {
    expect(draftKey({ campaignId: 'c1', userId: 'u1' })).toBe('cn-bld-c1-u1');
    expect(draftKey({ pageId: 'p1' })).toBe('cn-bld-p1');
  });
});

describe('loadDraft', () => {
  it('returns none when there is nothing stored', () => {
    const storage = storageOf();
    expect(loadDraft(storage, 'cn-bld-p1', '2024', 2_000)).toEqual({ kind: 'none' });
  });

  it('restores a live draft of the same ruleset', () => {
    const storage = storageOf();
    saveDraft(storage, 'cn-bld-p1', payload());
    const loaded = loadDraft(storage, 'cn-bld-p1', '2024', 2_000);
    expect(loaded.kind).toBe('restored');
    expect(loaded).toEqual({ kind: 'restored', payload: payload() });
  });

  it('silently drops a draft older than 30 days (the key is cleared)', () => {
    const storage = storageOf();
    saveDraft(storage, 'cn-bld-p1', payload({ savedAt: 0 }));
    expect(loadDraft(storage, 'cn-bld-p1', '2024', DRAFT_TTL_MS + 1)).toEqual({ kind: 'none' });
    expect(storage.map.has('cn-bld-p1')).toBe(false);
  });

  it('discards a stale-ruleset draft with the banner\u2019s reason (a character keeps one ruleset)', () => {
    const storage = storageOf();
    saveDraft(storage, 'cn-bld-p1', payload({ rulesetId: '2014' }));
    const loaded = loadDraft(storage, 'cn-bld-p1', '2024', 2_000);
    expect(loaded.kind).toBe('discarded');
    expect((loaded as { reason: string }).reason).toContain('ruleset changed');
    expect(storage.map.has('cn-bld-p1')).toBe(false);
  });

  it('treats a malformed payload as no draft (schema-tolerant, never a crash)', () => {
    const storage = storageOf();
    storage.setItem('cn-bld-p1', '{not json');
    expect(loadDraft(storage, 'cn-bld-p1', '2024', 2_000)).toEqual({ kind: 'none' });
  });
});

describe('clearDraft and saveDraft', () => {
  it('a save or a Discard clears the key; the payload holds choices only', () => {
    const storage = storageOf();
    saveDraft(storage, 'cn-bld-p1', payload());
    expect(storage.map.get('cn-bld-p1')).toContain('"name":"Wren"');
    clearDraft(storage, 'cn-bld-p1');
    expect(storage.map.has('cn-bld-p1')).toBe(false);
  });

  it('a blocked storage is honest: the write is skipped, nothing throws', () => {
    const storage: DraftStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(() => saveDraft(storage, 'k', payload())).not.toThrow();
  });
});

describe('the two-tab reconciliation (§4: last write wins on savedAt)', () => {
  it('a newer write from the other tab wins', () => {
    expect(reconcileDraft(payload({ savedAt: 3_000 }), payload({ savedAt: 1_000 }))?.savedAt).toBe(3_000);
  });

  it('an older write, an identical one and a deletion change nothing', () => {
    expect(reconcileDraft(payload({ savedAt: 500 }), payload({ savedAt: 1_000 }))).toBeNull();
    expect(reconcileDraft(payload(), payload())).toBeNull();
    expect(reconcileDraft(null, payload())).toBeNull();
  });

  it('with no local draft the other tab\u2019s draft is adopted', () => {
    expect(reconcileDraft(payload(), null)?.savedAt).toBe(1_000);
  });

  it('parseDraftValue reads the storage event\u2019s payload; deletions and junk are null', () => {
    expect(parseDraftValue(JSON.stringify(payload()))?.step).toBe(2);
    expect(parseDraftValue(null)).toBeNull();
    expect(parseDraftValue('junk')).toBeNull();
  });
});
