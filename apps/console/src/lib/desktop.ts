/*
 * The desktop app's native shell as the page sees it (backlog 3D.6): application menu, tray,
 * dock / taskbar badge and native notifications. Tauri's `withGlobalTauri` puts `__TAURI__` on
 * the page; in a browser there is none and every function here is a no-op.
 *
 * Rust (src-tauri/src/native.rs) owns the native objects; the page gets no plugin permission.
 * It listens for one event and calls three app commands:
 *
 *   desktop:menu           payload: the id of the menu / tray item that was chosen
 *   desktop_menu_text      translated label + enabled flag per menu item id
 *   desktop_allow_notifications  the person switched a notification kind on (OS permission)
 *   desktop_set_attention  pending approvals -> dock badge, tray tooltip + title, tray item
 *   desktop_notify         a native notification (title + body, never a child's name)
 *
 * Files and printing (backlog 3D.8, src-tauri/src/files.rs):
 *
 *   desktop_save_file      the OS save dialog; the bytes are the raw body, the suggested name is
 *                          the percent-encoded `x-filename` header. true = written, false = cancelled
 *   desktop_print          the OS print dialog for the page (the document is already mounted)
 */
import { invokeDesktop, isDesktopShell } from "./desktop-shell";

type InvokeArgs = Record<string, unknown> | ArrayBuffer | Uint8Array;
type Invoke = (
  cmd: string,
  args?: InvokeArgs,
  options?: { headers?: Record<string, string> },
) => Promise<unknown>;
type Listen = (event: string, handler: (e: { payload: unknown }) => void) => Promise<() => void>;
interface TauriGlobal {
  core?: { invoke?: Invoke };
  event?: { listen?: Listen };
}

const tauri = (): TauriGlobal | undefined => (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

/** Whether the console runs inside the desktop app. */
export const isDesktop = (): boolean => typeof tauri()?.core?.invoke === "function";

/** What the console does for a native menu / tray item (ids are defined in native.rs). */
export type MenuAction =
  | { kind: "palette" }
  | { kind: "preferences" }
  | { kind: "shortcuts" }
  | { kind: "help" }
  | { kind: "signOut" }
  | { kind: "navigate"; to: string };

/** The route behind "New Athlete" (⌘N) and the tray's approvals item. */
export const NEW_ATHLETE_PATH = "/people/athletes/new";
export const APPROVALS_PATH = "/front-desk/approvals";

/** Menu item id → action; ids the console does not know return null. */
export function menuAction(id: unknown): MenuAction | null {
  switch (id) {
    case "palette":
    case "search":
      return { kind: "palette" };
    case "preferences":
      return { kind: "preferences" };
    case "shortcuts":
      return { kind: "shortcuts" };
    case "help":
      return { kind: "help" };
    case "sign-out":
      return { kind: "signOut" };
    case "new-athlete":
      return { kind: "navigate", to: NEW_ATHLETE_PATH };
    case "tray-approvals":
      return { kind: "navigate", to: APPROVALS_PATH };
    default:
      return null;
  }
}

let lastMenuAt = Number.NEGATIVE_INFINITY;
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/**
 * True for a moment after a native menu event. A shortcut such as ⌘K can reach both the menu
 * accelerator and the page's own key handler (Windows / Linux); the page's toggle checks this so
 * the two never cancel each other out.
 */
export const justHandledByMenu = (): boolean => now() - lastMenuAt < 400;

/** Listen for native menu / tray clicks; returns the unlisten function (a no-op in a browser). */
export function listenMenu(handler: (action: MenuAction) => void): () => void {
  const listen = tauri()?.event?.listen;
  if (!listen) return () => undefined;
  let off: (() => void) | null = null;
  let stopped = false;
  void listen("desktop:menu", (e) => {
    const action = menuAction(e.payload);
    if (!action) return;
    lastMenuAt = now();
    handler(action);
  }).then((f) => {
    if (stopped) f();
    else off = f;
  });
  return () => {
    stopped = true;
    off?.();
  };
}

export interface MenuText {
  id: string;
  label?: string;
  enabled?: boolean;
}

/** Native menu item and submenu ids the page labels (the contract with native.rs). */
export const MENU_IDS = {
  app: "menu-app",
  file: "menu-file",
  edit: "menu-edit",
  go: "menu-go",
  view: "menu-view",
  window: "menu-window",
  help: "menu-help",
  palette: "palette",
  search: "search",
  newAthlete: "new-athlete",
  approvals: "tray-approvals-menu",
  preferences: "preferences",
  shortcuts: "shortcuts",
  helpItem: "help",
  signOut: "sign-out",
  trayOpen: "tray-open",
  trayApprovals: "tray-approvals",
} as const;

const invoke = (cmd: string, args: Record<string, unknown>): void => {
  const call = tauri()?.core?.invoke;
  if (!call) return;
  // A native hiccup (no tray on this desktop, notifications refused) never breaks the page.
  void call(cmd, args).catch(() => undefined);
};

/** Translate / enable the native menu items. */
export function setMenuText(entries: readonly MenuText[]): void {
  invoke("desktop_menu_text", { entries });
}

/** Pending approvals: dock / launcher badge, tray tooltip + title, tray approvals item. */
export function setAttention(o: { count: number; tooltip: string; approvalsLabel: string }): void {
  const count = Number.isFinite(o.count) ? Math.max(0, Math.floor(o.count)) : 0;
  invoke("desktop_set_attention", {
    count,
    tooltip: o.tooltip,
    approvalsLabel: o.approvalsLabel,
  });
}

/**
 * A native notification. Shown only when the OS has granted permission, which is asked for
 * from the Preferences switch (`allowDesktopNotifications`), never on launch.
 */
export function notifyDesktop(title: string, body = ""): void {
  invoke("desktop_notify", { title, body });
}

/** Ask the OS for notification permission; called when the person switches a kind on. */
export function allowDesktopNotifications(): void {
  invoke("desktop_allow_notifications", {});
}

/*
 * The console's extra windows (backlog 3D.7): the front-desk check-in station and the schedule
 * beside it. In the desktop app they are real windows (src-tauri/src/kiosk.rs); in a browser
 * the station is a full page and the schedule opens in a named tab, so the front desk works the
 * same everywhere. Every function resolves once the window is requested and rejects when it
 * could not be opened.
 */

export const KIOSK_PATH = "/front-desk/kiosk";
export const SCHEDULE_WINDOW_PATH = "/schedule/calendar";
const SCHEDULE_TAB = "academorix-schedule";

/** Opens the fullscreen check-in station: its own window on the desktop, the page in a browser. */
export async function openKiosk(navigate: (path: string) => void): Promise<void> {
  if (await invokeDesktop("open_kiosk")) return;
  navigate(KIOSK_PATH);
}

/** Opens the schedule beside the front desk: its own window on the desktop, a named tab in a browser. */
export async function openScheduleWindow(): Promise<void> {
  if (await invokeDesktop("open_schedule_window")) return;
  window.open(SCHEDULE_WINDOW_PATH, SCHEDULE_TAB);
}

/** The station reports its lock state so a locked window cannot be closed from the keyboard. */
export async function setKioskLocked(locked: boolean): Promise<void> {
  await invokeDesktop("set_kiosk_locked", { locked });
}

/**
 * Closes the station (desktop) or leaves it for `to` (browser). Call it only once unlocked.
 * `to` is an in-app path; the desktop window just closes.
 */
export async function exitKiosk(
  navigate: (path: string) => void,
  to = "/front-desk",
): Promise<void> {
  if (await invokeDesktop("exit_kiosk")) return;
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
  navigate(to);
}

/** Browser fullscreen (the desktop window is already fullscreen). False when there is nothing to toggle. */
export const canToggleFullscreen = (): boolean =>
  !isDesktopShell() && document.fullscreenEnabled === true;

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}

/** The request header `desktop_save_file` reads the suggested name from (contract with files.rs). */
export const SAVE_NAME_HEADER = "x-filename";

/**
 * Save bytes through the OS save dialog. Resolves `true` when a file was written, `false` when the
 * person cancelled, and `null` outside the desktop app (the caller falls back to a download).
 * Rejects when the native side failed (no permission to write there, disk full …).
 */
export async function saveFileNative(filename: string, bytes: Uint8Array): Promise<boolean | null> {
  const call = tauri()?.core?.invoke;
  if (!call) return null;
  const saved = await call("desktop_save_file", bytes, {
    headers: { [SAVE_NAME_HEADER]: encodeURIComponent(filename) },
  });
  return saved === true;
}

/**
 * The print dialog for what the page shows now. In the desktop app the native shell opens it
 * (WKWebView ignores `window.print()` in an embedded webview); in a browser it is `window.print()`.
 */
export async function printPage(): Promise<void> {
  const call = tauri()?.core?.invoke;
  if (call) {
    try {
      await call("desktop_print", {});
      return;
    } catch {
      // The native dialog is unavailable: the webview's own is the fallback.
    }
  }
  (globalThis as { print?: () => void }).print?.();
}
