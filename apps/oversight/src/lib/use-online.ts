import { useSyncExternalStore } from "react";

/*
 * Whether the device has a network: the browser's word. It is also what pauses react-query's reads
 * (`onlineManager` follows the same window events), so the strip, the live chip and the paused reads
 * agree. A failed call says the rest.
 */

const subscribe = (listener: () => void) => {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
};

const snapshot = () => (typeof navigator === "undefined" ? true : navigator.onLine);

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => true);
}
