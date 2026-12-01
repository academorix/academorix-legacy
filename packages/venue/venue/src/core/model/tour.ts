import { parseVenueModel, type Rect, type Space, type Vec2, type VenueModel } from "./model";

/*
 * The virtual tour (LV9): what an academy's public website may show of a venue. The tour is built from the venue's
 * PUBLISHED model only, and only from the spaces the academy chose to show; everything that could point at the
 * academy's own operations or a person is left out. Pure, no clock, no network.
 *
 * Kept: the plot (its outline, wall, road and planting), the buildings and their levels (the shell the 3D scene
 * draws), the paths, the chosen spaces (name, kind, one-line use, shape, kind numbers), the gates' names and places,
 * and the fixtures' kinds and places (floodlights, first aid, a defibrillator: what a visitor should know).
 *
 * Left out, always:
 *   - every space the academy did not choose (and a part's link to a parent that is not shown);
 *   - the schedule link of each space (`resourceId`: an internal id, never on a public page);
 *   - a gate's note and a fixture's name (free text written for staff, such as where a code is kept);
 *   - the venue's map pin, unless the academy chose to show where the venue is.
 * The model never holds a person, a booking or a count (D7), so none can reach the tour.
 */

/** The most spaces one tour may show: the model's own limit. */
export const TOUR_SPACES_MAX = 300;

/** What the academy chose to show of a venue. */
export interface TourChoice {
  /** The model's space ids to show; an id the published model no longer has is ignored. */
  spaceIds: readonly string[];
  /** Show the venue's map pin (the 3D scene's sun and a "find us" link use it). */
  showLocation: boolean;
}

const vecOf = (v: Vec2): Vec2 => [v[0], v[1]];
const rectOf = (r: Rect): Rect => [r[0], r[1], r[2], r[3]];

/** One space as the tour shows it: no schedule link. */
function tourSpace(s: Space, shown: ReadonlySet<string>): Space {
  const parentId = s.parentId && shown.has(s.parentId) ? s.parentId : null;
  return {
    id: s.id,
    resourceId: null,
    name: s.name,
    kind: s.kind,
    ...(s.use ? { use: s.use } : {}),
    rect: rectOf(s.rect),
    rotation: s.rotation,
    buildingId: s.buildingId,
    level: s.level,
    ...(s.levels ? { levels: [...s.levels] } : {}),
    ...(parentId ? { parentId } : {}),
    ...(s.group ? { group: true } : {}),
    ...(s.spec ? { spec: structuredClone(s.spec) } : {}),
  };
}

/**
 * The tour of a published venue model for the academy's choice, or null when nothing may be shown (no chosen space
 * is in the model). The result is checked again by the model's own schema, so it is always a valid `VenueModel`.
 */
export function publicTourModel(model: VenueModel, choice: TourChoice): VenueModel | null {
  const wanted = new Set(choice.spaceIds);
  const spaces = model.spaces.filter((s) => wanted.has(s.id));
  if (!spaces.length) return null;
  const shown = new Set(spaces.map((s) => s.id));
  const tour: VenueModel = {
    schema: 1,
    name: model.name,
    plot: {
      size: vecOf(model.plot.size),
      outline: model.plot.outline.map(vecOf),
      pin: choice.showLocation && model.plot.pin ? { ...model.plot.pin } : null,
      bearingDeg: model.plot.bearingDeg,
      wall: model.plot.wall ? { ...model.plot.wall } : null,
      road: model.plot.road ? { ...model.plot.road } : null,
      planting: model.plot.planting ? { ...model.plot.planting } : null,
    },
    buildings: structuredClone(model.buildings),
    spaces: spaces.map((s) => tourSpace(s, shown)),
    paths: structuredClone(model.paths),
    gates: model.gates.map((g) => ({
      id: g.id,
      name: g.name,
      edge: g.edge,
      at: g.at,
      width: g.width,
    })),
    fixtures: model.fixtures.map((f) => ({ id: f.id, kind: f.kind, at: vecOf(f.at) })),
  };
  const checked = parseVenueModel(tour);
  return checked.ok ? checked.model : null;
}

/**
 * The problem with a choice against the published model, or null when it is fine: at least one space, each id once,
 * at most `TOUR_SPACES_MAX`, and every id a space of the published model.
 */
export function tourChoiceProblem(
  model: VenueModel,
  spaceIds: readonly string[],
): "needs_a_space" | "too_many" | "repeated" | "unknown_space" | null {
  if (!spaceIds.length) return "needs_a_space";
  if (spaceIds.length > TOUR_SPACES_MAX) return "too_many";
  if (new Set(spaceIds).size !== spaceIds.length) return "repeated";
  const known = new Set(model.spaces.map((s) => s.id));
  return spaceIds.every((id) => known.has(id)) ? null : "unknown_space";
}
