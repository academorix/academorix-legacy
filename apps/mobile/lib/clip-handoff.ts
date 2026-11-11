/*
 * Hands the clip that is playing to the full-screen player without putting a signed URL in a
 * route param (params end up in navigation state and deep-link handling). Held in memory only,
 * read once, never logged or persisted.
 */
export interface ClipHandoff {
  url: string;
  /** Seconds into the clip. */
  at: number;
  muted: boolean;
}

let pending: ClipHandoff | null = null;

export function setClipHandoff(next: ClipHandoff) {
  pending = next;
}

/** Reads without clearing, so a re-render of the route keeps its clip. */
export function peekClipHandoff(): ClipHandoff | null {
  return pending;
}

export function clearClipHandoff() {
  pending = null;
}
