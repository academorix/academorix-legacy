/** The retired per-page Focus toggle wrote `academorix.console.focus:<page>`; nothing reads it now. */
export const RETIRED_FOCUS_PREFIX = "academorix.console.focus:";

type KeyedStorage = Pick<Storage, "length" | "key" | "removeItem">;

/**
 * Drop the keys this console no longer reads, once per load. Collects first and removes after, so
 * removing never shifts the index being walked. Storage may be blocked or throw: then nothing happens.
 */
export function dropRetiredKeys(storage?: KeyedStorage | null): void {
  try {
    const s = storage === undefined ? window.localStorage : storage;
    if (!s) return;
    const stale: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (key?.startsWith(RETIRED_FOCUS_PREFIX)) stale.push(key);
    }
    for (const key of stale) s.removeItem(key);
  } catch {
    // storage unavailable (private window, blocked site data): nothing to clean
  }
}
