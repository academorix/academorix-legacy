/*
 * The console's feedback rules (apps/academorix/docs/src/internal/standards/ui.md 5g.8 "Feedback"; the feedback family the owner
 * confirmed on 19 Nov 2026). Plain values, no React, so the node tests read exactly what the app uses.
 *
 *   toasts     bottom centre, at most three on screen; success and info stay 4 s, warning 6 s, a toast
 *              with an action 8 s, danger stays until it is closed (timeout 0). A caller's own
 *              `timeout` wins (the desktop app's "update ready" toast passes 0, so it waits for the
 *              restart).
 *   settings   Ops sets the times (`ui.feedback.toastMs.*`, platform scope, operator only, bounded);
 *              the member's "Keep messages on screen longer" (`accessibility.keepMessagesLonger`)
 *              doubles every timed toast and never shortens one. Danger is not a setting.
 *              `FeedbackSettingsSync` hands the signed-in member's values over; until then, or for
 *              a missing or out-of-bounds value, the defaults hold.
 *   statuses   six, each with one icon and one word, never the tint alone: neutral (info and the tip),
 *              success, warning, danger, Academorix AI and loading.
 *   roles      only danger interrupts a screen reader (role="alert"); every other status is a polite
 *              role="status".
 */

export type ToastKind = "success" | "info" | "warning" | "danger";

/** Where the console's one toast region sits, and how many toasts it shows at once. */
export const TOAST_PLACEMENT = "bottom" as const;
export const TOAST_MAX_VISIBLE = 3;

/** The timed toasts: the ones Ops can set. Danger is not here: it stays until it is closed. */
export type TimedToast = "success" | "info" | "warning" | "withAction";

/** The default time each timed toast stays, in ms (the settings' defaults). */
export const TOAST_MS: Readonly<Record<TimedToast, number>> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  withAction: 8000,
};

/** The bounds Ops may set, in ms (the settings' own; a value outside them keeps the default). */
export const TOAST_MS_BOUNDS: Readonly<Record<TimedToast, readonly [number, number]>> = {
  success: [2000, 10000],
  info: [2000, 10000],
  warning: [3000, 15000],
  withAction: [4000, 20000],
};

export const toastMsKey = (t: TimedToast) => `ui.feedback.toastMs.${t}` as const;
export const KEEP_LONGER_KEY = "accessibility.keepMessagesLonger";

/** The times in force: Ops' values, and whether this member keeps messages on screen longer. */
export interface FeedbackTimes {
  ms: Readonly<Record<TimedToast, number>>;
  keepLonger: boolean;
}

export const DEFAULT_FEEDBACK_TIMES: FeedbackTimes = { ms: TOAST_MS, keepLonger: false };

/**
 * The times from an Effective Set (`/settings/effective`): each `ui.feedback.toastMs.*` value inside
 * its bounds, else its default; `accessibility.keepMessagesLonger` only when it is `true`.
 */
export function feedbackTimesFrom(
  entries: readonly { key: string; value: unknown }[] | undefined,
): FeedbackTimes {
  if (!entries) return DEFAULT_FEEDBACK_TIMES;
  const value = (key: string) => entries.find((e) => e.key === key)?.value;
  const ms = {} as Record<TimedToast, number>;
  for (const t of Object.keys(TOAST_MS) as TimedToast[]) {
    const v = value(toastMsKey(t));
    const [min, max] = TOAST_MS_BOUNDS[t];
    ms[t] = typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : TOAST_MS[t];
  }
  return { ms, keepLonger: value(KEEP_LONGER_KEY) === true };
}

let current: FeedbackTimes = DEFAULT_FEEDBACK_TIMES;

/** Called by `FeedbackSettingsSync` when the member's settings arrive or change (and on sign-out). */
export function configureFeedbackTimes(times: FeedbackTimes): void {
  current = times;
}

/** The times in force now. */
export const feedbackTimes = (): FeedbackTimes => current;

/**
 * The toast's timeout in ms (0 = until it is closed). Danger stays. An action makes it the
 * with-action time. The caller's own `timeout` wins over the kind's. "Keep messages longer" doubles
 * every timed toast, the caller's included, and never shortens one; 0 stays 0.
 */
export function toastTimeout(
  kind: ToastKind,
  o: { timeout?: number; hasAction?: boolean } = {},
  times: FeedbackTimes = current,
): number {
  const base =
    o.timeout !== undefined
      ? o.timeout
      : kind === "danger"
        ? 0
        : times.ms[o.hasAction ? "withAction" : kind];
  if (base <= 0) return 0;
  return times.keepLonger ? base * 2 : base;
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
