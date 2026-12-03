import type { AcademorixPermission } from "@academorix/iam";

import { can } from "#lib/authz";
import { AthleteTeamRow } from "../../../database/entities/entities";
import { academyRootOf, type Caller, type Em } from "../../read_model/services/core.service";
import { staffReachFrom, type StaffTeams } from "./credential-reach.service";

/*
 * ACA-3192: whose staff records a caller reaches, by node, for every endpoint that answers a staff
 * member's credentials (the Staff credentials board and its writes, and the training hours board,
 * one credential's training and its writes, wave f7). One rule, decided here from the caller's
 * session grants and never by the client: `staffReachFrom` (root holders reach every staff member;
 * a branch or team grant only staff on teams under it; staff on no team are root holders' only).
 * RLS keeps every other academy's staff out first. A staff member outside the reach answers
 * not_found, as one in another academy does (no existence leak).
 */

/** The academy's team nodes as safety's read model has them: team id to scope path. */
export async function teamNodes(em: Em): Promise<Map<string, string>> {
  return new Map((await em.find(AthleteTeamRow, {})).map((r) => [r.teamId as string, r.teamPath]));
}

/** Whether a staff record is in the caller's reach under one of `perms` (by node, fails closed). */
export async function staffReach(
  em: Em,
  a: Caller,
  perms: readonly AcademorixPermission[],
  nodes?: ReadonlyMap<string, string>,
): Promise<(s: StaffTeams) => boolean> {
  return staffReachFrom(
    (p, path) => can(a, p, path),
    academyRootOf(a),
    perms,
    nodes ?? (await teamNodes(em)),
  );
}
