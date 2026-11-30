import { isBillingExemptNotice, TEXT_POLICY, type NotificationIntent } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { fixedTextWording, overQuota, UNMETERED_KEYS, unmetered } from "../services/quota.service";

const k = (category: string, kind: string) => ({ category, kind });

describe("managed quota", () => {
  it("blocks at the plan's limit, not before", () => {
    expect(overQuota(999, 1000)).toBe(false);
    expect(overQuota(1000, 1000)).toBe(true);
  });

  it("an unlimited plan never blocks", () => {
    expect(overQuota(1_000_000, null)).toBe(false);
  });

  it("the owner's never-metered list is free; everything else, and a digest, is metered", () => {
    expect(unmetered(k("safeguarding", "emergency_alert"))).toBe(true);
    expect(unmetered(k("safeguarding", "pickup_notice"))).toBe(true);
    expect(unmetered(k("safeguarding", "concern_raised"))).toBe(true);
    expect(unmetered(k("staff", "incident_reported_staff"))).toBe(true);
    expect(unmetered(k("attendance", "session_update"))).toBe(true);
    expect(unmetered(k("attendance", "checked_in"))).toBe(true);
    expect(unmetered(k("attendance", "marked_absent"))).toBe(true);
    expect(unmetered(k("attendance", "marked_late"))).toBe(true);
    expect(unmetered(k("attendance", "absence_streak"))).toBe(false);
    expect(unmetered(k("schedule", "session_changed"))).toBe(false);
    expect(unmetered(k("marketing", "promotion"))).toBe(false);
    expect(unmetered(k("payments", "payment_failed"))).toBe(false);
    // Account security notices are on the list too; the rest of the account category is not.
    expect(unmetered(k("account", "new_sign_in"))).toBe(true);
    expect(unmetered(k("account", "password_changed"))).toBe(true);
    expect(unmetered(k("account", "access_changed"))).toBe(true);
    expect(unmetered(k("account", "role_changed"))).toBe(false);
    expect(unmetered(k("account", "trial_reminder"))).toBe(false);
    expect(unmetered(null)).toBe(false);
  });

  it("the SQL's list and the gate come from the same domain function, over every typed kind", () => {
    for (const key of Object.keys(TEXT_POLICY)) {
      const [category = "", kind = ""] = key.split(".");
      const exempt = isBillingExemptNotice({ category, kind } as Pick<
        NotificationIntent,
        "category" | "kind"
      >);
      expect(unmetered({ category, kind }), key).toBe(exempt);
      expect(UNMETERED_KEYS.includes(key), key).toBe(exempt);
    }
  });

  it("text wording is fixed for never-metered kinds on SMS and WhatsApp only", () => {
    expect(fixedTextWording("safeguarding.pickup_notice", "sms")).toBe(true);
    expect(fixedTextWording("safeguarding.pickup_notice", "whatsapp")).toBe(true);
    expect(fixedTextWording("attendance.marked_absent", "sms")).toBe(true);
    expect(fixedTextWording("account.new_sign_in", "sms")).toBe(true);
    expect(fixedTextWording("account.new_sign_in", "email")).toBe(false);
    expect(fixedTextWording("account.role_changed", "sms")).toBe(false);
    expect(fixedTextWording("safeguarding.pickup_notice", "email")).toBe(false);
    expect(fixedTextWording("safeguarding.pickup_notice", "push")).toBe(false);
    expect(fixedTextWording("schedule.session_changed", "sms")).toBe(false);
  });
});
