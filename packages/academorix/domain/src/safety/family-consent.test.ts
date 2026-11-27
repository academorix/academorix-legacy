import { describe, expect, it } from "vitest";

import { LEGAL_VERSION } from "../requirements";
import {
  FAMILY_CONSENT_DOCUMENTS,
  FAMILY_CONSENT_FEATURES,
  FAMILY_CONSENT_KIND,
  FAMILY_CONSENT_VERSION,
  familyConsentBlocks,
  familyConsentGrantCurrent,
  familyConsentUnlocked,
  guardianFamilyConsent,
  isFamilyConsentChannel,
  latestFamilyConsent,
  type FamilyConsentEntry,
} from "./family-consent";
import { CONSENT_CENTER_KINDS } from "./consent";

const OLD = `${LEGAL_VERSION}+2026-01-01.1`;
const row = (
  athleteId: string,
  by: string,
  at: string,
  granted = true,
  textVersion: string | null = FAMILY_CONSENT_VERSION,
): FamilyConsentEntry => ({ athleteId, by, at, granted, textVersion, channel: "mobile" });

describe("first-use family consent (owner decision 27 Nov 2026)", () => {
  it("is tied to the approved legal version and links the privacy notice, the DPA and sub-processors", () => {
    expect(FAMILY_CONSENT_VERSION.startsWith(`${LEGAL_VERSION}+`)).toBe(true);
    expect(FAMILY_CONSENT_DOCUMENTS.map((d) => d.kind)).toEqual([
      "privacy_notice",
      "dpa",
      "sub_processors",
    ]);
    expect(FAMILY_CONSENT_DOCUMENTS.every((d) => d.version === LEGAL_VERSION)).toBe(true);
    expect([...FAMILY_CONSENT_FEATURES].sort()).toEqual(["ai", "video_analysis", "wearables"]);
  });

  it("is its own ledger kind, never a Consent Centre toggle", () => {
    expect((CONSENT_CENTER_KINDS as readonly string[]).includes(FAMILY_CONSENT_KIND)).toBe(false);
  });

  it("knows only the two channels", () => {
    expect(isFamilyConsentChannel("mobile")).toBe(true);
    expect(isFamilyConsentChannel("console")).toBe(true);
    expect(isFamilyConsentChannel("web")).toBe(false);
    expect(isFamilyConsentChannel(undefined)).toBe(false);
  });

  it("gate: a child is locked with no decision, unlocked after a current yes", () => {
    expect(familyConsentUnlocked([], "ath_1")).toBe(false);
    expect(familyConsentUnlocked([row("ath_1", "usr_g", "2026-11-27T10:00:00Z")], "ath_1")).toBe(
      true,
    );
    // Another child's yes does not count.
    expect(familyConsentUnlocked([row("ath_2", "usr_g", "2026-11-27T10:00:00Z")], "ath_1")).toBe(
      false,
    );
  });

  it("an adult athlete is never gated by a family consent", () => {
    expect(familyConsentUnlocked([], "ath_1", true)).toBe(true);
  });

  it("re-ask on a version bump: a yes to an older version does not count", () => {
    const e = row("ath_1", "usr_g", "2026-11-27T10:00:00Z", true, OLD);
    expect(familyConsentGrantCurrent(e)).toBe(false);
    expect(familyConsentUnlocked([e], "ath_1")).toBe(false);
    expect(guardianFamilyConsent([e], "usr_g", ["ath_1"]).state).toBe("ask_again");
    expect(familyConsentGrantCurrent({ granted: true, textVersion: null })).toBe(false);
  });

  it("the latest decision wins: a withdrawal locks the child again", () => {
    const entries = [
      row("ath_1", "usr_a", "2026-11-27T10:00:00Z"),
      row("ath_1", "usr_b", "2026-11-27T11:00:00Z", false),
    ];
    expect(latestFamilyConsent(entries, "ath_1")?.granted).toBe(false);
    expect(familyConsentUnlocked(entries, "ath_1")).toBe(false);
  });

  it("each guardian is asked for themself; their state covers every child", () => {
    const entries = [row("ath_1", "usr_a", "2026-11-27T10:00:00Z")];
    expect(guardianFamilyConsent(entries, "usr_a", ["ath_1"])).toMatchObject({
      state: "given",
      pending: [],
      given: { at: "2026-11-27T10:00:00Z", version: FAMILY_CONSENT_VERSION, channel: "mobile" },
    });
    // The co-guardian's own app still asks (the child is unlocked by the first yes).
    expect(guardianFamilyConsent(entries, "usr_b", ["ath_1"])).toMatchObject({
      state: "required",
      pending: ["ath_1"],
      given: null,
    });
    expect(familyConsentUnlocked(entries, "ath_1")).toBe(true);
    // A second child linked later is pending until the guardian answers for them too.
    expect(guardianFamilyConsent(entries, "usr_a", ["ath_1", "ath_2"])).toMatchObject({
      state: "required",
      pending: ["ath_2"],
    });
  });

  it("a person with no child has nothing to consent for, and is never blocked", () => {
    const s = guardianFamilyConsent([], "usr_a", []);
    expect(s.state).toBe("not_needed");
    expect(familyConsentBlocks(s.state)).toBe(false);
    expect(familyConsentBlocks("required")).toBe(true);
    expect(familyConsentBlocks("ask_again")).toBe(true);
    expect(familyConsentBlocks("given")).toBe(false);
  });

  it("an own withdrawal blocks that guardian again", () => {
    const entries = [
      row("ath_1", "usr_a", "2026-11-27T10:00:00Z"),
      row("ath_1", "usr_a", "2026-11-27T12:00:00Z", false),
    ];
    expect(guardianFamilyConsent(entries, "usr_a", ["ath_1"]).state).toBe("required");
  });
});
