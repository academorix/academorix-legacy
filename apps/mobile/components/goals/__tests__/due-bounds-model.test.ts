import { describe, expect, it } from "vitest";

import { dueBounds } from "../due-bounds-model";

describe("dueBounds", () => {
  it("gives calendar-day strings", () => {
    const b = dueBounds(new Date(2026, 10, 17, 12));
    expect(b.today).toBe("2026-11-17");
    expect(b.tomorrow).toBe("2026-11-18");
    expect(b.maxDue).toBe("2027-12-22");
  });

  it("crosses a month end", () => {
    expect(dueBounds(new Date(2026, 10, 30, 12)).tomorrow).toBe("2026-12-01");
  });
});
