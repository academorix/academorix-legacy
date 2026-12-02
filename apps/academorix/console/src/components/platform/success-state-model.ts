/*
 * The pure half of `SuccessState` (T14, apps/academorix/docs/src/internal/standards/ui.md "The last step"): how the outcome
 * reads from the counts, whether the step may close itself, and the countdown's next value.
 */

export interface SuccessCounts {
  created?: number;
  updated?: number;
  skipped?: number;
  failed?: number;
}

export type SuccessOutcome = "done" | "partial" | "failed";

/** Done when nothing failed; partial when some rows failed and some went through; failed otherwise. */
export function successOutcome(c: SuccessCounts | undefined): SuccessOutcome {
  const failed = c?.failed ?? 0;
  if (failed <= 0) return "done";
  return (c?.created ?? 0) + (c?.updated ?? 0) > 0 ? "partial" : "failed";
}

/**
 * The countdown a step starts with (owner decision 2026-11-11: configurable, default 10 s). The
 * person's "Close finished steps" preference sets the length and its Off (0) wins over any
 * step; a step that passes 0 stays open (it has something left to read). Never negative.
 */
export function resolveAutoDismissSeconds(preference: number, requested?: number): number {
  if (!(preference > 0)) return 0;
  if (requested !== undefined && !(requested > 0)) return 0;
  return Math.round(preference);
}

/** The step closes itself only when nothing failed and a countdown was asked for. */
export const autoDismisses = (c: SuccessCounts | undefined, seconds: number) =>
  seconds > 0 && successOutcome(c) === "done";

/** The counts worth showing, in a fixed order: zeros are kept only for created. */
export function shownCounts(c: SuccessCounts | undefined): (keyof SuccessCounts)[] {
  if (!c) return [];
  const order: (keyof SuccessCounts)[] = ["created", "updated", "skipped", "failed"];
  return order.filter((k) => c[k] !== undefined && (k === "created" || (c[k] ?? 0) > 0));
}

/** One second of the countdown: it holds while the page is hidden and never goes below zero. */
export const tick = (remaining: number, visible: boolean) =>
  visible ? Math.max(0, remaining - 1) : remaining;
