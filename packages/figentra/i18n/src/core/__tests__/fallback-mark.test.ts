import { describe, expect, it } from "vitest";

import { defineLocales } from "../define-locales";
import { createI18n } from "../i18n";
import { isolateAs, stripBidiControls, unwrapIsolate } from "../rtl";

/*
 * A key the active catalogue lacks shows the default language's text (English). The translator
 * reports that language (`t.langOf`) so a renderer can mark it (`<T>`, `useTn`), and returns the
 * text unchanged: no bidi control character is added at the translator (CTO, ACA-3020), because a
 * string also feeds attributes, placeholders, comparisons and copy-paste.
 */
const CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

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
  it("Persian: an English fallback reports its language and comes back as plain text", () => {
    const { t } = i18n("fa");
    expect(t("consent.point")).toBe("Your data is stored in Qatar (Doha).");
    expect(t.langOf("consent.point")).toBe("en");
    expect(t.dynamic("consent.point", "x")).toBe("Your data is stored in Qatar (Doha).");
    expect(t("hi", { name: "Sara" })).toBe("Hi Sara");
    for (const s of [t("consent.point"), t.dynamic("consent.point", "x"), t("hi", { name: "S" })])
      expect(s).not.toMatch(CONTROLS);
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

  it("German: the language is reported, the text is plain", () => {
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
