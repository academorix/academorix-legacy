/**
 * The maths of a drawing scaled to its box (./fit-scale.tsx), with no React in it so the node
 * tests can import it.
 *
 * A width rule scales a board to its box (box width / board width). On a phone that number can
 * shrink a desktop console until its text is 3 to 7 px (ACA-2823: no text inside a mockup below
 * about 11 px). A rule with `min` keeps the drawing at a readable size there instead: the scale
 * never drops below `min` while the viewport is at most `minBelow` px wide, and the box then shows
 * a crop of the drawing at that size and scrolls sideways (`data-fit-crop`, src/styles/land/fit.css).
 */
export interface FitRule {
  /** The custom property written on the box (default `--shot-scale`). */
  prop?: `--${string}`;
  /** The drawing's board width in px: the scale is the box's width / `w`. */
  w: number;
  /** With `h`, the drawing covers the box: the larger of width / `w` and height / `h`. */
  h?: number;
  /** The largest scale. */
  max?: number;
  /** The smallest scale (a readable size), applied only while the viewport is at most `minBelow`. */
  min?: number;
  /** The widest viewport (px) at which `min` applies; without it `min` applies at every width. */
  minBelow?: number;
}

/** The scale a box shows a board at before any floor: fit to the box, capped by `max`. */
function fitted(width: number, height: number, rule: FitRule): number {
  let s = width / rule.w;
  if (rule.h) s = Math.max(s, height / rule.h);
  if (rule.max !== undefined) s = Math.min(s, rule.max);
  return s;
}

/** True when `min` applies at this viewport width. */
function floorApplies(rule: FitRule, viewport: number): boolean {
  return rule.min !== undefined && (rule.minBelow === undefined || viewport <= rule.minBelow);
}

/**
 * The scale of one rule for a box of `width` x `height` (content box, px) in a viewport `viewport`
 * px wide (default: no viewport limit, so a `min` with a `minBelow` never applies).
 */
export function fitScale(
  width: number,
  height: number,
  rule: FitRule,
  viewport: number = Number.POSITIVE_INFINITY,
): number {
  const s = fitted(width, height, rule);
  return floorApplies(rule, viewport) ? Math.max(s, rule.min as number) : s;
}

/** True when the floor holds the drawing above its fitted size: the box shows a crop and scrolls. */
export function fitCrops(
  width: number,
  height: number,
  rule: FitRule,
  viewport: number = Number.POSITIVE_INFINITY,
): boolean {
  return fitScale(width, height, rule, viewport) > fitted(width, height, rule) + 1e-6;
}
