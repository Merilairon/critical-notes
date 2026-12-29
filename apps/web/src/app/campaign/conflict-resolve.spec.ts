import { describe, expect, it } from 'vitest';
import { blockLabel, diffBlocksById, findConflicts, type BlockDocument, type BlockNode } from '@cn/blocks';
import { adjustPlayerDiff, resolveConflictMerge, type ConflictChoice } from './conflict-resolve';

/** A paragraph with a stable id, as the server returns it (visibility/revealed are server-owned). */
const p = (id: string, text: string) => ({
  type: 'paragraph',
  attrs: { id, visibility: 'inherit', revealed: false },
  content: [{ type: 'text', text }],
});

/** The same paragraph as the editor round-trips it: no server-owned attrs. */
const ep = (id: string, text: string) => ({
  type: 'paragraph',
  attrs: { id },
  content: [{ type: 'text', text }],
});

/** A container, server-shaped and editor-shaped. */
const box = (id: string, ...children: BlockNode[]) => ({ type: 'blockquote', attrs: { id, visibility: 'inherit', revealed: false }, content: children });
const ebox = (id: string, ...children: BlockNode[]) => ({ type: 'blockquote', attrs: { id }, content: children });

const doc = (...content: BlockNode[]): BlockDocument => ({ type: 'doc', schemaVersion: 1, content }) as BlockDocument;
const texts = (d: BlockDocument) => (d.content ?? []).map((n) => blockLabel(n));

/** The conflict setup the rebase computes: the user's diff, the other side's diff, the conflicting ids. */
function setup(base: BlockDocument, edited: BlockDocument, server: BlockDocument) {
  const player = diffBlocksById(base, edited);
  const theirs = diffBlocksById(base, server);
  return { player, theirs, conflicts: findConflicts(player, theirs) };
}

describe('adjustPlayerDiff', () => {
  it('drops the entries at theirs-chosen ids and keeps mine and non-conflicting entries', () => {
    const base = doc(p('a', 'A'), p('b', 'B'), p('c', 'C'));
    const edited = doc(ep('a', 'A mine'), ep('b', 'B mine'), ep('c', 'C'));
    const { player, conflicts } = setup(base, edited, doc(p('a', 'A theirs'), p('b', 'B theirs'), p('c', 'C theirs')));
    expect(conflicts.sort()).toEqual(['a', 'b']);
    const adjusted = adjustPlayerDiff(player, conflicts, { a: 'theirs', b: 'mine' } satisfies Record<string, ConflictChoice>);
    expect([...adjusted.changed.keys()].sort()).toEqual(['b']);
    expect(blockLabel(adjusted.changed.get('b')!)).toBe('B mine');
  });

  it('drops a removed entry and an added run at theirs-chosen ids', () => {
    const base = doc(box('p', p('x', 'X')), p('a', 'A'));
    const edited = doc(ep('a', 'A'), ebox('q', ep('y', 'Y')));
    // The user removed p (with x) and added a new box q; the other side edited x inside p and deleted q's… nothing.
    const server = doc(box('p', p('x', 'X theirs')), p('a', 'A'));
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toContain('p');
    const adjusted = adjustPlayerDiff(player, conflicts, { p: 'theirs' });
    expect([...adjusted.removed]).toEqual([]);
    // The added run (the new box q at the root) is untouched — q is not a conflict id
    expect(adjusted.added.map((r) => r.parentId)).toEqual([null]);
  });

  it('drops an added run whose parent was chosen theirs', () => {
    const base = doc(box('p', p('x', 'X')));
    const edited = doc(ebox('p', ep('x', 'X'), ep('n', 'New under p')));
    const server = doc(); // the other side deleted p
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['p']);
    const adjusted = adjustPlayerDiff(player, conflicts, { p: 'theirs' });
    expect(adjusted.added).toEqual([]);
  });

  it('does not mutate the input diff', () => {
    const base = doc(p('a', 'A'), p('b', 'B'));
    const edited = doc(ep('a', 'A mine'), ep('b', 'B mine'));
    const { player, conflicts } = setup(base, edited, doc(p('a', 'A theirs'), p('b', 'B theirs')));
    const before = JSON.stringify({ changed: [...player.changed.entries()], added: player.added, removed: [...player.removed] });
    adjustPlayerDiff(player, conflicts, { a: 'theirs', b: 'theirs' });
    expect(JSON.stringify({ changed: [...player.changed.entries()], added: player.added, removed: [...player.removed] })).toBe(before);
  });
});

describe('resolveConflictMerge', () => {
  it('both edited the same block: mine keeps the user version, theirs keeps the other side, disjoint edits survive', () => {
    const base = doc(p('a', 'Alpha'), p('b', 'Beta'), p('c', 'Gamma'));
    const edited = doc(ep('a', 'Alpha'), ep('b', 'Beta edited by me'), ep('c', 'Gamma'), ep('d', 'New block by me'));
    const server = doc(p('a', 'Alpha'), p('b', 'Beta edited by them'), p('c', 'Gamma changed by them'));
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['b']);

    const mine = resolveConflictMerge(server, edited, player, conflicts, { b: 'mine' });
    expect(mine && texts(mine)).toEqual(['Alpha', 'Beta edited by me', 'Gamma changed by them', 'New block by me']);

    const theirs = resolveConflictMerge(server, edited, player, conflicts, { b: 'theirs' });
    expect(theirs && texts(theirs)).toEqual(['Alpha', 'Beta edited by them', 'Gamma changed by them', 'New block by me']);
  });

  it('mine on a block the other side deleted re-inserts the user version after the surviving sibling', () => {
    const base = doc(p('a', 'Alpha'), p('b', 'Beta'), p('c', 'Gamma'));
    const edited = doc(ep('a', 'Alpha'), ep('b', 'Beta edited by me'), ep('c', 'Gamma'));
    const server = doc(p('a', 'Alpha'), p('c', 'Gamma')); // they deleted b
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['b']);
    const resolved = resolveConflictMerge(server, edited, player, conflicts, { b: 'mine' });
    expect(resolved && texts(resolved)).toEqual(['Alpha', 'Beta edited by me', 'Gamma']);
  });

  it('theirs on a block the other side deleted keeps it deleted', () => {
    const base = doc(p('a', 'Alpha'), p('b', 'Beta'), p('c', 'Gamma'));
    const edited = doc(ep('a', 'Alpha'), ep('b', 'Beta edited by me'), ep('c', 'Gamma'));
    const server = doc(p('a', 'Alpha'), p('c', 'Gamma'));
    const { player, conflicts } = setup(base, edited, server);
    const resolved = resolveConflictMerge(server, edited, player, conflicts, { b: 'theirs' });
    expect(resolved && texts(resolved)).toEqual(['Alpha', 'Gamma']);
  });

  it('mine on a block the user deleted keeps it deleted; theirs brings the other side version back', () => {
    const base = doc(p('a', 'Alpha'), p('b', 'Beta'), p('c', 'Gamma'));
    const edited = doc(ep('a', 'Alpha'), ep('c', 'Gamma')); // the user deleted b
    const server = doc(p('a', 'Alpha'), p('b', 'Beta edited by them'), p('c', 'Gamma'));
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['b']);
    const mine = resolveConflictMerge(server, edited, player, conflicts, { b: 'mine' });
    expect(mine && texts(mine)).toEqual(['Alpha', 'Gamma']);
    const theirs = resolveConflictMerge(server, edited, player, conflicts, { b: 'theirs' });
    expect(theirs && texts(theirs)).toEqual(['Alpha', 'Beta edited by them', 'Gamma']);
  });

  it('mine on an addition whose parent the other side deleted re-inserts the parent with the addition', () => {
    const base = doc(box('p', p('x', 'X')));
    const edited = doc(ebox('p', ep('x', 'X'), ep('n', 'New under p')));
    const server = doc(); // they deleted p
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['p']);
    const resolved = resolveConflictMerge(server, edited, player, conflicts, { p: 'mine' });
    expect(resolved && texts(resolved)).toEqual(['X New under p']);
    const theirs = resolveConflictMerge(server, edited, player, conflicts, { p: 'theirs' });
    expect(theirs && texts(theirs)).toEqual([]);
  });

  it('returns null when a mine choice cannot be honored (the parent is gone from both documents)', () => {
    const base = doc(box('p', p('b', 'Beta')), p('a', 'Alpha'));
    const edited = doc(ebox('p', ep('b', 'Beta edited by me')), ep('a', 'Alpha'));
    const server = doc(p('a', 'Alpha')); // they deleted p, and b with it
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['b']);
    expect(resolveConflictMerge(server, edited, player, conflicts, { b: 'mine' })).toBeNull();
    // theirs is always honorable: the deletion stands
    expect(resolveConflictMerge(server, edited, player, conflicts, { b: 'theirs' }) && texts(resolveConflictMerge(server, edited, player, conflicts, { b: 'theirs' })!)).toEqual(['Alpha']);
  });

  it('re-inserts at the recorded index when no sibling anchor survives', () => {
    const base = doc(p('a', 'Alpha'), p('b', 'Beta'));
    const edited = doc(ep('b', 'Beta edited by me'), ep('a', 'Alpha')); // the user moved b to the top
    const server = doc(p('a', 'Alpha changed by them')); // they deleted b and edited a
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toContain('b');
    const resolved = resolveConflictMerge(server, edited, player, conflicts, { b: 'mine' });
    // b is re-inserted before a (the following sibling in the user's document survives)
    expect(resolved && texts(resolved)).toEqual(['Beta edited by me', 'Alpha changed by them']);
  });

  it('does not mutate its inputs', () => {
    const base = doc(p('a', 'Alpha'), p('b', 'Beta'));
    const edited = doc(ep('a', 'Alpha'), ep('b', 'Beta edited by me'));
    const server = doc(p('a', 'Alpha'), p('c', 'Gamma'));
    const { player, conflicts } = setup(base, edited, server);
    const before = JSON.stringify({ server, edited, changed: [...player.changed.entries()] });
    resolveConflictMerge(server, edited, player, conflicts, { b: 'mine' });
    expect(JSON.stringify({ server, edited, changed: [...player.changed.entries()] })).toBe(before);
  });

  it('1.7.1 (C8): a re-inserted subtree carries no server-owned attrs — revealed/visibility are stripped recursively', () => {
    const base = doc(box('p', p('x', 'X')));
    // The user's document round-tripped stale server-owned attrs (a revealed secret, an explicit visibility):
    // a re-insertion must not write them back — the server owns those keys and applies its defaults on save.
    // The scenario mirrors 'mine on an addition whose parent the other side deleted' above (x unchanged, n added).
    const edited = doc({
      type: 'blockquote',
      attrs: { id: 'p', visibility: 'dm', revealed: true },
      content: [
        { type: 'paragraph', attrs: { id: 'x', visibility: 'dm', revealed: true }, content: [{ type: 'text', text: 'X' }] },
        { type: 'paragraph', attrs: { id: 'n', revealed: true }, content: [{ type: 'text', text: 'New under p' }] },
      ],
    } as BlockNode);
    const server = doc(); // the other side deleted p
    const { player, conflicts } = setup(base, edited, server);
    expect(conflicts).toEqual(['p']);
    const resolved = resolveConflictMerge(server, edited, player, conflicts, { p: 'mine' });
    expect(resolved).not.toBeNull();
    const walk = (nodes: BlockNode[] | undefined): Record<string, unknown>[] => (nodes ?? []).flatMap((n) => [n.attrs ?? {}, ...walk(n.content)]);
    for (const attrs of walk(resolved!.content)) {
      expect(attrs).not.toHaveProperty('revealed');
      expect(attrs).not.toHaveProperty('visibility');
    }
    // The strip costs nothing else: content and position survive
    expect(texts(resolved!)).toEqual(['X New under p']);
    // And the user's document is not mutated by the strip (it clones first)
    expect((edited.content![0] as BlockNode).attrs).toHaveProperty('revealed', true);
  });
});
