// Academorix file contract:
// Purpose: the window menu's ids, default words, accelerators and limits, the same as the Tauri shell's (src-tauri/src/native.rs).
// Boundary: data only; functions/app-menu.function.ts builds the menu with it. The accelerators are the console's one shortcut
//           table (apps/console/src-tauri/shortcuts.json): a test keeps the two in step.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; docs/standards/ui.md "Desktop shell feel".

/** Items the page acts on (`desktop:menu` to the page): id -> default label, as native.rs PAGE_ITEMS. */
export const PAGE_ITEMS: Readonly<Record<string, string>> = {
  palette: "Open the &command centre",
  search: "&Search",
  "new-athlete": "&Register an athlete",
  assistant: "Ask the &assistant",
  "toggle-sidebar": "Collapse or expand the &sidebar",
  preferences: "&Settings…",
  today: "&Today's schedule",
  reception: "&Reception",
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

/** Menu item id -> accelerator: apps/console/src-tauri/shortcuts.json "accelerators". */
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
