import { useSyncExternalStore } from "react";

/*
 * The browser's PWA install prompt (11.17). Chromium fires `beforeinstallprompt` once, early, when
 * the console is installable and not yet installed; we hold it and offer "Install app" in the
 * account menu and, from the second visit, a dismissible install nudge (#32, `InstallNudge`).
 * Installed, in Tauri, or on a browser without the event (Safari, Firefox) the menu entry never
 * shows; iPhone / iPad Safari gets the nudge with "Share → Add to Home Screen" steps instead.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Call once at boot, before the event can fire. */
export function captureInstallPrompt(target: Pick<Window, "addEventListener"> = window): void {
  target.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // keep the browser's mini-infobar quiet; the menu entry offers it
    deferred = e as InstallPromptEvent;
    emit();
  });
  target.addEventListener("appinstalled", () => {
    deferred = null;
    emit();
  });
}

/** Show the browser's install dialog; the event is single-use, so it is dropped either way. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const e = deferred;
  if (!e) return "unavailable";
  deferred = null;
  emit();
  await e.prompt();
  return (await e.userChoice).outcome;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** True while the browser will let the console be installed. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  );
}

// --- the install nudge (#32) -----------------------------------------------------------------

/** Visits before the nudge first shows, and how long a dismissal holds. */
export const NUDGE_FROM_VISIT = 2;
export const NUDGE_SNOOZE_MS = 30 * 86_400_000;

export interface NudgeState {
  visits: number;
  dismissedAt: number | null;
}

/** Whether the nudge is due: from the 2nd visit, and not within 30 days of a dismissal. */
export function nudgeDue(s: NudgeState, now: number): boolean {
  return (
    s.visits >= NUDGE_FROM_VISIT &&
    (s.dismissedAt === null || now - s.dismissedAt >= NUDGE_SNOOZE_MS)
  );
}

/** iPhone / iPad (iPadOS reports a Mac with touch), not already running from the Home Screen. */
export function iosAddToHomeScreen(
  nav: { userAgent: string; maxTouchPoints?: number; standalone?: boolean } = navigator,
  standalone: boolean = typeof window !== "undefined" &&
    window.matchMedia?.("(display-mode: standalone)").matches === true,
): boolean {
  const ios =
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1);
  return ios && !standalone && nav.standalone !== true;
}

const NUDGE_KEY = "academorix.console.installNudge";
const VISIT_KEY = "academorix.console.installNudge.visit";

/** This browser's nudge state, counting the current visit once per tab session. */
export function readNudge(): NudgeState {
  try {
    const raw = JSON.parse(localStorage.getItem(NUDGE_KEY) ?? "null") as Partial<NudgeState> | null;
    const s: NudgeState = {
      visits: typeof raw?.visits === "number" ? raw.visits : 0,
      dismissedAt: typeof raw?.dismissedAt === "number" ? raw.dismissedAt : null,
    };
    if (!sessionStorage.getItem(VISIT_KEY)) {
      sessionStorage.setItem(VISIT_KEY, "1");
      s.visits += 1;
      localStorage.setItem(NUDGE_KEY, JSON.stringify(s));
    }
    return s;
  } catch {
    return { visits: 0, dismissedAt: null }; // storage blocked: never nudge
  }
}

export function dismissNudge(now = Date.now()): void {
  try {
    const s = readNudge();
    localStorage.setItem(NUDGE_KEY, JSON.stringify({ ...s, dismissedAt: now }));
  } catch {
    /* storage blocked */
  }
}
