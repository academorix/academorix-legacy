import { scheduling } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { academyRootOf, can, requireOnNode } from "../../lib/authz";
import { coded } from "../../lib/errors";

/*
 * The live venue a plan changes. A venue is a scheduling resource of kind `venue` (ADR 0058); a plan names it by id,
 * and the id is accepted only when the caller can see that venue at its branch (`facilities.view` on its path).
 * Anything else is `not_found`, the same answer for a venue in another academy, so nothing leaks. Same read as
 * facilities' `resourcesOf`: one cheap call to scheduling's internal occupancy view, resources only.
 */

const MINUTE = 60_000;

/** The id and branch path of a venue the caller may see, or `not_found`. */
export async function venueOr404(
  a: AuthData,
  venueId: string,
): Promise<{ id: string; scopePath: string }> {
  const now = Date.now();
  const occ = await scheduling.occupancy({
    from: new Date(now).toISOString(),
    to: new Date(now + MINUTE).toISOString(),
  });
  const v = occ.resources.find((r) => r.id === venueId && r.kind === "venue");
  if (!v || !can(a, "facilities.view", v.scopePath))
    throw coded.notFound("planner_venue_not_found", "venue not found");
  return { id: v.id, scopePath: v.scopePath };
}

/**
 * A change to a stored plan (ACA-2649): `planning.plan` on the plan's own node, its venue's branch
 * (the academy root for a new venue, or a venue no longer listed), or `notFound()`: a grant on
 * one branch never archives another branch's plan.
 */
export async function assertPlansOn(
  a: AuthData,
  venueId: string | null,
  notFound: () => Error,
): Promise<void> {
  let node = academyRootOf(a);
  if (venueId) {
    const now = Date.now();
    const occ = await scheduling.occupancy({
      from: new Date(now).toISOString(),
      to: new Date(now + MINUTE).toISOString(),
    });
    const v = occ.resources.find((r) => r.id === venueId && r.kind === "venue");
    if (v) node = v.scopePath;
  }
  requireOnNode(a, "planning.plan", node, notFound);
}
