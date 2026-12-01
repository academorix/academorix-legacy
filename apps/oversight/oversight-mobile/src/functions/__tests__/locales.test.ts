import { describe, expect, it } from "vitest";

import {
  directionOf,
  localeOfTag,
  offeredLocales,
  pickText,
  scriptOf,
  startLocale,
} from "../locales.function";

describe("languages", () => {
  it("lays Arabic out right to left and the others left to right", () => {
    expect(directionOf("ar")).toBe("rtl");
    expect(directionOf("en")).toBe("ltr");
    expect(directionOf("ru")).toBe("ltr");
    expect(scriptOf("ru")).toBe("cyrillic");
  });

  it("reads a device language tag", () => {
    expect(localeOfTag("ar-AE")).toBe("ar");
    expect(localeOfTag("ru_RU")).toBe("ru");
    expect(localeOfTag("fr-FR")).toBeNull();
    expect(localeOfTag(null)).toBeNull();
  });

  it("starts in the saved language, then the device's, then English", () => {
    expect(startLocale("ar", ["en-GB"])).toBe("ar");
    expect(startLocale(null, ["fr-FR", "ar-SA"])).toBe("ar");
    expect(startLocale("xx", ["de-DE"])).toBe("en");
  });

  it("offers English and Arabic always, others where the authority works in them", () => {
    expect(offeredLocales(null)).toEqual(["en", "ar", "ru"]);
    expect(offeredLocales(["ar", "en"])).toEqual(["en", "ar"]);
    expect(offeredLocales(["ar", "ru-RU"])).toEqual(["en", "ar", "ru"]);
  });

  it("picks a name in the reader's language, English when it has none", () => {
    expect(pickText({ en: "Al Noor Academy", ar: "أكاديمية النور" }, "ar")).toBe("أكاديمية النور");
    expect(pickText({ en: "Al Noor Academy", ar: "أكاديمية النور" }, "ru")).toBe("Al Noor Academy");
  });
});
