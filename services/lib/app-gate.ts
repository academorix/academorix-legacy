import { ADD_ONS, PLAN_FEATURE_FIELD, isAcademyPlanId, type AddOnId } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { withCode } from "./errors";

/*
 * The app gate of ADR 0053 (platform foundations F13): an action declared with `meta.app` runs
 * only for an academy that has that app. Today the answer comes from the plan alone (an add-on
 * the plan includes); the three other ways an academy gets an app are typed seams that answer
 * "no" until their source exists: a purchase, a trial, an operator grant.
 *
 * The plan is read by the caller and passed in, never imported here: Encore attributes a
 * `~encore/clients` call to the file that makes it, so the generated wrapper writes
 * `await assertApp("<app>", () => tenancy.academyPlan())` in the service's own api.ts. The
 * tenant is the session's (tenancy.academyPlan reads it from AuthData), never client input.
 *
 * A refusal is `failed_precondition` with the field error `{ field: "plan_feature", message:
 * "<app>" }` and the stable code `plan_feature_not_included`, which the apps already turn into
 * the upgrade prompt (lib/plan-limits.ts uses the same shape).
 */

/** The academy's plan as `tenancy.academyPlan` answers it; `plan: null` = provisioned by sales. */
export interface PlanAnswer {
  plan: string | null;
}

/** How else an academy may hold an app. Each answers false until its source is built. */
export interface AppSources {
  purchased?: (app: AddOnId) => Promise<boolean>;
  trial?: (app: AddOnId) => Promise<boolean>;
  operatorGrant?: (app: AddOnId) => Promise<boolean>;
}

export type AppGateAnswer =
  | { ok: true; via: "provisioned" | "plan" | "purchased" | "trial" | "operator_grant" }
  | { ok: false; reason: "unknown_app" | "not_included" };

/** Pure: does this plan include the app? `null` (no plan record) never blocks, as plan limits. */
export function appIncludedInPlan(app: AddOnId, plan: string | null): AppGateAnswer {
  const def = ADD_ONS[app];
  if (!def) return { ok: false, reason: "unknown_app" };
  if (plan === null) return { ok: true, via: "provisioned" };
  if (!isAcademyPlanId(plan)) return { ok: false, reason: "not_included" };
  return def.perPlan[plan].kind === "included"
    ? { ok: true, via: "plan" }
    : { ok: false, reason: "not_included" };
}

/** The whole answer: the plan first, then each seam in a fixed order. */
export async function appGate(
  app: AddOnId,
  readPlan: () => Promise<PlanAnswer>,
  sources: AppSources = {},
): Promise<AppGateAnswer> {
  const byPlan = appIncludedInPlan(app, (await readPlan()).plan);
  if (byPlan.ok || byPlan.reason === "unknown_app") return byPlan;
  if (await sources.purchased?.(app)) return { ok: true, via: "purchased" };
  if (await sources.trial?.(app)) return { ok: true, via: "trial" };
  if (await sources.operatorGrant?.(app)) return { ok: true, via: "operator_grant" };
  return byPlan;
}

/** Throw the upgrade prompt unless the academy has the app. */
export async function assertApp(
  app: AddOnId,
  readPlan: () => Promise<PlanAnswer>,
  sources: AppSources = {},
): Promise<void> {
  const answer = await appGate(app, readPlan, sources);
  if (answer.ok) return;
  throw withCode(
    APIError.failedPrecondition(
      answer.reason === "unknown_app"
        ? `unknown app "${app}"`
        : `your plan does not include ${ADD_ONS[app].name}`,
    ).withDetails({ fields: [{ field: PLAN_FEATURE_FIELD, message: app }] }),
    "plan_feature_not_included",
  );
}
