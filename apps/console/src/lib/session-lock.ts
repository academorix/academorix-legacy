import { createSessionLock, openLockChannel } from "@academorix/web-ui/lock";

/*
 * The console's session lock (ui.md "Lock screen (console and Ops)", CTO 27 Nov 2026): one store
 * for every console tab of this browser on this host (the channel is per origin, so two academy
 * hosts are two sets of tabs; the server's lock covers the session either way). A lock made in a
 * tab tells the server (`POST /identity/me/session-lock`: the console gate binds that call) and
 * every other tab, which unmount their pages and show the lock screen at once.
 */
export const sessionLock = createSessionLock({ channel: openLockChannel() });
