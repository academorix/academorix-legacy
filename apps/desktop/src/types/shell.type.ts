// Academorix file contract:
// Purpose: the shapes of the desktop layer the console shares with both shells: shell preferences, the menu's state and rows.
// Boundary: data only; checked by functions/shell-input.function.ts before main uses any of it. No personal data.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; the Tauri shell's prefs.rs and native.rs (same fields, same defaults).

/** How the app behaves on this computer (`shell-prefs.json` in the app's data folder; prefs.rs). */
export interface ShellPrefs {
  /** Keep the icon in the menu bar (macOS) / the system tray. */
  tray: boolean;
  /** Show the unread count on the Dock icon / taskbar. */
  badge: boolean;
  /** Play the app's own sounds (today: the first-run opening). The system's volume and mute still apply. */
  sounds: boolean;
}

/** One academy the person can switch to; the id is only a hint (the server checks it). */
export interface MenuAcademy {
  id: string;
  label: string;
  current: boolean;
}

/** What the console says about the session, for the window menu (`menu.set_state`). */
export interface MenuState {
  signedIn: boolean;
  /** Optional items the server's answers allow (`new-athlete`, `today`, `reception` …). */
  enabled: readonly string[];
  academies: readonly MenuAcademy[];
}

/** The roles Electron runs itself (copy, paste, quit …): the OS items of native.rs. */
export type MenuRole =
  | "about"
  | "services"
  | "hide"
  | "hideOthers"
  | "unhide"
  | "quit"
  | "close"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "selectAll"
  | "togglefullscreen"
  | "minimize"
  | "zoom"
  | "front";

/** One row of a menu, before main turns it into a native item. */
export type MenuRow =
  | { kind: "item"; id: string; label: string; enabled: boolean; accelerator: string | null }
  | { kind: "role"; role: MenuRole; label: string }
  | { kind: "separator" }
  | { kind: "submenu"; id: string; label: string; rows: readonly MenuRow[] };

/** A top-level menu (the first is the application menu on macOS). */
export interface TopMenu {
  id: string;
  label: string;
  rows: readonly MenuRow[];
}

/** What a click on one of our menu items does (native.rs `on_menu_event`). */
export type MenuCommand =
  | { kind: "page"; id: string }
  | { kind: "reload" }
  | { kind: "zoom"; change: number | null }
  | { kind: "open"; url: string }
  | { kind: "show-welcome" }
  | { kind: "none" };
