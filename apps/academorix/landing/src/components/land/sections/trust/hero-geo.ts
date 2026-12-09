/**
 * Where each place sits on the /trust/data-residency hero's dotted map (the 235 × 80 grid of
 * `dr-world.ts`) and where its label sits over it (per cent of the map, px wide). Plain data, pinned by
 * scripts/__tests__/stored-point-milan.test.mjs.
 *
 * Academy data is stored in Helsinki, Finland, for now (legal v1.0.5 DPA §8, the owner-signed interim EU
 * hosting of 3 Dec 2026, ACA-3137): the home glow, the live label and the start of every arc sit
 * there. The place keeps its content key `qa` (see geo.ts `HOSTING_PLACES`). Its point comes from the
 * site map's Milan (geo.ts `GEO.qa`, 648 × 213 of 1200 × 643) by this map's own Sweden (`se-ai`) and
 * UAE (`uae`) points, which sit at the site map's 691.2 × 122.4 and 873.6 × 345: x 134.4, y 22.9.
 */
export interface HeroPin {
  x: number;
  y: number;
  /** The arc's control point, for a processing-only place (the arc starts at the home point). */
  c?: readonly [number, number];
  /** A coming region is drawn as a ring at this point instead. */
  ring?: boolean;
  left: number;
  top: number;
  w: number;
}

export const PIN_GEO: Readonly<Record<string, HeroPin>> = {
  uae: { x: 179.4, y: 43.7, left: 72.6, top: 63, w: 290 },
  // Helsinki, Finland: the label sits under the point, between the US label and Saudi Arabia's ring.
  qa: { x: 134.4, y: 22.9, left: 39, top: 36, w: 290 },
  // the label under its ring, clear of Milan's
  ksa: { x: 170, y: 44, ring: true, left: 66, top: 64, w: 270 },
  "se-ai": { x: 143, y: 8.7, c: [146.5, 17.5], left: 64, top: 4, w: 270 },
  "us-ai": { x: 27, y: 29, c: [80.7, 2], left: 14, top: 30, w: 270 },
};
