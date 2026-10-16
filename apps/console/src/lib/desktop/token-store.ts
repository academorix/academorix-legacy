import type { TokenStore } from "@academorix/identity";

import { invoke } from "./runtime";

/*
 * The desktop app's session token lives in the operating system's keychain (macOS Keychain,
 * Windows Credential Manager, Secret Service on Linux), written and read by the Rust side
 * (`src-tauri/src/keychain.rs`). The webview never keeps it in localStorage, a cookie or a file.
 * A keychain failure reads as "no token" (the member signs in again), never as an exception that
 * breaks the screen; `set` failures surface, because a token we couldn't keep must not look like
 * a successful sign-in.
 *
 * One copy in memory so a burst of requests reads the keychain once.
 */
export function keychainTokenStore(): TokenStore {
  let cached: { value: string | null } | null = null;
  return {
    async get() {
      if (cached) return cached.value;
      const value = await invoke<string | null>("session_token_get").catch(() => null);
      cached = { value };
      return value;
    },
    async set(token) {
      await invoke("session_token_set", { token });
      cached = { value: token };
    },
    async clear() {
      cached = { value: null };
      await invoke("session_token_clear").catch(() => undefined);
    },
  };
}
