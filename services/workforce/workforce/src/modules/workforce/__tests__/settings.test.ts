import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkValue } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import defs from "../functions/settings-definitions.function";
import {
  branchManagersSeeAllOf,
  credentialRuleOf,
  DEFAULT_SETTINGS,
  earlyMinutesOf,
  firstAiderRuleOf,
  graceMinutesOf,
  maxWeeklyHoursOf,
  minRestHoursOf,
  missingLocationOf,
  needApprovalOf,
  noticeDaysOf,
  placeRadiusOf,
  restRuleOf,
  safeguardingLeadRuleOf,
  SETTING_KEYS,
} from "../listeners/settings-read.listener";

/*
 * ACA-1965, the workforce settings: the registry and the reader agree on keys and defaults, the
 * bounds refuse a value that would switch a check off, every stored value outside its bounds
 * falls back to the default, and every label is translated in en, ar and ru.
 */

const LOCALES = join(__dirname, "../../../../../../../packages/figentra/i18n/assets/lang");
const catalogue = (lang: string): Record<string, string> =>
  JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), "utf8")) as Record<string, string>;

describe("workforce settings registry", () => {
  it("the reader's keys are exactly the registry's, and the defaults match", () => {
    expect(Object.keys(defs).sort()).toEqual(Object.values(SETTING_KEYS).sort());
    for (const [name, key] of Object.entries(SETTING_KEYS))
      expect({ key, value: defs[key].default }).toEqual({
        key,
        value: DEFAULT_SETTINGS[name as keyof typeof DEFAULT_SETTINGS],
      });
  });

  it("every setting is the academy's, edited with workforce.manage, on the workforce page", () => {
    for (const d of Object.values(defs)) {
      expect(d.module).toBe("workforce");
      expect(d.scopes).toEqual(["platform", "tenant"]);
      expect(d.permission).toEqual({ tenant: "workforce.manage" });
      expect(d.page).toBe("workforce");
      expect(d.sensitivity).toBe("public");
    }
  });

  it("the number bounds hold, so no value can switch a check off", () => {
    const bounds: [string, number, number][] = [
      [SETTING_KEYS.graceMinutes, 0, 120],
      [SETTING_KEYS.earlyMinutes, 0, 240],
      [SETTING_KEYS.placeRadiusMeters, 50, 1000],
      [SETTING_KEYS.noticeDays, 0, 60],
    ];
    for (const [key, min, max] of bounds) {
      const d = defs[key as keyof typeof defs];
      for (const ok of [min, max]) {
        expect(d.validate?.(ok, { parent: null }), `${key}=${ok}`).toBeNull();
        expect(checkValue(d, ok), `${key}=${ok}`).toBeNull();
      }
      for (const bad of [min - 1, max + 1, min + 0.5, "10", null])
        expect(d.validate?.(bad, { parent: null }), `${key}=${String(bad)}`).not.toBeNull();
    }
  });

  it("missing location is flag or refuse, the academy may only pick the stricter", () => {
    const d = defs[SETTING_KEYS.missingLocation];
    expect(checkValue(d, "flag")).toBeNull();
    expect(checkValue(d, "refuse")).toBeNull();
    expect(checkValue(d, "ignore")).not.toBeNull();
    expect(d.stricterOnly).toEqual({ kind: "rank" });
    expect(d.ui?.options?.[0]?.id).toBe("refuse");
  });

  it("the publish rules follow the CTO ruling: credential and safeguarding lead block, first aider and rest (10 h) warn", () => {
    const rules = [
      [SETTING_KEYS.credentialRule, "block"],
      [SETTING_KEYS.safeguardingLeadRule, "block"],
      [SETTING_KEYS.firstAiderRule, "warn"],
      [SETTING_KEYS.restRule, "warn"],
    ] as const;
    for (const [key, def] of rules) {
      const d = defs[key];
      expect(d.default, key).toBe(def);
      expect(checkValue(d, "block"), key).toBeNull();
      expect(checkValue(d, "warn"), key).toBeNull();
      expect(checkValue(d, "off"), key).not.toBeNull();
      // An academy may only pick the stricter "block".
      expect(d.stricterOnly, key).toEqual({ kind: "rank" });
      expect(d.ui?.options?.[0]?.id, key).toBe("block");
    }
    expect(defs[SETTING_KEYS.minRestHours].default).toBe(10);
  });

  it("the branch managers' reach can be locked by Ops", () => {
    expect(defs[SETTING_KEYS.branchManagersSeeAll].lockable).toBe(true);
    expect(checkValue(defs[SETTING_KEYS.needApproval], "yes")).not.toBeNull();
  });

  it("every label, description and option has real en, ar and ru wording", () => {
    const keys = Object.values(defs).flatMap((d) => [
      d.i18n.label,
      ...(d.i18n.description ? [d.i18n.description] : []),
      ...(d.ui?.options ?? []).map((o) => o.i18n),
    ]);
    const en = catalogue("en");
    for (const lang of ["en", "ar", "ru"]) {
      const c = catalogue(lang);
      for (const k of keys) {
        expect(typeof c[k], `${lang} ${k}`).toBe("string");
        expect(c[k]!.trim().length, `${lang} ${k}`).toBeGreaterThan(0);
        expect(lang === "en" ? undefined : c[k], `${lang} ${k} is not the English text`).not.toBe(
          en[k],
        );
      }
    }
  });
});

describe("workforce settings reader", () => {
  it("a value inside the bounds is used as is", () => {
    expect(needApprovalOf(false)).toBe(false);
    expect(graceMinutesOf(0)).toBe(0);
    expect(graceMinutesOf(120)).toBe(120);
    expect(earlyMinutesOf(240)).toBe(240);
    expect(placeRadiusOf(50)).toBe(50);
    expect(placeRadiusOf(1000)).toBe(1000);
    expect(noticeDaysOf(60)).toBe(60);
    expect(missingLocationOf("refuse")).toBe("refuse");
    expect(branchManagersSeeAllOf(false)).toBe(false);
    expect(minRestHoursOf(24)).toBe(24);
    expect(maxWeeklyHoursOf(1)).toBe(1);
    expect(credentialRuleOf("warn")).toBe("warn");
    expect(firstAiderRuleOf("block")).toBe("block");
  });

  it("a stored value outside the bounds falls back to the default, never to a weaker check", () => {
    for (const v of [null, undefined, "true", 1, {}]) {
      expect(needApprovalOf(v)).toBe(true);
      expect(branchManagersSeeAllOf(v)).toBe(true);
    }
    for (const v of [null, undefined, -1, 1.5, "15", 121]) expect(graceMinutesOf(v)).toBe(15);
    for (const v of [null, -1, 241, 2.5]) expect(earlyMinutesOf(v)).toBe(30);
    for (const v of [null, 0, 49, 1001, 150.5, "150"]) expect(placeRadiusOf(v)).toBe(150);
    for (const v of [null, -1, 61, 0.5]) expect(noticeDaysOf(v)).toBe(0);
    for (const v of [null, undefined, "REFUSE", "ignore", 1])
      expect(missingLocationOf(v)).toBe("flag");
    for (const v of [null, -1, 25, 9.5]) expect(minRestHoursOf(v)).toBe(10);
    for (const v of [null, 0, 85]) expect(maxWeeklyHoursOf(v)).toBe(48);
    // An unknown stored rule is the ruling's own choice, never a weaker one.
    for (const v of [null, undefined, "off", "BLOCK", 1]) {
      expect(credentialRuleOf(v)).toBe("block");
      expect(safeguardingLeadRuleOf(v)).toBe("block");
      expect(firstAiderRuleOf(v)).toBe("warn");
      expect(restRuleOf(v)).toBe("warn");
    }
  });
});
