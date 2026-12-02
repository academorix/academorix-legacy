import type { FileDraft } from "@academorix/domain";

import { ApiError } from "../errors";
import type Client from "../generated/encore-client";
import type { HttpRoutes } from "./routes";
import { uploadFile } from "./routes-ops";

/*
 * The academy community's slice of the method map (spec 055, services/community/community). Spread
 * into `HTTP_ROUTES` (routes.ts). Same rules as routes.ts: one entry per contract method; the
 * wire casts are made honest by `routes-community.fit.ts` (typecheck).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

/** Upload a post's photos (files service, purpose `community_media`) and return their ids. */
async function photos(
  enc: Client,
  key: string,
  files: readonly FileDraft[] | undefined,
): Promise<string[] | undefined> {
  if (!files?.length) return undefined;
  const ids: string[] = [];
  // Sequential: each step's idempotency key is the caller's, suffixed per file.
  for (const [i, f] of files.entries())
    ids.push(await uploadFile(enc, `${key}.p${i}`, "community_media", f));
  return ids;
}

/**
 * Upload one clip straight to the video provider: ask the service for a single-use upload URL,
 * POST the file there as multipart `file`, and return the provider's asset reference. The bytes
 * never pass through our API.
 */
async function clip(
  enc: Client,
  key: string,
  file: FileDraft | undefined,
): Promise<string | undefined> {
  if (!file) return undefined;
  if (!file.url) throw new ApiError("invalid_argument", "Choose a video to upload");
  const slot = await enc.community.requestClipUpload({ idempotencyKey: `${key}.clip` });
  const form = new FormData();
  const native = typeof navigator !== "undefined" && navigator.product === "ReactNative";
  if (native)
    // React Native's FormData takes a file by its local uri.
    form.append("file", { uri: file.url, name: file.name, type: file.mime } as unknown as Blob);
  else form.append("file", await (await fetch(file.url)).blob(), file.name);
  const put = await fetch(slot.uploadUrl, { method: "POST", body: form });
  if (!put.ok) throw new ApiError("unavailable", "The video didn't upload. Try again.");
  return slot.assetRef;
}

export const COMMUNITY_ROUTES: HttpRoutes = {
  communityHome: {
    service: "community",
    endpoint: "GET /community/home",
    impl: (c) => () => wire(c.enc.community.communityHome()),
  },
  communityFeed: {
    service: "community",
    endpoint: "GET /community/feed",
    impl: (c) => (q) =>
      wire(
        c.enc.community.communityFeed({
          ...(q?.cursor ? { cursor: q.cursor } : {}),
          ...(q?.limit ? { limit: q.limit } : {}),
          ...(q?.filter && q.filter !== "all" ? { filter: q.filter } : {}),
          ...(q?.scopePath ? { scopePath: q.scopePath } : {}),
        }),
      ),
  },
  communityAlbum: {
    service: "community",
    endpoint: "GET /community/album",
    impl: (c) => (q) =>
      wire(
        c.enc.community.communityAlbum({
          scopePath: q.scopePath,
          ...(q.cursor ? { cursor: q.cursor } : {}),
          ...(q.limit ? { limit: q.limit } : {}),
        }),
      ),
  },
  communityPost: {
    service: "community",
    endpoint: "GET /community/posts/:postId",
    impl: (c) => (id) => wire(c.enc.community.communityPost(id)),
  },
  communitySpaces: {
    service: "community",
    endpoint: "GET /community/spaces",
    impl: (c) => async () => wire((await c.enc.community.communitySpaces()).spaces),
  },
  communitySpace: {
    service: "community",
    endpoint: "GET /community/space",
    impl: (c) => (q) => wire(c.enc.community.communitySpace({ scopePath: q.scopePath })),
  },
  setPostPin: {
    service: "community",
    endpoint: "PUT /community/posts/:postId/pin",
    impl: (c) => (i) =>
      wire(
        c.enc.community.setPostPin(i.postId, {
          idempotencyKey: i.idempotencyKey,
          on: i.on,
          ...(i.until !== undefined ? { until: i.until } : {}),
        }),
      ),
  },
  communityReadiness: {
    service: "community",
    endpoint: "GET /community/readiness",
    impl: (c) => () => wire(c.enc.community.communityReadiness()),
  },
  communityStories: {
    service: "community",
    endpoint: "GET /community/stories",
    impl: (c) => async () => wire((await c.enc.community.communityStories()).groups),
  },
  communityTaggable: {
    service: "community",
    endpoint: "GET /community/taggable",
    impl: (c) => async (q) =>
      wire((await c.enc.community.communityTaggable({ scopePath: q.scopePath })).athletes),
  },
  createPost: {
    service: "community",
    endpoint: "POST /community/posts",
    impl: (c) => async (i) =>
      wire(
        c.enc.community.createPost({
          idempotencyKey: i.idempotencyKey,
          scopePath: i.scopePath,
          ...(i.kind ? { kind: i.kind } : {}),
          ...(i.body !== undefined ? { body: i.body } : {}),
          fileIds: await photos(c.enc, i.idempotencyKey, i.photos),
          ...(i.clipAssetRef || i.clip
            ? { clipAssetRef: i.clipAssetRef ?? (await clip(c.enc, i.idempotencyKey, i.clip)) }
            : {}),
          ...(i.taggedAthleteIds ? { taggedAthleteIds: [...i.taggedAthleteIds] } : {}),
          ...(i.noAthletesConfirmed !== undefined
            ? { noAthletesConfirmed: i.noAthletesConfirmed }
            : {}),
          ...(i.sharedPostId ? { sharedPostId: i.sharedPostId } : {}),
          ...(i.commentsOff !== undefined ? { commentsOff: i.commentsOff } : {}),
          ...(i.stickers?.length ? { stickers: i.stickers.map((s) => ({ ...s })) } : {}),
          ...(i.posterTitle !== undefined ? { posterTitle: i.posterTitle } : {}),
        }),
      ),
  },
  updatePost: {
    service: "community",
    endpoint: "PATCH /community/posts/:postId",
    impl: (c) => (i) =>
      wire(
        c.enc.community.updatePost(i.postId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.body !== undefined ? { body: i.body } : {}),
          ...(i.taggedAthleteIds ? { taggedAthleteIds: [...i.taggedAthleteIds] } : {}),
          ...(i.noAthletesConfirmed !== undefined
            ? { noAthletesConfirmed: i.noAthletesConfirmed }
            : {}),
          ...(i.commentsOff !== undefined ? { commentsOff: i.commentsOff } : {}),
          ...(i.posterTitle !== undefined ? { posterTitle: i.posterTitle } : {}),
        }),
      ),
  },
  deletePost: {
    service: "community",
    endpoint: "DELETE /community/posts/:postId",
    impl: (c) => (i) =>
      wire(c.enc.community.deletePost(i.postId, { idempotencyKey: i.idempotencyKey })),
  },
  viewStory: {
    service: "community",
    endpoint: "PUT /community/stories/:postId/view",
    impl: (c) => (i) => wire(c.enc.community.viewStory(i.postId)),
  },
  requestClipUpload: {
    service: "community",
    endpoint: "POST /community/clips",
    impl: (c) => (i) =>
      wire(c.enc.community.requestClipUpload({ idempotencyKey: i.idempotencyKey })),
  },
  communityComments: {
    service: "community",
    endpoint: "GET /community/comments/:targetType/:targetId",
    impl: (c) => async (q) =>
      wire((await c.enc.community.communityComments(q.targetType, q.targetId)).comments),
  },
  addComment: {
    service: "community",
    endpoint: "POST /community/comments",
    impl: (c) => (i) =>
      wire(
        c.enc.community.addComment({
          idempotencyKey: i.idempotencyKey,
          targetType: i.targetType,
          targetId: i.targetId,
          body: i.body,
          ...(i.parentCommentId ? { parentCommentId: i.parentCommentId } : {}),
        }),
      ),
  },
  deleteComment: {
    service: "community",
    endpoint: "DELETE /community/comments/:commentId",
    impl: (c) => (i) =>
      wire(c.enc.community.deleteComment(i.commentId, { idempotencyKey: i.idempotencyKey })),
  },
  setReaction: {
    service: "community",
    endpoint: "PUT /community/reactions",
    impl: (c) => (i) =>
      wire(
        c.enc.community.setReaction({
          idempotencyKey: i.idempotencyKey,
          targetType: i.targetType,
          targetId: i.targetId,
          emoji: i.emoji,
        }),
      ),
  },
  communityQuickReactions: {
    service: "community",
    endpoint: "GET /community/quick-reactions",
    impl: (c) => () => wire(c.enc.community.communityQuickReactions()),
  },
  updateCommunityQuickReactions: {
    service: "community",
    endpoint: "PUT /community/quick-reactions",
    impl: (c) => (i) =>
      wire(
        c.enc.community.updateCommunityQuickReactions({
          idempotencyKey: i.idempotencyKey,
          reactions: [...i.reactions],
        }),
      ),
  },
  communityCrestReaction: {
    service: "community",
    endpoint: "GET /community/crest-reaction",
    impl: (c) => () => wire(c.enc.community.communityCrestReaction()),
  },
  communityFollows: {
    service: "community",
    endpoint: "GET /community/follows",
    impl: (c) => async () => wire((await c.enc.community.communityFollows()).scopePaths),
  },
  setFollow: {
    service: "community",
    endpoint: "PUT /community/follows",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.community.setFollow({
            idempotencyKey: i.idempotencyKey,
            scopePath: i.scopePath,
            on: i.on,
          })
        ).scopePaths,
      ),
  },
  communityBlocks: {
    service: "community",
    endpoint: "GET /community/blocks",
    impl: (c) => async () => wire((await c.enc.community.communityBlocks()).blocked),
  },
  setBlock: {
    service: "community",
    endpoint: "PUT /community/blocks",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.community.setBlock({
            idempotencyKey: i.idempotencyKey,
            userId: i.userId,
            on: i.on,
          })
        ).blocked,
      ),
  },
  acceptCommunityRules: {
    service: "community",
    endpoint: "POST /community/rules/accept",
    impl: (c) => (i) =>
      wire(c.enc.community.acceptRules({ idempotencyKey: i.idempotencyKey, version: i.version })),
  },
  reportContent: {
    service: "community",
    endpoint: "POST /community/reports",
    impl: (c) => (i) =>
      wire(
        c.enc.community.reportContent({
          idempotencyKey: i.idempotencyKey,
          targetType: i.targetType,
          targetId: i.targetId,
          reason: i.reason,
          ...(i.note ? { note: i.note } : {}),
        }),
      ),
  },
  moderationQueue: {
    service: "community",
    endpoint: "GET /community/moderation",
    impl: (c) => () => wire(c.enc.community.moderationQueue()),
  },
  decideModeration: {
    service: "community",
    endpoint: "POST /community/moderation/decisions",
    impl: (c) => (i) =>
      wire(
        c.enc.community.decideModeration({
          idempotencyKey: i.idempotencyKey,
          targetType: i.targetType,
          targetId: i.targetId,
          action: i.action,
          ...(i.reason ? { reason: i.reason } : {}),
        }),
      ),
  },
  communityOversight: {
    service: "community",
    endpoint: "GET /community/oversight",
    impl: (c) => (q) =>
      wire(
        c.enc.community.communityOversight({
          ...(q?.cursor ? { cursor: q.cursor } : {}),
          ...(q?.state ? { state: q.state } : {}),
        }),
      ),
  },
  communityOversightPost: {
    service: "community",
    endpoint: "GET /community/oversight/:postId",
    impl: (c) => (id) => wire(c.enc.community.communityOversightPost(id)),
  },
  liveSessions: {
    service: "community",
    endpoint: "GET /community/live",
    impl: (c) => () => wire(c.enc.community.liveSessions()),
  },
  liveSession: {
    service: "community",
    endpoint: "GET /community/live/:liveId",
    impl: (c) => (id) => wire(c.enc.community.liveSession(id)),
  },
  livePreflight: {
    service: "community",
    endpoint: "POST /community/live/preflight",
    impl: (c) => (i) => wire(c.enc.community.livePreflight({ scopePath: i.scopePath })),
  },
  startLiveSession: {
    service: "community",
    endpoint: "POST /community/live",
    impl: (c) => (i) =>
      wire(
        c.enc.community.startLiveSession({
          idempotencyKey: i.idempotencyKey,
          scopePath: i.scopePath,
          title: i.title,
          ...(i.eventId ? { eventId: i.eventId } : {}),
          ...(i.cameraExcludesConfirmed !== undefined
            ? { cameraExcludesConfirmed: i.cameraExcludesConfirmed }
            : {}),
        }),
      ),
  },
  endLiveSession: {
    service: "community",
    endpoint: "POST /community/live/:liveId/end",
    impl: (c) => (i) =>
      wire(c.enc.community.endLiveSession(i.liveId, { idempotencyKey: i.idempotencyKey })),
  },
  communityExternalStatus: {
    service: "community",
    endpoint: "GET /community/external",
    impl: (c) => () => wire(c.enc.community.communityExternalStatus()),
  },
  communityExternalCheck: {
    service: "community",
    endpoint: "GET /community/posts/:postId/external",
    impl: (c) => (id) => wire(c.enc.community.communityExternalCheck(id)),
  },
  publishPostExternal: {
    service: "community",
    endpoint: "POST /community/posts/:postId/external",
    impl: (c) => (i) =>
      wire(
        c.enc.community.publishPostExternal(i.postId, {
          idempotencyKey: i.idempotencyKey,
          channelIds: [...i.channelIds],
          ...(i.mode ? { mode: i.mode } : {}),
          textConfirmed: i.textConfirmed,
          ...(i.resend ? { resend: true } : {}),
        }),
      ),
  },
  communityExternalPublications: {
    service: "community",
    endpoint: "GET /community/external/publications",
    impl: (c) => async () => wire((await c.enc.community.communityExternalPublications()).items),
  },
};
