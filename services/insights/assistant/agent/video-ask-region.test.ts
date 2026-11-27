import { FLAG_CATALOGUE, defaultFlags } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { allowedVideoAskRegions, videoAskRegionAllowed } from "./video-ask-region";

/*
 * "Ask about this match": the region rule (ACA-1399), pure. The seed keeps today's behaviour (US
 * academies only); a UAE academy asks only once the operator setting names "uae"; an unknown region
 * is always refused.
 */

const seed = allowedVideoAskRegions(
  String(defaultFlags("production")["ai.video.ask.allowedRegions"]),
);

describe("ai.video.ask.allowedRegions (ACA-1399)", () => {
  it("is seeded to ['us'] in every environment, global only, and ai.video.ask stays off in production", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(
        allowedVideoAskRegions(String(defaultFlags(env)["ai.video.ask.allowedRegions"])),
      ).toEqual(["us"]);
    const def = FLAG_CATALOGUE["ai.video.ask.allowedRegions"];
    expect(def.tenantOverridable).toBe(false);
    expect(def.userOverridable).toBe(false);
    expect(defaultFlags("production")["ai.video.ask"]).toBe(false);
  });

  it("us is allowed with the seed", () => {
    expect(videoAskRegionAllowed("us", seed)).toBe(true);
  });

  it("uae is refused with the seed, and allowed when the list holds it", () => {
    expect(videoAskRegionAllowed("uae", seed)).toBe(false);
    expect(videoAskRegionAllowed("uae", allowedVideoAskRegions("us,uae"))).toBe(true);
    expect(videoAskRegionAllowed("uae", allowedVideoAskRegions(" UAE "))).toBe(true);
  });

  it("an unknown, empty or missing region is always refused, whatever the list says", () => {
    const wide = allowedVideoAskRegions("us,uae,ksa,unknown,any");
    expect(wide).toEqual(["us", "uae", "ksa"]);
    for (const r of ["unknown", "", null, undefined, "any", "US-EAST", "u"])
      expect(videoAskRegionAllowed(r, wide), String(r)).toBe(false);
  });

  it("an empty or garbled setting allows no region (fails closed)", () => {
    for (const v of ["", " , ", "*", "u$a", null, undefined])
      expect(allowedVideoAskRegions(v), String(v)).toEqual([]);
    expect(videoAskRegionAllowed("us", allowedVideoAskRegions(""))).toBe(false);
  });
});
