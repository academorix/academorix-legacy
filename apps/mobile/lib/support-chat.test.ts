import { describe, expect, it } from "vitest";

import { clientFlags, FLAG_CATALOGUE } from "@academorix/api";

import { mobileChatAllowed } from "./support-chat";

describe("mobileChatAllowed (criterion 6.10)", () => {
  it("reads the platform flag support.chat.mobile: off by default everywhere", () => {
    const def = FLAG_CATALOGUE["support.chat.mobile"];
    expect(def.default).toEqual({ development: false, staging: false, production: false });
    expect(def.tenantOverridable).toBe(false);
    const flagOn = clientFlags("production", undefined)["support.chat.mobile"];
    expect(mobileChatAllowed({ flagOn, guardianConsent: true, persona: "family" })).toBe(false);
  });

  it("an operator's override in the Member Config turns it on", () => {
    const flagOn = clientFlags("production", {
      source: "store",
      values: { "support.chat.mobile": true },
    })["support.chat.mobile"];
    expect(mobileChatAllowed({ flagOn, guardianConsent: true, persona: "family" })).toBe(true);
  });

  it("allows a guardian (family persona) only with the flag on and consent recorded", () => {
    expect(mobileChatAllowed({ flagOn: true, guardianConsent: true, persona: "family" })).toBe(
      true,
    );
    expect(mobileChatAllowed({ flagOn: true, guardianConsent: true, persona: "guardian" })).toBe(
      true,
    );
    expect(mobileChatAllowed({ flagOn: true, guardianConsent: false, persona: "family" })).toBe(
      false,
    );
    expect(mobileChatAllowed({ flagOn: false, guardianConsent: true, persona: "family" })).toBe(
      false,
    );
  });

  it("never allows coaches, athletes or a signed-out app", () => {
    for (const persona of ["coach", "athlete", null] as const)
      expect(mobileChatAllowed({ flagOn: true, guardianConsent: true, persona })).toBe(false);
  });
});
