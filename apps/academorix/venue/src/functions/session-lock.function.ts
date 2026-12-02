import { createSessionLock, openLockChannel } from "@academorix/web-ui/lock";

/*
 * Venue's session lock (ui.md "Lock screen (console and Ops)"): the same store and the same channel as the
 * console's, so a lock made in a console tab of this browser on this host locks the Venue tabs too, and the other
 * way round (the channel is per origin). A lock made here tells the server (the gate binds that call) and every
 * other tab of the same session.
 */
export const sessionLock = createSessionLock({ channel: openLockChannel() });

/**
 * The API client's answer to a refused request (`stepUp.confirm`): `session_locked` locks every tab and holds the
 * request until the session is unlocked here or in another tab; it is then sent again. A request refused with
 * `step_up_required` is not confirmed here yet (the "Confirm it's you" prompt is still the console's), so it is
 * not sent again and the screen shows the server's refusal.
 */
export function confirmForApi(reason: "step_up" | "locked"): Promise<boolean> {
  if (reason !== "locked") return Promise.resolve(false);
  sessionLock.markLocked();
  return sessionLock.waitForUnlock();
}
