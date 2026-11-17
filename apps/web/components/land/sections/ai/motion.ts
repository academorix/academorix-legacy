/**
 * The few motion numbers JavaScript needs on the AI page, mirroring the `--aj-*` tokens declared at the
 * top of `styles/land/ai.css` (a canvas and a scheduler cannot read a custom property cheaply). Every
 * other duration, delay and easing of the journey lives only in that stylesheet. Change a number here
 * and its token together.
 */

/** Hero canvas: one sweep of the scan across the photo. */
export const SCAN_MS = 1300;
/** Hero canvas: a bar's own arrival once the scan has passed it. */
export const FORM_MS = 520;
/** Hero canvas: the settle of a bar's tail after its arrival. */
export const SETTLE_MS = 420;

/** Journey canvas: one eased move of the bars from one picture's shape to the next. */
export const MOVE_MS = 900;
/** Journey canvas: how long after a move ends before the canvas counts it settled. */
export const MOVE_TAIL_MS = 700;
/** Journey canvas: the wave across the stage, in ms per unit of the stage's width. */
export const WAVE_MS = 260;

/** Scheduling only (nothing moves on screen): when the canvases may start. */
export const START = {
  /** The journey canvas waits for an idle moment, at most this long. */
  journeyIdleMs: 1500,
  /** Without `requestIdleCallback`, the journey canvas starts after this. */
  journeyFallbackMs: 400,
  /** The hero's first photo waits for an idle moment, at most this long. */
  heroIdleMs: 1200,
} as const;
