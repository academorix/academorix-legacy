/*
 * The motion tokens for code that cannot use a CSS variable (a map camera, a library's own
 * timer). ui.md 5g.11: durations come from the tokens (`--motion-quick`, `-snap`, `-sprint`,
 * `-sweep` in `@academorix/brand/tokens.css`), never typed into a screen. Under reduced motion the
 * tokens themselves are 0 ms (sprint and sweep 120 ms), so what is read here follows the person's
 * setting with no second check.
 */

export type MotionToken = "instant" | "quick" | "snap" | "sprint" | "sweep";

/** The token file's values, used only where there is no document to read them from. */
const DEFAULTS: Record<MotionToken, number> = {
  instant: 80,
  quick: 140,
  snap: 200,
  sprint: 280,
  sweep: 420,
};

/** `"280ms"` or `"0.28s"` as milliseconds; the fallback for anything else. */
export function parseMs(value: string, fallback: number): number {
  const m = /^\s*(-?\d*\.?\d+)\s*(ms|s)\s*$/.exec(value);
  if (!m) return fallback;
  const n = Number(m[1]);
  return m[2] === "s" ? n * 1000 : n;
}

/** A motion token in milliseconds, as the page has it right now (reduced motion included). */
export function motionMs(token: MotionToken): number {
  if (typeof document === "undefined") return DEFAULTS[token];
  const raw = getComputedStyle(document.documentElement).getPropertyValue(`--motion-${token}`);
  return parseMs(raw, DEFAULTS[token]);
}

/** The person asked for less motion: a map camera then jumps, it does not fly (W9). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** A camera move's length: the token's, or none under reduced motion. */
export const flightMs = (token: MotionToken): number =>
  prefersReducedMotion() ? 0 : motionMs(token);
