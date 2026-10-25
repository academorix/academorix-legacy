/**
 * Online/offline state, kept in React Query's onlineManager (CXF-008).
 *
 * The binary has no NetInfo, so the state comes from the API itself (JS-only, ships by OTA):
 * a request that fails at the network level (no answer at all) marks the app offline; while
 * offline a cheap probe of the API origin runs every `PROBE_MS` and when the app comes to the
 * foreground (`probeNow`, wired in lib/query.ts), and any answer — even a 404 — marks it online
 * again. Any answer to a normal request does the same.
 *
 * shortcut: "offline" means "the API is unreachable" (also when only the API is down); swap in
 * NetInfo + `onlineManager.setEventListener` with the next store build if a real radio state matters.
 */

import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

export const PROBE_MS = 10_000;

/** Whether React Query considers the app online. */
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
    // Server snapshot: always online (SSR/SSG)
    () => true,
  );
}

let probe: (() => void) | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function setOnline(online: boolean) {
  if (online === onlineManager.isOnline()) return;
  onlineManager.setOnline(online);
  if (online && timer) {
    clearInterval(timer);
    timer = null;
  }
  if (!online && !timer && probe) timer = setInterval(probe, PROBE_MS);
}

/** No answer at all (DNS, no route, airplane mode) — not an abort, a timeout or an HTTP error. */
const noAnswer = (e: unknown): boolean =>
  e instanceof TypeError && !(e as { name?: string }).name?.includes("Abort");

/** Re-check the API now when offline (the app came to the foreground). */
export function probeNow(): void {
  if (!onlineManager.isOnline()) probe?.();
}

/** `inner` with the online state following its answers; `probeUrl` is pinged while offline. */
export function trackedFetch(inner: typeof fetch, probeUrl: string): typeof fetch {
  probe = () =>
    void inner(probeUrl, { method: "HEAD" }).then(
      () => setOnline(true),
      () => undefined,
    );
  return (input, init) =>
    inner(input, init).then(
      (res) => {
        setOnline(true);
        return res;
      },
      (e: unknown) => {
        if (noAnswer(e)) setOnline(false);
        throw e;
      },
    );
}
