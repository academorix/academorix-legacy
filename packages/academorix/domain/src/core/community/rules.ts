/*
 * Academy community (spec 055): the rules that decide who may see, post, comment, react, share,
 * report and moderate. Pure functions: the community service loads the facts (grants,
 * relationships, photo consent, academy settings) and asks here; clients never recompute them.
 *
 * Safeguarding first. Children use this product:
 *  - nothing is public and nothing crosses academies (the service's tenant isolation);
 *  - a child appears in media only with photo consent, checked at publish and at every read;
 *  - there is no private reply: a reply is one level deep and visible to the post's audience;
 *  - a guardian can always read a post, and its comments, that features their child;
 *  - posts and comments by under-18s are held for approval unless the academy turns that off.
 */
import { validateReaction } from "../messaging/chat";
import { DEFAULT_RETENTION } from "../safety/messaging";
import { isWithin } from "../platform/tenancy";

export type CommunityAuthorKind = "staff" | "guardian" | "athlete";
export type CommunityPostKind = "post" | "story";
export type CommunityState = "published" | "held" | "removed";
export type CommunityAudienceKind = "academy" | "branch" | "team";
export type CommunityTargetType = "post" | "comment" | "live";
export type CommunityMediaKind = "image" | "video";

export const COMMUNITY_HOLD_REASONS = [
  "pre_moderation",
  "minor_author",
  "filter",
  "reports",
  "child_safety",
  "consent_withdrawn",
  "member_left",
  /** The automated image check flagged a photo, or couldn't finish (ACA-987): a moderator decides. */
  "image_scan",
] as const;
export type CommunityHoldReason = (typeof COMMUNITY_HOLD_REASONS)[number];

export const COMMUNITY_REPORT_REASONS = [
  "inappropriate",
  "child_safety",
  "bullying",
  "spam",
  "other",
] as const;
export type CommunityReportReason = (typeof COMMUNITY_REPORT_REASONS)[number];

/**
 * approve — publish a held item, keep a reported one up (closing its reports), or resume a stream
 *           paused for review; remove; restore a removed item; escalate to the safeguarding lead;
 * close   — close the review of an item that is already removed (PR 874 re-review, finding C).
 */
export const COMMUNITY_MODERATION_ACTIONS = [
  "approve",
  "remove",
  "restore",
  "escalate",
  "close",
] as const;
export type CommunityModerationAction = (typeof COMMUNITY_MODERATION_ACTIONS)[number];

/**
 * ACA-3163 (CTO ruling 3 Dec 2026, FIG-88): the owner-signed community video words promise that
 * clips are "deleted within 30 days", replays kept "30 days at most" and evidence "deleted 30 days
 * after the review closes". Never re-word them; the code keeps inside them.
 */
export const COMMUNITY_VIDEO_SIGNED_MAX_DAYS = 30;

/** The retention purge runs hourly: an item can be deleted up to this long after it falls due. */
export const COMMUNITY_PURGE_MAX_LAG_HOURS = 1;

/**
 * Days after which community media is due for deletion: removed or held clips and photos, a
 * replay at the longest academy window, evidence once its review closes. 29, not 30 (ACA-3163),
 * so that even with the purge's lag (`COMMUNITY_PURGE_MAX_LAG_HOURS`) the deletion lands inside
 * the signed `COMMUNITY_VIDEO_SIGNED_MAX_DAYS`. A safety-review / open-report hold still keeps
 * the item (child safety first): the days only start when the hold ends.
 */
export const COMMUNITY_MEDIA_DELETE_DAYS = 29;

export const COMMUNITY_LIMITS = {
  postChars: 2000,
  commentChars: 500,
  reportNoteChars: 500,
  reasonChars: 300,
  images: 10,
  clips: 1,
  clipSeconds: 60,
  storyHours: 24,
  taggedAthletes: 60,
  feedPage: 50,
  /**
   * Days the media of a removed item (or one held for withdrawn consent, or evidence after its
   * review closed) is kept when no report is open: `COMMUNITY_MEDIA_DELETE_DAYS` (29, ACA-3163).
   */
  removedMediaDays: COMMUNITY_MEDIA_DELETE_DAYS,
  /**
   * Playback token lifetime (seconds). Short, because a token is not bound to a viewer (the
   * provider can't do that): clients ask again before it runs out (PR 874 review, finding 11).
   */
  playbackTokenSeconds: 900,
} as const;

/** The version members accept; bump it when the rules text changes so everyone accepts again. */
export const COMMUNITY_RULES_VERSION = 1;

/** Per member, per window. The service counts; over the limit is `resource_exhausted`. */
export const COMMUNITY_RATE_LIMITS = {
  post: { max: 10, windowMs: 60 * 60_000 },
  comment: { max: 30, windowMs: 10 * 60_000 },
  reaction: { max: 120, windowMs: 10 * 60_000 },
  report: { max: 20, windowMs: 60 * 60_000 },
  /** Edits of a post (review S6): each keeps the previous version, so a burst is refused. */
  edit: { max: 30, windowMs: 60 * 60_000 },
  /** Sends to the academy's public social channels (CD-22): a person's decision, never a burst. */
  external: { max: 10, windowMs: 60 * 60_000 },
} as const;

// --- academy settings ------------------------------------------------------------------------------

export interface CommunitySettings {
  guardiansMayPost: boolean;
  athletesMayPost: boolean;
  /** Under-18s may comment (reactions are always allowed). */
  minorsMayComment: boolean;
  /** Posts and comments by under-18s wait for a moderator. */
  holdMinors: boolean;
  /** Every post waits for a moderator (a moderator's own post does not). */
  preModeration: boolean;
  /** Reports on one item before it is held. */
  reportThreshold: number;
  blockedWords: readonly string[];
  /** Shown on every screen that can report: who to ask about moderation. */
  moderationContact: string;
  keepLeaverPosts: boolean;
  /** Days a live replay stays (0 = no replay). */
  replayDays: number;
  /** The academy lets its owners and admins send a post to its public social channels (CD-22). */
  externalPublishing: boolean;
}

export const DEFAULT_COMMUNITY_SETTINGS: CommunitySettings = {
  guardiansMayPost: false,
  athletesMayPost: false,
  minorsMayComment: false,
  holdMinors: true,
  preModeration: false,
  reportThreshold: 3,
  blockedWords: [],
  moderationContact: "",
  keepLeaverPosts: false,
  replayDays: 7,
  externalPublishing: false,
};

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** Blocked words arrive as one text setting: commas or new lines between words. */
export function parseBlockedWords(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  return [
    ...new Set(
      raw
        .split(/[,\n]/)
        .map((w) => w.trim().toLowerCase())
        .filter((w) => w.length >= 2 && w.length <= 40),
    ),
  ].slice(0, 500);
}

/** Academy settings (`community.*` keys) with anything missing or out of range set to the default. */
export function communitySettings(raw: Readonly<Record<string, unknown>>): CommunitySettings {
  const d = DEFAULT_COMMUNITY_SETTINGS;
  const contact = raw["community.moderationContact"];
  return {
    guardiansMayPost: bool(raw["community.posting.guardians"], d.guardiansMayPost),
    athletesMayPost: bool(raw["community.posting.athletes"], d.athletesMayPost),
    minorsMayComment: bool(raw["community.minors.comments"], d.minorsMayComment),
    holdMinors: bool(raw["community.minors.holdForApproval"], d.holdMinors),
    preModeration: bool(raw["community.preModeration"], d.preModeration),
    reportThreshold: int(raw["community.reportThreshold"], 1, 20, d.reportThreshold),
    blockedWords: parseBlockedWords(raw["community.blockedWords"]),
    moderationContact: typeof contact === "string" ? contact.trim().slice(0, 200) : "",
    keepLeaverPosts: bool(raw["community.keepLeaverPosts"], d.keepLeaverPosts),
    replayDays: int(raw["community.live.replayDays"], 0, 30, d.replayDays),
    externalPublishing: bool(raw["community.externalPublishing"], d.externalPublishing),
  };
}

// --- who sees what ---------------------------------------------------------------------------------

/**
 * A staff member's grants reach an audience above, at or below them: a team coach sees the
 * academy's and the branch's posts; an academy admin sees every team's.
 */
export function communityAudienceReaches(
  audiencePath: string,
  staffPaths: readonly string[],
): boolean {
  return staffPaths.some((g) => isWithin(audiencePath, g) || isWithin(g, audiencePath));
}

/**
 * A family's reach is upward only: the nodes their athletes sit in (teams, branch) and the nodes
 * above them. A guardian of an U12 player sees the U12, branch and academy posts — never the
 * U14 team's, even though both teams are in the same branch.
 */
export function communityAudienceReachesFamily(
  audiencePath: string,
  familyPaths: readonly string[],
): boolean {
  return familyPaths.some((p) => isWithin(p, audiencePath));
}

export interface CommunityViewer {
  userId: string;
  /** Paths of the viewer's staff grants (never a guardian or athlete role's grant). */
  staffPaths: readonly string[];
  /** The team and scope nodes of the viewer's children and of the viewer as an athlete. */
  familyPaths: readonly string[];
  /** Athletes the viewer is a guardian of. */
  childIds: readonly string[];
  /** The athlete record the viewer is, when they are an athlete. */
  selfAthleteId: string | null;
  /** Members the viewer blocked. */
  blockedUserIds: ReadonlySet<string>;
}

export interface CommunityItemFacts {
  state: CommunityState;
  authorUserId: string;
  audiencePath: string;
  taggedAthleteIds: readonly string[];
  /** Stories only. */
  expiresAt?: Date | string | null;
  /** The viewer reported it: hidden from them at once. */
  reportedByViewer?: boolean;
}

/** The viewer is a guardian of, or is, an athlete the item features. */
export function communityFeaturesFamily(
  taggedAthleteIds: readonly string[],
  viewer: Pick<CommunityViewer, "childIds" | "selfAthleteId">,
): boolean {
  return taggedAthleteIds.some((id) => viewer.childIds.includes(id) || id === viewer.selfAthleteId);
}

/** Whether a member may see an item in the feed, the story rail or by id. */
export function communityVisible(
  item: CommunityItemFacts,
  viewer: CommunityViewer,
  now: Date,
): boolean {
  const inAudience =
    communityAudienceReaches(item.audiencePath, viewer.staffPaths) ||
    communityAudienceReachesFamily(item.audiencePath, viewer.familyPaths) ||
    communityFeaturesFamily(item.taggedAthleteIds, viewer);
  if (!inAudience) return false;
  if (item.expiresAt && new Date(item.expiresAt).getTime() <= now.getTime()) return false;
  // The author keeps seeing their own held item (labelled "waiting for approval").
  if (item.authorUserId === viewer.userId) return item.state !== "removed";
  if (item.state !== "published") return false;
  if (item.reportedByViewer) return false;
  return !viewer.blockedUserIds.has(item.authorUserId);
}

// --- who may post ----------------------------------------------------------------------------------

export interface CommunityActor {
  kind: CommunityAuthorKind;
  /** Under 18 (athletes only; a guardian or staff member is an adult). */
  minor: boolean;
  /** Accepted the current community rules. */
  rulesAccepted: boolean;
}

/** Why the actor can't post to this audience, or null. */
export function communityCanPost(input: {
  actor: CommunityActor;
  /** Staff permission `community.post` on this audience (coaches: their own teams). */
  staffMayPost: boolean;
  /** `community.participate` (guardians and athletes). */
  participates: boolean;
  /**
   * Never wider than the actor's own reach. Staff: the audience node sits inside one of their
   * grants. Guardians and athletes: the audience is one of their own teams.
   */
  audienceWithinGrants: boolean;
  settings: Pick<CommunitySettings, "guardiansMayPost" | "athletesMayPost">;
}): string | null {
  const { actor, settings } = input;
  if (!input.audienceWithinGrants) return "You can't post to this group";
  if (actor.kind === "staff") {
    if (!input.staffMayPost) return "Your role can't post to this group";
  } else {
    if (!input.participates) return "Your role can't post in the community";
    if (actor.kind === "guardian" && !settings.guardiansMayPost)
      return "Only staff post in this academy's community";
    if (actor.kind === "athlete" && !settings.athletesMayPost)
      return "Only staff post in this academy's community";
  }
  if (!actor.rulesAccepted) return "Accept the community rules first";
  return null;
}

/** Whether a new post, story or share goes out now or waits for a moderator. */
export function communityPublishState(input: {
  actor: Pick<CommunityActor, "minor">;
  /** The author holds `community.moderate` on the audience. */
  authorModerates: boolean;
  textFlagged: boolean;
  settings: Pick<CommunitySettings, "holdMinors" | "preModeration">;
}): { state: "published" | "held"; holdReason: CommunityHoldReason | null } {
  if (input.textFlagged) return { state: "held", holdReason: "filter" };
  if (input.actor.minor && input.settings.holdMinors)
    return { state: "held", holdReason: "minor_author" };
  if (input.settings.preModeration && !input.authorModerates)
    return { state: "held", holdReason: "pre_moderation" };
  return { state: "published", holdReason: null };
}

// --- content and the photo-consent gate ---------------------------------------------------------------

export interface CommunityMediaDraft {
  kind: CommunityMediaKind;
  /** Clips: seconds, as the provider reports it. */
  durationSeconds?: number | null;
}

/** Why the text and media of a post or story can't be published, or null. */
export function communityCheckContent(input: {
  kind: CommunityPostKind;
  body: string;
  media: readonly CommunityMediaDraft[];
  isShare: boolean;
}): string | null {
  const body = input.body.trim();
  if (body.length > COMMUNITY_LIMITS.postChars)
    return `Keep posts under ${COMMUNITY_LIMITS.postChars} characters`;
  const images = input.media.filter((m) => m.kind === "image").length;
  const clips = input.media.filter((m) => m.kind === "video");
  if (input.isShare) {
    if (input.kind === "story") return "A story can't be a share";
    if (input.media.length) return "A share can't add its own photos or video";
    return null;
  }
  if (clips.length > COMMUNITY_LIMITS.clips) return "Add one video at most";
  if (clips.length && images) return "Add photos or one video, not both";
  if (images > COMMUNITY_LIMITS.images) return `Add up to ${COMMUNITY_LIMITS.images} photos`;
  for (const c of clips)
    if ((c.durationSeconds ?? 0) > COMMUNITY_LIMITS.clipSeconds)
      return `Videos can be up to ${COMMUNITY_LIMITS.clipSeconds} seconds`;
  if (input.kind === "story") {
    if (input.media.length !== 1) return "A story is one photo or one video";
    return null;
  }
  if (!body && input.media.length === 0) return "Write something or add a photo";
  return null;
}

export interface CommunityTagCheck {
  ok: boolean;
  reason: string | null;
  /** How many tagged athletes lack photo consent. Never who: that is told to staff only. */
  withoutConsent: number;
}

/**
 * The photo-consent gate. Media needs the athletes shown to be tagged, or the poster's explicit
 * "no athletes are shown"; every tagged athlete needs photo consent. The community uses people's
 * `photoConsent` (every linked guardian said yes, so one guardian refusing wins), which is
 * stricter than `effectiveConsents()` (the latest decision of any guardian). A tagged athlete
 * missing from `consent` counts as no consent.
 */
export function communityCheckTags(input: {
  hasMedia: boolean;
  taggedAthleteIds: readonly string[];
  noAthletesConfirmed: boolean;
  consent: Readonly<Record<string, boolean>>;
  /** Which consent `consent` holds: video when a clip is in the media (default photo). */
  consentKind?: "photo" | "video";
}): CommunityTagCheck {
  const tagged = [...new Set(input.taggedAthleteIds)];
  if (tagged.length > COMMUNITY_LIMITS.taggedAthletes)
    return {
      ok: false,
      reason: `Tag up to ${COMMUNITY_LIMITS.taggedAthletes} athletes`,
      withoutConsent: 0,
    };
  if (tagged.length && input.noAthletesConfirmed)
    return {
      ok: false,
      reason: "Either tag the athletes shown or confirm that none are shown",
      withoutConsent: 0,
    };
  if (input.hasMedia && tagged.length === 0 && !input.noAthletesConfirmed)
    return {
      ok: false,
      reason: "Tag the athletes shown, or confirm that no athletes are shown",
      withoutConsent: 0,
    };
  const withoutConsent = tagged.filter((id) => input.consent[id] !== true).length;
  const what = input.consentKind === "video" ? "video" : "photo";
  if (withoutConsent > 0)
    return {
      ok: false,
      reason:
        withoutConsent === 1
          ? `1 tagged athlete has no ${what} consent. Remove them from the ${what} or the post.`
          : `${withoutConsent} tagged athletes have no ${what} consent. Remove them from the ${what} or the post.`,
      withoutConsent,
    };
  return { ok: true, reason: null, withoutConsent: 0 };
}

/**
 * One athlete's effective media consent (PR 874 review, finding 1). Two records exist: people's
 * `photoConsent` (every linked guardian said yes, so one guardian refusing wins) and the Consent
 * Centre's answers in force. The strictest wins: an explicit "no" in either place is no. Video
 * (clips, live, replays) needs photo consent AND a Consent Centre `community_video` yes IN FORCE
 * (`ccCommunityVideo`: the answer safety resolves with `consentInForce`, so a yes to an older
 * community video wording counts as no until it is answered again). ACA-3163 (CTO ruling 2 Dec,
 * FIG-88): the coaching `video` answer never counts here; nothing was carried over from it. No
 * decision counts as no (PR 874 re-review, finding B; decisions.md CD-20 — stricter is the default
 * for children). An athlete with no facts, or archived, has none.
 */
export function communityMediaConsent(
  f:
    | {
        photoConsent: boolean;
        status: string;
        ccPhoto?: boolean | null;
        ccCommunityVideo?: boolean | null;
      }
    | undefined,
): { photo: boolean; video: boolean } {
  if (!f || f.status === "archived") return { photo: false, video: false };
  const photo = f.photoConsent === true && f.ccPhoto !== false;
  return { photo, video: photo && f.ccCommunityVideo === true };
}

/**
 * May this athlete appear on the academy's public website and social channels (CD-22)? Only with
 * photo consent AND an explicit Consent Centre Marketing "yes" ("Photos or video of your child
 * may appear on the academy's website and social channels"). No decision counts as no.
 */
export function communityMarketingConsent(
  f:
    | {
        photoConsent: boolean;
        status: string;
        ccPhoto?: boolean | null;
        ccCommunityVideo?: boolean | null;
        ccMarketing?: boolean | null;
      }
    | undefined,
): boolean {
  return communityMediaConsent(f).photo && f?.ccMarketing === true;
}

/**
 * Does this athlete belong to an audience (PR 874 review, finding 6)? Their own node or one of
 * their active team nodes is at or below it. So a team audience has its enrolled athletes only —
 * not everyone on the branch — and a branch or academy audience has everyone beneath it.
 */
export function communityAthleteInAudience(
  athlete: { scopePath: string; teamPaths: readonly string[] },
  audiencePath: string,
): boolean {
  return [athlete.scopePath, ...athlete.teamPaths].some((p) => isWithin(p, audiencePath));
}

/** Read-time check: every tagged athlete still has photo consent. */
export function communityConsentHolds(
  taggedAthleteIds: readonly string[],
  consent: Readonly<Record<string, boolean>>,
): boolean {
  return taggedAthleteIds.every((id) => consent[id] === true);
}

/** Why a post can't be shared to `newAudiencePath`, or null. A share never widens the audience. */
export function communityCheckShare(input: {
  original: { kind: CommunityPostKind; state: CommunityState; audiencePath: string } | null;
  originalIsShare: boolean;
  newAudiencePath: string;
}): string | null {
  const o = input.original;
  if (!o || o.state !== "published") return "This post isn't available to share";
  if (o.kind === "story") return "Stories can't be shared";
  if (input.originalIsShare) return "Share the original post instead";
  if (!isWithin(input.newAudiencePath, o.audiencePath))
    return "A post can only be shared with the same group or a smaller one inside it";
  return null;
}

// --- comments and replies ------------------------------------------------------------------------------

/** Why the actor can't comment (or reply), or null. */
export function communityCanComment(input: {
  actor: CommunityActor;
  /** Staff: `community.post` or `community.view` as staff; families: `community.participate`. */
  mayTakePart: boolean;
  target: { state: CommunityState; commentsOff: boolean };
  /** A reply: the comment it answers. Null for a top-level comment. */
  parent: { state: CommunityState; parentCommentId: string | null } | null;
  /** The post's author blocked the actor. */
  blockedByAuthor: boolean;
  settings: Pick<CommunitySettings, "minorsMayComment">;
}): string | null {
  const { actor } = input;
  if (!input.mayTakePart) return "Your role can't comment in the community";
  if (input.target.state !== "published") return "Comments are closed on this post";
  if (input.target.commentsOff) return "Comments are turned off on this post";
  if (input.blockedByAuthor) return "You can't comment on this post";
  if (actor.minor && !input.settings.minorsMayComment)
    return "Athletes under 18 can react, but can't comment in this academy's community";
  if (input.parent) {
    if (input.parent.state !== "published") return "That comment isn't available";
    if (input.parent.parentCommentId) return "Reply to the first comment in the conversation";
  }
  if (!actor.rulesAccepted) return "Accept the community rules first";
  return null;
}

export function validateCommunityComment(body: string): string | null {
  const b = body.trim();
  if (!b) return "Write a comment";
  if (b.length > COMMUNITY_LIMITS.commentChars)
    return `Keep comments under ${COMMUNITY_LIMITS.commentChars} characters`;
  return null;
}

/** Whether a new comment shows now or waits for a moderator. */
export function communityCommentState(input: {
  actor: Pick<CommunityActor, "minor">;
  textFlagged: boolean;
  settings: Pick<CommunitySettings, "holdMinors">;
}): { state: "published" | "held"; holdReason: CommunityHoldReason | null } {
  if (input.textFlagged) return { state: "held", holdReason: "filter" };
  if (input.actor.minor && input.settings.holdMinors)
    return { state: "held", holdReason: "minor_author" };
  return { state: "published", holdReason: null };
}

// --- reactions ---------------------------------------------------------------------------------------------

/** A reaction is one emoji, never text. */
export const validateCommunityReaction = (emoji: string): string | null => validateReaction(emoji);

export interface CommunityReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
}

/** Counts per emoji, most used first. Nobody's name: who reacted is not shown. */
export function summarizeCommunityReactions(
  rows: readonly { userId: string; emoji: string }[],
  me: string,
): CommunityReactionSummary[] {
  const out = new Map<string, CommunityReactionSummary>();
  for (const r of rows) {
    const cur = out.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    cur.count++;
    cur.mine ||= r.userId === me;
    out.set(r.emoji, cur);
  }
  return [...out.values()].sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
}

// --- reports and moderation ----------------------------------------------------------------------------

export function validateCommunityReport(input: { reason: string; note: string }): string | null {
  if (!(COMMUNITY_REPORT_REASONS as readonly string[]).includes(input.reason))
    return "Choose what is wrong";
  if (input.note.trim().length > COMMUNITY_LIMITS.reportNoteChars)
    return `Keep the note under ${COMMUNITY_LIMITS.reportNoteChars} characters`;
  if (input.reason === "other" && !input.note.trim()) return "Tell us what is wrong";
  return null;
}

/**
 * What a new report does to the item. Any child-safety report holds it at once and goes to the
 * safeguarding lead; otherwise it is held when the open reports reach the academy's threshold.
 */
export function communityReportOutcome(input: {
  reason: CommunityReportReason;
  /** Distinct reporters with an open report, including this one. */
  openReports: number;
  threshold: number;
}): { hold: boolean; holdReason: CommunityHoldReason | null; escalate: boolean } {
  if (input.reason === "child_safety")
    return { hold: true, holdReason: "child_safety", escalate: true };
  if (input.openReports >= Math.max(1, input.threshold))
    return { hold: true, holdReason: "reports", escalate: false };
  return { hold: false, holdReason: null, escalate: false };
}

/** Why a moderator's decision can't be recorded, or null. */
export function validateModeration(input: {
  action: string;
  reason: string;
  state: CommunityState;
  /** An open report, an open escalation, a child-safety hold or a paused stream. */
  underReview?: boolean;
  /** The item is a live session (no approve unless paused, no restore). */
  live?: boolean;
}): string | null {
  if (!(COMMUNITY_MODERATION_ACTIONS as readonly string[]).includes(input.action))
    return "Choose an action";
  const reason = input.reason.trim();
  if (reason.length > COMMUNITY_LIMITS.reasonChars)
    return `Keep the reason under ${COMMUNITY_LIMITS.reasonChars} characters`;
  if ((input.action === "remove" || input.action === "escalate") && !reason)
    return "Say why, so the record is clear";
  if (
    input.action === "approve" &&
    input.state !== "held" &&
    !(input.state === "published" && input.underReview && !input.live)
  )
    return "This item isn't waiting";
  if (input.action === "close" && !(input.state === "removed" && input.underReview))
    return "There is no open review on this item";
  if (input.action === "restore" && input.live) return "A live stream can't be restored";
  if (input.action === "restore" && input.state !== "removed") return "This item wasn't removed";
  if (input.action === "remove" && input.state === "removed") return "This item is already removed";
  return null;
}

/**
 * Who may make this decision on this item (PR 874 review, finding 3 and part of 11), or why not.
 * Access: a moderator of the item's node (`community.moderate`) or the safeguarding lead rota
 * (restricted `community.oversee`, anywhere in the academy).
 *
 * - Nobody approves or restores their own post, story or comment.
 * - An item held or reported for child safety (a `child_safety` hold, an open child-safety report
 *   or an escalation) is cleared — approved or restored — only by the safeguarding lead.
 * - An item its author deleted is never restored by anyone else.
 * - Removing and escalating stay open to every moderator: taking something down is always safe.
 */
export function communityDecisionRefusal(input: {
  action: CommunityModerationAction;
  actorUserId: string;
  canModerate: boolean;
  canOversee: boolean;
  item: {
    authorUserId: string;
    /** Open child-safety report, `child_safety` hold, or a past escalation. */
    childSafety: boolean;
    /** Removed by its own author (a delete, not a moderation). */
    deletedByAuthor: boolean;
  };
}): string | null {
  if (!input.canModerate && !input.canOversee) return "not_found";
  if (input.action === "close" && input.item.childSafety && !input.canOversee)
    return "Only the safeguarding lead can close a child-safety review.";
  if (input.action !== "approve" && input.action !== "restore") return null;
  if (input.item.authorUserId === input.actorUserId)
    return "You can't approve or restore your own item. Another moderator will decide.";
  if (input.item.childSafety && !input.canOversee)
    return "Only the safeguarding lead can clear a child-safety hold.";
  if (input.action === "restore" && input.item.deletedByAuthor)
    return "The author deleted this. It can't be restored.";
  return null;
}

/**
 * Why the author can't edit this post now, or null (PR 874 review, findings 4 and 5).
 *
 * - While it is evidence — held for reports or child safety, under an open report, or escalated —
 *   it can't be changed at all.
 * - A post with media held because photo consent was withdrawn can't be changed either: untagging
 *   the child does not take them out of the picture. The author deletes it; if consent comes
 *   back, a moderator may approve it as it is.
 */
export function communityEditRefusal(input: {
  holdReason: CommunityHoldReason | null;
  hasOpenReport: boolean;
  escalated: boolean;
  hasMedia: boolean;
}): string | null {
  if (
    input.holdReason === "reports" ||
    input.holdReason === "child_safety" ||
    input.hasOpenReport ||
    input.escalated
  )
    return "This post is being reviewed, so it can't be edited.";
  if (input.holdReason === "consent_withdrawn" && input.hasMedia)
    return "Photo consent was withdrawn for someone in this post. Removing their tag doesn't take them out of the photo or video, so delete the post instead.";
  return null;
}

/**
 * The state of a post after its author changed its text or tags (finding 4): the publish rule
 * runs again, so an under-18's or a pre-moderated author's edit waits for a moderator like a new
 * post, and a post that was held stays held (only a moderator releases it) — except a text-only
 * post held for withdrawn consent, which goes out once no tagged athlete lacks consent.
 */
export function communityStateAfterEdit(input: {
  state: "published" | "held";
  holdReason: CommunityHoldReason | null;
  hasMedia: boolean;
  consentOk: boolean;
  fresh: { state: "published" | "held"; holdReason: CommunityHoldReason | null };
}): { state: "published" | "held"; holdReason: CommunityHoldReason | null } {
  if (input.state === "published") return input.fresh;
  if (input.holdReason === "consent_withdrawn" && !input.hasMedia && input.consentOk)
    return input.fresh;
  return { state: "held", holdReason: input.holdReason };
}

/**
 * The decisions this caller can make on this item now — the server's answer, so a client shows
 * only what will be accepted (`validateModeration` and `communityDecisionRefusal` together).
 */
export function communityModerationChoices(input: {
  state: CommunityState;
  underReview: boolean;
  live: boolean;
  actorUserId: string;
  canModerate: boolean;
  canOversee: boolean;
  item: { authorUserId: string; childSafety: boolean; deletedByAuthor: boolean };
}): CommunityModerationAction[] {
  return COMMUNITY_MODERATION_ACTIONS.filter(
    (action) =>
      // Already with the safeguarding lead: escalating again adds nothing.
      !(action === "escalate" && input.item.childSafety) &&
      validateModeration({
        action,
        reason: "x",
        state: input.state,
        underReview: input.underReview,
        live: input.live,
      }) === null &&
      communityDecisionRefusal({
        action,
        actorUserId: input.actorUserId,
        canModerate: input.canModerate,
        canOversee: input.canOversee,
        item: input.item,
      }) === null,
  );
}

/** What an academy still needs before its community can take new content (release gate). */
export type CommunityReadinessGap = "moderationContact" | "safeguardingLead";

/**
 * Is the academy ready for its members to post (release gate, PR 874)? It needs a named
 * moderation contact and at least one person on the safeguarding lead rota (`community.oversee`).
 * Without both the community can't be switched on, and if either goes later it turns read-only for
 * posting, comments, clips and live (reading, reacting, reporting and moderation go on).
 */
export function communityReadiness(input: {
  moderationContact: string;
  safeguardingLeads: number;
}): { ready: boolean; missing: CommunityReadinessGap[] } {
  const missing: CommunityReadinessGap[] = [];
  if (!input.moderationContact.trim()) missing.push("moderationContact");
  if (input.safeguardingLeads < 1) missing.push("safeguardingLead");
  return { ready: missing.length === 0, missing };
}

/** The plain sentence for what's missing (server refusals; clients show their own wording). */
export function communityReadinessReason(missing: readonly CommunityReadinessGap[]): string {
  const parts = missing.map((m) =>
    m === "moderationContact" ? "a moderation contact" : "someone on the safeguarding lead rota",
  );
  return `The community is read-only until the academy names ${parts.join(" and ")}.`;
}

// --- retention -----------------------------------------------------------------------------------------------

const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

export function communityStoryExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + COMMUNITY_LIMITS.storyHours * 3_600_000);
}

/**
 * When a removed item's record and media go. The record is safeguarding evidence: 7 years with a
 * minor involved, 2 otherwise. The media goes after `COMMUNITY_MEDIA_DELETE_DAYS` (29, inside the
 * signed 30, ACA-3163) unless a report is open (then with the record, or sooner once the report
 * closes and the purge runs again).
 */
export function communityRetention(input: {
  removedAt: Date;
  involvesMinor: boolean;
  hasOpenReport: boolean;
}): { retainUntil: Date; mediaPurgeAt: Date } {
  const retainUntil = new Date(input.removedAt);
  retainUntil.setUTCFullYear(
    retainUntil.getUTCFullYear() +
      (input.involvesMinor
        ? DEFAULT_RETENTION.minorThreadYears
        : DEFAULT_RETENTION.adultThreadYears),
  );
  return {
    retainUntil,
    mediaPurgeAt: input.hasOpenReport
      ? retainUntil
      : addDays(input.removedAt, COMMUNITY_LIMITS.removedMediaDays),
  };
}

/**
 * When a live replay is deleted at the provider; null when the academy keeps no replay. The
 * academy's window (0 to 30 days) is capped at `COMMUNITY_MEDIA_DELETE_DAYS` (ACA-3163): a 30-day
 * window is due at 29 days, so the hourly purge still deletes it inside the signed "30 days at most".
 */
export function communityReplayUntil(endedAt: Date, replayDays: number): Date | null {
  return replayDays > 0
    ? addDays(endedAt, Math.min(replayDays, COMMUNITY_MEDIA_DELETE_DAYS))
    : null;
}

/**
 * The latest moment something that started its deletion clock at `since` may still be kept: the
 * purge deletes everything due on or before this cutoff (ACA-3163: `since` + 29 days <= `now`).
 */
export function communityMediaDeleteCutoff(now: Date): Date {
  return addDays(now, -COMMUNITY_MEDIA_DELETE_DAYS);
}

/** Is media whose deletion date is `purgeAt` due now? A missing date never is (held, kept). */
export function communityMediaDue(purgeAt: Date | null | undefined, now: Date): boolean {
  return !!purgeAt && purgeAt.getTime() <= now.getTime();
}

/**
 * Is a live session's recording due for deletion at the provider now (the purge's rule)? Never
 * while it is evidence under a child-safety review the lead has not closed (N1: the hold stays,
 * child safety first). Otherwise at once after a consent withdrawal in its audience (M4), at its
 * replay date, or, with no replay date, `COMMUNITY_MEDIA_DELETE_DAYS` after the review closed or
 * the stream ended (ACA-3163: 29 days, so the deletion lands inside the signed 30).
 */
export function communityReplayDue(
  l: {
    noReplay: boolean;
    replayUntil: Date | null;
    endedAt: Date | null;
    reviewHold: boolean;
    reviewClosedAt: Date | null;
  },
  now: Date,
): boolean {
  if (l.reviewHold && !l.reviewClosedAt) return false;
  if (l.noReplay) return true;
  if (l.replayUntil) return communityMediaDue(l.replayUntil, now);
  const since = l.reviewClosedAt ?? l.endedAt;
  return !!since && since.getTime() <= communityMediaDeleteCutoff(now).getTime();
}

// --- names -----------------------------------------------------------------------------------------------------

/** The name shown beside a post or comment. An under-18 author is first name and last initial. */
export function communityAuthorName(a: { name: string; minor: boolean }): string {
  const parts = a.name.trim().split(/\s+/).filter(Boolean);
  if (!a.minor || parts.length < 2) return parts.join(" ") || "Member";
  return `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.`;
}

/**
 * Which tagged athletes a viewer is told about: staff who can post to the audience see all of
 * them; a guardian (or the athlete) sees only their own; everyone else sees none.
 */
export function communityTagsShownTo(
  taggedAthleteIds: readonly string[],
  viewer: Pick<CommunityViewer, "childIds" | "selfAthleteId">,
  staffOnAudience: boolean,
): string[] {
  if (staffOnAudience) return [...taggedAthleteIds];
  return taggedAthleteIds.filter(
    (id) => viewer.childIds.includes(id) || id === viewer.selfAthleteId,
  );
}

// --- live ---------------------------------------------------------------------------------------------------------

/** Why a live session can't start, or null. */
export function communityCanGoLive(input: {
  /** Athletes taking part without video consent (an explicit Video "yes" is needed). */
  athletesWithoutConsent: number;
  /** The starter confirmed the camera will not show them. */
  cameraExcludesConfirmed: boolean;
  rulesAccepted: boolean;
}): string | null {
  if (!input.rulesAccepted) return "Accept the community rules first";
  if (input.athletesWithoutConsent > 0 && !input.cameraExcludesConfirmed)
    return input.athletesWithoutConsent === 1
      ? "1 athlete taking part has no video consent. Confirm the camera will not show them."
      : `${input.athletesWithoutConsent} athletes taking part have no video consent. Confirm the camera will not show them.`;
  return null;
}

// --- sharing outside the academy (decisions.md CD-22) ---------------------------------------------------------

/**
 * Why a post can't be sent to the academy's own public social channels. Never automatic: a
 * person with `community.publish_external` sends one published post at a time, and the server
 * asks here first. Stories, shares, held or removed posts, anything under review and anything
 * written by a family member or an under-18 never leave the academy. A child leaves it only with
 * photo consent and an explicit Marketing "yes" (and a Video "yes" for a clip).
 */
export const COMMUNITY_EXTERNAL_REFUSALS = [
  // The community is read-only (no moderation contact or safeguarding lead): the service adds it.
  "read_only",
  "off",
  "not_connected",
  "story",
  "shared",
  "not_published",
  "under_review",
  "minor_author",
  "author_not_staff",
  "no_text",
  "athletes_unconfirmed",
  "consent_missing",
  // The text names an athlete (first and last name) who isn't tagged, so no consent was checked.
  "named_untagged",
  // The sender has not confirmed that the text names no athlete who isn't tagged.
  "text_unconfirmed",
] as const;
export type CommunityExternalRefusalCode = (typeof COMMUNITY_EXTERNAL_REFUSALS)[number];

export interface CommunityExternalRefusal {
  code: CommunityExternalRefusalCode;
  /** A fixed sentence: a count at most, never a name. */
  message: string;
}

export interface CommunityExternalConsent {
  photo: boolean;
  video: boolean;
  marketing: boolean;
}

export const COMMUNITY_EXTERNAL_MODES = ["draft", "queue"] as const;
export type CommunityExternalMode = (typeof COMMUNITY_EXTERNAL_MODES)[number];

/** Every reason this post can't go out, in the order a person should fix them; empty = it may. */
export function communityExternalRefusals(input: {
  /** The academy's `community.externalPublishing` setting. */
  enabled: boolean;
  /** The academy connected its publishing account. */
  connected: boolean;
  post: {
    kind: CommunityPostKind;
    state: CommunityState;
    isShare: boolean;
    authorKind: CommunityAuthorKind;
    authorMinor: boolean;
    body: string;
    media: readonly { kind: CommunityMediaKind }[];
    taggedAthleteIds: readonly string[];
    noAthletesConfirmed: boolean;
  };
  /** An open report, a child-safety hold or an escalation nobody closed. */
  underReview: boolean;
  /** athlete id → their consents (an athlete missing here has none). */
  consent: Readonly<Record<string, CommunityExternalConsent>>;
  /**
   * How many of the academy's athletes the text names in full (`communityNamesInText`) without
   * one of that name being tagged. The tags are what the consent check and a later withdrawal
   * follow, so a named child must be tagged.
   */
  namedUntagged?: number;
  /**
   * The sender confirmed, for this send, that the text names no athlete who isn't tagged. `false`
   * refuses; leave it out where nobody is sending yet (the check before the dialog).
   */
  textConfirmed?: boolean | null;
}): CommunityExternalRefusal[] {
  const out: CommunityExternalRefusal[] = [];
  const no = (code: CommunityExternalRefusalCode, message: string) => out.push({ code, message });
  const { post } = input;
  if (!input.enabled) no("off", "Sharing to social channels is switched off for this academy");
  else if (!input.connected) no("not_connected", "Connect the academy's Buffer account first");
  if (post.kind !== "post") no("story", "Stories stay inside the academy");
  if (post.isShare) no("shared", "A share of another post stays inside the academy");
  if (post.state !== "published")
    no("not_published", "Only a published post can be shared to social channels");
  if (input.underReview) no("under_review", "This post is under review");
  if (post.authorMinor)
    no("minor_author", "A post written by someone under 18 never leaves the academy");
  else if (post.authorKind !== "staff")
    no("author_not_staff", "Only posts written by staff can be shared to social channels");
  if (!post.body.trim())
    no(
      "no_text",
      "This post has no text. Photos and clips are not sent, so there is nothing to share",
    );
  const clip = post.media.some((m) => m.kind === "video");
  if (post.media.length > 0 && post.taggedAthleteIds.length === 0 && !post.noAthletesConfirmed)
    no("athletes_unconfirmed", "Tag the athletes shown, or confirm that no athletes are shown");
  const missing = [...new Set(post.taggedAthleteIds)].filter((id) => {
    const c = input.consent[id];
    return !c || !c.photo || !c.marketing || (clip && !c.video);
  }).length;
  if (missing > 0)
    no(
      "consent_missing",
      missing === 1
        ? "1 tagged athlete has no consent to appear on the academy's website and social channels"
        : `${missing} tagged athletes have no consent to appear on the academy's website and social channels`,
    );
  const named = input.namedUntagged ?? 0;
  if (named > 0)
    no(
      "named_untagged",
      named === 1
        ? "The text names 1 athlete who isn't tagged. Tag them in the post, or take the name out"
        : `The text names ${named} athletes who aren't tagged. Tag them in the post, or take the names out`,
    );
  if (input.textConfirmed === false)
    no("text_unconfirmed", "Confirm that the text names no athlete who isn't tagged");
  return out;
}

/**
 * The states of a record of a post handed to the publishing provider (CD-22).
 * `sending`: recorded, not answered yet. `sent`: the provider accepted it. `unconfirmed`: the
 * provider never answered (a timeout, a dropped connection, a 5xx), so the text may be there.
 * `failed`: the provider refused it; nothing left. `consent_withdrawn`: consent went for an
 * athlete in it. `take_down`: the post was removed, or is under child-safety review, inside the
 * academy. The last two ask a person to remove it on the channel.
 */
export const COMMUNITY_EXTERNAL_STATES = [
  "sending",
  "sent",
  "unconfirmed",
  "failed",
  "consent_withdrawn",
  "take_down",
] as const;
export type CommunityExternalState = (typeof COMMUNITY_EXTERNAL_STATES)[number];

/** The text is, or may be, on the channel: a consent withdrawal or a removal must reach these. */
export const COMMUNITY_EXTERNAL_OPEN_STATES: readonly CommunityExternalState[] = [
  "sending",
  "sent",
  "unconfirmed",
];

/** A `sending` record this old was never answered (a restart mid-send): it becomes `unconfirmed`. */
export const COMMUNITY_EXTERNAL_SENDING_MINUTES = 10;

/** A name as it is compared: lower case, accents and Arabic vowel marks off, letters and digits only. */
function nameKey(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
    .replace(/\u0649/g, "\u064a")
    .replace(/\u0629/g, "\u0647")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * The athletes a text names: first name then last name (or last then first) as whole words, or
 * the first name with the last name's initial ("Sara A."), whatever the case, accents or
 * punctuation between them. One entry per distinct name,
 * holding every athlete who bears it (two children can share a name). A first name alone is not
 * matched: it is too often an ordinary word, and the sender confirms the rest by reading.
 */
export function communityNamesInText(
  text: string,
  athletes: readonly { athleteId: string; firstName: string; lastName: string }[],
): string[][] {
  const body = ` ${nameKey(text)} `;
  if (body.trim() === "") return [];
  const byName = new Map<string, string[]>();
  for (const a of athletes) {
    const first = nameKey(a.firstName);
    const last = nameKey(a.lastName);
    if (!first || !last) continue;
    // Also the short form the app itself shows for an under-18 ("Sara A."): the first name
    // followed by the last name's initial as a word of its own (review 2026-11-12, S2).
    const initial = [...last][0]!;
    if (
      !body.includes(` ${first} ${last} `) &&
      !body.includes(` ${last} ${first} `) &&
      !body.includes(` ${first} ${initial} `)
    )
      continue;
    const key = `${first} ${last}`;
    byName.set(key, [...(byName.get(key) ?? []), a.athleteId]);
  }
  return [...byName.values()];
}

/**
 * Does a consent withdrawal reach a post already sent out? Photo and Marketing always; community
 * video (ACA-3163: `community_video`, the consent community clips rest on) only when the post
 * carried a clip.
 */
export function communityExternalWithdrawalApplies(
  kind: string,
  sent: { hadClip: boolean },
): boolean {
  return kind === "photo" || kind === "marketing" || (kind === "community_video" && sent.hadClip);
}
