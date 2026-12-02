import { describe, expect, it } from "vitest";

import { defineLocales } from "../define-locales";
import { createI18n } from "../i18n";
import { isolateAs, stripBidiControls, unwrapIsolate } from "../rtl";

/*
 * A key the active catalogue lacks shows the default language's text (English). The translator
 * reports that language (`t.langOf`) so a renderer can mark it, and inside a page of the other
 * direction returns the text isolated in its own (LRI … PDI), so an English consent point inside a
 * Persian screen keeps its order and leaves the sentence around it alone.
 */

const locales = defineLocales(
  {
    en: { label: "English", nativeLabel: "English" },
    fa: { label: "Persian", nativeLabel: "فارسی", review: "machine" },
    de: { label: "German", nativeLabel: "Deutsch", review: "machine" },
    "ar-XB": {
      label: "Pseudo RTL",
      nativeLabel: "Pseudo RTL",
      catalog: "en",
      pseudo: "bidi",
      qa: true,
    },
  },
  { defaultLocale: "en" },
);
const catalogs = {
  en: { "consent.point": "Your data is stored in Qatar (Doha).", save: "Save", hi: "Hi {name}" },
  fa: { save: "ذخیره" },
  de: { save: "Speichern" },
};
const i18n = (locale: "en" | "fa" | "de" | "ar-XB", overrides?: Record<string, string>) =>
  createI18n({ locales, catalogs, locale, overrides });

describe("the translator marks text shown in the fallback language", () => {
  it("Persian: an English fallback reports its language and comes back isolated left-to-right", () => {
    const { t } = i18n("fa");
    expect(t("consent.point")).toBe("⁦Your data is stored in Qatar (Doha).⁩");
    expect(t.langOf("consent.point")).toBe("en");
    expect(t.dynamic("consent.point", "x")).toBe(
      isolateAs("Your data is stored in Qatar (Doha).", "ltr"),
    );
    expect(t("hi", { name: "Sara" })).toBe("⁦Hi Sara⁩");
  });

  it("only fallback values: a translated key, an override and an unknown key stay unmarked", () => {
    const { t } = i18n("fa", { "consent.point": "سفارشی" });
    expect(t("save")).toBe("ذخیره");
    expect(t.langOf("save")).toBeNull();
    expect(t("consent.point")).toBe("سفارشی");
    expect(t.langOf("consent.point")).toBeNull();
    expect(t("nope")).toBe("nope");
    expect(t.langOf("nope")).toBeNull();
    expect(t.dynamic("nope", "Code text")).toBe("Code text");
  });

  it("German: same direction, so no isolate in the text, but the language is still reported", () => {
    const { t } = i18n("de");
    expect(t("consent.point")).toBe("Your data is stored in Qatar (Doha).");
    expect(t.langOf("consent.point")).toBe("en");
  });

  it("English and the pseudo-locales read the fallback catalogue itself: nothing is marked", () => {
    for (const locale of ["en", "ar-XB"] as const) {
      const { t } = i18n(locale);
      expect(t.langOf("consent.point"), locale).toBeNull();
      expect(stripBidiControls(t("save")), locale).toContain("Save");
    }
    expect(i18n("en").t("consent.point")).toBe("Your data is stored in Qatar (Doha).");
  });

  it("isolateAs and unwrapIsolate are inverses, and leave other text alone", () => {
    expect(unwrapIsolate(isolateAs("Save", "ltr"))).toBe("Save");
    expect(unwrapIsolate(isolateAs("ذخیره", "rtl"))).toBe("ذخیره");
    expect(isolateAs("ذخیره", "rtl")).toBe("⁧ذخیره⁩");
    expect(unwrapIsolate("Save")).toBe("Save");
    expect(unwrapIsolate("⁨Save⁩")).toBe("⁨Save⁩");
  });
});
