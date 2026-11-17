// Camera maths with no three.js: how far back to stand so a thing of a given size fills a share of the view.

/**
 * The distance at which a sphere of `radius` metres fills `fill` (0 to 1) of the view's narrower side.
 * `fovDeg` is the vertical field of view and `aspect` is width over height.
 */
export function fitDistance(radius: number, fovDeg: number, aspect: number, fill: number): number {
  const fov = (fovDeg * Math.PI) / 180;
  const fit = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * aspect));
  return radius / (Math.max(0.05, Math.min(1, fill)) * Math.sin(fit / 2));
}

/** How much of the view a chosen space fills after the camera flies to it (G5, G6). */
export const SPACE_FILL = 0.6;
