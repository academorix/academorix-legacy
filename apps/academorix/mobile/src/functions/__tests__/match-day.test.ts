import { describe, expect, it } from "vitest";

import { isMatchDay } from "../match-day.function";

const at = (h: number, m = 0) => new Date(2026, 9, 24, h, m).toISOString();
const now = new Date(2026, 9, 24, 9, 0);
const match = {
  kind: "match" as const,
  status: "scheduled" as const,
  startsAt: at(16),
  endsAt: at(18),
};

describe("isMatchDay (spec 057 A6)", () => {
  it("is a match today that hasn't ended", () => {
    expect(isMatchDay(match, now)).toBe(true);
    expect(isMatchDay(match, new Date(2026, 9, 24, 18, 1))).toBe(false);
  });
  it("is never a training, a cancelled match or another day", () => {
    expect(isMatchDay({ ...match, kind: "training" as const }, now)).toBe(false);
    expect(isMatchDay({ ...match, status: "cancelled" as const }, now)).toBe(false);
    expect(isMatchDay(match, new Date(2026, 9, 23, 9, 0))).toBe(false);
  });
});
