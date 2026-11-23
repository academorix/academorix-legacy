import { describe, expect, it } from "vitest";

import type { Id, Iso } from "../ids";
import {
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  consentTextVersion,
  SELF_DECIDED_CONSENT_KINDS,
  SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
  VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
  skillsChallengesGranted,
  videoAnalysisGranted,
  type ConsentCenterKind,
  type ConsentEntry,
} from "./consent";

const ath = "ath_x" as Id<"athlete">;
let n = 0;
const entry = (kind: ConsentCenterKind, granted: boolean): ConsentEntry => ({
  id: `cns_${n}` as ConsentEntry["id"],
  athleteId: ath,
  kind,
  granted,
  by: "usr_g" as Id<"user">,
  byName: "Guardian",
  at: new Date(Date.UTC(2026, 10, 1, 0, n++)).toISOString() as Iso,
  note: null,
  textVersion: null,
});

describe("video analysis consent (ADR 0041)", () => {
  it("is its own opt-in kind, decided by an adult athlete for themselves", () => {
    expect(CONSENT_CENTER_KINDS).toContain("video_analysis");
    expect(SELF_DECIDED_CONSENT_KINDS).toEqual([
      "ai",
      "video_analysis",
      "leaderboard_name",
      "skills_challenges",
    ]);
  });

  it("no decision means no; photo, video and AI do not stand in for it", () => {
    expect(videoAnalysisGranted([], ath)).toBe(false);
    const others = [entry("photo", true), entry("video", true), entry("ai", true)];
    expect(videoAnalysisGranted(others, ath)).toBe(false);
  });

  it("a child needs video and video analysis; an adult needs video analysis only", () => {
    const yes = entry("video_analysis", true);
    expect(videoAnalysisGranted([yes], ath)).toBe(false);
    expect(videoAnalysisGranted([yes], ath, true)).toBe(true);
    expect(videoAnalysisGranted([yes, entry("video", true)], ath)).toBe(true);
  });

  it("the latest decision wins (withdrawal)", () => {
    const es = [
      entry("video", true),
      entry("video_analysis", true),
      entry("video_analysis", false),
    ];
    expect(videoAnalysisGranted(es, ath)).toBe(false);
  });
});

describe("skills challenges consent (DPIA section 16, texts B11)", () => {
  it("is its own opt-in kind; video analysis does not stand in for it", () => {
    expect(CONSENT_CENTER_KINDS).toContain("skills_challenges");
    expect(skillsChallengesGranted([], ath)).toBe(false);
    const others = [entry("video", true), entry("video_analysis", true), entry("ai", true)];
    expect(skillsChallengesGranted(others, ath)).toBe(false);
    expect(skillsChallengesGranted(others, ath, true)).toBe(false);
  });

  it("a child needs video and skills challenges; an adult needs skills challenges only", () => {
    const yes = entry("skills_challenges", true);
    expect(skillsChallengesGranted([yes], ath)).toBe(false);
    expect(skillsChallengesGranted([yes], ath, true)).toBe(true);
    expect(skillsChallengesGranted([yes, entry("video", true)], ath)).toBe(true);
    expect(
      skillsChallengesGranted([entry("video", true), yes, entry("skills_challenges", false)], ath),
    ).toBe(false);
  });

  it("its text says what the field-camera text does not: home phone clips, sound removed, ranks", () => {
    const d = CONSENT_CENTER_LABELS.skills_challenges.description;
    for (const item of [
      "your own phone",
      "60 seconds",
      "Its sound is removed before it is measured",
      "never by face or voice",
      "anonymous rank",
      "Name on skills leaderboards",
      "hosted on Google Cloud in Doha, Qatar",
      "deleted within 30 days",
    ])
      expect(d).toContain(item);
  });
});

describe("the video analysis consent text (B1, 2026-11-12) and its version", () => {
  it("says where video is hosted and where it may be processed, never the UAE (ACA-2125)", () => {
    const d = CONSENT_CENTER_LABELS.video_analysis.description;
    expect(d).toContain("Video is hosted on Google Cloud in Doha, Qatar");
    expect(d).toContain("if it is processed in Ireland (EU), nothing is kept there");
    expect(d).toContain("Raw video is deleted after 30 days");
    expect(d).not.toContain("in the UAE");
  });

  it("video analysis and skills challenges decisions record their wording version", () => {
    expect(consentTextVersion("video_analysis")).toBe(VIDEO_ANALYSIS_CONSENT_TEXT_VERSION);
    expect(consentTextVersion("skills_challenges")).toBe(SKILLS_CHALLENGES_CONSENT_TEXT_VERSION);
    for (const v of [VIDEO_ANALYSIS_CONSENT_TEXT_VERSION, SKILLS_CHALLENGES_CONSENT_TEXT_VERSION])
      expect(v).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(consentTextVersion("photo")).toBeNull();
  });
});
