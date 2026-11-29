import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { academyToday } from "../datetime";

describe("academyToday (X11: the academy's day, not the browser's)", () => {
  // 21:30 UTC on 17 Nov is already 18 Nov in Dubai (UTC+4): the UAE gap the reviewer found.
  const late = new Date("2026-11-17T21:30:00Z");
  it("is the academy's calendar day in its zone", () => {
    assert.equal(academyToday(late, "Asia/Dubai"), "2026-11-18");
    assert.equal(academyToday(late, "UTC"), "2026-11-17");
    assert.equal(academyToday(late, "America/New_York"), "2026-11-17");
  });
  it("is a plain YYYY-MM-DD", () => {
    assert.match(academyToday(late, "Asia/Dubai"), /^\d{4}-\d{2}-\d{2}$/);
  });
});
