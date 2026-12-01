import { describe, expect, it } from "vitest";

import {
  historyCountryOf,
  historyMethodOf,
  historyOutcomeOf,
  historySince,
  SIGN_IN_HISTORY_DAYS,
  wrongPasswordOutcome,
} from "../actions/sign-in-history-rule";

/* ACA-2771: the pure rules of the personal sign-in history (run on the box). */

describe("the personal sign-in history", () => {
  it("shows the last 90 days", () => {
    const now = Date.parse("2026-11-29T00:00:00Z");
    expect(SIGN_IN_HISTORY_DAYS).toBe(90);
    expect(now - historySince(now).getTime()).toBe(90 * 86_400_000);
  });

  it("keeps a method word only when it is one", () => {
    expect(historyMethodOf("passkey")).toBe("passkey");
    expect(historyMethodOf("sso")).toBe("sso");
    expect(historyMethodOf("other")).toBeNull();
    expect(historyMethodOf(null)).toBeNull();
    expect(historyMethodOf(7)).toBeNull();
  });

  it("reads an outcome word, and an older row without one as a sign-in", () => {
    expect(historyOutcomeOf("password_failed")).toBe("password_failed");
    expect(historyOutcomeOf("locked")).toBe("locked");
    expect(historyOutcomeOf(null)).toBe("succeeded");
    expect(historyOutcomeOf("weird")).toBe("succeeded");
  });

  it("keeps a country code only when it is one (never a city or an address)", () => {
    expect(historyCountryOf("AE")).toBe("AE");
    expect(historyCountryOf("XX")).toBeNull();
    expect(historyCountryOf("T1")).toBeNull();
    expect(historyCountryOf("Dubai")).toBeNull();
    expect(historyCountryOf(null)).toBeNull();
  });

  it("the try that paused password sign-in reads locked", () => {
    expect(wrongPasswordOutcome(1, 5)).toBe("password_failed");
    expect(wrongPasswordOutcome(4, 5)).toBe("password_failed");
    expect(wrongPasswordOutcome(5, 5)).toBe("locked");
    expect(wrongPasswordOutcome(0, 5)).toBe("password_failed");
  });
});
