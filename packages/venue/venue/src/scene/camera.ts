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

export type Vec3 = [number, number, number];
export interface Box3Like {
  min: Vec3;
  max: Vec3;
}

/**
 * A camera standing inside a space (G3: "inside the pool"): at eye height near the wall on the `azimuthDeg` side
 * (the same azimuth as the orbit: 0 is the plan's down side), looking across the space at about waist height. The
 * box is the space's extent; the floor is its lowest point, never below the ground. Pure: no three.js.
 */
export function insidePose(
  box: Box3Like,
  azimuthDeg: number,
  eyeHeight = 1.7,
): { pos: Vec3; target: Vec3 } {
  const cx = (box.min[0] + box.max[0]) / 2;
  const cz = (box.min[2] + box.max[2]) / 2;
  const hx = (box.max[0] - box.min[0]) / 2;
  const hz = (box.max[2] - box.min[2]) / 2;
  const az = (azimuthDeg * Math.PI) / 180;
  const dx = Math.sin(az);
  const dz = Math.cos(az);
  // how far from the centre the wall is along the azimuth
  const wall = Math.min(
    Math.abs(dx) < 1e-6 ? Infinity : hx / Math.abs(dx),
    Math.abs(dz) < 1e-6 ? Infinity : hz / Math.abs(dz),
  );
  const floor = Math.max(0, box.min[1]);
  const eye = floor + eyeHeight;
  return {
    pos: [cx + dx * wall * 0.7, eye, cz + dz * wall * 0.7],
    target: [cx - dx * wall * 0.5, floor + eyeHeight * 0.6, cz - dz * wall * 0.5],
  };
}
