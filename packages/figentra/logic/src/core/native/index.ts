import type { AsyncBackend } from "../model/safe-store";

/*
 * The phone's storages as backends for `createAsyncSafeStore`. The modules are passed in, so this
 * package depends on neither: `asyncStorageBackend(AsyncStorage)`, `secureStoreBackend(SecureStore)`.
 * A session token belongs in the secure store, never in AsyncStorage (a value it must not leak is
 * read only through `readAppSecret()` or the session layer; this helper is for preferences and caches).
 */

export interface AsyncStorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
  /** AsyncStorage has it; with it a store can `clear` its prefix. */
  getAllKeys?(): Promise<readonly string[]>;
}

export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<unknown>;
  deleteItemAsync(key: string): Promise<unknown>;
}

export function asyncStorageBackend(storage: AsyncStorageLike): AsyncBackend {
  return {
    getItem: (key) => storage.getItem(key),
    setItem: async (key, value) => void (await storage.setItem(key, value)),
    removeItem: async (key) => void (await storage.removeItem(key)),
    ...(storage.getAllKeys ? { keys: async () => [...(await storage.getAllKeys!())] } : {}),
  };
}

export function secureStoreBackend(store: SecureStoreLike): AsyncBackend {
  return {
    getItem: (key) => store.getItemAsync(key),
    setItem: async (key, value) => void (await store.setItemAsync(key, value)),
    removeItem: async (key) => void (await store.deleteItemAsync(key)),
  };
}
