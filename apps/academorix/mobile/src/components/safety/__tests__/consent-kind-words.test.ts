import { CONSENT_CENTER_KINDS, type ConsentCenterKind } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  CONSENT_KIND_KEYS,
  consentWords,
  phoneConsentKinds,
  phoneConsentKindsFor,
} from "../domain-labels";

// A consent kind the domain adds before its wording is final (member-standard's draft `ai_portrait`,
// MD-2) must never be listed on the phone or have its draft sentence read to a family.
describe("consent kinds with phone words", () => {
  it("every kind the domain has today has words on the phone", () => {
    expect(phoneConsentKinds(CONSENT_CENTER_KINDS)).toEqual([...CONSENT_CENTER_KINDS]);
    for (const k of CONSENT_CENTER_KINDS) expect(consentWords(k)).toEqual(CONSENT_KIND_KEYS[k]);
  });

  it("a new kind without words is left off the list and has no label", () => {
    const draft = "ai_portrait" as ConsentCenterKind;
    expect(phoneConsentKinds([...CONSENT_CENTER_KINDS, draft])).not.toContain(draft);
    expect(consentWords(draft)).toBeNull();
  });
});

// ACA-3163 (CTO ruling 3 Dec, FIG-88): the community video words are a guardian's ("my child");
// no self-voice text is signed, so an adult athlete reading their own never sees the kind.
describe("consent kinds an adult athlete is shown", () => {
  it("a guardian sees community video; an adult athlete does not", () => {
    expect(phoneConsentKindsFor(CONSENT_CENTER_KINDS, false)).toContain("community_video");
    expect(phoneConsentKindsFor(CONSENT_CENTER_KINDS, true)).not.toContain("community_video");
  });

  it("every other kind keeps its first-person words for the adult athlete", () => {
    const self = phoneConsentKindsFor(CONSENT_CENTER_KINDS, true);
    expect(self).toEqual(CONSENT_CENTER_KINDS.filter((k) => k !== "community_video"));
    for (const k of self) expect(CONSENT_KIND_KEYS[k].descriptionSelfKey).not.toBeNull();
  });

  it("the guardian's community video text is never keyed as an adult's own words", () => {
    expect(CONSENT_KIND_KEYS.community_video.descriptionSelfKey).toBeNull();
  });
});
