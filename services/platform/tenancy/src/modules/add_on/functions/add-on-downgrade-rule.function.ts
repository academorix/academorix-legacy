import { ADD_ONS, type AcademyPlanId, type AddOnId } from "@academorix/domain";

import type { AddOnSource } from "../../add/actions/add-ons.action";
import type { PlanAppKind } from "../../tenancy/functions/plan-app-table-rule.function";

/*
 * What a plan change does to the add-ons an academy holds (P21, ACA-764, the downgrade rule; the
 * pure part). Read from the catalogue's `perPlan` and `onDowngrade` (apps/academorix/docs/src/internal/standards/addons.md rule 9:
 * a downgrade never takes anything away at once).
 *
 * - An operator's grant or an Enterprise contract is not the plan's: a plan change leaves it alone.
 * - An add-on the new plan includes or sells keeps running (billing charges it on the new plan, or
 *   not at all when it is included).
 * - An add-on the new plan does not sell (or sells only by contract) ends: at the end of the paid
 *   period (`end_at_period_end`, and `convert_to_paid`, which has nothing to convert to), or at the
 *   end of the add-on's own year (`run_to_term_end`, the yearly-billed ones). A trial of it ends with
 *   the period too, or at its own end when that comes first.
 * - An end already scheduled sooner stays; nothing is set more than a year ahead (the store's cap).
 */

const YEAR_CAP_MS = 365 * 24 * 60 * 60 * 1000;

export interface HeldAddOn {
  id: AddOnId;
  source: AddOnSource;
  /** Start of the running stretch. */
  since: Date;
  /** An end already scheduled, or null. */
  endsAt: Date | null;
}

export interface AddOnEnd {
  id: AddOnId;
  at: Date;
  why: "not_on_plan_period_end" | "not_on_plan_term_end";
}

/** The first anniversary of `since` that is after `now` (the end of the add-on's current year). */
export function termEnd(since: Date, now: Date): Date {
  const end = new Date(since.getTime());
  let years = 1;
  while (true) {
    end.setTime(since.getTime());
    end.setUTCFullYear(since.getUTCFullYear() + years);
    if (end.getTime() > now.getTime()) return end;
    years += 1;
  }
}

/**
 * The add-ons to end when the academy moves to `plan`, with when. `periodEnd` is the end of the
 * period the academy has paid for (null = none known: the end is now). `kindOn` is the plan-to-app
 * table in force (plan-app-table-rule.ts, PL-5c); without it the code's table decides.
 */
export function addOnEndsOnPlanChange(input: {
  plan: AcademyPlanId;
  held: readonly HeldAddOn[];
  now: Date;
  periodEnd: Date | null;
  kindOn?: (app: AddOnId, plan: AcademyPlanId) => PlanAppKind;
}): AddOnEnd[] {
  const { plan, now } = input;
  const cap = now.getTime() + YEAR_CAP_MS;
  const periodEnd =
    input.periodEnd && input.periodEnd.getTime() > now.getTime() ? input.periodEnd : now;
  const out: AddOnEnd[] = [];
  for (const h of input.held) {
    if (h.source === "operator" || h.source === "contract") continue;
    const def = ADD_ONS[h.id];
    if (!def) continue;
    const kind = input.kindOn?.(h.id, plan) ?? def.perPlan[plan].kind;
    if (kind === "included" || kind === "price") continue;
    const term = h.source === "purchase" && def.onDowngrade === "run_to_term_end";
    let at = term ? termEnd(h.since, now) : periodEnd;
    if (at.getTime() > cap) at = new Date(cap);
    if (at.getTime() < h.since.getTime()) at = h.since;
    if (h.endsAt && h.endsAt.getTime() <= at.getTime()) continue;
    out.push({ id: h.id, at, why: term ? "not_on_plan_term_end" : "not_on_plan_period_end" });
  }
  return out;
}
