import { CONSENT_CENTER_KINDS, type ConsentCenterKind } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { CONSENT_KIND_KEYS, consentWords, phoneConsentKinds } from "./domain-labels";

// A consent kind the domain adds before its wording is final (member-standard's draft `ai_portrait`,
// MD-2) must never be listed on the phone or have its draft sentence read to a family.
describe("consent kinds with phone words", () => {
  it("every kind the domain has today has words on the phone", () => {
    expect(phoneConsentKinds(CONSENT_CENTER_KINDS)).toEqual([...CONSENT_CENTER_KINDS]);
    for (const k of phoneConsentKinds(CONSENT_CENTER_KINDS))
      expect(consentWords(k)).toEqual(CONSENT_KIND_KEYS[k]);
  });

  it("a new kind without words is left off the list and has no label", () => {
    const draft: ConsentCenterKind = "ai_portrait";
    expect(phoneConsentKinds([...CONSENT_CENTER_KINDS, draft])).not.toContain(draft);
    expect(consentWords(draft)).toBeNull();
  });
});
