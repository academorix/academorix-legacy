import { useEffect, useLayoutEffect, useRef } from "react";

import type { CommandShortcut } from "./registry";
import { isTypingTarget, matchesShortcut, shortcutLive } from "./shortcuts";

/*
 * Scoped shortcuts (row 20.31): a page, drawer or dialog binds a SHORTCUTS entry while it is
 * mounted. One window listener; the innermost (latest mounted) binding for a chord wins, and a
 * disabled one still claims the key so it can't fall through to the page beneath.
 */

interface Binding {
  shortcut: CommandShortcut;
  run(): void;
  isEnabled(): boolean;
}

let bindings: Binding[] = [];

function onKeyDown(e: KeyboardEvent): void {
  // A field that already acted on the key (a comment box's ⌘↵) keeps it.
  if (e.defaultPrevented) return;
  const typing = isTypingTarget(e.target);
  for (let i = bindings.length - 1; i >= 0; i--) {
    const b = bindings[i]!;
    // A single-key shortcut the person turned off is not there: the key reaches the page.
    if (!matchesShortcut(e, b.shortcut) || !shortcutLive(b.shortcut)) continue;
    if (typing && !b.shortcut.whileTyping) return;
    e.preventDefault();
    if (b.isEnabled()) b.run();
    return;
  }
}

/** Run `handler` on `shortcut` while the caller is mounted and `enabled`. */
export function useShortcut(shortcut: CommandShortcut, handler: () => void, enabled = true): void {
  const latest = useRef({ handler, enabled });
  useLayoutEffect(() => {
    latest.current = { handler, enabled };
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const b: Binding = {
      shortcut,
      run: () => latest.current.handler(),
      isEnabled: () => latest.current.enabled,
    };
    if (bindings.length === 0) window.addEventListener("keydown", onKeyDown);
    bindings = [...bindings, b];
    return () => {
      bindings = bindings.filter((x) => x !== b);
      if (bindings.length === 0) window.removeEventListener("keydown", onKeyDown);
    };
  }, [shortcut]);
}
