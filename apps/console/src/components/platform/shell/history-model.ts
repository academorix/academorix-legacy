/*
 * The top bar's Back and Forward (ui.md 5g.3): the console follows react-router's history stack
 * so it can say whether a step exists and which page it leads to. Pure; the bar feeds it every
 * location change (`visit`) and reads `canBack`, `canForward`, `backEntry`, `forwardEntry`.
 */

export type HistoryAction = "PUSH" | "REPLACE" | "POP";

/** `entries[i]` is the path + search of history position `i`; null when never seen (before a reload). */
export interface HistoryTrack {
  readonly idx: number;
  readonly entries: readonly (string | null)[];
}

export const emptyTrack: HistoryTrack = { idx: 0, entries: [] };

/** Record one location change: `idx` is react-router's `history.state.idx` (0 when absent). */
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

/** The path + search one step back, or null when there is no step or it was never seen. */
export const backEntry = (track: HistoryTrack): string | null =>
  canBack(track) ? (track.entries[track.idx - 1] ?? null) : null;

export const forwardEntry = (track: HistoryTrack): string | null =>
  canForward(track) ? (track.entries[track.idx + 1] ?? null) : null;

/** Split a stored entry back into pathname and search. */
export function splitEntry(entry: string): { pathname: string; search: string } {
  const at = entry.indexOf("?");
  return at < 0
    ? { pathname: entry, search: "" }
    : { pathname: entry.slice(0, at), search: entry.slice(at) };
}
