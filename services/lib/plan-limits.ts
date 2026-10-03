import {
  PLAN_LIMIT_FIELD,
  isAcademyPlanStatus,
  planLimitFailure,
  type PlanLimitKind,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";

/*
 * Plan limits (athletes, branches, staff logins) as the services enforce them. The rules and
 * numbers are @academorix/domain's (`ACADEMY_PLANS`); the academy's plan is tenancy's
 * (`tenancy.planOf`, tenant from AuthData). A refusal is `failed_precondition` with one field
 * error `{ field: "plan_limit", message: <kind> }`, which the apps turn into an upgrade prompt.
 * `plan === null` (an academy we provisioned, no plan record) never blocks. During the trial
 * (`status` trialing / read_only) the Pro allowance is a stop for athletes too.
 */

export function planLimitError(message: string, kind: PlanLimitKind): APIError {
  return APIError.failedPrecondition(message).withDetails({
    fields: [{ field: PLAN_LIMIT_FIELD, message: kind }],
  });
}

/** Throw the upgrade prompt when `used + adding` passes the plan's `kind` limit. */
export function assertPlanRoom(
  plan: string | null,
  kind: PlanLimitKind,
  used: number,
  adding = 1,
  status?: string | null,
): void {
  if (!plan) return;
  const why = planLimitFailure(
    plan,
    kind,
    used,
    adding,
    isAcademyPlanStatus(status) ? status : "active",
  );
  if (why) throw planLimitError(why, kind);
}
