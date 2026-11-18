import { useCallback, useSyncExternalStore } from "react";

type MediaWindow = Pick<Window, "matchMedia">;

function mediaWindow(): MediaWindow | undefined {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window
    : undefined;
}

/** The query's answer now; `false` where there is no `matchMedia` (a server render, a test). */
export function readMediaQuery(
  query: string,
  win: MediaWindow | undefined = mediaWindow(),
): boolean {
  return win ? win.matchMedia(query).matches : false;
}

/** Calls `onChange` when the query's answer changes; the returned function stops it. */
export function subscribeMediaQuery(
  query: string,
  onChange: () => void,
  win: MediaWindow | undefined = mediaWindow(),
): () => void {
  if (!win) return () => {};
  const list = win.matchMedia(query);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

/** Live `matchMedia` answer; `false` on the server and before the page is drawn. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => subscribeMediaQuery(query, onChange),
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => readMediaQuery(query),
    () => false,
  );
}

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** The person asked for less motion (read once, for code that is not a component: a map camera). */
export function prefersReducedMotion(win?: MediaWindow): boolean {
  return readMediaQuery(REDUCED_MOTION_QUERY, win ?? mediaWindow());
}

/** The person asked for less motion, live. */
export function useReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION_QUERY);
}
