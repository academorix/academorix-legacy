import { money } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "../../definitions";
import { defineLocales } from "./define-locales";
import { createFormatters, regionOf, relativeUnit, resolveFormatLocale } from "./format";
import { createI18n } from "./i18n";
import { pseudoLocalize } from "./pseudo";
import {
  backSide,
  dirOf,
  flipX,
  forwardSide,
  isolate,
  isRtlLocale,
  logicalSide,
  mirrorKeys,
  physicalSide,
  stripBidiControls,
} from "./rtl";
import { tenantLabelOverrides } from "./tenant-labels";
import { createTranslator } from "./translator";

const ARABIC_INDIC = /[٠-٩]/;

describe("defineLocales", () => {
  const set = defineLocales(
    {
      en: { label: "English", nativeLabel: "English" },
      ar: { label: "Arabic", nativeLabel: "العربية", beta: true },
      "en-XA": { label: "Pseudo", nativeLabel: "P", catalog: "en", pseudo: "accent", qa: true },
    },
    { defaultLocale: "en" },
  );

  it("derives direction, digits and catalog", () => {
    expect(set.get("ar")).toMatchObject({
      dir: "rtl",
      digits: "latn",
      catalog: "ar",
      pseudo: null,
      qa: false,
      beta: true,
    });
    expect(set.get("en").beta).toBe(false);
    expect(set.get("en-XA")).toMatchObject({
      dir: "ltr",
      catalog: "en",
      pseudo: "accent",
      qa: true,
    });
  });

  it("resolves arbitrary tags to a defined locale", () => {
    expect(set.resolve("ar-SA")).toBe("ar");
    expect(set.resolve("en_GB")).toBe("en");
    expect(set.resolve("fr")).toBe("en");
    expect(set.resolve(null)).toBe("en");
    expect(set.resolve("en-XA")).toBe("en-XA");
    expect(set.isLocale("ar")).toBe(true);
    expect(set.isLocale("de")).toBe(false);
  });

  it("hides QA locales unless asked", () => {
    expect(set.list().map((l) => l.code)).toEqual(["en", "ar"]);
    expect(set.list({ includeQa: true })).toHaveLength(3);
  });

  it("rejects an undefined default", () => {
    expect(() =>
      defineLocales({ en: { label: "E", nativeLabel: "E" } }, { defaultLocale: "xx" as "en" }),
    ).toThrow();
  });
});

describe("RTL helpers", () => {
  it("knows RTL languages", () => {
    expect(isRtlLocale("ar-SA")).toBe(true);
    expect(isRtlLocale("he")).toBe(true);
    expect(isRtlLocale("en-AE")).toBe(false);
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("en")).toBe("ltr");
  });

  it("maps logical and physical sides", () => {
    expect(physicalSide("start", "ltr")).toBe("left");
    expect(physicalSide("start", "rtl")).toBe("right");
    expect(physicalSide("end", "rtl")).toBe("left");
    expect(logicalSide("left", "rtl")).toBe("end");
    expect(logicalSide("right", "rtl")).toBe("start");
    expect(forwardSide("rtl")).toBe("left");
    expect(backSide("rtl")).toBe("right");
    expect(flipX("rtl")).toBe(-1);
    expect(flipX("ltr")).toBe(1);
  });

  it("mirrors physical style keys in RTL only", () => {
    const style = { paddingLeft: 4, marginRight: 8, left: 0, borderTopLeftRadius: 2, top: 1 };
    expect(mirrorKeys(style, "ltr")).toBe(style);
    expect(mirrorKeys(style, "rtl")).toEqual({
      paddingRight: 4,
      marginLeft: 8,
      right: 0,
      borderTopRightRadius: 2,
      top: 1,
    });
  });

  it("isolates mixed-direction text and strips the marks", () => {
    expect(isolate("Omar")).toBe("⁨Omar⁩");
    expect(stripBidiControls(isolate("Omar"))).toBe("Omar");
  });
});

describe("formatting", () => {
  it("builds the format locale from UI language + region + digits (+ calendar)", () => {
    expect(resolveFormatLocale({ locale: "ar", region: "en-SA" })).toBe("ar-SA-u-nu-latn");
    expect(resolveFormatLocale({ locale: "en", region: "AE", digits: "arab" })).toBe(
      "en-AE-u-nu-arab",
    );
    expect(resolveFormatLocale({ locale: "ar", calendar: "islamic-umalqura" })).toBe(
      "ar-u-ca-islamic-umalqura-nu-latn",
    );
    expect(regionOf("en-AE")).toBe("AE");
    expect(regionOf("ar")).toBeNull();
    expect(regionOf("AE")).toBe("AE");
    expect(regionOf("zh-Hant-TW")).toBe("TW");
    expect(regionOf("ar-u-nu-arab")).toBeNull();
  });

  it("uses Western digits by default, even in Arabic", () => {
    const f = createFormatters({ locale: "ar", region: "ar-SA" });
    expect(f.number(1234.5)).toMatch(/1.?234/);
    expect(f.number(1234.5)).not.toMatch(ARABIC_INDIC);
    expect(createFormatters({ locale: "ar", digits: "arab" }).number(12)).toBe("١٢");
  });

  it("formats money from integer minor units with the domain rules", () => {
    const en = createFormatters({ locale: "en", region: "en-AE" });
    expect(en.money(money(3184650, "AED"))).toContain("31,846.50");
    expect(en.money(money(45000, "AED"))).not.toContain(".");
    // BHD has three minor digits.
    expect(en.money(money(12500, "BHD"))).toContain("12.5");
    const ar = createFormatters({ locale: "ar", region: "SA" });
    expect(ar.money(money(10000, "SAR"))).toContain("100");
    expect(ar.money(money(10000, "SAR"))).not.toMatch(ARABIC_INDIC);
  });

  it("formats dates in the scope's time zone, Gregorian or Hijri", () => {
    const d = new Date("2026-03-12T21:30:00Z");
    const dubai = createFormatters({ locale: "en", region: "AE", timeZone: "Asia/Dubai" });
    expect(dubai.date(d, { day: "numeric", month: "long", year: "numeric" })).toBe("13 March 2026");
    expect(dubai.time(d)).toMatch(/1:30/);
    const hijri = dubai.hijri(d, "long");
    expect(hijri).toMatch(/1447/);
    expect(hijri).toMatch(/AH/);
    const arHijri = createFormatters({
      locale: "ar",
      region: "SA",
      timeZone: "Asia/Riyadh",
      calendar: "islamic-umalqura",
    });
    expect(arHijri.date(d, "long")).toMatch(/1447/);
    expect(arHijri.date(d, "long")).toMatch(/رمضان/);
  });

  it("picks the relative-time unit from the distance", () => {
    expect(relativeUnit(-30_000)).toEqual({ value: -30, unit: "second" });
    expect(relativeUnit(2 * 3600_000)).toEqual({ value: 2, unit: "hour" });
    expect(relativeUnit(-86400_000)).toEqual({ value: -1, unit: "day" });
    expect(relativeUnit(10 * 86400_000)).toEqual({ value: 1, unit: "week" });
    const now = new Date("2026-03-12T12:00:00Z");
    const en = createFormatters({ locale: "en" });
    expect(en.relative(new Date("2026-03-11T12:00:00Z"), now)).toBe("yesterday");
    expect(en.relative(new Date("2026-03-12T14:00:00Z"), now)).toBe("in 2 hours");
    expect(createFormatters({ locale: "ar" }).relative(new Date("2026-03-11T12:00:00Z"), now)).toBe(
      "أمس",
    );
  });

  it("joins lists per language", () => {
    expect(createFormatters({ locale: "en" }).list(["A", "B", "C"])).toBe("A, B, and C");
    expect(createFormatters({ locale: "ar" }).list(["أ", "ب"])).toBe("أ وب");
  });
});

describe("translator", () => {
  const en = {
    "a.hello": "Hello {name}",
    "a.count": "{count, plural, one {# athlete} other {# athletes}}",
    "a.only": "English only",
    "scope.team.other": "Teams",
  };
  const ar = {
    "a.hello": "مرحبًا {name}",
    "a.count":
      "{count, plural, zero {لا رياضيين} one {رياضي واحد} two {رياضيان} few {# رياضيين} many {# رياضيًا} other {# رياضي}}",
    "scope.team.other": "فرق",
  };

  it("formats ICU arguments and Arabic plural categories", () => {
    const t = createTranslator({ locale: "ar-u-nu-latn", messages: ar, fallback: en });
    expect(t("a.hello", { name: "Omar" })).toBe("مرحبًا Omar");
    expect(t("a.count", { count: 0 })).toBe("لا رياضيين");
    expect(t("a.count", { count: 2 })).toBe("رياضيان");
    expect(t("a.count", { count: 5 })).toBe("5 رياضيين");
    expect(t("a.count", { count: 11 })).toBe("11 رياضيًا");
    expect(
      createTranslator({ locale: "ar-u-nu-arab", messages: ar })("a.count", { count: 5 }),
    ).toBe("٥ رياضيين");
  });

  it("resolves plurals without Intl.PluralRules (Hermes)", () => {
    const intl = Intl as { PluralRules?: typeof Intl.PluralRules };
    const real = intl.PluralRules;
    intl.PluralRules = undefined; // an engine without PluralRules
    try {
      const m = {
        inv: "{count, plural, =0 {none} one {# invoice open} other {# invoices open}}, {name}",
        ru: "{n, plural, one {# день} few {# дня} many {# дней} other {# дня}}",
      };
      const en = createTranslator({ locale: "en", messages: m });
      expect(en("inv", { count: 1, name: "A" })).toBe("1 invoice open, A");
      expect(en("inv", { count: 2, name: "A" })).toBe("2 invoices open, A");
      expect(en("inv", { count: 0, name: "A" })).toBe("none, A");
      const ru = createTranslator({ locale: "ru", messages: m });
      expect([1, 3, 5, 11, 21].map((n) => ru("ru", { n }))).toEqual([
        "1 день", "3 дня", "5 дней", "11 дней", "21 день",
      ]);
      const tAr = createTranslator({ locale: "ar-u-nu-latn", messages: ar });
      expect(tAr("a.count", { count: 2 })).toBe("رياضيان");
      expect(tAr("a.count", { count: 5 })).toBe("5 رياضيين");
    } finally {
      intl.PluralRules = real;
    }
  });

  it("falls back to the source catalog, then reports and returns the key", () => {
    const onMissing = vi.fn();
    const t = createTranslator({ locale: "ar", messages: ar, fallback: en, onMissing });
    expect(t("a.only")).toBe("English only");
    expect(t("a.nope")).toBe("a.nope");
    t("a.nope");
    expect(onMissing).toHaveBeenCalledTimes(1);
    expect(t.has("a.only")).toBe(true);
    expect(t.has("a.nope")).toBe(false);
    expect(t.dynamic("nav.x", "Fallback {n}", { n: 1 })).toBe("Fallback 1");
  });

  it("lets tenant overrides win", () => {
    const t = createTranslator({
      locale: "en",
      messages: en,
      overrides: { "scope.team.other": "Squads" },
    });
    expect(t("scope.team.other")).toBe("Squads");
  });

  it("pseudo-localises text but never arguments or plural syntax", () => {
    const t = createTranslator({ locale: "en", messages: en, pseudo: "accent" });
    const out = t("a.hello", { name: "Omar" });
    expect(out.startsWith("[Ĥéļļö Omar")).toBe(true);
    expect(out.endsWith("]")).toBe(true);
    expect(t("a.count", { count: 2 })).toMatch(/^\[2 áţĥļéţéš ~+\]$/);
    const bidi = createTranslator({ locale: "en", messages: en, pseudo: "bidi" })("a.hello", {
      name: "Omar",
    });
    expect(bidi).toBe("‮Hello‬ Omar");
    expect(pseudoLocalize("Save")).toBe("[Šáṽé ~]");
  });
});

describe("tenant label overrides", () => {
  const levels = [
    {
      key: "branch",
      label: "Campus",
      pluralLabel: "Campuses",
      defaultLabel: "Branch",
      defaultPluralLabel: "Branches",
    },
    {
      key: "team",
      label: "Team",
      pluralLabel: "Teams",
      defaultLabel: "Team",
      defaultPluralLabel: "Teams",
    },
    {
      key: "organization",
      label: "Club",
      pluralLabel: "Clubs",
      defaultLabel: "Organization",
      defaultPluralLabel: "Organizations",
      localized: { ar: { label: "نادٍ", pluralLabel: "أندية" } },
    },
  ];

  it("emits only renamed levels, preferring a localised rename", () => {
    expect(tenantLabelOverrides(levels, "en")).toEqual({
      "scope.branch.one": "Campus",
      "scope.branch.other": "Campuses",
      "scope.organization.one": "Club",
      "scope.organization.other": "Clubs",
    });
    expect(tenantLabelOverrides(levels, "ar")).toMatchObject({
      "scope.organization.one": "نادٍ",
      "scope.organization.other": "أندية",
      "scope.branch.one": "Campus",
    });
  });

  it("flows through catalog sentences that name a level", () => {
    const i18n = createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: ACADEMORIX_CATALOGS,
      locale: "en",
      overrides: tenantLabelOverrides(levels, "en"),
    });
    expect(i18n.t("scope.all", { levelPlural: i18n.t("scope.branch.other") })).toBe("All Campuses");
    expect(i18n.t("scope.count", { count: 3, level: "campus", levelPlural: "campuses" })).toBe(
      "3 campuses",
    );
  });
});

describe("createI18n with the Academorix definitions", () => {
  it("builds an Arabic instance: RTL, Western digits, region-aware formatting", () => {
    const i18n = createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: ACADEMORIX_CATALOGS,
      locale: "ar",
      region: "en-SA",
    });
    expect(i18n.dir).toBe("rtl");
    expect(i18n.formatLocale).toBe("ar-SA-u-nu-latn");
    expect(i18n.t("nav.item.athletes")).toBe("الرياضيون");
    expect(i18n.t("scope.count", { count: 4, level: "فرع", levelPlural: "فروع" })).toBe("فروع: 4");
  });

  it("builds a Russian instance: LTR, Western digits, one / few / many plural forms", () => {
    const i18n = createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: ACADEMORIX_CATALOGS,
      locale: "ru",
    });
    expect(i18n.dir).toBe("ltr");
    expect(i18n.t("console.goals.daysLeft", { count: 1 })).toBe("остался 1 день");
    expect(i18n.t("console.goals.daysLeft", { count: 3 })).toBe("осталось 3 дня");
    expect(i18n.t("console.goals.daysLeft", { count: 5 })).toBe("осталось 5 дней");
    expect(i18n.t("console.goals.daysLeft", { count: 21 })).toBe("остался 21 день");
    expect(i18n.t("console.goals.daysLeft", { count: 0 })).toBe("срок сегодня");
  });

  it("opts into Arabic-Indic digits per person", () => {
    const i18n = createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: ACADEMORIX_CATALOGS,
      locale: "ar",
      digits: "arab",
    });
    expect(i18n.format.number(2026)).toMatch(ARABIC_INDIC);
    expect(i18n.t("scope.count", { count: 4, level: "فرع", levelPlural: "فروع" })).toBe("فروع: ٤");
  });

  it("runs the bidi pseudo-locale right-to-left on the English catalog", () => {
    const i18n = createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: ACADEMORIX_CATALOGS,
      locale: "ar-XB",
    });
    expect(i18n.dir).toBe("rtl");
    expect(stripBidiControls(i18n.t("nav.item.athletes"))).toBe("Athletes");
    expect(i18n.formatLocale).toBe("en-u-nu-latn");
  });
});
