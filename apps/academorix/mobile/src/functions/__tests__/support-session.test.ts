import { describe, expect, it, vi } from "vitest";

import {
  formatCountdown,
  isSupportSessionEnded,
  onSupportSessionEnded,
  reportRequestError,
  supportTokenFrom,
} from "../support-session.function";

describe("isSupportSessionEnded (criterion 2.5)", () => {
  it("matches only unauthenticated + 'support access ended'", () => {
    expect(
      isSupportSessionEnded({ code: "unauthenticated", message: "support access ended" }),
    ).toBe(true);
    expect(
      isSupportSessionEnded({ code: "unauthenticated", message: "invalid or missing credentials" }),
    ).toBe(false);
    expect(isSupportSessionEnded({ code: "not_found", message: "support access ended" })).toBe(
      false,
    );
    expect(isSupportSessionEnded(null)).toBe(false);
    expect(isSupportSessionEnded("support access ended")).toBe(false);
  });
});

describe("supportTokenFrom (criterion 3.8)", () => {
  it("accepts a plain token and the first of a repeated param", () => {
    expect(supportTokenFrom(" abc.DEF-123 ")).toBe("abc.DEF-123");
    expect(supportTokenFrom(["first", "second"])).toBe("first");
  });
  it("refuses empty, oversized or whitespace-bearing values", () => {
    expect(supportTokenFrom(undefined)).toBeNull();
    expect(supportTokenFrom("   ")).toBeNull();
    expect(supportTokenFrom("a b")).toBeNull();
    expect(supportTokenFrom("a\nb")).toBeNull();
    expect(supportTokenFrom("x".repeat(4097))).toBeNull();
  });
});

describe("formatCountdown (criterion 3.2)", () => {
  const now = Date.parse("2026-10-04T10:00:00Z");
  it("shows H:MM:SS from an hour up and M:SS below", () => {
    expect(formatCountdown("2026-10-04T11:02:03Z", now)).toBe("1:02:03");
    expect(formatCountdown("2026-10-04T10:05:09Z", now)).toBe("5:09");
  });
  it("floors at 0:00 once the expiry passed or the date is unreadable", () => {
    expect(formatCountdown("2026-10-04T09:00:00Z", now)).toBe("0:00");
    expect(formatCountdown("not a date", now)).toBe("0:00");
  });
});

describe("reportRequestError", () => {
  it("notifies listeners for an ended session only, and unsubscribes", () => {
    const listener = vi.fn();
    const off = onSupportSessionEnded(listener);
    reportRequestError({ code: "unavailable", message: "Network error" });
    expect(listener).not.toHaveBeenCalled();
    reportRequestError({ code: "unauthenticated", message: "support access ended" });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    reportRequestError({ code: "unauthenticated", message: "support access ended" });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
