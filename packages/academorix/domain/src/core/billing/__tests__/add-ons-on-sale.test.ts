import { describe, expect, it } from "vitest";

import { ACADEMY_PLAN_IDS } from "../academy-plans";
import { addOnMonthlyMinor } from "../../addons/add-on-stacking";
import {
  PRODUCTION_ADD_ON_CONFIG,
  PROVIDER_ENVS,
  addOnAvailability,
  addOnEnvConfig,
  addOnStartBlock,
} from "../../site/add-on-availability";
import { SHOWCASE_VIDEO_AVAILABLE, addOnComingFeatures } from "../add-on-features";
import { ADD_ONS, ADD_ON_IDS } from "../pricing-catalogue";

/*
 * ACA-3030 (owner decision 2 Dec 2026, FIG-88): Shop, Showcase and Workforce (`operations`) are on
 * sale at the owner-approved amounts (integer minor units). Each is Live, the start rule every entry
 * point asks (`addOnStartBlock`: purchase, trial, install, checkout's stacking quote, Ops grant) lets
 * an academy start it in every environment, and the price it is started at is the approved one.
 * Showcase sells with still pictures: its video feature reads "video coming" until ACA-3162 wires the
 * renderer.
 */

/** The approved monthly amounts per plan (AED / SAR / USD minor units); null = not sold there. */
const APPROVED = {
  shop: { from: "starter", AED: 9_900, SAR: 9_900, USD: 2_800 },
  showcase: { from: "starter", AED: 7_900, SAR: 7_900, USD: 2_300 },
  operations: { from: "pro", AED: 14_900, SAR: 14_900, USD: 4_200 },
} as const;

const ON_SALE = ["shop", "showcase", "operations"] as const;

describe("ACA-3030: Shop, Showcase and Workforce are on sale", () => {
  it("each is Live in the price book (available, not Coming)", () => {
    for (const id of ON_SALE) {
      expect(ADD_ONS[id].launchState).toBe("live");
      expect(addOnAvailability(id)).toBe("available");
    }
  });

  it("each can be started by an academy that does not hold it, in every environment", () => {
    for (const id of ON_SALE) {
      expect(addOnStartBlock({ addOn: id, holding: false, config: PRODUCTION_ADD_ON_CONFIG })).toBe(
        null,
      );
      for (const env of PROVIDER_ENVS)
        expect(
          addOnStartBlock({ addOn: id, holding: false, config: addOnEnvConfig(env) }),
        ).toBeNull();
    }
  });

  it("each is started at the owner-approved price, from its minimum plan up", () => {
    for (const id of ON_SALE) {
      const want = APPROVED[id];
      const from = ACADEMY_PLAN_IDS.indexOf(want.from);
      expect(ADD_ONS[id].minimumPlan).toBe(want.from);
      for (const [i, plan] of ACADEMY_PLAN_IDS.entries())
        for (const currency of ["AED", "SAR", "USD"] as const)
          expect(addOnMonthlyMinor(id, plan, currency), `${id} ${plan} ${currency}`).toBe(
            i < from ? null : want[currency],
          );
    }
  });

  it("video analysis stays Coming and is refused a start (credit packs only)", () => {
    expect(addOnAvailability("video_analysis")).toBe("coming");
    expect(
      addOnStartBlock({
        addOn: "video_analysis",
        holding: false,
        config: PRODUCTION_ADD_ON_CONFIG,
      }),
    ).toBe("coming");
  });
});

describe("ACA-3030 / ACA-3162: Showcase's video feature reads 'video coming' while stills-only", () => {
  it("video is not available yet (TODO(ACA-3162): the stills-only switch replaces the constant)", () => {
    expect(SHOWCASE_VIDEO_AVAILABLE).toBe(false);
  });

  it("Showcase lists video as Coming while video is not available", () => {
    expect(addOnComingFeatures("showcase")).toEqual(["video"]);
    expect(addOnComingFeatures("showcase", false)).toEqual(["video"]);
  });

  it("the line goes away once video is available", () => {
    expect(addOnComingFeatures("showcase", true)).toEqual([]);
  });

  it("no other add-on carries a Coming feature", () => {
    for (const id of ADD_ON_IDS.filter((x) => x !== "showcase")) {
      expect(addOnComingFeatures(id, false), id).toEqual([]);
      expect(addOnComingFeatures(id, true), id).toEqual([]);
    }
  });
});
