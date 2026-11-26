import { onlineManager } from "@tanstack/react-query";

/*
 * Wires the phone's real connection state into React Query's `onlineManager` (backlog FA-14, the
 * lead's YES): until it is wired the manager says "online" always, so every offline gate in the app
 * (`useIsOnline`) never fires. This file is the pure half: it takes a small source (a way to ask
 * "are we online now" and a way to hear changes) so it runs under vitest in node. The native source
 * is `expo-network`: `lib/network-source.ts` (added with the dependency, see the state page) adapts
 * `getNetworkStateAsync` and `addNetworkStateListener` to this shape and `app/_layout.tsx` calls
 * `connectOnlineManager` once.
 *
 * Rules: an unknown state is "online" (never block a person on a guess: the protective writes are
 * always tried anyway, F40); "online" means connected AND the internet reachable when the source
 * knows it (a Wi-Fi with no internet is offline); a source that throws leaves the manager as it was.
 */
export interface NetworkSnapshot {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}

export interface NetworkSource {
  /** The state now. */
  current(): Promise<NetworkSnapshot>;
  /** Hears every change; returns the unsubscribe. */
  subscribe(listener: (state: NetworkSnapshot) => void): () => void;
}

/** True unless the source positively says there is no connection or no internet. */
export function snapshotIsOnline(s: NetworkSnapshot): boolean {
  if (s.isConnected === false) return false;
  if (s.isInternetReachable === false) return false;
  return true;
}

export interface OnlineManagerLike {
  setOnline(online: boolean): void;
}

/** Connect once; returns a function that disconnects. Safe to call with a failing source. */
export function connectOnlineManager(
  source: NetworkSource,
  manager: OnlineManagerLike = onlineManager,
): () => void {
  let live = true;
  // An event that arrives while the first read is still in flight is newer than that read.
  let heardEvent = false;
  const apply = (s: NetworkSnapshot) => {
    if (live) manager.setOnline(snapshotIsOnline(s));
  };
  try {
    void Promise.resolve(source.current())
      .then((s) => {
        if (!heardEvent) apply(s);
      })
      .catch(() => undefined);
  } catch {
    // a source whose first read throws at once: the listener below still works
  }
  let unsubscribe: () => void = () => undefined;
  try {
    unsubscribe = source.subscribe((s) => {
      heardEvent = true;
      apply(s);
    });
  } catch {
    // no listener: the first answer stays until the app restarts; never throw into the layout
  }
  return () => {
    live = false;
    try {
      unsubscribe();
    } catch {
      // already gone
    }
  };
}
