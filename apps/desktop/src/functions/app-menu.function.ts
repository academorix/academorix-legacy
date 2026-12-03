// Academorix file contract:
// Purpose: the Electron app's window menu, a port of the Tauri shell's (native.rs `window_menu`, `on_menu_event`): the same
//          ids, order and rules, the words the console sends, the accelerators of the console's one shortcut table.
// Boundary: pure; main turns the rows into Electron menu items and runs the commands. Items Electron has no window or
//           updater for yet (check-in station, schedule window, updates) are not offered. The module items (File's "new"
//           part, most of Go, the menu bar's and the Dock's commands) come from the list the console's modules declare
//           (`menu.set_commands`, ACA-2856); the shell keeps About, Settings, Hide, Quit, Sign in / out, the Edit roles,
//           View, Window and Help.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; src-tauri/src/native.rs; apps/academorix/docs/src/internal/standards/ui.md "Desktop shell feel".

import {
  ACADEMY_PREFIX,
  CHANGELOG_PATH,
  LANDING_ORIGIN,
  MENU_ACCELERATORS,
  PAGE_ITEMS,
  SHELL_ITEMS,
  TOP_MENUS,
  WHILE_TYPING,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
} from "../constants/menu.constant.ts";
import type {
  MenuCommand,
  MenuRole,
  MenuRow,
  MenuState,
  ShellCommand,
  TopMenu,
} from "../types/shell.type.ts";
import { commandAccelerator, isListedCommand, placed } from "./command-list.function.ts";

export interface MenuModel {
  /** `process.platform`. */
  platform: string;
  /** The product name ("Academorix", "Academorix Staging"), for the macOS application menu. */
  appName: string;
  state: MenuState;
  /** The console's words by id (`menu.set_text`); a missing id keeps the English default. */
  labels: Readonly<Record<string, string>>;
  /** A text field has the focus: accelerators the table does not mark `whileTyping` are lifted. */
  typing: boolean;
  /** A build that is not production: Help offers "Show welcome again". */
  testing: boolean;
  /** The commands the console's modules declared (`menu.set_commands`), already checked; shown only while signed in. */
  commands: readonly ShellCommand[];
}

export const SIGNED_OUT: MenuState = Object.freeze({
  signedIn: false,
  enabled: Object.freeze([]),
  academies: Object.freeze([]),
});

const mac = (m: MenuModel) => m.platform === "darwin";

/** macOS shows no mnemonics: the `&` goes (native.rs `strip_mnemonic`). */
const words = (m: MenuModel, raw: string) => (mac(m) ? raw.replaceAll("&", "") : raw);

const label = (m: MenuModel, id: string, fallback: string) => words(m, m.labels[id] ?? fallback);

function accelerator(m: MenuModel, id: string): string | null {
  if (m.typing && !WHILE_TYPING.includes(id)) return null;
  return MENU_ACCELERATORS[id] ?? null;
}

function item(m: MenuModel, id: string, enabled = true): MenuRow {
  const fallback = PAGE_ITEMS[id] ?? SHELL_ITEMS[id] ?? id;
  return {
    kind: "item",
    id,
    label: label(m, id, fallback),
    enabled,
    accelerator: accelerator(m, id),
  };
}

/**
 * A command row: the console's word, the accelerator from main's own table, shown once (a command placed in File and Go
 * carries its keys on the first only, so one chord never names two items).
 */
function commandItem(m: MenuModel, c: ShellCommand, keys: Set<string>): MenuRow {
  const chord = commandAccelerator(c.shortcut, m.typing);
  const first = chord !== null && !keys.has(chord) ? chord : null;
  if (first !== null) keys.add(first);
  return { kind: "item", id: c.id, label: words(m, c.label), enabled: true, accelerator: first };
}

/** An OS item; its words come from the console (`os-<name>`), else Electron's own. */
const OS_LABELS: Readonly<Record<MenuRole, string>> = {
  about: "os-about",
  services: "os-services",
  hide: "os-hide",
  hideOthers: "os-hide-others",
  unhide: "os-show-all",
  quit: "os-quit",
  close: "os-close-window",
  undo: "os-undo",
  redo: "os-redo",
  cut: "os-cut",
  copy: "os-copy",
  paste: "os-paste",
  selectAll: "os-select-all",
  togglefullscreen: "os-fullscreen",
  minimize: "os-minimize",
  zoom: "os-zoom",
  front: "os-bring-all-to-front",
};

const role = (m: MenuModel, r: MenuRole): MenuRow => ({
  kind: "role",
  role: r,
  label: words(m, m.labels[OS_LABELS[r]] ?? ""),
});

const SEP: MenuRow = { kind: "separator" };

/** Separators never lead, trail or double up (native.rs `tidy`). */
export function tidy(rows: readonly MenuRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  for (const row of rows) {
    if (row.kind === "separator" && (out.length === 0 || out.at(-1)?.kind === "separator"))
      continue;
    out.push(row);
  }
  if (out.at(-1)?.kind === "separator") out.pop();
  return out;
}

/** "Switch academy ▸": one row per academy; nothing unless there is one to switch to. */
function academies(m: MenuModel): MenuRow | null {
  const list = m.state.academies;
  if (!m.state.signedIn || list.length < 2) return null;
  return {
    kind: "submenu",
    id: "menu-academies",
    label: label(m, "menu-academies", TOP_MENUS["menu-academies"] ?? ""),
    rows: list.map((a) => ({
      kind: "item",
      id: `${ACADEMY_PREFIX}${a.id}`,
      label: a.label,
      // The academy the person is in is listed but not clickable.
      enabled: !a.current,
      accelerator: null,
    })),
  };
}

/** The window menu in the order of native.rs `window_menu`; a menu with nothing to offer is left out. */
export function appMenu(m: MenuModel): TopMenu[] {
  const signedIn = m.state.signedIn;
  const keys = new Set<string>();
  const app: MenuRow[] = [];
  if (mac(m)) app.push(role(m, "about"), SEP);
  // Settings needs the console; signed out it is there, greyed, where people look for it.
  app.push(item(m, "preferences", signedIn), SEP);
  if (mac(m))
    app.push(
      role(m, "services"),
      SEP,
      role(m, "hide"),
      role(m, "hideOthers"),
      role(m, "unhide"),
      SEP,
    );
  app.push(role(m, "quit"));

  const file: MenuRow[] = [];
  // File's "new" part: what the modules declared (register an athlete …), first, as before.
  for (const c of placed(m.commands, "file.new", signedIn)) file.push(commandItem(m, c, keys));
  file.push(SEP);
  file.push(signedIn ? item(m, "sign-out") : item(m, "sign-in"), SEP, role(m, "close"));

  const edit: MenuRow[] = [
    role(m, "undo"),
    role(m, "redo"),
    SEP,
    role(m, "cut"),
    role(m, "copy"),
    role(m, "paste"),
    role(m, "selectAll"),
  ];

  const view: MenuRow[] = [
    item(m, "reload"),
    SEP,
    item(m, "zoom-reset"),
    item(m, "zoom-in"),
    item(m, "zoom-out"),
    SEP,
  ];
  if (signedIn) view.push(item(m, "toggle-sidebar"), SEP);
  view.push(role(m, "togglefullscreen"));

  const windowRows: MenuRow[] = [role(m, "minimize"), role(m, "zoom")];
  // The venue wall (ACA-1236) has its own session (the wall's account), so it is offered signed in or not.
  windowRows.push(SEP, item(m, "venue-wall"), item(m, "venue-wall-forget"));
  if (mac(m)) windowRows.push(SEP, role(m, "front"));

  // Help always works: help, the legal pages and contact open without a session.
  const help: MenuRow[] = [
    item(m, "help-site"),
    item(m, "whats-new"),
    item(m, "shortcuts", signedIn),
    item(m, "contact"),
    SEP,
    item(m, "privacy-policy"),
    item(m, "terms"),
  ];
  if (m.testing) help.push(SEP, item(m, "show-welcome"));

  const top = (id: string, rows: MenuRow[]): TopMenu => ({
    id,
    label: label(m, id, TOP_MENUS[id] ?? ""),
    rows: tidy(rows),
  });
  const menus: TopMenu[] = [
    { id: "menu-app", label: m.appName, rows: tidy(app) },
    top("menu-file", file),
    top("menu-edit", edit),
    top("menu-view", view),
  ];
  if (signedIn) {
    // Everything in Go needs a session, so signed out the menu is not there at all; a Go with nothing in it neither.
    const go: MenuRow[] = placed(m.commands, "go", signedIn).map((c) => commandItem(m, c, keys));
    go.push(SEP);
    const switcher = academies(m);
    if (switcher) go.push(switcher);
    const goMenu = top("menu-go", go);
    if (goMenu.rows.length) menus.push(goMenu);
  }
  menus.push(top("menu-window", windowRows), top("menu-help", help));
  // Off a Mac the first menu (Settings, Quit) joins File, as native.rs does: no menu named after the app.
  if (!mac(m)) {
    const [first, fileMenu, ...rest] = menus;
    if (first && fileMenu)
      return [{ ...fileMenu, rows: tidy([...first.rows, SEP, ...fileMenu.rows]) }, ...rest];
  }
  return menus;
}

const landing = (path: string) => `${LANDING_ORIGIN}${path}`;

/** What a click on `id` does, given the current state (native.rs `on_menu_event`). */
export function menuCommand(id: string, m: MenuModel): MenuCommand {
  const signedIn = m.state.signedIn;
  switch (id) {
    case "reload":
      return { kind: "reload" };
    case "zoom-reset":
      return { kind: "zoom", change: null };
    case "zoom-in":
      return { kind: "zoom", change: ZOOM_STEP };
    case "zoom-out":
      return { kind: "zoom", change: -ZOOM_STEP };
    // Help opens the console's own help panel; signed out, the landing's contact page.
    case "help-site":
      return signedIn ? { kind: "page", id: "help" } : { kind: "open", url: landing("/contact") };
    case "whats-new":
      return { kind: "open", url: landing(CHANGELOG_PATH) };
    case "privacy-policy":
      return { kind: "open", url: landing("/legal/privacy") };
    case "terms":
      return { kind: "open", url: landing("/legal/terms") };
    case "show-welcome":
      return m.testing ? { kind: "show-welcome" } : { kind: "none" };
    case "venue-wall":
      return { kind: "wall" };
    case "venue-wall-forget":
      return { kind: "wall-forget" };
    // Signed in, the console's own contact form; signed out, the landing's.
    case "contact":
      return signedIn ? { kind: "page", id } : { kind: "open", url: landing("/contact") };
    default:
      break;
  }
  if (id.startsWith(ACADEMY_PREFIX)) {
    // Only an academy the page listed is forwarded; the server still decides.
    const wanted = id.slice(ACADEMY_PREFIX.length);
    return signedIn && m.state.academies.some((a) => a.id === wanted)
      ? { kind: "page", id }
      : { kind: "none" };
  }
  // A command the console's modules declared: only its id goes back (`menu:command`); main runs nothing for it.
  if (isListedCommand(m.commands, id, signedIn)) return { kind: "command", id };
  return Object.hasOwn(PAGE_ITEMS, id) ? { kind: "page", id } : { kind: "none" };
}

/** The macOS Dock menu: the commands placed there, signed in only (no accelerators: the Dock shows none). */
export function dockRows(m: MenuModel): MenuRow[] {
  return placed(m.commands, "dock", m.state.signedIn).map((c) => ({
    kind: "item",
    id: c.id,
    label: words(m, c.label),
    enabled: true,
    accelerator: null,
  }));
}

/** The page's zoom after a View → zoom item: reset, or a 10% step within half and double. */
export function nextZoom(current: number, change: number | null): number {
  if (change === null) return 1;
  const next = Math.round((current + change) * 10) / 10;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
}
