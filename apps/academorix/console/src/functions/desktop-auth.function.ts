import type { TokenStore } from "@academorix/identity";

import {
  type BrowserSignInResult,
  createPkce,
  signInWithBrowser,
} from "./desktop-browser-sign-in.function";

/*
 * Desktop (Tauri) auth, backlog 3D.4. In the desktop shell the session is a bearer token kept in
 * the OS keychain (Rust commands in `src-tauri/src/auth.rs`), not the browser cookie; sign-in runs
 * in the system browser and returns by deep link as a one-time code (`desktop-browser-sign-in.ts`
 * has the flow). On the web every export is inert (`isDesktop()` is false).
 *
 * The token is never put in webview storage, a URL, a log or an analytics event: it lives in the
 * keychain and in the shell's memory, and this page reads it only to send it as the API bearer.
 */

type TauriGlobal = {
  core: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  event: {
    listen(
      name: string,
      cb: (e: { payload: { code: string; state: string } }) => void,
    ): Promise<() => void>;
  };
};

const tauri = (): TauriGlobal | null =>
  typeof window === "undefined"
    ? null
    : ((window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null);

export const isDesktop = (): boolean => tauri() !== null;

export const desktopToken = (): Promise<string | null> =>
  tauri()?.core.invoke<string | null>("auth_get_token") ?? Promise.resolve(null);

/**
 * Stores the token. Only the main window may (`capabilities/default.json`): the check-in station
 * and the schedule window read it but never write it, so a refusal there is not an error (the
 * main window stores a rotated token when it sees one).
 */
export const storeDesktopToken = async (token: string): Promise<void> => {
  await tauri()
    ?.core.invoke("auth_set_token", { token })
    .catch(() => undefined);
};

export const clearDesktopToken = async (): Promise<void> => {
  await tauri()?.core.invoke("auth_clear_token");
};

/**
 * The identity client's token store, over the keychain commands. A keychain that can't be read
 * (locked, denied) reads as "no token": the person signs in again.
 */
export const desktopTokenStore: TokenStore = {
  get: () => desktopToken().catch(() => null),
  set: storeDesktopToken,
  clear: () => clearDesktopToken().catch(() => undefined),
};

/**
 * One sign-in through the system browser. The shell opens this build's console (the page names
 * no host) and lets back only the callback carrying this attempt's state; `exchange` trades the
 * code for the app's own session.
 */
export function signInWithSystemBrowser(
  exchange: (input: { code: string; codeVerifier: string; state: string }) => Promise<void>,
  signal?: AbortSignal,
): Promise<BrowserSignInResult> {
  const t = tauri();
  if (!t) return Promise.resolve({ ok: false, reason: "failed", error: new Error("not the app") });
  return signInWithBrowser(
    {
      pkce: () => createPkce(),
      open: (input) => t.core.invoke("auth_open_browser", input),
      onCallback: (handler) => t.event.listen("auth://code", (e) => handler(e.payload)),
      exchange,
    },
    signal,
  );
}
