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

/** Opens the fullscreen check-in station window (front desk). Commands live in src-tauri/src/lib.rs. */
export const openKiosk = () => tauri()?.core?.invoke?.("open_kiosk");

/** Closes the check-in station window (refused by the app outside that window). */
export const exitKiosk = () => tauri()?.core?.invoke?.("exit_kiosk");

/** Opens the schedule in its own window beside the front desk. */
export const openScheduleWindow = () => tauri()?.core?.invoke?.("open_schedule_window");
