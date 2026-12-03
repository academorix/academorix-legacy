/**
 * @file photo-free-wires.function.ts
 * @description The people rows other services build their lists from (a team's roster, the
 * athlete summaries), shaped with no photo of the child.
 *
 * ACA-3954 (CTO ruling 3 Dec, child data): a realistic photo of a child is never a list or
 * profile avatar. Lists and profiles show the athlete's 3D character or initials; the photo goes
 * only to a surface where photo consent and the viewer's role allow it (today: an approved
 * Academorix ID link whose family granted the photo field, `shareableProfile`). So these wires
 * send `photoUrl: null` whatever the row holds. The field stays on the wire for the client
 * contract. Pure: no I/O, no Encore, no clock.
 */
import type { RosterEntryWire } from "../actions/internal.action";

/** The enrolment side of a roster row (an active `enrollments` row). */
export interface RosterEnrolmentSource {
  id: string;
  squadRole: string;
  jerseyNumber?: number | null;
}

/** The athlete side of a roster or summary row. Its `photoUrl` is read by nothing here. */
export interface PhotoFreeAthleteSource {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  status: string;
  scopePath: unknown;
  photoUrl?: string | null;
}

/** One row of `athleteSummaries` (names + placements; never the photo). */
export interface AthleteSummaryWire {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  status: string;
  scopePath: string;
  teamPaths: string[];
}

/** One row of a team's active roster (`teamRoster`): never the athlete's photo. */
export function rosterEntryWire(
  e: RosterEnrolmentSource,
  x: Pick<PhotoFreeAthleteSource, "id" | "firstName" | "lastName" | "dateOfBirth" | "photoUrl">,
): RosterEntryWire {
  return {
    enrollmentId: e.id,
    athleteId: x.id,
    firstName: x.firstName,
    lastName: x.lastName,
    photoUrl: null,
    dateOfBirth: x.dateOfBirth,
    squadRole: e.squadRole,
    jerseyNumber: e.jerseyNumber ?? null,
  };
}

/**
 * One athlete summary: the athlete's scope node and the nodes of the teams they are actively
 * enrolled on (from `enrolments`, any athlete's; only this athlete's are kept). Never the photo.
 */
export function athleteSummaryWire(
  x: Omit<PhotoFreeAthleteSource, "dateOfBirth">,
  enrolments: readonly { athleteId: unknown; scopePath: unknown }[],
): AthleteSummaryWire {
  return {
    id: x.id,
    firstName: x.firstName,
    lastName: x.lastName,
    photoUrl: null,
    status: x.status,
    scopePath: String(x.scopePath),
    teamPaths: [
      ...new Set(
        enrolments.filter((e) => String(e.athleteId) === x.id).map((e) => String(e.scopePath)),
      ),
    ],
  };
}
