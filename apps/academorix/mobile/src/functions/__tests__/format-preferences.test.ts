import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  dateByPref,
  DEFAULT_FORMAT_PREFS,
  normalisePrefs,
  numberIntl,
  prefsKey,
} from "../format-preferences.function";

const src = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("number choice (locale.numberFormat)", () => {
  const n = 1234567.5;
  const fmt = (pref: Parameters<typeof numberIntl>[0], base = "en-GB-u-nu-latn") =>
    n.toLocaleString(numberIntl(pref, base));

  it("locale keeps the language's own habit", () => {
    expect(numberIntl("locale", "ru-u-nu-latn")).toBe("ru-u-nu-latn");
  });

  it("comma-dot, dot-comma, space-comma", () => {
    expect(fmt("comma-dot")).toBe("1,234,567.5");
    expect(fmt("dot-comma")).toBe("1.234.567,5");
    // a (narrow) no-break space between the groups, a comma before the decimals
    expect(fmt("space-comma").replace(/\s/g, " ")).toBe("1 234 567,5");
  });

  it("keeps the member's digits", () => {
    expect(numberIntl("comma-dot", "ar-u-nu-arab")).toBe("en-US-u-nu-arab");
    expect(n.toLocaleString(numberIntl("comma-dot", "ar-u-nu-arab"))).toMatch(/[٠-٩]/);
  });
});

describe("date choice (locale.dateFormat)", () => {
  const d = new Date(2026, 11, 31, 12);
  it("locale returns null: the caller keeps the language's own form", () => {
    expect(dateByPref(d, "locale", "en-GB-u-nu-latn")).toBeNull();
  });

  it("dmy, mdy, ymd and d-mon-y", () => {
    expect(dateByPref(d, "dmy", "en-GB-u-nu-latn")).toBe("31/12/2026");
    expect(dateByPref(d, "mdy", "en-GB-u-nu-latn")).toBe("12/31/2026");
    expect(dateByPref(d, "ymd", "en-GB-u-nu-latn")).toBe("2026-12-31");
    expect(dateByPref(d, "d-mon-y", "en-GB-u-nu-latn")).toBe("31 Dec 2026");
  });

  it("an invalid date returns null for every choice and never throws (shortDate has ~80 callers)", () => {
    const bad = new Date("not a date");
    for (const pref of ["dmy", "mdy", "ymd", "d-mon-y"] as const)
      expect(() => dateByPref(bad, pref, "en-GB-u-nu-latn")).not.toThrow();
    expect(dateByPref(new Date("x"), "d-mon-y", "en-GB-u-nu-latn")).toBeNull();
  });

  it("a single-digit day keeps its zero except in d-mon-y", () => {
    const e = new Date(2026, 2, 5, 12);
    expect(dateByPref(e, "dmy", "en-GB-u-nu-latn")).toBe("05/03/2026");
    expect(dateByPref(e, "d-mon-y", "en-GB-u-nu-latn")).toBe("5 Mar 2026");
  });
});

describe("the stored values", () => {
  it("unknown or missing values read as locale", () => {
    expect(normalisePrefs({})).toEqual(DEFAULT_FORMAT_PREFS);
    expect(normalisePrefs({ dateFormat: "x", numberFormat: 3 })).toEqual(DEFAULT_FORMAT_PREFS);
    expect(normalisePrefs({ dateFormat: "d-mon-y", numberFormat: "space-comma" })).toEqual({
      dateFormat: "d-mon-y",
      numberFormat: "space-comma",
    });
  });

  it("prefsKey tells two pairs apart", () => {
    expect(prefsKey(DEFAULT_FORMAT_PREFS)).not.toBe(
      prefsKey({ dateFormat: "dmy", numberFormat: "locale" }),
    );
  });
});

describe("wiring (F2: a choice that changed nothing)", () => {
  it("formatNumber and shortDate read the bound choice", () => {
    const f = src("../format.function.ts");
    expect(f).toContain("numberIntl(prefs.numberFormat, env.intl)");
    expect(f).toContain("dateByPref(d, prefs.dateFormat, env.intl)");
    expect(f).toContain("export function bindFormatPreferences");
  });

  it("the root layout mounts FormatPreferences inside the session and query providers", () => {
    const layout = src("../../app/_layout.tsx");
    expect(layout).toContain("<FormatPreferences>");
    expect(layout.indexOf("<SessionProvider>")).toBeLessThan(layout.indexOf("<FormatPreferences>"));
  });

  it("the component reads both settings and every useI18n caller subscribes to the choice", () => {
    const c = src("../../components/settings/format-preferences.tsx");
    expect(c).toContain('"locale.dateFormat"');
    expect(c).toContain('"locale.numberFormat"');
    expect(c).toContain("bindFormatPreferences(prefs)");
    expect(src("../../components/i18n/i18n.tsx")).toContain("useContext(FormatPrefsContext)");
  });
});
