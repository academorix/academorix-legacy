// Academorix file contract:
// Purpose: the desktop layer's bridges, the Electron half of what the console asks the Tauri shell for: the first-run welcome
//          (status, finish), shell preferences (tray, badge, opening sound), open at login, the Dock / taskbar badge, the
//          window menu (words, state, typing, the modules' commands: ACA-2856), native notifications (state, the press that
//          turns them on, show) and the page's "listening" call that hands over links held while it loaded (Tauri
//          `desktop_ready`).
// Boundary: main window only; every input is checked (functions/shell-input) before a port runs. The welcome and notification
//           markers and the preferences live in the app's data folder (functions/shell-state), never in web storage. No
//           personal data.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; ACA-1201; ACA-2835 (the opening with sound on desktop); AGENTS.md PII row.

import type { MenuState, ShellCommand, ShellPrefs } from "../types/shell.type.ts";
import { parseCommandList } from "../functions/command-list.function.ts";
import {
  notifyInput,
  parseBadgeInput,
  parseMenuState,
  parseMenuText,
  parseNotifyInput,
  parsePrefsInput,
  parseSwitchInput,
} from "../functions/shell-input.function.ts";
import type { NotifyMarker, PrefsStore, WelcomeMarker } from "../functions/shell-state.function.ts";
import { defineBridge, noInput, type RegisteredBridge } from "./bridge.kind.ts";

/**
 * Notifications in the console's words (lib/desktop.ts `OsNotificationState`). Electron can't read the OS's own record, so
 * "prompt" means nobody has pressed "Turn on notifications" here yet, and "granted" that someone has.
 */
export type NotifyState = "granted" | "prompt" | "unavailable";
/** What the press on "Turn on notifications" answers (lib/desktop.ts `NotificationPermission`). */
export type NotifyAnswer = "granted" | "unavailable";

export interface ShellBridgeDeps {
  welcome: WelcomeMarker;
  /** Whether this run was opened or reached by a link (a link always wins over the welcome). */
  openedByLink(): boolean;
  /** The page listens for links now: main sends the next ones and hands over what it held while the page loaded. */
  pageListening(): { navigate: string[] };
  prefs: PrefsStore;
  /** The saved preferences take effect at once: the tray icon goes or comes back, the badge shows or clears. */
  applyPrefs(prefs: ShellPrefs): void;
  openAtLogin: {
    get(): boolean;
    /** Turns it on or off; answers the state afterwards and whether the OS refused the change. */
    set(enabled: boolean): { enabled: boolean; failed: boolean };
  };
  /** Unread inbox items on the Dock / taskbar (shown only while the badge preference is on). */
  setBadge(count: number): void;
  menu: {
    setText(labels: Readonly<Record<string, string>>): void;
    setState(state: MenuState): void;
    setTyping(typing: boolean): void;
    /** The commands the console's modules declared, checked (ACA-2856): File's "new" part, Go, the menu bar, the Dock. */
    setCommands(commands: readonly ShellCommand[]): void;
  };
  notify: {
    supported(): boolean;
    /** Whether the person turned notifications on here; nothing is shown before (never asks on its own). */
    marker: NotifyMarker;
    show(title: string, body: string): void;
  };
}

export function shellBridges(deps: ShellBridgeDeps): RegisteredBridge[] {
  return [
    defineBridge({
      key: "welcome.status",
      windows: ["main"],
      parse: noInput("welcome.status"),
      handle: () => deps.welcome.status({ openedByLink: deps.openedByLink() }),
    }),
    defineBridge({
      key: "welcome.finish",
      windows: ["main"],
      parse: noInput("welcome.finish"),
      handle: async () => {
        await deps.welcome.finish();
        return null;
      },
    }),
    defineBridge({
      key: "shell.ready",
      windows: ["main"],
      parse: noInput("shell.ready"),
      handle: () => deps.pageListening(),
    }),
    defineBridge({
      key: "shell.prefs",
      windows: ["main"],
      parse: noInput("shell.prefs"),
      handle: () => deps.prefs.get(),
    }),
    defineBridge({
      key: "shell.set_prefs",
      windows: ["main"],
      parse: parsePrefsInput,
      handle: async (change) => {
        const saved = await deps.prefs.set(change);
        deps.applyPrefs(saved);
        return saved;
      },
    }),
    defineBridge({
      key: "shell.open_at_login",
      windows: ["main"],
      parse: noInput("shell.open_at_login"),
      handle: () => deps.openAtLogin.get(),
    }),
    defineBridge({
      key: "shell.set_open_at_login",
      windows: ["main"],
      parse: parseSwitchInput("shell.set_open_at_login", "enabled"),
      handle: (enabled) => deps.openAtLogin.set(enabled),
    }),
    defineBridge({
      key: "badge.set",
      windows: ["main"],
      parse: parseBadgeInput,
      handle: (count) => {
        deps.setBadge(count);
        return null;
      },
    }),
    defineBridge({
      key: "menu.set_text",
      windows: ["main"],
      parse: parseMenuText,
      handle: (labels) => {
        deps.menu.setText(labels);
        return null;
      },
    }),
    defineBridge({
      key: "menu.set_state",
      windows: ["main"],
      parse: parseMenuState,
      handle: (state) => {
        deps.menu.setState(state);
        return null;
      },
    }),
    defineBridge({
      // The console's modules' commands (ACA-2856): checked with zod, capped (80 items, 64-character labels, one id
      // shape), placed only where the shell allows, shortcuts only by id of main's own table; all or nothing.
      key: "menu.set_commands",
      windows: ["main"],
      parse: parseCommandList,
      handle: (commands) => {
        deps.menu.setCommands(commands);
        return null;
      },
    }),
    defineBridge({
      key: "menu.set_typing",
      windows: ["main"],
      parse: parseSwitchInput("menu.set_typing", "typing"),
      handle: (typing) => {
        deps.menu.setTyping(typing);
        return null;
      },
    }),
    defineBridge({
      key: "notify.state",
      windows: ["main"],
      parse: noInput("notify.state"),
      handle: async (): Promise<NotifyState> => {
        if (!deps.notify.supported()) return "unavailable";
        return (await deps.notify.marker.asked()) ? "granted" : "prompt";
      },
    }),
    defineBridge({
      // The press on "Turn on notifications" (a button only): recorded, and a first notification shows at once, so the
      // OS asks now, while the person is looking (macOS asks at an app's first notification).
      key: "notify.allow",
      windows: ["main"],
      parse: notifyInput("notify.allow"),
      handle: async ({ title, body }): Promise<NotifyAnswer> => {
        if (!deps.notify.supported()) return "unavailable";
        await deps.notify.marker.record();
        if (title) deps.notify.show(title, body);
        return "granted";
      },
    }),
    defineBridge({
      key: "notify.show",
      windows: ["main"],
      parse: parseNotifyInput,
      handle: async ({ title, body }) => {
        if (!title || !deps.notify.supported()) return null;
        if (await deps.notify.marker.asked()) deps.notify.show(title, body);
        return null;
      },
    }),
  ];
}
