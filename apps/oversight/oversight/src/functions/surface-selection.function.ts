import type { EntityRef } from "@academorix/oversight-api";
import { useSyncExternalStore } from "react";

import { redirectsToAside } from "./work-surface.function.ts";

/*
 * A work surface (the map) shows the details of what is chosen in its aside, never in a drawer
 * (UI standard W7). While one is on screen it registers here; `useDrawers().open` then hands a
 * record of the map to it instead of writing `?drawer=` to the address, so every way in (a row,
 * the search, the Assistant, a link inside the details) ends in the aside. Other pages keep
 * their drawers.
 */

let handler: ((ref: EntityRef) => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

/** The surface that is on screen takes the records the app would open as drawers. */
export function registerSurface(take: (ref: EntityRef) => void): () => void {
  handler = take;
  emit();
  return () => {
    if (handler === take) handler = null;
    emit();
  };
}

/** True when the surface took the record; false when the caller should open its drawer. */
export function routeToSurface(ref: EntityRef): boolean {
  if (!handler || !redirectsToAside(ref)) return false;
  handler(ref);
  return true;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether a work surface is on screen (the drawers' host stays closed for its records). */
export function useSurfaceActive(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => handler !== null,
    () => false,
  );
}
