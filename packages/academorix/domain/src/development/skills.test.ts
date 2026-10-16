import { describe, expect, it } from "vitest";

import { sport } from "../sports";
import { SKILL_CATEGORIES, skillProfile } from "./skills";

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
