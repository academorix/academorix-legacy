/*
 * The welcome's notifications page, as a small state machine (pure, so it is unit-tested:
 * `scripts/__tests__/desktop-welcome.test.mjs`). The page never remembers "I asked": it shows what the
 * operating system says now, read on every entry and whenever the window regains the focus,
 * because the person can change it in the system's settings at any time.
 */

/** What the OS has on record (`desktop_notification_state`). */
export type OsNotifications = "granted" | "denied" | "prompt" | "unavailable";
/** What pressing "Turn on notifications" came back with (`desktop_allow_notifications`). */
export type NotificationAnswer = "granted" | "denied" | "unavailable";

export interface NotifyModel {
  /** The OS's state at the last look; null until the first answer arrives. */
  os: OsNotifications | null;
  /** The OS would not show its prompt when asked (an unsigned build, for example). */
  refused: boolean;
}

export const NOTIFY_START: NotifyModel = { os: null, refused: false };

/**
 * What the page shows:
 *  - `on`      notifications are allowed: a confirmation, Continue is the primary action
 *  - `ask`     not decided yet: "Turn on notifications" / "Not now"
 *  - `denied`  the person refused: the explanation, "Open System Settings", Continue
 *  - `later`   the OS will not ask now: it will the first time something arrives; Continue
 */
export type NotifyView = "on" | "ask" | "denied" | "later";

export function notifyView(m: NotifyModel): NotifyView {
  if (m.os === "granted") return "on";
  if (m.os === "denied") return "denied";
  if (m.os === "unavailable" || m.refused) return "later";
  return "ask";
}

/** A fresh look at the OS (page entry, window focus). A real answer clears "would not ask". */
export function onOsState(m: NotifyModel, os: OsNotifications): NotifyModel {
  return { os, refused: os === "prompt" || os === "unavailable" ? m.refused : false };
}

/** The answer to "Turn on notifications". Already granted simply confirms. */
export function onAnswer(m: NotifyModel, answer: NotificationAnswer): NotifyModel {
  if (answer === "unavailable") return { os: m.os === "granted" ? "granted" : m.os, refused: true };
  return { os: answer, refused: false };
}

/** Whether the page still has a question open (then Return asks, and "Not now" is offered). */
export const isAsking = (m: NotifyModel): boolean => notifyView(m) === "ask";

/*
 * Where the first-run welcome may appear (ACA-2835, CTO refinements of 29 Nov). Never on a shared
 * or special surface: the check-in station (its route, or a device held as a station), the Ops
 * console's own page, or a support session (someone acting for a member). A link always wins: a
 * page opened at a task (an invite, a magic link, any route but the start) skips it, and the
 * shell records it as seen. Pure, so it is unit-tested (`scripts/desktop-welcome.test.mjs`).
 */

/** What the page knows when it loads. */
export interface WelcomeSurface {
  pathname: string;
  search: string;
  /** This tab loaded with a support (impersonation) credential (`lib/support-session.ts`). */
  supportSession: boolean;
  /** Whoever the device's "station open" flag names, or null (`lib/kiosk-guard.ts`). */
  stationOwner: string | null;
}

/** The pages the welcome never covers (the station's, the Ops console's, the desktop sign-in's). */
const NEVER_ON = /^\/(front-desk\/kiosk|operator|desktop\/authorize)(\/|$)/;

/** The app's start page (the shells load "/"; a webview may name the file). */
const START = /^\/?(index\.html)?$/;

/** Why the welcome is not shown here, or null when it may be. */
export function welcomeBlocked(s: WelcomeSurface): "surface" | "link" | null {
  if (s.supportSession || s.stationOwner !== null || NEVER_ON.test(s.pathname)) return "surface";
  // The app opens at "/"; anything else (an invite, a magic link, a deep link) is a task.
  if (!START.test(s.pathname) || s.search !== "") return "link";
  return null;
}

/** How the welcome ended, for the catalogued events (`welcome_seen`, `welcome_skipped`). */
export type WelcomeEnd = "finished" | "skipped" | "link";
