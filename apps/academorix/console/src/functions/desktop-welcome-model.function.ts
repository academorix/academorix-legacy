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
