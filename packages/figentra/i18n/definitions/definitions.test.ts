import { describe, expect, it } from "vitest";

import { createI18n } from "../src/core/i18n";
import { stripBidiControls } from "../src/core/rtl";
import { tenantLabelOverrides } from "../src/core/tenant-labels";
import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "./index";

const ARABIC_INDIC = /[٠-٩]/;

describe("tenant label overrides in the Academorix catalogs", () => {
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
