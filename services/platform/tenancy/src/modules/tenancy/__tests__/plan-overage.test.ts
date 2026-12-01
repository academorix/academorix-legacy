import { PLAN_CATALOGUE, athleteTolerance } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { planOverage } from "../actions/plan-overage";

const within = (plan: "starter" | "pro" | "business") => ({
  branches: PLAN_CATALOGUE[plan].capacity.branches ?? 1,
  staffLogins: 1,
});

describe("planOverage (R1-73, ACA-840)", () => {
  it("shows nothing without an active self-serve plan or a catalogue currency", () => {
    const counts = { athletes: 10, ...within("starter") };
    expect(planOverage(null, "active", counts, "AED")).toBeNull();
    expect(planOverage("starter", "trialing", counts, "AED")).toBeNull();
    expect(planOverage("starter", "read_only", counts, "AED")).toBeNull();
    expect(planOverage("enterprise", "active", counts, "AED")).toBeNull();
    expect(planOverage("starter", "active", counts, "EGP")).toBeNull();
    expect(planOverage("mystery", "active", counts, "AED")).toBeNull();
  });

  it("bills nothing up to the tolerance and says the athlete price", () => {
    const free = athleteTolerance("starter");
    const v = planOverage("starter", "active", { athletes: free, ...within("starter") }, "AED");
    expect(v).toEqual({
      currency: "AED",
      athletes: {
        included: PLAN_CATALOGUE.starter.capacity.athletes,
        free,
        perExtraMinor: PLAN_CATALOGUE.starter.athleteOverage.AED,
        extra: 0,
      },
      lines: [],
      totalMinor: 0,
    });
  });

  it("bills each athlete past the tolerance at the plan's price, in the academy's currency", () => {
    const free = athleteTolerance("pro");
    const v = planOverage("pro", "active", { athletes: free + 8, ...within("pro") }, "SAR");
    const each = PLAN_CATALOGUE.pro.athleteOverage.SAR;
    expect(v?.athletes.extra).toBe(8);
    expect(v?.lines).toEqual([{ key: "athletes", units: 8, amountMinor: 8 * each }]);
    expect(v?.totalMinor).toBe(8 * each);
    expect(Number.isInteger(v?.totalMinor)).toBe(true);
  });

  it("leaves the athlete line out when athletes could not be counted", () => {
    const v = planOverage("pro", "active", { athletes: null, ...within("pro") }, "AED");
    expect(v?.athletes.extra).toBeNull();
    expect(v?.lines).toEqual([]);
  });

  it("never bills Starter above what Pro would charge (best-price adjustment)", () => {
    const athletes = PLAN_CATALOGUE.pro.capacity.athletes;
    const v = planOverage("starter", "active", { athletes, ...within("starter") }, "AED");
    const adjustment = v?.lines.find((l) => l.key === "best_price_adjustment");
    expect(adjustment?.amountMinor).toBeLessThan(0);
    expect(v?.totalMinor).toBe(PLAN_CATALOGUE.pro.monthly.AED - PLAN_CATALOGUE.starter.monthly.AED);
  });
});
