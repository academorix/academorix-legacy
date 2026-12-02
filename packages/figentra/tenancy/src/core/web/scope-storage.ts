import type { ScopeStorage } from "../context";

/**
 * Where a web app remembers the active scope per academy (ACA-2653 R2, moved from the console): this browser's
 * localStorage, under `academorix.scope.<tenantId>` (the key named in the privacy notice), so the console and the
 * product apps on the same host remember one scope. Storage that is blocked reads as "nothing remembered" and
 * ignores writes.
 */
export const browserScopeStorage: ScopeStorage = {
  get(key) {
    try {
      return window.localStorage.getItem(`academorix.${key}`);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value) window.localStorage.setItem(`academorix.${key}`, value);
      else window.localStorage.removeItem(`academorix.${key}`);
    } catch {
      /* storage blocked */
    }
  },
};
