import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import type { StickerJson } from "../../modules/feed/functions/stickers.function";

const ts = () => p.datetime().columnType("timestamptz");

/** One photo (a files-service slot) or one clip (a video-provider asset reference). */
export interface MediaJson {
  kind: "image" | "video";
  /** Photos: the file slot (`fil_…`, purpose `community_media`). */
  fileId?: string;
  /** Clips: the provider's asset reference. Never a URL. */
  assetRef?: string;
  durationSeconds?: number | null;
  /** Clips: the provider finished preparing it (checked lazily on read until true). */
  ready?: boolean;
}

export const PostRow = defineEntity({
  name: "PostRow",
  tableName: "posts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("communityPost"),
    ...tenantColumns(),
    kind: p.text(),
    state: p.text(),
    holdReason: p.text().nullable(),
    authorUserId: publicIdRef("user"),
    authorKind: p.text(),
    authorName: p.text(),
    authorMinor: p.boolean(),
    body: p.text(),
    media: p.json<MediaJson[]>().defaultRaw("'[]'"),
    /** Stories only: coded stickers over the photo or clip (stickers.ts). Posts keep []. */
    stickers: p.json<StickerJson[]>().defaultRaw("'[]'"),
    audienceKind: p.text(),
    scopePath: p.text(),
    audienceLabel: p.text(),
    /** The team's sport when the audience is a team (read from tenancy once, at creation). */
    sportKey: p.text().nullable(),
    taggedAthleteIds: p.array().columnType("text[]").defaultRaw("'{}'"),
    noAthletesConfirmed: p.boolean(),
    involvesMinor: p.boolean(),
    sharedPostId: publicIdRef("communityPost").nullable(),
    commentsOff: p.boolean(),
    createdAt: ts(),
    publishedAt: ts().nullable(),
    editedAt: ts().nullable(),
    expiresAt: ts().nullable(),
    removedAt: ts().nullable(),
    removedBy: publicIdRef("user").nullable(),
    removedReason: p.text().nullable(),
    retainUntil: ts().nullable(),
    mediaPurgeAt: ts().nullable(),
    mediaPurgedAt: ts().nullable(),
    /**
     * The automated image check (ACA-987, `image-scan.ts`): null (no photos, or posted before it
     * existed) | pending | clear | held | failed | skipped. Photos of a published post are signed
     * for nobody while it is `pending`.
     */
    imageScan: p.text().nullable(),
    /** Value-free code of the verdict (`clear`, `adult`, `no_provider` …). Never a label or score. */
    imageScanCode: p.text().nullable(),
    imageScannedAt: ts().nullable(),
    /** Pinned on its space (its own node) by a moderator; in force until `pinnedUntil`, if set. */
    pinnedAt: ts().nullable(),
    pinnedUntil: ts().nullable(),
    pinnedBy: publicIdRef("user").nullable(),
    /** A poster post's headline (staff, posts only): post text, kept and versioned like the body. */
    posterTitle: p.text().nullable(),
  },
});

export const CommentRow = defineEntity({
  name: "CommentRow",
  tableName: "comments",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("communityComment"),
    ...tenantColumns(),
    targetType: p.text(),
    /** A post (`cpo_…`) or a live session (`clv_…`), as its raw uuid. */
    targetId: p.uuid(),
    parentCommentId: publicIdRef("communityComment").nullable(),
    state: p.text(),
    holdReason: p.text().nullable(),
    authorUserId: publicIdRef("user"),
    authorKind: p.text(),
    authorName: p.text(),
    authorMinor: p.boolean(),
    body: p.text(),
    involvesMinor: p.boolean(),
    createdAt: ts(),
    removedAt: ts().nullable(),
    removedBy: publicIdRef("user").nullable(),
    removedReason: p.text().nullable(),
    retainUntil: ts().nullable(),
  },
});

export const ReactionRow = defineEntity({
  name: "ReactionRow",
  tableName: "reactions",
  filters: tenantFilters(),
  properties: {
    targetType: p.text().primary(),
    targetId: p.uuid().primary(),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    emoji: p.text(),
    at: ts(),
  },
});

export const ReportRow = defineEntity({
  name: "ReportRow",
  tableName: "reports",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("communityReport"),
    ...tenantColumns(),
    targetType: p.text(),
    targetId: p.uuid(),
    reporterUserId: publicIdRef("user"),
    reason: p.text(),
    note: p.text(),
    concernRef: p.text().nullable(),
    state: p.text(),
    createdAt: ts(),
    resolvedAt: ts().nullable(),
    resolvedBy: publicIdRef("user").nullable(),
    /** Raised again after it was dismissed (N3): counted and shown to the lead. */
    reopened: p.integer().default(0),
  },
});

export const ModerationRow = defineEntity({
  name: "ModerationRow",
  tableName: "moderation_actions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("communityModeration"),
    ...tenantColumns(),
    targetType: p.text(),
    targetId: p.uuid(),
    action: p.text(),
    reason: p.text(),
    actorUserId: publicIdRef("user"),
    actorName: p.text(),
    at: ts(),
    /** This decision closed the item's review (findings C and D). */
    closesReview: p.boolean().default(false).fieldName("closes_review"),
  },
});

export const BlockRow = defineEntity({
  name: "BlockRow",
  tableName: "blocks",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    blockedUserId: publicIdRef("user"),
    at: ts(),
  },
});

export const FollowRow = defineEntity({
  name: "FollowRow",
  tableName: "follows",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    scopePath: p.text(),
    at: ts(),
  },
});

export const StoryViewRow = defineEntity({
  name: "StoryViewRow",
  tableName: "story_views",
  filters: tenantFilters(),
  properties: {
    postId: publicIdPk("communityPost").fieldName("post_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    at: ts(),
  },
});

/** What a post said before an edit (finding 4): kept as long as the post, read in oversight. */
export const PostVersionRow = defineEntity({
  name: "PostVersionRow",
  tableName: "post_versions",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    postId: p.uuid().fieldName("post_id"),
    body: p.text(),
    taggedAthleteIds: p
      .array()
      .columnType("text[]")
      .defaultRaw("'{}'")
      .fieldName("tagged_athlete_ids"),
    state: p.text(),
    /** The poster headline the post carried then (null: none). */
    posterTitle: p.text().nullable().fieldName("poster_title"),
    replacedAt: ts().fieldName("replaced_at"),
    replacedBy: publicIdRef("user").fieldName("replaced_by"),
  },
});

/** An issued clip upload (finding 2): usable once, by the member it was issued to. */
export const ClipUploadRow = defineEntity({
  name: "ClipUploadRow",
  tableName: "clip_uploads",
  filters: tenantFilters(),
  properties: {
    assetRef: p.text().primary().fieldName("asset_ref"),
    ...tenantColumns(),
    userId: publicIdRef("user").fieldName("user_id"),
    issuedAt: ts().fieldName("issued_at"),
    usedAt: ts().nullable().fieldName("used_at"),
    postId: publicIdRef("communityPost").nullable().fieldName("post_id"),
  },
});

export const RulesRow = defineEntity({
  name: "RulesRow",
  tableName: "rules_acceptances",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    version: p.integer(),
    at: ts(),
  },
});

export const LiveRow = defineEntity({
  name: "LiveRow",
  tableName: "live_sessions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("communityLive"),
    ...tenantColumns(),
    title: p.text(),
    state: p.text(),
    audienceKind: p.text(),
    scopePath: p.text(),
    audienceLabel: p.text(),
    /** The team's sport when the audience is a team (read from tenancy once, at creation). */
    sportKey: p.text().nullable(),
    eventId: p.text().nullable(),
    provider: p.text(),
    streamRef: p.text().nullable(),
    replayAssetRef: p.text().nullable(),
    startedBy: publicIdRef("user"),
    startedByName: p.text(),
    withoutConsent: p.integer(),
    cameraConfirmedBy: publicIdRef("user").nullable(),
    cameraConfirmedAt: ts().nullable(),
    createdAt: ts(),
    startedAt: ts().nullable(),
    endedAt: ts().nullable(),
    replayUntil: ts().nullable(),
    replayPurgedAt: ts().nullable(),
    /** Paused for review after a child-safety report (CD-18); cleared when the lead resumes it. */
    pausedAt: ts().nullable().fieldName("paused_at"),
    /** Ever paused for child safety: evidence, never a public replay (N1, N2). */
    reviewHold: p.boolean().default(false).fieldName("review_hold"),
    /** When the lead closed that review: the recording's deletion window starts (N1). */
    reviewClosedAt: ts().nullable().fieldName("review_closed_at"),
    /** Consent was withdrawn for a child of this audience: never a replay again (M4). */
    noReplay: p.boolean().default(false).fieldName("no_replay"),
  },
});

/** The athlete facts the rules need, fed by `people.athlete-updated` (never read from input). */
export const AthleteFactRow = defineEntity({
  name: "AthleteFactRow",
  tableName: "athlete_facts",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    scopePath: p.text(),
    firstName: p.text(),
    lastName: p.text(),
    dateOfBirth: p.text(),
    photoConsent: p.boolean(),
    selfUserId: publicIdRef("user").nullable(),
    status: p.text(),
    updatedAt: ts(),
    /** The people snapshot seq last applied (athlete-updated `sourceSeq`); null = none yet. */
    sourceSeq: p.bigint("number").nullable().fieldName("source_seq"),
    /** The athlete's active team nodes (enrolments): finding 6. */
    teamPaths: p.array().columnType("text[]").defaultRaw("'{}'").fieldName("team_paths"),
    /** Enrolment id → team node and whether it ended (finding F: order-proof, ended is final). */
    teamEnrolments: p
      .json<Record<string, { path: string; ended: boolean }>>()
      .columnType("jsonb")
      .defaultRaw("'{}'")
      .fieldName("team_enrolments"),
    /**
     * The Consent Centre's current answers, in force (safety.consent-changed, mediaConsents); null
     * = none. `cc*At` is the answer's `decisionsThrough` and `cc*ResolvedAt` when safety read it:
     * the keys an answer is ordered by (consent-order.ts, ACA-2584 D-A).
     */
    ccPhoto: p.boolean().nullable().fieldName("cc_photo"),
    ccPhotoAt: ts().nullable().fieldName("cc_photo_at"),
    ccPhotoResolvedAt: ts().nullable().fieldName("cc_photo_resolved_at"),
    /**
     * The coaching `video` answer as it stood until ACA-3163. No longer written or read: community
     * live, clips and replays follow `community_video` (below). Kept, never migrated over.
     */
    ccVideo: p.boolean().nullable().fieldName("cc_video"),
    ccVideoAt: ts().nullable().fieldName("cc_video_at"),
    ccVideoResolvedAt: ts().nullable().fieldName("cc_video_resolved_at"),
    /**
     * ACA-3163 (CTO ruling 2 Dec, FIG-88): the Consent Centre's `community_video` answer IN FORCE
     * (its own wording version; a yes to older words reads as no until it is answered again). Null
     * = none: every family is asked fresh, nothing is carried over from the coaching video answer.
     */
    ccCommunityVideo: p.boolean().nullable().fieldName("cc_community_video"),
    ccCommunityVideoAt: ts().nullable().fieldName("cc_community_video_at"),
    ccCommunityVideoResolvedAt: ts().nullable().fieldName("cc_community_video_resolved_at"),
    /** The Consent Centre's Marketing answer: website and social channels (CD-22); null = none. */
    ccMarketing: p.boolean().nullable().fieldName("cc_marketing"),
    ccMarketingAt: ts().nullable().fieldName("cc_marketing_at"),
    ccMarketingResolvedAt: ts().nullable().fieldName("cc_marketing_resolved_at"),
  },
});

/**
 * One post handed to the publishing provider for one of the academy's public channels (CD-22).
 * No text, media or token: ids, the channel's own name, who sent it and when.
 */
export const ExternalPublicationRow = defineEntity({
  name: "ExternalPublicationRow",
  tableName: "external_publications",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    postId: publicIdRef("communityPost").fieldName("post_id"),
    provider: p.text(),
    channelId: p.text().fieldName("channel_id"),
    channelName: p.text().fieldName("channel_name"),
    channelService: p.text().fieldName("channel_service"),
    mode: p.text(),
    externalRef: p.text().nullable().fieldName("external_ref"),
    /** sending | sent | unconfirmed | failed | consent_withdrawn | take_down */
    state: p.text(),
    hadMedia: p.boolean().fieldName("had_media"),
    hadClip: p.boolean().fieldName("had_clip"),
    /** The athletes the post tagged when it went out (a later withdrawal finds it by these). */
    taggedAthleteIds: p
      .array()
      .columnType("text[]")
      .defaultRaw("'{}'")
      .fieldName("tagged_athlete_ids"),
    publishedBy: publicIdRef("user").fieldName("published_by"),
    publishedByName: p.text().fieldName("published_by_name"),
    createdAt: ts().fieldName("created_at"),
    withdrawnAt: ts().nullable().fieldName("withdrawn_at"),
    /** photo | video | marketing (consent), removed | review (the post inside the academy). */
    withdrawnKind: p.text().nullable().fieldName("withdrawn_kind"),
    /** The take-down notice reached notifications (null = still to send). */
    notifiedAt: ts().nullable().fieldName("notified_at"),
    /** The sender confirmed the text names no athlete who isn't tagged. */
    textConfirmed: p.boolean().default(false).fieldName("text_confirmed"),
  },
});

export const ENTITIES = [
  PostRow,
  CommentRow,
  ReactionRow,
  ReportRow,
  ModerationRow,
  BlockRow,
  FollowRow,
  StoryViewRow,
  RulesRow,
  LiveRow,
  AthleteFactRow,
  ClipUploadRow,
  PostVersionRow,
  ExternalPublicationRow,
];

/** Every tenant-owned table (RLS ENABLE + FORCE); `known_tenants` is the one global table. */
export const TENANT_TABLES = [
  "posts",
  "comments",
  "reactions",
  "reports",
  "moderation_actions",
  "blocks",
  "follows",
  "story_views",
  "rules_acceptances",
  "live_sessions",
  "athlete_facts",
  "clip_uploads",
  "post_versions",
  "external_publications",
] as const;

export type Post = InferEntity<typeof PostRow>;
export type Comment = InferEntity<typeof CommentRow>;
export type Reaction = InferEntity<typeof ReactionRow>;
export type Report = InferEntity<typeof ReportRow>;
export type Live = InferEntity<typeof LiveRow>;
export type AthleteFact = InferEntity<typeof AthleteFactRow>;
export type ExternalPublication = InferEntity<typeof ExternalPublicationRow>;
