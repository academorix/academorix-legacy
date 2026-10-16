/*
 * When a native notification is due (backlog 3D.6). Pure. A notification carries a count and a
 * kind, never a name or any detail (a child's name must not sit on a lock screen — AGENTS.md PII
 * table). It fires only when the number of waiting approvals GOES UP past what the member last
 * saw, and not when the window is focused (the badge already says it), and never on the first read.
 */

export interface PendingState {
  /** The last count seen, or null before the first read. */
  last: number | null;
}

export function nextPending(
  state: PendingState,
  count: number,
  windowFocused: boolean,
): { state: PendingState; notify: { delta: number; total: number } | null } {
  const last = state.last;
  const notify =
    last !== null && count > last && !windowFocused ? { delta: count - last, total: count } : null;
  return { state: { last: count }, notify };
}
