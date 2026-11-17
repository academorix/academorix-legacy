/*
 * One storage helper for every app. Reading or writing `localStorage`, `sessionStorage`,
 * `AsyncStorage` or `SecureStore` can throw (private window, blocked site data, a full disk, a
 * missing native module) and a stored value can be old, hand-edited or from another version. A
 * screen must never break on either, so every call here answers a fallback instead of throwing:
 * `get` returns the fallback, `set` and `remove` return false.
 *
 * `createSafeStore` wraps a synchronous backend (the browser's storage), `createAsyncSafeStore` an
 * asynchronous one (the phone's). The backends live in `@academorix/logic/react` (web) and
 * `@academorix/logic/native`; `memoryBackend` is for tests and for a place with no storage at all.
 */

export interface SyncBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AsyncBackend {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SafeStoreOptions {
  /** Put in front of every key, e.g. `academorix.console.` (default none). */
  prefix?: string;
}

/** How to read one stored JSON value. */
export interface ReadOptions<T> {
  /** Answered when nothing is stored, the JSON is broken, the validator refuses or storage throws. */
  fallback: T;
  /** Accepts what was stored, or the value is not used. Without one, any parsed JSON is trusted. */
  validate?: (value: unknown) => value is T;
}

export interface SafeStore {
  /** The stored string, or null. */
  getString(key: string): string | null;
  /** The stored JSON value, checked by `validate`, or the fallback. */
  get<T>(key: string, options: ReadOptions<T>): T;
  /** Stores a string; false when storage refused. */
  setString(key: string, value: string): boolean;
  /** Stores a JSON value; false when it cannot be written (a cycle, a BigInt) or storage refused. */
  set(key: string, value: unknown): boolean;
  /** Removes a key; false when storage refused. */
  remove(key: string): boolean;
}

export interface AsyncSafeStore {
  getString(key: string): Promise<string | null>;
  get<T>(key: string, options: ReadOptions<T>): Promise<T>;
  setString(key: string, value: string): Promise<boolean>;
  set(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<boolean>;
}

function parse<T>(raw: string | null, { fallback, validate }: ReadOptions<T>): T {
  if (raw === null) return fallback;
  try {
    const value: unknown = JSON.parse(raw);
    if (validate) return validate(value) ? value : fallback;
    return value as T;
  } catch {
    return fallback;
  }
}

function stringify(value: unknown): string | null {
  try {
    // `undefined`, a function and a symbol stringify to undefined: nothing to store.
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
}

export function createSafeStore(backend: SyncBackend, options: SafeStoreOptions = {}): SafeStore {
  const k = (key: string) => `${options.prefix ?? ""}${key}`;
  const getString = (key: string): string | null => {
    try {
      return backend.getItem(k(key));
    } catch {
      return null;
    }
  };
  const setString = (key: string, value: string): boolean => {
    try {
      backend.setItem(k(key), value);
      return true;
    } catch {
      return false;
    }
  };
  return {
    getString,
    get: (key, read) => parse(getString(key), read),
    setString,
    set: (key, value) => {
      const text = stringify(value);
      return text === null ? false : setString(key, text);
    },
    remove: (key) => {
      try {
        backend.removeItem(k(key));
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function createAsyncSafeStore(
  backend: AsyncBackend,
  options: SafeStoreOptions = {},
): AsyncSafeStore {
  const k = (key: string) => `${options.prefix ?? ""}${key}`;
  const getString = async (key: string): Promise<string | null> => {
    try {
      return await backend.getItem(k(key));
    } catch {
      return null;
    }
  };
  const setString = async (key: string, value: string): Promise<boolean> => {
    try {
      await backend.setItem(k(key), value);
      return true;
    } catch {
      return false;
    }
  };
  return {
    getString,
    get: async (key, read) => parse(await getString(key), read),
    setString,
    set: async (key, value) => {
      const text = stringify(value);
      return text === null ? false : setString(key, text);
    },
    remove: async (key) => {
      try {
        await backend.removeItem(k(key));
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** A backend that keeps values in memory: for tests, and where the platform has no storage. */
export function memoryBackend(initial: Record<string, string> = {}): SyncBackend {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}
