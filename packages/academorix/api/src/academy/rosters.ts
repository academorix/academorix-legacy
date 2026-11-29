import type {
  CoachRole,
  EnrollmentEndReason,
  Id,
  IsoDate,
  MedicalClearance,
  SportKey,
  SquadRole,
  TeamLevel,
} from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/*
 * Rosters (Teams › Rosters) — one read across every team the caller may see: the players
 * (number, position, squad role, eligibility) and the staff, per team and season.
 *
 * Eligibility comes from the medical clearance *status* only (valid / expired / unknown) —
 * never a diagnosis, note or document. Coaches read their own teams (`teams.view` own-teams);
 * adding and removing players is `athletes.enroll` (owner, admin, front desk). Removing ends
 * the enrollment (history is append-only), it never deletes it.
 */

export type RosterEligibility = "cleared" | "clearance_expired" | "clearance_unknown";

export interface RosterPlayer {
  enrollmentId: Id<"enrollment">;
  athleteId: Id<"athlete">;
  name: string;
  age: number;
  jerseyNumber: number | null;
  /** The sport's position attribute when it has one ("MID"), else null. */
  position: string | null;
  squadRole: SquadRole;
  eligibility: RosterEligibility;
  startedOn: IsoDate;
}

export interface RosterStaff {
  staffId: Id<"staff">;
  name: string;
  role: CoachRole;
}

export interface RosterTeam {
  teamId: Id<"team">;
  name: string;
  sportKey: SportKey;
  ageGroup: string;
  level: TeamLevel;
  branchName: string;
  seasonId: Id<"season">;
  seasonName: string;
  capacity: number;
  players: readonly RosterPlayer[];
  staff: readonly RosterStaff[];
  /** Position options for this sport (empty when the sport has none). */
  positions: readonly string[];
  /** "Over capacity", "2 places left", "3 need clearance" — null when nothing to flag. */
  alert: string | null;
}

export interface RosterBoard {
  seasons: readonly { id: Id<"season">; name: string; status: string }[];
  /** The season shown (the active one by default). */
  seasonId: Id<"season"> | null;
  teams: readonly RosterTeam[];
  can: { manage: boolean };
}

export interface RostersApi {
  /** `GET /rosters?seasonId=` — the caller's teams (a coach: his own) with players and staff. */
  adminRosters(query?: { seasonId?: Id<"season"> }): Promise<RosterBoard>;
  /** Enrolls an athlete on a team (eligibility is shown, not enforced — the placement rules are). */
  addToRoster(
    input: Idempotent & {
      teamId: Id<"team">;
      athleteId: Id<"athlete">;
      jerseyNumber?: number | null;
      position?: string | null;
      squadRole?: SquadRole;
    },
  ): Promise<RosterTeam>;
  /** Ends the athlete's enrollment on the team with a reason (never deletes it). */
  removeFromRoster(
    input: Idempotent & {
      enrollmentId: Id<"enrollment">;
      reason: Exclude<EnrollmentEndReason, "transfer">;
      note?: string | null;
    },
  ): Promise<RosterTeam>;
  /** Shirt number / position / squad role. Numbers are unique within a team. */
  updateRosterEntry(
    input: Idempotent & {
      enrollmentId: Id<"enrollment">;
      jerseyNumber: number | null;
      position: string | null;
      squadRole: SquadRole;
    },
  ): Promise<RosterTeam>;
}

export const ROSTER_ELIGIBILITY_LABEL: Readonly<Record<RosterEligibility, string>> = {
  cleared: "Cleared",
  clearance_expired: "Clearance expired",
  clearance_unknown: "No clearance on file",
};

/** Clearance status → roster eligibility (status only, never details). */
export const rosterEligibility = (c: MedicalClearance): RosterEligibility =>
  c === "valid" ? "cleared" : c === "expired" ? "clearance_expired" : "clearance_unknown";
