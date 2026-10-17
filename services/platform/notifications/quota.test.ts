import { describe, expect, it } from "vitest";
import { MANAGED_MONTHLY_LIMITS, overQuota } from "./quota";

describe("managed quota", () => {
  it("blocks at the limit, not before", () => {
    expect(overQuota(MANAGED_MONTHLY_LIMITS.sms - 1, "sms")).toBe(false);
    expect(overQuota(MANAGED_MONTHLY_LIMITS.sms, "sms")).toBe(true);
  });
});
