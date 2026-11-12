/*
 * The smallest facts about the desktop (Tauri) shell, for code every page load carries: is this
 * the app, which platform, and how to call a shell command. `withGlobalTauri` exposes the API on
 * `window.__TAURI__`, so the web build needs no @tauri-apps import. The full bridge
 * (`lib/desktop.ts`) is loaded only inside the app.
 */
type Invoke = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

interface TauriGlobal {
  event: { listen: (name: string, cb: (e: { payload: string }) => void) => Promise<() => void> };
  core?: { invoke?: Invoke };
}

export const tauriGlobal = (): TauriGlobal | undefined =>
  (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

export const isDesktop = (): boolean => tauriGlobal() !== undefined;

/** Calls a shell command; resolves `undefined` in a browser or when the shell refuses. */
export async function invokeShell<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T | undefined> {
  try {
    return await tauriGlobal()?.core?.invoke?.<T>(cmd, args);
  } catch {
    return undefined;
  }
}

/** "mac" | "windows" | "linux": which words the desktop's own places take (Dock, menu bar …). */
export function desktopPlatform(): "mac" | "windows" | "linux" {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  return /Mac/i.test(ua) ? "mac" : /Win/i.test(ua) ? "windows" : "linux";
}
