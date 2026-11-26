/*
 * The console's feedback rules (docs/standards/ui.md 5g.8 "Feedback"; the feedback family the owner
 * confirmed on 19 Nov 2026). Plain values, no React, so the node tests read exactly what the app uses.
 *
 *   toasts     bottom centre, at most three on screen; success and info stay 4 s, warning 6 s, danger
 *              stays until it is closed (timeout 0). A caller's own `timeout` wins (the desktop app's
 *              "update ready" toast passes 0, so it waits for the restart).
 *   statuses   six, each with one icon and one word, never the tint alone: neutral (info and the tip),
 *              success, warning, danger, Academorix AI and loading.
 *   roles      only danger interrupts a screen reader (role="alert"); every other status is a polite
 *              role="status".
 */

export type ToastKind = "success" | "info" | "warning" | "danger";

/** Where the console's one toast region sits, and how many toasts it shows at once. */
export const TOAST_PLACEMENT = "bottom" as const;
export const TOAST_MAX_VISIBLE = 3;

/** How long a toast stays, in ms. Danger is not here: it stays until it is closed. */
export const TOAST_MS = { success: 4000, info: 4000, warning: 6000 } as const;

/** The toast's timeout in ms (0 = until it is closed). The caller's own `timeout` wins. */
export function toastTimeout(kind: ToastKind, o: { timeout?: number } = {}): number {
  if (o.timeout !== undefined) return o.timeout;
  return kind === "danger" ? 0 : TOAST_MS[kind];
}

/** The six statuses of the feedback family. */
export type FeedbackStatus = "neutral" | "success" | "warning" | "danger" | "ai" | "loading";
export const FEEDBACK_STATUSES: readonly FeedbackStatus[] = [
  "neutral",
  "success",
  "warning",
  "danger",
  "ai",
  "loading",
];

/** The kinds a `Notice` takes: the six statuses, with neutral split into info and the tip. */
export type NoticeKind = "tip" | "info" | "success" | "warning" | "danger" | "ai" | "loading";
export const NOTICE_STATUS: Readonly<Record<NoticeKind, FeedbackStatus>> = {
  tip: "neutral",
  info: "neutral",
  success: "success",
  warning: "warning",
  danger: "danger",
  ai: "ai",
  loading: "loading",
};

/** Only danger interrupts a screen reader. */
export function feedbackRole(status: FeedbackStatus): "alert" | "status" {
  return status === "danger" ? "alert" : "status";
}

/** The role a notice of this kind takes when its caller names none. */
export const noticeRole = (kind: NoticeKind): "alert" | "status" =>
  feedbackRole(NOTICE_STATUS[kind]);
