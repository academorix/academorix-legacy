/**
 * Academy community (spec 055) — the API contract. A members-only space for one academy: a feed
 * (posts, status posts, shares inside the academy), 24-hour stories, comments with one level of
 * replies, emoji reactions, follows, report / block / moderation and live sessions.
 *
 * Children use it, so the server decides everything and the client only shows its answer:
 *
 * - nothing is public or shared across academies; media URLs are signed and short-lived;
 * - a child appears in media only with photo consent (`communityTaggable` gives each athlete's
 *   state; `createPost` refuses and says how many lack consent, never who);
 * - staff and coaches post by default; guardians and athletes only when the academy allows it,
 *   and posts and comments by under-18s wait for approval unless the academy turns that off;
 * - there is no private reply: a reply is one level deep and visible to the post's audience;
 * - every post, comment, story and live session carries `canReport`; `communityHome` carries the
 *   moderation contact and whether the rules were accepted.
 *
 * Permissions (`@academorix/iam`): `community.view`, `community.participate`, `community.post`,
 * `community.live`, `community.moderate`, `community.oversee` (DSL, restricted — every read
 * logged), `community.publish_external` (owners and admins, restricted — sending one post's text
 * to the academy's own public social channels through Buffer; off by default, decisions.md CD-22). Tenant, user and reach come from the session; an audience is a scope path the server
 * checks against the caller's own reach. Hidden everywhere while the `community` module is off.
 */
import type {
  CommunityAudienceKind,
  CommunityAuthorKind,
  CommunityExternalMode,
  CommunityExternalRefusalCode,
  CommunityExternalState,
  CommunityHoldReason,
  CommunityModerationAction,
  CommunityPostKind,
  CommunityReactionSummary,
  CommunityReportReason,
  CommunityState,
  FileDraft,
  Id,
  Iso,
  QuickReactionsView,
  CrestReactionView,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

export interface CommunityAudience {
  kind: CommunityAudienceKind;
  scopePath: string;
  /** The node's name when the item was posted. */
  label: string;
  /** The team's sport (for its pictogram), when the audience is a team with one. */
  sportKey?: string | null;
}

export interface CommunityMedia {
  kind: "image" | "video";
  /** Signed and short-lived; null while the file is still being checked or prepared. */
  url: string | null;
  expiresAt: Iso | null;
  ready: boolean;
  durationSeconds: number | null;
}

export interface CommunityAuthor {
  userId: Id<"user">;
  /** An under-18 author is first name and last initial. */
  name: string;
  kind: CommunityAuthorKind;
}

export interface CommunitySharedPost {
  id: Id<"communityPost">;
  /** False when the original was removed, is waiting, or isn't shown to this member. */
  available: boolean;
  author: CommunityAuthor | null;
  body: string;
  media: readonly CommunityMedia[];
  audience: CommunityAudience | null;
  createdAt: Iso | null;
}

/** The emoji a story sticker may show (ACA-699). Sport-agnostic on purpose. */
export const COMMUNITY_STICKER_EMOJI = [
  "🔥",
  "👏",
  "💪",
  "🏆",
  "⭐",
  "🎉",
  "❤️",
  "🙌",
  "😀",
  "🥇",
  "📣",
  "✅",
] as const;

/** The coded label words a story sticker may show; the client words each in the member's language. */
export const COMMUNITY_STICKER_LABELS = [
  "match_day",
  "training_day",
  "well_done",
  "new_skill",
  "team_spirit",
  "personal_best",
  "see_you_there",
  "thank_you",
] as const;

export type CommunityStickerLabel = (typeof COMMUNITY_STICKER_LABELS)[number];

/** At most this many stickers on one story. */
export const COMMUNITY_STICKER_MAX = 5;
/** The highest number a score sticker shows on either side. */
export const COMMUNITY_SCORE_MAX = 999;

/**
 * One sticker over a story's photo or clip (ACA-699). Every sticker is coded, never free text: an
 * emoji from `COMMUNITY_STICKER_EMOJI`, a label word from `COMMUNITY_STICKER_LABELS`, or a score
 * (two whole numbers, ours and theirs; the opponent is never named). The place is a share of the
 * stage (0..1 from the start edge and from the top), so it lands alike on every screen.
 */
export interface CommunityStorySticker {
  kind: "emoji" | "label" | "score";
  emoji: string | null;
  label: CommunityStickerLabel | null;
  ours: number | null;
  theirs: number | null;
  /** 0..1 from the start edge (mirrored in a right-to-left language). */
  x: number;
  /** 0..1 from the top. */
  y: number;
  /** Degrees, -45..45. */
  rotation: number;
  /** 0.5..2. */
  scale: number;
}

/** A sticker as a client sends it; the server clamps the place, rotation and scale. */
export type CommunityStickerDraft = Pick<CommunityStorySticker, "kind" | "x" | "y"> &
  Partial<
    Pick<CommunityStorySticker, "emoji" | "label" | "ours" | "theirs" | "rotation" | "scale">
  >;

export interface CommunityPostView {
  id: Id<"communityPost">;
  kind: CommunityPostKind;
  state: CommunityState;
  /** Why it is waiting — told to its author, moderators and the DSL only. */
  holdReason: CommunityHoldReason | null;
  author: CommunityAuthor;
  mine: boolean;
  body: string;
  media: readonly CommunityMedia[];
  audience: CommunityAudience;
  /** Staff on the audience see every tagged athlete; a family sees only its own. */
  taggedAthletes: readonly { id: Id<"athlete">; name: string }[];
  noAthletesConfirmed: boolean;
  sharedPost: CommunitySharedPost | null;
  commentsOff: boolean;
  commentCount: number;
  reactions: readonly CommunityReactionSummary[];
  createdAt: Iso;
  editedAt: Iso | null;
  /** Stories only. */
  expiresAt: Iso | null;
  /** Stories only: coded stickers over the photo or clip; empty for a post (ACA-699). */
  stickers?: readonly CommunityStorySticker[];
  seen: boolean;
  /** Stories, the author only: how many members saw it (never who). */
  viewCount: number | null;
  canComment: boolean;
  /** Why the caller can't comment, when they can't. */
  commentBlocked: string | null;
  canReact: boolean;
  canShare: boolean;
  canReport: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canModerate: boolean;
  removedReason: string | null;
  /** Pinned on its space (its own node) by a moderator, in force now (ACA-881). */
  pinned: boolean;
  /** When the pin ends; null while it lasts until a moderator unpins it, or when not pinned. */
  pinnedUntil: Iso | null;
  /** A poster post's headline, shown large over the post; null for an ordinary post. */
  posterTitle: string | null;
  /** The caller may pin or unpin it (a moderator of its space; a published post, not a share). */
  canPin: boolean;
}

export interface CommunityReply {
  id: Id<"communityComment">;
  parentCommentId: Id<"communityComment">;
  author: CommunityAuthor;
  mine: boolean;
  body: string;
  state: CommunityState;
  holdReason: CommunityHoldReason | null;
  createdAt: Iso;
  reactions: readonly CommunityReactionSummary[];
  canReport: boolean;
  canDelete: boolean;
  canModerate: boolean;
}

export interface CommunityCommentView extends Omit<CommunityReply, "parentCommentId"> {
  targetType: "post" | "live";
  targetId: string;
  replies: readonly CommunityReply[];
  canReply: boolean;
}

export interface CommunityHome {
  actorKind: CommunityAuthorKind;
  /** An athlete under 18: posts and comments may be held, or off. */
  minor: boolean;
  rulesVersion: number;
  rulesAccepted: boolean;
  /** Who to ask about moderation; empty until the academy sets it. */
  moderationContact: string;
  /** Scope paths the caller may post to now (empty = can't post). */
  postPaths: readonly string[];
  /** Scope paths the caller may go live on (empty unless video is on and their role allows). */
  livePaths: readonly string[];
  canComment: boolean;
  canModerate: boolean;
  canOversee: boolean;
  /** A video provider is configured: clips and live are available. */
  video: boolean;
  quickReactions: readonly string[];
  /** Posts by this caller wait for approval. */
  postsHeld: boolean;
  /**
   * What the academy still has to name before members can post, comment or go live
   * (`moderationContact`, `safeguardingLead`); empty = open (release gate).
   */
  paused: readonly CommunityReadinessGap[];
  /**
   * The caller may send a post to the academy's public social channels: the academy switched it
   * on and the caller's role allows it (owners and admins). Show the action only when true.
   */
  externalPublishing: boolean;
  limits: { postChars: number; commentChars: number; images: number; clipSeconds: number };
}

/** A page of posts, newest first (oversight lists every state). */
export interface CommunityPostPage {
  items: readonly CommunityPostView[];
  nextCursor: string | null;
}

export interface CommunityFeedPage extends CommunityPostPage {
  /**
   * A space's page (`scopePath`), first page only: the posts pinned on that space now, newest pin
   * first, at most `CommunitySpaceDetail.pinLimit`. They are left out of `items`. Otherwise empty.
   */
  pinned: readonly CommunityPostView[];
}

/** academy | branch | team: a space is a scope node the member can already see (ACA-881). */
export type CommunitySpaceKind = "academy" | "branch" | "team";

export interface CommunitySpace {
  scopePath: string;
  /** The node's name now. */
  label: string;
  kind: CommunitySpaceKind;
  /** The team's sport (its pictogram), for a team with one. */
  sportKey: string | null;
  /** The nearest node above it that the caller may also open; null at the top of their list. */
  parentPath: string | null;
  following: boolean;
  /** The caller may post here now. */
  canPost: boolean;
}

export interface CommunitySpaceDetail {
  space: CommunitySpace;
  /** The nodes above it, the academy first. */
  ancestors: readonly CommunitySpace[];
  /** The nodes directly under it that the caller may open, by name. */
  children: readonly CommunitySpace[];
  /** The caller moderates this space: they may pin and unpin its posts. */
  canModerate: boolean;
  /** At most this many posts are pinned on one space. */
  pinLimit: number;
  /** Pins in force here now — for a moderator only. */
  pinnedCount: number | null;
}

/** A member the caller blocked (the caller's own list only). */
export interface CommunityBlockedMember {
  userId: Id<"user">;
  at: Iso;
  /**
   * The name they were last shown under in this academy (an under-18 is first name and last
   * initial); null when they never posted or commented here.
   */
  name: string | null;
  /** What they posted or commented as then; null when there is no name. */
  kind: CommunityAuthorKind | null;
}

/**
 * One photo in a space's album (ACA-700). No caption, author or tag: opening it opens the post,
 * which applies its own rules.
 */
export interface CommunityAlbumPhoto {
  postId: Id<"communityPost">;
  /** Its place among the post's photos, from 0. */
  index: number;
  /** Signed and short-lived. */
  url: string;
  expiresAt: Iso | null;
  createdAt: Iso;
}

export interface CommunityAlbumPage {
  photos: readonly CommunityAlbumPhoto[];
  nextCursor: string | null;
}

export interface CommunityStoryGroup {
  audience: CommunityAudience;
  /** Oldest first, the order a viewer plays them. */
  stories: readonly CommunityPostView[];
  unseen: number;
}

export interface CommunityTaggable {
  athleteId: Id<"athlete">;
  name: string;
  /** Photo consent on file. Without it the athlete can't be tagged. */
  photoConsent: boolean;
  /**
   * An explicit Video "yes" in the Consent Centre (and photo consent). Without it the athlete
   * can't be tagged in a clip or shown in a live stream.
   */
  videoConsent: boolean;
}

export type CommunityTarget = "post" | "comment" | "live";

export interface CommunityModerationItem {
  targetType: CommunityTarget;
  targetId: string;
  state: string;
  holdReason: CommunityHoldReason | null;
  audience: CommunityAudience;
  author: CommunityAuthor;
  body: string;
  createdAt: Iso;
  /** Open reports per reason; reporters are never named. */
  reports: readonly { reason: CommunityReportReason; count: number; notes: readonly string[] }[];
  reportCount: number;
  /** A child-safety report, or a moderator escalated it to the safeguarding lead. */
  escalated: boolean;
  /** The decisions the caller can make on it now (the server's answer; show only these). */
  actions: readonly CommunityModerationAction[];
  /** Open reports raised again after an earlier one was dismissed (the lead sees how many). */
  repeatReports: number;
  post: CommunityPostView | null;
  parent: { targetType: "post" | "live"; targetId: string } | null;
}

export interface CommunityOversightPost {
  post: CommunityPostView;
  comments: readonly CommunityCommentView[];
  actions: readonly { action: string; reason: string; actorName: string; at: Iso }[];
}

export interface CommunityLive {
  id: Id<"communityLive">;
  title: string;
  state: "scheduled" | "live" | "ended";
  audience: CommunityAudience;
  eventId: string | null;
  startedByName: string;
  startedAt: Iso | null;
  endedAt: Iso | null;
  /** Until when the replay can be watched; null when there is none. */
  replayUntil: Iso | null;
  mine: boolean;
  /**
   * Paused for review after a child-safety report: no video for viewers until the academy's
   * safeguarding lead resumes or ends it.
   */
  paused: boolean;
  canEnd: boolean;
  canReport: boolean;
  canComment: boolean;
  reactions: readonly CommunityReactionSummary[];
}

export interface CommunityLiveDetail extends CommunityLive {
  /** The stream while live, the replay once ended — a token for this member, at most an hour. */
  playback: { url: string; expiresAt: Iso } | null;
}

export interface CommunityLiveStart extends CommunityLive {
  /** For the broadcaster's device, shown once. Never store or log it. */
  ingest: { url: string; streamKey: string } | null;
}

export type CommunityReadinessGap = "moderationContact" | "safeguardingLead";

/** Whether the academy can take new community content (answers even while the module is off). */
export interface CommunityReadiness {
  ready: boolean;
  missing: readonly CommunityReadinessGap[];
}

// --- sharing to the academy's public social channels (decisions.md CD-22) ----------------------------

export interface CommunityExternalChannel {
  id: string;
  /** The academy's own public name on that channel. */
  name: string;
  /** instagram | facebook | … (the provider's word). */
  service: string;
  /** False when Buffer can't post there now (disconnected or locked). */
  usable: boolean;
}

export type { CommunityExternalState };

/** One post handed to Buffer for one channel. No text and no media: only the text was sent. */
export interface CommunityExternalPublication {
  id: string;
  postId: Id<"communityPost">;
  provider: string;
  channelId: string;
  channelName: string;
  channelService: string;
  mode: CommunityExternalMode;
  /**
   * `consent_withdrawn` and `take_down` (the post was removed or is under review inside): take it
   * down on the social channel, it can't be removed from here. `unconfirmed`: Buffer never
   * answered, so it may be there.
   */
  state: CommunityExternalState;
  /** The post had photos or a clip: they were not sent. */
  mediaOmitted: boolean;
  publishedByName: string;
  createdAt: Iso;
  withdrawnAt: Iso | null;
}

export interface CommunityExternalStatus {
  /** The academy's `community.externalPublishing` setting. */
  enabled: boolean;
  /** The caller's role may send a post out. */
  canPublish: boolean;
  /** The academy's Buffer access token is stored (its value is never returned). */
  connected: boolean;
  connectedAt: Iso | null;
  provider: string;
  channels: readonly CommunityExternalChannel[];
  /** Why the channels couldn't be read, as a sentence; null when they were. */
  problem: string | null;
}

export interface CommunityExternalCheck {
  allowed: boolean;
  /** Every reason the post can't go out: fixed sentences, a count at most, never a name. */
  reasons: readonly { code: CommunityExternalRefusalCode; message: string }[];
  /** The post has photos or a clip: only its text is sent. */
  mediaOmitted: boolean;
  publications: readonly CommunityExternalPublication[];
}

export interface CommunityApi {
  communityHome(): Promise<CommunityHome>;
  /** The release gate: a moderation contact and a safeguarding lead (owners / admins). */
  communityReadiness(): Promise<CommunityReadiness>;
  /** Newest first. `following` keeps the followed nodes; `scopePath` one node and what is under it. */
  communityFeed(query?: {
    cursor?: string;
    limit?: number;
    filter?: "all" | "following";
    scopePath?: string;
  }): Promise<CommunityFeedPage>;
  /**
   * A space's photo album (ACA-700): photos of the published posts on `scopePath` and under it,
   * newest first, under the feed's own rules (reach, blocks, photo consent, signed URLs).
   */
  communityAlbum(query: {
    scopePath: string;
    cursor?: string;
    limit?: number;
  }): Promise<CommunityAlbumPage>;
  communityPost(postId: Id<"communityPost">): Promise<CommunityPostView>;
  /** The spaces the caller may open, in tree order (ACA-881). */
  communitySpaces(): Promise<readonly CommunitySpace[]>;
  /** One space's header; a space outside the caller's reach is `not_found`. */
  communitySpace(query: { scopePath: string }): Promise<CommunitySpaceDetail>;
  /**
   * Pin a published post on its own space (until `until`, at most 30 days ahead, or until
   * unpinned), or unpin it. Moderators of the space only; at most `pinLimit` pins per space.
   */
  setPostPin(
    input: Idempotent & { postId: Id<"communityPost">; on: boolean; until?: Iso | null },
  ): Promise<CommunityPostView>;
  /** The story rail: groups with unseen stories first. */
  communityStories(): Promise<readonly CommunityStoryGroup[]>;
  /** The athletes the caller may tag for one audience, with each one's photo-consent state. */
  communityTaggable(query: { scopePath: string }): Promise<readonly CommunityTaggable[]>;
  createPost(
    input: Idempotent & {
      kind?: CommunityPostKind;
      scopePath: string;
      body?: string;
      /** Photos to upload (up to 10; a story takes one). */
      photos?: readonly FileDraft[];
      /** One video clip to upload (up to `limits.clipSeconds`); needs `CommunityHome.video`. */
      clip?: FileDraft;
      /** A clip already uploaded through `requestClipUpload`. */
      clipAssetRef?: string;
      taggedAthleteIds?: readonly Id<"athlete">[];
      /** "No athletes are shown" — required for media with no tagged athlete. */
      noAthletesConfirmed?: boolean;
      /** Share this post inside the academy, never to a wider audience than the original. */
      sharedPostId?: Id<"communityPost">;
      commentsOff?: boolean;
      /** Stories only: up to `COMMUNITY_STICKER_MAX` coded stickers (ACA-699). */
      stickers?: readonly CommunityStickerDraft[];
      /** A poster post's headline, shown large (staff posts only, up to 80 characters). */
      posterTitle?: string;
    },
  ): Promise<CommunityPostView>;
  updatePost(
    input: Idempotent & {
      postId: Id<"communityPost">;
      body?: string;
      taggedAthleteIds?: readonly Id<"athlete">[];
      noAthletesConfirmed?: boolean;
      commentsOff?: boolean;
      /** The poster headline; "" takes it off. Left out = unchanged. */
      posterTitle?: string;
    },
  ): Promise<CommunityPostView>;
  deletePost(input: Idempotent & { postId: Id<"communityPost"> }): Promise<{ removed: true }>;
  viewStory(input: { postId: Id<"communityPost"> }): Promise<{ seen: true }>;
  /** Where the device uploads a clip. Refused while no video provider is configured. */
  requestClipUpload(
    input: Idempotent,
  ): Promise<{ assetRef: string; uploadUrl: string; expiresAt: Iso; maxSeconds: number }>;

  communityComments(query: {
    targetType: "post" | "live";
    targetId: string;
  }): Promise<readonly CommunityCommentView[]>;
  /** A reply (`parentCommentId`) answers with its thread's top comment carrying the new reply. */
  addComment(
    input: Idempotent & {
      targetType: "post" | "live";
      targetId: string;
      body: string;
      parentCommentId?: Id<"communityComment">;
    },
  ): Promise<CommunityCommentView>;
  deleteComment(
    input: Idempotent & { commentId: Id<"communityComment"> },
  ): Promise<{ removed: true }>;
  /** One emoji per member per item; a second replaces the first; `null` removes it. */
  setReaction(
    input: Idempotent & { targetType: CommunityTarget; targetId: string; emoji: string | null },
  ): Promise<{ reactions: readonly CommunityReactionSummary[] }>;
  /**
   * `GET /community/quick-reactions` (ACA-1839): the academy's three quick reactions, the list to
   * pick from and whether the caller may change them (`canManage`, the server's answer).
   * `failed_precondition` (`comms_quick_reactions_off`) while `comms.quickReactions` is off.
   * `communityHome.quickReactions` carries the same three while it is on.
   */
  communityQuickReactions(): Promise<QuickReactionsView>;
  /**
   * `PUT /community/quick-reactions` (ACA-1839): staff with `settings.tenant.edit` at the academy
   * set exactly three different reactions from `choices` (`comms_quick_reactions_invalid`
   * otherwise). Audited with the emoji only; refused while the flag is off.
   */
  updateCommunityQuickReactions(
    input: Idempotent & { reactions: readonly string[] },
  ): Promise<QuickReactionsView>;
  /**
   * `GET /community/crest-reaction` (ACA-1840): the academy's crest as a reaction — the token to
   * send as `setReaction`'s emoji (`:crest:`), whether the academy has a crest and its image (a
   * signed 5-minute address to the brand logo's 256 px copy; read again after `expiresAt`).
   * `failed_precondition` (`comms_crest_reaction_off`) while `comms.crestReaction` is off. Reaction
   * summaries carry the token; `crestShownReactions` hides it while the crest can't be drawn.
   */
  communityCrestReaction(): Promise<CrestReactionView>;

  communityFollows(): Promise<readonly string[]>;
  setFollow(input: Idempotent & { scopePath: string; on: boolean }): Promise<readonly string[]>;
  /** The members the caller blocked, each with the name they were last shown under here. */
  communityBlocks(): Promise<readonly CommunityBlockedMember[]>;
  setBlock(
    input: Idempotent & { userId: Id<"user">; on: boolean },
  ): Promise<readonly CommunityBlockedMember[]>;
  acceptCommunityRules(
    input: Idempotent & { version: number },
  ): Promise<{ rulesAccepted: true; version: number }>;

  /** Hides the item from the reporter at once; a child-safety report hides it for everyone. */
  reportContent(
    input: Idempotent & {
      targetType: CommunityTarget;
      targetId: string;
      reason: CommunityReportReason;
      note?: string;
    },
  ): Promise<{ reported: true; held: boolean; message: string }>;
  moderationQueue(): Promise<{ items: readonly CommunityModerationItem[]; contact: string }>;
  decideModeration(
    input: Idempotent & {
      targetType: CommunityTarget;
      targetId: string;
      action: CommunityModerationAction;
      reason?: string;
    },
  ): Promise<{ state: string }>;
  /** DSL only: every post in any state (each read is logged). */
  communityOversight(query?: {
    cursor?: string;
    state?: CommunityState;
  }): Promise<CommunityPostPage>;
  communityOversightPost(postId: Id<"communityPost">): Promise<CommunityOversightPost>;

  liveSessions(): Promise<{ sessions: readonly CommunityLive[]; video: boolean }>;
  liveSession(liveId: Id<"communityLive">): Promise<CommunityLiveDetail>;
  /** How many athletes of the audience have no photo consent, before going live. */
  livePreflight(input: {
    scopePath: string;
  }): Promise<{ athletesWithoutConsent: number; video: boolean }>;
  startLiveSession(
    input: Idempotent & {
      scopePath: string;
      title: string;
      eventId?: string;
      cameraExcludesConfirmed?: boolean;
    },
  ): Promise<CommunityLiveStart>;
  endLiveSession(input: Idempotent & { liveId: Id<"communityLive"> }): Promise<CommunityLive>;

  /** Is sharing to social channels on, is Buffer connected, and which channels does it reach? */
  communityExternalStatus(): Promise<CommunityExternalStatus>;
  /** Whether one post can go out, every reason it can't, and where it already went. */
  communityExternalCheck(postId: Id<"communityPost">): Promise<CommunityExternalCheck>;
  /** Send one published post's text to the chosen channels (a draft in Buffer by default). */
  publishPostExternal(
    input: Idempotent & {
      postId: Id<"communityPost">;
      channelIds: readonly string[];
      mode?: CommunityExternalMode;
      /** The sender read the text and confirms it names no athlete who isn't tagged (required). */
      textConfirmed: boolean;
      /** Send again to a channel whose earlier send Buffer never confirmed (after checking Buffer). */
      resend?: boolean;
    },
  ): Promise<{ publications: readonly CommunityExternalPublication[] }>;
  /** What was shared to social channels, newest first. */
  communityExternalPublications(): Promise<readonly CommunityExternalPublication[]>;
}
