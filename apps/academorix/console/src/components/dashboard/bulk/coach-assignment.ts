import type { AdminStaffRow, AdminTeamRow, TeamDraft } from "@academorix/api";
import type { CoachRole, Id } from "@academorix/domain";

/*
 * `saveTeam` replaces a team's coach list, so every team write (edit, archive, assign a coach)
 * starts from the coaches the staff directory already reports for that team and changes only
 * what the action is about. Pure, so `scripts/__tests__/coach-assignment.test.mjs` pins it.
 */

export interface CoachLine {
  staffId: Id<"staff">;
  role: CoachRole;
}

/** The team's current coaches, from `GET /tenancy/staff` (each member lists their teams). */
export function coachesOf(teamId: string, staff: readonly AdminStaffRow[]): CoachLine[] {
  return staff.flatMap((s) =>
    s.teams
      .filter((t) => t.id === teamId)
      .map((t) => ({
        staffId: s.staff.id,
        role: t.role === "head_coach" ? ("head_coach" as const) : ("assistant" as const),
      })),
  );
}

/** Put `staffId` on the team as `role`; a new head coach moves the previous one to assistant. */
export function withCoach(
  current: readonly CoachLine[],
  staffId: Id<"staff">,
  role: CoachRole,
): CoachLine[] {
  const rest = current
    .filter((c) => c.staffId !== staffId)
    .map((c) =>
      role === "head_coach" && c.role === "head_coach" ? { ...c, role: "assistant" as const } : c,
    );
  return [...rest, { staffId, role }];
}

/** The full `saveTeam` input that keeps everything about `row` except `patch`. */
export function teamDraft(
  row: AdminTeamRow,
  coaches: readonly CoachLine[],
  patch: Partial<Omit<TeamDraft, "teamId" | "coaches">> = {},
): TeamDraft {
  const t = row.team;
  return {
    teamId: t.id,
    branchScopeId: t.branchScopeId,
    seasonId: t.seasonId ? t.seasonId : null,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
    capacity: t.capacity,
    status: t.status,
    ...patch,
    coaches,
  };
}
