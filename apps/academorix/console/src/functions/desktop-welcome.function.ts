import { useSyncExternalStore } from "react";

import { invokeShell, isDesktop, tauriGlobal } from "@/functions/desktop-env.function";

/*
 * The desktop app's first-run welcome is shown once per install. The shell decides it when it
 * creates the window (a marker file in the app's data folder, `src-tauri/src/welcome.rs`): it
 * sets `window.__ACADEMORIX_WELCOME__` before any page script runs. The page only reads that,
 * and tells the shell when the welcome is over (`desktop_welcome_done`), which records it. The
 * window is the app's own default size throughout, so nothing moves when the welcome ends. The
 * local flag covers a reload during the same run. Neither holds personal data.
 */
const KEY = "academorix.desktop.welcomed";

function seenThisRun(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let pending: boolean | null = null;
const listeners = new Set<() => void>();

/** True while this install has not seen (or skipped) the welcome. Always false in a browser. */
export function welcomePending(): boolean {
  if (pending === null)
    pending =
      __DESKTOP__ &&
      isDesktop() &&
      (globalThis as { __ACADEMORIX_WELCOME__?: boolean }).__ACADEMORIX_WELCOME__ === true &&
      !seenThisRun();
  return pending;
}

/** The welcome was finished or skipped: never show it on this install again. */
export function finishWelcome(): void {
  if (pending === false) return;
  pending = false;
  try {
    window.sessionStorage.setItem(KEY, "1");
  } catch {
    /* storage blocked: it stays closed until a reload */
  }
  void invokeShell("desktop_welcome_done");
  listeners.forEach((l) => l());
}

// Non-production builds: Help → "Show welcome again" (the shell forgets it was seen and says so).
if (__DESKTOP__)
  void tauriGlobal()?.event.listen("desktop:welcome", () => {
    try {
      window.sessionStorage.removeItem(KEY);
    } catch {
      /* storage blocked */
    }
    pending = true;
    listeners.forEach((l) => l());
  });

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useWelcomePending = (): boolean =>
  useSyncExternalStore(subscribe, welcomePending, () => false);
