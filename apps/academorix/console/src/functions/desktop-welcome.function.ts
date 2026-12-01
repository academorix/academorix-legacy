import { useSyncExternalStore } from "react";

import { invokeShell, isDesktop, isTauriShell, tauriGlobal } from "./desktop-env.function";
import {
  electronWelcomeStatus,
  listenElectronNavigate,
  listenElectronWelcome,
} from "./electron-commands";
import { isElectronShell } from "./electron-shell";
import { welcomeBlocked, type WelcomeEnd } from "./desktop-welcome-model.function";
import { deviceStationOwner } from "./kiosk-guard.function";
import { SUPPORT_SESSION_AT_LOAD } from "./support-session.function";

/*
 * The desktop app's first-run welcome is shown once per install, in both shells. "Seen" is a
 * marker file in the app's data folder, never web storage:
 *
 *  - Tauri decides it when it creates the window (`src-tauri/src/welcome.rs`) and sets
 *    `window.__ACADEMORIX_WELCOME__` before any page script runs; the page reads that.
 *  - Electron keeps the same marker in `app.getPath("userData")` and answers `welcome.status`
 *    (apps/desktop `functions/shell-state.function.ts`). Until it answers (one IPC round trip)
 *    the welcome is "checking": the gate shows the welcome's ground, nothing of the app.
 *
 * The page tells the shell when the welcome is over (`desktop_welcome_done` / `welcome.finish`),
 * which records it. It never covers a shared or special surface (the check-in station, a device
 * held as a station, the Ops console's page, a support session), and a link always wins: a page
 * opened at a task, or a link that arrives while it shows, ends it and records it as seen
 * (`welcomeBlocked`, ACA-2835). The local flag covers a reload during the same run. Neither
 * holds personal data.
 */
const KEY = "academorix.desktop.welcomed";

/** "checking": the Electron shell has not answered yet; "due": show it; "none": not here. */
export type WelcomeState = "checking" | "due" | "none";

/** How long the page waits for the shell's answer before it goes on without the welcome. */
const CHECK_MS = 1500;

function seenThisRun(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let state: WelcomeState | null = null;
const listeners = new Set<() => void>();
const ended = new Set<(how: WelcomeEnd) => void>();
const notify = () => listeners.forEach((l) => l());

function settle(next: WelcomeState): void {
  if (state === next) return;
  state = next;
  notify();
}

/** Desktop builds only (`initialState` folds it away in the web build, with its imports). */
function desktopInitialState(): WelcomeState {
  if (!isDesktop() || seenThisRun()) return "none";
  const blocked = welcomeBlocked({
    pathname: window.location.pathname,
    search: window.location.search,
    supportSession: SUPPORT_SESSION_AT_LOAD,
    stationOwner: deviceStationOwner(),
  });
  if (blocked === "surface") return "none";
  if (isTauriShell()) {
    const due = Reflect.get(globalThis, "__ACADEMORIX_WELCOME__") === true;
    // Opened at a task: the task wins, and the welcome counts as seen.
    if (due && blocked === "link") {
      void invokeShell("desktop_welcome_done");
      return "none";
    }
    return due ? "due" : "none";
  }
  if (blocked === "link") {
    void invokeShell("desktop_welcome_done");
    return "none";
  }
  // Electron: ask main; if it never answers, go on without the welcome.
  const timer = window.setTimeout(() => {
    if (state === "checking") settle("none");
  }, CHECK_MS);
  void electronWelcomeStatus().then((pending) => {
    window.clearTimeout(timer);
    if (state === "checking") settle(pending ? "due" : "none");
  });
  return "checking";
}

const initialState = (): WelcomeState => (__DESKTOP__ ? desktopInitialState() : "none");

/** Where the welcome stands for this window. Always "none" in a browser. */
export function welcomeState(): WelcomeState {
  if (state === null) state = initialState();
  return state;
}

/** True while this install has not seen (or skipped) the welcome, or the shell is still saying. */
export const welcomePending = (): boolean => welcomeState() !== "none";

/** Called with how the welcome ended (finished, skipped, or a link won), once. */
export function onWelcomeEnd(listener: (how: WelcomeEnd) => void): () => void {
  ended.add(listener);
  return () => void ended.delete(listener);
}

/** The welcome was finished or skipped, or a link won: never show it on this install again. */
export function finishWelcome(how: WelcomeEnd = "finished"): void {
  if (state === "none") return;
  const shown = state === "due";
  state = "none";
  try {
    window.sessionStorage.setItem(KEY, "1");
  } catch {
    /* storage blocked: it stays closed until a reload */
  }
  void invokeShell("desktop_welcome_done");
  if (shown) ended.forEach((l) => l(how));
  notify();
}

/** Non-production builds: Help → "Show welcome again" (the shell forgot it was seen and says so). */
function showAgain(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
  settle("due");
}

/** A link opened in the app while the welcome shows: the link wins. */
function linkArrived(): void {
  if (state === "due" || state === "checking") finishWelcome("link");
}

if (__DESKTOP__) {
  void tauriGlobal()?.event.listen("desktop:welcome", showAgain);
  void tauriGlobal()?.event.listen("desktop:navigate", linkArrived);
  if (isElectronShell()) {
    listenElectronWelcome(showAgain);
    listenElectronNavigate(linkArrived);
  }
}

/** The shell handed the page a link it held while loading (Tauri `desktop_ready`): the link wins. */
export const welcomeLinkArrived = (): void => {
  if (__DESKTOP__) linkArrived();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useWelcomeState = (): WelcomeState =>
  useSyncExternalStore(subscribe, welcomeState, () => "none");

export const useWelcomePending = (): boolean => useWelcomeState() !== "none";
