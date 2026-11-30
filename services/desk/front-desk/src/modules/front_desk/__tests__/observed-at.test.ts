import { describe, expect, it } from "vitest";
import { observedAtOrNow } from "../actions/reception.action";

describe("observedAtOrNow (offline check-in time)", () => {
  const now = Date.parse("2026-10-15T10:00:00Z");
  it("defaults to now", () => expect(observedAtOrNow(undefined, now).getTime()).toBe(now));
  it("accepts 12 h back and 5 min ahead", () => {
    expect(observedAtOrNow("2026-10-14T22:00:00Z", now).toISOString()).toBe(
      "2026-10-14T22:00:00.000Z",
    );
    expect(observedAtOrNow("2026-10-15T10:05:00Z", now).getTime()).toBe(now + 300_000);
  });
  it("refuses older, later or malformed times", () => {
    for (const bad of ["2026-10-14T21:59:59Z", "2026-10-15T10:05:01Z", "nope"])
      expect(() => observedAtOrNow(bad, now)).toThrow();
  });
});
