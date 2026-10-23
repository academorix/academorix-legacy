import { describe, expect, it } from "vitest";

import { privateCancelWindow, privateSlotCandidates } from "./private-sessions";

const start = new Date("2026-11-02T16:00:00Z");
const at = (iso: string) => new Date(iso);

describe("privateCancelWindow", () => {
  it("is free well before the cutoff", () => {
    expect(privateCancelWindow(start, at("2026-11-01T09:00:00Z"), 24)).toBe("free");
  });
  it("is still free exactly at the cutoff (window edge)", () => {
    expect(privateCancelWindow(start, at("2026-11-01T16:00:00Z"), 24)).toBe("free");
  });
  it("is late one millisecond after the cutoff (window edge)", () => {
    expect(privateCancelWindow(start, at("2026-11-01T16:00:00.001Z"), 24)).toBe("late");
  });
  it("is late just before the start", () => {
    expect(privateCancelWindow(start, at("2026-11-02T15:59:59.999Z"), 24)).toBe("late");
  });
  it("has started at the start instant", () => {
    expect(privateCancelWindow(start, start, 24)).toBe("started");
  });
  it("treats 0 hours as free right up to the start", () => {
    expect(privateCancelWindow(start, at("2026-11-02T15:59:59Z"), 0)).toBe("free");
  });
});

describe("privateSlotCandidates", () => {
  // 2026-11-02 is a Monday; Dubai is UTC+4.
  const monday = [{ weekday: 1, from: "16:00", to: "17:30" }];
  it("lists the starts that fit the window, in the academy's zone, earliest first", () => {
    expect(
      privateSlotCandidates(monday, 60, at("2026-11-02T08:10:00Z"), "Asia/Dubai", { days: 1 }),
    ).toEqual(["2026-11-02T12:00:00.000Z", "2026-11-02T12:30:00.000Z"]);
  });
  it("skips starts already past and respects the limit", () => {
    expect(
      privateSlotCandidates(monday, 30, at("2026-11-02T12:10:00Z"), "Asia/Dubai", {
        days: 1,
        limit: 1,
      }),
    ).toEqual(["2026-11-02T12:30:00.000Z"]);
  });
  it("is empty without windows", () => {
    expect(privateSlotCandidates([], 60, start, "Asia/Dubai")).toEqual([]);
  });
});
