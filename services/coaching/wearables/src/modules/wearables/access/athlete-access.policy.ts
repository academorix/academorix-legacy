// Academorix file contract:
// Purpose: Decides from AuthData and the placements read model who may see, connect or pay for an athlete's wearable data (coaches by team, guardians by child, athletes themselves).
// Boundary: what athlete-access.policy declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { AcademorixPermission } from "@academorix/iam";
import { coded } from "../../../../../../lib/errors";
import type { EntityManager } from "@mikro-orm/postgresql";

import { people } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { allowedOn, type Relations } from "../../../../../../lib/relations";
import { isTest } from "../services/footbar-config.service";
import { PlacementRow, type Placement } from "../../../../entities";

/*
 * Who may see / connect / pay for what. Everything is decided server-side from AuthData and
 * wearables' own placements read model (athlete → teams → scope paths):
 *
 *   wearables.view / wearables.epts.fetch   own-teams (coaches), or unconditional on the path
 *   wearables.connect                       own-children (guardians), or unconditional
 *   athletes see themselves                 self (wearables.view)
 *
 * The caller's relationships (children, own athlete record) come from people's
 * `relationships` feed, fetched only when an unconditional grant didn't already decide.
 */

export interface AthleteAccess {
  athleteId: string;
  placements: Placement[];
  /** Active placements' sport keys (checkCanConnect). */
  sports: string[];
  /** The path audits and the scope filter use: the first active placement's, else the tenant root. */
  scopePath: string | null;
  teamIds: string[];
}

export async function athleteAccess(em: EntityManager, athleteId: string): Promise<AthleteAccess> {
  const placements = await em.find(
    PlacementRow,
    { athleteId: athleteId as never },
    { filters: { scope: false }, orderBy: { updatedAt: "desc" } },
  );
  const active = placements.filter((p) => p.active);
  return {
    athleteId,
    placements,
    sports: [...new Set(active.map((p) => p.sportKey))],
    scopePath: active[0]?.scopePath ?? placements[0]?.scopePath ?? null,
    teamIds: active.map((p) => p.teamId),
  };
}

let relationsOverride: ((a: AuthData) => Relations) | null = null;
/** Tests only: answer the caller's relationships without calling people. */
export function setRelationsForTests(f: ((a: AuthData) => Relations) | null) {
  if (!isTest()) throw new Error("setRelationsForTests is for tests only");
  relationsOverride = f;
}

/** The caller's relationships from people (children, own athlete record); {} when unreachable. */
export async function relationsOf(a: AuthData): Promise<Relations> {
  if (relationsOverride) return relationsOverride(a);
  try {
    const r = await people.relationships();
    return { childIds: r.childIds, athleteId: r.athleteId };
  } catch {
    return {};
  }
}

/** The paths a permission is checked on: the active placements', else every placement's. */
function checkedPaths(access: AthleteAccess): string[] {
  const active = access.placements.filter((p) => p.active);
  return (active.length ? active : access.placements).map((p) => p.scopePath);
}

/**
 * Whether the caller holds `permission` on this athlete WITHOUT a relationship condition (owner,
 * admin, a manager's branch grant): false for a guardian's `own-children` or an athlete's `self`.
 */
export function heldUnconditionally(
  a: AuthData,
  permission: AcademorixPermission,
  access: AthleteAccess,
): boolean {
  return checkedPaths(access).some((p) => can(a, permission, p));
}

/** Whether the caller holds `permission` on this athlete (any of their placements). */
export async function allowedForAthlete(
  a: AuthData,
  permission: AcademorixPermission,
  access: AthleteAccess,
): Promise<boolean> {
  // No placement in this tenant ⇒ we don't know the athlete here (another tenant's, or none).
  if (!access.placements.length) return false;
  const paths = checkedPaths(access);
  // Unconditional on a covering path (owner, admin, a manager's branch grant).
  if (paths.some((p) => can(a, permission, p))) return true;
  const rel = await relationsOf(a);
  return paths.some((scopePath) =>
    allowedOn(
      a,
      permission,
      {
        type: "athlete",
        id: access.athleteId,
        scopePath,
        ownerIds: [...access.teamIds, access.athleteId],
      },
      rel,
    ),
  );
}

/** `allowedForAthlete`, or not_found (the caller may not even know the athlete exists). */
export async function requireForAthlete(
  a: AuthData,
  permission: AcademorixPermission,
  access: AthleteAccess,
): Promise<void> {
  if (await allowedForAthlete(a, permission, access)) return;
  if (await allowedForAthlete(a, "wearables.view", access))
    throw coded.permissionDenied(
      "wearables_missing_permission",
      `missing permission ${permission}`,
    );
  throw coded.notFound("wearables_athlete_not_found", "athlete not found");
}

/** Whether the caller may act on `permission` for a team's node (own-teams via the node grant). */
export function allowedForTeam(
  a: AuthData,
  permission: AcademorixPermission,
  team: { id: string; scopePath: string },
) {
  if (can(a, permission, team.scopePath)) return true;
  return allowedOn(a, permission, {
    type: "team",
    id: team.id,
    scopePath: team.scopePath,
    ownerIds: [team.id],
  });
}
