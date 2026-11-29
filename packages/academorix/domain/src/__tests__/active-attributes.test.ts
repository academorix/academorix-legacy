import { describe, expect, it } from "vitest";

import {
  activeAttributes,
  normalizeActiveAttributeKeys,
  overallRating,
  sport,
  validateActiveAttributeKeys,
  type TenantSport,
} from "../index";

const overlay = (keys?: string[]): TenantSport[] => [
  { sportKey: "football", enabled: true, activeAttributeKeys: keys },
];

describe("active attribute subset", () => {
  it("no subset means every attribute, in registry order", () => {
    expect(activeAttributes("football")).toEqual(sport("football").attributeSet.attributes);
    expect(activeAttributes("football", overlay())).toHaveLength(
      sport("football").attributeSet.attributes.length,
    );
  });

  it("a subset hides the rest and keeps registry order", () => {
    expect(activeAttributes("football", overlay(["sho", "pac"])).map((a) => a.key)).toEqual([
      "pac",
      "sho",
    ]);
  });

  it("validates keys against the sport's attribute set", () => {
    expect(validateActiveAttributeKeys("football", ["pac"])).toBeNull();
    expect(validateActiveAttributeKeys("football", ["free50"])).toMatch(/free50/);
    expect(validateActiveAttributeKeys("football", [])).not.toBeNull();
  });

  it("normalises to registry order and drops a subset that covers everything", () => {
    expect(normalizeActiveAttributeKeys("football", ["sho", "pac", "pac"])).toEqual(["pac", "sho"]);
    const all = sport("football").attributeSet.attributes.map((a) => a.key);
    expect(normalizeActiveAttributeKeys("football", [...all].reverse())).toBeUndefined();
  });

  it("overallRating counts only active ratings", () => {
    const values = { pac: 80, sho: 60 };
    expect(overallRating("football", values)).toBe(70);
    expect(overallRating("football", values, overlay(["pac"]))).toBe(80);
  });
});
