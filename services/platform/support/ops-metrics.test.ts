import { ACADEMY_PLANS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { monthlyRevenueMinor, revenueSummary } from "./ops-metrics";
import type { OperatorSubscriptionWire } from "./wire";

const now = new Date("2026-10-17T00:00:00Z");

function sub(over: Partial<OperatorSubscriptionWire>): OperatorSubscriptionWire {
  return {
    tenantId: "ten_1",
    name: "A",
    slug: "a",
    plan: "pro",
    planStatus: "active",
    trialEndsAt: null,
    interval: "month",
    billingStatus: "active",
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    lastPaymentFailedAt: null,
    ...over,
  };
}

describe("monthlyRevenueMinor", () => {
  it("counts a monthly plan at its price and a yearly plan at 10/12 of it", () => {
    const pro = ACADEMY_PLANS.pro.monthlyPriceMinor;
    expect(monthlyRevenueMinor(sub({}))).toBe(pro);
    expect(monthlyRevenueMinor(sub({ interval: "year" }))).toBe(Math.round((pro * 10) / 12));
  });

  it("counts nothing for a trial, a cancelled subscription or an unknown plan", () => {
    expect(monthlyRevenueMinor(sub({ billingStatus: null }))).toBe(0);
    expect(monthlyRevenueMinor(sub({ billingStatus: "canceled" }))).toBe(0);
    expect(monthlyRevenueMinor(sub({ plan: "gold" }))).toBe(0);
  });
});

describe("revenueSummary", () => {
  it("adds up MRR, ARR and the status counts", () => {
    const s = revenueSummary(
      [
        sub({}),
        sub({ billingStatus: "past_due", cancelAtPeriodEnd: true }),
        sub({ planStatus: "trialing", billingStatus: null, trialEndsAt: "2026-10-20T00:00:00Z" }),
        sub({ planStatus: "trialing", billingStatus: null, trialEndsAt: "2026-11-30T00:00:00Z" }),
        sub({ planStatus: "read_only", billingStatus: null }),
        sub({ planStatus: "read_only", billingStatus: "canceled" }),
      ],
      now,
    );
    const pro = ACADEMY_PLANS.pro.monthlyPriceMinor;
    expect(s.mrrMinor).toBe(pro * 2);
    expect(s.arrMinor).toBe(pro * 24);
    expect(s).toMatchObject({
      currency: "AED",
      customers: 6,
      paying: 2,
      pastDue: 1,
      cancelling: 1,
      trialing: 2,
      trialsEndingSoon: 1,
      readOnly: 2,
      churned: 1,
    });
  });
});
