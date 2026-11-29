import { describe, expect, it } from "vitest";

import {
  emptySite,
  validateSite,
  CLASSIC_SITE_LOCALES,
  SITE_LOCALES,
  type SiteDocument,
} from "../site";
import {
  SITE_BETA_LOCALES,
  SITE_LOCALE_INFO,
  SITE_RTL_LOCALES,
  isSiteLocale,
  siteLimitFor,
  siteLimitsFor,
  siteLocaleNeedsForm,
  siteOgLocale,
} from "../site-locales";

describe("the fifteen site languages", () => {
  it("lists fifteen in the owner's order, with one metadata row each", () => {
    expect(SITE_LOCALES).toEqual([
      "en",
      "ar",
      "hi",
      "ur",
      "bn",
      "ml",
      "fil",
      "fa",
      "ru",
      "zh-Hans",
      "fr",
      "es",
      "pt-BR",
      "de",
      "tr",
    ]);
    for (const l of SITE_LOCALES) expect(SITE_LOCALE_INFO[l].code).toBe(l);
    expect(Object.keys(SITE_LOCALE_INFO)).toHaveLength(15);
    expect(CLASSIC_SITE_LOCALES).toEqual(["en", "ar", "ru"]);
  });

  it("three read right to left, twelve are Beta, English Arabic and Russian are not", () => {
    expect(SITE_RTL_LOCALES).toEqual(["ar", "ur", "fa"]);
    expect(SITE_BETA_LOCALES).toHaveLength(12);
    for (const l of ["en", "ar", "ru"] as const) expect(SITE_LOCALE_INFO[l].beta).toBe(false);
  });

  it("names every language in its own script", () => {
    expect(SITE_LOCALE_INFO["zh-Hans"].nativeName).toBe("简体中文");
    expect(SITE_LOCALE_INFO.ur.nativeName).toBe("اردو");
    expect(SITE_LOCALE_INFO.de.name).toBe("German");
  });

  it("plural categories follow CLDR, as the runtime's rules say", () => {
    for (const l of SITE_LOCALES) {
      const runtime = new Intl.PluralRules(l).resolvedOptions().pluralCategories.slice().sort();
      expect(SITE_LOCALE_INFO[l].pluralCategories.slice().sort(), l).toEqual(runtime);
      for (const c of SITE_LOCALE_INFO[l].pluralRequired)
        expect(SITE_LOCALE_INFO[l].pluralCategories).toContain(c);
    }
    expect(siteLocaleNeedsForm("ar", "zero")).toBe(true);
    expect(siteLocaleNeedsForm("fr", "many")).toBe(false);
    expect(siteLocaleNeedsForm("zh-Hans", "one")).toBe(false);
  });

  it("writes dates and numbers with Latin digits in every language", () => {
    const date = new Date(Date.UTC(2026, 10, 14, 12));
    for (const l of SITE_LOCALES) {
      const tag = SITE_LOCALE_INFO[l].intlTag;
      const day = new Intl.DateTimeFormat(tag, { dateStyle: "long", timeZone: "UTC" }).format(date);
      const n = new Intl.NumberFormat(tag).format(1234567);
      expect(day, `${l} date ${day}`).toMatch(/2026/);
      // Hindi groups in lakhs (12,34,567): only the digits are compared.
      expect(n.replace(/\D/g, ""), `${l} number ${n}`).toBe("1234567");
      expect(`${day}${n}`, l).not.toMatch(/[٠-٩۰-۹০-৯०-९൦-൯]/);
    }
    // Persian would otherwise use the solar calendar (1405).
    expect(
      new Intl.DateTimeFormat(SITE_LOCALE_INFO.fa.intlTag, { year: "numeric" }).format(date),
    ).toBe("2026");
  });

  it("limits grow and shrink by the language's factor, rounded up, never by float error", () => {
    expect(siteLimitFor(40, "en")).toBe(40);
    expect(siteLimitFor(40, "ru")).toBe(50);
    expect(siteLimitFor(40, "ar")).toBe(40);
    expect(siteLimitFor(40, "zh-Hans")).toBe(20);
    expect(siteLimitFor(20, "ml")).toBe(28);
    expect(siteLimitFor(36, "ml")).toBe(51);
    expect(siteLimitFor(24, "de")).toBe(30);
    expect(siteLimitFor(1, "zh-Hans")).toBe(1);
    expect(siteLimitsFor(100)).toMatchObject({ en: 100, hi: 125, "zh-Hans": 50, ml: 140, fa: 100 });
  });

  it("og:locale takes the academy's country, else the language's usual one", () => {
    expect(siteOgLocale("hi", "AE")).toBe("hi_AE");
    expect(siteOgLocale("hi")).toBe("hi_IN");
    expect(siteOgLocale("zh-Hans", null)).toBe("zh_CN");
    expect(siteOgLocale("pt-BR", "pt")).toBe("pt_PT");
    expect(siteOgLocale("en", "bad")).toBe("en_AE");
  });

  it("knows a language when it sees one", () => {
    expect(isSiteLocale("zh-Hans")).toBe(true);
    expect(isSiteLocale("zh")).toBe(false);
    expect(isSiteLocale(undefined)).toBe(false);
  });

  it("a classic (schema 1) site stays en, ar and ru: a new language is refused there", () => {
    const doc: SiteDocument = emptySite("Elite", "en");
    expect(validateSite(doc)).toEqual([]);
    const withHindi: SiteDocument = {
      ...doc,
      pages: [{ ...doc.pages[0]!, title: { en: "Elite", hi: "एलीट" } }],
    };
    expect(validateSite(withHindi).join()).toMatch(/language hi is not available/);
    expect(validateSite({ ...doc, defaultLocale: "hi" as never }).join()).toMatch(
      /language hi is not available/,
    );
  });
});
