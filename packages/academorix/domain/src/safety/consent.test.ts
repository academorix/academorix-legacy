import { describe, expect, it } from "vitest";

import {
  AI_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  DEFAULT_UNVERSIONED_PHOTO_POLICY,
  PHOTO_CONSENT_TEXT_VERSION,
  UNVERSIONED_PHOTO_GRACE_DAYS,
  canShowInMedia,
  consentInForce,
  consentTextVersion,
  currentConsents,
  type ConsentEntry,
  visibleConsentKinds,
} from "./consent";

/*
 * Review F8: the AI consent is opt-in, so its text must name everything a capability sends about
 * the child (assistant context.ts, Studio AI) and must not promise a coach reads every result:
 * family and adult-athlete answers are read directly in the app. The app's en / self texts are
 * checked against this one in services/care/safety/consent-text.test.ts.
 */
const AI_CONSENT_ITEMS = [
  "first name",
  "age",
  "teams",
  "squad role",
  "shirt number",
  "attendance",
  "register status",
  "assessment results",
  "session balances",
  "invoice lines",
  "outside Qatar",
  "Claude API in the United States",
  "Amazon Bedrock in the EU (Sweden)",
  "is hosted on Google Cloud in Doha, Qatar",
  "directly in the app",
] as const;

describe("the AI consent text", () => {
  it("lists what is sent, where, and who reads it", () => {
    const t = CONSENT_CENTER_LABELS.ai.description;
    for (const item of AI_CONSENT_ITEMS) expect(t).toContain(item);
    expect(t).not.toContain("a coach checks");
  });

  it("names match video AI as the code runs it (ACA-2499)", () => {
    const t = CONSENT_CENTER_LABELS.ai.description;
    for (const item of [
      // Only where the academy turned on `ai.video.ask.outsideUs`.
      "If your academy turns it on",
      "questions about a match analysed from video",
      "short match summary",
      // agent/video-ask-facts.ts: events and measured numbers, never a frame.
      "times of match events and measured numbers",
      "never the video, a picture or a face",
      // Named only for a coach-confirmed track with the Video analysis yes as well.
      "only when a coach has confirmed who is who",
      "said yes to Video analysis",
      '"a player of ours"',
      "Only the coaches of your child's team can ask",
    ])
      expect(t).toContain(item);
    // The passage follows the hosting text (ACA-2125): no storage claim for the UAE.
    expect(t).not.toMatch(/\bUAE\b/);
  });

  it("is a new text version, so a yes to the words without the video passage is asked again", () => {
    expect(AI_CONSENT_TEXT_VERSION).not.toBe("2026-11-23.1");
    expect(AI_CONSENT_TEXT_VERSION).toBe("2026-11-28.1");
  });
});

describe("the AI consent text version (A9)", () => {
  it("the AI kind is versioned at the current version; so are photo and the video kinds, nothing else", () => {
    expect(consentTextVersion("ai")).toBe(AI_CONSENT_TEXT_VERSION);
    expect(AI_CONSENT_TEXT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    // The video analysis (B1) and skills challenges (B11) texts carry their own versions, and the
    // photo text one since ACA-1883.
    expect(consentTextVersion("photo")).toBe(PHOTO_CONSENT_TEXT_VERSION);
    const versioned = ["photo", "ai", "video_analysis", "skills_challenges"];
    for (const k of versioned)
      expect(consentTextVersion(k as never)).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    for (const k of CONSENT_CENTER_KINDS.filter((x) => !versioned.includes(x)))
      expect(consentTextVersion(k)).toBeNull();
  });
});

describe("a photo yes with no wording version (ACA-1883)", () => {
  const DAY = 86_400_000;
  const opened = "2026-12-01T00:00:00.000Z";
  const photo = (granted: boolean, at: string, textVersion: string | null): ConsentEntry => ({
    id: `cns_${at}`,
    athleteId: "ath_adam" as ConsentEntry["athleteId"],
    kind: "photo",
    granted,
    by: "usr_sara" as ConsentEntry["by"],
    byName: "Sara",
    at,
    note: null,
    textVersion,
  });
  const old = [photo(true, "2026-01-01T00:00:00.000Z", null)];
  const at = (days: number) => new Date(Date.parse(opened) + days * DAY);

  it("is asked again and still counts for 30 days from when the re-ask began", () => {
    const now = at(UNVERSIONED_PHOTO_GRACE_DAYS - 1);
    const c = currentConsents(old, "ath_adam", {
      unversionedPhoto: { reask: true, openedAt: opened },
      now,
    }).photo;
    expect(c).toMatchObject({ granted: true, askAgain: true, textVersion: null });
    expect(c.graceUntil).toBe(at(UNVERSIONED_PHOTO_GRACE_DAYS).toISOString());
    expect(consentInForce("photo", c, now)).toBe(true);
  });

  it("then counts as no until the person answers again", () => {
    const policy = { reask: true, openedAt: opened };
    const now = at(UNVERSIONED_PHOTO_GRACE_DAYS);
    const c = currentConsents(old, "ath_adam", { unversionedPhoto: policy, now }).photo;
    expect(c.granted).toBe(true); // the record stays
    expect(consentInForce("photo", c, now)).toBe(false);
    // A new yes to the current words counts, with no grace and nothing to ask.
    const again = [...old, photo(true, "2027-01-02T00:00:00.000Z", PHOTO_CONSENT_TEXT_VERSION)];
    const n = currentConsents(again, "ath_adam", { unversionedPhoto: policy, now }).photo;
    expect(n).toMatchObject({ granted: true, askAgain: false });
    expect(n.graceUntil).toBeUndefined();
    expect(consentInForce("photo", n, now)).toBe(true);
  });

  it("counts as before and is not asked again when the academy turns the re-ask off", () => {
    const now = at(365);
    const c = currentConsents(old, "ath_adam", {
      unversionedPhoto: { reask: false, openedAt: null },
      now,
    }).photo;
    expect(c).toMatchObject({ granted: true, askAgain: false });
    expect(consentInForce("photo", c, now)).toBe(true);
  });

  it("the default asks again and runs the grace from now; a no is never touched", () => {
    expect(DEFAULT_UNVERSIONED_PHOTO_POLICY).toEqual({ reask: true, openedAt: null });
    const c = currentConsents(old, "ath_adam").photo;
    expect(c.askAgain).toBe(true);
    expect(canShowInMedia("ath_adam", old, "photo")).toBe(true);
    const no = [photo(false, "2026-01-01T00:00:00.000Z", null)];
    expect(currentConsents(no, "ath_adam").photo).toMatchObject({
      granted: false,
      askAgain: false,
    });
  });
});

describe("visibleConsentKinds (D3: ask only about what the academy uses)", () => {
  // ACA-2584: emergency treatment and transport moved here from people and are always asked.
  const ALWAYS = [
    "photo",
    "video",
    "medical_sharing",
    "emergency_treatment",
    "transport",
    "data_sharing",
  ];

  it("shows every kind while every feature is on, in the centre's order", () => {
    expect(
      visibleConsentKinds({
        marketing: true,
        videoAnalysis: true,
        skillsChallenges: true,
        leaderboardNames: true,
        ai: true,
      }),
    ).toEqual(CONSENT_CENTER_KINDS);
  });

  it("keeps only the always-shown kinds while every feature is off", () => {
    expect(
      visibleConsentKinds({
        marketing: false,
        videoAnalysis: false,
        skillsChallenges: false,
        leaderboardNames: false,
        ai: false,
      }),
    ).toEqual(ALWAYS);
  });

  it("hides a kind whose answer is missing or unreadable (fails closed)", () => {
    expect(visibleConsentKinds(null)).toEqual(ALWAYS);
    expect(visibleConsentKinds(undefined)).toEqual(ALWAYS);
    expect(visibleConsentKinds({})).toEqual(ALWAYS);
    expect(visibleConsentKinds({ ai: "yes" as unknown as boolean })).toEqual(ALWAYS);
  });

  it("each feature shows only its own kind", () => {
    expect(visibleConsentKinds({ marketing: true })).toEqual([...ALWAYS, "marketing"]);
    expect(visibleConsentKinds({ ai: true })).toEqual([...ALWAYS, "ai"]);
    expect(visibleConsentKinds({ videoAnalysis: true })).toEqual([...ALWAYS, "video_analysis"]);
    expect(visibleConsentKinds({ skillsChallenges: true })).toEqual([
      ...ALWAYS,
      "skills_challenges",
    ]);
    expect(visibleConsentKinds({ leaderboardNames: true })).toEqual([
      ...ALWAYS,
      "leaderboard_name",
    ]);
  });
});
