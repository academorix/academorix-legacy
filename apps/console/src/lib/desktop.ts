import {
  isShortcutEcho,
  markShortcutFired,
  MENU_SHORTCUTS,
  menuAccelerators,
} from "@/components/platform/command-center/shortcuts";
import {
  OPEN_HELP_EVENT,
  OPEN_PALETTE_EVENT,
  OPEN_PREFERENCES_EVENT,
  OPEN_SHORTCUTS_EVENT,
} from "@/components/platform/events";

import { markStationEntry } from "./kiosk-lock";

/**
 * Desktop (Tauri) bridge. `withGlobalTauri` exposes the API on `window.__TAURI__`, so the web
 * build needs no @tauri-apps import and everything here is a no-op in a browser.
 */
interface TauriGlobal {
  event: { listen: (name: string, cb: (e: { payload: string }) => void) => Promise<() => void> };
  window: { getCurrentWindow: () => { setBadgeCount: (n?: number) => Promise<void> } };
  notification: {
    isPermissionGranted: () => Promise<boolean>;
    requestPermission: () => Promise<string>;
    sendNotification: (o: { title: string; body?: string }) => void;
  };
  core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
}

const tauri = (): TauriGlobal | undefined => (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

export const isDesktop = (): boolean => tauri() !== undefined;

/** Native menu item id -> what the console does (ids are defined in src-tauri/src/native.rs). */
export function runMenuAction(id: string, navigate: (to: string) => void): void {
  // The page's own keydown may already have run this shortcut (3D.17).
  const shortcut = MENU_SHORTCUTS[id];
  if (shortcut) {
    if (isShortcutEcho(shortcut)) return;
    markShortcutFired(shortcut);
  }
  if (id === "palette" || id === "search") window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
  else if (id === "preferences") window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
  else if (id === "shortcuts") window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
  else if (id === "help") window.dispatchEvent(new Event(OPEN_HELP_EVENT));
  else if (id === "new-athlete") navigate("/people/athletes/new");
}

/**
 * Listen for native menu clicks (event `desktop:menu`, src-tauri/src/native.rs) and give the
 * menu its accelerators from the shortcut table; returns the unlisten function (a no-op in a
 * browser).
 */
export function listenMenu(navigate: (to: string) => void): () => void {
  const t = tauri();
  if (!t) return () => {};
  void t.core?.invoke?.("desktop_menu_text", { entries: menuAccelerators() });
  const un = t.event.listen("desktop:menu", (e) => runMenuAction(e.payload, navigate));
  return () => void un.then((f) => f());
}

/** Dock / taskbar badge, e.g. pending approvals; 0 clears it. */
export function setDesktopBadge(count: number): void {
  void tauri()
    ?.window.getCurrentWindow()
    .setBadgeCount(count > 0 ? count : undefined);
}

/** Native notification for approvals, check-ins and messages; asks permission once. */
export async function notifyDesktop(title: string, body?: string): Promise<void> {
  const n = tauri()?.notification;
  if (!n) return;
  if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== "granted") return;
  n.sendNotification({ title, body });
}

/*
 * The console's extra windows (backlog 3D.7): the front-desk check-in station and the schedule
 * beside it. In the desktop app they are real windows (src-tauri/src/kiosk.rs); in a browser the
 * station is a full page and the schedule opens in a named tab, so the front desk works the same
 * everywhere. Each function resolves once the window is requested and rejects when it could not
 * be opened.
 */

export const KIOSK_PATH = "/front-desk/kiosk";
/** The station's route, for gates that switch things off on it (session replay, the consent card). */
export const KIOSK_ROUTE = /^\/front-desk\/kiosk(\/|$)/;
export const isKioskPath = (pathname: string): boolean => KIOSK_ROUTE.test(pathname);
export const SCHEDULE_WINDOW_PATH = "/schedule/calendar";
const SCHEDULE_TAB = "academorix-schedule";

/** Runs one of the shell's own commands; false in a browser (nothing was called). */
async function invokeDesktop(cmd: string, args?: Record<string, unknown>): Promise<boolean> {
  const invoke = tauri()?.core?.invoke;
  if (!invoke) return false;
  await invoke(cmd, args);
  return true;
}

/** In-app navigation; the station asks for `replace` so Back never returns to the console. */
export type NavigateTo = (path: string, options?: { replace?: boolean }) => void;

/**
 * Opens the fullscreen check-in station: its own window on the desktop, the page in a browser.
 * The browser page replaces the current history entry, so Back from the station can't land on
 * the console (review H2).
 */
export async function openKiosk(navigate: NavigateTo): Promise<void> {
  // The press is what allows a first PIN to be set (lib/kiosk-lock.ts); the desktop window
  // shares this device's storage, so the note is visible to it too.
  try {
    markStationEntry(window.localStorage, Date.now());
  } catch {
    // Storage blocked: the station says so itself.
  }
  if (await invokeDesktop("open_kiosk")) return;
  navigate(KIOSK_PATH, { replace: true });
}

/** Opens the schedule beside the front desk: its own window on the desktop, a named tab in a browser. */
export async function openScheduleWindow(): Promise<void> {
  if (await invokeDesktop("open_schedule_window")) return;
  window.open(SCHEDULE_WINDOW_PATH, SCHEDULE_TAB);
}

/** The station reports its lock state, so a locked window cannot be closed from the keyboard. */
export async function setKioskLocked(locked: boolean): Promise<void> {
  await invokeDesktop("set_kiosk_locked", { locked });
}

/**
 * Closes the station (desktop) or leaves it for `to` (browser). Call it only once unlocked.
 * `to` is an in-app path; the desktop window just closes.
 */
export async function exitKiosk(navigate: NavigateTo, to = "/front-desk"): Promise<void> {
  if (await invokeDesktop("exit_kiosk")) return;
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
  navigate(to, { replace: true });
}

/** Browser fullscreen (the desktop window is already fullscreen). False when there is nothing to toggle. */
export const canToggleFullscreen = (): boolean =>
  !isDesktop() && document.fullscreenEnabled === true;

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
