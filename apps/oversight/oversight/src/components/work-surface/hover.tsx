import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

import { createHoverStore, type HoverStore } from "@/functions/work-surface.function";

/*
 * The list twin's one shared hover (UI standard W9): the key of the mark or row the pointer or
 * the keyboard is on. A list row and a mark of the same thing share a key (`markKey` in
 * `lib/work-surface.ts`), so pointing at one lights the other. Each reader subscribes to the
 * one boolean it needs, so moving over a row re-draws two things, not the whole list.
 */

const NONE = createHoverStore();
const HoverContext = createContext<HoverStore>(NONE);

export function HoverProvider({ store, children }: { store: HoverStore; children: ReactNode }) {
  return <HoverContext.Provider value={store}>{children}</HoverContext.Provider>;
}

export const useHoverStore = (): HoverStore => useContext(HoverContext);

/** True while the pointer or the keyboard is on the thing with this key. */
export function useLit(key: string | null): boolean {
  const store = useContext(HoverContext);
  return useSyncExternalStore(
    store.subscribe,
    () => key !== null && store.get() === key,
    () => false,
  );
}

/** What a row or a mark reports to the store: on it, or off it. */
export function useLightUp(key: string | null) {
  const store = useContext(HoverContext);
  return {
    onHoverChange: (hovering: boolean) => {
      if (!key) return;
      if (hovering) store.set(key);
      else if (store.get() === key) store.set(null);
    },
    onFocusChange: (focused: boolean) => {
      if (!key) return;
      if (focused) store.set(key);
      else if (store.get() === key) store.set(null);
    },
  };
}

/** The same for a mark of the map: plain DOM events on the mark's wrapper. */
export function useMarkHover(key: string | null) {
  const store = useContext(HoverContext);
  return {
    onPointerEnter: (e: { pointerType: string }) => {
      if (key && e.pointerType !== "touch") store.set(key);
    },
    onPointerLeave: () => {
      if (key && store.get() === key) store.set(null);
    },
    onFocus: (e: { target: EventTarget }) => {
      if (key && (e.target as Element).matches?.(":focus-visible")) store.set(key);
    },
    onBlur: () => {
      if (key && store.get() === key) store.set(null);
    },
  };
}
