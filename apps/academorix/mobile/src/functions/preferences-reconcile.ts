/*
 * Keeping one device preference and the member's server value in step (TASKLIST S.46, S.47).
 * Pure: `src/components/preferences-sync/preferences-sync.tsx` feeds it on every render while signed in.
 *
 *   first look   the server has a value → the device takes it (a new phone inherits the
 *                person's choice); the server has none → the device's choice is saved (what
 *                the person chose before signing in is honoured)
 *   afterwards   the server value changed (saved in Settings, on another device) → the device
 *                takes it; the device value changed (consent sheet, onboarding) → it is saved
 *
 * Changes are detected against the previous render's values, so a write in flight (server
 * still old, device already new) is neither re-sent nor reverted.
 *
 * `pending` is a device change whose save was not yet seen on the server when the JS bundle
 * last stopped. Switching to or from Arabic reloads the bundle a moment after the choice, so
 * the save can still be in flight (or have failed): on the first look after the reload the
 * server still has the old language, and without this the app would revert to it (row 4.12,
 * "reverts to English"). A pending value that still matches the device is saved, not undone.
 */

/** null = no value (nothing stored on the server / nothing chosen on the device). */
export type Pref = string | null;

export interface Seen {
  server: Pref;
  device: Pref;
}

export interface Step {
  /** Put this value on the device. */
  apply?: string;
  /** Save this value to the server. */
  push?: string;
}

export function reconcile(
  prev: Seen | null,
  server: Pref,
  device: Pref,
  pending: Pref = null,
): Step {
  if (prev === null) {
    if (pending !== null && pending === device && server !== device) return { push: device };
    if (server !== null) return server !== device ? { apply: server } : {};
    return device !== null ? { push: device } : {};
  }
  if (server !== prev.server && server !== null && server !== device) return { apply: server };
  if (device !== prev.device && device !== null && device !== server) return { push: device };
  return {};
}
