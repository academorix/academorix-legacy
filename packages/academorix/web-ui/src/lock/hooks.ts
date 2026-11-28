import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { clearSensitiveQueries } from "./clear-sensitive";
import { browserIdleDeps, isLockShortcut, watchIdle } from "./idle";
import type { SessionLockStore } from "./lock-store";

/*
 * The lock's React side for the console and Ops: whether the page is locked, the idle timer, the
 * shortcut, and clearing sensitive caches the moment the page locks. Nothing here starts an
 * authentication prompt.
 */

/** Whether this page is locked (this tab, or another tab of the app, or the server said so). */
export function useLocked(store: SessionLockStore): boolean {
  // The apps render in the browser only: a server render reads the store as it is too.
  return useSyncExternalStore(store.subscribe, store.locked, store.locked);
}

/** Lock after `minutes` without activity in any tab of the app. Off while locked or disabled. */
export function useIdleLock(store: SessionLockStore, minutes: number, enabled = true): void {
  const locked = useLocked(store);
  useEffect(() => {
    if (!enabled || locked) return;
    return watchIdle(
      {
        minutes,
        onIdle: () => store.lock("idle"),
        noteActivity: (at) => store.noteActivity(at),
        remoteActivity: (l) => store.onRemoteActivity(l),
      },
      browserIdleDeps(),
    );
  }, [store, minutes, enabled, locked]);
}

/** ⌘L / Ctrl+L and ⌘⇧L / Ctrl+Shift+L lock the page (ui.md "Lock screen"). */
export function useLockShortcut(store: SessionLockStore, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !isLockShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
      store.lock("manual");
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [store, enabled]);
}

/** The moment the page locks, the sensitive reads' caches go (in-flight ones are cancelled). */
export function useClearSensitiveOnLock(store: SessionLockStore, qc: QueryClient): void {
  useEffect(
    () =>
      store.subscribe(() => {
        if (store.locked()) void clearSensitiveQueries(qc);
      }),
    [store, qc],
  );
}
