/**
 * Online/offline state from React Query's onlineManager.
 *
 * The default is "online" until the app wires NetInfo to onlineManager
 * (done separately by Claude, spec 03, left for future work).
 */

import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/** Whether React Query considers the app online (default: true until NetInfo is wired). */
export const isOnline = (): boolean => onlineManager.isOnline();

/**
 * React hook that re-renders when online state changes.
 *
 * Uses useSyncExternalStore over onlineManager.subscribe for React 18 concurrency safety.
 */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (callback) => onlineManager.subscribe(callback),
    isOnline,
    // Server snapshot: always online (SSR/SSG, no native NetInfo)
    () => true,
  );
}
