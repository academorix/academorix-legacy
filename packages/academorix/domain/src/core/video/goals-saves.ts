/**
 * Goals and saves from match video (G-10, ACA-853). The worker's events stage finds them with rules
 * over the ball track and the goal mouth (`workers/vision/video-analysis/src/worker/stages/events.py`
 * `goal_save_events`): a goal is the ball crossing the goal line between the posts followed by a
 * restart at the centre spot; a save is a goal-bound ball that a goalkeeper reaches and that does
 * not cross the line. Ball recall at distance is low (ACA-855) and the rules have no evaluation on
 * consented footage yet, so every detected goal or save is a guess:
 *
 * - it arrives below the family confidence (`VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE`, capped again
 *   by the service at ingest), so it never reaches a family, development or a reel on its own;
 * - the coach confirms it (or corrects, removes or adds one) on the review timeline; a confirmed one
 *   has confidence 1 and `source` coach_corrected / coach_added;
 * - at approval the player's `goals` and `saves` numbers are counted from the confirmed events only
 *   (`confirmedGoalSaveMetrics`), never from the worker's own count.
 *
 * Highlights already know `goal` and `save` (`HIGHLIGHT_KIND_OF_EVENT`); a confirmed one becomes a
 * clip like any confident event.
 */
import type { VideoEventKind, VideoMetricKey } from "./result-schema";

/** The event kinds a coach must confirm before they count anywhere. */
export const VIDEO_COACH_CONFIRMED_KINDS = [
  "goal",
  "save",
] as const satisfies readonly VideoEventKind[];
export type VideoCoachConfirmedKind = (typeof VIDEO_COACH_CONFIRMED_KINDS)[number];

/**
 * The highest confidence a detected goal or save (and the worker's goals / saves count) may carry:
 * below `VIDEO_FAMILY_CONFIDENCE` (0.7), so a detection alone is never shared. The worker's
 * `GOAL_SAVE_MAX_CONFIDENCE` is the same number (test_goal_save_events.py reads this file).
 */
export const VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE = 0.6;

/** The per-player number each confirmed kind counts into. */
export const VIDEO_METRIC_OF_CONFIRMED_KIND: Readonly<
  Record<VideoCoachConfirmedKind, VideoMetricKey>
> = {
  goal: "goals",
  save: "saves",
};

const CONFIRMED_KINDS: readonly string[] = VIDEO_COACH_CONFIRMED_KINDS;
const CONFIRMED_METRICS: readonly string[] = Object.values(VIDEO_METRIC_OF_CONFIRMED_KIND);

/** A kind that counts only once a coach confirms it (goal, save). */
export const videoNeedsCoachConfirm = (kind: string): boolean => CONFIRMED_KINDS.includes(kind);

/** A metric counted from confirmed events at approval (goals, saves), never from the worker. */
export const videoCountedFromConfirmed = (metric: string): boolean =>
  CONFIRMED_METRICS.includes(metric);

/**
 * Heuristic kinds (ACA-2829): a press (an intensity proxy: opponents closing a ball carrier down)
 * and a set piece (the ball resting at a restart spot, then played) come from rules with no
 * evaluation on consented footage yet. Like a goal or a save they are guesses: stored below the
 * family floor and listed for a coach's check, but unlike a goal they have no per-player number a
 * coach's confirmation turns into a reading; confirming one only lifts its confidence to 1.
 */
export const VIDEO_HEURISTIC_KINDS = [
  "press",
  "set_piece",
] as const satisfies readonly VideoEventKind[];

/** The highest confidence a heuristic event may carry (the worker's `HEURISTIC_MAX_CONFIDENCE` is the same number). */
export const VIDEO_HEURISTIC_MAX_CONFIDENCE = 0.6;

const HEURISTIC_KINDS: readonly string[] = VIDEO_HEURISTIC_KINDS;

/** A kind that is a guess until a coach confirms it (heuristic ones; goals and saves are separate). */
export const videoIsHeuristic = (kind: string): boolean => HEURISTIC_KINDS.includes(kind);

/**
 * The confidence a detection is stored with: a goal or save (event kind or metric key) is capped
 * below the family floor, a heuristic event (press, set piece) is capped at
 * `VIDEO_HEURISTIC_MAX_CONFIDENCE`; anything else keeps its own.
 */
export function videoDetectedConfidence(kindOrMetric: string, confidence: number): number {
  if (videoIsHeuristic(kindOrMetric)) return Math.min(confidence, VIDEO_HEURISTIC_MAX_CONFIDENCE);
  return videoNeedsCoachConfirm(kindOrMetric) || videoCountedFromConfirmed(kindOrMetric)
    ? Math.min(confidence, VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE)
    : confidence;
}

/** An event as the review keeps it: who it is for and whether a coach set it. */
export interface ReviewedEvent {
  kind: string;
  trackId: string | null;
  /** detected | coach_corrected | coach_added */
  source: string;
}

/** A detected goal or save the coach has not confirmed yet (the timeline asks for a check). */
export const videoEventNeedsCheck = (e: Pick<ReviewedEvent, "kind" | "source">): boolean =>
  videoNeedsCoachConfirm(e.kind) && e.source === "detected";

/**
 * A player's goals and saves for development, from the events a coach confirmed or added for their
 * track (removed events are not passed in). Confidence 1: a coach said so. A kind with no confirmed
 * event gives no number (a missing goal is not a measured zero).
 */
export function confirmedGoalSaveMetrics(
  events: readonly ReviewedEvent[],
  trackId: string,
): { metric: VideoMetricKey; value: number; confidence: number }[] {
  const out: { metric: VideoMetricKey; value: number; confidence: number }[] = [];
  for (const kind of VIDEO_COACH_CONFIRMED_KINDS) {
    const n = events.filter(
      (e) => e.trackId === trackId && e.kind === kind && e.source !== "detected",
    ).length;
    if (n > 0) out.push({ metric: VIDEO_METRIC_OF_CONFIRMED_KIND[kind], value: n, confidence: 1 });
  }
  return out;
}
