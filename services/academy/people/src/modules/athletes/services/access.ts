import { isWithin } from "@academorix/domain";
import { fromPublicId, scopeCondition, scopePredicate, toPublicId } from "@academorix/db";
import { check, type AcademorixGrant, type AcademorixPermission } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { coded } from "../../../../../../lib/errors";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can, toIamGrants } from "../../../../../../lib/authz";
import { staffReadScope, type StaffReadScope } from "../../../../../../lib/coach-scope";
import { AthleteRow, GuardianLinkRow, type Athlete } from "../../../database/entities/entities";
import { NO_SELF_ACCESS, ownLoginAgeReached } from "../functions/self-access";

/*
 * Who the caller is to an athlete. Staff hold a permission unconditionally at the athlete's
 * scope; everyone else reaches an athlete only through a relationship the server resolves from
 * its own rows (guardian links, coach assignments on the team read model, the athlete's own
 * login) and iam's conditions (`own-children`, `own-teams`, `self`). Never from the request.
 */

export type Caller = AuthData & { tenantID: string };
export type ViewerKind = "staff" | "guardian" | "coach" | "self";

export interface Viewer {
  a: Caller;
  /** Athletes the caller is a linked guardian of. */
  childIds: Set<string>;
  /** Teams the caller coaches (team read model). */
  teamIds: Set<string>;
  /** The caller's own athlete record, if any. */
  selfAthleteId: string | null;
}

/** Resolve the caller's relationships (inside withTenant / withScope). */
export async function loadViewer(em: EntityManager, a: Caller): Promise<Viewer> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  // Only an active link (spec 052): a pending or suspended one reaches nothing.
  const links = await em.find(GuardianLinkRow, { userId: a.userID as never, status: "active" });
  const teams = await em.execute<{ id: string }[]>(
    "SELECT id FROM team_refs WHERE tenant_id = ?::uuid AND ? = ANY (coach_user_ids)",
    [tenantUuid, a.userID],
  );
  // A leaver (archived) keeps their login for the rest of the app, but not their athlete record;
  // an athlete under 13 never reaches it as themself (G-1), even through a login linked earlier.
  const linked = await em.findOne(AthleteRow, {
    userId: a.userID as never,
    status: { $nin: [...NO_SELF_ACCESS] },
  });
  const self = linked && ownLoginAgeReached(linked.dateOfBirth) ? linked : null;
  return {
    a,
    childIds: new Set(links.map((l) => l.athleteId as string)),
    teamIds: new Set(teams.map((t) => toPublicId("team", t.id) as string)),
    selfAthleteId: (self?.id as string | undefined) ?? null,
  };
}

export interface Placement {
  teamId: string;
  /** The team node's path: coaches hold their grants there, not on the athlete's branch. */
  scopePath: string;
}

/** The caller's relation to one athlete for `permission`, or null (then: not_found). */
export function relationTo(
  v: Viewer,
  athlete: Pick<Athlete, "id" | "scopePath">,
  placements: readonly Placement[],
  permission: AcademorixPermission = "athletes.view",
): ViewerKind | null {
  if (can(v.a, permission, athlete.scopePath)) return "staff";
  const grants = toIamGrants(v.a);
  // The athlete's own login is a relationship people resolves from its own row (staff linked it
  // with `athletes.edit`, linkAthleteLogin); nothing issues a stored `athlete` role grant for it.
  // The link itself confers the athlete role on that one record, so its `self` conditions decide
  // what the athlete may do — no more, and never on another athlete.
  if (v.selfAthleteId !== null && v.selfAthleteId === athlete.id)
    grants.push(ownLoginGrant(v.a.userID, athlete.scopePath));
  const subject = {
    id: v.a.userID,
    childIds: [...v.childIds],
    teamIds: [...v.teamIds],
    athleteId: v.selfAthleteId,
  };
  const ownerIds = [athlete.id, ...placements.map((p) => p.teamId)];
  // The athlete is reachable at its own node and at every team node it plays on.
  const paths = [athlete.scopePath, ...placements.map((p) => p.scopePath)];
  const allowed = paths.some((scopePath) =>
    check(grants, subject, permission, { type: "athlete", id: athlete.id, scopePath, ownerIds }),
  );
  if (!allowed) return null;
  if (v.childIds.has(athlete.id)) return "guardian";
  if (placements.some((p) => v.teamIds.has(p.teamId))) return "coach";
  return "self";
}

/** The `athlete` role an athlete's own login holds on their own record (see `relationTo`). */
function ownLoginGrant(userId: string, scopePath: string): AcademorixGrant {
  return { id: "own-login", subjectId: userId, role: "athlete", scopePath };
}

/** Active placements (team + team path) of one athlete. */
export async function placementsOf(
  em: EntityManager,
  tenantUuid: string,
  athleteId: string,
): Promise<Placement[]> {
  const rows = await em.execute<{ team_id: string; scope_path: string }[]>(
    "SELECT team_id, scope_path::text AS scope_path FROM enrollments WHERE tenant_id = ?::uuid AND athlete_id = ? AND ended_on IS NULL",
    [tenantUuid, fromPublicId("athlete", athleteId)],
  );
  return rows.map((r) => ({
    teamId: toPublicId("team", r.team_id) as string,
    scopePath: r.scope_path,
  }));
}

/** The athlete, visible to the caller, or not_found (no existence leak). */
export async function visibleAthlete(
  em: EntityManager,
  v: Viewer,
  id: string,
): Promise<{
  athlete: Athlete;
  kind: ViewerKind;
  placements: Placement[];
  activeTeamIds: string[];
}> {
  fromPublicId("athlete", id);
  const athlete = await em.findOne(AthleteRow, { id: id as never }, { filters: { scope: false } });
  if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
  const placements = await placementsOf(em, fromPublicId("tenant", v.a.tenantID), athlete.id);
  const kind = relationTo(v, athlete, placements);
  if (!kind) throw coded.notFound("people_athlete_not_found", "athlete not found");
  return { athlete, kind, placements, activeTeamIds: placements.map((p) => p.teamId) };
}

// --- console lists: staff paths + coached teams ------------------------------------------------

/**
 * Where the caller's console athlete reads reach: athletes homed under a path where they hold
 * `athletes.view` unconditionally, and athletes with an active placement on a team they hold a
 * coach grant on. Nothing at all ⇒ `permission_denied`.
 */
export function athleteReach(a: Caller): StaffReadScope {
  const reach = staffReadScope(a, "athletes.view");
  if (!reach.staff.length && !reach.coach.length)
    throw coded.permissionDenied(
      "people_missing_permission_athletes_view",
      "missing permission athletes.view",
    );
  return reach;
}

/**
 * The Families read (`/people/households`): addresses and family links need `households.view`
 * (owner, admin, branch manager, front desk — owner decisions 2026-10-18), held unconditionally.
 * Coach reach and `athletes.view` alone (finance, medical) answer `permission_denied`.
 */
export function householdReach(a: Caller): StaffReadScope {
  const r = staffReadScope(a, "households.view");
  if (!r.staff.length)
    throw coded.permissionDenied(
      "people_missing_permission_households_view",
      "missing permission households.view",
    );
  const inStaff = (p: string) => r.staff.some((s) => isWithin(p, s));
  return { staff: r.staff, coach: [], paths: r.paths.filter(inStaff) };
}

/** Whether one of the placements is on a team inside the caller's coach reach. */
export function coachesOneOf(reach: StaffReadScope, placements: readonly Placement[]): boolean {
  const teamPaths = reach.paths.filter((p) => !reach.staff.some((s) => isWithin(p, s)));
  return placements.some((pl) => teamPaths.some((p) => isWithin(pl.scopePath, p)));
}

/** The athletes a console list may show (inside withTenant), filtered by `where`. */
export async function visibleAthletes(
  em: EntityManager,
  a: Caller,
  reach: StaffReadScope,
  where: Record<string, unknown>,
): Promise<Athlete[]> {
  const staffPaths = reach.paths.filter((p) => reach.staff.some((s) => isWithin(p, s)));
  const teamPaths = reach.paths.filter((p) => !staffPaths.includes(p));
  const byId = new Map<string, Athlete>();
  if (staffPaths.length) {
    const rows = await em.find(
      AthleteRow,
      { ...where, ...scopeCondition(staffPaths) },
      { filters: { scope: false } },
    );
    for (const x of rows) if (can(a, "athletes.view", x.scopePath)) byId.set(x.id, x);
  }
  if (teamPaths.length) {
    const tenantUuid = fromPublicId("tenant", a.tenantID);
    const pred = scopePredicate(teamPaths, { placeholders: "knex" });
    const placed = await em.execute<{ athlete_id: string }[]>(
      `SELECT DISTINCT athlete_id FROM enrollments WHERE tenant_id = ?::uuid AND ended_on IS NULL AND ${pred.sql}`,
      [tenantUuid, ...pred.params],
    );
    const ids = placed.map((r) => toPublicId("athlete", r.athlete_id) as string);
    if (ids.length) {
      const rows = await em.find(
        AthleteRow,
        { ...where, id: { $in: ids as never[] } },
        { filters: { scope: false } },
      );
      for (const x of rows) byId.set(x.id, x);
    }
  }
  return [...byId.values()];
}

/** Staff with `permission` at the athlete's scope, or permission_denied. */
export function requireStaff(
  v: Viewer,
  athlete: Pick<Athlete, "scopePath">,
  permission: AcademorixPermission,
  what: string,
): void {
  if (!can(v.a, permission, athlete.scopePath))
    throw coded.permissionDenied("people_your_role_cannot", `your role can't ${what}`);
}

/**
 * A guardian acting on their own child (`guardianPermission` via own-children, when given),
 * or staff with `staffPermission`. Anyone else: permission_denied.
 */
export function guardianOrStaff(
  v: Viewer,
  athlete: Pick<Athlete, "id" | "scopePath">,
  staffPermission: AcademorixPermission,
  what: string,
): "guardian" | "staff" {
  if (v.childIds.has(athlete.id)) return "guardian";
  if (can(v.a, staffPermission, athlete.scopePath)) return "staff";
  throw coded.permissionDenied(
    "people_only_athlete_s_guardians",
    `only the athlete's guardians or staff can ${what}`,
  );
}
