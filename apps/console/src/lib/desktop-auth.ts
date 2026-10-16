/*
 * Desktop (Tauri) auth, backlog 3D.4. In the desktop shell the session is a bearer token kept in
 * the OS keychain (Rust commands in `src-tauri/src/auth.rs`), not the browser cookie; sign-in runs
 * in the system browser and returns by deep link as a one-time code. On the web every export is
 * inert (`isDesktop()` is false).
 */

type TauriGlobal = {
  core: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  event: { listen(name: string, cb: (e: { payload: string }) => void): Promise<() => void> };
};

const tauri = (): TauriGlobal | null =>
  typeof window === "undefined"
    ? null
    : ((window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null);

export const isDesktop = (): boolean => tauri() !== null;

export const desktopToken = (): Promise<string | null> =>
  tauri()?.core.invoke<string | null>("auth_get_token") ?? Promise.resolve(null);

export const storeDesktopToken = async (token: string): Promise<void> => {
  await tauri()?.core.invoke("auth_set_token", { token });
};

export const clearDesktopToken = async (): Promise<void> => {
  await tauri()?.core.invoke("auth_clear_token");
};

/** Opens the hosted sign-in page in the system browser. */
export const openSystemBrowserSignIn = async (url: string): Promise<void> => {
  await tauri()?.core.invoke("auth_open_browser", { url });
};

/** Calls `onCode` with the one-time code from the `academorix://auth/callback` deep link. */
export const onDesktopAuthCode = async (onCode: (code: string) => void): Promise<() => void> =>
  (await tauri()?.event.listen("auth://code", (e) => onCode(e.payload))) ?? (() => {});
