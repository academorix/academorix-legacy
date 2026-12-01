// Academorix file contract:
// Purpose: the desktop layer in the Electron app: each Tauri shell command the console sends becomes its Electron bridge key
//          (`invokeShell`), the commands whose answer the console reads have typed helpers that check main's answer, and
//          the shell's events (menu clicks, "show welcome again", links) reach the console the same way as in Tauri; the
//          modules' commands go to the native menus through `menu.set_commands` and come back as `menu:command` (ACA-2856).
// Boundary: desktop-only (build/desktop.ts DESKTOP_ONLY_SOURCES); callers guard with __DESKTOP__ so the web build drops it.
//           Names come from desktop-bridge.generated.ts; main checks every call again (sender, window, input).
// Runtime: the console inside the Electron desktop app.
// Governing contract: apps/desktop/README.md ("The desktop layer", "The bridge"); ACA-1201; ACA-2835.

import type { NativeCommand } from "@academorix/domain";

import type { DesktopBridgeKey } from "./desktop-bridge.generated";
import { navigatePath } from "./electron-launcher-model";
import { electronShell } from "./electron-shell";

type Args = Readonly<Record<string, unknown>>;

/** A Tauri command's Electron key, and the part of its arguments the key takes. */
export interface ElectronRoute {
  key: DesktopBridgeKey;
  input?: (args: Args) => unknown;
}

/**
 * The Tauri commands (lib/desktop.ts, lib/desktop-welcome.ts) the Electron shell answers. A command not here (the
 * keychain sign-in, live sockets, printing, the station's windows, updates) is the Tauri shell's only: in Electron it
 * resolves `undefined`, as in a browser.
 */
export const ELECTRON_COMMANDS: Readonly<Record<string, ElectronRoute>> = {
  desktop_welcome_done: { key: "welcome.finish" },
  desktop_shell_prefs: { key: "shell.prefs" },
  desktop_set_shell_prefs: {
    key: "shell.set_prefs",
    input: (a) => ({ tray: a.tray, badge: a.badge, sounds: a.sounds }),
  },
  desktop_open_at_login: { key: "shell.open_at_login" },
  desktop_set_open_at_login: {
    key: "shell.set_open_at_login",
    input: (a) => ({ enabled: a.enabled }),
  },
  desktop_set_attention: { key: "badge.set", input: (a) => ({ count: a.count }) },
  desktop_notify: { key: "notify.show", input: (a) => ({ title: a.title, body: a.body }) },
  desktop_notification_state: { key: "notify.state" },
  // Electron has no permission call: main records the press and shows a first notification at once, so macOS asks then
  // (it asks at an app's first notification), never later at a moment nobody chose.
  desktop_allow_notifications: {
    key: "notify.allow",
    input: (a) => ({ title: a.title, body: a.body }),
  },
  desktop_menu_text: { key: "menu.set_text", input: (a) => ({ entries: a.entries }) },
  desktop_set_menu_state: {
    key: "menu.set_state",
    input: (a) => ({ signedIn: a.signedIn, enabled: a.enabled, academies: a.academies }),
  },
  desktop_set_typing: { key: "menu.set_typing", input: (a) => ({ typing: a.typing }) },
};

/** Runs a Tauri command in the Electron app; resolves main's answer, or undefined when Electron has no such command. */
export async function electronCommand(cmd: string, args: Args = {}): Promise<unknown> {
  const shell = electronShell();
  const route = Object.hasOwn(ELECTRON_COMMANDS, cmd) ? ELECTRON_COMMANDS[cmd] : undefined;
  if (!shell || !route) return undefined;
  return shell.invoke(route.key, route.input ? route.input(args) : undefined);
}

const isRecord = (value: unknown): value is object => typeof value === "object" && value !== null;

/** The shell preferences main answers (`shell.prefs`, `shell.set_prefs`), or undefined when the answer is odd. */
export interface ElectronPrefs {
  tray: boolean;
  badge: boolean;
  sounds: boolean;
}

export function readPrefs(answer: unknown): ElectronPrefs | undefined {
  if (!isRecord(answer)) return undefined;
  const tray: unknown = Reflect.get(answer, "tray");
  const badge: unknown = Reflect.get(answer, "badge");
  const sounds: unknown = Reflect.get(answer, "sounds");
  if (typeof tray !== "boolean" || typeof badge !== "boolean") return undefined;
  return { tray, badge, sounds: sounds !== false };
}

/** `shell.set_open_at_login`'s answer. */
export function readLoginAnswer(
  answer: unknown,
): { enabled: boolean; failed: boolean } | undefined {
  if (!isRecord(answer)) return undefined;
  const enabled: unknown = Reflect.get(answer, "enabled");
  const failed: unknown = Reflect.get(answer, "failed");
  return typeof enabled === "boolean" && typeof failed === "boolean"
    ? { enabled, failed }
    : undefined;
}

/** `notify.state`'s answer in the console's words; anything else is "unavailable". */
export const readNotifyState = (answer: unknown): "granted" | "prompt" | "unavailable" =>
  answer === "granted" || answer === "prompt" ? answer : "unavailable";

/** `notify.allow`'s answer; anything else is "unavailable". */
export const readNotifyAnswer = (answer: unknown): "granted" | "unavailable" =>
  answer === "granted" ? "granted" : "unavailable";

/** `shell.ready`'s answer: the in-app paths main held while the page loaded; odd entries are dropped. */
export function readReadyPaths(answer: unknown): string[] {
  if (!isRecord(answer)) return [];
  const navigate: unknown = Reflect.get(answer, "navigate");
  if (!Array.isArray(navigate)) return [];
  return navigate.flatMap((entry: unknown) => {
    const path = navigatePath({ path: entry });
    return path === null ? [] : [path];
  });
}

/** Whether `welcome.status` says the welcome is due; an odd answer or a refusal is "not due". */
export const readWelcomeStatus = (answer: unknown): boolean =>
  isRecord(answer) && Reflect.get(answer, "pending") === true;

const ask = (cmd: string, args?: Args): Promise<unknown> =>
  electronCommand(cmd, args).catch(() => undefined);

export const electronShellPrefs = async (): Promise<ElectronPrefs | undefined> =>
  readPrefs(await ask("desktop_shell_prefs"));

export const electronSetShellPrefs = async (prefs: {
  tray: boolean;
  badge: boolean;
  sounds?: boolean;
}): Promise<ElectronPrefs | undefined> => readPrefs(await ask("desktop_set_shell_prefs", prefs));

export const electronOpensAtLogin = async (): Promise<boolean> =>
  (await ask("desktop_open_at_login")) === true;

export const electronSetOpensAtLogin = async (
  enabled: boolean,
): Promise<{ enabled: boolean; failed: boolean } | undefined> =>
  readLoginAnswer(await ask("desktop_set_open_at_login", { enabled }));

export const electronNotificationState = async (): Promise<"granted" | "prompt" | "unavailable"> =>
  readNotifyState(await ask("desktop_notification_state"));

/** The press on "Turn on notifications"; `first` is the notification shown at once (the OS asks then). */
export const electronAllowNotifications = async (first: {
  title: string;
  body: string;
}): Promise<"granted" | "unavailable"> =>
  readNotifyAnswer(await ask("desktop_allow_notifications", first));

export const electronWelcomeStatus = async (): Promise<boolean> =>
  readWelcomeStatus(
    await electronShell()
      ?.invoke("welcome.status")
      .catch(() => undefined),
  );

/** Window menu clicks (`desktop:menu`, the item's id); the returned function stops listening. */
export function listenElectronMenu(onItem: (id: string) => void): () => void {
  const shell = electronShell();
  if (!shell) return () => {};
  return shell.on("desktop:menu", (payload) => {
    if (typeof payload === "string") onItem(payload);
  });
}

/**
 * The modules' commands for the native menus (ACA-2856, `menu.set_commands`): the list the command registry built, already
 * checked with the contract's zod schema; main checks it again and answers a click with `menu:command`.
 */
export function electronSetCommands(items: readonly NativeCommand[]): void {
  void electronShell()
    ?.invoke("menu.set_commands", { items })
    .catch(() => undefined);
}

/** A click on one of those commands (`menu:command`): its id, nothing else; the returned function stops listening. */
export function listenElectronCommands(onCommand: (id: string) => void): () => void {
  const shell = electronShell();
  if (!shell) return () => {};
  return shell.on("menu:command", (payload) => {
    if (typeof payload === "string") onCommand(payload);
  });
}

/** Non-production builds: Help → "Show welcome again". */
export function listenElectronWelcome(onShow: () => void): () => void {
  const shell = electronShell();
  if (!shell) return () => {};
  return shell.on("desktop:welcome", () => onShow());
}

/**
 * The page listens for links (lib/desktop.ts `listenShell`, Tauri's `desktop_ready`): links opened in the app arrive as
 * `desktop:navigate`, and `shell.ready` tells main so and hands over the ones it held while the page loaded.
 */
export function listenElectronShell(onNavigate: (path: string) => void): () => void {
  const shell = electronShell();
  if (!shell) return () => {};
  const off = shell.on("desktop:navigate", (payload) => {
    const path = navigatePath(payload);
    if (path) onNavigate(path);
  });
  void shell
    .invoke("shell.ready")
    .then((answer) => readReadyPaths(answer).forEach(onNavigate))
    .catch(() => undefined);
  return off;
}

/** A link opened in the app (`desktop:navigate`, `{ path }`): only that it arrived matters here. */
export function listenElectronNavigate(onLink: () => void): () => void {
  const shell = electronShell();
  if (!shell) return () => {};
  return shell.on("desktop:navigate", (payload) => {
    if (isRecord(payload) && typeof Reflect.get(payload, "path") === "string") onLink();
  });
}
