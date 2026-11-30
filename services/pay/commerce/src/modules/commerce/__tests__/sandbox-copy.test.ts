import { describe, expect, it } from "vitest";

import { eligibilityForLive } from "../actions/sandbox-copy.action";

/*
 * Sandbox → live catalogue copy (row 20.28): what a copied price version keeps. The sandbox's
 * own programmes, venues and coaches mean nothing on live, so they are stripped; age, weekday
 * and kind terms stay.
 */
describe("eligibilityForLive", () => {
  it("drops the sandbox's own tree and keeps the plain terms", () => {
    expect(
      eligibilityForLive({
        kinds: ["training"],
        scopePaths: ["sbx.u10"],
        minAge: 6,
        maxAge: 10,
        resourceIds: ["res_1"],
        coachIds: ["stf_1"],
        weekdays: [1, 3],
      }),
    ).toEqual({ kinds: ["training"], minAge: 6, maxAge: 10, weekdays: [1, 3] });
  });

  it("an empty or missing eligibility stays any", () => {
    expect(eligibilityForLive(null)).toEqual({});
    expect(eligibilityForLive({})).toEqual({});
  });
});
