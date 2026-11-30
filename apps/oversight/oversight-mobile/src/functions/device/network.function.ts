import type { NetworkWatch } from "../outbox/runner.function";

/*
 * Whether the phone has a network, as the outbox's runner reads it (`NetworkWatch`): the phone's
 * word through expo-network (`native.ts`) and a fake for the tests and the demo. The word is
 * a hint: a send that gets no answer proves it wrong and the runner probes (`runner.ts`).
 */

/** Reads expo-network's state: offline only when the phone is sure. */
export function onlineOf(state: { isConnected?: boolean; isInternetReachable?: boolean }): boolean {
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === false) return false;
  return true;
}

export interface FakeNetwork extends NetworkWatch {
  set(online: boolean): void;
}

export function createFakeNetwork(online = true): FakeNetwork {
  let current = online;
  const listeners = new Set<(online: boolean) => void>();
  return {
    isOnline: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      if (next === current) return;
      current = next;
      for (const l of listeners) l(next);
    },
  };
}
