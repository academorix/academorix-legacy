import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import { defineLocales, machineTranslatedLocales } from "./define-locales";

/*
 * CTO ruling of 29 Nov 2026: German, Turkish, Persian and Filipino are full targets of the
 * catalogue check, marked machine-translated with native review pending, so tooling can list
 * the catalogues no native reader has signed off yet.
 */
describe("the locale review mark", () => {
  it("German, Turkish, Persian and Filipino carry the machine-translated mark", () => {
    expect([...machineTranslatedLocales(ACADEMORIX_LOCALES)].sort()).toEqual([
      "de",
      "fa",
      "fil",
      "tr",
    ]);
    for (const code of ["de", "tr", "fa", "fil"] as const) {
      const l = ACADEMORIX_LOCALES.get(code);
      expect(l.review, code).toBe("machine");
      expect(l.reviewNote, code).toContain("native review pending");
    }
  });

  it("a locale with nothing recorded reads as null, and English is not marked", () => {
    expect(ACADEMORIX_LOCALES.get("en").review).toBeNull();
    expect(ACADEMORIX_LOCALES.get("en").reviewNote).toBeNull();
    const set = defineLocales(
      {
        en: { label: "English", nativeLabel: "English" },
        xx: {
          label: "X",
          nativeLabel: "X",
          review: "native",
          reviewNote: "read by a native reader",
        },
        yy: { label: "Y", nativeLabel: "Y", review: "machine" },
      },
      { defaultLocale: "en" },
    );
    expect(set.get("xx").review).toBe("native");
    expect(set.get("yy").reviewNote).toBeNull();
    expect(machineTranslatedLocales(set)).toEqual(["yy"]);
  });
});
