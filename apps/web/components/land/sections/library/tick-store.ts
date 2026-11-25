/**
 * A playbook's saved ticks (`playbook-client.tsx`), kept in this browser's `localStorage` (one key
 * per playbook). An external store for `useSyncExternalStore`, so the page can render with nothing
 * ticked (server and first client render read "{}") and pick the saved ticks up after, without
 * setting state inside an effect. What is read stays what the page shows until the next save (like
 * the state it replaces); when storage is blocked the ticks live in memory until the page closes.
 */

/** The part of `localStorage` the store uses. */
export type TickStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type Ticks = Record<string, true>;

/** What the server and the first client render see: nothing ticked. */
export const NO_TICKS = "{}";

/** The saved text as ticks: anything that is not an object is nothing ticked. */
export function parseTicks(raw: string): Ticks {
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as Ticks) : {};
  } catch {
    return {};
  }
}

export type TickStore = {
  subscribe(key: string, listener: () => void): () => void;
  getSnapshot(key: string): string;
  save(key: string, ticks: Ticks): void;
};

export function createTickStore(storage: () => TickStorage): TickStore {
  /** The text shown per key since it was first read or last saved. */
  const shown = new Map<string, string>();
  const listeners = new Map<string, Set<() => void>>();
  return {
    subscribe(key, listener) {
      const set = listeners.get(key) ?? new Set();
      set.add(listener);
      listeners.set(key, set);
      return () => {
        set.delete(listener);
        if (set.size === 0) {
          listeners.delete(key);
          shown.delete(key);
        }
      };
    },
    getSnapshot(key) {
      const have = shown.get(key);
      if (have !== undefined) return have;
      let raw = NO_TICKS;
      try {
        raw = storage().getItem(key) ?? NO_TICKS;
      } catch {
        // storage blocked: nothing saved
      }
      shown.set(key, raw);
      return raw;
    },
    save(key, ticks) {
      const raw = JSON.stringify(ticks);
      shown.set(key, raw);
      try {
        storage().setItem(key, raw);
      } catch {
        // storage blocked: the ticks live until the page closes
      }
      for (const l of listeners.get(key) ?? []) l();
    },
  };
}

/** The browser's store (`window.localStorage` is only touched when a snapshot is read or saved). */
export const browserTicks = createTickStore(() => window.localStorage);
