/*
 * `@academorix/ui/opening`: the brand opening's timeline, one copy for every surface that plays it
 * (ACA-2835): the desktop app's first-run welcome and the web console's first open
 * (`apps/academorix/console/src/functions/opening-audio.function.ts` re-exports it and adds the sound), and the phone's first
 * open (`apps/academorix/mobile/src/components/onboarding/opening.tsx`). Plain values and pure functions, no React,
 * no platform.
 *
 * Ten sport pictograms cut on quickening beats, gather on a ring that closes into the Academorix
 * mark, the mark lands, then rests until the hand-off. Times are SECONDS from the first cut. The
 * picture at any instant is `openingState(schedule, t)`: a pure function of the clock, so a frame
 * never depends on an animation started separately.
 *
 * The phone runs these on Reanimated's UI thread, so every function the picture uses carries the
 * `worklet` directive (a plain string on the web; the phone's worklets Babel plugin turns it into a
 * UI-thread function). They call only each other and `Math`.
 */

/** Seconds from the opening's start. */
export interface OpeningSchedule {
  /** When each pictogram is cut to; a tick (desktop) or an impact (phone) lands at exactly these times. */
  cuts: number[];
  /** When the pictograms start gathering into the mark. */
  gather: number;
  /** When the mark has landed; the desktop's strike and the phone's heavy impact land here. */
  landing: number;
  /** When the opening hands over to the first page. */
  end: number;
}

export interface OpeningPace {
  /** The gap after the first cut and after the last one: the run speeds up between them. */
  firstCutMs: number;
  lastCutMs: number;
  gatherMs: number;
  holdMs: number;
}

export const OPENING_PACE: OpeningPace = {
  firstCutMs: 230,
  lastCutMs: 130,
  gatherMs: 620,
  holdMs: 1700,
};

/** The timeline for `count` pictograms: cuts that quicken, the gather, the landing, the rest. */
export function openingSchedule(count: number, pace: OpeningPace = OPENING_PACE): OpeningSchedule {
  const cuts: number[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    cuts.push(at / 1000);
    const t = count > 1 ? i / (count - 1) : 1;
    at += pace.firstCutMs + (pace.lastCutMs - pace.firstCutMs) * t;
  }
  const gather = at / 1000;
  const landing = gather + pace.gatherMs / 1000;
  return { cuts, gather, landing, end: landing + pace.holdMs / 1000 };
}

/** What the picture shows at `t`: which pictogram, or the gather, or that it is over. */
export type OpeningFrame =
  | { phase: "cut"; index: number }
  | { phase: "gather" }
  | { phase: "done" };

/** The last cut at or before `t` (0 before the first). */
export function cutIndexAt(cuts: readonly number[], t: number): number {
  "worklet";
  let index = 0;
  for (let i = 0; i < cuts.length; i++) {
    const at = cuts[i];
    if (at !== undefined && t >= at) index = i;
  }
  return index;
}

export function openingFrame(schedule: OpeningSchedule, t: number): OpeningFrame {
  "worklet";
  if (t >= schedule.end) return { phase: "done" };
  if (t >= schedule.gather) return { phase: "gather" };
  return { phase: "cut", index: cutIndexAt(schedule.cuts, t) };
}

/** How long the mark takes to settle; it has settled exactly at the landing. */
export const MARK_S = 0.26;

/**
 * Everything the picture needs at `t` (seconds since the start; negative before it): during the
 * cuts which pictogram; during the gather how far the ring has closed (`ring`, 0 → 1, eased)
 * and how far the mark has come in (`mark`, 0 → 1); then the mark at rest; then done. A pure
 * function of time: no animation is started separately from the clock.
 */
export type OpeningState =
  | { phase: "cut"; index: number }
  | { phase: "gather"; ring: number; mark: number }
  | { phase: "rest" }
  | { phase: "done" };

export function clamp01(v: number): number {
  "worklet";
  return Math.min(1, Math.max(0, v));
}

/** Slow, fast, slow: the ring closing (CSS `cubic-bezier(0.65, 0, 0.35, 1)`). */
export function easeInOut(t: number): number {
  "worklet";
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Fast then settling: the mark arriving (CSS `cubic-bezier(0.33, 1, 0.68, 1)`). */
export function easeOut(t: number): number {
  "worklet";
  return 1 - (1 - t) ** 3;
}

export function openingState(schedule: OpeningSchedule, t: number): OpeningState {
  "worklet";
  if (t >= schedule.end) return { phase: "done" };
  if (t >= schedule.landing) return { phase: "rest" };
  if (t >= schedule.gather) {
    const length = schedule.landing - schedule.gather;
    const into = t - schedule.gather;
    return {
      phase: "gather",
      ring: easeInOut(clamp01(into / length)),
      mark: easeOut(clamp01((into - (length - MARK_S)) / MARK_S)),
    };
  }
  return { phase: "cut", index: cutIndexAt(schedule.cuts, t) };
}
