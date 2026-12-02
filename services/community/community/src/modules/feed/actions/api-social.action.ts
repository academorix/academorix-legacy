import { randomUUID } from "node:crypto";

import {
  COMMUNITY_RULES_VERSION,
  communityCanComment,
  communityCommentState,
  communityRetention,
  isCrestReaction,
  isWithin,
  screenCommunityText,
  summarizeCommunityReactions,
  validateCommunityComment,
  validateCommunityReaction,
  type CommunityState,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { recordAudit } from "../../community/functions/audit-publish.function";
import { idemScope, idempotencyStore } from "../../community/services/cache.service";
import { requireCommunityCrestAdd } from "../services/crest-reaction";
import {
  inAudience,
  requireMember,
  resolveAudience,
  run,
  type Ctx,
  type Em,
} from "../../access/services/context.service";
import {
  BlockRow,
  CommentRow,
  FollowRow,
  ReactionRow,
  RulesRow,
  type Comment,
} from "../../../database/entities/entities";
import { announce } from "../../realtime/listeners/fanout.listener";
import type { CommunityEvent } from "../../realtime/functions/hub.function";
import { moderatorIds, sendNotices, type Notice } from "../services/notify.service";
import { onItemEvent } from "../../realtime/functions/signals.function";
import { countWrite } from "../services/rate.service";
import { memberTarget, parentOf } from "../services/targets.service";
import {
  commentsOf,
  commentViews,
  storedAuthorName,
  type AudienceWire,
  type CommentWire,
  type ReactionWire,
} from "../services/views.service";
import { gatedCaller } from "../../access/services/gate.service";
import { reviewOf, underReview } from "../../moderation/functions/review.function";
import { requireReady } from "./api-posts.action";

/*
 * Comments with one level of replies, emoji reactions, follows, blocks and the rules
 * acceptance. There is no private reply: every comment is visible to the item's audience (and
 * always to the guardians of a child the post features).
 */

// --- comments ---------------------------------------------------------------------------------------

/** Comments on a post or a live session, oldest first, replies nested one level. */
export const communityComments = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/community/comments/:targetType/:targetId",
  },
  async (req: { targetType: string; targetId: string }): Promise<{ comments: CommentWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      if (req.targetType !== "post" && req.targetType !== "live")
        throw APIError.invalidArgument("Unknown kind of item");
      return run(a, async (em, c) => {
        const t = await memberTarget(em, c, req.targetType, req.targetId);
        const open = t.post
          ? t.post.state === "published" && !t.post.commentsOff
          : t.live!.state === "live" && !t.live!.pausedAt;
        return {
          comments: await commentViews(
            em,
            c,
            { type: t.type as "post" | "live", uuid: t.uuid, scopePath: t.scopePath, open },
            await commentsOf(em, t.type as "post" | "live", t.uuid),
          ),
        };
      });
    }),
);

/** Comment on a post or a live session, or reply to a top-level comment (`parentCommentId`). */
export const addComment = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/community/comments" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    targetType: string;
    targetId: string;
    body: string;
    parentCommentId?: string;
  }): Promise<CommentWire> =>
    guard(async () => {
      const a = await gatedCaller();
      if (req.targetType !== "post" && req.targetType !== "live")
        throw APIError.invalidArgument("Unknown kind of item");
      const bad = validateCommunityComment(req.body);
      if (bad) throw APIError.invalidArgument(bad);
      const notices: Notice[] = [];
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "addComment", req.idempotencyKey),
        async () => {
          await countWrite("comment", a.tenantID, a.userID);
          return run(a, async (em, c) => {
            requireReady(c);
            const t = await memberTarget(em, c, req.targetType, req.targetId);
            let parent: Comment | null = null;
            if (req.parentCommentId) {
              fromPublicId("communityComment", req.parentCommentId);
              parent = await em.findOne(CommentRow, { id: req.parentCommentId as never });
              // A comment on another item is indistinguishable from one that doesn't exist.
              if (!parent || parent.targetType !== t.type || parent.targetId !== t.uuid)
                throw APIError.notFound("comment not found");
            }
            const why = communityCanComment({
              actor: c.actor,
              mayTakePart: c.participates,
              target: t.post
                ? { state: t.post.state as CommunityState, commentsOff: t.post.commentsOff }
                : {
                    state: t.live!.state === "live" && !t.live!.pausedAt ? "published" : "held",
                    commentsOff: false,
                  },
              parent: parent && {
                state: parent.state as CommunityState,
                parentCommentId: (parent.parentCommentId as string | null) ?? null,
              },
              blockedByAuthor: c.blockedBy.has(t.authorUserId),
              settings: c.settings,
            });
            if (why) throw APIError.permissionDenied(why);
            if (t.post?.kind === "story")
              throw APIError.permissionDenied("Stories have no comments");
            const verdict = screenCommunityText(req.body, c.settings.blockedWords, {
              // M6: contact details in a comment are held for a moderator, whoever writes them.
              contactDetails: true,
            });
            const st = communityCommentState({
              actor: c.actor,
              textFlagged: verdict.flagged,
              settings: c.settings,
            });
            const m = em.create(CommentRow, {
              id: newPublicId("communityComment") as never,
              tenantId: a.tenantID as never,
              targetType: t.type,
              targetId: t.uuid,
              parentCommentId: (parent?.id ?? null) as never,
              state: st.state,
              holdReason: st.holdReason,
              authorUserId: a.userID as never,
              authorKind: c.actor.kind,
              authorName: await storedAuthorName(c),
              authorMinor: c.actor.minor,
              body: req.body.trim(),
              involvesMinor: c.actor.minor || t.involvesMinor,
              createdAt: new Date(),
              removedAt: null,
              removedBy: null,
              removedReason: null,
              retainUntil: null,
            });
            await recordAudit(a, a.tenantID, {
              action: "community_comment.created",
              scopePath: t.scopePath,
              target: {
                type: "community_comment",
                id: m.id,
                label: null,
                parent: { type: `community_${t.type}`, id: t.id },
              },
              changes: [
                { field: "state", after: m.state, class: "internal" },
                { field: "reply", after: !!parent, class: "internal" },
                { field: "length", after: m.body.length, class: "internal" },
                { field: "filterHits", after: verdict.hits, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            // A comment waiting for a moderator is not announced; its author's own client refetches.
            if (m.state === "published") events.push(onItemEvent("comment", t, a.userID));
            if (m.state === "published") {
              const to = parent ? (parent.authorUserId as string) : t.post ? t.authorUserId : null;
              // Never to someone who blocked the commenter, and never to oneself.
              if (to && to !== a.userID && !c.blockedBy.has(to) && t.post)
                notices.push({
                  kind: parent ? "reply_to_comment" : "comment_on_post",
                  recipientUserIds: [to],
                  dedupe: m.id,
                  data: { postId: t.post.id, commentId: m.id },
                });
            } else
              notices.push({
                kind: "moderation_needed",
                recipientUserIds: await moderatorIds(a.userID, t.scopePath),
                dedupe: m.id,
                data: { targetType: "comment", targetId: m.id },
              });
            const all = await commentViews(
              em,
              c,
              { type: t.type as "post" | "live", uuid: t.uuid, scopePath: t.scopePath, open: true },
              parent ? [parent, m] : [m],
            );
            const top = all[0];
            if (!top) throw APIError.internal("comment view missing");
            // A reply answers with its thread's top comment carrying only the new reply.
            return top;
          });
        },
      );
      await sendNotices(notices);
      await announce(a.tenantID, events);
      return out;
    }),
);

export async function removeComment(em: Em, m: Comment, by: string, reason: string | null) {
  const at = new Date();
  const review = await reviewOf(em, "comment", fromPublicId("communityComment", m.id));
  const open = underReview(review, m.holdReason ?? null) ? 1 : 0;
  m.state = "removed";
  m.removedAt = at;
  m.removedBy = by as never;
  m.removedReason = reason;
  m.retainUntil = communityRetention({
    removedAt: at,
    involvesMinor: m.involvesMinor,
    hasOpenReport: open > 0,
  }).retainUntil;
}

/** The author deletes their comment; its record is kept for the retention period. */
export const deleteComment = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/community/comments/:commentId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    commentId: string;
  }): Promise<{ removed: true }> =>
    guard(async () => {
      const a = await gatedCaller();
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "deleteComment", req.idempotencyKey),
        async () =>
          run(a, async (em, c) => {
            fromPublicId("communityComment", req.commentId);
            const m = await em.findOne(CommentRow, { id: req.commentId as never });
            if (!m || m.authorUserId !== a.userID || m.state === "removed")
              throw APIError.notFound("comment not found");
            const t = await parentOf(em, c, m);
            const review = await reviewOf(em, "comment", fromPublicId("communityComment", m.id));
            if (underReview(review, m.holdReason ?? null))
              throw APIError.failedPrecondition(
                "This is being reviewed, so it can't be deleted now. A moderator or the safeguarding lead will decide.",
              );
            await removeComment(em, m, a.userID, null);
            await recordAudit(a, a.tenantID, {
              action: "community_comment.deleted",
              scopePath: t.scopePath,
              target: { type: "community_comment", id: m.id, label: null },
              changes: [{ field: "by", after: "author", class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            if (m.state === "removed") events.push(onItemEvent("comment", t, a.userID));
            return { removed: true as const };
          }),
      );
      await announce(a.tenantID, events);
      return out;
    }),
);

// --- reactions ----------------------------------------------------------------------------------------

/**
 * React to a post, a comment or a live session with one emoji; a second reaction replaces the
 * first; `emoji: null` removes it. `emoji: ":crest:"` reacts with the academy's crest (ACA-1840):
 * only while `comms.crestReaction` is on and the academy has a crest (`crest-reaction.ts`).
 */
export const setReaction = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/community/reactions" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    targetType: string;
    targetId: string;
    emoji: string | null;
  }): Promise<{ reactions: ReactionWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      if (req.emoji !== null) {
        if (isCrestReaction(req.emoji)) await requireCommunityCrestAdd(a.tenantID);
        else {
          const bad = validateCommunityReaction(req.emoji);
          if (bad) throw APIError.invalidArgument(bad);
        }
      }
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "setReaction", req.idempotencyKey),
        async () => {
          await countWrite("reaction", a.tenantID, a.userID);
          return run(a, async (em, c) => {
            // Adding or changing a reaction waits while the academy has no moderation contact or
            // safeguarding lead, like a comment; taking your own reaction back always works.
            if (req.emoji !== null) requireReady(c);
            const t = await memberTarget(em, c, req.targetType, req.targetId);
            if (!c.participates)
              throw APIError.permissionDenied("Your role can't react in the community");
            if (t.state !== "published") throw APIError.failedPrecondition("This item isn't open");
            if (t.live && t.live.state !== "live")
              throw APIError.failedPrecondition("This live stream has ended");
            if (t.live?.pausedAt)
              throw APIError.failedPrecondition("This live stream is paused for review");
            const key = { targetType: t.type, targetId: t.uuid, userId: a.userID as never };
            const cur = await em.findOne(ReactionRow, key);
            if (req.emoji === null) {
              if (cur) em.remove(cur);
            } else if (cur) {
              cur.emoji = req.emoji.trim();
              cur.at = new Date();
            } else
              em.create(ReactionRow, {
                ...key,
                tenantId: a.tenantID as never,
                emoji: req.emoji.trim(),
                at: new Date(),
              });
            await em.flush();
            events.push(onItemEvent("reaction", t, a.userID));
            const rows = await em.find(ReactionRow, { targetType: t.type, targetId: t.uuid });
            return {
              reactions: summarizeCommunityReactions(
                rows.map((r) => ({ userId: r.userId as string, emoji: r.emoji })),
                a.userID,
              ),
            };
          });
        },
      );
      await announce(a.tenantID, events);
      return out;
    }),
);

// --- follows -------------------------------------------------------------------------------------------

export interface FollowWire {
  audience: AudienceWire;
  followedAt: string;
}

async function followList(em: Em, c: Ctx): Promise<{ scopePaths: string[] }> {
  const rows = await em.find(
    FollowRow,
    { userId: c.a.userID as never },
    { orderBy: { at: "asc" } },
  );
  return { scopePaths: rows.map((r) => r.scopePath) };
}

/** The nodes the caller follows: their posts, stories and live sessions notify the caller. */
export const communityFollows = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/follows" },
  async (): Promise<{ scopePaths: string[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, (em, c) => followList(em, c));
    }),
);

/** Follow or unfollow a team, a branch or the academy the caller can see. */
export const setFollow = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/community/follows" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    scopePath: string;
    on: boolean;
  }): Promise<{ scopePaths: string[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      return idempotent(
        idempotencyStore,
        idemScope(a, "setFollow", req.idempotencyKey),
        async () => {
          const audience = await resolveAudience(req.scopePath);
          return run(a, async (em, c) => {
            const reach =
              c.viewer.staffPaths.some(
                (g) => isWithin(audience.scopePath, g) || isWithin(g, audience.scopePath),
              ) || c.viewer.familyPaths.some((p) => isWithin(p, audience.scopePath));
            // A node outside the caller's reach is indistinguishable from one that doesn't exist;
            // inside it, the caller must be in its audience (ACA-2649).
            if (!reach || !inAudience(c, audience.scopePath))
              throw APIError.notFound("scope not found");
            const cur = await em.findOne(FollowRow, {
              userId: a.userID as never,
              scopePath: audience.scopePath,
            });
            if (req.on && !cur)
              em.create(FollowRow, {
                id: randomUUID(),
                tenantId: a.tenantID as never,
                userId: a.userID as never,
                scopePath: audience.scopePath,
                at: new Date(),
              });
            if (!req.on && cur) em.remove(cur);
            await em.flush();
            return followList(em, c);
          });
        },
      );
    }),
);

// --- blocks ---------------------------------------------------------------------------------------------

export interface BlockedWire {
  userId: string;
  at: string;
  /**
   * The name the member last posted or commented under in this academy, as it was shown then (an
   * under-18 is first name and last initial); null when they never posted or commented here.
   * The caller's own list only (ACA-881).
   */
  name: string | null;
  /** What they posted or commented as then: staff, guardian or athlete; null with no name. */
  kind: string | null;
}

/** A member's id as the entities type it (parsed, so a malformed id fails here). */
const userRef = (id: string) => toPublicId("user", fromPublicId("user", id));

/**
 * The name each member last posted or commented under in this academy: the name every member
 * of the audience already saw beside that item, never a lookup in another service.
 */
async function shownNames(
  em: Em,
  userIds: readonly string[],
): Promise<Map<string, { name: string; kind: string }>> {
  if (userIds.length === 0) return new Map();
  const uuids = `{${userIds.map((id) => fromPublicId("user", id)).join(",")}}`;
  const rows = await em.execute<{ author: string; name: string; kind: string }[]>(
    `SELECT DISTINCT ON (author_user_id) author_user_id::text AS author, author_name AS name,
            author_kind AS kind
       FROM (SELECT author_user_id, author_name, author_kind, created_at FROM posts
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND author_user_id = ANY(?::uuid[])
             UNION ALL
             SELECT author_user_id, author_name, author_kind, created_at FROM comments
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND author_user_id = ANY(?::uuid[])) shown
      ORDER BY author_user_id, created_at DESC`,
    [uuids, uuids],
  );
  return new Map(rows.map((r) => [toPublicId("user", r.author), { name: r.name, kind: r.kind }]));
}

async function blockList(em: Em, c: Ctx): Promise<{ blocked: BlockedWire[] }> {
  const rows = await em.find(BlockRow, { userId: userRef(c.a.userID) }, { orderBy: { at: "asc" } });
  const names = await shownNames(
    em,
    rows.map((r) => r.blockedUserId),
  );
  return {
    blocked: rows.map((r) => ({
      userId: r.blockedUserId,
      at: r.at.toISOString(),
      name: names.get(r.blockedUserId)?.name ?? null,
      kind: names.get(r.blockedUserId)?.kind ?? null,
    })),
  };
}

/** The members the caller blocked, each with the name they were last shown under here. */
export const communityBlocks = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/blocks" },
  async (): Promise<{ blocked: BlockedWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, (em, c) => blockList(em, c));
    }),
);

/**
 * Block or unblock a member: their posts and comments disappear from the caller's lists and
 * live sessions, and they can no longer comment on the caller's posts. Moderation is unaffected.
 */
export const setBlock = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/community/blocks" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    userId: string;
    on: boolean;
  }): Promise<{ blocked: BlockedWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      fromPublicId("user", req.userId);
      if (req.userId === a.userID) throw APIError.invalidArgument("You can't block yourself");
      return idempotent(idempotencyStore, idemScope(a, "setBlock", req.idempotencyKey), async () =>
        run(a, async (em, c) => {
          // A block is the caller's own record: it sits on their own node.
          requireMember(c);
          const cur = await em.findOne(BlockRow, {
            userId: a.userID as never,
            blockedUserId: req.userId as never,
          });
          if (req.on && !cur)
            em.create(BlockRow, {
              id: randomUUID(),
              tenantId: a.tenantID as never,
              userId: a.userID as never,
              blockedUserId: req.userId as never,
              at: new Date(),
            });
          if (!req.on && cur) em.remove(cur);
          await recordAudit(a, a.tenantID, {
            action: req.on ? "community_member.blocked" : "community_member.unblocked",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "user", id: req.userId, label: null },
            idempotencyKey: req.idempotencyKey,
          });
          await em.flush();
          return blockList(em, c);
        }),
      );
    }),
);

// --- rules -----------------------------------------------------------------------------------------------

/** Accept the community rules (once per version) before the first post or comment. */
export const acceptRules = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/community/rules/accept" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    version: number;
  }): Promise<{ rulesAccepted: true; version: number }> =>
    guard(async () => {
      const a = await gatedCaller();
      if (req.version !== COMMUNITY_RULES_VERSION)
        throw APIError.failedPrecondition("The community rules changed. Read them again.");
      return idempotent(
        idempotencyStore,
        idemScope(a, "acceptRules", req.idempotencyKey),
        async () =>
          run(a, async (em, c) => {
            // The acceptance is the caller's own record: it sits on their own node.
            requireMember(c);
            const cur = await em.findOne(RulesRow, { userId: a.userID as never });
            if (cur) {
              cur.version = req.version;
              cur.at = new Date();
            } else
              em.create(RulesRow, {
                id: randomUUID(),
                tenantId: a.tenantID as never,
                userId: a.userID as never,
                version: req.version,
                at: new Date(),
              });
            await recordAudit(a, a.tenantID, {
              action: "community_rules.accepted",
              scopePath: a.grantedPaths[0] ?? "",
              target: { type: "community_rules", id: a.userID, label: `v${req.version}` },
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            return { rulesAccepted: true as const, version: req.version };
          }),
      );
    }),
);
