import { describe, expect, it } from "vitest";

import { eraseDue } from "./erasure-rules";

describe("tenant erasure rules", () => {
  const at = new Date("2026-11-14T00:00:00Z");

  it("is due only for a closing academy past its date", () => {
    expect(eraseDue("closing", at, at)).toBe(true);
    expect(eraseDue("closing", at, new Date("2026-11-13T23:59:59Z"))).toBe(false);
    expect(eraseDue("active", at, at)).toBe(false);
    expect(eraseDue("closing", null, at)).toBe(false);
  });
});
