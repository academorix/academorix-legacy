import {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLANS,
  ANNUAL_MONTHS_CHARGED,
  isAcademyPlanId,
} from "@academorix/domain";

import type { OperatorRevenueSummaryWire, OperatorSubscriptionWire } from "./wire";

/*
 * The ops console's revenue tiles (ADR-0015, Subscriptions module), from the plan catalogue —
 * pure, so the numbers are tested without Stripe. Stripe stays the source of truth for invoices.
 */

const DAY_MS = 86_400_000;
/** Stripe statuses that are still being billed. */
const BILLED = new Set(["active", "past_due"]);
const PAST_DUE = new Set(["past_due", "unpaid"]);

/** Monthly recurring revenue of one subscription, in minor units (a yearly plan spread over 12). */
export function monthlyRevenueMinor(
  s: Pick<OperatorSubscriptionWire, "plan" | "interval" | "billingStatus">,
): number {
  if (!isAcademyPlanId(s.plan) || !BILLED.has(s.billingStatus ?? "")) return 0;
  const monthly = ACADEMY_PLANS[s.plan].monthlyPriceMinor;
  return s.interval === "year" ? Math.round((monthly * ANNUAL_MONTHS_CHARGED) / 12) : monthly;
}

export function revenueSummary(
  subs: readonly OperatorSubscriptionWire[],
  now: Date,
): OperatorRevenueSummaryWire {
  const soon = now.getTime() + 7 * DAY_MS;
  let mrrMinor = 0;
  const out = {
    trialing: 0,
    trialsEndingSoon: 0,
    paying: 0,
    readOnly: 0,
    pastDue: 0,
    cancelling: 0,
  };
  for (const s of subs) {
    mrrMinor += monthlyRevenueMinor(s);
    if (s.planStatus === "trialing") {
      out.trialing++;
      const end = s.trialEndsAt ? Date.parse(s.trialEndsAt) : NaN;
      if (end >= now.getTime() && end <= soon) out.trialsEndingSoon++;
    }
    if (s.planStatus === "read_only") out.readOnly++;
    if (BILLED.has(s.billingStatus ?? "")) out.paying++;
    if (PAST_DUE.has(s.billingStatus ?? "")) out.pastDue++;
    if (s.cancelAtPeriodEnd) out.cancelling++;
  }
  return {
    currency: ACADEMY_PLAN_CURRENCY,
    mrrMinor,
    arrMinor: mrrMinor * 12,
    customers: subs.length,
    ...out,
  };
}
