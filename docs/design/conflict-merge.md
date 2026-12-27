# Edit-conflict merge — design note (release 1.7, task I4.1)

Signed decisions: **D55** (auto-rebase reach, plan OD3(a)) and **D56** (unmergeable-conflict UI and MCP behavior, plan OD4(a)). Plan: `docs/plans/1.7.md`. PRD: §10 I4.

## 1. Current behavior map (verified at `ec82400`)

- The F1.2 machinery (release 1.5) lives in `packages/blocks/src/rebase.ts`: `diffBlocksById()` (L80), `findConflicts()` (L154, incl. ancestor/descendant races), `applyPlayerDiff()` (L197), `blockLabel()` (L181).
- In the web editor (`apps/web/src/app/campaign/page-editor.ts`), a 409 in `flush()` keeps the typing on screen, re-pends the change, sets `status 'conflict'` and **stops the autosave retrying** (L422–431, L385–386).
- The auto-rebase (`rebase()`, L223) runs **only from `saveAndReload()`** (L194–203) — the live toast's "Save and reload" path. A plain autosave conflict therefore parks under the banner until the user reloads or finds the toast.
- The server gates player saves through `mergePlayerEdit` (`packages/blocks/src/project.ts:218`); DM saves are whole-document authoritative. MCP writes hit the same stale 409.

## 2. Extended auto-rebase contract (D55)

`flush()` runs the existing `rebase()` machinery on a 409, for **every** editor (DM, co-DM, player):

- The two-base loop, the typing-during-save handling, the repeated-409 retry bound (4 attempts) and the navigation guards stay exactly as F1.2 built them — no behavior change to the player path (its specs stay green unmodified).
- Non-body pending fields (title, properties, facet, details) ride along **wholesale** on the new revision, as the current rebase already does; no per-field three-way merge in this release (plan §7).
- An unmergeable conflict (blocks both sides touched) still parks everything on screen under the banner — now with the UI of §3.
- **DM-path proof required**: the machinery is editor-agnostic by construction (it diffs the editor's document against the server's document by block id), but I4.2 must prove a two-DM merge with a real test, not by reading alone — `mergePlayerEdit` applies to player saves only, and a DM rebase save is an ordinary whole-document PATCH.

## 3. Unmergeable-conflict UI (D56)

The conflict banner gains a per-block **yours/theirs** view:

- Each conflicting block (named via `blockLabel`) renders both versions side by side using the existing pure diff (`apps/web/src/app/campaign/history-diff.ts` — line/word diff, no new diff engine).
- Per block: **choose mine** / **choose theirs**; the existing copy-to-clipboard offer (`copyMyText()`, page-editor.ts:337) stays.
- Resolving every block clears the conflict and saves; until then the autosave stays stopped (current behavior preserved — a conflict is never saved over).
- Phone (390 px): the two versions stack vertically; targets ≥ 44 px; axe clean.

## 4. MCP behavior (D56)

No server change. Assistant writes keep the **honest 409**; the tool description states the contract — re-read the page, re-apply the intended edit onto the fresh revision, retry. No server-side three-way merge for assistant writes (silent-merge risk on writes nobody is watching). AppSec reviews any tool-description wording change.

## 5. Acceptance scenario (I4.2/I4.3 e2e)

`e2e/conflict-merge.spec.ts`, reusing the `e2e/rights-history.spec.ts` real-token pattern:

1. Two DM contexts edit the same page with **disjoint** blocks — the second save auto-merges, both edits present, no reload.
2. Both touch the **same** block — the banner shows yours/theirs; each choose button resolves it; the resolved document saves.
3. A DM and a real write token over `/mcp` race — the token gets the honest 409; the DM's UI is unaffected.
4. The player rebase path (F1.2) stays green — existing specs unmodified.

## 6. Out of scope

Per-field three-way merge of properties/facet; server-side auto-merge for any writer; real-time co-editing (N10, a later release).
