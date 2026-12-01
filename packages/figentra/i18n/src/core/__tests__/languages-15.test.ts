import { describe, expect, it } from "vitest";

import { defineLocales } from "../define-locales";
import { createFormatters } from "../format";
import { createI18n } from "../i18n";

/*
 * The fifteen languages of LANGUAGES-15.md through the shared translator and formatters (what
 * Oversight, the landing page and the console build on): every CLDR plural rule set selects through
 * a message, a partial catalogue shows the source for the keys it lacks, digits are Latin and dates
 * Gregorian whatever the language's own default.
 */

const CODES = [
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
] as const;

const locales = defineLocales(
  Object.fromEntries(CODES.map((c) => [c, { label: c, nativeLabel: c }])) as Record<
    (typeof CODES)[number],
    { label: string; nativeLabel: string }
  >,
  { defaultLocale: "en" },
);

const PLURAL = "{n, plural, zero {zero} one {one} two {two} few {few} many {many} other {other}}";

describe("fifteen languages", () => {
  it("directs Arabic, Urdu and Persian right to left", () => {
    for (const code of CODES)
      expect(locales.get(code).dir, code).toBe(["ar", "ur", "fa"].includes(code) ? "rtl" : "ltr");
  });

  it("selects the plural category of each language through a message", () => {
    const expected: Record<string, Record<number, string>> = {
      en: { 1: "one", 2: "other" },
      ar: { 0: "zero", 1: "one", 2: "two", 5: "few", 20: "many", 100: "other" },
      hi: { 0: "one", 1: "one", 2: "other" },
      ur: { 1: "one", 2: "other" },
      bn: { 0: "one", 1: "one", 2: "other" },
      ml: { 1: "one", 2: "other" },
      fil: { 1: "one", 3: "one", 4: "other" },
      fa: { 0: "one", 1: "one", 2: "other" },
      ru: { 1: "one", 3: "few", 5: "many", 21: "one", 11: "many" },
      "zh-Hans": { 1: "other", 2: "other" },
      fr: { 0: "one", 1: "one", 2: "other", 1000000: "many" },
      es: { 1: "one", 2: "other", 1000000: "many" },
      "pt-BR": { 0: "one", 1: "one", 2: "other", 1000000: "many" },
      de: { 1: "one", 2: "other" },
      tr: { 1: "one", 2: "other" },
    };
    for (const code of CODES) {
      const i18n = createI18n({
        locales,
        locale: code,
        catalogs: { en: { x: PLURAL }, [code]: { x: PLURAL } },
      });
      for (const [n, category] of Object.entries(expected[code]!))
        expect(i18n.t("x", { n: Number(n) }), `${code} ${n}`).toBe(category);
    }
  });

  it("shows the source's words for the keys a partial catalogue lacks, never a raw key", () => {
    const i18n = createI18n({
      locales,
      locale: "hi",
      catalogs: {
        en: { a: "One", b: "Two {n}", c: "{n, plural, one {# item} other {# items}}" },
        hi: { b: "दो {n}" },
      },
    });
    expect(i18n.t("a")).toBe("One");
    expect(i18n.t("b", { n: 3 })).toBe("दो 3");
    expect(i18n.t("c", { n: 2 })).toBe("2 items");
    expect(i18n.t.dynamic("zz", "fallback")).toBe("fallback");
  });

  it("writes Latin digits and Gregorian dates in every language", () => {
    const instant = new Date("2026-11-16T22:30:00Z"); // 17 Nov in Dubai
    for (const code of CODES) {
      const f = createFormatters({ locale: code, timeZone: "Asia/Dubai", gregorianOnly: true });
      expect(f.number(1234567.89), code).toMatch(/^[\d\s.,'  ’]+$/);
      const date = f.date(instant, { day: "numeric", month: "long", year: "numeric" });
      expect(date, `${code}: ${date}`).toMatch(/2026/);
      expect(date, `${code}: ${date}`).toMatch(/17/);
      expect(date, code).not.toMatch(/[٠-٩۰-۹०-९০-৯൦-൯]/);
      expect(
        f.time(instant, {
          timeStyle: undefined,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }),
        code,
      ).toMatch(/02.30/);
    }
  });

  it("keeps Persian dates in the Gregorian calendar (Intl's default for fa is the Solar Hijri one)", () => {
    const f = createFormatters({ locale: "fa", timeZone: "Asia/Dubai", gregorianOnly: true });
    expect(f.date("2026-11-16T12:00:00Z", { year: "numeric" })).toBe("2026");
    // The person can still choose Hijri.
    const hijri = createFormatters({ locale: "ar", calendar: "islamic-umalqura" });
    expect(hijri.date("2026-11-16T12:00:00Z", { year: "numeric" })).not.toBe("2026");
  });
});
