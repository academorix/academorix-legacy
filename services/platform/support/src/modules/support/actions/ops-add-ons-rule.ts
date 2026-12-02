import {
  ADD_ONS,
  ADD_ON_IDS,
  ADD_ON_NOT_AVAILABLE_MESSAGE,
  addOnStartBlock,
  isAcademyPlanId,
  type AddOnEnvConfig,
  type AddOnId,
  type AddOnOnPlan,
} from "@academorix/domain";

/*
 * What Ops may do with an academy's add-ons (ACA-2501, the Ops half of the own domain's sell
 * path; ACA-750). Pure: the endpoints in ops-add-ons.ts read the academy's plan and its running
 * add-ons (tenancy) and ask this.
 *
 * - An operator GRANTS an add-on (source `operator`, a goodwill grant) or records one agreed in a
 *   signed order form (source `contract`). Only the add-ons in `OPS_GRANTABLE_ADD_ONS`: a grant is
 *   a row in the entitlement store and nothing else, so it fits only an add-on whose whole effect
 *   is that row (the own domain first, as the self-serve purchase did). Never while it already
 *   runs (a purchase, a trial or another grant: the running stretch keeps its own source and
 *   date), never when the academy's plan includes it, and never an add-on that may not be started
 *   in this environment (ACA-2971): Coming in the price book, or one the environment is not
 *   configured to run (Own WhatsApp number in production). That is the domain's one start rule
 *   (`addOnStartBlock`), the one tenancy's `startAddOn` re-checks; it is asked first, before the
 *   operator trail is written.
 * - An operator ENDS only what Ops gave: a running stretch whose source is `operator` or
 *   `contract`. A purchase is a Stripe subscription the academy cancels itself; ending its row
 *   from Ops would leave the charge running. A trial ends on its own date.
 */

/** The add-ons an operator may grant from Ops (the own domain first, ACA-2501). */
export const OPS_GRANTABLE_ADD_ONS: readonly AddOnId[] = ["own_domain"];

/** The sources an Ops grant may carry. */
export type OpsGrantSource = "operator" | "contract";
export const OPS_GRANT_SOURCES: readonly OpsGrantSource[] = ["operator", "contract"];

export const isOpsGrantSource = (v: unknown): v is OpsGrantSource =>
  v === "operator" || v === "contract";

export const isAddOnId = (v: unknown): v is AddOnId =>
  typeof v === "string" && ADD_ON_IDS.some((id) => id === v);

/** How an add-on stands on the academy's plan; null when the academy has no known plan. */
export type OnPlan = AddOnOnPlan["kind"];

export function onPlanOf(addOn: AddOnId, plan: string | null): OnPlan | null {
  if (!isAcademyPlanId(plan)) return null;
  return ADD_ONS[addOn].perPlan[plan].kind;
}

/** The running state of one add-on, as tenancy answers it (`AcademyAddOnWire`). */
export interface AddOnState {
  active: boolean;
  source: string | null;
  endsAt: string | null;
}

export type GrantRefusal = "not_available" | "not_offered" | "included" | "running";

/**
 * Why Ops may not grant `addOn` to this academy now, or null when it may.
 *
 * @param addOn - The price book id.
 * @param plan - The academy's plan id (null when none is known).
 * @param state - The add-on's running state as tenancy answers it (null when never held).
 * @param config - The configuration of the environment the server runs in (`envConfig()`).
 * @returns The refusal, or null when Ops may grant it.
 */
export function grantRefusal(
  addOn: AddOnId,
  plan: string | null,
  state: AddOnState | null,
  config: AddOnEnvConfig,
): GrantRefusal | null {
  if (addOnStartBlock({ addOn, holding: state?.active === true, config }) !== null)
    return "not_available";
  if (!OPS_GRANTABLE_ADD_ONS.includes(addOn)) return "not_offered";
  if (onPlanOf(addOn, plan) === "included") return "included";
  if (state?.active) return "running";
  return null;
}

export type EndRefusal = "not_running" | "not_ops_grant";

/** Why Ops may not end this add-on's running stretch, or null when it may. */
export function endRefusal(state: AddOnState | null): EndRefusal | null {
  if (!state?.active) return "not_running";
  if (!isOpsGrantSource(state.source)) return "not_ops_grant";
  return null;
}

/** The refusal in words (the operator reads it in the dialog as the server sends it). */
export const GRANT_REFUSAL_MESSAGE: Readonly<Record<GrantRefusal, string>> = {
  not_available: ADD_ON_NOT_AVAILABLE_MESSAGE,
  not_offered: "Ops can't grant this add-on: it is bought by the academy only",
  included: "the academy's plan already includes this add-on",
  running:
    "this add-on already runs for the academy; its running stretch keeps its own source and date",
};

export const END_REFUSAL_MESSAGE: Readonly<Record<EndRefusal, string>> = {
  not_running: "this add-on is not running for the academy",
  not_ops_grant:
    "only an add-on Ops granted can be ended here: a purchase is cancelled by the academy, a trial ends on its own date",
};

/** How far ahead an end may be set (tenancy refuses more than this too). */
export const MAX_END_AHEAD_DAYS = 366;

/**
 * The end an operator asked for: null = now; otherwise a time no more than `MAX_END_AHEAD_DAYS`
 * ahead and not in the past. Returns the ISO time to send, or "invalid".
 */
export function endAtOf(at: string | null | undefined, now: Date): string | null | "invalid" {
  if (at === null || at === undefined) return null;
  if (typeof at !== "string") return "invalid";
  const d = new Date(at);
  const ms = d.getTime();
  if (Number.isNaN(ms)) return "invalid";
  if (ms < now.getTime()) return "invalid";
  if (ms > now.getTime() + MAX_END_AHEAD_DAYS * 86_400_000) return "invalid";
  return d.toISOString();
}
