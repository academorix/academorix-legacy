import { lessStrict, validateDefinition } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import defs from "./settings-definitions";
import {
  DEFAULT_SETTINGS,
  maxWeeklyHoursOf,
  minRestHoursOf,
  missingLocationOf,
  SETTING_KEYS,
} from "./settings-read";

type Def = (typeof defs)[keyof typeof defs];
const def = (key: string): Def => (defs as Record<string, Def>)[key]!;
const valid = (key: string, value: unknown) => def(key).validate?.(value, { parent: null }) ?? null;

describe("workforce settings: defaults and scopes", () => {
  it("every key the service reads is defined, with the default the service falls back to", () => {
    for (const key of Object.values(SETTING_KEYS)) expect(defs, key).toHaveProperty([key]);
    expect(Object.keys(defs).sort()).toEqual(Object.values(SETTING_KEYS).sort());
    expect(def("workforce.swaps.needApproval").default).toBe(DEFAULT_SETTINGS.needApproval);
    expect(def("workforce.clock.graceMinutes").default).toBe(15);
    expect(def("workforce.clock.earlyMinutes").default).toBe(30);
    expect(def("workforce.clock.placeRadiusMeters").default).toBe(150);
    expect(def("workforce.clock.missingLocation").default).toBe("flag");
    expect(def("workforce.leave.noticeDays").default).toBe(0);
    expect(def("workforce.rota.branchManagersSeeAll").default).toBe(true);
    expect(def("workforce.rota.minRestHours").default).toBe(11);
    expect(def("workforce.rota.maxWeeklyHours").default).toBe(48);
  });

  it("every key is set at platform and academy level, edited with workforce.manage, with labels", () => {
    for (const [key, d] of Object.entries(defs)) {
      expect(d.scopes, key).toEqual(["platform", "tenant"]);
      expect(d.permission, key).toEqual({ tenant: "workforce.manage" });
      expect(d.i18n.label, key).toBe(`setting.${key}`);
      expect(d.i18n.description, key).toBe(`setting.${key}.description`);
      expect(d.page, key).toBe("workforce");
    }
  });

  it("each definition passes the settings package's own checks", () => {
    for (const [key, d] of Object.entries(defs))
      expect(() => validateDefinition(d as never), key).not.toThrow();
  });
});

describe("workforce settings: bounds", () => {
  it("accepts whole numbers inside each range and refuses the rest", () => {
    const ranges: [string, number, number][] = [
      ["workforce.clock.graceMinutes", 0, 120],
      ["workforce.clock.earlyMinutes", 0, 240],
      ["workforce.clock.placeRadiusMeters", 50, 1000],
      ["workforce.leave.noticeDays", 0, 60],
      ["workforce.rota.minRestHours", 0, 24],
      ["workforce.rota.maxWeeklyHours", 1, 84],
    ];
    for (const [key, min, max] of ranges) {
      expect(valid(key, min), key).toBeNull();
      expect(valid(key, max), key).toBeNull();
      expect(valid(key, min - 1), key).not.toBeNull();
      expect(valid(key, max + 1), key).not.toBeNull();
      expect(valid(key, min + 0.5), key).not.toBeNull();
      expect(valid(key, "7"), key).not.toBeNull();
    }
  });

  it("the stored value outside its bounds falls back to the default (a bad row switches nothing off)", () => {
    expect(minRestHoursOf(25)).toBe(11);
    expect(minRestHoursOf(-1)).toBe(11);
    expect(minRestHoursOf(12.5)).toBe(11);
    expect(minRestHoursOf(14)).toBe(14);
    expect(maxWeeklyHoursOf(0)).toBe(48);
    expect(maxWeeklyHoursOf(85)).toBe(48);
    expect(maxWeeklyHoursOf("60")).toBe(48);
    expect(maxWeeklyHoursOf(40)).toBe(40);
    expect(missingLocationOf("anything else")).toBe("flag");
    expect(missingLocationOf("refuse")).toBe("refuse");
  });
});

describe("workforce settings: an academy may only tighten", () => {
  it("minRestHours: more rest is stricter, less is refused", () => {
    const kind = def("workforce.rota.minRestHours").stricterOnly?.kind;
    expect(kind).toBe("min");
    expect(lessStrict("min", 8, 11)).toBe(true);
    expect(lessStrict("min", 11, 11)).toBe(false);
    expect(lessStrict("min", 13, 11)).toBe(false);
  });

  it("maxWeeklyHours: fewer hours is stricter, more is refused", () => {
    const kind = def("workforce.rota.maxWeeklyHours").stricterOnly?.kind;
    expect(kind).toBe("max");
    expect(lessStrict("max", 60, 48)).toBe(true);
    expect(lessStrict("max", 48, 48)).toBe(false);
    expect(lessStrict("max", 40, 48)).toBe(false);
  });

  it("missingLocation: refuse is stricter than flag, listed strictest first", () => {
    const d = def("workforce.clock.missingLocation");
    expect(d.stricterOnly?.kind).toBe("rank");
    const rank = (d.ui?.options ?? []).map((o) => o.id);
    expect(rank).toEqual(["refuse", "flag"]);
    expect(lessStrict("rank", "flag", "refuse", rank)).toBe(true);
    expect(lessStrict("rank", "refuse", "flag", rank)).toBe(false);
  });

  it("branchManagersSeeAll: lockable, so Ops can lock the narrow choice", () => {
    expect(def("workforce.rota.branchManagersSeeAll").lockable).toBe(true);
    // Not stricter-only: the stricter choice is `false`, which "true" can't express.
    expect(def("workforce.rota.branchManagersSeeAll").stricterOnly).toBeUndefined();
  });

  it("the rest of the keys carry no tighten-only rule or lock", () => {
    for (const key of [
      "workforce.swaps.needApproval",
      "workforce.clock.graceMinutes",
      "workforce.clock.earlyMinutes",
      "workforce.clock.placeRadiusMeters",
      "workforce.leave.noticeDays",
    ]) {
      expect(def(key).stricterOnly, key).toBeUndefined();
      expect(def(key).lockable, key).toBeUndefined();
    }
  });
});
