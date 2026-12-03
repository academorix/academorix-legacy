import { describe, expect, it } from "vitest";

import { parseId, type Id, type Iso } from "../ids";
import {
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  consentTextVersion,
  PHOTO_CONSENT_TEXT_VERSION,
  SELF_DECIDED_CONSENT_KINDS,
  SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
  VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
  aiConsentGranted,
  consentGrantCurrent,
  consentInForce,
  currentConsents,
  skillsChallengesGranted,
  videoAnalysisGranted,
  type ConsentCenterKind,
  type ConsentEntry,
} from "../safety/consent";

const ath = parseId("athlete", "ath_x");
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
  // A decision is given against the current wording unless a test says otherwise.
  textVersion: consentTextVersion(kind),
});

describe("video analysis consent (ADR 0041)", () => {
  it("is its own opt-in kind, decided by an adult athlete for themselves", () => {
    expect(CONSENT_CENTER_KINDS).toContain("video_analysis");
    // R6 (ACA-2584, CTO ruling 28 Nov): from 18 an athlete decides every kind, this one included.
    expect(SELF_DECIDED_CONSENT_KINDS).toContain("video_analysis");
    expect(SELF_DECIDED_CONSENT_KINDS).toEqual(CONSENT_CENTER_KINDS);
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
      "hosted on Amazon Web Services in Milan, Italy, for now",
      "They return to the Gulf when service there resumes",
      "They are analysed on secure servers in the EU, or in the US if the EU is unavailable",
      "deleted within 30 days",
    ])
      expect(d).toContain(item);
    expect(d).not.toContain("Ireland");
  });
});

describe("the video analysis consent text (B1, 2026-11-12) and its version", () => {
  it("says where video is hosted and where it may be processed, never the UAE (ACA-2125)", () => {
    const d = CONSENT_CENTER_LABELS.video_analysis.description;
    // The owner-signed interim EU hosting package, part 4 row 1 (ACA-3137).
    expect(d).toContain(
      "Video is hosted on Amazon Web Services in Milan, Italy, for now. It returns to the Gulf when service there resumes.",
    );
    // CTO ruling of 27 Nov 2026: the EU with the US as the fallback, never a named country.
    expect(d).toContain(
      "Video analysis runs on secure servers in the EU, or in the US if the EU is unavailable, and nothing is kept there",
    );
    expect(d).not.toContain("Ireland");
    expect(d).toContain("Raw video is deleted after 30 days");
    expect(d).not.toContain("in the UAE");
  });

  it("video analysis and skills challenges decisions record their wording version", () => {
    expect(consentTextVersion("video_analysis")).toBe(VIDEO_ANALYSIS_CONSENT_TEXT_VERSION);
    expect(consentTextVersion("skills_challenges")).toBe(SKILLS_CHALLENGES_CONSENT_TEXT_VERSION);
    for (const v of [VIDEO_ANALYSIS_CONSENT_TEXT_VERSION, SKILLS_CHALLENGES_CONSENT_TEXT_VERSION])
      expect(v).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    // Photo carries its own wording version since ACA-1883; a kind without versioned text has none.
    expect(consentTextVersion("photo")).toBe(PHOTO_CONSENT_TEXT_VERSION);
    expect(consentTextVersion("video")).toBeNull();
  });
});

describe("a yes to an older wording is ask again, never a withdrawal (ACA-2125)", () => {
  const old = (kind: ConsentCenterKind): ConsentEntry => ({
    ...entry(kind, true),
    textVersion: "2026-11-13.1",
  });
  it("ai: paused until answered again; the old row stays as history", () => {
    const es = [old("ai")];
    expect(aiConsentGranted(es, ath)).toBe(false);
    expect(currentConsents(es, ath).ai).toMatchObject({ granted: true, askAgain: true });
    const again = [...es, entry("ai", true)];
    expect(aiConsentGranted(again, ath)).toBe(true);
    expect(currentConsents(again, ath).ai.askAgain).toBe(false);
  });
  it("video_analysis: paused for the child until answered again", () => {
    const es = [entry("video", true), old("video_analysis")];
    expect(videoAnalysisGranted(es, ath)).toBe(false);
    expect(videoAnalysisGranted(es, ath, true)).toBe(false);
    expect(currentConsents(es, ath).video_analysis.askAgain).toBe(true);
    expect(videoAnalysisGranted([...es, entry("video_analysis", true)], ath)).toBe(true);
  });
  it("skills_challenges: paused for the child until answered again", () => {
    const es = [entry("video", true), old("skills_challenges")];
    expect(skillsChallengesGranted(es, ath)).toBe(false);
    expect(skillsChallengesGranted(es, ath, true)).toBe(false);
    expect(currentConsents(es, ath).skills_challenges.askAgain).toBe(true);
    expect(skillsChallengesGranted([...es, entry("skills_challenges", true)], ath)).toBe(true);
  });
  it("a no is a no whatever its wording, and is never ask again; unversioned kinds need the yes only", () => {
    const no = { ...entry("ai", false), textVersion: "2026-11-13.1" };
    expect(currentConsents([no], ath).ai).toMatchObject({ granted: false, askAgain: false });
    // A photo no with no wording version (ACA-1883) is a no too: never asked again, no grace.
    const photoNo = { ...entry("photo", false), textVersion: null };
    const p = currentConsents([photoNo], ath).photo;
    expect(p).toMatchObject({ granted: false, askAgain: false });
    expect(p.graceUntil).toBeUndefined();
    expect(consentInForce("photo", p)).toBe(false);
    // "video" has no versioned wording: the yes alone counts, a no never does.
    expect(consentGrantCurrent("video", { granted: true, textVersion: null })).toBe(true);
    expect(consentGrantCurrent("video", { granted: false, textVersion: null })).toBe(false);
    // Photo is versioned since ACA-1883: an unversioned photo yes is not current on its own (its
    // grace is consentInForce's, covered in consent.test.ts).
    expect(consentGrantCurrent("photo", { granted: true, textVersion: null })).toBe(false);
    expect(consentGrantCurrent("ai", { granted: true, textVersion: null })).toBe(false);
    expect(
      consentGrantCurrent("ai", { granted: false, textVersion: consentTextVersion("ai") }),
    ).toBe(false);
  });
});
