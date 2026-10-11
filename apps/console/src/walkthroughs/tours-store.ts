import { validateToursValue, EMPTY_TOURS } from "@academorix/domain";
import type { LocalTours, ToursStore } from "@academorix/api/react";

/*
 * The console's local copy of the Seen Records (spec 053): per user, in localStorage, so a
 * person who is offline — or whose write failed — is not shown a story twice. Signing out
 * removes it (`clearConsoleTours`); a second person on the same browser never reads it.
 */

const keyFor = (userId: string) => `academorix.console.tours.${userId}`;
const stores = new Map<string, ToursStore>();

function read(key: string): LocalTours {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as { value?: unknown; dirty?: unknown }) : null;
    if (parsed && validateToursValue(parsed.value) === null)
      return { value: parsed.value as LocalTours["value"], dirty: parsed.dirty === true };
  } catch {
    /* unreadable or blocked: nothing seen locally */
  }
  return { value: EMPTY_TOURS, dirty: false };
}

export function consoleToursStore(userId: string): ToursStore {
  const existing = stores.get(userId);
  if (existing) return existing;
  const key = keyFor(userId);
  const listeners = new Set<() => void>();
  let current = read(key);
  const notify = () => listeners.forEach((l) => l());
  // Another tab wrote: pick it up.
  if (typeof window !== "undefined")
    window.addEventListener("storage", (e) => {
      if (e.key !== key) return;
      current = read(key);
      notify();
    });
  const store: ToursStore = {
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get: () => current,
    set(next) {
      current = next;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage blocked: the record lasts for this tab */
      }
      notify();
    },
  };
  stores.set(userId, store);
  return store;
}

export function clearConsoleTours(userId: string | undefined) {
  if (!userId) return;
  stores.delete(userId);
  try {
    window.localStorage.removeItem(keyFor(userId));
  } catch {
    /* nothing to clear */
  }
}
