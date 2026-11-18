import {
  createSafeStore,
  type SafeStore,
  type SafeStoreOptions,
  type SyncBackend,
} from "../model/safe-store";

/**
 * The browser's `localStorage` or `sessionStorage` as a backend. Asking for the storage can itself
 * throw (blocked site data), so it is looked up on every call, inside the safe store's try.
 */
export function webStorageBackend(kind: "local" | "session"): SyncBackend {
  const storage = (): Storage => {
    const found = kind === "local" ? globalThis.localStorage : globalThis.sessionStorage;
    if (!found) throw new Error(`${kind}Storage is not available`);
    return found;
  };
  return {
    getItem: (key) => storage().getItem(key),
    setItem: (key, value) => storage().setItem(key, value),
    removeItem: (key) => storage().removeItem(key),
    keys: () => {
      const st = storage();
      return Array.from({ length: st.length }, (_, i) => st.key(i)).filter(
        (key): key is string => key !== null,
      );
    },
  };
}

/** A safe store over the browser's storage; every call answers a fallback instead of throwing. */
export function createWebSafeStore(
  kind: "local" | "session",
  options: SafeStoreOptions = {},
): SafeStore {
  return createSafeStore(webStorageBackend(kind), options);
}
