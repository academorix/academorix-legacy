import { describe, expect, it } from "vitest";

import { assertPlanFeature, assertStorageRoom } from "../plan-limits";

const GB = 1024 ** 3;
const refusal = (fn: () => void) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e as { code?: string; details?: { fields?: unknown[] } };
  }
};

describe("plan entitlements (row 20.40)", () => {
  it("a feature outside the plan is failed_precondition with the plan_feature field", () => {
    const e = refusal(() => assertPlanFeature("starter", "customDomains"));
    expect(e?.code).toBe("failed_precondition");
    expect(e?.details?.fields).toEqual([
      { field: "plan_feature", message: "customDomains" },
      { field: "code", message: "plan_feature_not_included" },
    ]);
    expect(refusal(() => assertPlanFeature("business", "customDomains"))).toBeNull();
    expect(refusal(() => assertPlanFeature(null, "customDomains"))).toBeNull();
  });

  it("storage refuses only past the allowance; null is unlimited", () => {
    expect(refusal(() => assertStorageRoom(10 * GB, 10 * GB - 5, 5))).toBeNull();
    const e = refusal(() => assertStorageRoom(10 * GB, 10 * GB - 5, 6));
    expect(e?.code).toBe("failed_precondition");
    expect(e?.details?.fields).toEqual([
      { field: "plan_limit", message: "storage" },
      { field: "code", message: "plan_storage_limit_reached" },
    ]);
    expect(refusal(() => assertStorageRoom(null, 10 ** 15, 1))).toBeNull();
  });
});
