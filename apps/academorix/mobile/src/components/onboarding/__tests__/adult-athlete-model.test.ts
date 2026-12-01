import { describe, expect, it } from "vitest";

import { isAdultAthlete } from "../adult-athlete-model";

const NOW = new Date("2026-11-17T10:00:00.000Z");

describe("isAdultAthlete", () => {
  it("stays minor-safe until the date of birth loads", () => {
    expect(isAdultAthlete(undefined, NOW)).toBe(false);
    expect(isAdultAthlete(null, NOW)).toBe(false);
  });
  it("is false under 18 and true from the 18th birthday", () => {
    expect(isAdultAthlete("2010-05-01", NOW)).toBe(false);
    expect(isAdultAthlete("2008-11-18", NOW)).toBe(false);
    expect(isAdultAthlete("2008-11-17", NOW)).toBe(true);
    expect(isAdultAthlete("1990-01-01", NOW)).toBe(true);
  });
  it("fails closed on an unreadable date", () => {
    expect(isAdultAthlete("not-a-date", NOW)).toBe(false);
  });
});
