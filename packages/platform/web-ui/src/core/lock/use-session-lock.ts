import { useLockSession, useSessionLockState } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useClearSensitiveOnLock, useIdleLock, useLockShortcut, useLocked } from "./hooks";
import { CONSOLE_IDLE_LOCK_MINUTES } from "./idle";
import { learnLockSession, type SessionLockStore } from "./lock-store";

/*
 * The session lock of a signed-in page, wired once for the console and the product apps on a path (ACA-2653 R2,
 * moved from the console's root route): locked here, in another tab, or by the server (ui.md "Lock screen (console
 * and Ops)"). The moment it locks, sensitive caches go; an unlock (here or elsewhere) refetches the page's reads. A
 * lock made in this tab tells the server (the mutation hook adds the idempotency key). A signed-in tab names its
 * session to the lock store, if it does not know it yet (ACA-2901). The page follows the server both ways: locked
 * locks every tab of this session; not locked opens this tab, unless it has only just locked and the server may not
 * know yet.
 */

export interface SessionLockOptions {
  /** The app's lock store (one per origin: the console and the product apps share its channel). */
  store: SessionLockStore;
  /** The session is ready: the page runs the server follow and names the session. */
  ready: boolean;
  /** The idle lock and the lock shortcut run here (not on the check-in station, which keeps its own PIN lock). */
  idle: boolean;
  /** The identity client's session read (`identity.session()`). */
  readSession: () => Promise<{ sessionId: string } | null>;
}

/** Returns whether the page is locked. */
export function useSessionLock({ store, ready, idle, readSession }: SessionLockOptions): boolean {
  const qc = useQueryClient();
  const locked = useLocked(store);
  useClearSensitiveOnLock(store, qc);
  useEffect(
    () =>
      store.subscribe(() => {
        if (!store.locked()) void qc.invalidateQueries();
      }),
    [store, qc],
  );
  const { mutateAsync: lockOnServer } = useLockSession();
  useEffect(() => {
    store.bindServer((reason) => lockOnServer({ reason }));
    return () => store.bindServer(null);
  }, [store, lockOnServer]);
  useEffect(() => {
    if (ready) void learnLockSession(store, readSession);
  }, [store, ready, readSession]);
  const state = useSessionLockState(ready);
  const serverLocked = state.data?.locked;
  const answeredAt = state.dataUpdatedAt;
  useEffect(() => {
    // Every answer counts (`answeredAt`), not only a change: a tab opens on the next "not locked".
    if (serverLocked !== undefined && answeredAt > 0) store.followServer(serverLocked);
  }, [store, serverLocked, answeredAt]);
  useIdleLock(store, state.data?.idleLockMinutes ?? CONSOLE_IDLE_LOCK_MINUTES, ready && idle);
  useLockShortcut(store, ready && idle && !locked);
  return locked;
}
