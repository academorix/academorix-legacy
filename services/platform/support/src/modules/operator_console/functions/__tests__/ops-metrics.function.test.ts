import { ACADEMY_PLANS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { growthSeries, monthlyRevenueMinor, revenueSummary } from "../ops-metrics.function";
import type { OperatorSubscriptionWire } from "../../../support/functions/wire.function";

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

describe("growthSeries", () => {
  const at = new Date("2026-11-11T00:00:00Z");
  it("counts sign-ups and billed academies per UTC month with running totals", () => {
    const g = growthSeries(
      [
        { createdAt: "2025-01-05T00:00:00Z" },
        { createdAt: "2025-12-31T23:59:59Z" },
        { createdAt: "2026-01-01T00:00:00Z" },
        { createdAt: "2026-11-02T00:00:00Z" },
        { createdAt: "2026-11-09T00:00:00Z" },
        { createdAt: "not a date" },
      ],
      [
        { billingStatus: "active", billingStartedAt: "2026-11-03T00:00:00Z" },
        { billingStatus: "past_due", billingStartedAt: "2025-06-01T00:00:00Z" },
        { billingStatus: "canceled", billingStartedAt: "2026-11-03T00:00:00Z" },
        { billingStatus: null, billingStartedAt: "2026-11-03T00:00:00Z" },
      ],
      at,
    );
    expect(g.months).toHaveLength(12);
    expect(g.months[0]!.month).toBe("2025-12");
    expect(g.months[11]!.month).toBe("2026-11");
    expect(g.earlierSignups).toBe(1);
    expect(g.months[0]).toMatchObject({ signups: 1, academies: 2, billedTotal: 1 });
    expect(g.months[1]).toMatchObject({ month: "2026-01", signups: 1, academies: 3 });
    expect(g.months[11]).toMatchObject({
      signups: 2,
      academies: 5,
      billingStarted: 1,
      billedTotal: 2,
    });
  });
});
