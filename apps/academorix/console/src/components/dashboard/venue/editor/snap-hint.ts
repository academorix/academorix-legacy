import type { VenueModel } from "@academorix/venue-geometry";

/*
 * Whether the space being edited is outdoors (it belongs to no building). The plan passes this as the snapping
 * call's `outdoor` option so a resize or a move snaps to the outdoor neighbours and the ground floor, whichever
 * floor the editor shows. Undefined when the space is not there (the snap then infers it as before).
 */
export function isOutdoorSpace(model: VenueModel, spaceId: string): boolean | undefined {
  const s = model.spaces.find((x) => x.id === spaceId);
  return s ? s.buildingId === null : undefined;
}
