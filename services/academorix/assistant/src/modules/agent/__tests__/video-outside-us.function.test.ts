import { DATA_REGION_IDS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  VIDEO_AI_HOME_REGION,
  videoAiRegionKind,
  videoAiRegionVerdict,
} from "../functions/video-outside-us.function";

/*
 * The region rule for match video AI (ACA-1422): a US academy needs nothing more, a registry
 * region needs the academy's `ai.video.ask.outsideUs`, an unknown region is always refused.
 */

describe("videoAiRegionVerdict", () => {
  it.each([
    ["us", false, true, "home"],
    ["us", true, true, "home"],
    ["uae", false, false, "setting_off"],
    ["uae", true, true, "setting_on"],
    ["ksa", true, true, "setting_on"],
    ["bhr", false, false, "setting_off"],
    ["unknown", true, false, "unknown_region"],
    ["", true, false, "unknown_region"],
    [null, true, false, "unknown_region"],
    [undefined, true, false, "unknown_region"],
    ["UAE", true, false, "unknown_region"],
  ] as const)("%s with the setting %s: allowed %s (%s)", (region, on, allowed, reason) => {
    expect(videoAiRegionVerdict(region, on)).toEqual({ allowed, reason });
  });

  it("every registry region needs the setting; the home region is not in the registry", () => {
    for (const id of DATA_REGION_IDS) {
      expect(videoAiRegionKind(id)).toBe("registry");
      expect(videoAiRegionVerdict(id, false).allowed).toBe(false);
    }
    expect((DATA_REGION_IDS as readonly string[]).includes(VIDEO_AI_HOME_REGION)).toBe(false);
  });
});
