import { describe, expect, it } from "vitest";
import { academyToday } from "../datetime";

describe("academyToday (X11: the academy's day, not the browser's)", () => {
  // 21:30 UTC on 17 Nov is already 18 Nov in Dubai (UTC+4): the UAE gap the reviewer found.
  const late = new Date("2026-11-17T21:30:00Z");
  it("is the academy's calendar day in its zone", () => {
    expect(academyToday(late, "Asia/Dubai")).toBe("2026-11-18");
    expect(academyToday(late, "UTC")).toBe("2026-11-17");
    expect(academyToday(late, "America/New_York")).toBe("2026-11-17");
  });
  it("is a plain YYYY-MM-DD", () => {
    expect(academyToday(late, "Asia/Dubai")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
