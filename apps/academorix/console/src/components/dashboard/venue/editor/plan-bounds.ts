import { bounds, corners, type Vec2, type VenueModel } from "@academorix/venue-geometry";

import type { Underlay } from "./types.ts";

/*
 * What the plan's "Fit the plot" and "Fit everything" controls frame (W8). A plan has no position of the
 * person to find (a venue is a drawing, not a map), so "locate" means the plot: its outline. "Everything" adds
 * every building, space, gate, path and the tracing picture, which can lie outside the plot. Pure geometry in
 * metres: the camera maths is tested without a browser.
 */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Camera {
  cx: number;
  cy: number;
  ppm: number;
}

const toBox = ([x0, y0, x1, y1]: [number, number, number, number]): Box => ({ x0, y0, x1, y1 });

const merge = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

/** The plot's outline, as a box. */
export function plotBox(model: VenueModel): Box {
  return toBox(bounds(model.plot.outline));
}

/** The tracing picture's extent on the plan, from its corner, in metres (null while nothing is shown). */
export function underlayBox(
  u: Pick<Underlay, "at" | "scale" | "pixels" | "units" | "visible" | "kind"> | null,
): Box | null {
  if (!u?.visible) return null;
  const size = u.kind === "image" ? u.pixels : u.units;
  if (!size) return null;
  return {
    x0: u.at[0],
    y0: u.at[1],
    x1: u.at[0] + size[0] * u.scale,
    y1: u.at[1] + size[1] * u.scale,
  };
}

/** Everything drawn: the plot and every shape on it, plus the tracing picture when it is shown. */
export function everythingBox(model: VenueModel, underlay: Parameters<typeof underlayBox>[0]): Box {
  const pts: Vec2[] = [...model.plot.outline];
  for (const b of model.buildings) pts.push(...corners(b.rect, 0));
  for (const s of model.spaces) pts.push(...corners(s.rect, s.rotation));
  for (const p of model.paths) pts.push(...p.points);
  let box = toBox(bounds(pts));
  const u = underlayBox(underlay);
  if (u) box = merge(box, u);
  return box;
}

/** The camera that frames a box in a view of `size` pixels with `pad` metres of air, kept inside the zoom limits. */
export function cameraFor(
  box: Box,
  size: { w: number; h: number },
  limits: { min: number; max: number },
  pad = 8,
): Camera {
  const w = Math.max(1, box.x1 - box.x0 + pad);
  const h = Math.max(1, box.y1 - box.y0 + pad);
  const ppm = Math.min(limits.max, Math.max(limits.min, Math.min(size.w / w, size.h / h)));
  return { cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, ppm };
}

/** The same camera moved so that `at` is the centre: zoom kept. */
export function centredOn(cam: Camera, at: Vec2): Camera {
  return { ...cam, cx: at[0], cy: at[1] };
}

/** A point part-way between two cameras (0 = from, 1 = to); the zoom moves in ratio, the centre in metres. */
export function between(from: Camera, to: Camera, k: number): Camera {
  const t = Math.min(1, Math.max(0, k));
  return {
    cx: from.cx + (to.cx - from.cx) * t,
    cy: from.cy + (to.cy - from.cy) * t,
    ppm: from.ppm * Math.pow(to.ppm / from.ppm, t),
  };
}

/**
 * The camera moved the least it takes to bring `point` back inside the view with `pad` pixels to spare (W5: when
 * a panel opens or closes the surface resizes and a chosen shape is kept in view). The same camera when it is.
 */
export function keepInView(
  cam: Camera,
  size: { w: number; h: number },
  point: Vec2,
  pad = 40,
): Camera {
  const sx = (point[0] - cam.cx) * cam.ppm + size.w / 2;
  const sy = (point[1] - cam.cy) * cam.ppm + size.h / 2;
  const shift = (s: number, extent: number) =>
    s < pad ? (s - pad) / cam.ppm : s > extent - pad ? (s - (extent - pad)) / cam.ppm : 0;
  const dx = shift(sx, size.w);
  const dy = shift(sy, size.h);
  return dx === 0 && dy === 0 ? cam : { ...cam, cx: cam.cx + dx, cy: cam.cy + dy };
}
