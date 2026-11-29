import type { AcademyRef, Idempotent, IsoDate, OfficialRef } from "./common";

/*
 * MAP domain, "Ask for a location" (design canvas, board CcMapExplore): an academy that has no
 * branch location yet is not on the map, though it is in every count. An official who plans
 * licences asks it to add one. Nothing about a person is in the ask: an academy, an official and
 * a day.
 *
 * - Needs `can.planLicences`; anyone else is `permission_denied`. An academy outside reach is
 *   `not_found`.
 * - `failed_precondition`: `already_on_map` (it has a branch location) and `already_asked`
 *   (once; the academy's row then says who asked and when).
 * - In the demo the ask is only recorded: the academy's own portal does not list it.
 */

export interface LocationAsk {
  academy: AcademyRef;
  on: IsoDate;
  by: OfficialRef;
}

export interface LocationAskApi {
  /** Asks an academy with no branch location to add one. */
  askForLocation(input: { academyId: string } & Idempotent): Promise<LocationAsk>;
}
