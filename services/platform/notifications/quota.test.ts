import { describe, expect, it } from "vitest";
import { overQuota, unmetered } from "./quota";

describe("managed quota", () => {
  it("blocks at the plan's limit, not before", () => {
    expect(overQuota(999, 1000)).toBe(false);
    expect(overQuota(1000, 1000)).toBe(true);
  });

  it("an unlimited plan never blocks", () => {
    expect(overQuota(1_000_000, null)).toBe(false);
  });

  it("child-safety kinds are never metered; everything else, and a digest, is", () => {
    const k = (category: string, kind: string) => ({ category, kind }) as never;
    expect(unmetered(k("safeguarding", "emergency_alert"))).toBe(true);
    expect(unmetered(k("safeguarding", "pickup_notice"))).toBe(true);
    expect(unmetered(k("safeguarding", "concern_raised"))).toBe(true);
    expect(unmetered(k("staff", "incident_reported_staff"))).toBe(true);
    expect(unmetered(k("schedule", "session_changed"))).toBe(false);
    expect(unmetered(k("marketing", "promotion"))).toBe(false);
    expect(unmetered(k("payments", "payment_failed"))).toBe(false);
    expect(unmetered(k("account", "new_sign_in"))).toBe(false);
    expect(unmetered(null)).toBe(false);
  });
});
