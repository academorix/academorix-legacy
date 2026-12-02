import { describe, expect, it } from "vitest";

import {
  normFor,
  normOverrides,
  normTable,
  rateAgainstNorm,
  validateNormRows,
  type NormRow,
} from "../norms";

const sprint = (age: number, p: [number, number, number, number, number]): NormRow => ({
  testKey: "sprint_20m",
  gender: "male",
  age,
  p10: p[0],
  p25: p[1],
  p50: p[2],
  p75: p[3],
  p90: p[4],
});

describe("tenant-editable norm tables", () => {
  const own = sprint(12, [5, 4.5, 4, 3.5, 3]);
  const overrides = normOverrides({ sprint_20m: [own] });

  it("an academy row replaces the coded row for that test, gender and age only", () => {
    expect(normFor("sprint_20m", "male", 12.7, overrides)).toBe(own);
    expect(normFor("sprint_20m", "female", 12, overrides)).toEqual(
      normFor("sprint_20m", "female", 12),
    );
    expect(normFor("sprint_20m", "male", 13, overrides)).toEqual(normFor("sprint_20m", "male", 13));
    const table = normTable("sprint_20m", overrides);
    expect(table).toHaveLength(24);
    expect(table.filter((r) => r === own)).toHaveLength(1);
  });

  it("percentiles rate against the academy's row", () => {
    expect(rateAgainstNorm("sprint_20m", "male", 12, 4, overrides)?.percentile).toBe(50);
    expect(rateAgainstNorm("sprint_20m", "male", 12, 3, overrides)?.percentile).toBe(90);
  });

  it("accepts ordered rows and rejects bad ones", () => {
    expect(validateNormRows("sprint_20m", [own])).toBeNull();
    expect(validateNormRows("sprint_20m", [])).toBeNull();
    // times must get smaller towards P90
    expect(validateNormRows("sprint_20m", [sprint(12, [3, 3.5, 4, 4.5, 5])])).toMatch(/smaller/);
    expect(validateNormRows("sprint_20m", [own, own])).toMatch(/twice/);
    expect(validateNormRows("sprint_20m", [sprint(6, [5, 4.5, 4, 3.5, 3])])).toMatch(/Ages/);
    expect(validateNormRows("sprint_20m", [sprint(12, [5, 4.5, 0, 3.5, 3])])).toMatch(/positive/);
    expect(validateNormRows("vertical_jump", [own])).toMatch(/this test/);
    // higher-is-better tests rise towards P90
    const jump = { ...own, testKey: "vertical_jump" as const };
    expect(validateNormRows("vertical_jump", [jump])).toMatch(/bigger/);
  });
});
