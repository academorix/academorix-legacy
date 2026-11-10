import type { ConsentStorage } from "../core/consent";

/**
 * Consent remembered in localStorage (per origin) under `key`, which the app namespaces
 * (`<product>.<surface>.consent`). Falls back to memory when blocked.
 */
export function localStorageConsent(key: string): ConsentStorage {
  let memory: string | null = null;
  return {
    get() {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return memory;
      }
    },
    set(v) {
      memory = v;
      try {
        if (v === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, v);
      } catch {
        /* private mode: the choice lasts for this session */
      }
    },
  };
}
