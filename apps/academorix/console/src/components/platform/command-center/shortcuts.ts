import type { CommandShortcut } from "./registry";

/*
 * The console's global keyboard shortcuts (backlog 3D.17). One table: the shell binds it
 * (`useShortcuts`), the palette and the shortcuts sheet draw it, and the desktop app's native
 * menu takes its accelerators from it (`menuAccelerators`, pushed by `src/functions/desktop.function.ts`).
 * Keys bind by `event.code` (the physical key), so ⌘K still works on an Arabic layout.
 */
export const SHORTCUTS = {
  palette: { mod: true, key: "K", whileTyping: true },
  quickSearch: { key: "/" },
  create: { mod: true, key: "N" },
  assistant: { mod: true, key: "J", whileTyping: true },
  sidebar: { mod: true, key: "B" },
  preferences: { mod: true, key: "," },
  shortcuts: { key: "?" },
  /** The view's one primary action: Add on a list page, Save / Create in a drawer, Confirm in a dialog (20.31). */
  primary: { mod: true, key: "Enter", whileTyping: true },
  /** ⌘[ / Ctrl+[ closes the top drawer layer (board DrawerSystem, ACA-3773); a dirty one asks first. */
  closeLayer: { mod: true, key: "[", whileTyping: true },
  // Launch feedback #61: Linear-style plain keys. Plain keys never fire inside a field.
  /** `[` folds the sidebar (⌘B still works). */
  sidebarAlt: { key: "[" },
  /** ⌘. opens the assistant (⌘J still works). */
  assistantAlt: { mod: true, key: ".", whileTyping: true },
  /** List pages: the header's primary action ("Add team"). */
  pageCreate: { key: "C" },
  pageImport: { key: "I" },
  pageExport: { key: "E" },
  addFilter: { key: "F" },
  nextView: { key: "V" },
  rowNext: { key: "J" },
  rowPrev: { key: "K" },
  rowSelect: { key: "X" },
  /**
   * Lock the screen (ui.md "Lock screen"): ⌘⇧L / Ctrl+Shift+L, the chord the sheet shows, because a
   * browser keeps ⌘L / Ctrl+L for its address bar (#61). Bound by the console gate itself
   * (`@academorix/web-ui/lock` useLockShortcut), which also takes ⌘L / Ctrl+L wherever the page
   * gets it (the desktop app, a browser that lets it through).
   */
  lock: { mod: true, shift: true, key: "L", whileTyping: true },
} as const satisfies Record<string, CommandShortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

/**
 * Shortcuts that exist only in the desktop app, where the native menu owns them (View → Reload,
 * the zoom items, File → Open schedule in a new window). Same table, same shape; the page never
 * binds them. Their chords are the ones every Mac and Windows app uses.
 */
export const DESKTOP_SHORTCUTS = {
  scheduleWindow: { mod: true, shift: true, key: "N" },
  reload: { mod: true, key: "R" },
  actualSize: { mod: true, key: "0" },
  zoomIn: { mod: true, key: "=" },
  zoomOut: { mod: true, key: "-" },
} as const satisfies Record<string, CommandShortcut>;

export type DesktopShortcutId = keyof typeof DESKTOP_SHORTCUTS;

/** Native menu item id (src-tauri/src/native.rs) -> the shortcut it carries. */
export const MENU_SHORTCUTS: Readonly<Record<string, ShortcutId>> = {
  palette: "palette",
  "new-athlete": "create",
  assistant: "assistant",
  "toggle-sidebar": "sidebar",
  preferences: "preferences",
};

/** Native menu item id -> its desktop-only shortcut. */
export const DESKTOP_MENU_SHORTCUTS: Readonly<Record<string, DesktopShortcutId>> = {
  "schedule-window": "scheduleWindow",
  reload: "reload",
  "zoom-reset": "actualSize",
  "zoom-in": "zoomIn",
  "zoom-out": "zoomOut",
};

/**
 * How each console shortcut works in the desktop app: the native menu's accelerator fires it
 * (`menu`), the page's own key handler does (`page`), or it is not offered there, with the
 * reason. Exhaustive by type; `scripts/__tests__/shortcuts.test.mjs` walks it.
 *
 * None had to change for the desktop: no chord here is one the operating system or a standard
 * menu owns (macOS ⌘Q ⌘W ⌘H ⌘M ⌘R ⌘0 ⌘= ⌘- ⌃⌘F ⌘` and the Edit keys; Ctrl / Alt equivalents
 * and F11 elsewhere). ⌘, is the Settings item itself.
 */
export const DESKTOP_HANDLING: Readonly<
  Record<ShortcutId, "menu" | "page" | { unavailable: string }>
> = {
  palette: "menu",
  create: "menu",
  assistant: "menu",
  sidebar: "menu",
  preferences: "menu",
  quickSearch: "page",
  shortcuts: "page",
  primary: "page",
  closeLayer: "page",
  sidebarAlt: "page",
  assistantAlt: "page",
  pageCreate: "page",
  pageImport: "page",
  pageExport: "page",
  addFilter: "page",
  nextView: "page",
  rowNext: "page",
  rowPrev: "page",
  rowSelect: "page",
  lock: "page",
};

/** Whether the desktop app offers `id` (the shortcuts sheet lists nothing that does not work). */
export const worksOnDesktop = (id: ShortcutId): boolean => typeof DESKTOP_HANDLING[id] === "string";

const PUNCTUATION: Readonly<Record<string, string>> = {
  "/": "Slash",
  "?": "Slash",
  ",": "Comma",
  ".": "Period",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
};

/** Keys whose glyph is itself shifted on a US layout (`?` is ⇧/). */
const SHIFTED = new Set(["?"]);

/** The physical key (`KeyboardEvent.code`) a shortcut key sits on. */
export function codeOf(key: string): string {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return PUNCTUATION[key] ?? key;
}

export type KeyLike = Pick<
  KeyboardEvent,
  "code" | "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
>;

/**
 * Does `e` press `s`? Mod is ⌘ or Ctrl. Alt never matches (AltGr is Ctrl+Alt on Windows and
 * types characters). The physical key wins; the produced character is the fallback for a
 * layout that moves the glyph (`?` on AZERTY).
 */
export function matchesShortcut(e: KeyLike, s: CommandShortcut): boolean {
  if (e.altKey) return false;
  if (!!s.mod !== (e.metaKey || e.ctrlKey)) return false;
  if ((!!s.shift || SHIFTED.has(s.key)) !== e.shiftKey) return false;
  return e.code === codeOf(s.key) || e.key.toLowerCase() === s.key.toLowerCase();
}

/**
 * Single-key shortcuts (WCAG 2.1.4 Character Key Shortcuts): a shortcut with no ⌘ / Ctrl is a
 * single-key one (⇧ is not a modifier there, so `?` is one too). The person can turn them all off
 * in Preferences (default on); modifier shortcuts keep working. The preference provider sets this
 * module flag on every render, the way it sets the shared formatters, so the keydown listeners
 * read it without subscribing.
 */
export const isSingleKeyShortcut = (s: CommandShortcut): boolean => !s.mod;

let singleKeyOn = true;

export function setSingleKeyShortcuts(on: boolean): void {
  singleKeyOn = on;
}

export const singleKeyShortcutsOn = (): boolean => singleKeyOn;

/** May `s` fire now? Modifier shortcuts always; single-key ones only while they are on. */
export function shortcutLive(s: CommandShortcut, on: boolean = singleKeyOn): boolean {
  return on || !isSingleKeyShortcut(s);
}

/** Typing into a field: plain-key shortcuts must not steal the keystroke. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  if (el.isContentEditable) return true;
  if (/^(TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  if (el.tagName === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return !/^(button|checkbox|radio|submit|reset|range|color|file|image)$/.test(type);
  }
  const role = el.getAttribute?.("role");
  return role === "textbox" || role === "combobox" || role === "searchbox";
}

/** A Tauri accelerator (`CmdOrCtrl+Shift+N`); none for a plain key, a menu must not eat typing. */
export function toAccelerator(s: CommandShortcut): string | undefined {
  if (!s.mod) return undefined;
  return ["CmdOrCtrl", s.shift ? "Shift" : null, s.key.toUpperCase()].filter(Boolean).join("+");
}

/** What the desktop menu should carry, by native item id (console and desktop-only shortcuts). */
export function menuAccelerators(): { id: string; accelerator: string; whileTyping: boolean }[] {
  const all: [string, CommandShortcut][] = [
    ...Object.entries(MENU_SHORTCUTS).map(([id, sc]): [string, CommandShortcut] => [
      id,
      SHORTCUTS[sc],
    ]),
    ...Object.entries(DESKTOP_MENU_SHORTCUTS).map(([id, sc]): [string, CommandShortcut] => [
      id,
      DESKTOP_SHORTCUTS[sc],
    ]),
  ];
  return all.flatMap(([id, s]) => {
    const accelerator = toAccelerator(s);
    return accelerator ? [{ id, accelerator, whileTyping: s.whileTyping === true }] : [];
  });
}

/**
 * The shell's copy of the table (`src-tauri/shortcuts.json`, written by
 * `scripts/desktop-shortcuts.mjs`): Rust keeps no list of keys of its own.
 */
export function desktopShortcutsFile(): {
  accelerators: Record<string, string>;
  whileTyping: string[];
} {
  const rows = menuAccelerators();
  return {
    accelerators: Object.fromEntries(rows.map((r) => [r.id, r.accelerator])),
    // The desktop-only items act on the window, not on what is being typed.
    whileTyping: rows
      .filter((r) => r.whileTyping || r.id in DESKTOP_MENU_SHORTCUTS)
      .map((r) => r.id),
  };
}

const KEY_NAMES: Readonly<Record<string, { mac: string; other: string }>> = {
  Enter: { mac: "↩", other: "Enter" },
  Escape: { mac: "⎋", other: "Esc" },
};

/**
 * The one formatter for a key hint, as the keys this platform prints: ⌃ ⌥ ⇧ ⌘ glyphs on
 * macOS (`["⇧", "⌘", "N"]`), words elsewhere (`["Ctrl", "Shift", "N"]`). Mod is ⌘ on macOS
 * and Ctrl elsewhere; the native menus show the same keys.
 */
export function formatShortcut(
  s: CommandShortcut & { ctrl?: boolean; alt?: boolean },
  platform: "mac" | "other",
): string[] {
  const mac = platform === "mac";
  const key = KEY_NAMES[s.key]?.[platform] ?? (s.key.length === 1 ? s.key.toUpperCase() : s.key);
  const parts = mac
    ? [s.ctrl ? "⌃" : null, s.alt ? "⌥" : null, s.shift ? "⇧" : null, s.mod ? "⌘" : null]
    : [s.mod || s.ctrl ? "Ctrl" : null, s.alt ? "Alt" : null, s.shift ? "Shift" : null];
  return [...parts.filter((p): p is string => p !== null), key];
}

/** The hint as one string: `⇧⌘N` on macOS, `Ctrl+Shift+N` elsewhere. */
export const shortcutText = (
  s: CommandShortcut & { ctrl?: boolean; alt?: boolean },
  platform: "mac" | "other",
): string => formatShortcut(s, platform).join(platform === "mac" ? "" : "+");

/** `aria-keyshortcuts` for a button that a shortcut also presses (`Meta+Enter Control+Enter`). */
export function ariaKeyShortcuts(s: CommandShortcut): string {
  const base = `${s.shift ? "Shift+" : ""}${s.key.length === 1 ? s.key.toUpperCase() : s.key}`;
  return s.mod ? `Meta+${base} Control+${base}` : base;
}

/** Ctrl-style label for Windows / Linux (`Ctrl+Shift+N`); macOS draws ⌘ ⇧ glyphs instead. */
export const shortcutLabel = (s: CommandShortcut): string => shortcutText(s, "other");

// The native menu and the page can both see one keystroke (WebView2 forwards accelerators):
// whichever fires second within this window is dropped.
const ECHO_MS = 400;
let lastFired: { id: string; at: number } | null = null;

export function markShortcutFired(id: string, now = Date.now()): void {
  lastFired = { id, at: now };
}

/** True when the page itself just ran `id`, so a native menu echo should be ignored. */
export function isShortcutEcho(id: string, now = Date.now()): boolean {
  return !!lastFired && lastFired.id === id && now - lastFired.at < ECHO_MS;
}
