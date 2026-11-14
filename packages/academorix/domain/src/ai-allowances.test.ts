import { describe, expect, it } from "vitest";

import {
  ACADEMY_PLAN_IDS,
  aiTokenCreditAllowance,
  videoAnalysisAllowance,
  videoUnitsFor,
  withContractAllowance,
} from "./academy-plans";
import {
  aiCreditPackPriceMinor,
  aiCreditPackSize,
  isAiCreditPack,
  isSidekickPack,
  isVideoPack,
  legacyAnswersToCredits,
  SIDEKICK_PACK_IDS,
  SIDEKICK_PACKS,
  VIDEO_PACK_IDS,
  VIDEO_PACKS,
  videoPackPriceMinor,
} from "./ai-top-ups";
import { CREDIT_CAP_SETTING, organizationCreditPool } from "./organization-billing";

/*
 * The two AI allowances (owner decision 2026-11-12, AI-OWNER-DECISIONS items 3 and 7): Sidekick
 * credits and Video Analytics videos per plan, the trial's own figures, the 120-minute video unit,
 * the operator's contract raise, the packs per currency and the old answer packs' conversion.
 */

describe("Sidekick credits a month per plan", () => {
  it("are the owner's numbers: trial 300, Starter 500, Pro 1,000, Business 3,000, Enterprise 10,000", () => {
    expect(aiTokenCreditAllowance("starter", "trialing")).toBe(300);
    expect(aiTokenCreditAllowance("pro", "trialing")).toBe(300);
    expect(aiTokenCreditAllowance("starter", "active")).toBe(500);
    expect(aiTokenCreditAllowance("pro", "active")).toBe(1_000);
    expect(aiTokenCreditAllowance("business", "active")).toBe(3_000);
    expect(aiTokenCreditAllowance("enterprise", "active")).toBe(10_000);
  });

  it("a read-only academy keeps its plan's figure; an unknown or missing plan gets Pro's, never unlimited", () => {
    expect(aiTokenCreditAllowance("business", "read_only")).toBe(3_000);
    expect(aiTokenCreditAllowance(null)).toBe(1_000);
    expect(aiTokenCreditAllowance("nope")).toBe(1_000);
  });
});

describe("Video Analytics videos a month per plan", () => {
  it("are the owner's numbers: trial 1, Starter 1, Pro 2, Business 6, Enterprise 20", () => {
    expect(videoAnalysisAllowance("pro", "trialing")).toBe(1);
    expect(videoAnalysisAllowance("starter", "active")).toBe(1);
    expect(videoAnalysisAllowance("pro", "active")).toBe(2);
    expect(videoAnalysisAllowance("business", "active")).toBe(6);
    expect(videoAnalysisAllowance("enterprise", "active")).toBe(20);
    expect(videoAnalysisAllowance(null)).toBe(2);
  });

  it("one video is up to 120 minutes; longer footage counts ceil(minutes / 120)", () => {
    expect(videoUnitsFor(1)).toBe(1);
    expect(videoUnitsFor(90)).toBe(1);
    expect(videoUnitsFor(120)).toBe(1);
    expect(videoUnitsFor(121)).toBe(2);
    expect(videoUnitsFor(240)).toBe(2);
    expect(videoUnitsFor(241)).toBe(3);
    expect(videoUnitsFor(0)).toBe(1);
    expect(videoUnitsFor(119.5)).toBe(1);
  });
});

describe("an operator's contract figure", () => {
  it("only raises the plan's allowance", () => {
    expect(withContractAllowance(10_000, 25_000)).toBe(25_000);
    expect(withContractAllowance(20, 50)).toBe(50);
    expect(withContractAllowance(10_000, 5_000)).toBe(10_000);
    expect(withContractAllowance(10_000, 0)).toBe(10_000);
    expect(withContractAllowance(10_000, 1.5)).toBe(10_000);
    expect(withContractAllowance(10_000, -3)).toBe(10_000);
    expect(withContractAllowance(null, 50)).toBeNull();
  });
});

describe("packs", () => {
  it("Sidekick packs: 500 / 2,000 / 10,000 credits at AED 49 / 169 / 699, SAR the same, USD 13 / 46 / 189", () => {
    expect(SIDEKICK_PACK_IDS.map((id) => SIDEKICK_PACKS[id].credits)).toEqual([500, 2_000, 10_000]);
    expect(SIDEKICK_PACK_IDS.map((id) => aiCreditPackPriceMinor(id, "AED"))).toEqual([
      4_900, 16_900, 69_900,
    ]);
    expect(SIDEKICK_PACK_IDS.map((id) => aiCreditPackPriceMinor(id, "sar"))).toEqual([
      4_900, 16_900, 69_900,
    ]);
    expect(SIDEKICK_PACK_IDS.map((id) => aiCreditPackPriceMinor(id, "USD"))).toEqual([
      1_300, 4_600, 18_900,
    ]);
    expect(aiCreditPackPriceMinor("sidekick_500", "EGP")).toBeNull();
  });

  it("Video packs: 1 / 5 / 20 videos at AED 29 / 119 / 399, SAR the same, USD 8 / 32 / 109", () => {
    expect(VIDEO_PACK_IDS.map((id) => VIDEO_PACKS[id].videos)).toEqual([1, 5, 20]);
    expect(VIDEO_PACK_IDS.map((id) => videoPackPriceMinor(id, "AED"))).toEqual([
      2_900, 11_900, 39_900,
    ]);
    expect(VIDEO_PACK_IDS.map((id) => videoPackPriceMinor(id, "SAR"))).toEqual([
      2_900, 11_900, 39_900,
    ]);
    expect(VIDEO_PACK_IDS.map((id) => videoPackPriceMinor(id, "usd"))).toEqual([
      800, 3_200, 10_900,
    ]);
    expect(videoPackPriceMinor("video_1", "EUR")).toBeNull();
  });

  it("every price is a positive integer in minor units", () => {
    for (const p of [...Object.values(SIDEKICK_PACKS), ...Object.values(VIDEO_PACKS)])
      for (const v of Object.values(p.prices)) expect(Number.isInteger(v) && v > 0).toBe(true);
  });

  it("recognises each kind's ids only", () => {
    expect(isSidekickPack("sidekick_2000")).toBe(true);
    expect(isSidekickPack("ai_500")).toBe(false);
    expect(isAiCreditPack("ai_500")).toBe(true);
    expect(isAiCreditPack("sidekick_500")).toBe(true);
    expect(isAiCreditPack("video_5")).toBe(false);
    expect(isVideoPack("video_5")).toBe(true);
    expect(isVideoPack("video_2")).toBe(false);
    expect(aiCreditPackSize("ai_100")).toBe(100);
    expect(aiCreditPackSize("sidekick_10000")).toBe(10_000);
  });

  it("old answer packs convert at 2.5 credits per answer, rounded down", () => {
    expect(legacyAnswersToCredits(100)).toBe(250);
    expect(legacyAnswersToCredits(99)).toBe(247);
    expect(legacyAnswersToCredits(1)).toBe(2);
    expect(legacyAnswersToCredits(0)).toBe(0);
    expect(legacyAnswersToCredits(-4)).toBe(0);
  });
});

describe("organization pools", () => {
  it("pool video like the other channels, with its own academy cap setting", () => {
    expect(CREDIT_CAP_SETTING.video).toBe("billing.credits.video.academyCap");
    for (const plan of ACADEMY_PLAN_IDS)
      expect(organizationCreditPool(plan, "video")).toBe(videoAnalysisAllowance(plan, "active"));
    expect(organizationCreditPool("business", "ai", { tokenPriced: true })).toBe(3_000);
    expect(organizationCreditPool("business", "ai")).toBe(2_000);
    expect(organizationCreditPool(null, "video")).toBeNull();
  });
});
