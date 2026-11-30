/**
 * The few motion numbers JavaScript needs on the AI page (a canvas and a scheduler cannot read a custom
 * property cheaply). None of them has a twin in `src/styles/land/ai.css`: every one is a JS-only timing, so
 * nothing here has to stay equal to an `--aj-*` token. Every duration, delay and easing of the CSS
 * choreography lives only in that stylesheet. `scripts/__tests__/ai-motion.test.mjs` pins this table: it keeps a
 * list of constants that mirror a token (empty today) and fails if the list and the table disagree.
 *
 * | Constant                                  | CSS twin | Used by                |
 * | ----------------------------------------- | -------- | ---------------------- |
 * | SCAN_MS, FORM_MS, SETTLE_MS               | none     | hero canvas            |
 * | MOVE_MS, MOVE_TAIL_MS, WAVE_MS            | none     | journey canvas         |
 * | START.journeyIdleMs, journeyFallbackMs,   | none     | canvas scheduling      |
 * | START.heroIdleMs                          |          | (nothing moves)        |
 *
 * If a constant ever has to match a token, move it to the "mirrors" list of the test (constant, token)
 * and say so in this table; the test then compares the two numbers.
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
  /** Once the stage is first in view, the journey canvas waits for an idle moment, at most this long. */
  journeyIdleMs: 800,
  /** Without `requestIdleCallback`, the journey canvas starts this long after the stage is in view. */
  journeyFallbackMs: 400,
  /** Once the hero is first in view, its first photo waits for an idle moment, at most this long. */
  heroIdleMs: 1200,
} as const;
