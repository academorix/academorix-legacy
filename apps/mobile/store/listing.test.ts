import { readFileSync } from "node:fs";
import { MODULE_FLAGS, PILOT_OFF_MODULES } from "@academorix/api";
import { describe, expect, it } from "vitest";

/**
 * App Store Connect field limits (characters) for every localized listing in store.config.json
 * (backlog 11.16). `eas metadata:push` would reject an over-long field at release time; this
 * fails it in CI instead. Play reuses the same text (store/PLAY-CONSOLE.md section 11).
 */
const LIMITS = { title: 30, subtitle: 30, promoText: 170, description: 4000, releaseNotes: 4000 };
const KEYWORDS_MAX = 100; // App Store joins keywords with commas; the joined string counts
// One listing per app language (packages/figentra/i18n ACADEMORIX_LOCALES, production locales).
const REQUIRED = ["en-US", "ar-SA", "ru"];

type Info = Record<keyof typeof LIMITS, string> & {
  keywords: string[];
  marketingUrl: string;
  supportUrl: string;
  privacyPolicyUrl: string;
};
const config = JSON.parse(readFileSync(new URL("../store.config.json", import.meta.url), "utf8"));
const info = config.apple.info as Record<string, Info>;
const length = (s: string) => [...s].length; // code points, as App Store Connect counts

describe("store listing metadata", () => {
  it("has a listing for every app language", () => {
    expect(Object.keys(info).sort()).toEqual([...REQUIRED].sort());
  });

  describe.each(Object.entries(info))("%s", (_locale, listing) => {
    it.each(Object.entries(LIMITS))("%s fits its limit", (field, max) => {
      const value = listing[field as keyof typeof LIMITS];
      expect(value?.trim()).toBeTruthy();
      expect(length(value)).toBeLessThanOrEqual(max);
    });

    it("keywords fit 100 characters, without duplicates", () => {
      expect(length(listing.keywords.join(","))).toBeLessThanOrEqual(KEYWORDS_MAX);
      expect(new Set(listing.keywords).size).toBe(listing.keywords.length);
    });

    it("links are https on academorix.com", () => {
      for (const url of [listing.marketingUrl, listing.supportUrl, listing.privacyPolicyUrl])
        expect(url).toMatch(/^https:\/\/academorix\.com(\/|$)/);
    });
  });

  it("App Review notes fit 4000 characters", () => {
    expect(length(config.apple.review.notes)).toBeLessThanOrEqual(4000);
  });
});

/**
 * CTO ruling W5 / W9 (ACA-932, 2026-11-26): wearables are off for the pilot, so the store privacy
 * answers carry no wearable or body-data line and the module flag stays off. If either side
 * changes, this fails until the other one agrees.
 */
describe("store privacy text matches the wearables flag", () => {
  const privacyTexts = ["APP-PRIVACY.md", "PLAY-CONSOLE.md"].map((file) => ({
    file,
    text: readFileSync(new URL(`./${file}`, import.meta.url), "utf8"),
  }));

  it("keeps wearables off for the pilot", () => {
    expect(MODULE_FLAGS.wearables.pilot).toBe(false);
    expect(PILOT_OFF_MODULES).toContain("wearables");
  });

  it.each(privacyTexts)("$file declares no wearable or body data", ({ text }) => {
    expect(text).not.toMatch(/wearable|footbar|body data|heart rate/i);
  });
});
