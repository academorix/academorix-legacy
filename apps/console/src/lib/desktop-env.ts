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

/** Inside the desktop app; never in the web build (`__DESKTOP__`, vite.config.ts). */
export const isDesktop = (): boolean => __DESKTOP__ && tauriGlobal() !== undefined;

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

/*
 * The check-in station's route (backlog 3D.7), here rather than in the bridge so the gates every
 * page load carries (session replay, the consent card, the route gate) need not load the bridge.
 */
export const KIOSK_PATH = "/front-desk/kiosk";
/** The station's route, for gates that switch things off on it (session replay, the consent card). */
export const KIOSK_ROUTE = /^\/front-desk\/kiosk(\/|$)/;
export const isKioskPath = (pathname: string): boolean => KIOSK_ROUTE.test(pathname);
