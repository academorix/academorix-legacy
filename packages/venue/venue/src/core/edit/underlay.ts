import { round } from "../model/geometry";
import type { Vec2 } from "../model/model";

/*
 * The maths of a tracing underlay (E3): a picture or a CAD drawing under the plan, placed by where its top-left
 * corner sits (metres, plan frame) and its scale (metres per picture pixel or per drawing unit). The person
 * marks two points on it and types the real distance between them; the scale follows and the drawing stays
 * where the first point is. Nothing here is stored in a venue: the underlay lives in the browser session only.
 */

export interface UnderlayPlacement {
  at: Vec2;
  scale: number;
}

/**
 * The placement after the points `a` and `b` (plan points, metres, as they show now) are said to be
 * `realMetres` apart: scaled about `a`, so what is at `a` stays at `a`. Unchanged when the points coincide or
 * the distance is not positive.
 */
export function calibratePlacement(
  pl: UnderlayPlacement,
  a: Vec2,
  b: Vec2,
  realMetres: number,
): UnderlayPlacement {
  const shown = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(shown > 1e-9) || !(realMetres > 0) || !Number.isFinite(realMetres)) return pl;
  const k = realMetres / shown;
  return {
    scale: pl.scale * k,
    at: [round(a[0] - (a[0] - pl.at[0]) * k, 3), round(a[1] - (a[1] - pl.at[1]) * k, 3)],
  };
}

/** A first guess of the scale: the content as wide as the plot (so it appears on the plan at all). */
export function fitWidthScale(plotWidthMetres: number, contentWidth: number): number {
  return contentWidth > 0 && plotWidthMetres > 0 ? plotWidthMetres / contentWidth : 1;
}
