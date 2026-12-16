/**
 * The builder's drafts (task C3.2; docs/design/character-builder-ui.md §4, D10): client-side only, one
 * `localStorage` key per target — `cn-bld-<campaignId>-<userId>` for creation, `cn-bld-<pageId>` for
 * build-from-existing (shared with "Edit build" on purpose: the same stepper over the same page). The
 * payload holds choices only, never derived data; every choice change is debounced at 300 ms and a step
 * change saves immediately; a draft lives 30 days; a save or a confirmed Discard clears the key. Nothing
 * about a draft ever reaches the server — no half-built page in trash, history or export.
 */

/** Choices only: the build the stepper is assembling, plus the picks the build cannot name (D10). */
export interface DraftChoices {
  readonly build: Record<string, unknown>;
  /** The GM's "Build for <player>" pick (D9); absent for a player. */
  readonly playerUserId?: string | null;
  /**
   * The two level-1 feat PICKS as the stepper holds them: the build's `feats` list carries the same
   * uids, but a resume cannot reliably tell the origin slot from the class slot before the chosen
   * entities are fetched again — so the slots travel with the payload (an older draft falls back
   * to the build's list).
   */
  readonly originFeatUid?: string | null;
  readonly classFeatUid?: string | null;
}

export interface DraftPayload {
  readonly rulesetId: string;
  readonly savedAt: number;
  readonly step: number;
  readonly choices: DraftChoices;
}

/** What a load found: `restored` (with its payload), `none`, or `discarded` (with the banner's reason). */
export type DraftLoad =
  | { readonly kind: 'none' }
  | { readonly kind: 'restored'; readonly payload: DraftPayload }
  | { readonly kind: 'discarded'; readonly reason: string };

export const DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DRAFT_DEBOUNCE_MS = 300;

/** The one key per target (D10). */
export function draftKey(target: { campaignId: string; userId: string } | { pageId: string }): string {
  if ('pageId' in target) return `cn-bld-${target.pageId}`;
  return `cn-bld-${target.campaignId}-${target.userId}`;
}

/** The minimal storage surface the pure functions read (the browser's localStorage in the app, a map in tests). */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Loads a draft: absent or malformed → none; older than 30 days → discarded silently (the banner does
 * not appear, which is honest); a ruleset the campaign no longer runs → discarded with the banner
 * "the campaign's ruleset changed" (a character keeps one ruleset, C0.4 §0.2).
 */
export function loadDraft(storage: DraftStorage, key: string, rulesetId: string, now: number): DraftLoad {
  const raw = storage.getItem(key);
  if (!raw) return { kind: 'none' };
  let payload: DraftPayload | null = null;
  try {
    const parsed = JSON.parse(raw) as DraftPayload;
    if (typeof parsed?.rulesetId === 'string' && typeof parsed?.savedAt === 'number' && typeof parsed?.step === 'number' && parsed?.choices && typeof parsed.choices === 'object') {
      payload = parsed;
    }
  } catch {
    payload = null;
  }
  if (!payload) return { kind: 'none' };
  if (now - payload.savedAt > DRAFT_TTL_MS) {
    storage.removeItem(key);
    return { kind: 'none' };
  }
  if (payload.rulesetId !== rulesetId) {
    storage.removeItem(key);
    return { kind: 'discarded', reason: 'Draft discarded: the campaign\u2019s ruleset changed' };
  }
  return { kind: 'restored', payload };
}

/** Writes the draft (choices only, never derived data — the payload stays small and schema-tolerant). */
export function saveDraft(storage: DraftStorage, key: string, payload: DraftPayload): void {
  try {
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    /* a full or blocked storage is honest: the draft simply does not persist */
  }
}

/** Clears the key: a confirmed Discard, or a successful save (D10). */
export function clearDraft(storage: DraftStorage, key: string): void {
  storage.removeItem(key);
}

/**
 * The two-tab reconciliation (§4): the `storage` event carries the other tab's write; last write wins on
 * `savedAt`. Returns the newer payload when the other tab's draft supersedes this one's, else null (an
 * older or identical write, or this tab's own echo, changes nothing).
 */
export function reconcileDraft(other: DraftPayload | null, mine: DraftPayload | null): DraftPayload | null {
  if (!other) return null;
  if (!mine) return other;
  return other.savedAt > mine.savedAt ? other : null;
}

/** Parses the `storage` event's new value; null for deletions and malformed payloads. */
export function parseDraftValue(value: string | null): DraftPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as DraftPayload;
    return typeof parsed?.rulesetId === 'string' && typeof parsed?.savedAt === 'number' && typeof parsed?.step === 'number' && parsed?.choices && typeof parsed.choices === 'object' ? parsed : null;
  } catch {
    return null;
  }
}
