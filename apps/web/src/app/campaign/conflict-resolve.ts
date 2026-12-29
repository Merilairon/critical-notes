/**
 * I4.3 (D56): the pure resolution logic for an unmergeable edit conflict. The rebase parks when both sides
 * touched the same block; the banner then offers yours/theirs per block, and resolving every block saves.
 * Two pieces, both pure (no input is mutated):
 *
 * - `adjustPlayerDiff` drops the user's diff entries at the conflict ids chosen "theirs" (the other side's
 *   version already is the merged base, so dropping is all that choice needs) and keeps the "mine" entries.
 * - `repairMineChoices` honors a "mine" choice whose target the other side deleted: `applyPlayerDiff` skips
 *   entries whose target is missing from the fresh copy, which would silently lose the user's text, so the
 *   user's version is re-inserted from their document at a position mapped through surviving sibling ids.
 *   Returns null when a "mine" choice cannot be honored (the block's parent is gone from the merged
 *   document too) — the caller keeps the banner and says so honestly.
 *
 * Block matching is by `attrs.id`, the same rule the rebase diff uses.
 */
import { applyPlayerDiff, type BlockDocument, type BlockNode, type PlayerDiff } from '@cn/blocks';

export type ConflictChoice = 'mine' | 'theirs';

const idOf = (n: BlockNode): string | null => (typeof n.attrs?.id === 'string' && n.attrs.id ? (n.attrs.id as string) : null);

function cloneNode(n: BlockNode): BlockNode {
  return { ...n, attrs: n.attrs ? { ...n.attrs } : undefined, marks: n.marks ? [...n.marks] : undefined, content: n.content?.map(cloneNode) };
}

/**
 * Server-owned attrs are never set by a client save: `applyPlayerDiff` keeps the fresh copy's
 * `revealed`/`visibility` and deletes the keys when the fresh copy lacks them. A re-inserted block has no
 * fresh copy (the other side deleted it), so — mirroring that "else delete" branch — the keys are dropped
 * recursively and the server applies its defaults on save (1.7.1, G10.1 review C8). Note the semantics: a
 * "mine" re-insertion restores the block's content and position, not its old reveal/visibility state.
 */
function stripServerOwned(n: BlockNode): BlockNode {
  const clone = cloneNode(n);
  const strip = (node: BlockNode): void => {
    if (node.attrs) {
      delete node.attrs['revealed'];
      delete node.attrs['visibility'];
    }
    node.content?.forEach(strip);
  };
  strip(clone);
  return clone;
}

/** The block with this id anywhere in the document (ids are unique), or null. */
function findBlock(doc: BlockDocument, id: string): BlockNode | null {
  let found: BlockNode | null = null;
  const visit = (nodes: BlockNode[] | undefined): boolean => {
    for (const n of nodes ?? []) {
      if (idOf(n) === id) {
        found = n;
        return false;
      }
      if (!visit(n.content)) return false;
    }
    return true;
  };
  visit(doc.content);
  return found;
}

interface Location {
  /** The parent's id, null at the root. Id-less ancestors cannot be mapped and make a re-insertion unresolvable. */
  parentId: string | null;
  index: number;
  /** The parent's content list in the searched document (read-only use). */
  siblings: BlockNode[];
}

function findLocation(doc: BlockDocument, id: string): Location | null {
  let found: Location | null = null;
  const visit = (nodes: BlockNode[] | undefined, parentId: string | null): boolean => {
    const list = nodes ?? [];
    for (let i = 0; i < list.length; i++) {
      const n = list[i]!;
      if (idOf(n) === id) {
        found = { parentId, index: i, siblings: list };
        return false;
      }
      if (!visit(n.content, idOf(n))) return false;
    }
    return true;
  };
  visit(doc.content, null);
  return found;
}

/**
 * The user's diff with the entries at "theirs"-chosen conflict ids dropped. A changed block loses its own-prop
 * patch, a removed block stays (the other side's version wins), an added run under a chosen-away parent is
 * dropped. "Mine" entries and every non-conflicting entry are untouched.
 */
export function adjustPlayerDiff(player: PlayerDiff, conflicts: readonly string[], choices: Readonly<Record<string, ConflictChoice>>): PlayerDiff {
  const adjusted: PlayerDiff = {
    changed: new Map(player.changed),
    added: [...player.added],
    removed: new Set(player.removed),
    removedAll: new Set(player.removedAll),
  };
  for (const id of conflicts) {
    if (choices[id] !== 'theirs') continue;
    adjusted.changed.delete(id);
    adjusted.removed.delete(id);
    adjusted.added = adjusted.added.filter((run) => run.parentId !== id);
  }
  return adjusted;
}

/**
 * Applies the adjusted diff and honors every "mine" choice. `merged` is `applyPlayerDiff(serverBody,
 * adjustPlayerDiff(...))`; this function verifies each "mine" entry landed and re-inserts the user's version
 * from `edited` where the other side's deletion made `applyPlayerDiff` skip it. Returns null when a "mine"
 * choice cannot be honored — the caller must not save then.
 */
export function resolveConflictMerge(
  serverBody: BlockDocument,
  edited: BlockDocument,
  player: PlayerDiff,
  conflicts: readonly string[],
  choices: Readonly<Record<string, ConflictChoice>>,
): BlockDocument | null {
  const adjusted = adjustPlayerDiff(player, conflicts, choices);
  const merged = applyPlayerDiff(serverBody, adjusted);
  const mine = conflicts.filter((id) => choices[id] === 'mine');
  if (!mine.length) return merged;
  // Work on a deep copy of the merged document: the inputs are never mutated
  const doc: BlockDocument = { ...merged, content: (merged.content ?? []).map(cloneNode) };
  for (const id of mine) {
    if (player.changed.has(id)) {
      // Edited by the user: landed when the target exists (applyPlayerDiff applied the kept patch); when the
      // other side deleted the block or an ancestor, the target is missing and the version is re-inserted
      if (findBlock(doc, id)) continue;
    } else if (player.removed.has(id)) {
      // Deleted by the user: topmost removals always land; a block still present cannot be honored as-is
      if (!findBlock(doc, id)) continue;
      return null;
    } else {
      // An addition whose parent the other side deleted: the run landed iff its parent survived
      const run = player.added.find((r) => r.parentId === id);
      if (!run) continue; // no user entry at this id (defensive: findConflicts only reports real entries)
      if (run.parentId === null || findBlock(doc, run.parentId)) continue;
    }
    if (!reinsert(doc, edited, id)) return null;
  }
  return doc;
}

/**
 * Inserts the user's version of block `id` (from `edited`) into `doc` at a position mapped through surviving
 * sibling ids: after the nearest preceding sibling that exists in the target parent, else before the nearest
 * following one, else at the recorded index. Returns false when the position cannot be mapped (the parent is
 * gone from the merged document). Mutates `doc` (a private copy of the caller's).
 */
function reinsert(doc: BlockDocument, edited: BlockDocument, id: string): boolean {
  const node = findBlock(edited, id);
  const loc = findLocation(edited, id);
  if (!node || !loc) return false;
  let parentContent: BlockNode[];
  if (loc.parentId === null) {
    parentContent = (doc.content ??= []);
  } else {
    const parent = findBlock(doc, loc.parentId);
    if (!parent) return false;
    parentContent = (parent.content ??= []);
  }
  let at: number | null = null;
  for (let i = loc.index - 1; i >= 0 && at === null; i--) {
    const sid = idOf(loc.siblings[i]!);
    if (!sid) continue;
    const idx = parentContent.findIndex((n) => idOf(n) === sid);
    if (idx >= 0) at = idx + 1;
  }
  if (at === null) {
    for (let i = loc.index + 1; i < loc.siblings.length && at === null; i++) {
      const sid = idOf(loc.siblings[i]!);
      if (!sid) continue;
      const idx = parentContent.findIndex((n) => idOf(n) === sid);
      if (idx >= 0) at = idx;
    }
  }
  if (at === null) at = Math.min(loc.index, parentContent.length);
  parentContent.splice(at, 0, stripServerOwned(node));
  return true;
}
