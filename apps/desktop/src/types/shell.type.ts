// Academorix file contract:
// Purpose: the shapes of the desktop layer the console shares with both shells: shell preferences, the menu's state and rows,
//          and the commands the console's modules declare (ACA-2856).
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

/** Where main may place a command the console's modules declare (constants/menu.constant.ts COMMAND_PLACEMENTS). */
export type CommandPlacement = "file.new" | "go" | "tray" | "dock";

/** A shortcut id of the console's table that main maps to its own accelerator (COMMAND_ACCELERATORS). */
export type CommandShortcutId = "palette" | "create" | "assistant";

/**
 * One command of `menu.set_commands`, as checked by functions/command-list.function.ts: a click on it sends back only
 * `menu:command` with the id; main never runs anything for it. The label is the console's catalogue word, never a name.
 */
export interface ShellCommand {
  id: string;
  label: string;
  placement: readonly CommandPlacement[];
  shortcut: CommandShortcutId | null;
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
  /** A command the console declared: main sends `menu:command` with this id and nothing else. */
  | { kind: "command"; id: string }
  | { kind: "reload" }
  | { kind: "zoom"; change: number | null }
  | { kind: "open"; url: string }
  | { kind: "show-welcome" }
  /** The venue wall (ACA-1236): main opens it, or signs its own session out on this computer. */
  | { kind: "wall" }
  | { kind: "wall-forget" }
  | { kind: "none" };
