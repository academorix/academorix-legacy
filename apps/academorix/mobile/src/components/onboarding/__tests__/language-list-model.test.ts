import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { describe, expect, it } from "vitest";

import { isLanguageChange, languageRows } from "../language-list-model";

const en = { code: "en", label: "English", nativeLabel: "English" };
const ar = { code: "ar", label: "Arabic", nativeLabel: "العربية" };
const ru = { code: "ru", label: "Russian", nativeLabel: "Русский", beta: true };

describe("languageRows (F16)", () => {
  it("keeps the catalogue's order and marks exactly the current language", () => {
    const rows = languageRows([en, ar, ru], "ar");
    expect(rows.map((r) => r.code)).toEqual(["en", "ar", "ru"]);
    expect(rows.filter((r) => r.current).map((r) => r.code)).toEqual(["ar"]);
  });

  it("shows the English name under a native one only when the text differs", () => {
    const rows = languageRows([en, ar], "en");
    expect(rows[0]?.subLabel).toBeNull();
    expect(rows[1]?.subLabel).toBe("Arabic");
  });

  it("keeps the beta flag", () => {
    const rows = languageRows([en, ru], "en");
    expect(rows.map((r) => r.beta)).toEqual([false, true]);
  });

  it("a list of one is one row; an empty list is empty; a stale code marks nothing", () => {
    expect(languageRows([en], "en")).toHaveLength(1);
    expect(languageRows([], "en")).toEqual([]);
    expect(languageRows([en, ar], "fr").some((r) => r.current)).toBe(false);
  });

  it("picking the current language is not a change, any other is", () => {
    const [a, b] = languageRows([en, ar], "en");
    expect(a && isLanguageChange(a)).toBe(false);
    expect(b && isLanguageChange(b)).toBe(true);
  });

  it("the app's real list has one current row for each of its languages", () => {
    const list = ACADEMORIX_LOCALES.list();
    expect(list.length).toBeGreaterThan(1);
    for (const l of list) {
      const rows = languageRows(list, l.code);
      expect(rows.filter((r) => r.current)).toHaveLength(1);
    }
  });
});
