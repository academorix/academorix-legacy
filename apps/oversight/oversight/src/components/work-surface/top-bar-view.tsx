import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/*
 * The top bar's view slot (UI standard W3): a work surface puts its views after the breadcrumb
 * as one segmented control (Oversight: Register · Map). The shell draws the slot once;
 * the page fills it from where it is rendered, with a portal.
 */

let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** In the top bar, right after the breadcrumb. */
export function TopBarViewSlot() {
  return (
    <div
      ref={(el) => {
        if (slot === el) return;
        slot = el;
        for (const listener of listeners) listener();
      }}
      className="flex shrink-0 items-center"
      data-slot="top-bar-view"
    />
  );
}

/** The page's views, drawn in the top bar. */
export function TopBarView({ children }: { children: ReactNode }) {
  const el = useSyncExternalStore(
    subscribe,
    () => slot,
    () => null,
  );
  return el ? createPortal(children, el) : null;
}
