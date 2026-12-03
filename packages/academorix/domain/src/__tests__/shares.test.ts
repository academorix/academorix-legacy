import { describe, expect, it } from "vitest";

import { SITE_LOCALES } from "../core/site/site";
import { SPORTS, type SportKey } from "../core/sports/sports";

import {
  cardShareName,
  DEFAULT_SHARE_TTL_DAYS,
  publicShareName,
  shareAccentOf,
  shareSportName,
  shareText,
  shareTtlDays,
  shareUrl,
} from "../core/development/shares";

describe("share links", () => {
  it("names a minor by first name + last initial, an adult in full", () => {
    expect(publicShareName("Omar", "Khalil", true)).toBe("Omar K.");
    expect(publicShareName("Omar Saeed", "al-Khalil", true)).toBe("Omar A.");
    expect(publicShareName(" Lina ", "", true)).toBe("Lina");
    expect(publicShareName("Sara", "Haddad", false)).toBe("Sara Haddad");
  });

  it("names a shared card by the first given name alone, an adult's own in full (ACA-3607)", () => {
    expect(cardShareName("Omar", "Khalil", true)).toBe("Omar");
    expect(cardShareName("Omar Saeed", "al-Khalil", true)).toBe("Omar");
    expect(cardShareName(" Lina ", "", true)).toBe("Lina");
    expect(cardShareName("Omar", "Khalil", true)).not.toContain("K");
    expect(cardShareName("Sara", "Haddad", false)).toBe("Sara Haddad");
  });

  it("defaults the lifetime to 30 days and caps it at 90", () => {
    expect(shareTtlDays(undefined)).toBe(DEFAULT_SHARE_TTL_DAYS);
    expect(shareTtlDays(7)).toBe(7);
    expect(shareTtlDays(90)).toBe(90);
    expect(typeof shareTtlDays(91)).toBe("string");
    expect(typeof shareTtlDays(0)).toBe("string");
    expect(typeof shareTtlDays(1.5)).toBe("string");
  });

  it("reads the accent from the sport registry", () => {
    expect(shareAccentOf("football")).toBe("team");
    expect(shareAccentOf("basketball")).toBe("team");
    expect(shareAccentOf("swimming")).toBe("aquatic");
    expect(shareAccentOf("karate")).toBe("combat");
    expect(shareAccentOf("tennis")).toBe("individual");
    expect(shareAccentOf(null)).toBe("volt");
  });

  it("writes sport names and the URL in the snapshot's locale", () => {
    expect(shareSportName("swimming", "en")).toBe("Swimming");
    expect(shareSportName("football", "ar")).toBe("كرة القدم");
    // Fifteen languages: every sport has a name in each, in the language's script.
    expect(shareSportName("football", "de")).toBe("Fußball");
    expect(shareSportName("football", "zh-Hans")).toBe("足球");
    expect(shareSportName("swimming", "ur")).toBe("تیراکی");
    const own: Record<string, RegExp> = {
      hi: /[\u0900-\u097F]/,
      ur: /[\u0600-\u06FF]/,
      bn: /[\u0980-\u09FF]/,
      ml: /[\u0D00-\u0D7F]/,
      fa: /[\u0600-\u06FF]/,
      "zh-Hans": /[\u4E00-\u9FFF]/,
    };
    for (const l of SITE_LOCALES)
      for (const key of Object.keys(SPORTS) as SportKey[]) {
        const n = shareSportName(key, l);
        expect(n.trim(), `${key} ${l}`).not.toBe("");
        expect(n, `${key} ${l}`).toMatch(own[l] ?? /./);
      }
    expect(shareUrl("https://academorix.com/", "abc", "en")).toBe("https://academorix.com/s/abc");
    expect(shareUrl("https://academorix.com", "abc", "ar")).toBe("https://academorix.com/ar/s/abc");
  });

  it("pre-fills the share text without empty lines", () => {
    expect(
      shareText({ headline: "Goal achieved", detail: null, displayName: "Omar K." }, "en"),
    ).toBe("Omar K. · Goal achieved\nMade with Academorix");
  });
});
