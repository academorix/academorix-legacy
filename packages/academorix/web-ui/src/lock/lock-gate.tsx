import type { ReactNode } from "react";

import { useLocked } from "./hooks";
import type { SessionLockStore } from "./lock-store";

/*
 * The page or the lock screen, never both (ui.md "Lock screen (console and Ops)"): while the store
 * is locked (this tab, another tab, or a refused request said so), or the app's own server read
 * says locked, the gate renders the lock screen INSTEAD of its children. The shell, the routes and
 * every query observer under them unmount; nothing of the page is left behind a blur.
 */
export function LockGate({
  store,
  locked = false,
  lockScreen,
  children,
}: {
  store: SessionLockStore;
  /** The app's own answer from the server (Ops's session read), before the store has caught up. */
  locked?: boolean;
  lockScreen: ReactNode;
  children: ReactNode;
}) {
  const storeLocked = useLocked(store);
  return storeLocked || locked ? lockScreen : children;
}
