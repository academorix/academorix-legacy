import { describe, expect, it } from "vitest";

import { privateCancelWindow } from "./private-sessions";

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
