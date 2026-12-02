import { PRODUCT_LOCAL_STORES } from "@academorix/domain";
import type { VenueModel } from "@academorix/venue";

/*
 * The editor's local mirror of a draft that could not be saved: the edits, and the server draft version they sit
 * on, kept in this browser under a key with the academy and the venue. Pure apart from the store it is given
 * (the browser's localStorage by default), so the rules are tested without a page. Every access is wrapped: a full,
 * blocked or missing store means the edits stay in memory only.
 */

export const MIRROR_PREFIX = PRODUCT_LOCAL_STORES.venue.localStoragePrefix;

export interface Mirror {
  /** The server draft version the edits sit on. */
  base: number;
  model: VenueModel;
  at: number;
}

export interface MirrorStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** The browser's Storage has these two; a fake without them cannot be purged. */
  readonly length?: number;
  key?(index: number): string | null;
}

/** What parses a stored model (the venue package's `parseVenueModel`, passed in so this file loads nothing heavy). */
export type ParseModel = (
  input: unknown,
) => { ok: true; model: VenueModel } | { ok: false; problems: string[] };

/** The part of the key that says whose drafts these are: the academy and the person. */
export const mirrorOwnerOf = (
  tenantId: string | null | undefined,
  userId: string | null | undefined,
): string | null => (tenantId && userId ? `${MIRROR_PREFIX}.${tenantId}.${userId}.` : null);

export const mirrorKeyOf = (
  tenantId: string | null | undefined,
  userId: string | null | undefined,
  venueId: string,
): string | null => {
  const owner = mirrorOwnerOf(tenantId, userId);
  return owner ? `${owner}${venueId}` : null;
};

/** The person a mirror key names (`prefix.<academy>.<person>.<venue>`), or null for an older key with no person. */
export const mirrorPersonOf = (key: string): string | null => {
  if (!key.startsWith(`${MIRROR_PREFIX}.`)) return null;
  const parts = key.slice(MIRROR_PREFIX.length + 1).split(".");
  return parts.length === 3 && parts[1] ? parts[1] : null;
};

export function browserStore(): MirrorStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function mirrorWrite(
  key: string | null,
  model: VenueModel,
  base: number,
  store: MirrorStore | null = browserStore(),
  now: number = Date.now(),
): void {
  if (!key || !store) return;
  try {
    store.setItem(key, JSON.stringify({ base, model, at: now } satisfies Mirror));
  } catch {
    // storage full or blocked: the edits are still in memory
  }
}

export function mirrorClear(key: string | null, store: MirrorStore | null = browserStore()): void {
  if (!key || !store) return;
  try {
    store.removeItem(key);
  } catch {
    // nothing to clear
  }
}

export function mirrorRead(
  key: string | null,
  parse: ParseModel,
  store: MirrorStore | null = browserStore(),
): Mirror | null {
  if (!key || !store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Mirror> | null;
    if (!v || typeof v.base !== "number") return null;
    const parsed = parse(v.model);
    return parsed.ok ? { base: v.base, model: parsed.model, at: Number(v.at) || 0 } : null;
  } catch {
    return null;
  }
}

/**
 * On opening the editor: is a mirrored draft offered to the person (through the conflict bar)? Yes when it differs
 * from the server's draft and sits on top of it (its base is not older than the server's version). One that equals
 * the server's, or sits on an older version, is dropped by the caller.
 */
export function offersMirror(
  mirror: Mirror | null,
  serverModel: VenueModel | null,
  serverDraftVersion: number,
): boolean {
  if (!mirror) return false;
  const same = serverModel != null && JSON.stringify(mirror.model) === JSON.stringify(serverModel);
  return !same && mirror.base >= serverDraftVersion;
}

/** Keep my edits: rebase on the server's draft version and save, even if the model equals the last save. */
export interface KeepMinePlan {
  choice: "keep-mine";
  version: number;
  saved: null;
  save: true;
}
/** Use the server's draft: it becomes the saved model and the start of a fresh history; the browser's mirror goes. */
export interface UseServerPlan {
  choice: "use-server";
  version: number;
  saved: VenueModel | null;
  /** The model to start the new history on; null when the venue has no draft. */
  working: VenueModel | null;
  clearMirror: true;
  clearFailed: true;
}
/** The server gave no answer: nothing changes and an error is shown. */
export interface UseServerFailed {
  choice: "use-server";
  error: true;
}
export type ConflictPlan = KeepMinePlan | UseServerPlan | UseServerFailed;

/**
 * The conflict's two outcomes, pure. "keep-mine" never reads the server again (the version it saw in the conflict is
 * the one to rebase on); "use-server" needs the server's answer, and without one nothing changes (an error is shown).
 */
export function planConflictChoice(
  choice: "keep-mine",
  conflict: { serverDraftVersion: number },
  server?: { model: VenueModel | null; draftVersion: number } | null,
): KeepMinePlan;
export function planConflictChoice(
  choice: "use-server",
  conflict: { serverDraftVersion: number },
  server?: { model: VenueModel | null; draftVersion: number } | null,
): UseServerPlan | UseServerFailed;
export function planConflictChoice(
  choice: "keep-mine" | "use-server",
  conflict: { serverDraftVersion: number },
  server?: { model: VenueModel | null; draftVersion: number } | null,
): ConflictPlan {
  if (choice === "keep-mine")
    return { choice, version: conflict.serverDraftVersion, saved: null, save: true };
  if (!server) return { choice, error: true };
  return {
    choice,
    version: server.draftVersion,
    saved: server.model,
    working: server.model,
    clearMirror: true,
    clearFailed: true,
  };
}

/**
 * Removes the mirrored drafts that are not `owner`'s (a sign-out, another person on this browser, an older key without
 * a person); with no owner it removes them all. Returns how many were removed.
 */
export function mirrorPurge(
  owner: string | null,
  store: MirrorStore | null = browserStore(),
): number {
  if (!store || typeof store.length !== "number" || !store.key) return 0;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(`${MIRROR_PREFIX}.`) && !(owner && k.startsWith(owner))) doomed.push(k);
    }
    for (const k of doomed) store.removeItem(k);
    return doomed.length;
  } catch {
    return 0;
  }
}

/**
 * Removes the mirrored drafts that belong to somebody else: another person's, or a key with no person. The same
 * person's drafts are kept whatever the academy (two tabs on two academies are allowed). With no `userId` it removes
 * them all. Returns how many were removed.
 */
export function mirrorPurgeOthers(
  userId: string | null | undefined,
  store: MirrorStore | null = browserStore(),
): number {
  if (!store || typeof store.length !== "number" || !store.key) return 0;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(`${MIRROR_PREFIX}.`) && (!userId || mirrorPersonOf(k) !== userId))
        doomed.push(k);
    }
    for (const k of doomed) store.removeItem(k);
    return doomed.length;
  } catch {
    return 0;
  }
}
