import type { LngLat } from "../../contracts/common";
import type { CoverageDrawApi, DrawnAreaView } from "../../contracts/coverage-draw";
import { ApiError } from "../errors";
import { coverage, SPORTS_KEYS } from "./map";
import type { FixtureRuntime } from "./runtime";

/*
 * "Draw an area" on sample data: which of the coverage's places lie inside a drawn line, and
 * about how large the line's area is. Pure geometry over the places the coverage already names;
 * nothing is kept.
 */

const MIN_POINTS = 3;
const MAX_POINTS = 300;
const KM_PER_DEG_LAT = 110.57;
const KM_PER_DEG_LNG_AT_EQUATOR = 111.32;

const invalid = (message: string) =>
  new ApiError("invalid_argument", message, [{ field: "polygon", message }]);

/** The line as points, checked: finite coordinates on the globe, three or more, not flat. */
function pointsOf(input: unknown): LngLat[] {
  if (!Array.isArray(input) || input.length < MIN_POINTS || input.length > MAX_POINTS)
    throw invalid(`Draw a line of ${MIN_POINTS} to ${MAX_POINTS} points.`);
  const out = input.map((p): LngLat => {
    const [lng, lat] = Array.isArray(p) ? p : [];
    if (
      typeof lng !== "number" ||
      typeof lat !== "number" ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      Math.abs(lng) > 180 ||
      Math.abs(lat) > 90
    )
      throw invalid("Each point is a longitude and a latitude.");
    return [lng, lat];
  });
  return out;
}

/** Square kilometres of a polygon, on a flat map centred on its own middle. */
function areaKm2(points: readonly LngLat[]): number {
  const lat0 = points.reduce((n, p) => n + p[1], 0) / points.length;
  const lng0 = points.reduce((n, p) => n + p[0], 0) / points.length;
  const kmLng = KM_PER_DEG_LNG_AT_EQUATOR * Math.cos((lat0 * Math.PI) / 180);
  const xy = points.map((p) => [(p[0] - lng0) * kmLng, (p[1] - lat0) * KM_PER_DEG_LAT] as const);
  let twice = 0;
  for (let i = 0; i < xy.length; i += 1) {
    const [x1, y1] = xy[i]!;
    const [x2, y2] = xy[(i + 1) % xy.length]!;
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}

/** Whether a point is inside a polygon (ray casting). */
function inside(at: LngLat, polygon: readonly LngLat[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > at[1] !== yj > at[1] && at[0] < ((xj - xi) * (at[1] - yi)) / (yj - yi) + xi)
      hit = !hit;
  }
  return hit;
}

export function coverageDrawFixture(rt: FixtureRuntime): CoverageDrawApi {
  return {
    getDrawnArea: ({ sport, minutes, polygon, scope }) =>
      rt.read("getDrawnArea", (): DrawnAreaView => {
        const caller = rt.caller("map");
        if (!SPORTS_KEYS.includes(sport))
          throw new ApiError("invalid_argument", "Unknown sport.", [
            { field: "sport", message: "Unknown sport." },
          ]);
        const points = pointsOf(polygon);
        const km2 = areaKm2(points);
        if (km2 < 1) throw invalid("The line encloses no area.");
        const gaps = coverage(rt, caller, rt.leavesFor(caller, scope), sport, minutes).gaps;
        return {
          gapIds: gaps.filter((g) => inside(g.at, points)).map((g) => g.id),
          km2: Math.max(10, Math.round(km2 / 10) * 10),
        };
      }),
  };
}
