import { describe, expect, it } from "vitest";

import {
  communityExternalRefusals,
  communityExternalWithdrawalApplies,
  communityMarketingConsent,
  communityNamesInText,
  communityNotice,
  COMMUNITY_EXTERNAL_OPEN_STATES,
  communitySettings,
  COMMUNITY_RATE_LIMITS,
  DEFAULT_COMMUNITY_SETTINGS,
} from "../index";

/*
 * Sharing a post to the academy's own public social channels (decisions.md CD-22): off by
 * default, never automatic, and a child leaves the academy only with photo consent and an
 * explicit Marketing "yes".
 */

const yes = { photo: true, video: true, marketing: true };
const post: Parameters<typeof communityExternalRefusals>[0]["post"] = {
  kind: "post",
  state: "published",
  isShare: false,
  authorKind: "staff",
  authorMinor: false,
  body: "Well played on Saturday",
  media: [],
  taggedAthleteIds: [],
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
  it("a child named in the text must be tagged: the consent check follows the tags", () => {
    expect(check({ namedUntagged: 1 })).toEqual(["named_untagged"]);
    const r = communityExternalRefusals({
      enabled: true,
      connected: true,
      underReview: false,
      consent: {},
      post,
      namedUntagged: 2,
    });
    expect(r[0]!.message).toMatch(/^The text names 2 athletes/);
    expect(check({ namedUntagged: 0 })).toEqual([]);
  });
  it("the sender confirms the text names nobody else; the check before the dialog doesn't ask", () => {
    expect(check({ textConfirmed: false })).toEqual(["text_unconfirmed"]);
    expect(check({ textConfirmed: true })).toEqual([]);
    expect(check({ textConfirmed: null })).toEqual([]);
    expect(check()).toEqual([]);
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
  it("photo and marketing always apply; community video only to a post that carried a clip", () => {
    expect(communityExternalWithdrawalApplies("photo", { hadClip: false })).toBe(true);
    expect(communityExternalWithdrawalApplies("marketing", { hadClip: false })).toBe(true);
    expect(communityExternalWithdrawalApplies("community_video", { hadClip: false })).toBe(false);
    expect(communityExternalWithdrawalApplies("community_video", { hadClip: true })).toBe(true);
    // ACA-3163: the coaching video consent no longer decides community clips.
    expect(communityExternalWithdrawalApplies("video", { hadClip: true })).toBe(false);
    expect(communityExternalWithdrawalApplies("medical_sharing", { hadClip: true })).toBe(false);
  });
  it("a record still out is sending, sent or unconfirmed; a refused one never left", () => {
    expect([...COMMUNITY_EXTERNAL_OPEN_STATES].sort()).toEqual(["sending", "sent", "unconfirmed"]);
  });
  it("a removal or a child-safety review has its own fixed sentence", () => {
    const n = communityNotice("external_take_down");
    expect(n.title).toBe("Take a post down from your social channels");
    expect(n.body).toMatch(/removed or is under review/);
  });
  it("the notice is a fixed sentence with no name", () => {
    const n = communityNotice("external_consent_withdrawn");
    expect(n.title).toBe("Take a post down from your social channels");
    expect(n.body).toMatch(/Remove it there/);
  });
});

describe("communityNamesInText", () => {
  const athletes = [
    { athleteId: "ath_adam", firstName: "Adam", lastName: "Haddad" },
    { athleteId: "ath_adam2", firstName: "ADAM", lastName: "haddad" },
    { athleteId: "ath_zoe", firstName: "Zoé", lastName: "Müller" },
    { athleteId: "ath_omar", firstName: "عُمَر", lastName: "الحدّاد" },
    { athleteId: "ath_ivan", firstName: "Иван", lastName: "Петров" },
    { athleteId: "ath_blank", firstName: "Will", lastName: "" },
  ];
  const named = (t: string) => communityNamesInText(t, athletes);

  it("finds a first and last name as whole words, in either order, whatever the case", () => {
    expect(named("Player of the week: adam HADDAD, U10, 4 goals")).toEqual([
      ["ath_adam", "ath_adam2"],
    ]);
    expect(named("Haddad, Adam scored twice")).toEqual([["ath_adam", "ath_adam2"]]);
    expect(named("Well done Zoe Muller!")).toEqual([["ath_zoe"]]);
    expect(named("مبروك عمر الحداد")).toEqual([["ath_omar"]]);
    expect(named("Молодец, ИВАН ПЕТРОВ")).toEqual([["ath_ivan"]]);
  });

  it("a first name alone, part of a word or an athlete with half a name is not a match", () => {
    expect(named("Well done Adam")).toEqual([]);
    expect(named("Adamant Haddadson")).toEqual([]);
    expect(named("Will power")).toEqual([]);
    expect(named("")).toEqual([]);
  });

  it("finds the first name with the last initial, the form the app shows for an under-18 (S2)", () => {
    expect(named("Well done Adam H. (U10)")).toEqual([["ath_adam", "ath_adam2"]]);
    expect(named("Player of the match: Zoé M")).toEqual([["ath_zoe"]]);
    expect(named("Молодец, Иван П.!")).toEqual([["ath_ivan"]]);
    // Another initial, or the initial inside a word, is not that child.
    expect(named("Well done Adam K.")).toEqual([]);
    expect(named("Adam has scored")).toEqual([]);
  });

  it("each distinct name is one entry", () => {
    expect(named("Adam Haddad and Zoé Müller")).toHaveLength(2);
  });
});
