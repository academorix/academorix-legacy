import { useSyncExternalStore } from "react";

/*
 * ACA-2764: while the operator-floor set-up is on screen (adding a second factor, or saving the
 * backup codes it handed back), the gate stays mounted even if the server's answer already opens
 * Ops: a refetch on window focus after the browser's passkey prompt must not swap the codes for the
 * dashboard before they are saved. The set-up releases the hold when it finishes. In memory only.
 */

let held = false;
const listeners = new Set<() => void>();

/** Hold (or release) the gate while the floor set-up is under way. */
export function setEnrolHold(next: boolean): void {
  if (held === next) return;
  held = next;
  for (const l of listeners) l();
}

/** Whether the gate is held right now. */
export function enrolHeld(): boolean {
  return held;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The hold, as React state. */
export function useEnrolHold(): boolean {
  return useSyncExternalStore(subscribe, enrolHeld, enrolHeld);
}
