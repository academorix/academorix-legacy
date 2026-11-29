import { describe, expect, it } from "vitest";

import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  managedMessageAllowance,
  planFeatureFailure,
  planHasFeature,
  plansWithFeature,
  storageAllowance,
  storageRefusalBytes,
} from "../academy-plans";

describe("plan entitlements (row 20.40)", () => {
  it("custom domains are included from Business (owner 15 Nov item 7: Starter and Pro buy the own-domain add-on); branding is on every plan", () => {
    expect(plansWithFeature("customDomains")).toEqual(["business", "enterprise"]);
    expect(plansWithFeature("academyBranding")).toEqual([...ACADEMY_PLAN_IDS]);
  });

  it("no plan record includes everything; an unknown id gets the trial's (Pro)", () => {
    expect(planHasFeature(null, "customDomains")).toBe(true);
    expect(planHasFeature("gold", "customDomains")).toBe(false);
    expect(planHasFeature("starter", "customDomains")).toBe(false);
    expect(planHasFeature("pro", "customDomains")).toBe(false);
    expect(planHasFeature("business", "customDomains")).toBe(true);
  });

  it("a refusal names the plan and the cheapest plan that includes the feature", () => {
    expect(planFeatureFailure("business", "customDomains")).toBeNull();
    expect(planFeatureFailure("starter", "customDomains")).toBe(
      "Custom domains aren't included in the Starter plan. Upgrade to Business to use this.",
    );
  });

  it("storage and managed messages follow the plan, falling back to the trial's", () => {
    expect(storageAllowance("starter")).toBe(20 * 1024 ** 3);
    expect(storageAllowance("enterprise")).toBe(500 * 1024 ** 3);
    expect(storageAllowance(null)).toBeNull();
    expect(storageAllowance("gold")).toBe(ACADEMY_PLANS.pro.storageBytes);
    expect(managedMessageAllowance("business")).toBe(
      ACADEMY_PLANS.business.managedMessagesPerMonth,
    );
    expect(managedMessageAllowance(null)).toBe(ACADEMY_PLANS.pro.managedMessagesPerMonth);
  });

  it("uploads are refused at the allowance on self-serve plans only; Enterprise never (D6)", () => {
    expect(storageRefusalBytes("starter")).toBe(20 * 1024 ** 3);
    expect(storageRefusalBytes("pro")).toBe(100 * 1024 ** 3);
    expect(storageRefusalBytes("business")).toBe(200 * 1024 ** 3);
    expect(storageRefusalBytes("enterprise")).toBeNull();
    expect(storageRefusalBytes(null)).toBeNull();
  });

  it("storage grows with the plan", () => {
    const sizes = ACADEMY_PLAN_IDS.map((id) => ACADEMY_PLANS[id].storageBytes ?? Infinity);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });
});
