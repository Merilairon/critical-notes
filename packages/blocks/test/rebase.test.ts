import { describe, expect, it } from 'vitest';
import { applyPlayerDiff, blockLabel, diffBlocksById, findConflicts, hasSameLevelReorder, type BlockDocument, type BlockNode } from '../src/index';

/** A paragraph with a stable id, as the server returns it (visibility/revealed are server-owned). */
const p = (id: string, text: string, attrs: Record<string, unknown> = {}) => ({
  type: 'paragraph',
  attrs: { id, visibility: 'inherit', revealed: false, ...attrs },
  content: [{ type: 'text', text }],
});

/** The same paragraph as the editor round-trips it: no server-owned attrs unless given. */
const ep = (id: string | null, text: string, attrs: Record<string, unknown> = {}) => ({
  type: 'paragraph',
  attrs: { ...(id ? { id } : {}), ...attrs },
  content: [{ type: 'text', text }],
});

const quote = (id: string, ...children: BlockNode[]) => ({ type: 'blockquote', attrs: { id, visibility: 'inherit', revealed: false }, content: children });
const equote = (id: string | null, ...children: BlockNode[]) => ({ type: 'blockquote', attrs: { ...(id ? { id } : {}) }, content: children });

const doc = (...content: BlockNode[]): BlockDocument => ({ type: 'doc', schemaVersion: 1, content });
const texts = (d: BlockDocument) => (d.content ?? []).map((n) => blockLabel(n));

describe('diffBlocksById', () => {
  it('reads a text edit as a change of that block, nothing else', () => {
    const base = doc(p('a', 'Hello'), p('b', 'World'));
    const edited = doc(ep('a', 'Hello there'), ep('b', 'World'));
    const diff = diffBlocksById(base, edited);
    expect([...diff.changed.keys()]).toEqual(['a']);
    expect(blockLabel(diff.changed.get('a')!)).toBe('Hello there');
    expect(diff.added).toEqual([]);
    expect([...diff.removed]).toEqual([]);
  });

  it('reads a new id-less paragraph as an addition anchored to the preceding matched sibling', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const edited = doc(ep('a', 'One'), ep(null, 'Inserted'), ep('b', 'Two'));
    const diff = diffBlocksById(base, edited);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0]!).toMatchObject({ parentId: null, afterId: 'a', index: 1 });
    expect(diff.added[0]!.nodes.map((n) => blockLabel(n))).toEqual(['Inserted']);
    expect([...diff.changed.keys()]).toEqual([]);
    expect([...diff.removed]).toEqual([]);
  });

  it('groups consecutive additions into one run', () => {
    const base = doc(p('a', 'One'));
    const edited = doc(ep('a', 'One'), ep(null, 'X'), ep(null, 'Y'));
    const diff = diffBlocksById(base, edited);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0]!.nodes.map((n) => blockLabel(n))).toEqual(['X', 'Y']);
  });

  it('reads a deleted block as a removal', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const edited = doc(ep('a', 'One'));
    const diff = diffBlocksById(base, edited);
    expect([...diff.removed]).toEqual(['b']);
  });

  it('treats explicit undefined keys as missing (JSON semantics), so a merged copy never reads as changed', () => {
    const base = doc(p('a', 'Hello'));
    // The shape applyPlayerDiff produces: clone() adds explicit undefined keys
    const mergedShape = doc({ type: 'paragraph', attrs: { id: 'a' }, marks: undefined, content: [{ type: 'text', text: 'Hello', attrs: undefined, marks: undefined, content: undefined }] });
    expect(diffBlocksById(base, mergedShape as BlockDocument).changed.size).toBe(0);
  });

  it('ignores the server-owned attrs (revealed, visibility) and attr key order', () => {
    const base = doc(p('a', 'Hello', { revealed: true, visibility: 'dm' }));
    const edited = doc({ type: 'paragraph', attrs: { id: 'a' }, content: [{ type: 'text', text: 'Hello' }] });
    expect(diffBlocksById(base, edited).changed.size).toBe(0);
    const reordered = doc({ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }], attrs: { id: 'a' } });
    expect(diffBlocksById(doc(p('a', 'Hello')), reordered).changed.size).toBe(0);
  });

  it('treats null-valued attrs as missing, so the server normalization round trip never reads as an edit (I4.2)', () => {
    // The server stores textAlign: null on every paragraph; the editor omits the key on the way out. Without
    // this, every block reads as changed in every diff and two editors with disjoint edits falsely conflict.
    const base = doc(p('a', 'Hello', { textAlign: null }), p('b', 'World', { textAlign: null }));
    const edited = doc(ep('a', 'Hello'), ep('b', 'World'));
    expect(diffBlocksById(base, edited).changed.size).toBe(0);
    // A real attr value still reads as a change
    const realEdit = doc(ep('a', 'Hello', { textAlign: 'center' }), ep('b', 'World'));
    expect([...diffBlocksById(base, realEdit).changed.keys()]).toEqual(['a']);
  });

  it('reads an edit inside a container as a change of the inner block, not the container', () => {
    const base = doc(quote('q', p('a', 'Inner')));
    const edited = doc(equote('q', ep('a', 'Inner edited')));
    const diff = diffBlocksById(base, edited);
    expect([...diff.changed.keys()]).toEqual(['a']);
    expect([...diff.removed]).toEqual([]);
    expect(diff.added).toEqual([]);
  });

  it('reads a block moved to another level as a removal plus an addition (the move survives applying)', () => {
    const base = doc(p('a', 'One'), quote('q', p('b', 'Moved')));
    const edited = doc(ep('a', 'One'), ep('b', 'Moved'), equote('q'));
    const diff = diffBlocksById(base, edited);
    expect([...diff.removed]).toEqual(['b']);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0]!).toMatchObject({ parentId: null, afterId: 'a' });
    const merged = applyPlayerDiff(base, diff);
    expect(merged.content!.map((n) => n.type)).toEqual(['paragraph', 'paragraph', 'blockquote']);
    expect(texts(merged)).toEqual(['One', 'Moved', 'blockquote']);
    expect((merged.content![2] as BlockNode).content).toEqual([]);
  });
});

describe('findConflicts', () => {
  const diffOf = (base: BlockDocument, edited: BlockDocument) => diffBlocksById(base, edited);

  it('names a block both sides changed', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const player = diffOf(base, doc(ep('a', 'One'), ep('b', 'Player version')));
    const theirs = diffOf(base, doc(p('a', 'One'), p('b', 'DM version')));
    expect(findConflicts(player, theirs)).toEqual(['b']);
  });

  it('is empty when the sides changed different blocks', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const player = diffOf(base, doc(ep('a', 'Player edit'), ep('b', 'Two')));
    const theirs = diffOf(base, doc(p('a', 'One'), p('b', 'DM edit')));
    expect(findConflicts(player, theirs)).toEqual([]);
  });

  it('treats both removing the same block as agreement, but a removal against an edit as a conflict', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const playerGone = diffOf(base, doc(ep('a', 'One')));
    const theirsGone = diffOf(base, doc(p('a', 'One')));
    expect(findConflicts(playerGone, theirsGone)).toEqual([]);
    const theirsEdited = diffOf(base, doc(p('a', 'One'), p('b', 'DM edit')));
    expect(findConflicts(playerGone, theirsEdited)).toEqual(['b']);
  });

  it('never conflicts on additions', () => {
    const base = doc(p('a', 'One'));
    const player = diffOf(base, doc(ep('a', 'One'), ep(null, 'Player add')));
    const theirs = diffOf(base, doc(p('a', 'One'), p('dm1', 'DM add')));
    expect(findConflicts(player, theirs)).toEqual([]);
  });

  it('populates removedAll with every id in a removed subtree', () => {
    const base = doc(quote('q', p('a', 'Inner'), quote('nested', p('b', 'Deep'))), p('c', 'Outer'));
    const player = diffOf(base, doc(ep('c', 'Outer')));
    expect([...player.removed]).toEqual(['q']);
    expect([...player.removedAll].sort()).toEqual(['a', 'b', 'nested', 'q']);
  });

  it('conflicts when the player removes a container the DM edited inside (F1.2 QA ancestor race)', () => {
    const base = doc(quote('q', p('a', 'Inner')), p('c', 'Outer'));
    const player = diffOf(base, doc(ep('c', 'Outer')));
    const theirs = diffOf(base, doc(quote('q', p('a', 'DM edit inside')), p('c', 'Outer')));
    expect(findConflicts(player, theirs)).toEqual(['q']);
  });

  it('conflicts when the DM removes a container the player edited inside (F1.2 QA descendant race)', () => {
    const base = doc(quote('q', p('a', 'Inner')), p('c', 'Outer'));
    const player = diffOf(base, doc(equote('q', ep('a', 'Player edit inside')), ep('c', 'Outer')));
    const theirs = diffOf(base, doc(p('c', 'Outer')));
    expect(findConflicts(player, theirs)).toEqual(['a']);
  });

  it('conflicts when the DM removes the parent a player addition sits in (F1.2 QA parentId race)', () => {
    const base = doc(quote('q', p('a', 'Inner')), p('c', 'Outer'));
    const player = diffOf(base, doc(equote('q', ep('a', 'Inner'), ep(null, 'Player add inside q')), ep('c', 'Outer')));
    expect(player.added[0]!.parentId).toBe('q');
    const theirs = diffOf(base, doc(p('c', 'Outer')));
    expect(findConflicts(player, theirs)).toEqual(['q']);
  });

  it('conflicts when the DM adds inside a subtree the player removed', () => {
    const base = doc(quote('q', p('a', 'Inner')), p('c', 'Outer'));
    const player = diffOf(base, doc(ep('c', 'Outer')));
    const theirs = diffOf(base, doc(quote('q', p('a', 'Inner'), p('dm1', 'DM add inside q')), p('c', 'Outer')));
    expect(findConflicts(player, theirs)).toEqual(['q']);
  });

  it('does not conflict when the DM edits a sibling outside the removed subtree', () => {
    const base = doc(quote('q', p('a', 'Inner')), p('c', 'Outer'));
    const player = diffOf(base, doc(ep('c', 'Outer')));
    const theirs = diffOf(base, doc(quote('q', p('a', 'Inner')), p('c', 'DM edit outside')));
    expect(findConflicts(player, theirs)).toEqual([]);
  });
});

describe('applyPlayerDiff', () => {
  it('keeps the player text and the DM new block (the reveal case)', () => {
    const base = doc(p('a', 'Hello'), p('b', 'World'));
    const fresh = doc(p('a', 'Hello'), p('b', 'World'), p('dm1', 'Newly revealed', { revealed: true }));
    const player = diffBlocksById(base, doc(ep('a', 'Hello typed'), ep('b', 'World')));
    const merged = applyPlayerDiff(fresh, player);
    expect(texts(merged)).toEqual(['Hello typed', 'World', 'Newly revealed']);
  });

  it('applies both sides edits to different blocks', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const fresh = doc(p('a', 'One'), p('b', 'DM edit'));
    const player = diffBlocksById(base, doc(ep('a', 'Player edit'), ep('b', 'Two')));
    const merged = applyPlayerDiff(fresh, player);
    expect(texts(merged)).toEqual(['Player edit', 'DM edit']);
  });

  it('inserts additions after their anchor and falls back to the index when the anchor is gone', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'), p('c', 'Three'));
    const player = diffBlocksById(base, doc(ep('a', 'One'), ep(null, 'New after a'), ep('b', 'Two'), ep('c', 'Three')));
    // The DM removed the anchor's neighbour b meanwhile: the addition still lands after a
    const fresh = doc(p('a', 'One'), p('c', 'Three'));
    const merged = applyPlayerDiff(fresh, player);
    expect(texts(merged)).toEqual(['One', 'New after a', 'Three']);
    // Anchor itself gone: index fallback
    const freshNoAnchor = doc(p('b', 'Two'), p('c', 'Three'));
    const merged2 = applyPlayerDiff(freshNoAnchor, player);
    expect(texts(merged2)).toEqual(['New after a', 'Two', 'Three']);
  });

  it('keeps the fresh copy server-owned attrs on changed blocks', () => {
    const base = doc(p('a', 'Hello'));
    const fresh = doc(p('a', 'Hello', { revealed: true, visibility: 'dm' }));
    const player = diffBlocksById(base, doc(ep('a', 'Hello typed')));
    const merged = applyPlayerDiff(fresh, player);
    expect(merged.content![0]!.attrs).toMatchObject({ revealed: true, visibility: 'dm' });
    expect(blockLabel(merged.content![0]!)).toBe('Hello typed');
  });

  it('applies removals before additions and does not mutate its inputs', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const fresh = doc(p('a', 'One'), p('b', 'Two'));
    const freshBefore = JSON.stringify(fresh);
    const player = diffBlocksById(base, doc(ep(null, 'New first'), ep('a', 'One'), ep('b', 'Two')));
    const merged = applyPlayerDiff(fresh, player);
    expect(texts(merged)).toEqual(['New first', 'One', 'Two']);
    expect(JSON.stringify(fresh)).toBe(freshBefore);
    expect(texts(base)).toEqual(['One', 'Two']);
    // A deleted block stays deleted when a new one is added in the same pass
    const withDelete = diffBlocksById(base, doc(ep(null, 'New first'), ep('b', 'Two')));
    expect(texts(applyPlayerDiff(fresh, withDelete))).toEqual(['New first', 'Two']);
  });

  it('patches a container own props but keeps its children to be patched by id', () => {
    const base = doc(quote('q', p('a', 'Inner')));
    const fresh = doc(quote('q', p('a', 'Inner')));
    // The player edited the inner block and the container attrs (e.g. a note) in one pass
    const edited = doc({ type: 'blockquote', attrs: { id: 'q', note: 'player note' }, content: [ep('a', 'Inner edited')] });
    const player = diffBlocksById(base, edited);
    expect([...player.changed.keys()].sort()).toEqual(['a', 'q']);
    const merged = applyPlayerDiff(fresh, player);
    expect(merged.content![0]!.attrs).toMatchObject({ id: 'q', note: 'player note' });
    expect(blockLabel((merged.content![0] as BlockNode).content![0]!)).toBe('Inner edited');
  });
});

describe('blockLabel', () => {
  it('truncates long text and falls back to the type name', () => {
    expect(blockLabel(p('a', 'x'.repeat(100)))).toHaveLength(61);
    expect(blockLabel({ type: 'horizontalRule', attrs: { id: 'h' } })).toBe('horizontalRule');
  });
});

describe('hasSameLevelReorder (G10.1 review: a reorder must never be silently dropped by the rebase)', () => {
  it('detects a pure same-level reorder that diffBlocksById reads as an empty diff', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'), p('c', 'Three'));
    const edited = doc(ep('c', 'Three'), ep('a', 'One'), ep('b', 'Two'));
    expect([...diffBlocksById(base, edited).changed.keys()]).toEqual([]); // the hole this guard closes
    expect(hasSameLevelReorder(base, edited)).toBe(true);
  });

  it('is false for an unchanged order and for pure text edits', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    expect(hasSameLevelReorder(base, doc(ep('a', 'One'), ep('b', 'Two')))).toBe(false);
    expect(hasSameLevelReorder(base, doc(ep('a', 'One edited'), ep('b', 'Two')))).toBe(false);
  });

  it('detects a reorder interleaved with an addition', () => {
    const base = doc(p('a', 'One'), p('b', 'Two'));
    const edited = doc(ep('b', 'Two'), ep(null, 'Inserted'), ep('a', 'One'));
    expect(hasSameLevelReorder(base, edited)).toBe(true);
  });

  it('detects a reorder inside a container paired by id', () => {
    const base = doc(quote('q', p('a', 'One'), p('b', 'Two')));
    const edited = doc(equote('q', ep('b', 'Two'), ep('a', 'One')));
    expect(hasSameLevelReorder(base, edited)).toBe(true);
  });

  it('is false for a cross-level move (removal + addition preserves it) and for a removal', () => {
    const base = doc(p('a', 'One'), quote('q', p('b', 'Moved')));
    const moved = doc(ep('a', 'One'), ep('b', 'Moved'), equote('q'));
    expect(hasSameLevelReorder(base, moved)).toBe(false);
    expect(hasSameLevelReorder(base, doc(ep('a', 'One'), equote('q', ep('b', 'Moved'))))).toBe(false);
  });
});
