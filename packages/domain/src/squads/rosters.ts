/**
 * Roster operations: add/remove/transfer, positions and jersey numbers.
 */
import type { Id, Iso } from "../ids";
import type { SquadRole } from "./teams";

export type EligibilityStatus = "eligible" | "ineligible" | "pending";

export interface RosterEntry {
  teamId: Id<"team">;
  athleteId: Id<"athlete">;
  role: SquadRole;
  position: string | null;
  jerseyNumber: number | null;
  eligibility: EligibilityStatus;
  enrolledAt: Iso;
  updatedAt: Iso;
}

export interface RosterTransfer {
  id: Id<"transfer">;
  athleteId: Id<"athlete">;
  fromTeamId: Id<"team">;
  toTeamId: Id<"team">;
  reason: string | null;
  transferredBy: Id<"user">;
  transferredAt: Iso;
}

// --- positions --------------------------------------------------------------------------------

/**
 * Sport-specific position groups for lineup building.
 * The actual positions come from the sport registry's `terminology.position`.
 */
export interface PositionGroup {
  key: string;
  label: string;
  positions: readonly string[];
}

export const POSITION_GROUPS: Readonly<Record<string, PositionGroup>> = {
  football: {
    key: "football",
    label: "Football positions",
    positions: ["GK", "DEF", "MID", "FWD"],
  },
  basketball: {
    key: "basketball",
    label: "Basketball positions",
    positions: ["PG", "SG", "SF", "PF", "C"],
  },
  generic: {
    key: "generic",
    label: "Roles",
    positions: [],
  },
} as const;

// --- roster operations ------------------------------------------------------------------------

/**
 * Jersey number assignment rules:
 * - 1–99 for sports with squad numbers (football, basketball)
 * - null when the sport doesn't use numbers (swimming, tennis, karate)
 */
export function validateJerseyNumber(
  sportKey: string,
  number: number | null,
  assigned: readonly (number | null)[],
): { ok: true } | { ok: false; reason: string } {
  if (number === null) return { ok: true };

  if (number < 1 || number > 99) {
    return { ok: false, reason: "Jersey number must be 1–99" };
  }

  if (assigned.includes(number)) {
    return { ok: false, reason: `Jersey number ${number} is already assigned` };
  }

  return { ok: true };
}

/**
 * Build the roster diff to send to scheduling's internal endpoint.
 */
export interface RosterDiff {
  added: readonly {
    teamId: Id<"team">;
    athleteId: Id<"athlete">;
    firstName: string;
    lastName: string;
    dateOfBirth: string | null;
    enrollmentId: string | null;
  }[];
  removed: readonly { teamId: Id<"team">; athleteId: Id<"athlete"> }[];
  transferred: readonly {
    athleteId: Id<"athlete">;
    fromTeamId: Id<"team">;
    toTeamId: Id<"team">;
  }[];
}
