import { describe, expect, it } from "vitest";

import { eligibilityPills } from "../labels";

describe("eligibilityPills (spec 051 D9)", () => {
  it("shows eligibility alone when nothing needs doing", () => {
    expect(eligibilityPills("eligible").map((p) => p.labelKey)).toEqual([
      "status.eligibility.eligible",
    ]);
  });

  it("splits action needed into partial eligibility + action required", () => {
    expect(eligibilityPills("action_needed").map((p) => p.labelKey)).toEqual([
      "status.eligibility.partial",
      "status.attention.action_required",
    ]);
  });

  it("splits ineligible into not eligible + blocked", () => {
    expect(eligibilityPills("ineligible").map((p) => p.tone)).toEqual(["danger", "danger"]);
  });
});
