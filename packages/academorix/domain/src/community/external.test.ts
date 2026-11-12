import { describe, expect, it } from "vitest";

import {
  communityExternalRefusals,
  communityExternalWithdrawalApplies,
  communityMarketingConsent,
  communityNotice,
  communitySettings,
  COMMUNITY_RATE_LIMITS,
  DEFAULT_COMMUNITY_SETTINGS,
} from "./index";

/*
 * Sharing a post to the academy's own public social channels (decisions.md CD-22): off by
 * default, never automatic, and a child leaves the academy only with photo consent and an
 * explicit Marketing "yes".
 */

const yes = { photo: true, video: true, marketing: true };
const post = {
  kind: "post" as const,
  state: "published" as const,
  isShare: false,
  authorKind: "staff" as const,
  authorMinor: false,
  body: "Well played on Saturday",
  media: [] as { kind: "image" | "video" }[],
  taggedAthleteIds: [] as string[],
  noAthletesConfirmed: false,
};
const check = (
  over: Partial<Parameters<typeof communityExternalRefusals>[0]> = {},
  p: Partial<typeof post> = {},
) =>
  communityExternalRefusals({
    enabled: true,
    connected: true,
    underReview: false,
    consent: {},
    ...over,
    post: { ...post, ...p },
  }).map((r) => r.code);

describe("community external publishing: the setting", () => {
  it("is off by default and only a boolean true turns it on", () => {
    expect(DEFAULT_COMMUNITY_SETTINGS.externalPublishing).toBe(false);
    expect(communitySettings({}).externalPublishing).toBe(false);
    expect(communitySettings({ "community.externalPublishing": "true" }).externalPublishing).toBe(
      false,
    );
    expect(communitySettings({ "community.externalPublishing": true }).externalPublishing).toBe(
      true,
    );
  });
  it("is rate limited", () => {
    expect(COMMUNITY_RATE_LIMITS.external.max).toBeLessThanOrEqual(10);
  });
});

describe("communityMarketingConsent", () => {
  const base = { photoConsent: true, status: "active" };
  it("needs an explicit Marketing yes: no decision is no", () => {
    expect(communityMarketingConsent(base)).toBe(false);
    expect(communityMarketingConsent({ ...base, ccMarketing: null })).toBe(false);
    expect(communityMarketingConsent({ ...base, ccMarketing: false })).toBe(false);
    expect(communityMarketingConsent({ ...base, ccMarketing: true })).toBe(true);
  });
  it("never holds without photo consent, or for an unknown or archived athlete", () => {
    expect(communityMarketingConsent({ ...base, photoConsent: false, ccMarketing: true })).toBe(
      false,
    );
    expect(communityMarketingConsent({ ...base, ccPhoto: false, ccMarketing: true })).toBe(false);
    expect(communityMarketingConsent({ ...base, status: "archived", ccMarketing: true })).toBe(
      false,
    );
    expect(communityMarketingConsent(undefined)).toBe(false);
  });
});

describe("communityExternalRefusals", () => {
  it("a staff member's published text post may go out", () => {
    expect(check()).toEqual([]);
  });
  it("refuses while the academy has it off, or has no account connected", () => {
    expect(check({ enabled: false })).toEqual(["off"]);
    expect(check({ connected: false })).toEqual(["not_connected"]);
  });
  it("stories, shares, held and removed posts and anything under review stay inside", () => {
    expect(check({}, { kind: "story" })).toEqual(["story"]);
    expect(check({}, { isShare: true })).toEqual(["shared"]);
    expect(check({}, { state: "held" })).toEqual(["not_published"]);
    expect(check({}, { state: "removed" })).toEqual(["not_published"]);
    expect(check({ underReview: true })).toEqual(["under_review"]);
  });
  it("an under-18 author's post never goes out; nor a guardian's or an adult athlete's", () => {
    expect(check({}, { authorKind: "athlete", authorMinor: true })).toEqual(["minor_author"]);
    expect(check({}, { authorKind: "athlete" })).toEqual(["author_not_staff"]);
    expect(check({}, { authorKind: "guardian" })).toEqual(["author_not_staff"]);
  });
  it("a post with no text has nothing to send (media is never sent)", () => {
    expect(
      check({}, { body: "  ", media: [{ kind: "image" }], noAthletesConfirmed: true }),
    ).toEqual(["no_text"]);
  });
  it("media with no tagged athlete needs the no-athletes confirmation", () => {
    expect(check({}, { media: [{ kind: "image" }] })).toEqual(["athletes_unconfirmed"]);
    expect(check({}, { media: [{ kind: "image" }], noAthletesConfirmed: true })).toEqual([]);
  });
  it("every tagged athlete needs photo consent and a Marketing yes", () => {
    const p = { media: [{ kind: "image" as const }], taggedAthleteIds: ["ath_a", "ath_b"] };
    expect(check({ consent: { ath_a: yes, ath_b: yes } }, p)).toEqual([]);
    expect(check({ consent: { ath_a: yes, ath_b: { ...yes, marketing: false } } }, p)).toEqual([
      "consent_missing",
    ]);
    expect(check({ consent: { ath_a: yes, ath_b: { ...yes, photo: false } } }, p)).toEqual([
      "consent_missing",
    ]);
    // An athlete with no facts has no consent.
    expect(check({ consent: { ath_a: yes } }, p)).toEqual(["consent_missing"]);
    // A tagged athlete on a text post counts too: the post is about them.
    expect(check({}, { taggedAthleteIds: ["ath_a"] })).toEqual(["consent_missing"]);
  });
  it("a clip also needs the Video yes", () => {
    const p = { media: [{ kind: "video" as const }], taggedAthleteIds: ["ath_a"] };
    expect(check({ consent: { ath_a: { ...yes, video: false } } }, p)).toEqual(["consent_missing"]);
    expect(check({ consent: { ath_a: yes } }, p)).toEqual([]);
  });
  it("says how many lack consent, never who", () => {
    const r = communityExternalRefusals({
      enabled: true,
      connected: true,
      underReview: false,
      consent: {},
      post: { ...post, taggedAthleteIds: ["ath_a", "ath_b", "ath_a"] },
    });
    expect(r[0]!.message).toMatch(/^2 tagged athletes/);
    expect(r[0]!.message).not.toMatch(/ath_/);
  });
  it("lists every reason at once", () => {
    expect(
      check(
        { enabled: false, underReview: true },
        { kind: "story", state: "held", authorKind: "athlete", authorMinor: true },
      ),
    ).toEqual(["off", "story", "not_published", "under_review", "minor_author"]);
  });
});

describe("withdrawal after a post went out", () => {
  it("photo and marketing always apply; video only to a post that carried a clip", () => {
    expect(communityExternalWithdrawalApplies("photo", { hadClip: false })).toBe(true);
    expect(communityExternalWithdrawalApplies("marketing", { hadClip: false })).toBe(true);
    expect(communityExternalWithdrawalApplies("video", { hadClip: false })).toBe(false);
    expect(communityExternalWithdrawalApplies("video", { hadClip: true })).toBe(true);
    expect(communityExternalWithdrawalApplies("medical_sharing", { hadClip: true })).toBe(false);
  });
  it("the notice is a fixed sentence with no name", () => {
    const n = communityNotice("external_consent_withdrawn");
    expect(n.title).toBe("Take a post down from your social channels");
    expect(n.body).toMatch(/Remove it there/);
  });
});
