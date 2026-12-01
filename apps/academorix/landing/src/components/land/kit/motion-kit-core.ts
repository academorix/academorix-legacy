/**
 * The pure parts of the landing's motion kit (./motion-kit, ui.md 5g.11 "Kit", ACA-2385 part B): no
 * DOM and no React, so the node tests run them as they are (scripts/__tests__/motion-kit.test.mjs).
 *
 * - `loopFrame`: which frame a looped demo shows at a step of its round.
 * - `graphemes` / `typedText` / `typeDelays`: what a typewriter has typed after a number of steps,
 *   one user-perceived character at a time (an Arabic letter with its marks, an emoji with its
 *   modifier never split).
 * - `countValue`: the number a count-up shows at a point of its run, on the burst curve, landing on
 *   the exact target.
 * - `presenceNext` / `presenceMs`: the phases of a panel that enters and leaves (Presence).
 *
 * Timings come from ./motion-tokens, never typed here.
 */
import { DURATION, TYPE_STEP_MS, duration, ease, type EaseName } from "./motion-tokens";

/* ------------------------------------------------------------------ loop */

/**
 * The frame a looped demo of `frames` frames shows at step `step` of its round: step 0 is the
 * first (settled) frame, each step moves one on, and it wraps. A demo of fewer than two frames
 * stays on frame 0.
 */
export function loopFrame(step: number, frames: number): number {
  if (!Number.isFinite(step) || frames < 2) return 0;
  const n = Math.trunc(step) % frames;
  return n < 0 ? n + frames : n;
}

/* ------------------------------------------------------------------ typewriter */

type Segmenter = { segment: (s: string) => Iterable<{ segment: string }> };
type SegmenterCtor = new (locale?: string, o?: { granularity: "grapheme" }) => Segmenter;

/** The characters of `text` as a reader sees them (grapheme clusters where the engine knows them). */
export function graphemes(text: string, locale?: string): string[] {
  const Ctor = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  if (Ctor)
    return Array.from(
      new Ctor(locale, { granularity: "grapheme" }).segment(text),
      (s) => s.segment,
    );
  return Array.from(text);
}

/** The text after `count` steps: the first `count` characters (all of it past the end). */
export function typedText(parts: readonly string[], count: number): string {
  if (count <= 0) return "";
  return parts.slice(0, Math.min(parts.length, Math.trunc(count))).join("");
}

/**
 * The wait before each character (ms): one `step` per character, a word gap of two steps after a
 * space and a pause of four after the end of a sentence, so it reads like typing. The first
 * character waits one step.
 */
export function typeDelays(parts: readonly string[], step = TYPE_STEP_MS): number[] {
  return parts.map((_, i) => {
    const prev = i > 0 ? parts[i - 1] : "";
    if (/[.!?؟،,;:]$/.test(prev)) return step * 4;
    if (/^\s$/.test(prev)) return step * 2;
    return step;
  });
}

/* ------------------------------------------------------------------ count-up */

/**
 * The value a count-up shows at `progress` (0 to 1) of its run from `from` to `to`, rounded to
 * `decimals` places on the `curve` easing. At 1 it is `to` exactly (never a rounding of it); money
 * is counted in integer minor units with `decimals` 0, so it is always a whole number of them.
 */
export function countValue(
  from: number,
  to: number,
  progress: number,
  decimals = 0,
  curve: EaseName = "burst",
): number {
  if (!(progress > 0)) return from;
  if (progress >= 1) return to;
  const v = from + (to - from) * ease(curve)(progress);
  const k = 10 ** Math.max(0, Math.min(6, Math.trunc(decimals)));
  return Math.round(v * k) / k;
}

/* ------------------------------------------------------------------ presence */

/** A panel's phase: hidden, coming in, shown, going out. */
export type PresencePhase = "closed" | "opening" | "open" | "closing";
export type PresenceEvent = "show" | "hide" | "done";

/**
 * The next phase. `show` and `hide` turn a panel round at any point (an exit cut short comes back
 * from where it is); `done` (its transition time has passed) settles it.
 */
export function presenceNext(phase: PresencePhase, event: PresenceEvent): PresencePhase {
  switch (event) {
    case "show":
      return phase === "closed" || phase === "closing" ? "opening" : phase;
    case "hide":
      return phase === "open" || phase === "opening" ? "closing" : phase;
    case "done":
      return phase === "opening" ? "open" : phase === "closing" ? "closed" : phase;
  }
}

/**
 * How long a phase lasts (ms): coming in on snap (ui.md: "opening and closing"), going out on snap ×
 * exit-ratio, which is quick; 0 under reduced motion (instant). A settled phase lasts 0.
 */
export function presenceMs(phase: PresencePhase, reduced: boolean): number {
  if (phase === "opening") return duration("snap", reduced);
  if (phase === "closing") return duration("quick", reduced);
  return 0;
}

/** Is the panel's content in the page (drawn), for a phase: everything but `closed`. */
export function presenceDrawn(phase: PresencePhase): boolean {
  return phase !== "closed";
}

/** The visible-to-everyone, settled reading of a phase (what assistive tech is told). */
export function presenceShown(phase: PresencePhase): boolean {
  return phase === "open" || phase === "opening";
}

/** For the catalogue: the kit's timings in one place. */
export const KIT_TIMINGS = {
  presenceIn: DURATION.snap,
  presenceOut: DURATION.quick,
  typeStep: TYPE_STEP_MS,
} as const;
