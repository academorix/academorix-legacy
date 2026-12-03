/**
 * The medical roster's rows (CTO ruling R1, 3 Dec): counts and status words only, for every
 * reader, medical staff included. The roster never carries a clinical value (a severe allergy, an
 * immunisation count, an injury's diagnosis); clinical detail opens per athlete through the read
 * reason step (ACA-3500).
 */
import type { MedicalRosterRowWire, StatusWire, TeamMedicalStatusWire } from "./wire.function";

/** Every field a roster row carries; a test holds the wire to exactly these. */
export const ROSTER_ROW_FIELDS = [
  "athleteId",
  "name",
  "teamName",
  "clearance",
  "clearanceExpiresOn",
  "status",
  "openInjuries",
  "canManageClearances",
] as const satisfies readonly (keyof MedicalRosterRowWire)[];

/**
 * Status words for a list (roster, team status): the injury's label is a diagnosis, so a
 * non-clinical viewer reads "Not cleared to play" instead of "Hamstring strain — not cleared…".
 * RTP restrictions stay (coaches need them to run the session).
 */
export function listStatus(st: StatusWire, clinical: boolean): StatusWire {
  if (clinical || st.status !== "injured") return st;
  return { ...st, note: "Not cleared to play" };
}

/** What one roster row is built from (the athlete, the server's status words, its injuries). */
export interface RosterRowInput {
  athleteId: string;
  name: string;
  teamName: string | null;
  status: StatusWire;
  clearance: string;
  clearanceExpiresOn: string | null;
  injuries: readonly { status: string }[];
  canManageClearances: boolean;
}

/** One roster row: never a diagnosis in the status words, the open injuries as a count. */
export function rosterRow(r: RosterRowInput): MedicalRosterRowWire {
  return {
    athleteId: r.athleteId,
    name: r.name,
    teamName: r.teamName,
    clearance: r.clearance,
    clearanceExpiresOn: r.clearanceExpiresOn,
    status: listStatus(r.status, false),
    openInjuries: r.injuries.filter((i) => i.status === "open").length,
    canManageClearances: r.canManageClearances,
  };
}

/**
 * One row of a team's medical status (coach roster, Studio, console), for every reader: status
 * words only, never an injury's label (R1, 3 Dec). A medical staff reader gets the same row as a
 * coach; the diagnosis opens per athlete through the read reason step (ACA-3500).
 */
export function teamStatusRow(r: {
  athleteId: string;
  name: string;
  status: StatusWire;
  clearance: string;
}): TeamMedicalStatusWire {
  return {
    athleteId: r.athleteId,
    name: r.name,
    status: listStatus(r.status, false),
    clearance: r.clearance,
  };
}
