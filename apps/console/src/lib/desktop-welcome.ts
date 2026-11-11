import { useSyncExternalStore } from "react";

import { isDesktop } from "@/lib/desktop";

/*
 * The desktop app's first-run welcome is shown once per install: the flag sits in the webview's
 * storage on this device (like the printer per paper kind), not with the person, so a second
 * computer greets them once too. It holds no personal data.
 */
const KEY = "academorix.desktop.welcomed";

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    // Storage blocked: never trap the person behind the welcome.
    return true;
  }
}

let pending: boolean | null = null;
const listeners = new Set<() => void>();

/** True while this install has not seen (or skipped) the welcome. Always false in a browser. */
export function welcomePending(): boolean {
  if (pending === null) pending = isDesktop() && !read();
  return pending;
}

/** The welcome was finished or skipped: never show it on this install again. */
export function finishWelcome(): void {
  pending = false;
  try {
    window.localStorage.setItem(KEY, "1");
  } catch {
    /* storage blocked: it stays closed for this run */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useWelcomePending = (): boolean =>
  useSyncExternalStore(subscribe, welcomePending, () => false);
