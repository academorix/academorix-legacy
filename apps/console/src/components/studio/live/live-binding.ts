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
