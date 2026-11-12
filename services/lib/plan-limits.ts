import {
  PLAN_FEATURE_FIELD,
  PLAN_LIMIT_FIELD,
  isAcademyPlanStatus,
  planFeatureFailure,
  planLimitFailure,
  type PlanFeatureKey,
  type PlanLimitKind,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { withCode } from "./errors";

/*
 * Plan limits (athletes, branches, staff logins) as the services enforce them. The rules and
 * numbers are @academorix/domain's (`ACADEMY_PLANS`); the academy's plan is tenancy's
 * (`tenancy.planOf`, tenant from AuthData). A refusal is `failed_precondition` with one field
 * error `{ field: "plan_limit", message: <kind> }`, which the apps turn into an upgrade prompt,
 * plus the stable code (`plan_limit_reached`, `plan_storage_limit_reached`,
 * `plan_feature_not_included`; backlog K1).
 * `plan === null` (an academy we provisioned, no plan record) never blocks. During the trial
 * (`status` trialing / read_only) the Pro allowance is a stop for athletes too.
 */

export function planLimitError(message: string, kind: PlanLimitKind): APIError {
  return withCode(
    APIError.failedPrecondition(message).withDetails({
      fields: [{ field: PLAN_LIMIT_FIELD, message: kind }],
    }),
    "plan_limit_reached",
  );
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

/**
 * Throw the upgrade prompt when the plan does not include `feature` (row 20.40): one field error
 * `{ field: "plan_feature", message: <feature> }`. `plan === null` (no plan record) never blocks.
 */
export function assertPlanFeature(plan: string | null, feature: PlanFeatureKey): void {
  const why = planFeatureFailure(plan, feature);
  if (why)
    throw withCode(
      APIError.failedPrecondition(why).withDetails({
        fields: [{ field: PLAN_FEATURE_FIELD, message: feature }],
      }),
      "plan_feature_not_included",
    );
}

/**
 * Throw the upgrade prompt when `used + adding` bytes pass the plan's storage (field error
 * `{ field: "plan_limit", message: "storage" }`). `allowance === null` = unlimited.
 */
export function assertStorageRoom(allowance: number | null, used: number, adding: number): void {
  if (allowance === null || used + adding <= allowance) return;
  const gb = Math.round(allowance / 1024 ** 3);
  throw withCode(
    APIError.failedPrecondition(
      `This academy's plan includes ${gb} GB of files. Upgrade or remove files to add more.`,
    ).withDetails({ fields: [{ field: PLAN_LIMIT_FIELD, message: "storage" }] }),
    "plan_storage_limit_reached",
  );
}
