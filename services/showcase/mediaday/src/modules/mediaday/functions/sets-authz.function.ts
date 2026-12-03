import type { AcademorixPermission } from "@academorix/iam";

import type { AuthData } from "#lib/auth-data";
import { can, holdsAsStaff, tenantCaller } from "#lib/authz";
import { coded } from "#lib/errors";
import { allowedOn } from "../../../../../../platform/service-kit/relations";
import type { Caller } from "./authz.function";

/*
 * Who may do what with Media day sets (ACA-867 slice 2, shape approved by the CTO on 2 Dec 2026).
 * Tenant and caller come from AuthData only; a team or athlete named in a path is checked against
 * the caller's grants and answers `not_found` outside them (no existence leak).
 *
 *   mediaday.look      the academy look: held anywhere (owner, admin, head coach). No personal data.
 *   mediaday.run       sets: on the team's node, a coach on their own teams only (`own-teams`).
 *   mediaday.download  the "Use it" portraits of a set: owner, admin, on the team's node.
 *   mediaday.manage    the processing acceptance and the overview's credits (unchanged key).
 *   Families           a guardian of the athlete, or the adult athlete themself: the server's
 *                      answer from safety's care read, never a key.
 */

const denied = (key: AcademorixPermission) =>
  coded.permissionDenied("mediaday_missing_permission", `missing permission ${key}`);

/** `mediaday.look`, held anywhere: the academy look carries no personal data. */
export function lookCaller(): Caller {
  const a = tenantCaller();
  if (!can(a, "mediaday.look", null)) throw denied("mediaday.look");
  return a;
}

/** Reads the look: anyone who sets it or runs sets with it. */
export function lookReader(): Caller {
  const a = tenantCaller();
  if (!can(a, "mediaday.look", null) && !holdsAsStaff(a, "mediaday.run"))
    throw denied("mediaday.look");
  return a;
}

/** `mediaday.run` as staff somewhere (unconditionally or on own teams); the team is checked next. */
export function runCaller(): Caller {
  const a = tenantCaller();
  if (!holdsAsStaff(a, "mediaday.run")) throw denied("mediaday.run");
  return a;
}

/** `mediaday.download` somewhere; the set's team node is checked next. */
export function downloadCaller(): Caller {
  const a = tenantCaller();
  if (!can(a, "mediaday.download", null)) throw denied("mediaday.download");
  return a;
}

/** What the overview may show this caller. */
export interface OverviewRights {
  canManage: boolean;
  canLook: boolean;
  canRun: boolean;
}

/** The overview: any of manage, look or run. */
export function overviewCaller(): { a: Caller; rights: OverviewRights } {
  const a = tenantCaller();
  const rights: OverviewRights = {
    canManage: can(a, "mediaday.manage", null),
    canLook: can(a, "mediaday.look", null),
    canRun: holdsAsStaff(a, "mediaday.run"),
  };
  if (!rights.canManage && !rights.canLook && !rights.canRun) throw denied("mediaday.run");
  return { a, rights };
}

/** A family member (guardian or adult athlete): any signed-in member of the academy; the athlete is checked next. */
export function familyCaller(): Caller {
  return tenantCaller();
}

/** A team as iam checks it (own-teams: the team's own id). */
export const teamObject = (t: { id: string; scopePath: string }) => ({
  type: "team",
  id: t.id,
  scopePath: t.scopePath,
  ownerIds: [t.id],
});

/** `permission` on this team: on its node, or a coach on their own team. */
export function mayOnTeam(
  a: AuthData,
  permission: AcademorixPermission,
  t: { id: string; scopePath: string },
): boolean {
  return allowedOn(a, permission, teamObject(t));
}

/** `mediaday.run` on an athlete: on the athlete's node, or on one of the teams they play in. */
export function mayRunAthlete(
  a: AuthData,
  athlete: { scopePath: string; teams: readonly { teamId: string; teamPath: string }[] },
): boolean {
  if (can(a, "mediaday.run", athlete.scopePath)) return true;
  return athlete.teams.some((t) =>
    mayOnTeam(a, "mediaday.run", { id: t.teamId, scopePath: t.teamPath }),
  );
}

/** The family's say over one athlete: a guardian, or the athlete themself from 18. */
export function decidesForAthlete(
  a: Pick<AuthData, "userID">,
  athlete: { guardianUserIds: readonly string[]; athleteUserId: string | null; age: number | null },
): boolean {
  if (athlete.guardianUserIds.includes(a.userID)) return true;
  return athlete.athleteUserId === a.userID && athlete.age !== null && athlete.age >= 18;
}
