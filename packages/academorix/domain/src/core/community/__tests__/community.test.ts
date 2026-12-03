import { describe, expect, it } from "vitest";

import {
  COMMUNITY_EMOJI_GROUPS,
  COMMUNITY_NOTICE_KINDS,
  COMMUNITY_QUICK_REACTIONS,
  communityAudienceReaches,
  communityAudienceReachesFamily,
  communityAuthorName,
  communityCanComment,
  communityCanGoLive,
  communityCanPost,
  communityCheckContent,
  communityCheckShare,
  communityCheckTags,
  communityCommentState,
  communityConsentHolds,
  communityNotice,
  communityPublishState,
  communityReplayUntil,
  communityReportOutcome,
  communityReportReasonFits,
  communityReportReasonsFor,
  communityRetention,
  communitySettings,
  communityStoryExpiresAt,
  communityTagsShownTo,
  communityVisible,
  DEFAULT_COMMUNITY_SETTINGS,
  normaliseCommunityText,
  parseBlockedWords,
  communityContactDetails,
  screenCommunityText,
  searchCommunityEmoji,
  summarizeCommunityReactions,
  validateCommunityComment,
  validateCommunityReaction,
  validateCommunityReport,
  validateModeration,
  type CommunityActor,
  type CommunityViewer,
  communityMediaConsent,
  communityDecisionRefusal,
} from "../index";

const S = DEFAULT_COMMUNITY_SETTINGS;
const now = new Date("2026-11-11T10:00:00.000Z");

const viewer = (over: Partial<CommunityViewer> = {}): CommunityViewer => ({
  userId: "usr_me",
  staffPaths: ["elite.football.u12"],
  familyPaths: [],
  childIds: [],
  selfAthleteId: null,
  blockedUserIds: new Set(),
  ...over,
});

const item = (over = {}) => ({
  state: "published" as const,
  authorUserId: "usr_coach",
  audiencePath: "elite.football.u12",
  taggedAthleteIds: [] as string[],
  ...over,
});

const staff: CommunityActor = { kind: "staff", minor: false, rulesAccepted: true };
const guardian: CommunityActor = { kind: "guardian", minor: false, rulesAccepted: true };
const adultAthlete: CommunityActor = { kind: "athlete", minor: false, rulesAccepted: true };
const minorAthlete: CommunityActor = { kind: "athlete", minor: true, rulesAccepted: true };

describe("community settings", () => {
  it("defaults are the safe ones: staff post, under-18s are held and can't comment", () => {
    expect(communitySettings({})).toEqual(S);
    expect(S).toMatchObject({
      guardiansMayPost: false,
      athletesMayPost: false,
      minorsMayComment: false,
      holdMinors: true,
      reportThreshold: 3,
      replayDays: 7,
    });
  });

  it("ignores values of the wrong type or out of range", () => {
    const s = communitySettings({
      "community.posting.guardians": "yes",
      "community.reportThreshold": 0,
      "community.live.replayDays": 90,
      "community.minors.holdForApproval": false,
      "community.blockedWords": "Loser, loser\nnoob , x",
      "community.moderationContact": "  welfare@academy.test ",
    });
    expect(s.guardiansMayPost).toBe(false);
    expect(s.reportThreshold).toBe(3);
    expect(s.replayDays).toBe(7);
    expect(s.holdMinors).toBe(false);
    expect(s.blockedWords).toEqual(["loser", "noob"]);
    expect(s.moderationContact).toBe("welfare@academy.test");
    expect(parseBlockedWords(42)).toEqual([]);
  });
});

describe("who sees what", () => {
  it("an audience reaches members above, at and below its node, never a sibling", () => {
    expect(communityAudienceReaches("elite.football.u12", ["elite.football.u12"])).toBe(true);
    expect(communityAudienceReaches("elite", ["elite.football.u12"])).toBe(true);
    expect(communityAudienceReaches("elite.football.u12", ["elite"])).toBe(true);
    expect(communityAudienceReaches("elite.football.u14", ["elite.football.u12"])).toBe(false);
    expect(communityAudienceReaches("elite.footballers", ["elite.football"])).toBe(false);
    expect(communityAudienceReaches("elite", [])).toBe(false);
  });

  it("a family reaches the nodes at and above their athletes, never a sibling team or below", () => {
    const family = ["elite.football.u12"];
    expect(communityAudienceReachesFamily("elite.football.u12", family)).toBe(true);
    expect(communityAudienceReachesFamily("elite.football", family)).toBe(true);
    expect(communityAudienceReachesFamily("elite", family)).toBe(true);
    expect(communityAudienceReachesFamily("elite.football.u14", family)).toBe(false);
    // An athlete placed on the branch does not open every team under it to their family.
    expect(communityAudienceReachesFamily("elite.football.u14", ["elite.football"])).toBe(false);
    const g = viewer({ staffPaths: [], familyPaths: family });
    expect(communityVisible(item(), g, now)).toBe(true);
    expect(communityVisible(item({ audiencePath: "elite" }), g, now)).toBe(true);
    expect(communityVisible(item({ audiencePath: "elite.football.u14" }), g, now)).toBe(false);
  });

  it("a member outside the audience sees nothing", () => {
    expect(communityVisible(item({ audiencePath: "elite.football.u14" }), viewer(), now)).toBe(
      false,
    );
  });

  it("a guardian always sees a post featuring their child, even outside its audience", () => {
    const post = item({ audiencePath: "elite.football.u14", taggedAthleteIds: ["ath_kid"] });
    expect(communityVisible(post, viewer({ childIds: ["ath_kid"] }), now)).toBe(true);
    expect(communityVisible(post, viewer({ selfAthleteId: "ath_kid" }), now)).toBe(true);
    expect(communityVisible(post, viewer({ childIds: ["ath_other"] }), now)).toBe(false);
  });

  it("held and removed items are hidden from everyone but the author (held only)", () => {
    expect(communityVisible(item({ state: "held" }), viewer(), now)).toBe(false);
    expect(communityVisible(item({ state: "removed" }), viewer(), now)).toBe(false);
    const mine = viewer({ userId: "usr_coach" });
    expect(communityVisible(item({ state: "held" }), mine, now)).toBe(true);
    expect(communityVisible(item({ state: "removed" }), mine, now)).toBe(false);
  });

  it("a story disappears at its expiry, for the author too", () => {
    const at = communityStoryExpiresAt(new Date("2026-11-10T10:00:00.000Z"));
    expect(at.toISOString()).toBe("2026-11-11T10:00:00.000Z");
    expect(communityVisible(item({ expiresAt: at }), viewer(), now)).toBe(false);
    expect(communityVisible(item({ expiresAt: at }), viewer({ userId: "usr_coach" }), now)).toBe(
      false,
    );
    expect(
      communityVisible(item({ expiresAt: new Date(now.getTime() + 1000) }), viewer(), now),
    ).toBe(true);
  });

  it("a blocked author's items and an item the viewer reported are hidden", () => {
    expect(communityVisible(item(), viewer({ blockedUserIds: new Set(["usr_coach"]) }), now)).toBe(
      false,
    );
    expect(communityVisible(item({ reportedByViewer: true }), viewer(), now)).toBe(false);
  });
});

describe("who may post", () => {
  const base = { staffMayPost: false, participates: true, audienceWithinGrants: true, settings: S };

  it("staff with the permission post; staff without it don't", () => {
    expect(communityCanPost({ ...base, actor: staff, staffMayPost: true })).toBeNull();
    expect(communityCanPost({ ...base, actor: staff })).toMatch(/role can't post/);
  });

  it("guardians and athletes can't post by default", () => {
    expect(communityCanPost({ ...base, actor: guardian })).toMatch(/Only staff/);
    expect(communityCanPost({ ...base, actor: adultAthlete })).toMatch(/Only staff/);
    expect(communityCanPost({ ...base, actor: minorAthlete })).toMatch(/Only staff/);
  });

  it("the academy can switch guardians and athletes on separately", () => {
    const g = { ...S, guardiansMayPost: true };
    expect(communityCanPost({ ...base, actor: guardian, settings: g })).toBeNull();
    expect(communityCanPost({ ...base, actor: adultAthlete, settings: g })).toMatch(/Only staff/);
    const a = { ...S, athletesMayPost: true };
    expect(communityCanPost({ ...base, actor: minorAthlete, settings: a })).toBeNull();
    expect(communityCanPost({ ...base, actor: guardian, settings: a })).toMatch(/Only staff/);
  });

  it("nobody posts to an audience wider than their own grants, or before accepting the rules", () => {
    expect(
      communityCanPost({ ...base, actor: staff, staffMayPost: true, audienceWithinGrants: false }),
    ).toMatch(/can't post to this group/);
    expect(
      communityCanPost({
        ...base,
        actor: { ...staff, rulesAccepted: false },
        staffMayPost: true,
      }),
    ).toMatch(/rules/);
    expect(
      communityCanPost({
        ...base,
        actor: guardian,
        participates: false,
        settings: { ...S, guardiansMayPost: true },
      }),
    ).toMatch(/role can't post/);
  });
});

describe("hold for approval", () => {
  const base = { authorModerates: false, textFlagged: false, settings: S };

  it("a staff post goes out; an under-18's post is held by default", () => {
    expect(communityPublishState({ ...base, actor: staff })).toEqual({
      state: "published",
      holdReason: null,
    });
    expect(communityPublishState({ ...base, actor: minorAthlete })).toEqual({
      state: "held",
      holdReason: "minor_author",
    });
  });

  it("the academy can turn the under-18 hold off", () => {
    expect(
      communityPublishState({
        ...base,
        actor: minorAthlete,
        settings: { ...S, holdMinors: false },
      }).state,
    ).toBe("published");
  });

  it("pre-moderation holds everyone but a moderator; the filter holds everyone", () => {
    const pre = { ...S, preModeration: true };
    expect(communityPublishState({ ...base, actor: staff, settings: pre }).holdReason).toBe(
      "pre_moderation",
    );
    expect(
      communityPublishState({ ...base, actor: staff, settings: pre, authorModerates: true }).state,
    ).toBe("published");
    expect(
      communityPublishState({ ...base, actor: staff, authorModerates: true, textFlagged: true })
        .holdReason,
    ).toBe("filter");
  });
});

describe("content and the photo-consent gate", () => {
  const img = { kind: "image" as const };
  const clip = (s: number) => ({ kind: "video" as const, durationSeconds: s });

  it("a post needs text or media; limits on photos and clips", () => {
    const post = { kind: "post" as const, isShare: false };
    expect(communityCheckContent({ ...post, body: " ", media: [] })).toMatch(/Write something/);
    expect(communityCheckContent({ ...post, body: "Well done U12s", media: [] })).toBeNull();
    expect(
      communityCheckContent({ ...post, body: "", media: Array.from({ length: 10 }, () => img) }),
    ).toBeNull();
    expect(
      communityCheckContent({ ...post, body: "", media: Array.from({ length: 11 }, () => img) }),
    ).toMatch(/up to 10/);
    expect(communityCheckContent({ ...post, body: "", media: [img, clip(10)] })).toMatch(
      /not both/,
    );
    expect(communityCheckContent({ ...post, body: "", media: [clip(61)] })).toMatch(/60 seconds/);
    expect(communityCheckContent({ ...post, body: "x".repeat(2001), media: [] })).toMatch(/2000/);
  });

  it("a story is exactly one photo or clip; a share adds no media and is never a story", () => {
    const story = { kind: "story" as const, isShare: false, body: "" };
    expect(communityCheckContent({ ...story, media: [] })).toMatch(/one photo/);
    expect(communityCheckContent({ ...story, media: [img, img] })).toMatch(/one photo/);
    expect(communityCheckContent({ ...story, media: [img] })).toBeNull();
    expect(communityCheckContent({ kind: "post", isShare: true, body: "", media: [] })).toBeNull();
    expect(communityCheckContent({ kind: "post", isShare: true, body: "", media: [img] })).toMatch(
      /share/,
    );
    expect(communityCheckContent({ kind: "story", isShare: true, body: "", media: [] })).toMatch(
      /story/,
    );
  });

  it("media needs tagged athletes or the explicit confirmation that none are shown", () => {
    const none = { hasMedia: true, taggedAthleteIds: [], noAthletesConfirmed: false, consent: {} };
    expect(communityCheckTags(none).ok).toBe(false);
    expect(communityCheckTags({ ...none, noAthletesConfirmed: true }).ok).toBe(true);
    expect(communityCheckTags({ ...none, hasMedia: false }).ok).toBe(true);
    expect(
      communityCheckTags({
        hasMedia: true,
        taggedAthleteIds: ["ath_a"],
        noAthletesConfirmed: true,
        consent: { ath_a: true },
      }).ok,
    ).toBe(false);
  });

  it("refuses when any tagged athlete lacks consent, and says how many, never who", () => {
    const r = communityCheckTags({
      hasMedia: true,
      taggedAthleteIds: ["ath_a", "ath_b", "ath_c", "ath_a"],
      noAthletesConfirmed: false,
      consent: { ath_a: true, ath_b: false },
    });
    expect(r).toMatchObject({ ok: false, withoutConsent: 2 });
    expect(r.reason).toMatch(/^2 tagged athletes have no photo consent/);
    expect(r.reason).not.toMatch(/ath_/);
    expect(
      communityCheckTags({
        hasMedia: true,
        taggedAthleteIds: ["ath_a"],
        noAthletesConfirmed: false,
        consent: { ath_a: true },
      }),
    ).toEqual({ ok: true, reason: null, withoutConsent: 0 });
  });

  it("a text post that tags an athlete without consent is refused too", () => {
    expect(
      communityCheckTags({
        hasMedia: false,
        taggedAthleteIds: ["ath_b"],
        noAthletesConfirmed: false,
        consent: {},
      }).withoutConsent,
    ).toBe(1);
  });

  it("consent is checked again at read time", () => {
    expect(communityConsentHolds(["ath_a"], { ath_a: true })).toBe(true);
    expect(communityConsentHolds(["ath_a", "ath_b"], { ath_a: true })).toBe(false);
    expect(communityConsentHolds([], {})).toBe(true);
  });
});

describe("sharing", () => {
  const original = { kind: "post" as const, state: "published" as const, audiencePath: "elite" };

  it("a share stays inside the original's audience", () => {
    const base = { original, originalIsShare: false };
    expect(communityCheckShare({ ...base, newAudiencePath: "elite" })).toBeNull();
    expect(communityCheckShare({ ...base, newAudiencePath: "elite.football.u12" })).toBeNull();
    expect(
      communityCheckShare({
        original: { ...original, audiencePath: "elite.football.u12" },
        originalIsShare: false,
        newAudiencePath: "elite",
      }),
    ).toMatch(/smaller one/);
    expect(
      communityCheckShare({
        original: { ...original, audiencePath: "elite.football.u12" },
        originalIsShare: false,
        newAudiencePath: "elite.football.u14",
      }),
    ).toMatch(/smaller one/);
  });

  it("stories, held or removed posts, and shares of shares can't be shared", () => {
    const to = { originalIsShare: false, newAudiencePath: "elite" };
    expect(communityCheckShare({ ...to, original: null })).toMatch(/isn't available/);
    expect(communityCheckShare({ ...to, original: { ...original, state: "held" } })).toMatch(
      /isn't available/,
    );
    expect(communityCheckShare({ ...to, original: { ...original, kind: "story" } })).toMatch(
      /Stories/,
    );
    expect(communityCheckShare({ ...to, original, originalIsShare: true })).toMatch(/original/);
  });
});

describe("comments and replies", () => {
  const open = { state: "published" as const, commentsOff: false };
  const base = {
    mayTakePart: true,
    target: open,
    parent: null,
    blockedByAuthor: false,
    settings: S,
  };

  it("staff, guardians and adult athletes comment; under-18s can't by default", () => {
    for (const actor of [staff, guardian, adultAthlete])
      expect(communityCanComment({ ...base, actor })).toBeNull();
    expect(communityCanComment({ ...base, actor: minorAthlete })).toMatch(/under 18 can react/);
    expect(
      communityCanComment({
        ...base,
        actor: minorAthlete,
        settings: { minorsMayComment: true },
      }),
    ).toBeNull();
  });

  it("no comments on a held post, with comments off, when blocked, or without the rules", () => {
    expect(
      communityCanComment({ ...base, actor: guardian, target: { ...open, state: "held" } }),
    ).toMatch(/closed/);
    expect(
      communityCanComment({ ...base, actor: guardian, target: { ...open, commentsOff: true } }),
    ).toMatch(/turned off/);
    expect(communityCanComment({ ...base, actor: guardian, blockedByAuthor: true })).toMatch(
      /can't comment on this post/,
    );
    expect(communityCanComment({ ...base, actor: guardian, mayTakePart: false })).toMatch(/role/);
    expect(communityCanComment({ ...base, actor: { ...guardian, rulesAccepted: false } })).toMatch(
      /rules/,
    );
  });

  it("replies go one level deep only, and never to a held or removed comment", () => {
    const top = { state: "published" as const, parentCommentId: null };
    expect(communityCanComment({ ...base, actor: guardian, parent: top })).toBeNull();
    expect(
      communityCanComment({
        ...base,
        actor: guardian,
        parent: { ...top, parentCommentId: "ccm_1" },
      }),
    ).toMatch(/first comment/);
    expect(
      communityCanComment({ ...base, actor: guardian, parent: { ...top, state: "removed" } }),
    ).toMatch(/isn't available/);
  });

  it("an under-18's comment is held; a flagged comment is held for anyone", () => {
    expect(communityCommentState({ actor: minorAthlete, textFlagged: false, settings: S })).toEqual(
      { state: "held", holdReason: "minor_author" },
    );
    expect(communityCommentState({ actor: staff, textFlagged: true, settings: S }).holdReason).toBe(
      "filter",
    );
    expect(communityCommentState({ actor: guardian, textFlagged: false, settings: S }).state).toBe(
      "published",
    );
  });

  it("validates length", () => {
    expect(validateCommunityComment("  ")).toMatch(/Write/);
    expect(validateCommunityComment("x".repeat(501))).toMatch(/500/);
    expect(validateCommunityComment("Great game!")).toBeNull();
  });
});

describe("reactions and emoji", () => {
  it("a reaction is one emoji, never text", () => {
    for (const ok of ["❤️", "👏", "👍🏽", "🏆", "🤸"])
      expect(validateCommunityReaction(ok)).toBeNull();
    for (const bad of ["", "lol", "👍 nice", "<3"])
      expect(validateCommunityReaction(bad)).not.toBeNull();
  });

  it("every emoji the picker offers is a valid reaction", () => {
    for (const g of COMMUNITY_EMOJI_GROUPS)
      for (const x of g.emoji)
        expect({ e: x.emoji, why: validateCommunityReaction(x.emoji) }).toEqual({
          e: x.emoji,
          why: null,
        });
    for (const q of COMMUNITY_QUICK_REACTIONS) expect(validateCommunityReaction(q)).toBeNull();
  });

  it("summarises counts without names, most used first", () => {
    const rows = [
      { userId: "a", emoji: "👏" },
      { userId: "b", emoji: "❤️" },
      { userId: "me", emoji: "❤️" },
    ];
    expect(summarizeCommunityReactions(rows, "me")).toEqual([
      { emoji: "❤️", count: 2, mine: true },
      { emoji: "👏", count: 1, mine: false },
    ]);
  });

  it("searches the picker by keyword", () => {
    expect(searchCommunityEmoji("trophy").map((x) => x.emoji)).toContain("🏆");
    expect(searchCommunityEmoji("football").map((x) => x.emoji)).toContain("⚽");
    expect(searchCommunityEmoji("zzzz")).toEqual([]);
    const all = searchCommunityEmoji("");
    expect(new Set(all.map((x) => x.emoji)).size).toBe(all.length);
  });
});

describe("reports and moderation", () => {
  it("a child-safety report holds the item at once and escalates", () => {
    expect(
      communityReportOutcome({ reason: "child_safety", openReports: 1, threshold: 3 }),
    ).toEqual({ hold: true, holdReason: "child_safety", escalate: true });
  });

  it("a child-without-a-photo-yes report holds the item at once for the moderators (ACA-3280)", () => {
    expect(
      communityReportOutcome({ reason: "no_photo_consent", openReports: 1, threshold: 3 }),
    ).toEqual({ hold: true, holdReason: "reports", escalate: false });
    expect(validateCommunityReport({ reason: "no_photo_consent", note: "" })).toBeNull();
  });

  it("offers a child-without-a-photo-yes report only on an item with a picture (ACA-3280)", () => {
    const fits = (targetType: "post" | "comment" | "live", hasPicture: boolean) =>
      communityReportReasonFits("no_photo_consent", { targetType, hasPicture });
    expect(fits("post", true)).toBe(true);
    expect(fits("post", false)).toBe(false);
    expect(fits("comment", true)).toBe(false);
    expect(fits("live", true)).toBe(false);
    expect(
      communityReportReasonFits("child_safety", { targetType: "live", hasPicture: false }),
    ).toBe(true);
    expect(communityReportReasonsFor({ targetType: "comment", hasPicture: false })).toEqual([
      "inappropriate",
      "child_safety",
      "bullying",
      "spam",
      "other",
    ]);
    expect(communityReportReasonsFor({ targetType: "post", hasPicture: true })).toContain(
      "no_photo_consent",
    );
  });

  it("other reasons hold at the academy's threshold", () => {
    const r = (openReports: number) =>
      communityReportOutcome({ reason: "bullying", openReports, threshold: 3 });
    expect(r(1).hold).toBe(false);
    expect(r(2).hold).toBe(false);
    expect(r(3)).toEqual({ hold: true, holdReason: "reports", escalate: false });
    expect(communityReportOutcome({ reason: "spam", openReports: 1, threshold: 0 }).hold).toBe(
      true,
    );
  });

  it("validates a report", () => {
    expect(validateCommunityReport({ reason: "nope", note: "" })).toMatch(/Choose/);
    expect(validateCommunityReport({ reason: "other", note: " " })).toMatch(/Tell us/);
    expect(validateCommunityReport({ reason: "spam", note: "" })).toBeNull();
    expect(validateCommunityReport({ reason: "spam", note: "x".repeat(501) })).toMatch(/500/);
  });

  it("a removal or escalation needs a reason; approve needs a held item", () => {
    expect(validateModeration({ action: "remove", reason: "", state: "published" })).toMatch(
      /Say why/,
    );
    expect(validateModeration({ action: "escalate", reason: " ", state: "held" })).toMatch(
      /Say why/,
    );
    expect(validateModeration({ action: "remove", reason: "Abusive", state: "held" })).toBeNull();
    expect(validateModeration({ action: "approve", reason: "", state: "held" })).toBeNull();
    expect(validateModeration({ action: "approve", reason: "", state: "published" })).toMatch(
      /isn't waiting/,
    );
    expect(validateModeration({ action: "restore", reason: "", state: "held" })).toMatch(
      /wasn't removed/,
    );
    expect(validateModeration({ action: "delete", reason: "x", state: "held" })).toMatch(/Choose/);
  });
});

describe("the text filter", () => {
  it("holds the built-in list and the academy's own words, whole words only", () => {
    expect(screenCommunityText("What a great game").flagged).toBe(false);
    expect(screenCommunityText("you are a loser", ["loser"])).toEqual({ flagged: true, hits: 1 });
    expect(screenCommunityText("the classic match", ["ass"]).flagged).toBe(false);
    expect(screenCommunityText("This is SH1T").flagged).toBe(true);
    expect(screenCommunityText("kill   yourself").flagged).toBe(true);
    expect(screenCommunityText("").flagged).toBe(false);
  });

  it("matches Arabic words with or without vowel marks", () => {
    expect(screenCommunityText("أنت غَبِيّ جدا", ["غبي"]).flagged).toBe(true);
    expect(normaliseCommunityText("Looooser!!")).toBe("loser");
  });

  it("holds English contact-seeking phrases, not ordinary requests", () => {
    for (const t of [
      "What's your number?",
      "send me your photo",
      "Don't tell your parents",
      "add me on snap",
    ])
      expect({ t, flagged: screenCommunityText(t).flagged }).toEqual({ t, flagged: true });
    for (const t of ["Send me the team sheet", "Call the office for the kit", "Great secret move"])
      expect({ t, flagged: screenCommunityText(t).flagged }).toEqual({ t, flagged: false });
  });

  it("an academy's own word ending in * holds any ending", () => {
    expect(screenCommunityText("total loserish play", ["loser*"]).flagged).toBe(true);
    expect(screenCommunityText("total loserish play", ["loser"]).flagged).toBe(false);
  });
});

describe("the text filter: apostrophes and contact details (review 2026-11-12, M6)", () => {
  it("matches a grooming phrase written without its apostrophe, or with a curly one", () => {
    expect(screenCommunityText("don't tell anyone").flagged).toBe(true);
    expect(screenCommunityText("dont tell anyone").flagged).toBe(true);
    expect(screenCommunityText("DONT TELL YOUR MUM ok").flagged).toBe(true);
    expect(screenCommunityText("don\u2019t tell your parents").flagged).toBe(true);
    expect(screenCommunityText("I don't know the score").flagged).toBe(false);
  });

  it("finds a phone number, an email, a link and an @handle in the text as written", () => {
    expect(communityContactDetails("my number is 050 123 4567")).toBe(1);
    expect(communityContactDetails("+971 (50) 123-4567")).toBe(1);
    expect(
      communityContactDetails("\u0660\u0665\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667"),
    ).toBe(1);
    expect(communityContactDetails("write to kid.coach+1@example.com")).toBe(1);
    expect(communityContactDetails("see https://example.com/x")).toBe(1);
    expect(communityContactDetails("snapchat.com/add/someone")).toBe(1);
    expect(communityContactDetails("add me @coach_omar")).toBe(1);
    expect(communityContactDetails("mail a@b.co or call 0501234567, @handle")).toBe(3);
  });

  it("leaves scores, times, dates, seasons and ages alone", () => {
    for (const ok of [
      "We won 3-1 today",
      "Training at 17:00 on pitch 2",
      "Match on 2026-11-14",
      "The 2025-2026 season starts",
      "U10 and U12, 25 players, 4 goals",
      "Well done, team!",
    ])
      expect(communityContactDetails(ok), ok).toBe(0);
  });

  it("is part of the verdict only when asked (comments, family posts), as a count", () => {
    const text = "dont tell your mum, my number is 050 123 4567";
    expect(screenCommunityText(text, [], { contactDetails: true })).toEqual({
      flagged: true,
      hits: 2,
    });
    expect(screenCommunityText("call the office on 04 123 4567")).toEqual({
      flagged: false,
      hits: 0,
    });
    expect(screenCommunityText("04 123 4567", [], { contactDetails: true }).flagged).toBe(true);
    expect(screenCommunityText("Great game", [], { contactDetails: true }).flagged).toBe(false);
  });
});

describe("the text filter in Arabic (DRAFT list, CD-23)", () => {
  const flagged = (t: string) => screenCommunityText(t).flagged;

  it("normalises vowel marks, tatweel and letter forms", () => {
    // Alef forms (أ إ آ ٱ), ya (ى ی), ta marbuta (ة) and tatweel.
    expect(normaliseCommunityText("أ إ آ ٱ")).toBe("ا ا ا ا");
    expect(normaliseCommunityText("مستوى")).toBe("مستوي");
    expect(normaliseCommunityText("صورة")).toBe("صوره");
    expect(normaliseCommunityText("كـــلب")).toBe("كلب");
    expect(normaliseCommunityText("غَبِيٌّ")).toBe("غبي");
  });

  it("holds insults and sexual terms, however they are written", () => {
    for (const t of [
      "انت شرموطة",
      "شـرمـوطــه",
      "يا كلـــب",
      "يا حَمار",
      "ولد لوطى",
      "اقتل نفسك",
      "والشرموطة",
    ])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: true });
  });

  it("holds asking a child for a number, a photo, privacy or a secret", () => {
    for (const t of [
      "عطني رقمك",
      "أعطني رقمك",
      "ابعتلي رقمك بسرعة",
      "كلمني خاص",
      "تعالي لوحدك",
      "لا تقول لأحد",
      "ولا تخبر أهلك",
      "ارسل صورتك",
      "صورة عارية",
    ])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: true });
  });

  it("leaves everyday words and sports talk alone", () => {
    for (const t of [
      "مبروك للفريق على الفوز",
      "حذاء نايك جديد",
      "تمرن لوحدك في البيت",
      "رأيت كلبا في الملعب",
      "كسب الفريق المباراة",
      "شاحنة بكس",
    ])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: false });
  });
});

describe("the text filter in Russian (DRAFT list, CD-23)", () => {
  const flagged = (t: string) => screenCommunityText(t).flagged;

  it("normalises case, ё and й", () => {
    expect(normaliseCommunityText("ЁЛКА")).toBe("елка");
    expect(normaliseCommunityText("Хуй")).toBe(normaliseCommunityText("хуи"));
  });

  it("holds obscenities in any case, with endings and Latin look-alike letters", () => {
    for (const t of [
      "ты сука",
      "СУКА",
      "cyka",
      "xyй",
      "ёбаный",
      "6лядь",
      "хуйня какая-то",
      "blyat",
    ])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: true });
  });

  it("holds asking a child for a number, privacy, a meeting alone or a secret", () => {
    for (const t of [
      "дай свой номер",
      "напиши мне в личку",
      "Никому не говори",
      "приходи одна",
      "давай встретимся наедине",
      "это наш секрет",
      "скинь своё фото",
    ])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: true });
  });

  it("leaves everyday words and sports talk alone", () => {
    for (const t of [
      "Отличная игра, молодцы!",
      "Воспаление трахеи",
      "Он член клуба",
      "Подписывайтесь на наш канал в телеграм",
      "Тачдаун!",
      "Hello team, great match",
      // Review finding: a wildcard on "педик" and "сучк" held a pedicure and twigs.
      "запись на педикюр",
      "Педикюрный салон рядом с клубом",
      "дерево без сучков",
      "сучковатая палка",
    ])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: false });
  });

  it("still holds the insults those wildcards were for, in their own forms", () => {
    for (const t of ["ты педик", "эти педики", "сучка", "вот сучки", "назвал её сучкой"])
      expect({ t, flagged: flagged(t) }).toEqual({ t, flagged: true });
  });
});

describe("retention", () => {
  const removedAt = new Date("2026-11-11T00:00:00.000Z");

  it("the record is kept 7 years with a minor involved, 2 otherwise", () => {
    expect(
      communityRetention({
        removedAt,
        involvesMinor: true,
        hasOpenReport: false,
      }).retainUntil.toISOString(),
    ).toBe("2033-11-11T00:00:00.000Z");
    expect(
      communityRetention({
        removedAt,
        involvesMinor: false,
        hasOpenReport: false,
      }).retainUntil.toISOString(),
    ).toBe("2028-11-11T00:00:00.000Z");
  });

  it("media goes after 30 days, unless a report is open", () => {
    expect(
      communityRetention({
        removedAt,
        involvesMinor: true,
        hasOpenReport: false,
      }).mediaPurgeAt.toISOString(),
    ).toBe("2026-12-11T00:00:00.000Z");
    const open = communityRetention({ removedAt, involvesMinor: true, hasOpenReport: true });
    expect(open.mediaPurgeAt).toEqual(open.retainUntil);
  });

  it("a live replay is kept for the academy's window, or not at all", () => {
    expect(communityReplayUntil(removedAt, 7)?.toISOString()).toBe("2026-11-18T00:00:00.000Z");
    expect(communityReplayUntil(removedAt, 0)).toBeNull();
  });
});

describe("names", () => {
  it("an under-18 author is first name and last initial", () => {
    expect(communityAuthorName({ name: "Adam Haddad", minor: true })).toBe("Adam H.");
    expect(communityAuthorName({ name: "Sara  Al Haddad", minor: false })).toBe("Sara Al Haddad");
    expect(communityAuthorName({ name: "Adam", minor: true })).toBe("Adam");
    expect(communityAuthorName({ name: " ", minor: false })).toBe("Member");
  });

  it("tagged athletes are shown to staff, and to a guardian only for their own child", () => {
    const tags = ["ath_a", "ath_b"];
    const g = { childIds: ["ath_b"], selfAthleteId: null };
    expect(communityTagsShownTo(tags, g, true)).toEqual(tags);
    expect(communityTagsShownTo(tags, g, false)).toEqual(["ath_b"]);
    expect(communityTagsShownTo(tags, { childIds: [], selfAthleteId: "ath_a" }, false)).toEqual([
      "ath_a",
    ]);
    expect(communityTagsShownTo(tags, { childIds: [], selfAthleteId: null }, false)).toEqual([]);
  });
});

describe("live", () => {
  it("going live with athletes lacking consent needs the camera confirmation", () => {
    const base = { rulesAccepted: true, cameraExcludesConfirmed: false };
    expect(communityCanGoLive({ ...base, athletesWithoutConsent: 0 })).toBeNull();
    expect(communityCanGoLive({ ...base, athletesWithoutConsent: 2 })).toMatch(/^2 athletes/);
    expect(
      communityCanGoLive({ ...base, athletesWithoutConsent: 2, cameraExcludesConfirmed: true }),
    ).toBeNull();
    expect(
      communityCanGoLive({ ...base, athletesWithoutConsent: 0, rulesAccepted: false }),
    ).toMatch(/rules/);
  });
});

describe("notification wording", () => {
  it("every kind has fixed wording under 90 characters with no placeholder", () => {
    for (const kind of COMMUNITY_NOTICE_KINDS) {
      const n = communityNotice(kind);
      expect(n.title.length).toBeGreaterThan(0);
      expect(n.title.length).toBeLessThanOrEqual(90);
      expect(n.body.length).toBeLessThanOrEqual(90);
      expect(`${n.title}${n.body}`).not.toMatch(/[{}$]/);
    }
  });
});

describe("communityMediaConsent: one source of truth, the strictest wins (PR 874 finding 1)", () => {
  const base = { photoConsent: true, status: "active" };
  it("people's consent with no Consent Centre answer is photo consent, never video consent", () => {
    expect(communityMediaConsent(base)).toEqual({ photo: true, video: false });
    expect(communityMediaConsent({ ...base, ccVideo: null })).toEqual({
      photo: true,
      video: false,
    });
    expect(communityMediaConsent({ ...base, ccVideo: true })).toEqual({ photo: true, video: true });
  });
  it("an explicit Consent Centre no wins over people's yes", () => {
    expect(communityMediaConsent({ ...base, ccPhoto: false })).toEqual({
      photo: false,
      video: false,
    });
    expect(communityMediaConsent({ ...base, ccVideo: false })).toEqual({
      photo: true,
      video: false,
    });
  });
  it("a Consent Centre yes never overrides a guardian's refusal in people", () => {
    expect(
      communityMediaConsent({
        photoConsent: false,
        status: "active",
        ccPhoto: true,
        ccVideo: true,
      }),
    ).toEqual({ photo: false, video: false });
  });
  it("no facts or an archived athlete is no consent", () => {
    expect(communityMediaConsent(undefined)).toEqual({ photo: false, video: false });
    expect(communityMediaConsent({ ...base, status: "archived" })).toEqual({
      photo: false,
      video: false,
    });
  });
});

describe("communityDecisionRefusal (PR 874 finding 3)", () => {
  const itemInner = { authorUserId: "usr_author", childSafety: false, deletedByAuthor: false };
  const mod = { actorUserId: "usr_mod", canModerate: true, canOversee: false };
  const dsl = { actorUserId: "usr_dsl", canModerate: false, canOversee: true };
  it("a moderator approves an ordinary hold; never their own", () => {
    expect(communityDecisionRefusal({ action: "approve", ...mod, item: itemInner })).toBeNull();
    expect(
      communityDecisionRefusal({
        action: "approve",
        ...mod,
        item: { ...itemInner, authorUserId: "usr_mod" },
      }),
    ).toMatch(/your own/);
  });
  it("only the safeguarding lead clears a child-safety hold, and not their own", () => {
    const cs = { ...itemInner, childSafety: true };
    expect(communityDecisionRefusal({ action: "approve", ...mod, item: cs })).toMatch(
      /safeguarding lead/,
    );
    expect(communityDecisionRefusal({ action: "restore", ...mod, item: cs })).toMatch(
      /safeguarding lead/,
    );
    expect(communityDecisionRefusal({ action: "approve", ...dsl, item: cs })).toBeNull();
    expect(
      communityDecisionRefusal({
        action: "approve",
        ...dsl,
        item: { ...cs, authorUserId: "usr_dsl" },
      }),
    ).toMatch(/your own/);
  });
  it("anyone with access may remove or escalate", () => {
    const cs = { ...itemInner, childSafety: true };
    expect(communityDecisionRefusal({ action: "remove", ...mod, item: cs })).toBeNull();
    expect(communityDecisionRefusal({ action: "escalate", ...mod, item: cs })).toBeNull();
  });
  it("an item its author deleted is never restored", () => {
    expect(
      communityDecisionRefusal({
        action: "restore",
        ...dsl,
        item: { ...itemInner, deletedByAuthor: true },
      }),
    ).toMatch(/author deleted/);
  });
  it("without moderate or oversee there is nothing to decide", () => {
    expect(
      communityDecisionRefusal({
        action: "remove",
        actorUserId: "u",
        canModerate: false,
        canOversee: false,
        item: itemInner,
      }),
    ).toBe("not_found");
  });
});
