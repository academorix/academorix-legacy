/*
 * How wide an illustration draws on the current window (pure; tested without React Native).
 *
 * The icon heroes are 120–200 pt wide. On a short phone (iPhone SE, 667 pt tall) that crowds the
 * sign-in and security screens once the keyboard is up, so below SHORT_WINDOW the drawing shrinks
 * to 70 %, never below 96 pt (a smaller one stops reading as a picture); one already narrower
 * than that keeps its size.
 */
export const SHORT_WINDOW = 700;
const SHORT_SCALE = 0.7;
const SHORT_FLOOR = 96;

export function illustrationWidth(width: number, windowHeight: number): number {
  if (windowHeight <= 0 || windowHeight >= SHORT_WINDOW) return width;
  return Math.max(Math.min(width, SHORT_FLOOR), Math.round(width * SHORT_SCALE));
}
