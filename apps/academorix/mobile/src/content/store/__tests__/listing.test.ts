import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * App Store Connect field limits (characters) for every localized listing in store.config.json
 * (backlog 11.16). `eas metadata:push` would reject an over-long field at release time; this
 * fails it in CI instead. Play reuses the same text (src/content/store/play-console.md section 11).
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
const config = JSON.parse(
  readFileSync(new URL("../../../../store.config.json", import.meta.url), "utf8"),
);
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
