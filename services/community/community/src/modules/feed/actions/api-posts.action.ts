import { randomUUID } from "node:crypto";

import {
  COMMUNITY_LIMITS,
  COMMUNITY_QUICK_REACTIONS,
  COMMUNITY_RULES_VERSION,
  communityCanPost,
  communityCheckContent,
  communityCheckShare,
  communityCheckTags,
  communityPublishState,
  communityRetention,
  communityStoryExpiresAt,
  isWithin,
  screenCommunityText,
  type CommunityMediaDraft,
  type CommunityPostKind,
  type CommunityHoldReason,
  type CommunityState,
  communityAthleteInAudience,
  communityEditRefusal,
  communityMediaConsent,
  communityReadinessReason,
  communityStateAfterEdit,
} from "@academorix/domain";
import { decodeCursor, encodeCursor, fromPublicId, newPublicId } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { files } from "~encore/clients";

import { can } from "#lib/authz";
import { guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { recordAudit } from "../../community/functions/audit-publish.function";
import { idemScope, idempotencyStore } from "../../community/services/cache.service";
import {
  audienceWithinReach,
  canModerate,
  inAudience,
  resolveAudience,
  run,
  staffAllowed,
  tagFacts,
  type Ctx,
  type Em,
  consentFor,
  consentKindOf,
} from "../../access/services/context.service";
import {
  AthleteFactRow,
  ClipUploadRow,
  ModerationRow,
  PostRow,
  ReportRow,
  StoryViewRow,
  type MediaJson,
  type Post,
} from "../../../database/entities/entities";
import { announce } from "../../realtime/listeners/fanout.listener";
import type { CommunityEvent } from "../../realtime/functions/hub.function";
import {
  markTakeDown,
  sendTakeDownNotices,
} from "../../external_publishing/services/external-records.service";
import { applyImageCheck, checkPostImages, needsImageScan } from "../services/image-scan";
import { followersOf, moderatorIds, sendNotices, type Notice } from "../services/notify.service";
import { pgArrayLiteral } from "../services/pg-array-literal";
import { postEvent } from "../../realtime/functions/signals.function";
import { homeQuickReactions } from "../services/quick-reactions";
import { countWrite } from "../services/rate.service";
import {
  MEDIA_PURPOSE,
  postViews,
  storedAuthorName,
  visiblePost,
  type AudienceWire,
  type PostWire,
} from "../services/views.service";
import { VIDEO_OFF, videoProvider } from "../../live/services/registry.service";
import { externalPublishingAvailable, gatedCaller } from "../../access/services/gate.service";
import { reviewOf, underReview } from "../../moderation/functions/review.function";
import { parseStoryStickers, type StickerInput } from "../functions/stickers.function";

/*
 * Posts, status posts, shares, stories, the feed and the story rail. Tenant, user and reach come
 * from the session; the audience is a scope path checked against the caller's own reach.
 */

// --- home -------------------------------------------------------------------------------------------

export interface CommunityHomeWire {
  /** The caller's part: staff, guardian or athlete. */
  actorKind: string;
  /** An athlete under 18: posts and comments may be held, or off. */
  minor: boolean;
  rulesVersion: number;
  rulesAccepted: boolean;
  /** Who to ask about moderation; empty until the academy sets it. */
  moderationContact: string;
  /** Scope paths the caller may post to now (empty = can't post). */
  postPaths: string[];
  /** Scope paths the caller may go live on (empty unless video is on and their role allows). */
  livePaths: string[];
  canComment: boolean;
  canModerate: boolean;
  canOversee: boolean;
  /** A video provider is configured: clips and live are available. */
  video: boolean;
  quickReactions: string[];
  /** Posts by this caller wait for approval (under-18 hold, or the academy's pre-moderation). */
  postsHeld: boolean;
  /**
   * What the academy still has to name before members can post, comment or go live
   * (`moderationContact`, `safeguardingLead`); empty = open.
   */
  paused: string[];
  /**
   * The caller may send a post to the academy's public social channels: the academy switched it
   * on and the caller holds `community.publish_external` (CD-22).
   */
  externalPublishing: boolean;
  limits: { postChars: number; commentChars: number; images: number; clipSeconds: number };
}

export const communityHome = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/home" },
  async (): Promise<CommunityHomeWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const external = await externalPublishingAvailable();
      // The academy's three while `comms.quickReactions` is on (ACA-1839), else the standard six.
      const quickReactions = await homeQuickReactions(a.tenantID, COMMUNITY_QUICK_REACTIONS);
      return run(a, async (_em, c) => {
        const video = (await videoProvider()) !== null;
        const moderatesSomewhere = c.viewer.staffPaths.some((g) => canModerate(a, g));
        return {
          actorKind: c.actor.kind,
          minor: c.actor.minor,
          rulesVersion: COMMUNITY_RULES_VERSION,
          rulesAccepted: c.actor.rulesAccepted,
          moderationContact: c.settings.moderationContact,
          postPaths: [...c.postPaths],
          livePaths: video ? [...c.livePaths] : [],
          canComment:
            c.readiness.ready && c.participates && !(c.actor.minor && !c.settings.minorsMayComment),
          paused: [...c.readiness.missing],
          externalPublishing:
            external && c.settings.externalPublishing && can(a, "community.publish_external", null),
          canModerate: moderatesSomewhere,
          canOversee: c.canOversee,
          video,
          quickReactions,
          postsHeld:
            (c.actor.minor && c.settings.holdMinors) ||
            (c.settings.preModeration && !moderatesSomewhere),
          limits: {
            postChars: COMMUNITY_LIMITS.postChars,
            commentChars: COMMUNITY_LIMITS.commentChars,
            images: COMMUNITY_LIMITS.images,
            clipSeconds: COMMUNITY_LIMITS.clipSeconds,
          },
        };
      });
    }),
);

// --- reads ------------------------------------------------------------------------------------------

/** Every prefix of each path: the nodes at and above it. */
const ancestors = (paths: readonly string[]) => {
  const out = new Set<string>();
  for (const p of paths) {
    const parts = p.split(".");
    for (let i = 1; i <= parts.length; i++) out.add(parts.slice(0, i).join("."));
  }
  return [...out];
};

/**
 * The SQL pre-filter for "might be visible to the caller": a superset of the domain rule
 * (`communityVisible` decides exactly, per row, afterwards).
 */
function reachFilter(c: Ctx) {
  const own = [...c.viewer.childIds, ...(c.viewer.selfAthleteId ? [c.viewer.selfAthleteId] : [])];
  const up = ancestors([...c.viewer.staffPaths, ...c.viewer.familyPaths]);
  return [
    { authorUserId: c.a.userID as never },
    ...(up.length ? [{ scopePath: { $in: up } }] : []),
    ...c.viewer.staffPaths.map((p) => ({ scopePath: { $like: `${p}.%` } })),
    ...(own.length ? [{ taggedAthleteIds: { $overlap: own } }] : []),
  ];
}

/**
 * One page of member-visible posts (kind `post`), newest first. Over-fetches in rounds: rows the
 * caller can't see, or that `keep` drops, don't count toward the page. `extra` narrows the SQL.
 */
async function postPage(
  em: Em,
  c: Ctx,
  opts: {
    cursor: ReturnType<typeof decodeCursor>;
    limit: number;
    keep: (p: Post) => boolean;
    extra?: Record<string, unknown>[];
  },
): Promise<{ items: PostWire[]; nextCursor: string | null }> {
  let cursor = opts.cursor;
  const { limit } = opts;
  const items: PostWire[] = [];
  const batch = limit * 2;
  // Whether rows remain after the last one looked at.
  let remaining = true;
  for (let round = 0; round < 6 && items.length < limit && remaining; round++) {
    const rows = await em.find(
      PostRow,
      {
        kind: "post",
        state: { $ne: "removed" },
        $and: [
          { $or: reachFilter(c) },
          ...((opts.extra ?? []) as never[]),
          ...(cursor
            ? [
                {
                  $or: [
                    { createdAt: { $lt: new Date(String(cursor.k)) } },
                    {
                      createdAt: new Date(String(cursor.k)),
                      id: { $lt: cursor.id as never },
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      { orderBy: { createdAt: "desc", id: "desc" }, limit: batch },
    );
    remaining = rows.length === batch;
    const wanted = rows.filter(opts.keep);
    const viewOf = new Map((await postViews(em, c, wanted)).map((w) => [w.id, w]));
    for (const [i, row] of rows.entries()) {
      const w = viewOf.get(row.id);
      if (w) items.push(w);
      cursor = { k: row.createdAt.toISOString(), id: row.id };
      if (items.length === limit) {
        remaining = remaining || i < rows.length - 1;
        break;
      }
    }
  }
  return { items, nextCursor: remaining && cursor ? encodeCursor(cursor) : null };
}

export interface FeedWire {
  items: PostWire[];
  nextCursor: string | null;
}

/**
 * The feed, newest first. `filter=following` keeps the nodes the caller follows; `scopePath`
 * keeps one node and everything under it (a team's page).
 */
export const communityFeed = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/feed" },
  async (q: {
    cursor?: Query<string>;
    limit?: Query<number>;
    filter?: Query<string>;
    scopePath?: Query<string>;
  }): Promise<FeedWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const limit = Math.max(1, Math.min(COMMUNITY_LIMITS.feedPage, Math.trunc(q.limit ?? 20)));
      const cursor = decodeCursor(q.cursor);
      return run(a, async (em, c) => {
        const following =
          q.filter === "following"
            ? (
                await em.execute<{ scope_path: string }[]>(
                  `SELECT scope_path FROM follows WHERE user_id = ?
                      AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
                  [fromPublicId("user", a.userID)],
                )
              ).map((r) => r.scope_path)
            : null;
        const page = await postPage(em, c, {
          cursor,
          limit,
          keep: (p) =>
            (!following || following.some((f) => isWithin(p.scopePath, f))) &&
            (!q.scopePath || isWithin(p.scopePath, q.scopePath)),
        });
        await em.flush();
        return { items: page.items, nextCursor: page.nextCursor };
      });
    }),
);

export interface AlbumPhotoWire {
  /** The post the photo belongs to (open it for the caption, comments and reactions). */
  postId: string;
  /** Its place among the post's photos, from 0. */
  index: number;
  /** Signed and short-lived. */
  url: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface AlbumWire {
  photos: AlbumPhotoWire[];
  nextCursor: string | null;
}

/**
 * A space's photo album (ACA-700): the photos of the published posts on one node and everything
 * under it, newest first. Built on the feed's own read, so every rule holds as it does there —
 * the caller's reach, blocks, the consent backstop and short-lived signed URLs. Only published
 * posts count (a held post's photos stay with its author and moderators), clips and stories are
 * left out, and a photo carries no caption, author or tag: opening it opens the post, which
 * applies its own rules.
 */
export const communityAlbum = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/album" },
  async (q: {
    scopePath: Query<string>;
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<AlbumWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const scopePath = (q.scopePath ?? "").trim();
      if (!scopePath) throw APIError.invalidArgument("scopePath is required");
      const limit = Math.max(1, Math.min(COMMUNITY_LIMITS.feedPage, Math.trunc(q.limit ?? 20)));
      return run(a, async (em, c) => {
        const page = await postPage(em, c, {
          cursor: decodeCursor(q.cursor),
          limit,
          keep: (p) =>
            p.state === "published" &&
            !p.sharedPostId &&
            isWithin(p.scopePath, scopePath) &&
            p.media.some((m) => m.kind === "image"),
        });
        await em.flush();
        const photos: AlbumPhotoWire[] = [];
        for (const post of page.items) {
          // postViews may hold a post on this read (consent backstop): only published ones show.
          if (post.state !== "published") continue;
          post.media.forEach((m, index) => {
            if (m.kind === "image" && m.ready && m.url)
              photos.push({
                postId: post.id,
                index,
                url: m.url,
                expiresAt: m.expiresAt,
                createdAt: post.createdAt,
              });
          });
        }
        return { photos, nextCursor: page.nextCursor };
      });
    }),
);

/** A post the caller may see as a member; anything else is `not_found` (no existence leak). */
export async function memberPost(em: Em, c: Ctx, postId: string): Promise<Post> {
  fromPublicId("communityPost", postId);
  const p = await em.findOne(PostRow, { id: postId as never });
  if (!p || !visiblePost(c, p) || !inAudience(c, p.scopePath))
    throw APIError.notFound("post not found");
  return p;
}

export const communityPost = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/posts/:postId" },
  async ({ postId }: { postId: string }): Promise<PostWire> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        const p = await memberPost(em, c, postId);
        const [view] = await postViews(em, c, [p]);
        await em.flush();
        // Held on this read by the consent backstop: gone for everyone but its author.
        if (!view) throw APIError.notFound("post not found");
        return view;
      });
    }),
);

export interface StoryGroupWire {
  audience: AudienceWire;
  /** Oldest first, the order a viewer plays them. */
  stories: PostWire[];
  unseen: number;
}

/** The story rail: live stories grouped by audience node; groups with unseen stories first. */
export const communityStories = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/stories" },
  async (): Promise<{ groups: StoryGroupWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        const rows = await em.find(
          PostRow,
          {
            kind: "story",
            state: { $ne: "removed" },
            expiresAt: { $gt: new Date() },
            $or: reachFilter(c),
          },
          { orderBy: { createdAt: "asc" }, limit: 300 },
        );
        const views = await postViews(em, c, rows);
        await em.flush();
        const groups = new Map<string, StoryGroupWire>();
        for (const s of views) {
          const g = groups.get(s.audience.scopePath) ?? {
            audience: s.audience,
            stories: [],
            unseen: 0,
          };
          g.stories.push(s);
          if (!s.seen && !s.mine) g.unseen++;
          groups.set(s.audience.scopePath, g);
        }
        return {
          groups: [...groups.values()].sort((x, y) => Number(y.unseen > 0) - Number(x.unseen > 0)),
        };
      });
    }),
);

export interface TaggableWire {
  athleteId: string;
  name: string;
  /** Photo consent on file (every linked guardian said yes). Without it the athlete can't be tagged. */
  photoConsent: boolean;
  /** An explicit Video "yes" in the Consent Centre too: needed to be tagged in a clip. */
  videoConsent: boolean;
}

/**
 * The athletes the caller may tag for one audience, each with their photo-consent state — the
 * server's answer, shown in the composer before publishing. Staff: athletes of that node.
 * Guardians and athletes: their own only.
 */
export const communityTaggable = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/taggable" },
  async (q: { scopePath: Query<string> }): Promise<{ athletes: TaggableWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        if (!c.postPaths.some((p) => isWithin(q.scopePath, p) || p === q.scopePath))
          throw APIError.permissionDenied("You can't post to this group");
        const rows = await em.find(
          AthleteFactRow,
          { status: { $ne: "archived" } },
          { orderBy: { firstName: "asc" }, limit: 2000 },
        );
        const own = new Set([
          ...c.viewer.childIds,
          ...(c.viewer.selfAthleteId ? [c.viewer.selfAthleteId] : []),
        ]);
        return {
          athletes: rows
            .filter((f) =>
              c.actor.kind === "staff"
                ? communityAthleteInAudience(f, q.scopePath)
                : own.has(f.athleteId as string),
            )
            .slice(0, 500)
            .map((f) => ({
              athleteId: f.athleteId as string,
              name: `${f.firstName} ${f.lastName}`.trim(),
              photoConsent: communityMediaConsent(f).photo,
              videoConsent: communityMediaConsent(f).video,
            })),
        };
      });
    }),
);

// --- writes -----------------------------------------------------------------------------------------

async function mediaFor(
  em: Em,
  c: Ctx,
  fileIds: readonly string[] | undefined,
  clipAssetRef: string | undefined,
): Promise<MediaJson[]> {
  const out: MediaJson[] = [];
  const ids = [...new Set(fileIds ?? [])];
  if (ids.length > COMMUNITY_LIMITS.images)
    throw APIError.invalidArgument(`Add up to ${COMMUNITY_LIMITS.images} photos`);
  if (ids.length) {
    const [info, owned] = await Promise.all([
      files.fileInfo({ fileIds: ids }),
      files.fileOwners({ fileIds: ids }),
    ]);
    const attached = new Set(owned.owners.filter((o) => o.ownerId !== null).map((o) => o.fileId));
    for (const id of ids) {
      const f = info.files.find((x) => x.id === id);
      // Someone else's upload is indistinguishable from one that doesn't exist.
      if (!f || f.uploadedBy !== c.a.userID) throw APIError.notFound("file not found");
      // H1: a photo already on a post (held, removed, under review, or simply published) can't
      // be put on another one: it would leave the first post, and its review, without it.
      if (attached.has(id)) throw APIError.notFound("file not found");
      if (f.purpose !== MEDIA_PURPOSE || !f.mime.startsWith("image/"))
        throw APIError.invalidArgument("Add photos (JPEG, PNG, HEIC or WebP)");
      out.push({ kind: "image", fileId: id });
    }
  }
  if (clipAssetRef) {
    const provider = await videoProvider();
    if (!provider) throw APIError.failedPrecondition(VIDEO_OFF);
    // Only an unused upload issued to the caller in this academy (finding 2). Another academy's
    // video, someone else's, a used one, a live input or a replay are all "not found".
    const issued = await em.findOne(ClipUploadRow, {
      assetRef: clipAssetRef,
      userId: c.a.userID as never,
      usedAt: null,
    });
    if (!issued) throw APIError.notFound("video not found");
    issued.usedAt = new Date();
    const asset = await provider.asset(clipAssetRef);
    if (asset.status === "failed") throw APIError.invalidArgument("That video couldn't be used");
    // A clip still being prepared can be posted: it shows as "preparing" until the provider is done.
    out.push({
      kind: "video",
      assetRef: clipAssetRef,
      durationSeconds: asset.durationSeconds,
      ready: asset.status === "ready",
    });
  }
  return out;
}

export const createPost = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/community/posts" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** `post` (default) or `story` (one photo or clip, gone after 24 hours). */
    kind?: string;
    /** The audience node: a team, a branch or the academy. Checked against the caller's reach. */
    scopePath: string;
    body?: string;
    /** Photos already uploaded to the files service with purpose `community_media`. */
    fileIds?: string[];
    /** A clip uploaded through `requestClipUpload`. */
    clipAssetRef?: string;
    /** The athletes shown. Each needs photo consent on file. */
    taggedAthleteIds?: string[];
    /** "No athletes are shown" — required for media with no tagged athlete. */
    noAthletesConfirmed?: boolean;
    /** Share this post (inside the academy, never to a wider audience than the original). */
    sharedPostId?: string;
    commentsOff?: boolean;
    /** Stories only: up to five coded stickers (an emoji, a label word or a score). */
    stickers?: StickerInput[];
  }): Promise<PostWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const kind: CommunityPostKind = req.kind === "story" ? "story" : "post";
      if (req.kind !== undefined && req.kind !== "post" && req.kind !== "story")
        throw APIError.invalidArgument("Unknown kind of post");
      const notices: Notice[] = [];
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "createPost", req.idempotencyKey),
        async () => {
          const audience = await resolveAudience(req.scopePath);
          await countWrite("post", a.tenantID, a.userID);
          return run(a, async (em, c) => {
            requireReady(c);
            const denied = communityCanPost({
              actor: c.actor,
              staffMayPost: staffAllowed(a, "community.post", audience.scopePath),
              participates: c.participates,
              audienceWithinGrants: audienceWithinReach(c, audience.scopePath),
              settings: c.settings,
            });
            if (denied) throw APIError.permissionDenied(denied);

            let original: Post | null = null;
            if (req.sharedPostId) {
              fromPublicId("communityPost", req.sharedPostId);
              const o = await em.findOne(PostRow, { id: req.sharedPostId as never });
              original = o && visiblePost(c, o) ? o : null;
              const why = communityCheckShare({
                original: original && {
                  kind: original.kind as CommunityPostKind,
                  state: original.state as CommunityState,
                  audiencePath: original.scopePath,
                },
                originalIsShare: !!original?.sharedPostId,
                newAudiencePath: audience.scopePath,
              });
              if (why) throw APIError.failedPrecondition(why);
            }

            const body = (req.body ?? "").trim();
            const media = original ? [] : await mediaFor(em, c, req.fileIds, req.clipAssetRef);
            const why = communityCheckContent({
              kind,
              body,
              media: media as CommunityMediaDraft[],
              isShare: !!original,
            });
            if (why) throw APIError.invalidArgument(why);
            const parsedStickers = parseStoryStickers(kind, req.stickers);
            if ("error" in parsedStickers) throw APIError.invalidArgument(parsedStickers.error);
            const stickers = original ? [] : parsedStickers.stickers;

            // A share carries the original's tagged athletes, so the consent gate runs again.
            const tagged = original
              ? [...original.taggedAthleteIds]
              : [...new Set(req.taggedAthleteIds ?? [])];
            const tags = await tagFacts(em, tagged);
            if (!original) {
              const own = new Set([
                ...c.viewer.childIds,
                ...(c.viewer.selfAthleteId ? [c.viewer.selfAthleteId] : []),
              ]);
              for (const id of tagged) {
                const f = tags.facts.get(id);
                const ok =
                  !!f &&
                  (c.actor.kind === "staff"
                    ? communityAthleteInAudience(f, audience.scopePath)
                    : own.has(id));
                // An athlete outside the caller's reach is indistinguishable from none.
                if (!ok) throw APIError.notFound("athlete not found");
              }
            }
            const gate = communityCheckTags({
              hasMedia: media.length > 0 || (original?.media.length ?? 0) > 0,
              taggedAthleteIds: tagged,
              noAthletesConfirmed: original
                ? original.noAthletesConfirmed
                : req.noAthletesConfirmed === true,
              consent: consentFor(tags, [...media, ...(original?.media ?? [])]),
              consentKind: consentKindOf([...media, ...(original?.media ?? [])]),
            });
            if (!gate.ok)
              throw APIError.failedPrecondition(gate.reason ?? "Photo consent is missing");

            const verdict = screenCommunityText(body, c.settings.blockedWords, {
              // M6: a family member's post with a phone number, an email, a link or an @handle
              // is held; staff posts carry the academy's own contact details and links.
              contactDetails: c.actor.kind !== "staff",
            });
            const publish = communityPublishState({
              actor: c.actor,
              authorModerates: canModerate(a, audience.scopePath),
              textFlagged: verdict.flagged,
              settings: c.settings,
            });
            const at = new Date();
            const p = em.create(PostRow, {
              id: newPublicId("communityPost") as never,
              tenantId: a.tenantID as never,
              kind,
              state: publish.state,
              holdReason: publish.holdReason,
              authorUserId: a.userID as never,
              authorKind: c.actor.kind,
              authorName: await storedAuthorName(c),
              authorMinor: c.actor.minor,
              body,
              media,
              stickers,
              audienceKind: audience.kind,
              scopePath: audience.scopePath,
              audienceLabel: audience.label,
              sportKey: audience.sportKey,
              taggedAthleteIds: tagged,
              noAthletesConfirmed: original
                ? original.noAthletesConfirmed
                : req.noAthletesConfirmed === true,
              involvesMinor: c.actor.minor || tags.anyMinor || (original?.involvesMinor ?? false),
              sharedPostId: (original?.id ?? null) as never,
              commentsOff: req.commentsOff === true,
              createdAt: at,
              publishedAt: publish.state === "published" ? at : null,
              editedAt: null,
              expiresAt: kind === "story" ? communityStoryExpiresAt(at) : null,
              removedAt: null,
              removedBy: null,
              removedReason: null,
              retainUntil: null,
              mediaPurgeAt: null,
              mediaPurgedAt: null,
              imageScan: needsImageScan(media) ? "pending" : null,
              imageScanCode: null,
              imageScannedAt: null,
            });
            if (req.clipAssetRef && !original)
              await em.nativeUpdate(
                ClipUploadRow,
                { assetRef: req.clipAssetRef },
                { postId: p.id as never },
              );
            await em.flush();
            const fileIds = media.filter((m) => m.fileId).map((m) => m.fileId!);
            // The post owns its photos from here; nobody is granted as a reader — members only
            // ever get the derived copy, signed by this service after its own checks.
            if (fileIds.length) await files.attachFiles({ fileIds, ownerId: p.id, readers: [] });
            // ACA-987: photos are checked before any member sees them (`image-scan.ts`). Ready ones
            // are checked now, so a flagged post is held before anyone is told about it; the rest
            // stay unseen until the sweep checks them. A check only ever holds.
            if (p.imageScan === "pending") {
              applyImageCheck(p, await checkPostImages(p), at);
              await em.flush();
            }
            // Content never enters the audit chain: ids and counts only.
            await recordAudit(a, a.tenantID, {
              action: "community_post.created",
              scopePath: audience.scopePath,
              target: { type: "community_post", id: p.id, label: null },
              changes: [
                { field: "kind", after: kind, class: "internal" },
                { field: "state", after: p.state, class: "internal" },
                { field: "holdReason", after: p.holdReason, class: "internal" },
                { field: "imageScan", after: p.imageScan, class: "internal" },
                { field: "media", after: media.length, class: "internal" },
                { field: "stickers", after: stickers.length, class: "internal" },
                { field: "taggedAthletes", after: tagged.length, class: "internal" },
                { field: "share", after: !!original, class: "internal" },
                { field: "filterHits", after: verdict.hits, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            // A held post is announced to its author alone; the audience hears when it goes out.
            events.push(postEvent(p, a.userID, p.state === "published" ? undefined : [a.userID]));
            if (p.state === "published")
              notices.push({
                kind: kind === "story" ? "story_published" : "post_published",
                recipientUserIds: await followersOf(em, audience.scopePath, a.userID, a.tenantID),
                dedupe: p.id,
                data: { postId: p.id },
              });
            else {
              notices.push({
                kind: "post_held",
                recipientUserIds: [a.userID],
                dedupe: p.id,
                data: { postId: p.id },
              });
              notices.push({
                kind: "moderation_needed",
                recipientUserIds: await moderatorIds(a.userID, p.scopePath),
                dedupe: p.id,
                data: { targetType: "post", targetId: p.id },
              });
            }
            const [view] = await postViews(em, c, [p]);
            return view!;
          });
        },
      );
      await sendNotices(notices);
      await announce(a.tenantID, events);
      return out;
    }),
);

/** The author's post in any state but removed; anything else is `not_found`. */
async function ownPost(em: Em, c: Ctx, postId: string): Promise<Post> {
  fromPublicId("communityPost", postId);
  const p = await em.findOne(PostRow, { id: postId as never });
  // The author's own post, on a node they are still in the audience of (ACA-2649).
  if (!p || p.authorUserId !== c.a.userID || p.state === "removed" || !inAudience(c, p.scopePath))
    throw APIError.notFound("post not found");
  return p;
}

/**
 * The author edits the caption, the tagged athletes or the comments switch. The consent gate
 * and the text filter run again; a post held for withdrawn consent goes back out once every
 * remaining tagged athlete has consent.
 */
export const updatePost = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/community/posts/:postId" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    postId: string;
    body?: string;
    taggedAthleteIds?: string[];
    noAthletesConfirmed?: boolean;
    commentsOff?: boolean;
  }): Promise<PostWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "updatePost", req.idempotencyKey),
        async () => {
          // Review S6: an edit is counted like a post (each keeps a version) and, like posting,
          // waits while the academy is read-only (no moderation contact or safeguarding lead).
          await countWrite("edit", a.tenantID, a.userID);
          return run(a, async (em, c) => {
            requireReady(c);
            const p = await ownPost(em, c, req.postId);
            const wasPublished = p.state === "published";
            if (p.kind === "story" && p.expiresAt && p.expiresAt <= new Date())
              throw APIError.notFound("post not found");
            // Findings 4 and 5: evidence is never rewritten, and untagging never republishes media.
            const postUuid = fromPublicId("communityPost", p.id);
            const [openReports, escalations] = await Promise.all([
              em.count(ReportRow, { targetType: "post", targetId: postUuid, state: "open" }),
              em.count(ModerationRow, {
                targetType: "post",
                targetId: postUuid,
                action: "escalate",
              }),
            ]);
            const hasMedia = p.media.length > 0 || !!p.sharedPostId;
            const refusal = communityEditRefusal({
              holdReason: p.holdReason as CommunityHoldReason | null,
              hasOpenReport: openReports > 0,
              escalated: escalations > 0,
              hasMedia,
            });
            if (refusal) throw APIError.failedPrecondition(refusal);
            const body = req.body !== undefined ? req.body.trim() : p.body;
            const why = communityCheckContent({
              kind: p.kind as CommunityPostKind,
              body,
              media: p.media as CommunityMediaDraft[],
              isShare: false,
            });
            // A share has no media of its own; its caption alone is checked for length.
            if (why && !p.sharedPostId) throw APIError.invalidArgument(why);
            if (body.length > COMMUNITY_LIMITS.postChars)
              throw APIError.invalidArgument(
                `Keep posts under ${COMMUNITY_LIMITS.postChars} characters`,
              );
            const tagged =
              req.taggedAthleteIds !== undefined && !p.sharedPostId
                ? [...new Set(req.taggedAthleteIds)]
                : [...p.taggedAthleteIds];
            const confirmed =
              req.noAthletesConfirmed !== undefined && !p.sharedPostId
                ? req.noAthletesConfirmed
                : p.noAthletesConfirmed;
            const tags = await tagFacts(em, tagged);
            const own = new Set([
              ...c.viewer.childIds,
              ...(c.viewer.selfAthleteId ? [c.viewer.selfAthleteId] : []),
            ]);
            for (const id of tagged.filter((t) => !p.taggedAthleteIds.includes(t))) {
              const f = tags.facts.get(id);
              const ok =
                !!f &&
                (c.actor.kind === "staff"
                  ? communityAthleteInAudience(f, p.scopePath)
                  : own.has(id));
              if (!ok) throw APIError.notFound("athlete not found");
            }
            const gate = communityCheckTags({
              hasMedia: p.media.length > 0 || !!p.sharedPostId,
              taggedAthleteIds: tagged,
              noAthletesConfirmed: confirmed && tagged.length === 0,
              consent: consentFor(tags, p.media),
              consentKind: consentKindOf(p.media),
            });
            if (!gate.ok && !(p.sharedPostId && tagged.length === 0))
              throw APIError.failedPrecondition(gate.reason ?? "Photo consent is missing");
            const verdict = screenCommunityText(body, c.settings.blockedWords, {
              // M6: a family member's post with a phone number, an email, a link or an @handle
              // is held; staff posts carry the academy's own contact details and links.
              contactDetails: c.actor.kind !== "staff",
            });
            const changed =
              body !== p.body ||
              tagged.length !== p.taggedAthleteIds.length ||
              tagged.some((t) => !p.taggedAthleteIds.includes(t));
            if (changed) {
              // What it said before stays on record for as long as the post does.
              // Written, never read back here: only oversight may read a version (S4: the table
              // refuses a read without `app.community_oversight`), so no RETURNING.
              await em.execute(
                `INSERT INTO post_versions
                   (id, tenant_id, post_id, body, tagged_athlete_ids, state, replaced_at, replaced_by)
                 VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::text[], ?, ?, ?::uuid)`,
                [
                  randomUUID(),
                  fromPublicId("tenant", a.tenantID),
                  postUuid,
                  p.body,
                  // ACA-683: every tag quoted AND escaped, so a stored tag with `"`, `\`, `,`
                  // or `}` keeps its version record intact (no 22P02, no extra tags).
                  pgArrayLiteral(p.taggedAthleteIds),
                  p.state,
                  new Date(),
                  fromPublicId("user", a.userID),
                ],
              );
              // The publish rule runs again: an under-18's or pre-moderated author's edit waits.
              const next = communityStateAfterEdit({
                state: p.state as "published" | "held",
                holdReason: p.holdReason as CommunityHoldReason | null,
                hasMedia,
                consentOk: gate.ok,
                fresh: communityPublishState({
                  actor: c.actor,
                  authorModerates: canModerate(a, p.scopePath),
                  textFlagged: verdict.flagged,
                  settings: c.settings,
                }),
              });
              if (next.state === "published" && p.state !== "published") p.publishedAt = new Date();
              p.state = next.state;
              p.holdReason = next.holdReason;
              p.editedAt = new Date();
            }
            p.body = body;
            p.taggedAthleteIds = tagged;
            p.noAthletesConfirmed = confirmed && tagged.length === 0;
            if (req.commentsOff !== undefined) p.commentsOff = req.commentsOff;
            // Never lowered (finding 7): once a minor was involved the longer retention stays.
            p.involvesMinor = p.involvesMinor || p.authorMinor || tags.anyMinor;
            await recordAudit(a, a.tenantID, {
              action: "community_post.edited",
              scopePath: p.scopePath,
              target: { type: "community_post", id: p.id, label: null },
              changes: [
                { field: "state", after: p.state, class: "internal" },
                { field: "versionKept", after: changed, class: "internal" },
                { field: "taggedAthletes", after: tagged.length, class: "internal" },
                { field: "commentsOff", after: p.commentsOff, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            // Out to the audience when it is (or just stopped being) visible; else its author only.
            events.push(
              postEvent(
                p,
                a.userID,
                wasPublished || p.state === "published" ? undefined : [a.userID],
              ),
            );
            const [view] = await postViews(em, c, [p]);
            return view!;
          });
        },
      );
      await announce(a.tenantID, events);
      return out;
    }),
);

/**
 * Mark a post removed and set when its record and media go (`communityRetention`). A post that
 * was shared to social channels is marked for taking down there too (CD-22); answers how many
 * such records, so the caller tells the academy's owners and admins once it has committed.
 */
export async function removePost(
  em: Em,
  p: Post,
  by: string,
  reason: string | null,
): Promise<number> {
  const at = new Date();
  // An open report, an open escalation or a child-safety hold keeps the media (finding C).
  const review = await reviewOf(em, "post", fromPublicId("communityPost", p.id));
  const keep = communityRetention({
    removedAt: at,
    involvesMinor: p.involvesMinor,
    hasOpenReport: underReview(review, p.holdReason ?? null),
  });
  p.state = "removed";
  p.removedAt = at;
  p.removedBy = by as never;
  p.removedReason = reason;
  p.retainUntil = keep.retainUntil;
  p.mediaPurgeAt = keep.mediaPurgeAt;
  return markTakeDown(em, p.id, "removed");
}

/** The author deletes their post: it disappears for everyone; the record is kept for retention. */
export const deletePost = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/community/posts/:postId" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    postId: string;
  }): Promise<{ removed: true }> =>
    guard(async () => {
      const a = await gatedCaller();
      const events: CommunityEvent[] = [];
      let takeDown = 0;
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "deletePost", req.idempotencyKey),
        async () =>
          run(a, async (em, c) => {
            const p = await ownPost(em, c, req.postId);
            // Finding C: an author can't take an item under review out of the queue.
            const review = await reviewOf(em, "post", fromPublicId("communityPost", p.id));
            if (underReview(review, p.holdReason ?? null))
              throw APIError.failedPrecondition(
                "This is being reviewed, so it can't be deleted now. A moderator or the safeguarding lead will decide.",
              );
            takeDown = await removePost(em, p, a.userID, null);
            await recordAudit(a, a.tenantID, {
              action: "community_post.deleted",
              scopePath: p.scopePath,
              target: { type: "community_post", id: p.id, label: null },
              changes: [
                { field: "by", after: "author", class: "internal" },
                { field: "externalTakeDown", after: takeDown, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            events.push(postEvent(p, a.userID));
            return { removed: true as const };
          }),
      );
      // It was shared to social channels: owners and admins are told to take it down there.
      if (takeDown) await sendTakeDownNotices(a.tenantID, { must: false });
      await announce(a.tenantID, events);
      return out;
    }),
);

/** Mark a story seen. Counted for the poster; who saw it is never shown. */
export const viewStory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/community/stories/:postId/view",
  },
  async ({ postId }: { postId: string }): Promise<{ seen: true }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        const p = await memberPost(em, c, postId);
        if (p.kind !== "story") throw APIError.notFound("post not found");
        if (
          p.authorUserId !== a.userID &&
          !(await em.findOne(StoryViewRow, { postId: p.id as never, userId: a.userID as never }))
        )
          em.create(StoryViewRow, {
            postId: p.id as never,
            userId: a.userID as never,
            tenantId: a.tenantID as never,
            at: new Date(),
          });
        await em.flush();
        return { seen: true as const };
      });
    }),
);

/**
 * Where the device uploads a clip (direct to the video provider). Refused while no provider is
 * configured (ADR 0034) and for anyone who can't post.
 */
export const requestClipUpload = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/community/clips" },
  async (_req: {
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ assetRef: string; uploadUrl: string; expiresAt: string; maxSeconds: number }> =>
    guard(async () => {
      const a = await gatedCaller();
      const provider = await videoProvider();
      await countWrite("post", a.tenantID, a.userID);
      return run(a, async (em, c) => {
        requireReady(c);
        // The clip goes to one of the caller's own post nodes: they must be in its audience.
        if (!c.postPaths.some((p) => inAudience(c, p)))
          throw APIError.permissionDenied("Your role can't post in the community");
        if (!provider) throw APIError.failedPrecondition(VIDEO_OFF);
        const up = await provider.createUpload({
          tenantId: a.tenantID,
          maxSeconds: COMMUNITY_LIMITS.clipSeconds,
        });
        // Bound to this member and academy, single use (finding 2).
        em.create(ClipUploadRow, {
          assetRef: up.assetRef,
          tenantId: a.tenantID as never,
          userId: a.userID as never,
          issuedAt: new Date(),
          usedAt: null,
          postId: null,
        });
        await em.flush();
        return { ...up, maxSeconds: COMMUNITY_LIMITS.clipSeconds };
      });
    }),
);

/** Release gate: refuse new content while the academy lacks a moderation contact or a lead. */
export function requireReady(c: Ctx): void {
  if (!c.readiness.ready)
    throw APIError.failedPrecondition(communityReadinessReason(c.readiness.missing));
}
