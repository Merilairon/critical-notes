import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import type { OnDestroy} from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import {
  facetTypeFor,
  PAGE_TYPE_ICONS,
  PAGE_TYPE_LABELS,
  PAGE_TYPES,
  VISIBILITY_VALUES,
  type BlockDoc,
  type PageDto,
  type PageType,
  type PageVisibility,
  type UpdatePageInput,
} from '@cn/shared';
import { firstValueFrom } from 'rxjs';
import { applyPlayerDiff, blockLabel, diffBlocksById, findConflicts, hasSameLevelReorder, type BlockDocument, type BlockNode, type PlayerDiff } from '@cn/blocks';
import { BlockView } from '../blocks/block-view';
import { errorMessage } from '../core/http.interceptor';
import { LayoutService } from '../core/layout.service';
import { pageTitle } from '../core/page-title';
import { BlockEditor } from '../editor/block-editor';
import { AutosizeTitle, singleLine } from './autosize-title';
import { CharacterSheet } from './character/sheet';
import { pcDigest } from './facet-digest';
import { BacklinksPanel } from './backlinks-panel';
import { CampaignStore } from './campaign.store';
import { resolveConflictMerge, type ConflictChoice } from './conflict-resolve';
import { HistoryPanel, type HistoryPrepared } from './history-panel';
import { diffLines, type DiffLine } from './history-diff';
import { FacetForm } from './facet-form';
import { blockIdsOf, LiveService } from './live/live.service';
import { NpcStatblock } from './npc-statblock';
import { PropertiesPanel } from './properties-panel';
import { PageTemplateDialog } from '../templates/page-template-dialog';

const SAVE_DELAY = 700;
const NO_IDS: readonly string[] = [];

const VISIBILITY_LABELS: Record<PageVisibility, string> = { dm: 'DM only', all: 'All players', selected: 'Selected players' };

@Component({
  selector: 'cn-page-editor',
  imports: [RouterLink, AutosizeTitle, BlockEditor, BlockView, CharacterSheet, FacetForm, NpcStatblock, PropertiesPanel, BacklinksPanel, PageTemplateDialog, HistoryPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './page-editor.html',
})
export class PageEditor implements OnDestroy {
  readonly pageId = input.required<string>();
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  protected readonly store = inject(CampaignStore);
  protected readonly live = inject(LiveService, { optional: true });
  /** Block ids a player was just shown ("New" highlight), from the live stream. */
  protected readonly newBlockIds = computed(() => this.live?.newBlocks()[this.pageId()] ?? NO_IDS);

  protected readonly page = signal<PageDto | null>(null);
  /** The document last loaded from the server (input to the editor; edits are not fed back). */
  protected readonly loadedDoc = signal<BlockDoc | null>(null);
  /** The server state the editor's document is based on (every load and every successful save): the rebase baseline. */
  private readonly baselineDoc = signal<BlockDoc | null>(null);
  /** Set while a rebase runs, so the debounced save waits instead of firing a stale PATCH into it. */
  protected readonly rebasing = signal(false);
  /** Ids of the blocks both sides changed (an unmergeable conflict): named in the banner and offered as copy. */
  protected readonly conflictIds = signal<string[]>([]);
  /** The server document at conflict time: the "theirs" side of the banner's per-block view and the merge base when resolving (I4.3). */
  private readonly conflictTheirs = signal<BlockDoc | null>(null);
  /** The revision `conflictTheirs` was captured at: choices are only valid against that theirs (1.7.1, C5). */
  private readonly conflictTheirsRevision = signal<number | null>(null);
  /** The per-block choices made in the banner (I4.3, D56); once every conflicting block has one, the rebase re-runs with them applied. */
  protected readonly conflictChoices = signal<Record<string, ConflictChoice>>({});
  /** An honest note in the banner, e.g. when a choice cannot be applied automatically. */
  protected readonly conflictNote = signal('');
  /** Set when the rebase parked for a reason with no per-block view (a same-level reorder, G10.1 review):
   *  the banner shows this text and Reload takes the other side's version deliberately. */
  protected readonly parkedReason = signal('');
  /** The banner's per-block yours/theirs view (I4.3, D56): both versions' text, the word diff marking what changed. */
  protected readonly conflictBlocks = computed(() => {
    const ids = this.conflictIds();
    if (!ids.length) return [];
    const mine = this.page()?.body as BlockDocument | null;
    const theirs = this.conflictTheirs() as BlockDocument | null;
    const baseline = this.baselineDoc() as BlockDocument | null;
    const choices = this.conflictChoices();
    return ids.map((id) => {
      const myNode = mine ? findBlock(mine, id) : null;
      const theirNode = theirs ? findBlock(theirs, id) : null;
      const labelNode = myNode ?? theirNode ?? (baseline ? findBlock(baseline, id) : null);
      // The diff runs from their text to mine: removed lines are theirs-only, added lines are mine-only
      const lines = myNode && theirNode ? diffLines(blockText(theirNode), blockText(myNode)) : [];
      const view = (keep: (l: DiffLine) => boolean) => lines.filter(keep).map((l) => ({ parts: l.parts, added: l.kind === 'added', removed: l.kind === 'removed' }));
      return {
        id,
        label: labelNode ? blockLabel(labelNode) : id,
        mine: myNode ? view((l) => l.kind !== 'removed') : [],
        theirs: theirNode ? view((l) => l.kind !== 'added') : [],
        mineMissing: !myNode,
        theirsMissing: !theirNode,
        choice: choices[id] as ConflictChoice | undefined,
      };
    });
  });
  protected readonly copied = signal(false);
  protected readonly status = signal<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>('idle');
  protected readonly error = signal('');
  protected readonly deleting = signal(false);
  protected readonly notFound = signal(false);
  /** Increments after each successful save (refreshes backlinks). */
  protected readonly savedCount = signal(0);
  /** The page as a player would receive it (server-side projection), while previewing. */
  protected readonly playerView = signal<PageDto | null>(null);
  protected readonly previewing = signal(false);
  protected readonly showProps = signal(false);
  protected readonly applying = signal(false);
  protected readonly historyOpen = signal(false);
  /** A history restore is writing: the debounced autosave waits. */
  private readonly historyBusy = signal(false);
  /** Restores writing right now. A restore outlives its panel (Close, another page, the preview), so the flag is counted, not reset on close. */
  private busyCount = 0;
  private busyDone: (() => void) | null = null;
  /** Resolves when no restore is writing. A reopened panel waits on it, so its PATCH never races the earlier restore's POST. */
  private restoreSettled: Promise<void> = Promise.resolve();
  private readonly historyBtn = viewChild<ElementRef<HTMLElement>>('historyBtn');
  private readonly layout = inject(LayoutService);
  /** On a phone (portrait, or short landscape) the character sheet is a collapsible section; otherwise it is always open. */
  protected readonly collapsible = this.layout.phone;
  protected readonly sheetOpen = signal(false);
  /** One line for the collapsed sheet of a character: HP, AC and speed. */
  protected readonly digest = computed(() => (this.page()?.type === 'pc' ? pcDigest(this.page()?.facet) : ''));
  protected readonly canEdit = computed(() => {
    const p = this.page();
    return !!p && this.store.canEdit(p);
  });
  protected readonly hasProps = computed(() => Object.keys(this.page()?.props ?? {}).length > 0);
  protected readonly players = computed(() => this.store.members().filter((m) => m.role === 'player'));

  protected readonly types = PAGE_TYPES;
  protected readonly typeLabels = PAGE_TYPE_LABELS;
  protected readonly icons = PAGE_TYPE_ICONS;
  protected readonly visibilities = VISIBILITY_VALUES;
  protected readonly visibilityLabels = VISIBILITY_LABELS;
  protected readonly facetType = computed(() => (this.page() ? facetTypeFor(this.page()!.type) : null));
  protected readonly breadcrumbs = computed(() => (this.page() ? this.store.ancestors(this.page()!.id) : []));
  protected readonly children = computed(() => (this.page() ? (this.store.childrenOf().get(this.page()!.id) ?? []) : []));

  protected readonly shareUndo = signal<{ pageId: string; visibility: PageVisibility; viewers: string[]; text: string } | null>(null);
  private shareTimer: ReturnType<typeof setTimeout> | undefined;
  private pending: Omit<UpdatePageInput, 'revision'> = {};
  /** The page the pending edits belong to; edits scoped to another page are discarded, never saved onto it. */
  private pendingPageId: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private readonly editor = viewChild(BlockEditor);

  constructor() {
    effect(() => {
      const id = this.pageId();
      // Only the route id is a dependency: flush() and load() read and write page state
      untracked(() => void this.flush().finally(() => this.load(id)));
    });
    // The live stream refreshes this page through this handle, and never over unsaved edits
    effect((onCleanup) => {
      const live = this.live;
      const id = this.pageId();
      if (!live) return;
      untracked(() =>
        live.registerOpen({
          id,
          // The rebase empties pending and never sets saving, so it must count as dirty itself: a live event mid-rebase
          // takes the toast path instead of applyLive swapping the documents out from under the merge (F1.2 QA)
          isDirty: () => this.rebasing() || Object.keys(this.pending).length > 0 || this.saving !== null || this.status() === 'saving',
          // Only the page that is really loaded is a baseline: while loading, after a failed load or right after navigating, `page()` is null or the previous page
          blockIds: () => (this.page()?.id === id ? blockIdsOf(this.page()?.body) : undefined),
          apply: (page) => this.applyLive(page),
          reload: () => void this.saveAndReload(id),
        }),
      );
      onCleanup(() => live.unregisterOpen(id));
    });
    effect(() => {
      const p = this.page();
      if (p) this.title.setTitle(pageTitle(p.title, this.store.campaign()?.name));
    });
    // Game masters choose who sees "selected" pages and who plays a character
    effect(() => {
      if (this.store.isGm() && this.store.id()) untracked(() => void this.store.loadMembers().catch(() => undefined));
    });
  }

  private async load(id: string) {
    this.clearShare();
    this.notFound.set(false);
    this.previewing.set(false);
    this.historyOpen.set(false);
    this.playerView.set(null);
    // Pending edits scoped to another page cannot be saved onto this one (navigation raced a save or a rebase)
    if (this.pendingPageId !== null && this.pendingPageId !== id) {
      this.pending = {};
      this.pendingPageId = null;
    }
    try {
      const page = await firstValueFrom(this.http.get<PageDto>(`/api/campaigns/${this.store.id()}/pages/${id}`));
      this.page.set(page);
      this.loadedDoc.set(page.body);
      this.baselineDoc.set(page.body);
      this.clearConflict();
      this.showProps.set(Object.keys(page.props).length > 0);
      this.status.set('idle');
    } catch {
      this.page.set(null);
      this.notFound.set(true);
    }
  }

  /**
   * "Save and reload" from the live toast: save the pending edit first, and only reload when that worked. A save
   * that hits a conflict (the DM changed the page) rebases inline inside flush() since I4.2 (D55) — the pending
   * edits are merged onto the newer revision (F1.2), so the typing is saved and the new blocks appear; flush()
   * reports that a rebase took over and there is nothing left to reload. An unmergeable conflict keeps the text
   * on screen under the banner, which names the blocks and offers copy.
   */
  protected async saveAndReload(id: string) {
    // Typing during a save lands in a new pending change: save again until nothing is left, so no edit is dropped or sent late
    do {
      const rebased = await this.flush();
      if (this.status() === 'error') return;
      if (rebased) return;
    } while (Object.keys(this.pending).length);
    clearTimeout(this.timer);
    await this.load(id);
  }

  /**
   * F1.2: merge the pending edits onto the newer revision instead of losing them to a 409. Refetches the page, diffs the
   * editor's document against the baseline by block id, and applies that diff onto the fresh copy; the result goes out as
   * one ordinary save (the server's player merge keeps gating it). Non-body pending changes (properties, details, title)
   * ride along on the new revision. A block both sides changed cannot be merged: everything stays pending and on screen,
   * the banner names the blocks and offers copy.
   *
   * The loop keeps two bases: `base` is the editor document the pending diff is computed against (the baseline first,
   * then the previous editor document, so typing during a save diffs as only the new keystrokes), and `theirsBase` is
   * the document the conflict check compares the server against (the baseline first, then that same editor document,
   * so every DM change the player's keystrokes are not based on still reads as a conflict). `server` is the latest
   * known server state; a 409 refetches it without moving either base. This matters because the editor still shows
   * the old document while a save is in flight: diffing it against the new server state would read the DM's new
   * blocks as player deletions.
   */
  protected async rebase(id: string) {
    if (this.rebasing()) return;
    this.rebasing.set(true);
    clearTimeout(this.timer);
    // The body is merged from the editor's current document; only the non-body fields are carried as pending changes
    const carried: Omit<UpdatePageInput, 'revision' | 'body'> = {};
    const takeNonBody = () => {
      const { body: _body, facet, props, ...fields } = this.pending;
      this.pending = {};
      this.pendingPageId = null;
      Object.assign(carried, fields);
      if (facet) carried.facet = { ...(carried.facet ?? {}), ...facet };
      if (props) carried.props = { ...(carried.props ?? {}), ...props };
    };
    takeNonBody();
    const restore = (body: BlockDoc | null | undefined) => {
      // The carried edits belong to the page this rebase started on: they go back as pending only while that page
      // is still the loaded one. Once the user navigated away they are dropped, never merged into the new page's
      // pending (the same rule flush() applies to a late answer: the old page's change cannot be put back as
      // pending on the new one).
      if (this.page()?.id !== id) return;
      this.pending = mergeChanges(body ? { ...carried, body } : carried, this.pending);
      this.pendingPageId = id;
    };
    try {
      let server = await firstValueFrom(this.http.get<PageDto>(`/api/campaigns/${this.store.id()}/pages/${id}`));
      // Whether the current `server` is our own successful save (the typedDuring second pass) rather than a
      // refetch: the C5 stale-choices check must not fire on a revision our own save moved (review minor).
      let ownSave = false;
      let base = this.baselineDoc();
      let theirsBase = base;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (this.page()?.id !== id) {
          // Navigated away mid-rebase: the carried edits belong to the old page and are dropped (restore()
          // checks the page id for exactly this case); the in-flight save, if any, still targets the old URL.
          return;
        }
        const edited = this.page()?.body;
        if (!base || !edited || !server.body) {
          // Nothing typed to merge: adopt the fresh copy like a plain reload, keeping the carried non-body edits
          // pending (not the body: re-pending the old editor document would write it back over the fresh copy)
          restore(null);
          this.page.set(server);
          this.loadedDoc.set(server.body);
          this.baselineDoc.set(server.body);
          this.status.set('idle');
          this.store.patchSummary(server);
          return;
        }
        if (hasSameLevelReorder(base as BlockDocument, edited as BlockDocument)) {
          // G10.1 review (major): diffBlocksById matches by id and records no position, so a same-level
          // reorder yields an empty diff and applyPlayerDiff would silently drop it while reporting
          // 'saved'. Park instead: the typing stays on screen and Reload deliberately takes the other
          // side's version (D55's unmergeable-conflict shape — there is no per-block choice for an order).
          restore(edited);
          // Clear any per-block banner state from an earlier park first (review minor): lingering choices
          // would otherwise feed the C5 stale-choices check on a later rebase.
          this.clearConflict();
          this.parkedReason.set(
            'Your block order cannot be merged with the other side’s changes automatically. Your text is still on screen — copy it now if you want to keep it: Reload page discards it and takes the other side’s version.',
          );
          this.status.set('conflict');
          return;
        }
        const player = diffBlocksById(base as BlockDocument, edited as BlockDocument);
        const theirs: PlayerDiff = theirsBase
          ? diffBlocksById(theirsBase as BlockDocument, server.body as BlockDocument)
          : { changed: new Map<string, BlockNode>(), added: [], removed: new Set<string>(), removedAll: new Set<string>() };
        const conflicts = findConflicts(player, theirs);
        const choices = this.conflictChoices();
        // 1.7.1 (C5): choices are only valid against the theirs the banner displayed. If the refetch moved
        // past the capture revision, every made choice is stale — re-park with the fresh theirs and cleared
        // choices instead of applying choices against a version the user never saw. Skipped when `server` is
        // our own save (the typedDuring second pass): that revision moved because we saved, not because the
        // other side did, and the normal parking branch below preserves still-valid choices.
        if (!ownSave && conflicts.length && Object.keys(choices).length && this.conflictTheirsRevision() !== null && server.revision !== this.conflictTheirsRevision()) {
          restore(edited);
          this.conflictIds.set(conflicts);
          this.conflictTheirs.set(server.body);
          this.conflictTheirsRevision.set(server.revision);
          this.conflictChoices.set({});
          this.conflictNote.set('The other side saved again while you were choosing — the versions below are newer. Review them and choose again.');
          this.status.set('conflict');
          return;
        }
        if (conflicts.some((id) => !choices[id])) {
          // Unmergeable, or not every block has a choice yet: put everything back as pending, keep the text on
          // screen, and show the banner's per-block yours/theirs view (I4.3, D56)
          restore(edited);
          this.conflictIds.set(conflicts);
          this.conflictTheirs.set(server.body);
          this.conflictTheirsRevision.set(server.revision);
          // Choices for blocks that are no longer conflicts are dropped; the rest stay for the banner
          this.conflictChoices.set(Object.fromEntries(conflicts.filter((id) => choices[id]).map((id) => [id, choices[id]!])));
          this.status.set('conflict');
          return;
        }
        let merged: BlockDoc;
        if (conflicts.length) {
          // Every conflicting block has a choice (I4.3, D56): merge with the choices applied. A "mine" choice
          // whose target the other side deleted is re-inserted from the editor's document; when a choice cannot
          // be honored the banner stays and says so — nothing is saved over.
          const resolved = resolveConflictMerge(server.body as BlockDocument, edited as BlockDocument, player, conflicts, choices);
          if (!resolved) {
            restore(edited);
            this.conflictIds.set(conflicts);
            this.conflictTheirs.set(server.body);
            this.conflictTheirsRevision.set(server.revision);
            this.conflictNote.set('One of your choices cannot be applied automatically: its parent block was deleted on the other side. Choose the other version for that block, or copy your text and reload.');
            this.status.set('conflict');
            return;
          }
          merged = resolved as BlockDoc;
        } else {
          merged = applyPlayerDiff(server.body as BlockDocument, player) as BlockDoc;
        }
        takeNonBody();
        let saved: PageDto;
        try {
          saved = await firstValueFrom(
            this.http.patch<PageDto>(`/api/campaigns/${this.store.id()}/pages/${id}`, { ...carried, body: merged, revision: server.revision }),
          );
        } catch (err) {
          if (err instanceof HttpErrorResponse && err.status === 409 && attempt < 3) {
            // Someone else saved between the refetch and this save: refetch and merge onto the newer copy.
            // theirsBase stays: the conflict check must still see every DM change since the player's diff base.
            server = await firstValueFrom(this.http.get<PageDto>(`/api/campaigns/${this.store.id()}/pages/${id}`));
            ownSave = false;
            continue;
          }
          throw err;
        }
        // The user may have navigated away while the save was in flight: a late answer for the old page must not
        // overwrite the new one's state (the same rule flush() applies)
        if (this.page()?.id !== id) return;
        this.store.patchSummary(saved);
        this.baselineDoc.set(saved.body);
        const typedDuring = this.page()?.body !== edited || Object.keys(this.pending).length > 0;
        if (!typedDuring) {
          // Adopt the merged document: the editor shows it (the new blocks appear) and the baseline moves to it
          this.page.set(saved);
          this.loadedDoc.set(saved.body);
          this.clearConflict();
          this.status.set('saved');
          this.savedCount.update((n) => n + 1);
          return;
        }
        // Typing during the save: diff only the new keystrokes (against the editor document we just saved from)
        // and apply them onto the server state this save produced. theirsBase moves to that same editor document,
        // so the conflict check still sees every DM change the player's keystrokes are not based on.
        theirsBase = edited;
        server = saved;
        ownSave = true;
        base = edited;
      }
      // Repeated misses (someone saves continuously): put everything back and show the banner — only while the
      // page this rebase started on is still the loaded one; a late failure belongs to the old page, not the new.
      // The banner state is cleared first (G10.1 review): stale conflict ids would make Reload take the
      // discard branch and drop the re-pended typing instead of re-attempting the merge.
      if (this.page()?.id === id) {
        this.clearConflict();
        restore(this.page()?.body);
        this.status.set('conflict');
      }
    } catch (err) {
      if (this.page()?.id === id) {
        restore(this.page()?.body);
        this.status.set('error');
        this.error.set(errorMessage(err));
      }
    } finally {
      this.rebasing.set(false);
    }
  }

  /** Copies the player's version of the conflicting blocks to the clipboard (the banner's copy offer). */
  protected async copyMyText() {
    const body = this.page()?.body as BlockDocument | null;
    if (!body) return;
    // 1.7.1 (C9): the parked state (no per-block conflicts — e.g. an unmergeable block order) has no ids to
    // copy, so the offer falls back to the whole document; the parked copy says Reload discards the text.
    const ids = this.conflictIds();
    const text = ids.length
      ? ids
          .map((id) => {
            const node = findBlock(body, id);
            return node ? blockText(node) : '';
          })
          .filter(Boolean)
          .join('\n\n')
      : wholeDocText(body);
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.error.set('Copy failed: select the text and copy it by hand.');
    }
  }

  /** Clears the banner's conflict state: the ids, the theirs document, the choices, the note and any parked reason. */
  private clearConflict() {
    this.conflictIds.set([]);
    this.conflictTheirs.set(null);
    this.conflictTheirsRevision.set(null);
    this.conflictChoices.set({});
    this.conflictNote.set('');
    this.parkedReason.set('');
  }

  /**
   * A banner choice (I4.3, D56): keep my version or the other side's for one conflicting block. Once every
   * conflicting block has a choice, the rebase re-runs with the choices applied and saves the resolved
   * document; until then the autosave stays stopped (a conflict is never saved over).
   */
  protected async chooseConflict(id: string, choice: ConflictChoice) {
    // 1.7.1 (C4): a rebase already in flight owns the banner — a choice made now would be applied against
    // a theirs the in-flight rebase has already moved past.
    if (this.rebasing()) return;
    this.conflictChoices.update((m) => ({ ...m, [id]: choice }));
    this.conflictNote.set('');
    const ids = this.conflictIds();
    if (ids.length && ids.every((i) => this.conflictChoices()[i])) {
      await this.rebase(this.pageId());
    }
  }

  /** A fresher copy from the live stream: adopt it (the caller checked that nothing is unsaved). */
  private applyLive(page: PageDto) {
    if (page.id !== this.page()?.id) return;
    this.page.set(page);
    this.loadedDoc.set(page.body);
    this.baselineDoc.set(page.body);
    this.store.patchSummary(page);
  }

  /** Queue a change; saves are debounced and merged. */
  protected queue(change: Omit<UpdatePageInput, 'revision'>, immediate = false) {
    const p = this.page();
    if (!p) return;
    this.pending = mergeChanges(this.pending, change);
    this.pendingPageId = p.id;
    // Reflect summary changes immediately in the UI
    const local: Partial<PageDto> = {};
    if (change.title !== undefined) local.title = change.title;
    if (change.icon !== undefined) local.icon = change.icon;
    if (change.visibility !== undefined) local.visibility = change.visibility;
    if (change.tags !== undefined) local.tags = change.tags;
    if (change.facet) local.facet = { ...(p.facet ?? {}), ...change.facet };
    if (change.props) local.props = withoutNulls({ ...p.props, ...change.props });
    if (Object.keys(local).length) this.page.set({ ...p, ...local });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.autoFlush(), immediate ? 0 : SAVE_DELAY);
  }

  /** The debounced save. Held back while a history restore is writing: the restore decides what happens to the typing (see `adoptHistory`). */
  private autoFlush() {
    // A conflict cannot be saved over: do not retry a doomed PATCH on every keystroke. A rebase owns the save while it runs.
    if (this.historyBusy() || this.rebasing() || this.status() === 'conflict') return;
    void this.flush();
  }

  private async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.rebasing()) return false; // the rebase owns the save while it runs (F1.2 QA)
    if (this.saving) await this.saving;
    if (this.rebasing()) return false; // G10.1 review: a rebase may have started while this flush waited
    const p = this.page();
    if (!p || !Object.keys(this.pending).length) return false;
    if (this.pendingPageId !== p.id) {
      // The pending edits belong to another page (navigation raced a save): they cannot be saved onto this one
      this.pending = {};
      this.pendingPageId = null;
      return false;
    }
    const change = this.pending;
    this.pending = {};
    this.pendingPageId = null;
    this.status.set('saving');
    let conflicted = false;
    this.saving = (async () => {
      try {
        const saved = await firstValueFrom(this.http.patch<PageDto>(`/api/campaigns/${this.store.id()}/pages/${p.id}`, { ...change, revision: p.revision }));
        this.store.patchSummary(saved);
        // The editor may show another page by now: a late answer for the old one must not overwrite it —
        // including its rebase baseline (G10.1 review, major: a poisoned baseline made the next page's
        // rebase read every block as an addition and duplicate them into the saved document)
        if (this.page()?.id !== p.id) return;
        this.baselineDoc.set(saved.body);
        this.clearConflict();
        // Keep local unsaved edits (e.g. typing during the request) and adopt the server's state otherwise
        this.page.set({ ...saved, body: this.page()?.body ?? saved.body });
        this.status.set('saved');
        this.savedCount.update((n) => n + 1);
      } catch (err) {
        // The change belongs to the old page: it cannot be put back as pending on the new one
        if (this.page()?.id !== p.id) return;
        // `change` is older than whatever was typed since: re-pend it either way
        this.pending = mergeChanges(change, this.pending);
        this.pendingPageId = p.id;
        if (err instanceof HttpErrorResponse && err.status === 409) {
          // I4.2 (D55): a conflicting autosave merges instead of parking under the banner — the rebase runs
          // as soon as this save frame finishes, for every editor (DM, co-DM, player)
          conflicted = true;
        } else {
          this.status.set('error');
          this.error.set(errorMessage(err));
        }
      } finally {
        this.saving = null;
      }
    })();
    await this.saving;
    if (conflicted) {
      // The 409 path is taken over by the rebase machinery (I4.2). When the page changed under the save the
      // rebase is skipped — the route effect's load owns the new page — but the caller must still not reload
      // the old id over it, so the takeover is reported either way.
      if (this.page()?.id === p.id) await this.rebase(p.id);
      return true;
    }
    return false;
  }

  /** Saves pending edits first, so a reveal save carries only the reveal (the live-event detector ignores a block edited in the same save). */
  protected readonly beforeReveal = async () => {
    await this.flush();
  };

  /** A one-click action (reveal) saves now instead of after the debounce; true only when the save succeeded. */
  protected readonly commit = async (): Promise<boolean> => {
    await this.flush();
    return this.status() === 'saved';
  };

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private shareFocused = false;

  private clearShare() {
    clearTimeout(this.shareTimer);
    this.shareUndo.set(null);
  }

  protected onShareFocus(inside: boolean) {
    this.shareFocused = inside;
  }

  /** Handout "Share now": visible to all players, or to chosen players, with an Undo shown once the save worked. */
  protected async shareNow(to: 'all' | 'selected') {
    const p = this.page();
    if (!p) return;
    this.clearShare();
    await this.restoreSettled;
    await this.flush();
    const prev = { pageId: p.id, visibility: p.visibility, viewers: [...p.viewers] };
    if (!(await this.saveVisibility(p.id, to, to === 'all' ? [] : p.viewers, prev))) return;
    this.shareUndo.set({ ...prev, text: to === 'all' ? 'Shared with all players' : 'Shared with chosen players: pick who below' });
    // The auto-dismiss waits while the notice has keyboard focus
    const tick = () => {
      if (this.shareFocused) this.shareTimer = setTimeout(tick, 5000);
      else this.shareUndo.set(null);
    };
    this.shareTimer = setTimeout(tick, 15000);
  }

  /** Saves a visibility change at once. If the save fails (error or conflict) the page model goes back to `back`, so the screen never shows a share the server does not have. */
  private async saveVisibility(pageId: string, visibility: PageVisibility, viewers: string[], back: { visibility: PageVisibility; viewers: string[] }): Promise<boolean> {
    this.queue({ visibility, viewers }, true);
    await this.flush();
    if (this.page()?.id !== pageId) return false;
    if (this.status() === 'saved') return true;
    const { visibility: _v, viewers: _w, ...rest } = this.pending;
    this.pending = rest;
    const p = this.page();
    if (p) this.page.set({ ...p, visibility: back.visibility, viewers: back.viewers });
    const summary = this.page();
    if (summary) this.store.patchSummary(summary);
    return false;
  }

  protected async undoShare() {
    const u = this.shareUndo();
    this.clearShare();
    this.shareFocused = false;
    if (!u || this.page()?.id !== u.pageId) return;
    const now = this.page();
    if (now) void this.saveVisibility(u.pageId, u.visibility, u.viewers, { visibility: now.visibility, viewers: [...now.viewers] });
    // The focused Undo button is gone: focus moves to the share buttons
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[aria-label="Share this handout"] button, textarea[aria-label="Page title"]')?.focus());
  }

  protected onBody(doc: BlockDoc) {
    this.editor()?.markLoaded(doc);
    const p = this.page();
    if (p) this.page.set({ ...p, body: doc });
    this.queue({ body: doc });
  }

  protected onTitle(value: string) {
    this.queue({ title: singleLine(value).trim() ? singleLine(value) : 'Untitled' });
  }

  /** On a phone the choice is remembered for the page; the always-open sheet does not count as a choice. */
  protected onSheetToggle(open: boolean) {
    if (this.collapsible()) this.sheetOpen.set(open);
  }

  protected setType(type: string) {
    this.queue({ type: type as PageType }, true);
  }

  protected addTag(input: HTMLInputElement) {
    const tag = input.value.trim().toLowerCase();
    input.value = '';
    const p = this.page();
    if (!tag || !p || p.tags.includes(tag)) return;
    this.queue({ tags: [...p.tags, tag].sort() }, true);
  }

  protected removeTag(tag: string) {
    const p = this.page();
    if (p) this.queue({ tags: p.tags.filter((t) => t !== tag) }, true);
  }

  protected onFacet(change: Record<string, unknown>) {
    this.queue({ facet: change }, true);
  }

  protected toggleViewer(userId: string, on: boolean) {
    const p = this.page();
    if (!p) return;
    const viewers = on ? [...new Set([...p.viewers, userId])] : p.viewers.filter((v) => v !== userId);
    this.page.set({ ...p, viewers });
    this.queue({ viewers }, true);
  }

  protected onProps(change: Record<string, unknown>) {
    this.queue({ props: change }, true);
  }

  protected async togglePreview() {
    if (this.previewing()) {
      this.previewing.set(false);
      return;
    }
    const p = this.page();
    if (!p) return;
    await this.restoreSettled;
    await this.flush();
    this.historyOpen.set(false);
    try {
      this.playerView.set(await firstValueFrom(this.http.get<PageDto>(`/api/campaigns/${this.store.id()}/pages/${p.id}`, { params: { as: 'player' } })));
      this.previewing.set(true);
    } catch (err) {
      this.status.set('error');
      this.error.set(errorMessage(err));
    }
  }

  protected toggleHistory() {
    if (this.historyOpen()) this.closeHistory();
    else this.historyOpen.set(true);
  }

  protected closeHistory() {
    this.historyOpen.set(false);
    setTimeout(() => this.historyBtn()?.nativeElement.focus());
  }

  /** The History panel restores over the saved page: save pending edits first and report the revision. */
  protected readonly prepareHistory = async (): Promise<HistoryPrepared> => {
    await this.restoreSettled;
    await this.flush();
    const ok = this.status() !== 'conflict' && this.status() !== 'error';
    return { ok, revision: this.page()?.revision ?? 0 };
  };

  /** The panel's restore starts or ends. When it ends without a conflict, typing that waited is saved. */
  protected readonly onHistoryBusy = (busy: boolean): void => {
    if (busy) {
      if (this.busyCount++ === 0) this.restoreSettled = new Promise<void>((resolve) => (this.busyDone = resolve));
    } else if (this.busyCount > 0 && --this.busyCount === 0) {
      this.busyDone?.();
      this.busyDone = null;
    }
    this.historyBusy.set(this.busyCount > 0);
    if (!busy && this.status() !== 'conflict' && Object.keys(this.pending).length) this.autoFlush();
  };

  /**
   * A restore (or the newer page after a stale restore) replaces what the editor shows. Returns false, changing nothing, when the
   * editor holds typing that is not saved (pending or being saved): it stays on screen under the conflict banner and the GM
   * reloads on purpose. The panel says so.
   */
  protected readonly adoptHistory = (page: PageDto): boolean => {
    if (page.id !== this.page()?.id) return true;
    // A rebase empties pending and never sets saving, so it must count as unsaved work itself (F1.2 QA; the
    // guard matters more since I4.2 lets every autosave 409 start a rebase)
    if (Object.keys(this.pending).length || this.saving || this.rebasing()) {
      clearTimeout(this.timer);
      this.status.set('conflict');
      return false;
    }
    this.page.set(page);
    this.loadedDoc.set(page.body);
    this.baselineDoc.set(page.body);
    this.showProps.set(Object.keys(page.props).length > 0);
    this.status.set('idle');
    this.store.patchSummary(page);
    this.savedCount.update((n) => n + 1);
    return true;
  };

  protected async openApply() {
    await this.flush();
    this.applying.set(true);
  }

  /** A template was applied on the server: show the new content and properties. */
  protected async applied(page: PageDto) {
    this.applying.set(false);
    await this.store.reloadProperties();
    this.page.set(page);
    this.loadedDoc.set(page.body);
    this.baselineDoc.set(page.body);
    this.showProps.set(Object.keys(page.props).length > 0);
    this.store.patchSummary(page);
  }

  protected replacePage(page: PageDto) {
    this.page.set(page);
    // The replace is a fresh document: the baseline moves with it, or a later rebase would diff against the
    // pre-replace document and read every block as changed (F1.2 QA)
    this.loadedDoc.set(page.body);
    this.baselineDoc.set(page.body);
    this.store.patchSummary(page);
  }

  /**
   * The banner's Reload page button. A mergeable conflict (a plain 409) rebases: the pending edits are merged onto the
   * newer revision instead of being discarded (F1.2). An unmergeable one (the banner names the blocks and offered
   * copy, or parked with a reason such as a same-level reorder) discards deliberately, as the old button did.
   */
  protected async reloadAfterConflict() {
    // A rebase in flight owns the banner (C4, extended to Reload by the 1.7.1 review): reloading mid-rebase
    // would clear the banner state and pending while the loop continues, resurrecting discarded edits.
    if (this.rebasing()) return;
    // A per-block conflict or a parked reorder: Reload deliberately takes the other side's version.
    // A plain mergeable 409 rebases instead (F1.2).
    if (this.conflictIds().length || this.parkedReason()) {
      this.clearConflict();
      this.pending = {};
      this.pendingPageId = null;
      clearTimeout(this.timer);
      await this.load(this.pageId());
      return;
    }
    await this.rebase(this.pageId());
  }

  protected async addSubpage() {
    const p = this.page();
    if (!p) return;
    await this.restoreSettled;
    await this.flush();
    const child = await this.store.createPage({ title: 'Untitled', parentId: p.id });
    await this.router.navigate(['/c', this.store.id(), 'p', child.id]);
  }

  protected async remove() {
    const p = this.page();
    // No confirm: the "Deleted · Undo" toast and the 30-day trash make this recoverable
    if (!p || this.deleting()) return;
    this.deleting.set(true);
    clearTimeout(this.timer);
    this.pending = {};
    this.pendingPageId = null;
    try {
      await this.store.deletePage(p.id);
    } catch (err) {
      // deletePage offers Undo before it reloads: only a failed DELETE leaves the page in place
      if (this.store.undo()?.pageId !== p.id) {
        this.status.set('error');
        this.error.set(errorMessage(err));
        this.deleting.set(false);
        return;
      }
    }
    this.deleting.set(false);
    await this.router.navigate(['/c', this.store.id()]);
  }

  ngOnDestroy() {
    clearTimeout(this.shareTimer);
    void this.flush();
  }
}

/** `older` and `newer` unsaved changes as one: the newer wins per field, `facet` and `props` merge per key. */
function mergeChanges(older: Omit<UpdatePageInput, 'revision'>, newer: Omit<UpdatePageInput, 'revision'>): Omit<UpdatePageInput, 'revision'> {
  return {
    ...older,
    ...newer,
    ...(older.facet || newer.facet ? { facet: { ...(older.facet ?? {}), ...(newer.facet ?? {}) } } : {}),
    ...(older.props || newer.props ? { props: { ...(older.props ?? {}), ...(newer.props ?? {}) } } : {}),
  };
}

/** The block with this id anywhere in the document (ids are unique), or null. */
function findBlock(doc: BlockDocument, id: string): BlockNode | null {
  let found: BlockNode | null = null;
  const visit = (nodes: BlockNode[] | undefined): boolean => {
    for (const n of nodes ?? []) {
      if (n.attrs?.id === id) {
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

/** The plain text of a block (its whole subtree), for the copy offer. */
function blockText(node: BlockNode): string {
  const parts: string[] = [];
  const collect = (n: BlockNode) => {
    if (typeof n.text === 'string') parts.push(n.text);
    n.content?.forEach(collect);
  };
  collect(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** The plain text of a whole document — every top-level block's subtree, one block per paragraph. */
function wholeDocText(doc: BlockDocument): string {
  return (doc.content ?? []).map(blockText).filter(Boolean).join('\n\n');
}

function withoutNulls(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined));
}
