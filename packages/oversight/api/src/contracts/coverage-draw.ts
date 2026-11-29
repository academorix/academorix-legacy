import type { LngLat, SportKey } from "./common";
import type { CoverageMinutes } from "./map";

/*
 * MAP domain, "Draw an area" on the coverage layer (design canvas, board CcCoverage): the
 * official draws a free line round the places on the map, and the server says which places
 * outside the drive time lie inside it, and how large the area is. The places it names are then
 * chosen like any other (what they hold together, the licence plan). Nothing but a geometry goes
 * in and only place ids, a size and nothing about a person come out; the figures about children
 * stay the server's (`getCoverageArea`), suppressed as everywhere.
 *
 * - The line is 3 to 300 points `[longitude, latitude]`, open or closed, not a straight line.
 *   Anything else is `invalid_argument` (field `polygon`).
 * - Only places inside the caller's reach are named; `scope` narrows it as on `getCoverage`.
 */

export interface DrawnAreaQuery {
  sport: SportKey;
  minutes: CoverageMinutes;
  /** The drawn line, in the order it was drawn. */
  polygon: readonly LngLat[];
  scope?: string;
}

export interface DrawnAreaView {
  /** The places outside the drive time inside the line, in the coverage's own order. */
  gapIds: readonly string[];
  /** About how large the drawn area is, in square kilometres (to the nearest ten). */
  km2: number;
}

export interface CoverageDrawApi {
  /** Which places outside the drive time lie inside a drawn line. */
  getDrawnArea(query: DrawnAreaQuery): Promise<DrawnAreaView>;
}
