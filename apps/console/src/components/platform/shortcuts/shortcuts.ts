/*
 * The console's one shortcut registry (owner asks 2026-10-17 "Kbd hints", ui.md §3). Every key the
 * console binds is declared here once; the handler (`useShortcut`), the visible hint
 * (`ShortcutKbd`), `aria-keyshortcuts`, the command center and the "?" sheet all read the same
 * entry, so a hint and its handler can't drift. Plain data and pure functions: no React, no DOM
 * globals at import time (the node tests import this file directly).
 */

/** One key chord. `key` is a `KeyboardEvent.key` value ("k", "Enter", "Escape", "?"). */
export interface KeyCombo {
  /** ⌘ on macOS, Ctrl elsewhere. */
  mod?: boolean;
  shift?: boolean;
  key: string;
}

export interface ShortcutDef {
  combo: KeyCombo;
  /** i18n key for the "?" sheet and screen readers. */
  label: string;
  /** Fires while focus is in a text field (chords with ⌘/Ctrl, and Escape). */
  whileTyping: boolean;
  /**
   * Who handles the key. `registry` = bound through `useShortcut`; `overlay` = HeroUI's Sheet /
   * Modal / AlertDialog close on Escape themselves (the registry only draws the hint);
   * `layout` = HeroUI Pro AppLayout binds it.
   */
  boundBy: "registry" | "overlay" | "layout";
}

export const SHORTCUTS = {
  palette: {
    combo: { mod: true, key: "k" },
    label: "console.shortcuts.palette",
    whileTyping: true,
    boundBy: "registry",
  },
  assistant: {
    combo: { mod: true, key: "j" },
    label: "console.shortcuts.assistant",
    whileTyping: true,
    boundBy: "registry",
  },
  sidebar: {
    combo: { mod: true, key: "b" },
    label: "console.shortcuts.sidebar",
    whileTyping: false,
    boundBy: "layout",
  },
  /** The view's one primary action: Add on a list page, Save / Create in a drawer, Confirm in a dialog. */
  primary: {
    combo: { mod: true, key: "Enter" },
    label: "console.shortcuts.primary",
    whileTyping: true,
    boundBy: "registry",
  },
  close: {
    combo: { key: "Escape" },
    label: "console.shortcuts.close",
    whileTyping: true,
    boundBy: "overlay",
  },
  help: {
    combo: { key: "?" },
    label: "console.shortcuts.help",
    whileTyping: false,
    boundBy: "registry",
  },
} as const satisfies Record<string, ShortcutDef>;

export type ShortcutId = keyof typeof SHORTCUTS;

/** The order the "?" sheet lists them in. */
export const SHORTCUT_ORDER: readonly ShortcutId[] = [
  "palette",
  "assistant",
  "sidebar",
  "primary",
  "close",
  "help",
];

export type KeyEventLike = Pick<
  KeyboardEvent,
  "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
>;

/** A single printable symbol that already needs Shift on most layouts ("?", "!"). */
const isShiftedSymbol = (key: string) => key.length === 1 && !/[\p{L}\p{N}]/u.test(key);

/** Does this keydown press `combo`? ⌘ and Ctrl both count as `mod` (as the shell always has). */
export function matchesCombo(e: KeyEventLike, combo: KeyCombo): boolean {
  if (e.altKey) return false;
  const mod = e.metaKey || e.ctrlKey;
  if (Boolean(combo.mod) !== mod) return false;
  if (!isShiftedSymbol(combo.key) && Boolean(combo.shift) !== e.shiftKey) return false;
  return combo.key.length === 1
    ? e.key.toLowerCase() === combo.key.toLowerCase()
    : e.key === combo.key;
}

/** The ARIA `aria-keyshortcuts` value: "Meta+K Control+K", "Escape", "Shift+?" is just "?". */
export function ariaKeyShortcuts(combo: KeyCombo): string {
  const key = combo.key.length === 1 ? combo.key.toUpperCase() : combo.key;
  const base = `${combo.shift ? "Shift+" : ""}${key}`;
  return combo.mod ? `Meta+${base} Control+${base}` : base;
}

/** HeroUI `Kbd.Abbr` key names (a subset of its `KbdKey`). */
export type KbdGlyph = "command" | "ctrl" | "shift" | "enter" | "escape" | "up" | "down";

const NAMED_GLYPH: Partial<Record<string, KbdGlyph>> = {
  Enter: "enter",
  Escape: "escape",
  ArrowUp: "up",
  ArrowDown: "down",
};

/** What a hint draws: glyphs first (⌘ ⇧ ↵), then any literal key text ("K", "?"). */
export function comboGlyphs(
  combo: KeyCombo,
  mac: boolean,
): { glyphs: readonly KbdGlyph[]; text: string | null } {
  const glyphs: KbdGlyph[] = [];
  if (combo.mod) glyphs.push(mac ? "command" : "ctrl");
  if (combo.shift) glyphs.push("shift");
  const named = NAMED_GLYPH[combo.key];
  if (named) glyphs.push(named);
  if (named) return { glyphs, text: null };
  return { glyphs, text: combo.key.length === 1 ? combo.key.toUpperCase() : combo.key };
}

/** Is the key going into a text field (so single-key shortcuts must not fire)? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as { isContentEditable?: boolean; tagName?: string } | null;
  if (!el || typeof el.tagName !== "string") return false;
  return Boolean(el.isContentEditable) || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

/** macOS / iPadOS draws ⌘; everything else Ctrl. */
export function isApplePlatform(platform: string | undefined): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform ?? "");
}

// --- dispatch ----------------------------------------------------------------------------
//
// Several views can claim the same chord at once (a list page's Add under an open drawer's
// Save under a confirm dialog's Confirm). The innermost — the binding registered last — owns
// it: it runs, or, while disabled (a form still saving), the key does nothing; it never falls
// through to the view underneath. Kept here, framework-free, so the rule is unit-tested.

export interface Binding {
  id: ShortcutId;
  run: () => void;
  isEnabled: () => boolean;
}

export interface Dispatcher {
  add(binding: Binding): () => void;
  /** Handle one keydown; true when a binding claimed it (the caller then prevents the default). */
  handle(e: KeyEventLike & { target: EventTarget | null; defaultPrevented?: boolean }): boolean;
}

export function createDispatcher(defs: Record<ShortcutId, ShortcutDef> = SHORTCUTS): Dispatcher {
  let bindings: Binding[] = [];
  return {
    add(binding) {
      bindings = [...bindings, binding];
      return () => {
        bindings = bindings.filter((b) => b !== binding);
      };
    },
    handle(e) {
      // A field that already acted on the key (a comment box's ⌘↵) keeps it.
      if (e.defaultPrevented) return false;
      const typing = isTypingTarget(e.target);
      for (let i = bindings.length - 1; i >= 0; i--) {
        const b = bindings[i]!;
        const def = defs[b.id];
        if (!matchesCombo(e, def.combo)) continue;
        if (typing && !def.whileTyping) return false;
        // Claimed either way, so a disabled Save swallows the key instead of re-submitting.
        if (b.isEnabled()) b.run();
        return true;
      }
      return false;
    },
  };
}
