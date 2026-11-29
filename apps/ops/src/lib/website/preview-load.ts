/*
 * Ops > Website > Page detail, the preview pane (pure): where one preview load stands, and the one
 * clock read the schedule dialog needs. No React, no words, no imports.
 */

/**
 * Where one preview load stands. The load is identified by its address and its retry count (the
 * key); an outcome (the frame loaded, or the clock ran out) belongs to one key, so a new address or
 * a retry is "loading" again without any state having to be reset by an effect.
 */
export type PreviewLoad = "loading" | "ready" | "failed";
export type PreviewOutcome = { key: string; state: "ready" | "failed" } | null;

/** The key of a load: null when there is no address to frame. */
export const previewLoadKey = (src: string | null, attempt: number): string | null =>
  src === null ? null : `${src}:${attempt}`;

/** No address is a failure; an outcome counts only for its own load; otherwise the load is running. */
export function previewLoadState(key: string | null, outcome: PreviewOutcome): PreviewLoad {
  if (key === null) return "failed";
  return outcome !== null && outcome.key === key ? outcome.state : "loading";
}

/** A new address or a retry starts a new load: what the last one ended in does not carry over. */
export const previewOutcomeOnAddress = (
  previousKey: string | null,
  key: string | null,
  outcome: PreviewOutcome,
): PreviewOutcome => (key === previousKey ? outcome : null);

/** The frame fired its load event. */
export const previewLoaded = (key: string): PreviewOutcome => ({ key, state: "ready" });

/** The clock ran out: a load still running has failed; one that finished keeps its outcome. */
export function previewTimedOut(key: string | null, outcome: PreviewOutcome): PreviewOutcome {
  if (key === null) return outcome;
  return outcome !== null && outcome.key === key ? outcome : { key, state: "failed" };
}

/** True when the instant is after `now` (epoch ms; the clock is read here, not while a screen renders). */
export const isInFuture = (iso: string | null, now: number = Date.now()): boolean =>
  iso !== null && new Date(iso).getTime() > now;
