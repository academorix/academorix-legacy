import type { CommandShortcut } from "./registry";

/*
 * The console's global keyboard shortcuts (backlog 3D.17). One table: the shell binds it
 * (`useShortcuts`), the palette and the shortcuts sheet draw it, and the desktop app's native
 * menu takes its accelerators from it (`menuAccelerators`, pushed by `src/lib/desktop.ts`).
 * Keys bind by `event.code` (the physical key), so ⌘K still works on an Arabic layout.
 */
export const SHORTCUTS = {
  palette: { mod: true, key: "K", whileTyping: true },
  search: { mod: true, shift: true, key: "F", whileTyping: true },
  quickSearch: { key: "/" },
  create: { mod: true, key: "N" },
  assistant: { mod: true, key: "J", whileTyping: true },
  sidebar: { mod: true, key: "B" },
  preferences: { mod: true, key: "," },
  shortcuts: { key: "?" },
  /** The view's one primary action: Add on a list page, Save / Create in a drawer, Confirm in a dialog (20.31). */
  primary: { mod: true, key: "Enter", whileTyping: true },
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
} as const satisfies Record<string, CommandShortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

/** Native menu item id (src-tauri/src/native.rs) -> the shortcut it carries. */
export const MENU_SHORTCUTS: Readonly<Record<string, ShortcutId>> = {
  palette: "palette",
  search: "search",
  "new-athlete": "create",
  preferences: "preferences",
};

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

/** A Tauri accelerator (`CmdOrCtrl+Shift+F`); none for a plain key, a menu must not eat typing. */
export function toAccelerator(s: CommandShortcut): string | undefined {
  if (!s.mod) return undefined;
  return ["CmdOrCtrl", s.shift ? "Shift" : null, s.key.toUpperCase()].filter(Boolean).join("+");
}

/** What the desktop menu should carry, by native item id. */
export function menuAccelerators(): { id: string; accelerator: string }[] {
  return Object.entries(MENU_SHORTCUTS).flatMap(([id, sc]) => {
    const accelerator = toAccelerator(SHORTCUTS[sc]);
    return accelerator ? [{ id, accelerator }] : [];
  });
}

/** `aria-keyshortcuts` for a button that a shortcut also presses (`Meta+Enter Control+Enter`). */
export function ariaKeyShortcuts(s: CommandShortcut): string {
  const base = `${s.shift ? "Shift+" : ""}${s.key.length === 1 ? s.key.toUpperCase() : s.key}`;
  return s.mod ? `Meta+${base} Control+${base}` : base;
}

/** Ctrl-style label for Windows / Linux (`Ctrl+Shift+F`); macOS draws ⌘ ⇧ glyphs instead. */
export function shortcutLabel(s: CommandShortcut): string {
  return [s.mod ? "Ctrl" : null, s.shift ? "Shift" : null, s.key].filter(Boolean).join("+");
}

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
