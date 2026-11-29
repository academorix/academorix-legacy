import { describe, expect, it } from "vitest";

import {
  AI_TOP_UP_PACK_IDS,
  AI_TOP_UP_PACKS,
  aiTopUpExpiry,
  aiTopUpPriceMinor,
  isAiTopUpPack,
} from "../ai-top-ups";

describe("AI top-up packs", () => {
  it("prices packs per authored currency in integer minor units", () => {
    expect(aiTopUpPriceMinor("ai_100", "AED")).toBe(5_900);
    expect(aiTopUpPriceMinor("ai_500", "usd")).toBe(6_900);
    expect(aiTopUpPriceMinor("ai_2000", "EGP")).toBeNull();
    for (const id of AI_TOP_UP_PACK_IDS)
      for (const v of Object.values(AI_TOP_UP_PACKS[id].prices))
        expect(Number.isInteger(v) && v > 0).toBe(true);
  });

  it("recognises pack ids only", () => {
    expect(isAiTopUpPack("ai_500")).toBe(true);
    expect(isAiTopUpPack("ai_50")).toBe(false);
    expect(isAiTopUpPack(500)).toBe(false);
  });

  it("expires 12 months after purchase", () => {
    expect(aiTopUpExpiry(new Date("2026-10-23T10:00:00Z")).toISOString()).toBe(
      "2027-10-23T10:00:00.000Z",
    );
  });
});
