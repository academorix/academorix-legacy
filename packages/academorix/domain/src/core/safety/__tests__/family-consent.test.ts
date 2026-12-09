import { describe, expect, it } from "vitest";

import { LEGAL_VERSIONS, type LegalVersionInfo } from "../../platform/legal-acceptance";
import { LEGAL_MATERIAL_VERSION, LEGAL_VERSION } from "../../platform/requirements";
import {
  FAMILY_CONSENT_DOCUMENTS,
  FAMILY_CONSENT_FEATURES,
  FAMILY_CONSENT_KIND,
  FAMILY_CONSENT_LOCATIONS,
  FAMILY_CONSENT_VERSION,
  FAMILY_CONSENT_WORDING_VERSION,
  familyConsentAnswerMode,
  familyConsentBlocks,
  familyConsentChildView,
  familyConsentDocumentUrl,
  familyConsentGrantCurrent,
  familyConsentStepMode,
  familyConsentUnlocked,
  familyConsentVersionFor,
  guardianFamilyConsent,
  isFamilyConsentChannel,
  latestFamilyConsent,
  type FamilyConsentEntry,
} from "../family-consent";
import { CONSENT_CENTER_KINDS } from "../consent";

const OLD = `${LEGAL_MATERIAL_VERSION}+2026-01-01.1`;
const row = (
  athleteId: string,
  by: string,
  at: string,
  granted = true,
  textVersion: string | null = FAMILY_CONSENT_VERSION,
): FamilyConsentEntry => ({ athleteId, by, at, granted, textVersion, channel: "mobile" });

describe("first-use family consent (owner decision 27 Nov 2026)", () => {
  it("is tied to the newest material legal version and links the privacy notice, the DPA and sub-processors (in force)", () => {
    expect(FAMILY_CONSENT_VERSION.startsWith(`${LEGAL_MATERIAL_VERSION}+`)).toBe(true);
    expect(FAMILY_CONSENT_DOCUMENTS.map((d) => d.kind)).toEqual([
      "privacy_notice",
      "dpa",
      "sub_processors",
    ]);
    expect(FAMILY_CONSENT_DOCUMENTS.every((d) => d.version === LEGAL_VERSION)).toBe(true);
    expect([...FAMILY_CONSENT_FEATURES].sort()).toEqual(["ai", "video_analysis", "wearables"]);
  });

  it("the signed interim EU package (3 Dec 2026): stored in Helsinki, Finland; AI in Sweden + US; no video place", () => {
    expect(FAMILY_CONSENT_LOCATIONS).toEqual({
      storage: { provider: "aws", region: "eu-south-1", place: "it" },
      ai: ["se", "us"],
      video: [],
    });
    // A yes to the earlier words (.3, .4 that named Ireland for Amazon Bedrock, 2026-11-28.1 with
    // machine drafts in most languages, and 2026-11-29.1 that named Qatar) is asked again.
    for (const version of ["2026-11-27.3", "2026-11-27.4", "2026-11-28.1", "2026-11-29.1"]) {
      const prior = row(
        "ath_1",
        "usr_g",
        "2026-11-27T10:00:00Z",
        true,
        `${LEGAL_MATERIAL_VERSION}+${version}`,
      );
      expect(familyConsentGrantCurrent(prior)).toBe(false);
      expect(guardianFamilyConsent([prior], "usr_g", ["ath_1"]).state).toBe("ask_again");
    }
  });

  it("CTO ruling of 29 Nov 2026: a German yes to the machine-translated points asks again (wording 2026-12-03.1 since ACA-3137)", () => {
    expect(FAMILY_CONSENT_VERSION).toBe(`${LEGAL_MATERIAL_VERSION}+2026-12-09.1`);
    // A German guardian agreed on 28 Nov to the machine-translated points (version 2026-11-28.1).
    // Since 29 Nov a German catalogue shows them in English, so that yes no longer counts: the step
    // shows again on their next open and the gated features pause for the child until they answer.
    const german = row(
      "ath_de",
      "usr_de",
      "2026-11-28T18:00:00Z",
      true,
      `${LEGAL_MATERIAL_VERSION}+2026-11-28.1`,
    );
    expect(familyConsentGrantCurrent(german)).toBe(false);
    expect(familyConsentUnlocked([german], "ath_de")).toBe(false);
    const state = guardianFamilyConsent([german], "usr_de", ["ath_de"]);
    expect(state).toMatchObject({ state: "ask_again", pending: ["ath_de"], given: null });
    expect(familyConsentBlocks(state.state)).toBe(true);
    expect(familyConsentStepMode({ state: state.state, blocking: true, canRecord: true })).toBe(
      "again",
    );
    // An app still carrying the 28 Nov words may not offer Agree: it asks to update.
    expect(
      familyConsentAnswerMode(FAMILY_CONSENT_VERSION, `${LEGAL_MATERIAL_VERSION}+2026-11-28.1`),
    ).toBe("update");
    // Their answer to the current words counts again.
    const again = row("ath_de", "usr_de", "2026-11-29T09:00:00Z");
    expect(guardianFamilyConsent([german, again], "usr_de", ["ath_de"]).state).toBe("given");
    expect(familyConsentUnlocked([german, again], "ath_de")).toBe(true);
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

describe("what the apps draw from the server's family consent answer", () => {
  const status = (over: Partial<Parameters<typeof familyConsentStepMode>[0]> = {}) => ({
    state: "required" as const,
    blocking: true,
    canRecord: true,
    ...over,
  });

  it("blocks with the first step before consent, and with the new version after a bump", () => {
    expect(familyConsentStepMode(status())).toBe("first");
    expect(familyConsentStepMode(status({ state: "ask_again" }))).toBe("again");
  });

  it("stops blocking once consent is given, and never blocks a member with no child", () => {
    expect(familyConsentStepMode(status({ state: "given", blocking: false }))).toBe("given");
    expect(familyConsentStepMode(status({ state: "not_needed", blocking: false }))).toBe(
      "not_needed",
    );
  });

  it("explains instead of trapping the guardian while the academy is read-only", () => {
    expect(familyConsentStepMode(status({ canRecord: false }))).toBe("read_only");
  });

  it("follows the server's per-child answer for the gated features", () => {
    const s = {
      canRecord: true,
      children: [
        { athleteId: "ath_on", unlocked: true, pending: false },
        { athleteId: "ath_give", unlocked: false, pending: true },
        { athleteId: "ath_wait", unlocked: false, pending: false },
      ],
    };
    expect(familyConsentChildView(s, "ath_on")).toBe("on");
    expect(familyConsentChildView(s, "ath_give")).toBe("give");
    expect(familyConsentChildView(s, "ath_wait")).toBe("waiting");
    // Not the caller's child (staff, another family): the feature's own refusal is shown.
    expect(familyConsentChildView(s, "ath_other")).toBe("not_family");
    expect(familyConsentChildView(undefined, "ath_on")).toBe("not_family");
    expect(familyConsentChildView({ ...s, canRecord: false }, "ath_give")).toBe("read_only");
    // An unlocked child stays on even while the academy is read-only.
    expect(familyConsentChildView({ ...s, canRecord: false }, "ath_on")).toBe("on");
  });

  it("links the published documents, in Arabic for an Arabic reader", () => {
    const dpa = FAMILY_CONSENT_DOCUMENTS.find((d) => d.kind === "sub_processors")!;
    expect(dpa.path).toBe("/legal/dpa#annex-c");
    expect(familyConsentDocumentUrl("/legal/privacy", "en")).toBe(
      "https://academorix.com/legal/privacy",
    );
    expect(familyConsentDocumentUrl("/legal/dpa", "ar")).toBe(
      "https://academorix.com/ar/legal/dpa",
    );
    expect(familyConsentDocumentUrl("legal/dpa", "ru", "https://example.test/")).toBe(
      "https://example.test/legal/dpa",
    );
  });
});

describe("two decisions at the same instant resolve the same way in any read order", () => {
  const at = "2026-11-27T10:00:00.000Z";
  const yes = { ...row("ath_1", "usr_a", at), id: "cen_1" };
  const no = { ...row("ath_1", "usr_b", at, false), id: "cen_2" };

  it("a withdrawal stands over a yes made at the same millisecond", () => {
    expect(latestFamilyConsent([yes, no], "ath_1")?.granted).toBe(false);
    expect(latestFamilyConsent([no, yes], "ath_1")?.granted).toBe(false);
    expect(familyConsentUnlocked([no, yes], "ath_1")).toBe(false);
  });

  it("two equal answers at the same instant: the greater ledger id stands", () => {
    const a = { ...row("ath_1", "usr_a", at), id: "cen_a", channel: "mobile" as const };
    const b = { ...row("ath_1", "usr_a", at), id: "cen_b", channel: "console" as const };
    expect(latestFamilyConsent([a, b], "ath_1")?.id).toBe("cen_b");
    expect(latestFamilyConsent([b, a], "ath_1")?.id).toBe("cen_b");
  });

  it("times compare as instants, not as text", () => {
    const later = row("ath_1", "usr_a", "2026-11-27T10:00:00.5Z", false);
    const earlier = row("ath_1", "usr_a", "2026-11-27T10:00:00.400Z");
    expect(latestFamilyConsent([later, earlier], "ath_1")?.granted).toBe(false);
  });
});

describe("the app answers only with the words it carries (round-1 review D1)", () => {
  it("offers Agree only when the server asks for the version bundled in the app", () => {
    expect(familyConsentAnswerMode(FAMILY_CONSENT_VERSION)).toBe("agree");
    expect(familyConsentAnswerMode(FAMILY_CONSENT_VERSION, FAMILY_CONSENT_VERSION)).toBe("agree");
  });

  it("an older app (or an app newer than the server) asks to update instead of agreeing", () => {
    // The server moved on (a bump) while this build still carries the older words.
    expect(familyConsentAnswerMode(`${LEGAL_MATERIAL_VERSION}+2099-01-01.1`)).toBe("update");
    // This build is ahead of the server it talks to.
    expect(familyConsentAnswerMode(OLD)).toBe("update");
  });
});

/*
 * Only a material legal version asks guardians again (CTO ruling of 3 Dec 2026, ACA-3953): the
 * family consent version is built from the newest material version, never from `LEGAL_VERSION`.
 */
describe("a non-material legal version asks no guardian again (ACA-3953)", () => {
  it("with the real table: v1.0.4 (non-material) kept v1.0.3's value; v1.0.5 (material, the interim EU hosting) moves it", () => {
    // Under v1.0.4 the consent version was v1.0.3's, whatever the wording date.
    expect(familyConsentVersionFor("1.0.4", LEGAL_VERSIONS, "2026-11-29.1")).toBe(
      "1.0.3+2026-11-29.1",
    );
    // v1.0.5 is material (ACA-3137): its own value, with the signed words of 2026-12-03.1.
    // v1.0.6 is material (ACA-4070, the Hetzner hosting): its own value, with the signed words of 2026-12-09.1.
    expect(LEGAL_VERSION).toBe("1.0.6");
    expect(LEGAL_MATERIAL_VERSION).toBe("1.0.6");
    expect(FAMILY_CONSENT_VERSION).toBe("1.0.6+2026-12-09.1");
    expect(FAMILY_CONSENT_VERSION).toBe(familyConsentVersionFor("1.0.6"));
    expect(FAMILY_CONSENT_VERSION).toBe(
      `${LEGAL_MATERIAL_VERSION}+${FAMILY_CONSENT_WORDING_VERSION}`,
    );
    // Every guardian is asked again: a yes given under v1.0.3 or v1.0.4 no longer counts.
    const underV103 = row("ath_1", "usr_g", "2026-12-02T10:00:00Z", true, "1.0.3+2026-11-29.1");
    expect(familyConsentGrantCurrent(underV103)).toBe(false);
    expect(guardianFamilyConsent([underV103], "usr_g", ["ath_1"]).state).toBe("ask_again");
    // A yes given under v1.0.2 (before the material v1.0.3) is still asked again.
    const underV102 = row("ath_2", "usr_g", "2026-11-30T10:00:00Z", true, "1.0.2+2026-11-29.1");
    expect(familyConsentGrantCurrent(underV102)).toBe(false);
  });

  it("a non-material bump keeps the consent version; a material bump moves it", () => {
    const now = familyConsentVersionFor(LEGAL_VERSION);
    const correction: readonly LegalVersionInfo[] = [
      ...LEGAL_VERSIONS,
      { version: "1.0.6", material: false, supersedes: LEGAL_VERSION },
    ];
    expect(familyConsentVersionFor("1.0.6", correction)).toBe(now);
    const material: readonly LegalVersionInfo[] = [
      ...LEGAL_VERSIONS,
      { version: "1.1", material: true, supersedes: LEGAL_VERSION },
    ];
    expect(familyConsentVersionFor("1.1", material)).toBe(`1.1+${FAMILY_CONSENT_WORDING_VERSION}`);
    expect(familyConsentVersionFor("1.1", material)).not.toBe(now);
    // A correction of that material version keeps its value again.
    const corrected: readonly LegalVersionInfo[] = [
      ...material,
      { version: "1.1.1", material: false, supersedes: "1.1" },
    ];
    expect(familyConsentVersionFor("1.1.1", corrected)).toBe(
      `1.1+${FAMILY_CONSENT_WORDING_VERSION}`,
    );
  });

  it("a new wording date moves it whatever the legal version", () => {
    expect(familyConsentVersionFor(LEGAL_VERSION, LEGAL_VERSIONS, "2099-01-01.1")).toBe(
      `${LEGAL_MATERIAL_VERSION}+2099-01-01.1`,
    );
  });
});
