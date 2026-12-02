import {
  isShortcutEcho,
  isTypingTarget,
  markShortcutFired,
  MENU_SHORTCUTS,
} from "../components/platform/command-center/shortcuts";
import {
  desktopPlatform,
  invokeShell,
  isDesktop,
  isKioskPath,
  isTauriShell,
  KIOSK_PATH,
  KIOSK_ROUTE,
  tauriGlobal,
} from "./desktop-env.function";
import {
  electronAllowNotifications,
  electronNotificationState,
  electronOpensAtLogin,
  electronSetCommands,
  electronSetOpensAtLogin,
  electronSetShellPrefs,
  electronShellPrefs,
  listenElectronCommands,
  listenElectronMenu,
  listenElectronShell,
} from "./electron-commands";
import type { NativeCommand } from "@academorix/domain";
import {
  COMMAND_DECLARATIONS,
  commandRoutes,
} from "../components/platform/command-center/command-registry";
import { isElectronShell } from "./electron-shell";
import {
  OPEN_HELP_EVENT,
  OPEN_PALETTE_EVENT,
  OPEN_PREFERENCES_EVENT,
  OPEN_SHORTCUTS_EVENT,
} from "../components/platform/events";

import { markStationEntry } from "./kiosk-lock.function";

/**
 * Desktop bridge, for both shells (ACA-1201). Tauri: `withGlobalTauri` exposes the API on
 * `window.__TAURI__`, so the web build needs no @tauri-apps import; the page holds no plugin
 * permission: it listens to the shell's events and calls the shell's own commands
 * (`src-tauri/src/{native,shell,kiosk,startup}.rs`), each granted by name in
 * `src-tauri/capabilities/`. Electron: the same calls go through its generated bridge
 * (`lib/electron-commands.ts`, apps/desktop "The desktop layer"); the station's and schedule's
 * own windows, updates and cold-start links stay Tauri's. Everything here is a no-op in a browser.
 */
const tauri = tauriGlobal;
const invoke = invokeShell;

export { desktopPlatform, isDesktop, isKioskPath, isTauriShell, KIOSK_PATH, KIOSK_ROUTE };

/** Prefix of a "switch to this academy" menu id; the rest is the academy's id (a hint only). */
export const ACADEMY_MENU_PREFIX = "academy:";

/**
 * Where the menu's navigation items go: the routes the modules declared for their commands (the command registry,
 * ACA-2856: register an athlete, today's schedule, reception …) and the shell's sign-in.
 */
export const MENU_ROUTES: Readonly<Record<string, string>> = {
  ...commandRoutes(COMMAND_DECLARATIONS),
  "sign-in": "/sign-in",
};

export interface MenuContext {
  navigate: (to: string) => void;
  /** Shell actions by menu id (`sign-out`, `assistant`, `toggle-sidebar`). */
  actions?: Readonly<Record<string, () => void>>;
  /** Switch to an academy the person belongs to (the server checks the id). */
  switchAcademy?: (tenantId: string) => void;
}

/** Native menu item id -> what the console does (ids are defined in src-tauri/src/native.rs). */
export function runMenuAction(id: string, ctx: MenuContext): void {
  // The page's own keydown may already have run this shortcut (3D.17).
  const shortcut = MENU_SHORTCUTS[id];
  if (shortcut) {
    if (isShortcutEcho(shortcut)) return;
    markShortcutFired(shortcut);
  }
  const route = MENU_ROUTES[id];
  if (id === "palette" || id === "search") window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
  else if (id === "preferences") window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
  else if (id === "shortcuts") window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
  else if (id === "help") window.dispatchEvent(new Event(OPEN_HELP_EVENT));
  else if (id === "contact")
    window.dispatchEvent(new CustomEvent(OPEN_HELP_EVENT, { detail: { contact: "question" } }));
  else if (route) ctx.navigate(route);
  else if (id.startsWith(ACADEMY_MENU_PREFIX))
    ctx.switchAcademy?.(id.slice(ACADEMY_MENU_PREFIX.length));
  else ctx.actions?.[id]?.();
}

/**
 * Listen for native menu, tray and Dock clicks (event `desktop:menu`); returns the unlisten
 * function (a no-op in a browser).
 */
export function listenMenu(ctx: () => MenuContext): () => void {
  if (__DESKTOP__ && isElectronShell()) {
    // The shell's own items (`desktop:menu`) and the modules' commands (`menu:command`, ACA-2856): both by id.
    const offMenu = listenElectronMenu((id) => runMenuAction(id, ctx()));
    const offCommands = listenElectronCommands((id) => runMenuAction(id, ctx()));
    return () => {
      offMenu();
      offCommands();
    };
  }
  const t = tauri();
  if (!t) return () => {};
  const un = t.event.listen("desktop:menu", (e) => runMenuAction(e.payload, ctx()));
  return () => void un.then((f) => f());
}

/**
 * Give the native menus their labels in the person's language. Their accelerators are not
 * sent: the shell reads them from the console's one shortcut table (`src-tauri/shortcuts.json`).
 */
export function setDesktopMenuText(labels: Readonly<Record<string, string>>): void {
  if (!isDesktop()) return;
  const entries = Object.entries(labels).map(([id, label]) => ({ id, label }));
  void invoke("desktop_menu_text", { entries });
}

/**
 * Tell the shell while a text field has the focus: it lifts the accelerators the shortcut
 * table does not mark `whileTyping`, so ⌘B in a field never toggles the sidebar. Returns the
 * unlisten function (a no-op in a browser).
 */
export function trackDesktopTyping(): () => void {
  if (!isDesktop()) return () => {};
  let typing = false;
  const report = () => {
    const now = isTypingTarget(document.activeElement);
    if (now === typing) return;
    typing = now;
    void invoke("desktop_set_typing", { typing });
  };
  document.addEventListener("focusin", report);
  document.addEventListener("focusout", report);
  report();
  return () => {
    document.removeEventListener("focusin", report);
    document.removeEventListener("focusout", report);
  };
}

export interface DesktopMenuState {
  signedIn: boolean;
  /**
   * Optional items the server's answers allow for this person: `new-athlete`, `today`,
   * `reception`, `schedule-window`, `approvals`, `kiosk`. Never computed from a role name.
   */
  enabled: readonly string[];
  /** The academies the person can switch between (their memberships). */
  academies: readonly { id: string; label: string; current: boolean }[];
}

/** The person's clock, minutes east of UTC (the tray's "until tomorrow" is their midnight). */
const utcOffsetMinutes = () => -new Date().getTimezoneOffset();

export const SIGNED_OUT_MENU: DesktopMenuState = { signedIn: false, enabled: [], academies: [] };

/**
 * The modules' commands for the native menus (ACA-2856): the Electron app builds File's "new" part, Go, the menu bar
 * and the Dock menu from this list. The Tauri shell keeps its own items (it is frozen) and reads `enabled`.
 */
export function setDesktopCommands(items: readonly NativeCommand[]): void {
  if (__DESKTOP__ && isElectronShell()) electronSetCommands(items);
}

/** The window menu, the tray and the Dock menu follow the session (`desktop_set_menu_state`). */
export function setDesktopMenuState(state: DesktopMenuState): void {
  if (!isDesktop()) return;
  void invoke("desktop_set_menu_state", { ...state, utcOffsetMinutes: utcOffsetMinutes() });
}

/**
 * Unread inbox items: the Dock / taskbar badge, the tray's tooltip and header; 0 clears them.
 */
export function setDesktopAttention(count: number, tooltip: string): void {
  if (!isDesktop()) return;
  void invoke("desktop_set_attention", { count: Math.max(0, count), tooltip });
}

/** A native notification; shown only once the person has allowed them (never asks). */
export function notifyDesktop(title: string, body = ""): void {
  if (!isDesktop()) return;
  void invoke("desktop_notify", { title, body });
}

/** What the OS answered: allowed, refused by the person, or it would not ask at all. */
export type NotificationPermission = "granted" | "denied" | "unavailable";

/**
 * Ask the OS to allow notifications (macOS shows its prompt the first time). Call it from a
 * button only, never on launch. `denied` and `unavailable` mean no prompt will come: say so and
 * offer `openDesktopNotificationSettings`. The Electron app has no permission call: it records the
 * press and shows `first` at once, so the OS asks then (Tauri asks without showing anything).
 */
export const allowDesktopNotifications = async (first: {
  title: string;
  body: string;
}): Promise<NotificationPermission> => {
  if (__DESKTOP__ && isElectronShell()) return electronAllowNotifications(first);
  return (await invoke<NotificationPermission>("desktop_allow_notifications")) ?? "unavailable";
};

/** What the OS has on record for notifications right now; never asks. */
export type OsNotificationState = "granted" | "denied" | "prompt" | "unavailable";
export const desktopNotificationState = async (): Promise<OsNotificationState> => {
  if (__DESKTOP__ && isElectronShell()) return electronNotificationState();
  return (await invoke<OsNotificationState>("desktop_notification_state")) ?? "unavailable";
};

/** Open the OS's notification settings. */
export const openDesktopNotificationSettings = () => invoke("desktop_open_notification_settings");

/** Whether the app opens when the person logs in to this computer. */
export const desktopOpensAtLogin = async (): Promise<boolean> => {
  if (__DESKTOP__ && isElectronShell()) return electronOpensAtLogin();
  return (await invoke<boolean>("desktop_open_at_login")) === true;
};

/**
 * Turn "Open at login" on or off; resolves the state afterwards and whether the OS refused the
 * change (say so: the switch must not flip back in silence).
 */
export const setDesktopOpensAtLogin = async (
  enabled: boolean,
): Promise<{ enabled: boolean; failed: boolean }> => {
  const answer =
    __DESKTOP__ && isElectronShell()
      ? await electronSetOpensAtLogin(enabled)
      : await invoke<{ enabled: boolean; failed: boolean }>("desktop_set_open_at_login", {
          enabled,
        });
  return answer ?? { enabled: false, failed: enabled };
};

/**
 * How the app behaves on this computer, kept by the shell in its data folder: `src-tauri/src/prefs.rs`,
 * or apps/desktop `functions/shell-state.function.ts` (the same file, fields and defaults).
 */
export interface ShellPrefs {
  /** Keep the icon in the menu bar / system tray. */
  tray: boolean;
  /** Show the unread count on the Dock icon / taskbar button. */
  badge: boolean;
  /** Play the app's own sounds (the first-run opening); on unless switched off. */
  sounds?: boolean;
}

const DEFAULT_PREFS: ShellPrefs = { tray: true, badge: true, sounds: true };

/** What the shell holds; the defaults (all on, the opening's sound included) when it can't say. */
export const desktopShellPrefs = async (): Promise<ShellPrefs> => {
  const held =
    __DESKTOP__ && isElectronShell()
      ? await electronShellPrefs()
      : await invoke<ShellPrefs>("desktop_shell_prefs");
  return held ?? DEFAULT_PREFS;
};

/** Saved and applied at once; resolves what the shell now holds. */
export const setDesktopShellPrefs = async (prefs: ShellPrefs): Promise<ShellPrefs> => {
  const held =
    __DESKTOP__ && isElectronShell()
      ? await electronSetShellPrefs(prefs)
      : await invoke<ShellPrefs>("desktop_set_shell_prefs", { ...prefs });
  return held ?? prefs;
};

/** What the shell held for the page while it was loading (a cold-start deep link, a staged update). */
export interface DesktopReady {
  navigate: string[];
  update: string | null;
}

/**
 * Tell the shell the page is listening: links opened in the app (`academorix://…`, console
 * links) arrive through `onNavigate`, a downloaded update through `onUpdate`. Returns the
 * unlisten function (a no-op in a browser).
 */
export function listenShell(handlers: {
  onNavigate: (path: string) => void;
  onUpdate: (version: string) => void;
}): () => void {
  // Electron: the same links through its bridge; the update notice stays the Tauri shell's.
  if (__DESKTOP__ && isElectronShell()) return listenElectronShell(handlers.onNavigate);
  const t = tauri();
  if (!t) return () => {};
  const offs = [
    t.event.listen("desktop:navigate", (e) => handlers.onNavigate(e.payload)),
    t.event.listen("desktop:update-ready", (e) => handlers.onUpdate(e.payload)),
  ];
  void invoke<DesktopReady>("desktop_ready").then((ready) => {
    ready?.navigate.forEach(handlers.onNavigate);
    if (ready?.update) handlers.onUpdate(ready.update);
  });
  return () => offs.forEach((off) => void off.then((f) => f()));
}

/** Install the downloaded update and restart the app. */
export const installDesktopUpdate = () => invoke("install_update");

/*
 * The console's extra windows (backlog 3D.7): the front-desk check-in station and the schedule
 * beside it. In the desktop app they are real windows (src-tauri/src/kiosk.rs); in a browser the
 * station is a full page and the schedule opens in a named tab, so the front desk works the same
 * everywhere. Each function resolves once the window is requested and rejects when it could not
 * be opened.
 */

export const SCHEDULE_WINDOW_PATH = "/schedule/calendar";
const SCHEDULE_TAB = "academorix-schedule";

/** Runs one of the shell's own commands; false in a browser (nothing was called). */
async function invokeDesktop(cmd: string, args?: Record<string, unknown>): Promise<boolean> {
  const call = tauri()?.core?.invoke;
  if (!call) return false;
  await call(cmd, args);
  return true;
}

/** In-app navigation; the station asks for `replace` so Back never returns to the console. */
export type NavigateTo = (path: string, options?: { replace?: boolean }) => void;

/**
 * Opens the fullscreen check-in station: its own window on the desktop, the page in a browser.
 * The browser page replaces the current history entry, so Back from the station can't land on
 * the console (review H2).
 */
export async function openKiosk(navigate: NavigateTo, owner: string | null): Promise<void> {
  // The press is what allows a first PIN to be set (lib/kiosk-lock.ts); the desktop window
  // shares this device's storage, so the note is visible to it too. The note names the member and
  // academy that pressed (`owner`, their `pinStorageKey`), so nobody else can use it. With nobody
  // signed in there is no press to record, and the open is refused.
  if (owner === null) throw new Error("no_member");
  try {
    markStationEntry(window.localStorage, owner, Date.now());
  } catch {
    // Storage blocked: the station says so itself.
  }
  if (await invokeDesktop("open_kiosk")) return;
  navigate(KIOSK_PATH, { replace: true });
}

/**
 * Opens the schedule beside the front desk: its own window in the Tauri app, a named tab in a
 * browser. The Electron app has no second window (main denies every window.open), so there the
 * schedule opens in this window through `navigate`.
 */
export async function openScheduleWindow(navigate: NavigateTo): Promise<void> {
  if (await invokeDesktop("open_schedule_window")) return;
  if (__DESKTOP__ && isElectronShell()) {
    navigate(SCHEDULE_WINDOW_PATH);
    return;
  }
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

/**
 * Browser fullscreen (the Tauri station window is already fullscreen; Electron opens the station as
 * the page, as a browser does). False when there is nothing to toggle.
 */
export const canToggleFullscreen = (): boolean =>
  !isTauriShell() && document.fullscreenEnabled === true;

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
