/*
 * The Ops top bar's Back and Forward (ui.md 5g.3, board OpsHome "Back to Home" / "Forward"): the shell
 * follows react-router's history stack so a button is off when there is no step, and is named for
 * the page it leads to. Pure; the bar feeds every location change to `visit` and reads the rest.
 * The same model as the console's `history-model.ts`, kept here because Ops shares no shell code.
 */

export type HistoryAction = "PUSH" | "REPLACE" | "POP";

/** `entries[i]` is the path of history position `i`; null when never seen (before a reload). */
export interface HistoryTrack {
  readonly idx: number;
  readonly entries: readonly (string | null)[];
}

export const emptyTrack: HistoryTrack = { idx: 0, entries: [] };

/** react-router keeps the position in `history.state.idx`; anything else counts as position 0. */
export function historyIndex(state: unknown): number {
  if (typeof state !== "object" || state === null || !("idx" in state)) return 0;
  const idx = state.idx;
  return typeof idx === "number" && Number.isInteger(idx) && idx > 0 ? idx : 0;
}

/** Record one location change at react-router's position `idx`. */
export function visit(
  track: HistoryTrack,
  next: { idx: number; entry: string; action: HistoryAction },
): HistoryTrack {
  const idx = Math.max(0, next.idx);
  // A push forgets everything ahead of the new position.
  const kept = next.action === "PUSH" ? track.entries.slice(0, idx) : [...track.entries];
  while (kept.length < idx) kept.push(null);
  kept[idx] = next.entry;
  return { idx, entries: kept };
}

export const canBack = (track: HistoryTrack): boolean => track.idx > 0;

export const canForward = (track: HistoryTrack): boolean => track.idx < track.entries.length - 1;

/** The path one step back, or null when there is no step or it was never seen. */
export const backEntry = (track: HistoryTrack): string | null =>
  canBack(track) ? (track.entries[track.idx - 1] ?? null) : null;

/** The path one step forward, or null when there is no step or it was never seen. */
export const forwardEntry = (track: HistoryTrack): string | null =>
  canForward(track) ? (track.entries[track.idx + 1] ?? null) : null;

/** The path part of a stored entry (what the nav model locates). */
export const entryPath = (entry: string): string => {
  const at = entry.search(/[?#]/);
  return at < 0 ? entry : entry.slice(0, at);
};

/** Whether a key press is the history shortcut: ⌘[ / ⌘] (Ctrl on Windows and Linux), no other modifier. */
export function historyShortcut(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): "back" | "forward" | null {
  if (e.altKey || e.shiftKey || e.metaKey === e.ctrlKey) return null;
  if (e.key === "[") return "back";
  if (e.key === "]") return "forward";
  return null;
}
