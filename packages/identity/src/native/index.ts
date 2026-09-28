import type { TokenStore } from "../core/client";

/*
 * @academorix/identity/native — the Expo app.
 *
 * Bearer tokens (server `bearer()` plugin) kept in pluggable secure storage. The package does
 * not import `expo-secure-store` itself — the app passes it in — so this entry stays free of
 * native modules and the package keeps no copy of react-native / expo.
 *
 *   import * as SecureStore from "expo-secure-store";
 *   const store = secureTokenStore(SecureStore, "academorix.session");
 *   // live (Better Auth, bearer) — a separate subpath so fixture builds don't bundle better-auth:
 *   import { createNativeIdentityClient } from "@academorix/identity/native/live";
 *   const identity = createNativeIdentityClient({ baseURL, storage: store });
 *
 * Face ID unlock / payment re-auth: `BiometricGate` from the root entry; the
 * `expo-local-authentication` implementation is a follow-up (native module, dev-build rebuild).
 */

/** The subset of `expo-secure-store` this needs — any secure key/value store with this shape. */
export interface SecureStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** A `TokenStore` over secure storage. Storage failures read as "no token". */
export function secureTokenStore(storage: SecureStorage, key: string): TokenStore {
  return {
    get: () => storage.getItemAsync(key).catch(() => null),
    set: (t) => storage.setItemAsync(key, t).catch(() => undefined),
    clear: () => storage.deleteItemAsync(key).catch(() => undefined),
  };
}
