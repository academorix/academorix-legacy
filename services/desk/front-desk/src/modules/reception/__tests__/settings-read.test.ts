import { TILL_REVIEW_THRESHOLD_MINOR } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { reviewThresholdOf } from "../listeners/settings-read.listener";

describe("frontDesk.till.varianceReviewMinor", () => {
  it("uses the academy's value", () => {
    expect(reviewThresholdOf(0)).toBe(0);
    expect(reviewThresholdOf(5_000)).toBe(5_000);
  });
  it("falls back to the default for anything that isn't a whole, non-negative amount", () => {
    for (const v of [null, undefined, -1, 1.5, "1000"])
      expect(reviewThresholdOf(v)).toBe(TILL_REVIEW_THRESHOLD_MINOR);
  });
});
