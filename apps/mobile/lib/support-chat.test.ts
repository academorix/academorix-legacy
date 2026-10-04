import { describe, expect, it } from "vitest";

import { mobileChatAllowed, mobileChatFlag } from "./support-chat";

describe("mobileChatAllowed (criterion 6.10)", () => {
  it("is off in the first release: the flag stub answers false", () => {
    expect(mobileChatFlag()).toBe(false);
    expect(
      mobileChatAllowed({ flagOn: mobileChatFlag(), guardianConsent: true, persona: "family" }),
    ).toBe(false);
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
