import { useEffect, useRef } from "react";

import type { CommandShortcut } from "./registry";
import {
  isShortcutEcho,
  isTypingTarget,
  markShortcutFired,
  matchesShortcut,
  shortcutLive,
} from "./shortcuts";

export interface ShortcutBinding {
  id: string;
  shortcut: CommandShortcut;
  run(): void;
}

/**
 * First binding `e` presses, honouring the typing rule and the single-key preference
 * (`singleKey`, default the person's current choice); null when none.
 */
export function pickBinding<B extends ShortcutBinding>(
  bindings: readonly B[],
  e: KeyboardEvent,
  singleKey?: boolean,
): B | null {
  if (e.repeat || e.isComposing) return null;
  const typing = isTypingTarget(e.target);
  return (
    bindings.find(
      (b) =>
        matchesShortcut(e, b.shortcut) &&
        shortcutLive(b.shortcut, singleKey) &&
        (!typing || b.shortcut.whileTyping),
    ) ?? null
  );
}

/**
 * The one global keydown listener (backlog 3D.17). The shell passes the page's commands first
 * (innermost wins), then its own. The latest list is read through a ref, so a page re-rendering
 * its commands never re-subscribes.
 */
export function useShortcuts(bindings: readonly ShortcutBinding[]): void {
  const ref = useRef(bindings);
  useEffect(() => {
    ref.current = bindings;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const b = pickBinding(ref.current, e);
      if (!b) return;
      e.preventDefault();
      if (isShortcutEcho(b.id)) return;
      markShortcutFired(b.id);
      b.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
