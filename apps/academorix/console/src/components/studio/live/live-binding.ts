/*
 * Loading the Live Board binding (live-board-sync.ts) and what the board says about its sync,
 * without React and without Yjs (use-live-board.ts wires both; live-binding.test.ts drives them).
 *
 * The binding is a lazy chunk (budget audit R6). When that chunk fails to load, the session can
 * still report `synced` — the socket handshake finished — while nothing moves between the editor
 * and the document. The board then says "Not synced" (ACA-2650): the editor keeps its content
 * (nothing is pulled over it), and a retry loads the chunk again; the binding it builds starts
 * from the board as loaded, so the edits made meanwhile are written into the document on the
 * first pull (live-board-sync.ts).
 */

/** Where the binding's lazy load is: loading (or not started), loaded, or failed. */
export type LiveBindingState = "loading" | "ready" | "failed";

/** The outcome of one load: the binding, or a failure the board shows and can retry. */
export type LiveBindingLoad<B> = { kind: "ready"; binding: B } | { kind: "failed" };

/**
 * Load the binding's module and build the binding from it. A rejected import (a chunk that did
 * not download, a deploy that replaced it) is a `failed` outcome, never an exception.
 */
export async function loadLiveBinding<M, B>(
  load: () => Promise<M>,
  bind: (mod: M) => B,
): Promise<LiveBindingLoad<B>> {
  try {
    return { kind: "ready", binding: bind(await load()) };
  } catch {
    return { kind: "failed" };
  }
}

/**
 * The board's sync, as the editor shows it:
 *   connecting  the session or the binding is still on its way
 *   synced      the session has synced and the binding is loaded: edits flow both ways
 *   notSynced   the binding failed to load: edits stay in this editor until a retry succeeds
 */
export type LiveSyncStatus = "connecting" | "synced" | "notSynced";

/** The status for a session that has (or has not) synced, given where the binding load is. */
export function liveSyncStatus(sessionSynced: boolean, binding: LiveBindingState): LiveSyncStatus {
  if (binding === "failed") return "notSynced";
  return sessionSynced && binding === "ready" ? "synced" : "connecting";
}

/*
 * A browser may keep a failed dynamic import cached for the life of the page (ACA-2931): "Try
 * again" then fails again, and only a reload helps. A plain reload drops the edits that never
 * reached the document, so a failed retry reloads WITH them: they are parked in sessionStorage
 * for this board, and the reloaded editor puts them back before the binding loads (the binding
 * then writes them into the document on its first pull, as after any retry).
 */

/** The storage the parked edits use (the browser's sessionStorage; a stand-in in tests). */
export interface EditsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** How long parked edits stay valid: a reload takes seconds; an older stash is not this session's. */
export const STASH_TTL_MS = 5 * 60_000;

/** A keep-edits reload is not repeated within this window (no reload loop when it did not help). */
export const RELOAD_GUARD_MS = 60_000;

const stashKey = (boardId: string) => `academorix.live-board.edits.${boardId}`;
const RELOAD_KEY = "academorix.live-board.reloaded-at";

/** Whether a failed retry should reload the page keeping the edits. */
export function shouldReloadKeepingEdits(i: {
  /** This failure came from a retry (the first failure only shows "Not synced"). */
  afterRetry: boolean;
  /** The person can edit: there are edits to keep. */
  canEdit: boolean;
  /** `navigator.onLine`: offline, a reload would not bring the page back. */
  online: boolean;
  /** When this tab last reloaded keeping edits (epoch ms), or null. */
  lastReloadAt: number | null;
  now: number;
}): boolean {
  if (!i.afterRetry || !i.canEdit || !i.online) return false;
  return i.lastReloadAt === null || i.now - i.lastReloadAt >= RELOAD_GUARD_MS;
}

/**
 * Park the board's edits for the reload. False when they could not be stored (storage blocked or
 * full): the caller must then NOT reload, so the edits stay in the page.
 */
export function stashBoardEdits(
  storage: EditsStorage | null | undefined,
  boardId: string,
  content: unknown,
  now: number,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(stashKey(boardId), JSON.stringify({ at: now, content }));
    storage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** When this tab last reloaded keeping edits, or null. */
export function lastKeepEditsReload(storage: EditsStorage | null | undefined): number | null {
  try {
    const n = Number(storage?.getItem(RELOAD_KEY));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Take (and clear) the edits parked for this board; null when none, expired or unreadable. */
export function takeStashedEdits(
  storage: EditsStorage | null | undefined,
  boardId: string,
  now: number,
): unknown | null {
  if (!storage) return null;
  try {
    const key = stashKey(boardId);
    const raw = storage.getItem(key);
    if (raw === null) return null;
    storage.removeItem(key);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { at, content } = parsed as { at?: unknown; content?: unknown };
    if (typeof at !== "number" || now - at > STASH_TTL_MS || now < at) return null;
    return typeof content === "object" && content !== null ? content : null;
  } catch {
    return null;
  }
}
