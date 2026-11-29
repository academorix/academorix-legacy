import { describe, expect, it } from "vitest";

import {
  offerMonthlyMinor,
  recommendPlan,
  type RecommendationOffer,
} from "../plan-recommendations";

const monthly: RecommendationOffer = {
  kind: "plan",
  id: "plan_monthly",
  cadence: "monthly",
  priceMinor: 60_000,
  currency: "AED",
};
const termly: RecommendationOffer = {
  kind: "plan",
  id: "plan_term",
  cadence: "termly",
  priceMinor: 200_000,
  currency: "AED",
};
const pack10: RecommendationOffer = {
  kind: "pack",
  id: "prd_pack10",
  sessions: 10,
  priceMinor: 80_000,
  currency: "AED",
};

describe("offerMonthlyMinor", () => {
  it("spreads a plan over its period and prices a pack per session", () => {
    expect(offerMonthlyMinor(termly, 8)).toBe(50_000);
    expect(offerMonthlyMinor(pack10, 3)).toBe(24_000);
  });

  it("rejects a pack without sessions", () => {
    expect(() => offerMonthlyMinor({ ...pack10, sessions: 0 }, 3)).toThrow();
  });
});

describe("recommendPlan", () => {
  it("suggests a pack to a family paying monthly who comes rarely, with reasons", () => {
    const r = recommendPlan({
      attendedPerMonth: [3, 2, 3, 12],
      currentMonthlyMinor: 60_000,
      currency: "AED",
      offers: [monthly, termly, pack10],
    });
    expect(r).toMatchObject({
      offerId: "prd_pack10",
      kind: "pack",
      monthlyMinor: 24_000,
      savingMinor: 36_000,
    });
    expect(r!.reasons[0]).toEqual({ code: "typical_attendance", sessionsPerMonth: 3, months: 4 });
    expect(r!.reasons[2]).toMatchObject({ code: "saving", savingBps: 6000 });
  });

  it("suggests a plan to a frequent pay-as-you-go family", () => {
    const r = recommendPlan({
      attendedPerMonth: [12, 12, 12],
      currentMonthlyMinor: 120_000,
      currency: "AED",
      offers: [termly, pack10],
    });
    expect(r?.offerId).toBe("plan_term");
  });

  it("stays quiet without enough history, attendance or saving", () => {
    const base = { currentMonthlyMinor: 60_000, currency: "AED", offers: [monthly, pack10] };
    expect(recommendPlan({ ...base, attendedPerMonth: [3, 3] })).toBeNull();
    expect(recommendPlan({ ...base, attendedPerMonth: [0, 0, 0] })).toBeNull();
    expect(recommendPlan({ ...base, attendedPerMonth: [7, 7, 7] })).toBeNull(); // 56k vs 60k < 10 %
  });

  it("ignores offers in another currency", () => {
    const r = recommendPlan({
      attendedPerMonth: [2, 2, 2],
      currentMonthlyMinor: 60_000,
      currency: "AED",
      offers: [{ ...pack10, currency: "SAR" }],
    });
    expect(r).toBeNull();
  });
});
