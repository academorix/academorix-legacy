import type { AuthData } from "../../../../../../lib/auth-data";
import { can, tenantCaller } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";

/*
 * Who may plan, decided on the server only, in one function (`canPlan`). The client hides what a person cannot do and
 * relies on this answer (AGENTS rule 5); nothing here is recomputed in a screen.
 *
 *   planning.plan   owners and admins ("*"): create, change and archive plans
 *   planning.view   a branch manager (and anyone a custom role is given it): read plans, change nothing
 *
 * A platform operator plans for an academy only inside an Impersonation Session (spec 046): the session's AuthData is the
 * member being acted for, so the operator can do what that member can (an owner or an admin plans, a branch manager only
 * reads). Outside a session `impersonationGuard` answers `not_found` before any handler runs. The write's audit record
 * names both: the operator as the actor and the member as "on behalf of" (lib/audit.ts `actorOf`).
 * Everyone else gets `not_found`: no plan, and no sign a plan exists (the `can-plan` probe itself answers false, false).
 */

export interface PlannerAccess {
  /** Create, change and archive plans. Implies `canView`. */
  canPlan: boolean;
  /** Read plans and their options. */
  canView: boolean;
}

/** What the caller may do with plans, from their grants. Nothing is read from a request. */
export function canPlan(a: AuthData): PlannerAccess {
  // An Oversight official is never in an academy (lib/principal-guard.ts refuses it first); belt and braces.
  if (a.principal === "authority") return { canPlan: false, canView: false };
  const plan = can(a, "planning.plan", null);
  return { canPlan: plan, canView: plan || can(a, "planning.view", null) };
}

/** The caller, who may at least read plans; anyone else gets `not_found` (no existence leak). */
export function viewer(): AuthData & { tenantID: string } {
  const a = tenantCaller();
  if (!canPlan(a).canView) throw coded.notFound("planner_plan_not_found", "plan not found");
  return a;
}

/** The caller, who may plan. A reader gets `permission_denied`; anyone who cannot even read gets `not_found`. */
export function planner(): AuthData & { tenantID: string } {
  const a = viewer();
  if (!canPlan(a).canPlan)
    throw coded.permissionDenied("planner_missing_permission", "missing permission planning.plan");
  return a;
}
