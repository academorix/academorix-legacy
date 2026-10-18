import { buildRegistry, lessStrict } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { DEFINITION_FILES } from "./definitions";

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
