import { ADD_ONS, PLAN_FEATURE_FIELD, isAcademyPlanId, type AddOnId } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { warn as logWarn } from "encore.dev/log";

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

/**
 * The academy's add-ons as tenancy's list answers them (`tenancy.academyAddOnsInternal`: one entry
 * per catalogue add-on, `active` only while a stretch is running, `source` the word that started
 * it). Only these three fields are read; the rest of the wire is ignored.
 */
export interface HoldingsAnswer {
  addOns: readonly { id: string; active: boolean; source: string | null }[];
}

/** Which holding sources open an app through which seam (P21): a contract is a paid order form. */
const PURCHASE_SOURCES: readonly string[] = ["purchase", "contract"];
const TRIAL_SOURCES: readonly string[] = ["trial"];
const GRANT_SOURCES: readonly string[] = ["operator"];

/**
 * The three seams from one read of the academy's add-ons (P21, ADR 0047 section 5): a RUNNING add-on
 * started by a purchase or an order form opens `purchased`, a trial opens `trial`, an operator's grant
 * opens `operatorGrant`. The reader is passed in like `readPlan` (lib never calls `~encore/clients`):
 * the service writes `sourcesFromHoldings(() => tenancy.academyAddOnsInternal({ tenantId }))`. It is
 * read at most once per gate call, only when the plan did not already admit the app. A reader that
 * throws, or an answer that is not a list, closes every seam (never admits on a doubt) and is
 * logged without values. The gate's own order is unchanged: an app that is not launched or unknown
 * is refused before any seam is asked, so a holding cannot open it.
 */
export function sourcesFromHoldings(
  read: () => Promise<HoldingsAnswer>,
): Pick<AppSources, "purchased" | "trial" | "operatorGrant"> {
  let held: Promise<ReadonlyMap<string, string | null>> | null = null;
  const holdings = (): Promise<ReadonlyMap<string, string | null>> =>
    (held ??= read().then((a) => {
      if (!a || !Array.isArray(a.addOns)) throw new Error("not a list");
      return new Map(a.addOns.filter((x) => x.active === true).map((x) => [x.id, x.source]));
    }));
  const has = (sources: readonly string[]) => async (app: AddOnId) => {
    try {
      const source = (await holdings()).get(app);
      return source !== undefined && source !== null && sources.includes(source);
    } catch (e: unknown) {
      logWarn("app gate: the academy's add-ons could not be read; no seam opens the app", {
        app,
        error: e instanceof Error ? e.name : "unknown",
      });
      return false;
    }
  };
  return {
    purchased: has(PURCHASE_SOURCES),
    trial: has(TRIAL_SOURCES),
    operatorGrant: has(GRANT_SOURCES),
  };
}

export type AppGateAnswer =
  | { ok: true; via: "provisioned" | "plan" | "purchased" | "trial" | "operator_grant" }
  | { ok: false; reason: "unknown_app" | "not_included" | "not_launched" };

/** Pure: does this plan include the app? `null` (no plan record) never blocks, as plan limits. */
export function appIncludedInPlan(app: AddOnId, plan: string | null): AppGateAnswer {
  const def = ADD_ONS[app];
  if (!def) return { ok: false, reason: "unknown_app" };
  // An app that is not launched, or that must be named in a signed DPIA before it is sold (ADD_ONS launchState,
  // needsDpia: the catalogue decides, not this file), is refused to EVERY academy, whatever its plan says: a plan
  // that lists a feature does not launch it (a `soon` app included on Enterprise, live streaming with no signed DPIA).
  if (def.launchState !== "live" || def.needsDpia === true)
    return { ok: false, reason: "not_launched" };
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
  // The seams (purchase, trial, operator grant) only widen "not included"; an unknown or not launched app stays refused.
  if (byPlan.ok || byPlan.reason === "unknown_app" || byPlan.reason === "not_launched")
    return byPlan;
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
        : answer.reason === "not_launched"
          ? `${ADD_ONS[app].name} is not available yet`
          : `your plan does not include ${ADD_ONS[app].name}`,
    ).withDetails({ fields: [{ field: PLAN_FEATURE_FIELD, message: app }] }),
    "plan_feature_not_included",
  );
}
