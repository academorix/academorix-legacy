import { useEffect, useLayoutEffect, useRef } from "react";

import { createDispatcher, isApplePlatform, type ShortcutId } from "./shortcuts";

/*
 * Binds registry shortcuts to the window. One listener for the whole console; the innermost
 * mounted binding for a chord wins (see `createDispatcher`).
 */

const dispatcher = createDispatcher();
let listening = 0;

const onKeyDown = (e: KeyboardEvent) => {
  if (dispatcher.handle(e)) e.preventDefault();
};

/**
 * Run `handler` when the registry's `id` chord is pressed, for as long as the caller is mounted
 * and `enabled`. Mount it inside the overlay it belongs to (a drawer footer, a dialog body) so
 * it only listens while that overlay is open.
 */
export function useShortcut(id: ShortcutId, handler: () => void, enabled = true): void {
  const latest = useRef({ handler, enabled });
  useLayoutEffect(() => {
    latest.current = { handler, enabled };
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const remove = dispatcher.add({
      id,
      run: () => latest.current.handler(),
      isEnabled: () => latest.current.enabled,
    });
    if (listening++ === 0) window.addEventListener("keydown", onKeyDown);
    return () => {
      remove();
      if (--listening === 0) window.removeEventListener("keydown", onKeyDown);
    };
  }, [id]);
}

let apple: boolean | null = null;

/** ⌘ on Apple platforms, Ctrl elsewhere (read once). */
export function useIsApplePlatform(): boolean {
  if (apple === null) {
    const nav =
      typeof navigator === "undefined"
        ? undefined
        : (navigator as Navigator & { userAgentData?: { platform?: string } });
    apple = isApplePlatform(nav?.userAgentData?.platform ?? nav?.platform);
  }
  return apple;
}
