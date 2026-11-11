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
 * build needs no @tauri-apps import and everything here is a no-op in a browser. The page holds
 * no plugin permission: it listens to the shell's events and calls the shell's own commands
 * (`src-tauri/src/{native,shell,kiosk,startup}.rs`), each granted by name in
 * `src-tauri/capabilities/`.
 */
interface TauriGlobal {
  event: { listen: (name: string, cb: (e: { payload: string }) => void) => Promise<() => void> };
  core?: { invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
}

const tauri = (): TauriGlobal | undefined => (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

export const isDesktop = (): boolean => tauri() !== undefined;

/** Calls a shell command; resolves `undefined` in a browser or when the shell refuses. */
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T | undefined> {
  try {
    return await tauri()?.core?.invoke?.<T>(cmd, args);
  } catch {
    return undefined;
  }
}

/** Prefix of a "switch to this academy" menu id; the rest is the academy's id (a hint only). */
export const ACADEMY_MENU_PREFIX = "academy:";

/** Where the menu's navigation items go. */
export const MENU_ROUTES: Readonly<Record<string, string>> = {
  "new-athlete": "/people/athletes/new",
  today: "/schedule/calendar",
  reception: "/front-desk",
  "tray-approvals": "/front-desk/approvals",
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
  const t = tauri();
  if (!t) return () => {};
  const un = t.event.listen("desktop:menu", (e) => runMenuAction(e.payload, ctx()));
  return () => void un.then((f) => f());
}

export interface MenuTextEntry {
  id: string;
  label?: string;
  accelerator?: string;
}

/**
 * Give the native menus their labels in the person's language, and their accelerators from the
 * console's one shortcut table.
 */
export function setDesktopMenuText(labels: Readonly<Record<string, string>>): void {
  if (!isDesktop()) return;
  const accelerators = new Map(menuAccelerators().map((a) => [a.id, a.accelerator]));
  const entries: MenuTextEntry[] = Object.entries(labels).map(([id, label]) => {
    const accelerator = accelerators.get(id);
    accelerators.delete(id);
    return accelerator ? { id, label, accelerator } : { id, label };
  });
  for (const [id, accelerator] of accelerators) entries.push({ id, accelerator });
  void invoke("desktop_menu_text", { entries });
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

export const SIGNED_OUT_MENU: DesktopMenuState = { signedIn: false, enabled: [], academies: [] };

/** The window menu, the tray and the Dock menu follow the session (`desktop_set_menu_state`). */
export function setDesktopMenuState(state: DesktopMenuState): void {
  if (!isDesktop()) return;
  void invoke("desktop_set_menu_state", { ...state });
}

/**
 * Pending approvals: Dock / taskbar badge, the tray's tooltip and the approvals menu items;
 * 0 clears them.
 */
export function setDesktopAttention(count: number, tooltip: string, approvalsLabel: string): void {
  if (!isDesktop()) return;
  void invoke("desktop_set_attention", { count: Math.max(0, count), tooltip, approvalsLabel });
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
 * offer `openDesktopNotificationSettings`.
 */
export const allowDesktopNotifications = async (): Promise<NotificationPermission> =>
  (await invoke<NotificationPermission>("desktop_allow_notifications")) ?? "unavailable";

/** Open the OS's notification settings. */
export const openDesktopNotificationSettings = () => invoke("desktop_open_notification_settings");

/** Whether the app opens when the person logs in to this computer. */
export const desktopOpensAtLogin = async (): Promise<boolean> =>
  (await invoke<boolean>("desktop_open_at_login")) === true;

/** Turn "Open at login" on or off; resolves the state afterwards. */
export const setDesktopOpensAtLogin = async (enabled: boolean): Promise<boolean> =>
  (await invoke<boolean>("desktop_set_open_at_login", { enabled })) === true;

/**
 * The first-run welcome is over: the shell records it and moves the window from the compact
 * welcome size to its normal place (eased unless `animate` is false).
 */
export const welcomeDone = (animate: boolean) => invoke("desktop_welcome_done", { animate });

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

/** Opens the fullscreen check-in station window (front desk). Commands live in src-tauri/src/kiosk.rs. */
export const openKiosk = () => invoke("open_kiosk");

/** Opens the schedule in its own window beside the front desk. */
export const openScheduleWindow = () => invoke("open_schedule_window");
