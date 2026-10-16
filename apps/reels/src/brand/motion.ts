/**
 * Figentra file contract:
 * Purpose: the brand kit's motion tokens (motion.json, copied verbatim) as frame maths — durations, easings, lean, exit ratio.
 *          Never a second source of timing: every value is read from motion.json.
 * Scope: apps/reels brand layer.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Easing, interpolate } from "remotion";
import motion from "./motion.json";

/** Frame rate for every composition. */
export const FPS = 30;

/** Parses `cubic-bezier(a, b, c, d)` into an easing function; throws on any other syntax. */
function bezier(css: string): (t: number) => number {
  const m = css.match(/cubic-bezier\(([^)]+)\)/);
  if (!m?.[1]) throw new Error(`motion.json: not a cubic-bezier easing: ${css}`);
  const [a, b, c, d] = m[1].split(",").map(Number) as [number, number, number, number];
  return Easing.bezier(a, b, c, d);
}

/** Brand easings: arrive with burst, leave with drive, sweep the bar with sweep. */
export const EASE = {
  burst: bezier(motion.easings["ease-burst"]),
  drive: bezier(motion.easings["ease-drive"]),
  sweep: bezier(motion.easings["ease-sweep"]),
  press: bezier(motion.easings["ease-press"]),
} as const;

/** Brand durations in milliseconds. */
export const DUR = {
  instant: motion.durations["motion-instant"].ms,
  quick: motion.durations["motion-quick"].ms,
  snap: motion.durations["motion-snap"].ms,
  sprint: motion.durations["motion-sprint"].ms,
  sweep: motion.durations["motion-sweep"].ms,
} as const;

/** The 12° lean in degrees (negative = leaning forward in LTR). */
export const LEAN_DEG = Number.parseFloat(motion.lean);
/** Exit duration = enter duration × this. */
export const EXIT_RATIO = motion.exitRatio;
/** The kit's logo-animation timeline (ms). */
export const LOGO_ANIMATION = motion.logoAnimation;
/** Subtitle typography from the kit. */
export const SUBTITLES = motion.subtitles;

/** Milliseconds → whole frames (never 0 for a positive duration). */
export const msToFrames = (ms: number, fps = FPS): number =>
  ms <= 0 ? 0 : Math.max(1, Math.round((ms / 1000) * fps));

/** skewX for the lean, mirrored for RTL (the bar leans with the reading direction). */
export const leanSkew = (dir: 1 | -1): string => `skewX(${LEAN_DEG * dir}deg)`;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * Enter/exit progress for an element on screen from `start` to `end` (frames).
 * Enter with ease-burst over `enterMs`; exit with ease-drive over 0.7 × `enterMs`, finishing at `end`.
 * Returns 0..1 for each; `end` undefined = never exits.
 */
export function enterExit(
  frame: number,
  start: number,
  end?: number,
  enterMs: number = DUR.sprint,
): { enter: number; exit: number } {
  const enterF = msToFrames(enterMs);
  const exitF = msToFrames(enterMs * EXIT_RATIO);
  const enter = interpolate(frame, [start, start + enterF], [0, 1], {
    ...clamp,
    easing: EASE.burst,
  });
  const exit =
    end === undefined
      ? 0
      : interpolate(frame, [end - exitF, end], [0, 1], { ...clamp, easing: EASE.drive });
  return { enter, exit };
}

/**
 * The kit's template move: in from 32 px behind the reading start, out 32 px ahead of it.
 * Returns `opacity` and `translate` (CSS) for an element with enter/exit progress.
 */
export function slideStyle(
  p: { enter: number; exit: number },
  dir: 1 | -1,
  distance = 32,
): { opacity: number; translate: string } {
  const x = (-distance * (1 - p.enter) + distance * p.exit) * dir;
  return { opacity: Math.min(p.enter, 1 - p.exit), translate: `${x}px 0px` };
}
