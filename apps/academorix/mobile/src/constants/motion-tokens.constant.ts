/*
 * Brand motion values for native, in one place (mobile revamp wave A5-A9). Kit motion pieces
 * (CountUp, ProgressRing, SpeedBars, Rise, SuccessTick, CodeField) read their durations, easings,
 * press scale and springs from here; no screen types a duration. Implements apps/academorix/help/src/internal/standards/ui.md
 * 5g.11 "Motion" and the kit motion of the mobile look (mk-num, mk-ringp, mk-bars, mk-rise, mk-draw,
 * mk-otp in the design folder's mobile.css).
 *
 * Source of the durations, easings and press scale: packages/academorix/brand/assets/css/tokens.css lines
 * 150-166 (`--motion-*`, `--ease-*`, `--press-scale`); `motion-tokens.test.ts` reads that file and
 * pins these numbers. Plain data (no Reanimated import) so a node test can read it; the pieces turn
 * the tuples into `Easing.bezier(...)` and the spring configs into `withSpring`.
 */

/** `--motion-*` in tokens.css, in milliseconds. */
export const MOTION_MS = {
  instant: 80,
  quick: 140,
  snap: 200,
  sprint: 280,
  sweep: 420,
} as const;

/** `--ease-*` cubic-bezier control points in tokens.css. */
export const EASE = {
  burst: [0.16, 1, 0.3, 1],
  drive: [0.7, 0, 0.84, 0],
  sweep: [0.83, 0, 0.17, 1],
  press: [0.3, 0, 0.2, 1],
} as const;

/** `--press-scale`: a pressed target shrinks to this. */
export const PRESS_SCALE = 0.97;

/** Digits of a code arrive this far apart (a typed, pasted or autofilled code, and a shown one). */
export const DIGIT_STAGGER_MS = 90;
/** The success wave across a code's cells: each cell this much after the one before. */
export const WAVE_STAGGER_MS = 40;

/** Kit pieces that play once: how long they take and how long they wait for the screen to settle. */
export const KIT_MS = {
  /** A whole number counting up. */
  count: 1300,
  /** A ring filling. */
  ring: 1200,
  /** Slanted bars filling. */
  bars: 900,
  /** A tick drawing itself. */
  draw: 600,
  /** Wait before a count, ring or bar starts. */
  settle: 250,
  /** Wait before a tick starts drawing. */
  drawSettle: 300,
  /** One short sideways shake of a wrong code. */
  shake: 360,
} as const;

/** `Rise`: blocks arrive in order, opacity and a small translateY only. */
export const RISE = {
  /** Each block starts this much after the one before. */
  staggerMs: 70,
  /** The first block's own wait. */
  firstDelayMs: 120,
  /** Distance a block travels, in points. */
  translateY: 12,
  /** The whole stagger stays under this, so a long screen is not slow to settle. */
  maxStaggerMs: 400,
} as const;

/**
 * Named Reanimated spring configs (interruptible; never a fixed-duration timing for movement).
 * - `arrive`: something coming into place (a block, a digit).
 * - `pop`: a small overshoot (a tick's circle, a cell on success).
 * - `fill`: a long calm settle (a ring or a bar reaching its value).
 */
export const SPRINGS = {
  arrive: { damping: 20, stiffness: 190, mass: 1 },
  pop: { damping: 11, stiffness: 260, mass: 0.8 },
  fill: { damping: 28, stiffness: 70, mass: 1 },
} as const;

export type SpringName = keyof typeof SPRINGS;

/** Under reduced motion the settled state is shown at once: every wait and duration is 0. */
export const motionMs = (ms: number, reduced: boolean): number => (reduced ? 0 : ms);
