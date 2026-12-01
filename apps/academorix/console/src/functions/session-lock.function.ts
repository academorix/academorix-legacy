import { createSessionLock, openLockChannel } from "@academorix/web-ui/lock";

import { stepUpPrompt } from "./step-up-prompt";

/*
 * The console's session lock (ui.md "Lock screen (console and Ops)", CTO 27 Nov 2026): one store
 * for every console tab of this browser on this host (the channel is per origin, so two academy
 * hosts are two sets of tabs; the server's lock covers the session either way). A lock made in a
 * tab tells the server (`POST /identity/me/session-lock`: the console gate binds that call) and
 * every other tab of the same session, which unmount their pages and show the lock screen at once.
 *
 * ACA-2901: the store follows the session. Every way a session ends here (`lib/console-session.tsx`
 * `clear`) resets it; a sign-in names the new session (`setSession`), which starts unlocked; and
 * the gate follows the server's own `locked` answer both ways (`app/root.tsx`).
 */
export const sessionLock = createSessionLock({ channel: openLockChannel() });

/**
 * The API client's answer to a refused request (lib/live.ts `stepUp.confirm`): `session_locked`
 * locks every tab (each gate then shows the lock screen) and holds the request until the session is
 * unlocked here or in another tab; it is then sent again. Anything else is not ours to confirm.
 *
 * @param reason - why the request was refused
 * @returns true once unlocked (send the request again); false otherwise
 */
export function holdUntilUnlocked(reason: "step_up" | "locked"): Promise<boolean> {
  if (reason !== "locked") return Promise.resolve(false);
  sessionLock.markLocked();
  return sessionLock.waitForUnlock();
}

/**
 * The API client's `stepUp.confirm` (lib/live.ts): `session_locked` is the lock screen's
 * (`holdUntilUnlocked`); `step_up_required` opens "Confirm it's you" (ACA-2769,
 * lib/step-up-prompt.ts) and the request is sent again once a factor was proved.
 */
export function confirmForApi(reason: "step_up" | "locked"): Promise<boolean> {
  return reason === "locked" ? holdUntilUnlocked(reason) : stepUpPrompt.ask();
}
