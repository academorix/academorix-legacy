import { describe, expect, it } from "vitest";

import { nextPastRange, pastCutoffIso } from "../schedule-range-model";

describe("pastCutoffIso", () => {
  it("floors to the minute", () => {
    expect(pastCutoffIso(Date.parse("2026-11-17T09:30:45.678Z"))).toBe("2026-11-17T09:30:00.000Z");
  });

  it("keeps an exact minute as it is", () => {
    expect(pastCutoffIso(Date.parse("2026-11-17T09:30:00.000Z"))).toBe("2026-11-17T09:30:00.000Z");
  });

  it("is stable inside one minute", () => {
    expect(pastCutoffIso(Date.parse("2026-11-17T09:30:01Z"))).toBe(
      pastCutoffIso(Date.parse("2026-11-17T09:30:59Z")),
    );
  });
});

describe("nextPastRange", () => {
  const T0 = Date.UTC(2026, 10, 17, 12, 0, 30);
  const first = { key: "a", to: pastCutoffIso(T0) };

  it("keeps the range while the query inputs are the same", () => {
    expect(nextPastRange(first, "a", T0 + 5 * 60_000)).toBe(first);
  });

  it("takes a fresh end when any input changes (day, tab, month, filter or view)", () => {
    const later = T0 + 3 * 60_000;
    const next = nextPastRange(first, "b", later);
    expect(next).toEqual({ key: "b", to: pastCutoffIso(later) });
    expect(next).not.toBe(first);
  });
});
