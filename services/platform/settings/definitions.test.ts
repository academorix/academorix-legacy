import { buildRegistry, lessStrict } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { DEFAULT_QUIET_HOURS, ONBOARDING_QUIET_HOURS } from "@academorix/domain";

import { DEFINITION_FILES } from "./definitions";

// Spec 057 V.23: notification preferences are 049 keys on the notifications page.
describe("spec 057 notification keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  const keys = [
    "notifications.quietHours",
    "notifications.preferences",
    "notifications.delivery",
    "notifications.digestAt",
  ];

  it("declares every key on the notifications custom page", () => {
    for (const k of keys) expect(reg[k]?.ui?.customPage, k).toBe("notifications");
  });

  it("has one quiet-hours default, shared with onboarding", () => {
    expect(ONBOARDING_QUIET_HOURS).toBe(DEFAULT_QUIET_HOURS);
    expect(reg["notifications.quietHours"]!.default).toEqual({
      enabled: true,
      start: "22:00",
      end: "07:00",
    });
  });

  it("checks quiet hours and refuses turning a mandatory cell off", () => {
    const qh = reg["notifications.quietHours"]!.validate!;
    expect(qh({ enabled: true, start: "21:30", end: "06:00" }, { parent: null })).toBeNull();
    expect(qh({ enabled: true, start: "25:00", end: "06:00" }, { parent: null })).not.toBeNull();
    const m = reg["notifications.preferences"]!.validate!;
    expect(m({ schedule: { push: false } }, { parent: null })).toBeNull();
    expect(m({ safeguarding: { in_app: false } }, { parent: null })).not.toBeNull();
    expect(m({ nope: { push: true } }, { parent: null })).not.toBeNull();
  });
});

// Spec 057 V.25 / V.26 / V.28: the persona keys build into one registry with their rules.
describe("spec 057 persona keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);

  it("declares the payments, privacy, minor and front-desk keys", () => {
    for (const k of [
      "payments.autopay.allowed",
      "payments.autopay.enabled",
      "payments.receipts.email",
      "privacy.profile.visibility",
      "privacy.leaderboards",
      "minor.messaging.guardianCopy",
      "minor.messaging.peers",
      "minor.ownLogin.minAge",
      "frontDesk.defaultBranch",
      "frontDesk.scanner.feedback",
      "frontDesk.kiosk.autoSignOutMinutes",
      "reception.checkin.requireCode",
    ])
      expect(reg[k], k).toBeDefined();
  });

  it("guardian copy on minor threads can never be turned off", () => {
    const def = reg["minor.messaging.guardianCopy"]!;
    expect(def.scopes).toEqual(["platform"]);
    expect(def.validate?.(false, { parent: null })).not.toBeNull();
    expect(def.validate?.(true, { parent: null })).toBeNull();
  });

  it("a member may only make profile visibility stricter than the academy", () => {
    const def = reg["privacy.profile.visibility"]!;
    const rank = def.ui!.options!.map((o) => o.id);
    expect(lessStrict("rank", "academy", "team", rank)).toBe(true);
    expect(lessStrict("rank", "private", "team", rank)).toBe(false);
  });
});
