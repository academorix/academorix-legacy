import { describe, expect, it } from "vitest";

import { sport } from "../../sports/sports";
import { SKILL_CATEGORIES, skillProfile, skillSummary } from "../skills";

describe("skillProfile", () => {
  const attrs = sport("football").attributeSet.attributes;
  const p = skillProfile(
    attrs,
    [
      { at: "2026-03-01", values: { pac: 60, sho: 60, def: 50 } },
      { at: "2026-01-01", values: { pac: 50, sho: 50, def: 50 } },
    ],
    { sho: 80 },
  );
  it("always returns the four categories", () => {
    expect(p.map((c) => c.category)).toEqual([...SKILL_CATEGORIES]);
  });
  it("reads current, previous, target, trend and history", () => {
    const tech = p.find((c) => c.category === "technical")!;
    expect(tech).toMatchObject({ current: 60, previous: 50, target: 80, trend: "improving" });
    expect(tech.history).toHaveLength(2);
    expect(p.find((c) => c.category === "tactical")!.trend).toBe("steady");
    expect(p.find((c) => c.category === "mental")!.current).toBeNull();
  });
});

describe("skillSummary", () => {
  const attrs = sport("football").attributeSet.attributes;
  const up = skillProfile(attrs, [
    { at: "2026-01-01", values: { pac: 50, sho: 50 } },
    { at: "2026-03-01", values: { pac: 60, sho: 70 } },
  ]);
  const once = skillProfile(attrs, [{ at: "2026-02-01", values: { pac: 40, sho: 40 } }]);
  const s = skillSummary([up, once, []]);
  it("always returns the four categories", () => {
    expect(s.map((c) => c.category)).toEqual([...SKILL_CATEGORIES]);
  });
  it("averages current over everyone rated and previous over those rated twice", () => {
    const tech = s.find((c) => c.category === "technical")!;
    const upTech = up.find((c) => c.category === "technical")!;
    const onceTech = once.find((c) => c.category === "technical")!;
    expect(tech.rated).toBe(2);
    expect(tech.current).toBe(Math.round(((upTech.current! + onceTech.current!) / 2) * 10) / 10);
    expect(tech.previous).toBe(upTech.previous);
    expect(tech.improving).toBe(1);
  });
  it("leaves an unrated category empty", () => {
    expect(s.find((c) => c.category === "mental")).toMatchObject({
      rated: 0,
      current: null,
      previous: null,
      improving: 0,
    });
  });
});
