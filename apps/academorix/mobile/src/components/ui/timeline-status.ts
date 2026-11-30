import type { TimelineStatus } from "heroui-native-pro";

/** The step states our domain trackers share (session tracker, order tracker). */
export type StepState = "done" | "current" | "skipped" | "upcoming";

const BY_STATE: Record<StepState, TimelineStatus> = {
  done: "success",
  current: "current",
  skipped: "muted",
  upcoming: "default",
};

/**
 * Marker tone for a tracker step on Pro `Timeline`. An off-path step the order is sitting on
 * (cancelled / refunded) is `danger` / `warning` instead of the happy-path accent. Tone is never
 * the only signal: every caller also renders an icon and speaks the state word.
 */
export function stepStatus(state: StepState, offPath?: "cancelled" | "refund"): TimelineStatus {
  if (state === "current" && offPath) return offPath === "cancelled" ? "danger" : "warning";
  return BY_STATE[state];
}
