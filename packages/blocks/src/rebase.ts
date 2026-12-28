/**
 * F1.2: rebase a player's pending body edits onto a newer revision of the page.
 *
 * The player edits the projection they loaded (the baseline). When the DM saves meanwhile (a reveal raises the
 * revision), the player's save would hit a 409. Instead the client refetches the page and rebases: the pending
 * edits are diffed against the baseline by block id and applied onto the fresh copy, so the typed text is saved
 * and the DM's new blocks appear. The result goes out as one ordinary whole-document save, so the server's
 * mergePlayerEdit keeps gating it exactly like any other player save (hidden blocks, revealed flags, forged ids).
 *
 * Blocks are matched by `attrs.id` within their own level: a block moved to another level reads as a removal
 * plus an addition, which is what preserves the move. `revealed` and `visibility` are left out of every
 * comparison and stay the fresh copy's when applying: the server is authoritative for both. Blocks without an
 * id (never saved yet) read as additions.
 */
import { type BlockDocument, type BlockNode } from './doc';
import { blockType } from './registry';

/** A player's pending body edits against the baseline they loaded. */
export interface PlayerDiff {
  /** Matched blocks whose own content the player changed: id -> the player's version (containers carry own props only). */
  changed: Map<string, BlockNode>;
  /** Runs of consecutive blocks the player added, in document order: under parentId (null = root), between the anchor siblings. */
  added: { parentId: string | null; afterId: string | null; beforeId: string | null; index: number; nodes: BlockNode[] }[];
  /** Ids in the baseline the player removed (topmost only: a removed container takes its subtree with it). */
  removed: Set<string>;
  /** Every id inside the removed subtrees (topmost included), from the baseline: ancestor/descendant races read here. */
  removedAll: Set<string>;
}

const idOf = (n: BlockNode): string | null => (typeof n.attrs?.id === 'string' && n.attrs.id ? (n.attrs.id as string) : null);
/** Container by type definition, not by current children: an emptied container is still a container. */
const isContainer = (n: BlockNode) => {
  const rule = blockType(n.type)?.content;
  return rule === 'blocks' || (typeof rule === 'object' && rule !== null);
};

/** attrs without the fields the server owns, so a round trip through the editor never reads as an edit.
 * Null-valued attrs are dropped too: the server normalizes e.g. `textAlign: null` into storage while the
 * editor omits the key on the way out, and that round trip must not read as a change either (I4.2 found
 * the hole: two editors with disjoint edits falsely conflicted on every block the other side touched). */
const ownAttrs = (n: BlockNode): Record<string, unknown> | undefined => {
  const attrs = n.attrs;
  if (!attrs) return undefined;
  const { revealed: _r, visibility: _v, ...rest } = attrs;
  const own = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== undefined));
  return Object.keys(own).length ? own : undefined;
};

/** JSON with object keys sorted, so key order never reads as a content difference. Undefined object values are
 * dropped, as JSON itself drops them: an explicit `attrs: undefined` must not read as a change against a missing key. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const record = v as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(record[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Own props of a node: type, attrs (server fields omitted) and marks; inline content included for leaf blocks. */
function ownProps(n: BlockNode): unknown {
  const base = { type: n.type, attrs: ownAttrs(n), marks: n.marks };
  return isContainer(n) ? base : { ...base, content: n.content, text: n.text };
}

const sameOwn = (a: BlockNode, b: BlockNode) => canonical(ownProps(a)) === canonical(ownProps(b));

/** Every id in a node's subtree (the node included), for ancestor/descendant conflict detection. */
function collectSubtreeIds(node: BlockNode, into: Set<string>) {
  const id = idOf(node);
  if (id) into.add(id);
  node.content?.forEach((c) => collectSubtreeIds(c, into));
}

/**
 * Diffs the player's edited document against the baseline. Additions are recorded as runs of consecutive new
 * nodes under their parent; `index` is the run's position in the edited parent (the fallback when the anchor
 * sibling is gone from the fresh copy). The anchor is the nearest preceding sibling matched in the baseline.
 */
export function diffBlocksById(base: BlockDocument | null, edited: BlockDocument): PlayerDiff {
  const diff: PlayerDiff = { changed: new Map(), added: [], removed: new Set(), removedAll: new Set() };

  const walk2 = (baseNodes: BlockNode[] | undefined, editedNodes: BlockNode[] | undefined, parentId: string | null) => {
    const b = baseNodes ?? [];
    const e = editedNodes ?? [];
    const bById = new Map<string, BlockNode>();
    for (const n of b) {
      const id = idOf(n);
      if (id) bById.set(id, n);
    }
    const paired = new Set<BlockNode>();
    const pairedEdited = new Set<BlockNode>();
    let run: { parentId: string | null; afterId: string | null; beforeId: string | null; index: number; nodes: BlockNode[] } | null = null;
    /** Closes the open run; beforeId is the matched sibling that follows it (null at the end of the level). */
    const flushRun = (beforeId: string | null) => {
      if (run) {
        run.beforeId = beforeId;
        diff.added.push(run);
      }
      run = null;
    };
    e.forEach((node, index) => {
      const id = idOf(node);
      const before = id ? bById.get(id) : undefined;
      if (before && !paired.has(before)) {
        flushRun(id);
        paired.add(before);
        pairedEdited.add(node);
        const bothContainers = isContainer(before) && isContainer(node) && before.type === node.type;
        if (!sameOwn(before, node)) {
          // Containers keep their children to be patched by id; a type change or a leaf block is replaced whole
          diff.changed.set(id as string, bothContainers ? { type: node.type, attrs: node.attrs, marks: node.marks } : node);
        }
        if (bothContainers) walk2(before.content, node.content, id);
        return;
      }
      // New at this level: never in the baseline, or moved in from another level (its old level records the removal)
      if (!run) {
        // The anchor is the nearest preceding sibling matched in the baseline; id-less siblings cannot anchor
        let afterId: string | null = null;
        for (let i = index - 1; i >= 0; i--) {
          const sibling = e[i];
          if (sibling && pairedEdited.has(sibling)) {
            afterId = idOf(sibling);
            break;
          }
        }
        run = { parentId, afterId, beforeId: null, index, nodes: [] };
      }
      run.nodes.push(node);
    });
    flushRun(null);
    for (const node of b) {
      if (paired.has(node)) continue;
      const id = idOf(node);
      // Id-less baseline nodes cannot be referenced; stored baselines always carry ids (the server assigns them)
      if (id) {
        diff.removed.add(id);
        collectSubtreeIds(node, diff.removedAll);
      }
    }
  };
  walk2(base?.content, edited.content, null);
  return diff;
}

/**
 * True when `edited` reorders same-level blocks relative to `base` — the same ids at a level in a different
 * order. diffBlocksById matches by id and records no position, so a pure reorder produces an empty diff and
 * applyPlayerDiff would silently drop it while the editor reports 'saved' (G10.1 review, major): the rebase
 * parks under the banner instead. Additions and removals interleaved with the reorder are detected too (the
 * matched ids are compared in order); a cross-level move is not a reorder (it reads as removal + addition,
 * which preserves it).
 */
export function hasSameLevelReorder(base: BlockDocument | null, edited: BlockDocument): boolean {
  const walk = (b: BlockNode[] | undefined, e: BlockNode[] | undefined): boolean => {
    const bn = b ?? [];
    const en = e ?? [];
    const bIds = bn.map((n) => idOf(n)).filter((x): x is string => !!x);
    const eIds = en.map((n) => idOf(n)).filter((x): x is string => !!x);
    const eSet = new Set(eIds);
    const bSet = new Set(bIds);
    const bPresent = bIds.filter((id) => eSet.has(id)); // the matched ids, in baseline order
    const ePresent = eIds.filter((id) => bSet.has(id)); // the same ids, in edited order
    if (bPresent.length > 1 && bPresent.some((id, i) => id !== ePresent[i])) return true;
    // Recurse into containers paired by id (same type), as diffBlocksById does
    const bById = new Map<string, BlockNode>();
    for (const n of bn) {
      const id = idOf(n);
      if (id) bById.set(id, n);
    }
    for (const n of en) {
      const id = idOf(n);
      const before = id ? bById.get(id) : undefined;
      if (before && isContainer(before) && isContainer(n) && before.type === n.type && walk(before.content, n.content)) return true;
    }
    return false;
  };
  return walk(base?.content, edited.content);
}

/**
 * Blocks both sides touched so the player's edit cannot be merged automatically. Both merely removing the same
 * block is agreement, not a conflict; additions between different parents never conflict (new ids are distinct).
 * Ancestor/descendant races count too (F1.2 QA): the other side editing inside a subtree the player removed, removing
 * a block (or an ancestor of one) the player edited, or removing the parent a player addition sits in — each would
 * otherwise silently lose one side's content.
 */
export function findConflicts(player: PlayerDiff, theirs: PlayerDiff): string[] {
  const out = new Set<string>();
  for (const id of player.changed.keys()) {
    if (theirs.changed.has(id) || theirs.removed.has(id) || theirs.removedAll.has(id)) out.add(id);
  }
  for (const id of player.removed) {
    if (theirs.changed.has(id)) out.add(id);
    for (const other of theirs.changed.keys()) {
      if (player.removedAll.has(other)) {
        out.add(id);
        break;
      }
    }
    for (const run of theirs.added) {
      if (run.parentId && player.removedAll.has(run.parentId)) {
        out.add(id);
        break;
      }
    }
  }
  for (const run of player.added) {
    if (run.parentId && theirs.removedAll.has(run.parentId)) out.add(run.parentId);
  }
  return [...out];
}

/** The first words of a block's text, for naming a conflicting block in the banner. */
export function blockLabel(node: BlockNode): string {
  const texts: string[] = [];
  const collect = (n: BlockNode) => {
    if (typeof n.text === 'string') texts.push(n.text);
    n.content?.forEach(collect);
  };
  collect(node);
  const text = texts.join(' ').replace(/\s+/g, ' ').trim();
  return text ? (text.length > 60 ? `${text.slice(0, 60)}…` : text) : node.type;
}

/**
 * Applies a player's diff onto the fresh copy. Removals first, then own-prop changes (children are patched by
 * their own ids), then additions in document order. `revealed` and `visibility` always stay the fresh copy's.
 * Pure: neither input is mutated.
 */
export function applyPlayerDiff(fresh: BlockDocument, diff: PlayerDiff): BlockDocument {
  const clone = (n: BlockNode): BlockNode => ({ ...n, attrs: n.attrs ? { ...n.attrs } : undefined, marks: n.marks ? [...n.marks] : undefined, content: n.content?.map(clone) });
  const root: BlockNode = { type: 'doc', content: (fresh.content ?? []).map(clone) };

  const findNode = (id: string): BlockNode | null => {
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
    visit(root.content);
    return found;
  };
  const findLocation = (id: string): { parent: BlockNode; index: number } | null => {
    let found: { parent: BlockNode; index: number } | null = null;
    const visit = (nodes: BlockNode[] | undefined, parent: BlockNode): boolean => {
      const list = nodes ?? [];
      for (let i = 0; i < list.length; i++) {
        const node = list[i]!;
        if (idOf(node) === id) {
          found = { parent, index: i };
          return false;
        }
        if (!visit(node.content, node)) return false;
      }
      return true;
    };
    visit(root.content, root);
    return found;
  };

  // Removals (topmost ids only, so no removed id sits inside another removed subtree)
  for (const id of diff.removed) {
    const hit = findLocation(id);
    if (hit?.parent.content) hit.parent.content.splice(hit.index, 1);
  }

  // Own-prop changes; the server-owned attrs stay the fresh copy's
  for (const [id, patch] of diff.changed) {
    const hit = findLocation(id);
    const current = hit?.parent.content?.[hit.index];
    if (!hit?.parent.content || !current) continue; // the other side removed it: a conflict the caller already reported
    const attrs: Record<string, unknown> = { ...patch.attrs };
    for (const key of ['revealed', 'visibility'] as const) {
      if (current.attrs && key in current.attrs) attrs[key] = current.attrs[key];
      else delete attrs[key];
    }
    if (isContainer(current) && isContainer(patch) && current.type === patch.type) {
      hit.parent.content[hit.index] = { ...current, type: patch.type, attrs, marks: patch.marks };
    } else {
      hit.parent.content[hit.index] = { ...clone(patch), attrs };
    }
  }

  // Additions in document order: after the anchor sibling when it survives, before the following one when the
  // anchor is gone, else at the recorded index
  for (const run of diff.added) {
    const parent = run.parentId ? findNode(run.parentId) : root;
    if (!parent) continue; // the parent itself is gone from the fresh copy
    const content = (parent.content ??= []);
    let at = run.index;
    if (run.afterId) {
      const anchor = content.findIndex((n) => idOf(n) === run.afterId);
      if (anchor >= 0) at = anchor + 1;
      else if (run.beforeId) {
        const next = content.findIndex((n) => idOf(n) === run.beforeId);
        if (next >= 0) at = next;
      }
    } else if (run.beforeId) {
      const next = content.findIndex((n) => idOf(n) === run.beforeId);
      if (next >= 0) at = next;
    }
    content.splice(Math.max(0, Math.min(at, content.length)), 0, ...run.nodes.map(clone));
  }

  return { ...fresh, content: root.content };
}
