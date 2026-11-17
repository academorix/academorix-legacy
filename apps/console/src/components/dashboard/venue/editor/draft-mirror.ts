import type { VenueModel } from "@academorix/venue";

/*
 * The editor's local mirror of a draft that could not be saved: the edits, and the server draft version they sit
 * on, kept in this browser under a key with the academy and the venue. Pure apart from the store it is given
 * (the browser's localStorage by default), so the rules are tested without a page. Every access is wrapped: a full,
 * blocked or missing store means the edits stay in memory only.
 */

export const MIRROR_PREFIX = "academorix.venue-draft";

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
}

/** What parses a stored model (the venue package's `parseVenueModel`, passed in so this file loads nothing heavy). */
export type ParseModel = (
  input: unknown,
) => { ok: true; model: VenueModel } | { ok: false; problems: string[] };

export const mirrorKeyOf = (tenantId: string | null | undefined, venueId: string): string | null =>
  tenantId ? `${MIRROR_PREFIX}.${tenantId}.${venueId}` : null;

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
