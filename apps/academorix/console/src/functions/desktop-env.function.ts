import { electronCommand } from "./electron-commands";
import { isElectronShell } from "./electron-shell";

/*
 * The smallest facts about the desktop app, for code every page load carries: is this the app,
 * which shell, which platform, and how to call a shell command. Both shells are the desktop app
 * (ACA-1201): Tauri (`withGlobalTauri` exposes its API on `window.__TAURI__`, so the web build
 * needs no @tauri-apps import) and Electron (its preload's `window.academorixDesktop`, reached
 * through `lib/electron-shell.ts`). The Electron half is desktop-only: every use sits behind
 * `__DESKTOP__`, so the web build drops it.
 */
type Invoke = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

interface TauriGlobal {
  event: { listen: (name: string, cb: (e: { payload: string }) => void) => Promise<() => void> };
  core?: { invoke?: Invoke };
}

export const tauriGlobal = (): TauriGlobal | undefined =>
  (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

/** Inside the Tauri desktop app (`src-tauri`); never in the web build. */
export const isTauriShell = (): boolean => __DESKTOP__ && tauriGlobal() !== undefined;

/**
 * Inside the desktop app, either shell (Tauri or Electron); never in the web build (`__DESKTOP__`,
 * vite.config.ts). A feature only one shell has asks `isTauriShell()` / `isElectronShell()`.
 */
export const isDesktop = (): boolean => isTauriShell() || (__DESKTOP__ && isElectronShell());

/**
 * Calls a shell command by its Tauri name; resolves `undefined` in a browser or when the shell
 * refuses. In the Electron app the command goes to its bridge key (`lib/electron-commands.ts`) and
 * resolves `undefined` too: the commands whose answer the console reads have typed helpers there,
 * which check main's answer (`lib/desktop.ts` calls them).
 */
export async function invokeShell<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T | undefined> {
  try {
    if (__DESKTOP__ && isElectronShell()) {
      await electronCommand(cmd, args);
      return undefined;
    }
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
