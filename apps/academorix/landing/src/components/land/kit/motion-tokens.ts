/**
 * The landing's motion tokens as numbers, for the scripts that need them (a count-up, a typewriter,
 * a loop's timer, the Web Animations API). ui.md 5g.11, ACA-2385 part B.
 *
 * ONE source: the CSS custom properties of `@academorix/brand/tokens.css` (`--motion-*`, `--ease-*`,
 * `--press-scale`, `--exit-ratio`, and the reduced-motion block), which every landing stylesheet
 * reads; no file under `apps/academorix/landing/src/styles` defines them again. The landing maps the other names onto
 * them in `src/styles/land/motion.css` ("One token source"): the brand's `--duration-fast` / `--duration-base`
 * and Stackra UI's overlay timings (`--duration-overlay-in` / `-out`, `--ease-overlay-in` / `-out`).
 * This file mirrors those values; `scripts/__tests__/motion-tokens.test.mjs` fails when the CSS and this file
 * disagree, or when a stylesheet defines a motion token a second time.
 *
 * Piece A of ACA-2385 (lane platform-foundations) moves the source into the Stackra token pipeline
 * (`@stackra/tokens`, which already generates the brand CSS): when it lands, the brand CSS is
 * generated from it and this file is replaced by (or re-exports) its generated JS constants. No new
 * dependency until then.
 */

/** Durations in ms (`--motion-*`). */
export const DURATION = {
  instant: 80,
  quick: 140,
  snap: 200,
  sprint: 280,
  sweep: 420,
} as const;
export type DurationName = keyof typeof DURATION;

/** Durations under `prefers-reduced-motion` (ui.md 5g.11: 0, except sprint and sweep at 120 ms). */
export const DURATION_REDUCED: Readonly<Record<DurationName, number>> = {
  instant: 0,
  quick: 0,
  snap: 0,
  sprint: 120,
  sweep: 120,
};

/** Easings (`--ease-*`) as cubic-bezier control points. */
export const EASE = {
  burst: [0.16, 1, 0.3, 1],
  drive: [0.7, 0, 0.84, 0],
  sweep: [0.83, 0, 0.17, 1],
  press: [0.3, 0, 0.2, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type EaseName = keyof typeof EASE;

/** The CSS text of an easing, e.g. `cubic-bezier(0.16, 1, 0.3, 1)`. */
export function easeCss(name: EaseName): string {
  return `cubic-bezier(${EASE[name].join(", ")})`;
}

/** A pressed card's scale (`--press-scale`) and an exit's share of its entrance (`--exit-ratio`). */
export const PRESS_SCALE = 0.97;
export const EXIT_RATIO = 0.7;

/**
 * The names other kits use, mapped onto the landing's tokens (`src/styles/land/motion.css`):
 * - brand `--duration-fast` (150) → quick, `--duration-base` (250) → snap;
 * - Stackra UI overlays: in (250) → snap with burst (ui.md: "an overlay arriving"), out (200) →
 *   quick, which is snap × exit-ratio, with drive.
 */
export const ALIAS = {
  "--duration-fast": "--motion-quick",
  "--duration-base": "--motion-snap",
  "--duration-overlay-in": "--motion-snap",
  "--duration-overlay-out": "--motion-quick",
  "--ease-overlay-in": "--ease-burst",
  "--ease-overlay-out": "--ease-drive",
} as const;

/** Overlay timings in ms, resolved through `ALIAS`. */
export const OVERLAY = { in: DURATION.snap, out: DURATION.quick } as const;

/** A drawer's slide (ui.md 5g.11: sprint with drive, exits at exit-ratio). */
export const DRAWER = {
  in: DURATION.sprint,
  out: Math.round(DURATION.sprint * EXIT_RATIO),
} as const;

/** One character of a typewriter (a quarter of quick) and a count-up's run (two sweeps). */
export const TYPE_STEP_MS = Math.round(DURATION.quick / 4);
export const COUNT_UP_MS = DURATION.sweep * 2;

/**
 * An easing function for cubic-bezier control points (the same curve CSS draws), for numbers that
 * move in JavaScript: `ease("burst")(0.5)`.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const at = (a: number, b: number, c: number, t: number) => ((a * t + b) * t + c) * t;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 30; i++) {
      const v = at(ax, bx, cx, t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return at(ay, by, cy, t);
  };
}

/** The easing function of a token. */
export function ease(name: EaseName): (x: number) => number {
  const [x1, y1, x2, y2] = EASE[name];
  return cubicBezier(x1, y1, x2, y2);
}

/** A duration for the visitor's setting: the reduced value under reduced motion. */
export function duration(name: DurationName, reduced: boolean): number {
  return reduced ? DURATION_REDUCED[name] : DURATION[name];
}
