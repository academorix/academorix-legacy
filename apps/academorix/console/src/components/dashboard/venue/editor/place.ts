import {
  addSpace,
  kindOf,
  snapRect,
  type Rect,
  type Vec2,
  type VenueModel,
} from "@academorix/venue-geometry";

/*
 * Placing a library kind on the plan (E1): at its standard size, snapped to the grid and the neighbours, and
 * into the building under the drop point on the floor being edited (a room), else outdoors.
 */

export interface PlaceContext {
  /** The floor being edited (0 = ground). */
  level: number;
  snap: boolean;
  /** For the kind `part`: the space it is a part of. */
  parentId: string | null;
  /** Hold-key override: no snapping at all. */
  free?: boolean;
  /** The name the new space takes, in the person's language ("Padel court 1"); else the package's own. */
  name?: string;
}

const contains = (r: Rect, p: Vec2) =>
  p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] && p[1] <= r[1] + r[3];

/** The model with the kind added at `at` (its centre), and the new space's id; null when it cannot be placed. */
export function placeKind(
  model: VenueModel,
  kindKey: string,
  at: Vec2,
  ctx: PlaceContext,
  nextId: (m: VenueModel, kind: string) => string,
): { model: VenueModel; id: string } | null {
  const id = nextId(model, kindKey);
  try {
    if (kindOf(kindKey).group === "part") {
      if (!ctx.parentId) return null;
      return {
        model: addSpace(model, kindKey, at, { id, parentId: ctx.parentId, name: ctx.name }),
        id,
      };
    }
    const building = model.buildings.find((b) => contains(b.rect, at)) ?? null;
    const level = building ? Math.min(ctx.level, building.levels.length - 1) : null;
    const [w, d] = kindOf(kindKey).standard;
    const proposed: Rect = [at[0] - w / 2, at[1] - d / 2, w, d];
    const snapped =
      ctx.snap && !ctx.free
        ? // an outdoor drop snaps to outdoor neighbours whichever floor the editor shows
          snapRect(model, proposed, 0, { level: level ?? 0, outdoor: building === null })
        : { rect: proposed };
    const centre: Vec2 = [snapped.rect[0] + w / 2, snapped.rect[1] + d / 2];
    return {
      model: addSpace(model, kindKey, centre, {
        id,
        name: ctx.name,
        buildingId: building?.id ?? null,
        level,
      }),
      id,
    };
  } catch {
    return null;
  }
}
