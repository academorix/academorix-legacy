import { describe, expect, it } from "vitest";

import { eraseAfter, eraseDue, nameConfirmed } from "./closure-rules";

describe("tenant closure rules", () => {
  const now = new Date("2026-10-15T00:00:00Z");

  it("starts erasure 30 days after the request", () => {
    expect(eraseAfter(now).toISOString()).toBe("2026-11-14T00:00:00.000Z");
  });

  it("matches the typed academy name loosely on case and spacing only", () => {
    expect(nameConfirmed("  elite academy ", "Elite Academy")).toBe(true);
    expect(nameConfirmed("Elite", "Elite Academy")).toBe(false);
  });

  it("is due only for a closing academy past its date", () => {
    const at = eraseAfter(now);
    expect(eraseDue("closing", at, at)).toBe(true);
    expect(eraseDue("closing", at, now)).toBe(false);
    expect(eraseDue("active", at, at)).toBe(false);
    expect(eraseDue("closing", null, at)).toBe(false);
  });
});
