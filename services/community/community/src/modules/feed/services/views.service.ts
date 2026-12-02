import {
  communityAuthorName,
  communityCanComment,
  communityPinActive,
  communityConsentHolds,
  communityTagsShownTo,
  communityVisible,
  summarizeCommunityReactions,
  COMMUNITY_LIMITS,
  type CommunityState,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import {
  canModerate,
  staffAllowed,
  tagFacts,
  type Ctx,
  type Em,
  consentFor,
} from "../../access/services/context.service";
import { holdForConsent, imageScanPending } from "../../data_lifecycle/functions/holds.function";
import {
  CommentRow,
  PostRow,
  ReactionRow,
  StoryViewRow,
  type Comment,
  type MediaJson,
  type Post,
} from "../../../database/entities/entities";
import {
  authorReasonHidden,
  childSafetyReviewed,
} from "../../moderation/functions/review.function";
import { stickersWire, type StickerJson } from "../functions/stickers.function";
import { videoProvider } from "../../live/services/registry.service";
import { callerName } from "./caller-name";

/*
 * Rows → what a member is told. Every list goes through `postViews`, which applies the
 * visibility rule (`communityVisible`), re-checks photo consent at read time, signs media
 * (photos: the EXIF-free derived variant only, 5 minutes; clips: a per-member playback token)
 * and masks tagged athletes' names from everyone but staff and that child's own family.
 */

export const MEDIA_PURPOSE = "community_media";
export const MEDIA_VARIANT = "1024";

export interface AudienceWire {
  kind: string;
  scopePath: string;
  label: string;
  /** The team's sport (for its pictogram), when the audience is a team with one. */
  sportKey: string | null;
}

export interface MediaWire {
  kind: string;
  /** Signed and short-lived; null while the file is still being checked or prepared. */
  url: string | null;
  expiresAt: string | null;
  ready: boolean;
  durationSeconds: number | null;
}

export interface ReactionWire {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface AuthorWire {
  userId: string;
  name: string;
  kind: string;
}

export interface SharedPostWire {
  id: string;
  /** False when the original was removed, is waiting, or isn't shown to this member. */
  available: boolean;
  author: AuthorWire | null;
  body: string;
  media: MediaWire[];
  audience: AudienceWire | null;
  createdAt: string | null;
}

export interface PostWire {
  id: string;
  kind: string;
  state: string;
  holdReason: string | null;
  author: AuthorWire;
  mine: boolean;
  body: string;
  media: MediaWire[];
  audience: AudienceWire;
  /** Staff on the audience see every tagged athlete; a family sees only its own. */
  taggedAthletes: { id: string; name: string }[];
  noAthletesConfirmed: boolean;
  sharedPost: SharedPostWire | null;
  commentsOff: boolean;
  commentCount: number;
  reactions: ReactionWire[];
  createdAt: string;
  editedAt: string | null;
  /** Stories only. */
  expiresAt: string | null;
  /** Stories only: coded stickers over the photo or clip; [] for a post. */
  stickers: StickerJson[];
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
  pinnedUntil: string | null;
  /** A poster post's headline, shown large over the post; null for an ordinary post. */
  posterTitle: string | null;
  /** The caller may pin or unpin it: a moderator of its space, on a published post (not a share). */
  canPin: boolean;
}

export interface ReplyWire {
  id: string;
  parentCommentId: string;
  author: AuthorWire;
  mine: boolean;
  body: string;
  state: string;
  holdReason: string | null;
  createdAt: string;
  reactions: ReactionWire[];
  canReport: boolean;
  canDelete: boolean;
  canModerate: boolean;
}

export interface CommentWire {
  id: string;
  targetType: string;
  targetId: string;
  author: AuthorWire;
  mine: boolean;
  body: string;
  state: string;
  holdReason: string | null;
  createdAt: string;
  reactions: ReactionWire[];
  replies: ReplyWire[];
  canReply: boolean;
  canReport: boolean;
  canDelete: boolean;
  canModerate: boolean;
}

export const audienceOf = (p: {
  audienceKind: string;
  scopePath: string;
  audienceLabel: string;
  sportKey?: string | null;
}): AudienceWire => ({
  kind: p.audienceKind,
  scopePath: p.scopePath,
  label: p.audienceLabel,
  sportKey: p.sportKey ?? null,
});

const authorOf = (r: { authorUserId: string; authorName: string; authorKind: string }) => ({
  userId: r.authorUserId as string,
  name: r.authorName,
  kind: r.authorKind,
});

/** The name stored beside a new post or comment (an under-18 is first name + last initial). */
export const storedAuthorName = async (c: Ctx) =>
  communityAuthorName({ name: await callerName(c.a), minor: c.actor.minor });

export const postFacts = (c: Ctx, p: Post) => ({
  state: p.state as CommunityState,
  authorUserId: p.authorUserId as string,
  audiencePath: p.scopePath,
  taggedAthleteIds: p.taggedAthleteIds,
  expiresAt: p.expiresAt ?? null,
  reportedByViewer: c.reported.has(`post:${fromPublicId("communityPost", p.id)}`),
});

/** Whether the caller may see this post as a member (not through moderation or oversight). */
export const visiblePost = (c: Ctx, p: Post, now = new Date()) =>
  communityVisible(postFacts(c, p), c.viewer, now);

/**
 * Held because a tagged child's consent was withdrawn (review S8): nobody may approve it without
 * consent, so its photos and clip are signed for no one — the author, the moderators and the
 * safeguarding lead see the post without its media until consent is back or the post goes.
 */
const consentHeld = (p: Post) => p.state === "held" && p.holdReason === "consent_withdrawn";

async function signMedia(
  c: Ctx,
  posts: readonly Post[],
): Promise<Map<string, { url: string; expiresAt: string }>> {
  const items = posts.flatMap((p) =>
    // ACA-987: an unchecked photo of a published post is "not ready" for everyone until the
    // image check passes (a held post is seen by its author and the moderators only).
    p.mediaPurgedAt || consentHeld(p) || imageScanPending(p)
      ? []
      : p.media
          .filter((m) => m.kind === "image" && m.fileId)
          .map((m) => ({
            fileId: m.fileId!,
            ownerId: p.id as string,
          })),
  );
  const out = new Map<string, { url: string; expiresAt: string }>();
  for (let i = 0; i < items.length; i += 300) {
    try {
      const r = await files.ownedFileUrls({
        items: items.slice(i, i + 300),
        purpose: MEDIA_PURPOSE,
        variant: MEDIA_VARIANT,
      });
      for (const u of r.urls) out.set(u.fileId, { url: u.url, expiresAt: u.expiresAt });
    } catch (e) {
      // The post still shows; its photos say "not ready" instead of failing the whole feed.
      warn("community: media signing failed", { error: e instanceof Error ? e.message : "?" });
    }
  }
  const provider = await videoProvider();
  if (provider)
    for (const p of posts) {
      if (p.mediaPurgedAt || consentHeld(p)) continue;
      for (const [i, m] of p.media.entries()) {
        if (m.kind !== "video" || !m.assetRef) continue;
        if (m.ready !== true) {
          // Not known to be ready: ask once per read until it is, then remember.
          const a = await provider.asset(m.assetRef).catch(() => null);
          if (a?.status !== "ready") continue;
          p.media = p.media.map((x, j) =>
            j === i ? { ...x, ready: true, durationSeconds: a.durationSeconds } : x,
          );
        }
        out.set(
          m.assetRef,
          await provider.playback({
            ref: m.assetRef,
            userId: c.a.userID,
            ttlSeconds: COMMUNITY_LIMITS.playbackTokenSeconds,
          }),
        );
      }
    }
  return out;
}

function mediaWire(
  m: MediaJson,
  signed: Map<string, { url: string; expiresAt: string }>,
): MediaWire {
  const s = signed.get(m.kind === "image" ? (m.fileId ?? "") : (m.assetRef ?? ""));
  return {
    kind: m.kind,
    url: s?.url ?? null,
    expiresAt: s?.expiresAt ?? null,
    ready: !!s,
    durationSeconds: m.durationSeconds ?? null,
  };
}

export interface ViewOptions {
  /**
   * `member`: the visibility rule and the read-time consent check apply. `review`: moderation
   * and oversight lists — every state is shown (the caller's right to it was checked already).
   */
  mode: "member" | "review";
}

export async function postViews(
  em: Em,
  c: Ctx,
  rows: readonly Post[],
  opts: ViewOptions = { mode: "member" },
): Promise<PostWire[]> {
  const now = new Date();
  const review = opts.mode === "review";
  let posts = review ? [...rows] : rows.filter((p) => visiblePost(c, p, now));
  if (posts.length === 0) return [];

  // Shared originals (one hop: a share of a share is refused at write time).
  const sharedIds = [...new Set(posts.map((p) => p.sharedPostId).filter(Boolean))] as string[];
  const originals = sharedIds.length
    ? await em.find(PostRow, { id: { $in: sharedIds as never[] } })
    : [];
  const originalById = new Map(originals.map((o) => [o.id as string, o]));

  const tags = await tagFacts(
    em,
    [...posts, ...originals].flatMap((p) => p.taggedAthleteIds),
  );
  if (!review) {
    // Photo consent is checked again on every read: a post that no longer passes is held on the
    // spot (the `people.athlete-updated` handler is the main path; this is the backstop).
    const kept: Post[] = [];
    for (const p of posts) {
      if (
        p.state !== "published" ||
        communityConsentHolds(p.taggedAthleteIds, consentFor(tags, p.media))
      ) {
        kept.push(p);
        continue;
      }
      // With the facts copy missing (the academy is switched off, or the copy failed on this
      // request) "no consent" is no decision by anyone: the post is hidden for this request and
      // stays as it is. Holding it would start its 30-day media deletion with no withdrawal.
      if (c.factsMissing) continue;
      holdForConsent(p);
      if (p.authorUserId === c.a.userID) kept.push(p);
    }
    posts = kept;
    if (posts.length === 0) return [];
  }

  const uuids = posts.map((p) => fromPublicId("communityPost", p.id));
  const [reactions, counts, views] = await Promise.all([
    em.find(ReactionRow, { targetType: "post", targetId: { $in: uuids } }),
    em.execute<{ target_id: string; n: number }[]>(
      `SELECT target_id::text AS target_id, count(*)::int AS n FROM comments
        WHERE target_type = 'post' AND state = 'published' AND target_id = ANY(?::uuid[])
          AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        GROUP BY target_id`,
      [`{${uuids.join(",")}}`],
    ),
    posts.some((p) => p.kind === "story")
      ? em.find(StoryViewRow, {
          postId: { $in: posts.filter((p) => p.kind === "story").map((p) => p.id) as never[] },
        })
      : Promise.resolve([]),
  ]);
  const countOf = new Map(counts.map((r) => [r.target_id, r.n]));

  // B1: the author of an item under child-safety review is never told so (no reasons at all).
  const hushed = review
    ? new Set<string>()
    : await childSafetyReviewed(
        em,
        "post",
        posts
          .filter((p) => p.authorUserId === c.a.userID)
          .map((p) => fromPublicId("communityPost", p.id)),
      );
  const reasonsFor = (p: Post, uuid: string, mine: boolean) =>
    review || (mine && !authorReasonHidden(p, uuid, hushed));

  const usable = (o: Post | undefined) =>
    !!o &&
    (review || (visiblePost(c, o, now) && o.state === "published")) &&
    communityConsentHolds(o.taggedAthleteIds, consentFor(tags, o.media));
  const signed = await signMedia(c, [...posts, ...originals.filter((o) => usable(o))]);

  return posts.map((p) => {
    const uuid = fromPublicId("communityPost", p.id);
    const mine = p.authorUserId === c.a.userID;
    const staffHere = c.actor.kind === "staff" && staffAllowed(c.a, "community.post", p.scopePath);
    const moderates = canModerate(c.a, p.scopePath);
    // M2: the safeguarding lead (`community.oversee`, not `moderate`) reviewing an item must see
    // which children it shows; only in the review lists, never in the member feed.
    const shown = communityTagsShownTo(
      p.taggedAthleteIds,
      c.viewer,
      staffHere || moderates || (review && c.canOversee),
    );
    const why = communityCanComment({
      actor: c.actor,
      mayTakePart: c.participates,
      target: { state: p.state as CommunityState, commentsOff: p.commentsOff },
      parent: null,
      blockedByAuthor: c.blockedBy.has(p.authorUserId as string),
      settings: c.settings,
    });
    const original = p.sharedPostId ? originalById.get(p.sharedPostId) : undefined;
    const storyViews = views.filter((v) => v.postId === p.id);
    const pinned = communityPinActive(
      { pinnedAt: p.pinnedAt ?? null, pinnedUntil: p.pinnedUntil ?? null },
      now,
    );
    return {
      id: p.id,
      kind: p.kind,
      state: p.state,
      holdReason: reasonsFor(p, uuid, mine) ? (p.holdReason ?? null) : null,
      author: authorOf(p),
      mine,
      body: p.body,
      media: p.mediaPurgedAt || consentHeld(p) ? [] : p.media.map((m) => mediaWire(m, signed)),
      audience: audienceOf(p),
      taggedAthletes: shown.map((id) => {
        const f = tags.facts.get(id);
        return { id, name: f ? `${f.firstName} ${f.lastName}`.trim() : "Athlete" };
      }),
      noAthletesConfirmed: p.noAthletesConfirmed,
      sharedPost: p.sharedPostId
        ? usable(original)
          ? {
              id: p.sharedPostId,
              available: true,
              author: authorOf(original!),
              body: original!.body,
              media: original!.media.map((m) => mediaWire(m, signed)),
              audience: audienceOf(original!),
              createdAt: original!.createdAt.toISOString(),
            }
          : {
              id: p.sharedPostId,
              available: false,
              author: null,
              body: "",
              media: [],
              audience: null,
              createdAt: null,
            }
        : null,
      commentsOff: p.commentsOff,
      commentCount: countOf.get(uuid) ?? 0,
      reactions: summarizeCommunityReactions(
        reactions
          .filter((r) => r.targetId === uuid)
          .map((r) => ({ userId: r.userId as string, emoji: r.emoji })),
        c.a.userID,
      ),
      createdAt: p.createdAt.toISOString(),
      editedAt: p.editedAt?.toISOString() ?? null,
      expiresAt: p.expiresAt?.toISOString() ?? null,
      stickers: p.kind === "story" ? stickersWire(p.stickers) : [],
      seen: storyViews.some((v) => v.userId === c.a.userID),
      viewCount: p.kind === "story" && mine ? storyViews.length : null,
      canComment: p.kind === "post" && why === null,
      commentBlocked: p.kind === "post" ? why : null,
      canReact: p.state === "published",
      canShare:
        p.kind === "post" && p.state === "published" && !p.sharedPostId && c.postPaths.length > 0,
      canReport: !mine && p.state === "published",
      canEdit: mine && p.state !== "removed",
      canDelete: mine && p.state !== "removed",
      canModerate: moderates,
      removedReason: reasonsFor(p, uuid, mine) ? (p.removedReason ?? null) : null,
      pinned,
      pinnedUntil: pinned ? (p.pinnedUntil?.toISOString() ?? null) : null,
      posterTitle: p.kind === "post" ? (p.posterTitle ?? null) : null,
      canPin: moderates && p.kind === "post" && p.state === "published" && !p.sharedPostId,
    };
  });
}

/** Comments on one target with their replies, oldest first, as the caller may see them. */
export async function commentViews(
  em: Em,
  c: Ctx,
  target: { type: "post" | "live"; uuid: string; scopePath: string; open: boolean },
  rows: readonly Comment[],
  opts: ViewOptions = { mode: "member" },
): Promise<CommentWire[]> {
  const review = opts.mode === "review";
  const moderates = canModerate(c.a, target.scopePath);
  const show = (r: Comment) => {
    if (review) return true;
    if (r.state === "removed") return false;
    if (r.authorUserId === c.a.userID) return true;
    if (r.state !== "published") return false;
    if (c.viewer.blockedUserIds.has(r.authorUserId as string)) return false;
    return !c.reported.has(`comment:${fromPublicId("communityComment", r.id)}`);
  };
  const visible = rows.filter(show);
  if (visible.length === 0) return [];
  const uuids = visible.map((r) => fromPublicId("communityComment", r.id));
  const reactions = await em.find(ReactionRow, { targetType: "comment", targetId: { $in: uuids } });
  const reactionsOf = (r: Comment) => {
    const uuid = fromPublicId("communityComment", r.id);
    return summarizeCommunityReactions(
      reactions
        .filter((x) => x.targetId === uuid)
        .map((x) => ({ userId: x.userId as string, emoji: x.emoji })),
      c.a.userID,
    );
  };
  // B1: as for posts, the author of a comment under child-safety review is told no reason.
  const hushed = review
    ? new Set<string>()
    : await childSafetyReviewed(
        em,
        "comment",
        visible
          .filter((r) => r.authorUserId === c.a.userID)
          .map((r) => fromPublicId("communityComment", r.id)),
      );
  const base = (r: Comment) => {
    const mine = r.authorUserId === c.a.userID;
    const told =
      review || (mine && !authorReasonHidden(r, fromPublicId("communityComment", r.id), hushed));
    return {
      id: r.id as string,
      author: authorOf(r),
      mine,
      body: r.body,
      state: r.state,
      holdReason: told ? (r.holdReason ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      reactions: reactionsOf(r),
      canReport: !mine && r.state === "published",
      canDelete: mine && r.state !== "removed",
      canModerate: moderates,
    };
  };
  const canReply =
    target.open &&
    communityCanComment({
      actor: c.actor,
      mayTakePart: c.participates,
      target: { state: "published", commentsOff: false },
      parent: null,
      blockedByAuthor: false,
      settings: c.settings,
    }) === null;
  const tops = visible.filter((r) => !r.parentCommentId);
  const topIds = new Set(tops.map((t) => t.id as string));
  return tops.map((t) => ({
    ...base(t),
    targetType: target.type,
    targetId: toPublicId(target.type === "post" ? "communityPost" : "communityLive", target.uuid),
    replies: visible
      .filter((r) => r.parentCommentId === t.id && topIds.has(r.parentCommentId as string))
      .map((r) => ({ ...base(r), parentCommentId: t.id as string })),
    canReply: canReply && t.state === "published",
  }));
}

/** How many live comments a read returns: the newest ones (a live room shows the latest). */
export const LIVE_COMMENTS_WINDOW = 200;

/**
 * A post's comments oldest first (up to 500). A live session's are the newest
 * `LIVE_COMMENTS_WINDOW`, oldest first within the window, so a long stream never stops showing
 * new comments (PR 874 review, finding 11).
 */
export async function commentsOf(em: Em, type: "post" | "live", uuid: string) {
  if (type === "post")
    return em.find(
      CommentRow,
      { targetType: type, targetId: uuid },
      { orderBy: { createdAt: "asc" }, limit: 500 },
    );
  const newest = await em.find(
    CommentRow,
    { targetType: type, targetId: uuid },
    { orderBy: { createdAt: "desc" }, limit: LIVE_COMMENTS_WINDOW },
  );
  return newest.reverse();
}
