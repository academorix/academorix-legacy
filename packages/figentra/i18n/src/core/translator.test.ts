import { afterEach, describe, expect, it } from "vitest";

import { createTranslator, pluralCategory } from "./translator";

// Hermes (the mobile app) has no Intl.PluralRules: IntlMessageFormat throws on a plural and the
// translator falls back to its own formatter. Simulate that runtime here.
const realPluralRules = Intl.PluralRules;
const withoutPluralRules = () => {
  (Intl as { PluralRules?: unknown }).PluralRules = undefined;
};
afterEach(() => {
  (Intl as { PluralRules?: unknown }).PluralRules = realPluralRules;
});

const messages = {
  pbs: "{count, plural, one {# PB} other {# PBs}}",
  codes: "Codes last {hours, plural, =0 {no time} one {# hour} other {# hours}}.",
  ar: "{n, plural, zero {لا رموز} one {رمز واحد} two {رمزان} few {# رموز} many {# رمزًا} other {# رمز}}",
  sel: "{who, select, self {You} other {{name}}} collect",
  plain: "Hi {name}",
};

describe("translator without Intl.PluralRules", () => {
  it("formats plurals, exact matches, select and plain values", () => {
    withoutPluralRules();
    const t = createTranslator({ locale: "en", messages });
    expect(t("pbs", { count: 1 })).toBe("1 PB");
    expect(t("pbs", { count: 3 })).toBe("3 PBs");
    expect(t("codes", { hours: 0 })).toBe("Codes last no time.");
    expect(t("codes", { hours: 4 })).toBe("Codes last 4 hours.");
    expect(t("sel", { who: "self" })).toBe("You collect");
    expect(t("sel", { who: "x", name: "Aisha" })).toBe("Aisha collect");
    expect(t("plain", { name: "Zain" })).toBe("Hi Zain");
  });

  it("uses the Arabic and Russian categories", () => {
    withoutPluralRules();
    const t = createTranslator({ locale: "ar", messages });
    expect([0, 1, 2, 5, 11, 100].map((n) => t("ar", { n }))).toEqual([
      "لا رموز",
      "رمز واحد",
      "رمزان",
      "5 رموز",
      "11 رمزًا",
      "100 رمز",
    ]);
    expect([1, 3, 5, 11, 21, 22].map((n) => pluralCategory("ru", n))).toEqual([
      "one",
      "few",
      "many",
      "many",
      "one",
      "few",
    ]);
  });
});
