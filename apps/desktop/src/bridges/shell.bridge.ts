// Academorix file contract:
// Purpose: the desktop layer's bridges, the Electron half of what the console asks the Tauri shell for: the first-run welcome
//          (status, finish), shell preferences (tray, badge, opening sound), open at login, the Dock / taskbar badge, the
//          window menu (words, state, typing) and native notifications.
// Boundary: main window only; every input is checked (functions/shell-input) before a port runs. The welcome marker and the
//           preferences live in the app's data folder (functions/shell-state), never in web storage. No personal data.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; ACA-1201; ACA-2835 (the opening with sound on desktop); AGENTS.md PII row.

import type { MenuState, ShellPrefs } from "../types/shell.type.ts";
import {
  parseBadgeInput,
  parseMenuState,
  parseMenuText,
  parseNotifyInput,
  parsePrefsInput,
  parseSwitchInput,
} from "../functions/shell-input.function.ts";
import type { PrefsStore, WelcomeMarker } from "../functions/shell-state.function.ts";
import { defineBridge, noInput, type RegisteredBridge } from "./bridge.kind.ts";

/** What the OS says about notifications, in the console's words (lib/desktop.ts `OsNotificationState`). */
export type NotifyState = "granted" | "unavailable";

export interface ShellBridgeDeps {
  welcome: WelcomeMarker;
  /** Whether this run was opened or reached by a link (a link always wins over the welcome). */
  openedByLink(): boolean;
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
  };
  notify: {
    supported(): boolean;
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
      handle: (): NotifyState => (deps.notify.supported() ? "granted" : "unavailable"),
    }),
    defineBridge({
      key: "notify.show",
      windows: ["main"],
      parse: parseNotifyInput,
      handle: ({ title, body }) => {
        if (title && deps.notify.supported()) deps.notify.show(title, body);
        return null;
      },
    }),
  ];
}
