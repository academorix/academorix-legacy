/*
 * When this device was last used at the desk (a touch, a successful unlock). The lock cover
 * notes it; the shared desk's idle sign-out (`SharedDeskIdleSignOut`, the academy's
 * `frontDesk.kiosk.autoSignOutMinutes`) reads it. A time only: never what was touched.
 * No React or native import here.
 */

let last = Date.now();

export function noteDeskActivity(now: number = Date.now()): void {
  last = now;
}

export function lastDeskActivity(): number {
  return last;
}

let restored = false;

/** Whether the kept time was already taken in this app run (it is read once, on launch). */
export function deskActivityRestored(): boolean {
  return restored;
}

/**
 * Cold start: take the time kept from before the app was closed, so a desk left unused over
 * a restart still signs out. Once per app run (a later call would undo newer touches); only
 * ever moves the time back, and never past `now`.
 */
export function restoreDeskActivity(kept: number, now: number = Date.now()): void {
  if (restored) return;
  restored = true;
  if (Number.isFinite(kept) && kept > 0 && kept < last && kept <= now) last = kept;
}
