import {
  levelsOf,
  planDrawing,
  type Building,
  type PlanSpace,
  type Rect,
  type Vec2,
  type VenueModel,
} from "@academorix/venue-geometry";

/*
 * The level being edited, per building (W5 and the owner's note: a venue with two towers has two floors to
 * choose, never one number applied to both). `BuildingLevels` maps a building id to the index of the level it
 * shows; a building that is not in the map shows its ground level. Outdoor spaces belong to no building and are
 * always drawn. Pure: no React, no DOM, so the rules are tested alone.
 */

export type BuildingLevels = Readonly<Record<string, number>>;

/** The level a building shows: its entry in the map, kept inside the building's own levels. */
export function levelOf(levels: BuildingLevels, building: Pick<Building, "id" | "levels">): number {
  const wanted = levels[building.id] ?? 0;
  return Math.min(Math.max(0, Math.floor(wanted)), Math.max(0, building.levels.length - 1));
}

/** The buildings that have more than one level (the only ones that need a level control). */
export function multiLevelBuildings(model: VenueModel): Building[] {
  return model.buildings.filter((b) => b.levels.length > 1);
}

/** The building under a plan point, if any (the first one in the model, as the editor places by it). */
export function buildingAt(model: VenueModel, at: Vec2): Building | null {
  const inside = (r: Rect) =>
    at[0] >= r[0] && at[0] <= r[0] + r[2] && at[1] >= r[1] && at[1] <= r[1] + r[3];
  return model.buildings.find((b) => inside(b.rect)) ?? null;
}

/**
 * The building the toolbar's Level control speaks for: the chosen building, else the building of the chosen
 * space when it has several levels, else the first building with several levels; null when none has.
 */
export function activeBuilding(
  model: VenueModel,
  selection: { type: "space" | "building" | "gate" | "path"; id: string } | null,
): Building | null {
  const multi = multiLevelBuildings(model);
  if (!multi.length) return null;
  if (selection?.type === "building") {
    const b = multi.find((x) => x.id === selection.id);
    if (b) return b;
  }
  if (selection?.type === "space") {
    const s = model.spaces.find((x) => x.id === selection.id);
    const b = s?.buildingId ? multi.find((x) => x.id === s.buildingId) : undefined;
    if (b) return b;
  }
  return multi[0] ?? null;
}

/** Whether a space is drawn solid: outdoors always, inside a building only on that building's shown level. */
export function spaceShown(model: VenueModel, levels: BuildingLevels, spaceId: string): boolean {
  const s = model.spaces.find((x) => x.id === spaceId);
  if (!s) return false;
  const b = s.buildingId ? model.buildings.find((x) => x.id === s.buildingId) : undefined;
  if (!b) return true;
  const lv = levelsOf(s);
  return lv.length === 0 || lv.includes(levelOf(levels, b));
}

/**
 * Every space of the venue as the plan draws it, split into the ones on a shown level (solid, choosable) and
 * the rest (the other floors, faint and not touchable). Wholes come before their parts.
 */
export function splitSpaces(
  model: VenueModel,
  levels: BuildingLevels,
): { shown: PlanSpace[]; faint: PlanSpace[] } {
  const count = Math.max(1, ...model.buildings.map((b) => b.levels.length));
  const byId = new Map<string, PlanSpace>();
  for (let k = 0; k < count; k++)
    for (const s of planDrawing(model, k).spaces) if (!byId.has(s.id)) byId.set(s.id, s);
  const shown: PlanSpace[] = [];
  const faint: PlanSpace[] = [];
  for (const s of byId.values()) (spaceShown(model, levels, s.id) ? shown : faint).push(s);
  const wholesFirst = (a: PlanSpace, b: PlanSpace) => Number(a.part) - Number(b.part);
  return { shown: shown.sort(wholesFirst), faint: faint.sort(wholesFirst) };
}

/**
 * The floor the snapping works on: that of the space being moved or resized, else the shown level of the
 * building under the pointer, else the ground (outdoors).
 */
export function snapLevel(
  model: VenueModel,
  levels: BuildingLevels,
  ignore: Iterable<string>,
  at: Vec2,
): number {
  for (const id of ignore) {
    const s = model.spaces.find((x) => x.id === id);
    if (s && s.buildingId !== null && s.level !== null) return s.level;
  }
  const b = buildingAt(model, at);
  return b ? levelOf(levels, b) : 0;
}
