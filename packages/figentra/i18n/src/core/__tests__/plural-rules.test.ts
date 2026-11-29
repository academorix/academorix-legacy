import { afterEach, describe, expect, it } from "vitest";

import { ensurePluralRules, FallbackPluralRules, pluralCategory } from "../plural-rules";
import { createTranslator } from "../translator";

/*
 * Walkthrough 2026-11-11 (X15 list, defect 15): Hermes has no Intl.PluralRules, so the app showed
 * "{count, plural, one {# unread} other {# unread}}" on the manager Home. The fallback must agree
 * with the real CLDR rules (Node's ICU) for the product's languages, and plurals must format when
 * the engine has none.
 */

const NATIVE = Intl.PluralRules;

afterEach(() => {
  Object.defineProperty(Intl, "PluralRules", { value: NATIVE, writable: true, configurable: true });
});

describe("pluralCategory", () => {
  const numbers = [
    ...Array.from({ length: 251 }, (_, i) => i),
    1001,
    1011,
    1102,
    10_000,
    1_000_000,
    2_000_000,
    0.5,
    1.5,
    2.25,
    -1,
    -3,
  ];

  for (const locale of [
    "en",
    "en-AE",
    "ar",
    "ar-AE",
    "ru",
    "ru-RU",
    "hi",
    "ur",
    "bn",
    "ml",
    "fil",
    "fa",
    "zh-Hans",
    "fr",
    "es",
    "pt-BR",
    "de",
    "tr",
  ])
    it(`matches Intl.PluralRules (cardinal) for ${locale}`, () => {
      const real = new NATIVE(locale);
      for (const n of numbers) expect([n, pluralCategory(locale, n)]).toEqual([n, real.select(n)]);
    });

  it("matches English ordinals", () => {
    const real = new NATIVE("en", { type: "ordinal" });
    for (const n of numbers.filter(Number.isInteger))
      expect([n, pluralCategory("en", n, "ordinal")]).toEqual([n, real.select(n)]);
  });

  it("reads English rules for an unknown language", () => {
    expect(new FallbackPluralRules("xx").select(1)).toBe("one");
    expect(new FallbackPluralRules("xx").select(2)).toBe("other");
  });
});

describe("ensurePluralRules", () => {
  it("never replaces a real implementation", () => {
    expect(ensurePluralRules()).toBe(false);
    expect(Intl.PluralRules).toBe(NATIVE);
  });

  it("formats plural messages on an engine without Intl.PluralRules (Hermes)", () => {
    Object.defineProperty(Intl, "PluralRules", { value: undefined, configurable: true });
    const message = "{count, plural, one {# unread} other {# unread}}";
    const en = createTranslator({ locale: "en-AE", messages: { k: message } });
    expect(Intl.PluralRules).toBe(FallbackPluralRules);
    expect(en("k", { count: 1 })).toBe("1 unread");
    expect(en("k", { count: 4 })).toBe("4 unread");
    const ar = createTranslator({
      locale: "ar-AE",
      messages: {
        k: "{count, plural, zero {لا شيء} one {واحد} two {اثنان} few {# قليلة} many {# كثيرة} other {# أخرى}}",
      },
    });
    expect([0, 1, 2, 3, 11, 100].map((n) => ar("k", { count: n }))).toEqual([
      "لا شيء",
      "واحد",
      "اثنان",
      "3 قليلة",
      "11 كثيرة",
      "100 أخرى",
    ]);
    const ru = createTranslator({
      locale: "ru",
      messages: { k: "{n, plural, one {# день} few {# дня} many {# дней} other {# дня}}" },
    });
    expect([1, 3, 5, 21, 1.5].map((n) => ru("k", { n }))).toEqual([
      "1 день",
      "3 дня",
      "5 дней",
      "21 день",
      "1,5 дня",
    ]);
  });
});
