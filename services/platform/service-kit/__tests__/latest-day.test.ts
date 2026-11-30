import { describe, expect, it } from "vitest";

import { latestDayAnywhere } from "../latest-day";

describe("latestDayAnywhere (X11(a))", () => {
  it("is already the Gulf's new day while UTC is still on the old one", () => {
    // 21:30 UTC on 18 Nov is 01:30 on 19 Nov in Dubai: 19 Nov is allowed.
    const now = Date.parse("2026-11-18T21:30:00Z");
    expect(latestDayAnywhere(now) >= "2026-11-19").toBe(true);
  });
  it("still refuses a date after the latest day anywhere", () => {
    const now = Date.parse("2026-11-18T00:00:00Z");
    expect(latestDayAnywhere(now)).toBe("2026-11-18");
    expect("2026-11-19" > latestDayAnywhere(now)).toBe(true);
  });
});
