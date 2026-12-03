/**
 * ACA-3163 (CTO ruling 3 Dec 2026, FIG-88): adult athletes never see "my child".
 *
 * The owner-signed community video words are a guardian's ("I agree that my child may appear ...").
 * No self-voice text is signed yet, so the kind is offered ONLY on the guardian path: a guardian is
 * shown it and may answer it; an adult athlete reading their own Consent Centre is not shown it, and
 * their write is refused (`safety_consent_not_for_adult_athlete`). Every other kind stays the adult's
 * to decide (R6). The signed words themselves are untouched.
 */
import { describe, expect, it } from "vitest";

import { ERROR_CODES } from "../../errors/error-codes.error";
import {
  COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN,
  CONSENT_CENTER_KINDS,
  CONSENT_NOT_FOR_ADULT_ATHLETE,
  GUARDIAN_VOICE_ONLY_CONSENT_KINDS,
  consentKindsShownTo,
  selfMayDecideConsentKind,
  visibleConsentKinds,
} from "../consent";

const ON = visibleConsentKinds({ communityVideo: true });

describe("community video is offered on the guardian path only", () => {
  it("a guardian is shown it where the academy has community video", () => {
    expect(consentKindsShownTo(ON, "guardian")).toContain("community_video");
    expect(consentKindsShownTo(ON, "guardian")).toEqual(ON);
  });

  it("an adult athlete is never shown it, flag on or off", () => {
    expect(consentKindsShownTo(ON, "self")).not.toContain("community_video");
    expect(consentKindsShownTo(visibleConsentKinds({}), "self")).not.toContain("community_video");
  });

  it("an adult athlete still sees every other visible kind, in the same order", () => {
    expect(consentKindsShownTo(ON, "self")).toEqual(ON.filter((k) => k !== "community_video"));
  });

  it("an adult athlete's write is refused for it; every other kind is theirs (R6)", () => {
    expect(selfMayDecideConsentKind("community_video")).toBe(false);
    const others = CONSENT_CENTER_KINDS.filter((k) => k !== "community_video");
    expect(others.filter((k) => !selfMayDecideConsentKind(k))).toEqual([]);
  });

  it("an unknown kind is never the adult's to decide (fails closed)", () => {
    expect(selfMayDecideConsentKind("ai_portrait")).toBe(false);
    expect(selfMayDecideConsentKind("")).toBe(false);
  });

  it("the guardian-only list holds exactly the kinds whose signed words say 'my child'", () => {
    expect(GUARDIAN_VOICE_ONLY_CONSENT_KINDS).toEqual(["community_video"]);
    expect(COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN.body).toContain("my child");
  });

  it("the refusal has its own stable code and plain words", () => {
    expect(ERROR_CODES).toContain("safety_consent_not_for_adult_athlete");
    expect(CONSENT_NOT_FOR_ADULT_ATHLETE).toMatch(/parent or guardian/);
  });
});
