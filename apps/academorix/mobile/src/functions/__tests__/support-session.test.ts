import { describe, expect, it, vi } from "vitest";

import {
  clearSupportToken,
  formatCountdown,
  isSupportSessionEnded,
  onSupportSessionEnded,
  peekSupportToken,
  reportRequestError,
  supportEnterPathOf,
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

describe("supportEnterPathOf (ACA-2989: the token rides in the fragment)", () => {
  const TOKEN = "eyJhbGciOi.payload-part_1.sig~part";

  it("opens the bare route and holds the token in memory, never in the path or query", () => {
    clearSupportToken();
    const next = supportEnterPathOf(`academorix://support/enter#token=${TOKEN}`);
    expect(next).toBe("/support/enter");
    expect(next).not.toContain(TOKEN);
    expect(next).not.toContain("?");
    expect(next).not.toContain("#");
    expect(peekSupportToken()).toBe(TOKEN);
    clearSupportToken();
    expect(peekSupportToken()).toBeNull();
  });

  it("reads a percent-encoded fragment value and ignores other fragment keys", () => {
    clearSupportToken();
    expect(supportEnterPathOf("academorix://support/enter/#a=1&token=abc%2Edef")).toBe(
      "/support/enter",
    );
    expect(peekSupportToken()).toBe("abc.def");
    clearSupportToken();
  });

  it("never leaves a token in the rewritten route for any form it matches", () => {
    for (const link of [
      `academorix://support/enter#token=${TOKEN}`,
      `ACADEMORIX://support/enter/#token=${TOKEN}`,
      `academorix://support/enter?x=1#token=${TOKEN}`,
    ]) {
      clearSupportToken();
      const next = supportEnterPathOf(link);
      expect(next, link).toBe("/support/enter");
      expect(next, link).not.toContain(TOKEN);
    }
    clearSupportToken();
  });

  it("opens the route with nothing held when the fragment has no usable token", () => {
    for (const link of [
      "academorix://support/enter#",
      "academorix://support/enter#token=",
      "academorix://support/enter#token=a%20b",
      "academorix://support/enter#token=%E0%A4%A",
      `academorix://support/enter#token=${"x".repeat(4097)}`,
    ]) {
      clearSupportToken();
      expect(supportEnterPathOf(link), link).toBe("/support/enter");
      expect(peekSupportToken(), link).toBeNull();
    }
  });

  it("leaves the older query form and every other link alone", () => {
    clearSupportToken();
    expect(supportEnterPathOf(`academorix://support/enter?token=${TOKEN}`)).toBeNull();
    expect(supportEnterPathOf("academorix://support/other#token=abc")).toBeNull();
    expect(supportEnterPathOf("https://academorix.com/support/enter#token=abc")).toBeNull();
    expect(supportEnterPathOf("/support/enter")).toBeNull();
    expect(peekSupportToken()).toBeNull();
  });

  it("forgets a held token after its short life", () => {
    clearSupportToken();
    supportEnterPathOf(`academorix://support/enter#token=${TOKEN}`);
    expect(peekSupportToken(Date.now() + 61_000)).toBeNull();
    clearSupportToken();
  });
});
