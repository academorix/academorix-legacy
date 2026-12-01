import {
  ADD_ONS,
  isAcademyPlanId,
  type AcademyPlanId,
  type AddOnEnvConfig,
  type AddOnId,
  type AddOnStoreStatus,
} from "@academorix/domain";

import { selfServeStartRefusal } from "../../tenancy/actions/add-on-sale-rule";
import type { PlanAppKind } from "../../tenancy/functions/plan-app-table-rule.function";

/*
 * An academy's own trial of an add-on (P21, ACA-764), the pure rules. The academy owner (whoever
 * holds `settings.billing.manage`) may try an add-on its plan SELLS, once, for the platform's trial
 * days; after that it is bought. An add-on the plan already includes needs no trial, one not on sale
 * on the plan or only by contract is arranged with sales, an app the catalogue has not launched
 * (or that needs a signed DPIA) cannot be opened at all (the app gate refuses it anyway), and one
 * the environment is not configured to run (Own WhatsApp number in production, ACA-2971) is not
 * available there: the domain's one start rule (`addOnStartBlock`) decides both. Nor is one the
 * Apps store shows Coming here (its Ops chip, or its pilot switch off): a trial is the academy's own
 * start (`selfServeStartRefusal`, add-on-sale-rule.ts; ACA-2971 s2).
 */

/** The code's trial length: the seed and fallback of the platform setting `billing.addOns.trialDays`. */
export const ADD_ON_TRIAL_DAYS_DEFAULT = 14;
export const ADD_ON_TRIAL_DAYS_MAX = 30;

/**
 * The trial-days read: the module prefix it passes (`tenantValuesInternal` takes one segment only,
 * platform/settings/src/modules/settings/functions/module-prefix.function.ts) and the key it picks from that module's entries.
 */
export const ADD_ON_TRIAL_SETTINGS_PREFIX = "billing.";
export const ADD_ON_TRIAL_DAYS_KEY = "billing.addOns.trialDays";

export type TrialRefusal =
  | "not_launched"
  | "not_available"
  | "included"
  | "not_sold"
  | "no_plan"
  | "already_running"
  | "already_tried";

/** The trial days from the effective value, the default on anything unusable. */
export const trialDaysOf = (v: unknown): number =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ADD_ON_TRIAL_DAYS_MAX
    ? (v as number)
    : ADD_ON_TRIAL_DAYS_DEFAULT;

/** What is wrong with a stored trial length, or null (the setting's own validator). */
export const trialDaysError = (v: unknown): string | null =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ADD_ON_TRIAL_DAYS_MAX
    ? null
    : `Choose 1 to ${ADD_ON_TRIAL_DAYS_MAX} days`;

/**
 * Why this academy may not start a trial of `app` now, or null. `plan` is its plan id (null = no
 * plan record, provisioned by sales: no self-serve trial, sales gives the app). `kindOn` is the
 * plan-to-app table in force (plan-app-table-rule.ts, PL-5c); without it the code's table decides.
 * `config` is the configuration of the environment the server runs in (`envConfig()`): a trial is
 * a start, so it asks the one start rule first (ACA-2971). `storeStatus` is the Apps store's status
 * of the add-on here (`storeStatusHere`; null when the store does not list it): a trial is the
 * academy's own start, so what the store shows Coming here (its Ops chip, or its pilot switch off,
 * as Payroll and WPS, the Branded store app and Wearables in production) is not tried either
 * (`selfServeStartRefusal`, ACA-2971 s2).
 */
export function trialRefusal(input: {
  app: AddOnId;
  plan: string | null;
  running: boolean;
  everTried: boolean;
  kindOn?: (app: AddOnId, plan: AcademyPlanId) => PlanAppKind;
  config: AddOnEnvConfig;
  storeStatus: AddOnStoreStatus | null;
}): TrialRefusal | null {
  const def = ADD_ONS[input.app];
  const refusal = selfServeStartRefusal({
    addOn: input.app,
    holding: false,
    config: input.config,
    storeStatus: input.storeStatus,
  });
  if (
    refusal === "tenancy_add_on_not_launched" ||
    def.launchState !== "live" ||
    def.needsDpia === true
  )
    return "not_launched";
  if (refusal === "tenancy_add_on_not_available") return "not_available";
  if (input.plan === null || !isAcademyPlanId(input.plan)) return "no_plan";
  const kind = input.kindOn?.(input.app, input.plan) ?? def.perPlan[input.plan].kind;
  if (kind === "included") return "included";
  if (kind !== "price") return "not_sold";
  if (input.running) return "already_running";
  if (input.everTried) return "already_tried";
  return null;
}
