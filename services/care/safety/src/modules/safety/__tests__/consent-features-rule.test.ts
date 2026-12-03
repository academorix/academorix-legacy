import { visibleConsentKinds } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  consentFeatureAnswersFrom,
  type ConsentFeatureReads,
} from "../functions/consent-features-rule.function";

/*
 * The pure part of D3 with the CTO ruling on ACA-2588 (28 Nov 2026): the "ai" consent kind
 * follows the academy's own AI switch, whatever the other features say. The platform's
 * `ai.engine` is not an input at all (it only picks the provider).
 */

// The kinds no feature switch hides (CONSENT_KIND_FEATURE has no entry), in CONSENT_CENTER_KINDS
// order: since the paper consent forms (ACA-2584) that includes emergency treatment and transport.
const ALWAYS = [
  "photo",
  "video",
  "medical_sharing",
  "emergency_treatment",
  "transport",
  "data_sharing",
];

const reads = (over: Partial<ConsentFeatureReads> = {}): ConsentFeatureReads => ({
  marketing: async () => false,
  videoAnalysis: async () => false,
  skillsChallenges: async () => false,
  showNames: async () => false,
  academyAi: async () => false,
  communityVideo: async () => false,
  ...over,
});

const kinds = async (r: ConsentFeatureReads) =>
  visibleConsentKinds(await consentFeatureAnswersFrom(r));

describe("consentFeatureAnswersFrom", () => {
  it("asks about AI only while the academy's AI switch is on", async () => {
    expect((await consentFeatureAnswersFrom(reads({ academyAi: async () => true }))).ai).toBe(true);
    expect((await consentFeatureAnswersFrom(reads({ academyAi: async () => false }))).ai).toBe(
      false,
    );
    expect(await kinds(reads({ academyAi: async () => true }))).toEqual([...ALWAYS, "ai"]);
    expect(await kinds(reads())).toEqual(ALWAYS);
  });

  it("the academy's switch decides AI alone, whatever every other feature says", async () => {
    const everythingElse = {
      marketing: async () => true,
      videoAnalysis: async () => true,
      skillsChallenges: async () => true,
      showNames: async () => true,
    };
    expect(await kinds(reads({ ...everythingElse, academyAi: async () => false }))).not.toContain(
      "ai",
    );
    expect(await kinds(reads({ ...everythingElse, academyAi: async () => true }))).toContain("ai");
  });

  it("an unreadable academy switch hides the AI question (fails closed)", async () => {
    const throws = async (): Promise<boolean> => {
      throw new Error("ai unreachable");
    };
    expect((await consentFeatureAnswersFrom(reads({ academyAi: throws }))).ai).toBe(false);
    // One unreadable feature hides only its own kind.
    expect(await kinds(reads({ academyAi: throws, marketing: async () => true }))).toEqual([
      ...ALWAYS,
      "marketing",
    ]);
  });

  it("each other feature decides its own kind; the names need the skills feature", async () => {
    expect(await kinds(reads({ marketing: async () => true }))).toEqual([...ALWAYS, "marketing"]);
    expect(await kinds(reads({ videoAnalysis: async () => true }))).toEqual([
      ...ALWAYS,
      "video_analysis",
    ]);
    expect(await kinds(reads({ showNames: async () => true }))).toEqual(ALWAYS);
    expect(
      await kinds(reads({ skillsChallenges: async () => true, showNames: async () => true })),
    ).toEqual([...ALWAYS, "leaderboard_name", "skills_challenges"]);
  });

  it("ACA-3163: asks about community video only where the academy has it (fails closed)", async () => {
    expect(await kinds(reads({ communityVideo: async () => true }))).toEqual([
      ...ALWAYS,
      "community_video",
    ]);
    expect(await kinds(reads())).not.toContain("community_video");
    const throws = async (): Promise<boolean> => {
      throw new Error("config unreachable");
    };
    expect(
      (await consentFeatureAnswersFrom(reads({ communityVideo: throws }))).communityVideo,
    ).toBe(false);
  });
});
