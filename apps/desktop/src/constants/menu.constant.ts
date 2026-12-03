// Academorix file contract:
// Purpose: the window menu's ids, default words, accelerators and limits, the same as the Tauri shell's (src-tauri/src/native.rs).
// Boundary: data only; functions/app-menu.function.ts builds the menu with it. The accelerators are the console's one shortcut
//           table (apps/academorix/console/src-tauri/shortcuts.json): a test keeps the two in step.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; apps/academorix/docs/src/internal/standards/ui.md "Desktop shell feel".

/**
 * The shell's own items the page acts on (`desktop:menu` to the page): id -> default label. The module items (register an
 * athlete, today's schedule, reception, the command centre, search, the assistant) are no longer here: the console's
 * modules declare them and send the filtered list through `menu.set_commands` (ACA-2856, functions/command-list).
 */
export const PAGE_ITEMS: Readonly<Record<string, string>> = {
  "toggle-sidebar": "Collapse or expand the &sidebar",
  preferences: "&Settings…",
  shortcuts: "&Keyboard shortcuts",
  contact: "&Contact support",
  "sign-in": "Sign &in…",
  "sign-out": "Sign &out",
};

/** Items main runs itself (the page never hears of them): id -> default label, as native.rs SHELL_ITEMS. */
export const SHELL_ITEMS: Readonly<Record<string, string>> = {
  reload: "&Reload",
  "zoom-reset": "&Actual size",
  "zoom-in": "Zoom &in",
  "zoom-out": "Zoom &out",
  "help-site": "Academorix &Help",
  "whats-new": "What's &New",
  "privacy-policy": "&Privacy policy",
  terms: "&Terms",
  // The venue wall (ACA-1236): its own window and session, run by main (README "The venue wall").
  "venue-wall": "Open the venue &wall",
  "venue-wall-forget": "Sign the venue wall out on this computer",
  // Non-production builds only.
  "show-welcome": "Show welcome again",
};

/** Top-level menus: id -> default label. */
export const TOP_MENUS: Readonly<Record<string, string>> = {
  "menu-file": "&File",
  "menu-edit": "&Edit",
  "menu-view": "&View",
  "menu-go": "&Go",
  "menu-window": "&Window",
  "menu-help": "&Help",
  "menu-academies": "Switch &academy",
};

/** Menu item id -> accelerator: apps/academorix/console/src-tauri/shortcuts.json "accelerators". */
export const MENU_ACCELERATORS: Readonly<Record<string, string>> = {
  palette: "CmdOrCtrl+K",
  "new-athlete": "CmdOrCtrl+N",
  assistant: "CmdOrCtrl+J",
  "toggle-sidebar": "CmdOrCtrl+B",
  preferences: "CmdOrCtrl+,",
  "schedule-window": "CmdOrCtrl+Shift+N",
  reload: "CmdOrCtrl+R",
  "zoom-reset": "CmdOrCtrl+0",
  "zoom-in": "CmdOrCtrl+=",
  "zoom-out": "CmdOrCtrl+-",
};

/** Items whose accelerator also fires inside a text field: shortcuts.json "whileTyping". */
export const WHILE_TYPING: readonly string[] = [
  "palette",
  "assistant",
  "schedule-window",
  "reload",
  "zoom-reset",
  "zoom-in",
  "zoom-out",
];

/** Prefix of a "switch to this academy" item; the rest is the academy's id (a hint only). */
export const ACADEMY_PREFIX = "academy:";

/** Our pages outside the console, opened in the browser (native.rs `landing`). */
export const LANDING_ORIGIN = "https://academorix.com";
export const CHANGELOG_PATH = "/resources/changelog";

/**
 * Commands the console's modules declare (`menu.set_commands`, ACA-2856): where main may place them, and the caps on the
 * list. Main builds File (its "new" part), Go, the menu bar (tray) and the Dock menu from the list; everything else stays
 * the shell's own. The console's contract is `defineCommand` in @academorix/domain (commands.ts); a test keeps these
 * values the same as its.
 */
export const COMMAND_PLACEMENTS = ["file.new", "go", "tray", "dock"] as const;
export const MAX_COMMANDS = 80;
export const MAX_COMMAND_LABEL = 64;
export const MAX_COMMAND_ID = 40;
/** Lower-case words joined by single hyphens (`new-athlete`): never a colon, a dot or a space. */
export const COMMAND_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * A command's shortcut is an id of the console's one shortcut table, never an accelerator: main reads the accelerator
 * from this table of its own (the same chords as MENU_ACCELERATORS, which shortcuts.json keeps in step). A shortcut the
 * shell keeps for itself (Settings, the sidebar, reload, zoom) is not here, so the page can never claim it.
 */
export const COMMAND_ACCELERATORS = {
  palette: "CmdOrCtrl+K",
  create: "CmdOrCtrl+N",
  assistant: "CmdOrCtrl+J",
} as const;
/** Command shortcuts that also fire inside a text field: shortcuts.json "whileTyping". */
export const COMMAND_WHILE_TYPING: readonly string[] = ["palette", "assistant"];

/** Limits on what the page may send (native.rs). */
export const MAX_LABEL = 80;
export const MAX_ID = 80;
export const MAX_ENTRIES = 200;
export const MAX_ENABLED = 32;
export const MAX_ACADEMIES = 12;
export const MAX_TITLE = 120;
export const MAX_BODY = 240;
export const MAX_BADGE = 99_999;

/** View → zoom: steps of 10%, between half and double (native.rs). */
export const ZOOM_STEP = 0.1;
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
