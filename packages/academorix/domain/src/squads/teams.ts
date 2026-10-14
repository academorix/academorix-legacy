/**
 * Team capacity management, captain and trialist roles.
 * A team IS a scope node (team id === scope id).
 */
import type { Id, Iso } from "../ids";
import type { SportKey } from "../sports";

export type TeamStatus = "active" | "inactive" | "archived";

export type SquadRole = "captain" | "vice_captain" | "trialist" | "member";

export interface TeamCapacity {
  /** Maximum roster size (null = unlimited). */
  maxAthletes: number | null;
  /** Maximum trialists at any time. */
  maxTrialists: number | null;
  /** Minimum athletes for a session to proceed. */
  minAttendance: number | null;
}

export interface Team {
  id: Id<"team">;
  scopeId: Id<"scope">;
  branchScopeId: Id<"scope"> | null;
  name: string;
  sportKey: SportKey;
  ageGroup: string | null;
  level: string;
  status: TeamStatus;
  capacity: TeamCapacity;
  /** Head coach first, assistants after. */
  coachStaffIds: readonly Id<"staff">[];
  updatedAt: Iso;
}

export interface TeamCoach {
  staffId: Id<"staff">;
  userId: Id<"user"> | null;
  name: string;
  role: "head_coach" | "assistant_coach" | "coach";
}

// --- capacity checks -------------------------------------------------------------------------

/**
 * Can `athleteId` be added to the roster given the capacity limits?
 * Trialists count toward both trialist and total athlete limits.
 */
export function canAddToRoster(
  team: Pick<Team, "capacity">,
  currentCount: number,
  currentTrialists: number,
  role: SquadRole,
): { ok: true } | { ok: false; reason: string } {
  const { maxAthletes, maxTrialists } = team.capacity;

  if (role === "trialist") {
    if (maxTrialists !== null && currentTrialists >= maxTrialists) {
      return { ok: false, reason: `Team already has ${maxTrialists} trialists` };
    }
  }

  if (maxAthletes !== null && currentCount >= maxAthletes) {
    return { ok: false, reason: `Team is at capacity (${maxAthletes} athletes)` };
  }

  return { ok: true };
}

/**
 * Can a trialist be promoted to full member?
 * Checks total athlete capacity only (trialist is already on the roster).
 */
export function canPromoteTrialist(
  team: Pick<Team, "capacity">,
  currentCount: number,
): { ok: true } | { ok: false; reason: string } {
  const { maxAthletes } = team.capacity;

  if (maxAthletes !== null && currentCount >= maxAthletes) {
    return { ok: false, reason: `Team is at capacity (${maxAthletes} athletes)` };
  }

  return { ok: true };
}

// --- role transitions -------------------------------------------------------------------------

/**
 * Valid role transitions for a roster member.
 */
export const ROLE_TRANSITIONS: Readonly<Record<SquadRole, readonly SquadRole[]>> = {
  captain: ["vice_captain", "member"],
  vice_captain: ["captain", "member"],
  trialist: ["member"],
  member: ["captain", "vice_captain"],
} as const;

export function canTransitionRole(from: SquadRole, to: SquadRole): boolean {
  return ROLE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function roleLabel(role: SquadRole): string {
  switch (role) {
    case "captain":
      return "Captain";
    case "vice_captain":
      return "Vice-captain";
    case "trialist":
      return "Trialist";
    case "member":
      return "Member";
  }
}
