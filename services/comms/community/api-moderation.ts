import {
  communityConsentHolds,
  communityDecisionRefusal,
  communityRetention,
  communityReportOutcome,
  validateCommunityReport,
  validateModeration,
  type CommunityModerationAction,
  type CommunityReportReason,
  type CommunityState,
} from "@academorix/domain";
import { decodeCursor, encodeCursor, fromPublicId, newPublicId } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { safety } from "~encore/clients";

import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { removeComment } from "./api-social";
import { removePost } from "./api-posts";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { canModerate, run, tagFacts, type Ctx, type Em, consentFor } from "./context";
import {
  CommentRow,
  LiveRow,
  ModerationRow,
  PostVersionRow,
  PostRow,
  ReportRow,
  type Comment,
  type Live,
  type Post,
  type Report,
} from "./entities";
import { announce } from "./fanout";
import type { CommunityEvent } from "./hub";
import { moderatorIds, overseerIds, sendNotices, type Notice } from "./notify";
import { liveEvent, onItemEvent, postEvent } from "./signals";
import { countWrite } from "./rate";
import { memberTarget } from "./targets";
import {
  audienceOf,
  commentsOf,
  commentViews,
  postViews,
  type AudienceWire,
  type AuthorWire,
  type CommentWire,
  type PostWire,
} from "./views";
import { videoProvider } from "./video/registry";
import { gatedCaller } from "./gate";

/*
 * Report, the moderation queue, moderator decisions and the DSL's oversight. A report hides the
 * item from the reporter at once; a child-safety report holds it for everyone and reaches the
 * safeguarding lead; every decision is audited with ids and the reason, never the content.
 */

/** Is this item a child-safety matter: held for it, an open child-safety report, or escalated? */
async function childSafetyItem(
  em: Em,
  targetType: string,
  uuid: string,
  holdReason: string | null,
): Promise<boolean> {
  if (holdReason === "child_safety") return true;
  const [reports, escalations] = await Promise.all([
    em.count(ReportRow, { targetType, targetId: uuid, state: "open", reason: "child_safety" }),
    em.count(ModerationRow, { targetType, targetId: uuid, action: "escalate" }),
  ]);
  return reports + escalations > 0;
}

/** The safeguarding lead rota's notice (mandatory, urgent; fixed wording, ids only). */
const safetyReview = (
  recipientUserIds: string[],
  targetType: string,
  targetId: string,
  why: "reported" | "escalated",
): Notice => ({
  kind: "safety_review",
  recipientUserIds,
  dedupe: `${targetId}:${why}`,
  data: { targetType, targetId },
});

// --- report -----------------------------------------------------------------------------------------

/** First tagged athlete the reporter is related to, else the first tagged: who a concern is about. */
function concernAthlete(c: Ctx, tagged: readonly string[]): string | null {
  const own = [...c.viewer.childIds, ...(c.viewer.selfAthleteId ? [c.viewer.selfAthleteId] : [])];
  return tagged.find((t) => own.includes(t)) ?? tagged[0] ?? null;
}

/** Hand a child-safety report to the safeguarding service (its rules, DSL routing, audit). */
async function raiseConcern(
  key: string,
  athleteId: string | null,
  summary: string,
): Promise<string | null> {
  if (!athleteId) return null;
  try {
    const r = await safety.raiseConcern({
      idempotencyKey: `community:${key}`.slice(0, 128),
      athleteId,
      category: "online",
      severity: "high",
      summary,
    });
    return r.reference;
  } catch (e) {
    // The item is held and in the queue either way; the hand-off is retried by a moderator's
    // "escalate". Never fail the report because the concern couldn't be raised.
    warn("community: safeguarding hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

export const reportContent = api(
  { expose: true, auth: true, method: "POST", path: "/community/reports" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** `post` (a post or story), `comment` or `live`. */
    targetType: string;
    targetId: string;
    /** inappropriate | child_safety | bullying | spam | other */
    reason: string;
    note?: string;
  }): Promise<{ reported: true; held: boolean; message: string }> =>
    guard(async () => {
      const a = await gatedCaller();
      const note = (req.note ?? "").trim();
      const bad = validateCommunityReport({ reason: req.reason, note });
      if (bad) throw APIError.invalidArgument(bad);
      const reason = req.reason as CommunityReportReason;
      const notices: Notice[] = [];
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "reportContent", key: req.idempotencyKey },
        async () => {
          await countWrite("report", a.tenantID, a.userID);
          return run(a, async (em, c) => {
            const t = await memberTarget(em, c, req.targetType, req.targetId);
            if (t.authorUserId === a.userID)
              throw APIError.failedPrecondition("You can't report your own item");
            const existing = await em.findOne(ReportRow, {
              targetType: t.type,
              targetId: t.uuid,
              reporterUserId: a.userID as never,
            });
            const row =
              existing ??
              em.create(ReportRow, {
                id: newPublicId("communityReport") as never,
                tenantId: a.tenantID as never,
                targetType: t.type,
                targetId: t.uuid,
                reporterUserId: a.userID as never,
                reason,
                note,
                concernRef: null,
                state: "open",
                createdAt: new Date(),
                resolvedAt: null,
                resolvedBy: null,
              });
            if (existing) {
              existing.reason = reason;
              existing.note = note;
              existing.state = "open";
              existing.resolvedAt = null;
              existing.resolvedBy = null;
            }
            await em.flush();
            const open = await em.count(ReportRow, {
              targetType: t.type,
              targetId: t.uuid,
              state: "open",
            });
            const outcome = communityReportOutcome({
              reason,
              openReports: open,
              threshold: c.settings.reportThreshold,
            });
            let held = false;
            let pausedLive: Live | null = null;
            if (outcome.hold) {
              const item = t.comment ?? t.post;
              if (item && item.state === "published") {
                item.state = "held";
                item.holdReason = outcome.holdReason;
                held = true;
              }
              // Owner decision CD-18: a child-safety report pauses a live stream for viewers at
              // once; only the safeguarding lead resumes or ends it. Any other report leaves the
              // stream running and lands in the queue.
              if (
                t.type === "live" &&
                t.live &&
                reason === "child_safety" &&
                t.live.state === "live" &&
                !t.live.pausedAt
              ) {
                t.live.pausedAt = new Date();
                held = true;
                pausedLive = t.live;
              }
            }
            if (outcome.escalate && !row.concernRef)
              row.concernRef = await raiseConcern(
                req.idempotencyKey,
                concernAthlete(c, t.taggedAthleteIds),
                `Reported in the academy community as a child-safety concern (${t.type} ${t.id}). Open the community moderation queue to see it.`,
              );
            await recordAudit(a, a.tenantID, {
              action: "community_content.reported",
              scopePath: t.scopePath,
              target: { type: `community_${t.type}`, id: t.id, label: null },
              changes: [
                { field: "reason", after: reason, class: "internal" },
                { field: "held", after: held, class: "internal" },
                { field: "concernRef", after: row.concernRef, class: "special" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            if (pausedLive) events.push(liveEvent(pausedLive, a.userID));
            else if (held)
              events.push(
                t.comment ? onItemEvent("comment", t, a.userID) : postEvent(t.post!, a.userID),
              );
            if (outcome.hold)
              notices.push({
                kind: "moderation_needed",
                recipientUserIds: await moderatorIds(a.userID),
                dedupe: `${t.id}:${reason}`,
                data: { targetType: t.type, targetId: t.id },
              });
            // Finding 3: every child-safety report reaches the safeguarding lead rota, whether or
            // not a safeguarding case could be opened (no tagged child, a comment, a live stream).
            if (reason === "child_safety")
              notices.push(safetyReview(await overseerIds(a.userID), t.type, t.id, "reported"));
            return {
              reported: true as const,
              held,
              message:
                reason === "child_safety"
                  ? "Thank you. It has been taken down while the academy's safeguarding lead looks at it."
                  : "Thank you. You won't see it again, and a moderator will look at it.",
            };
          });
        },
      );
      await sendNotices(notices);
      await announce(a.tenantID, events);
      return out;
    }),
);

// --- the queue ----------------------------------------------------------------------------------------

export interface ModerationItemWire {
  targetType: string;
  targetId: string;
  state: string;
  holdReason: string | null;
  audience: AudienceWire;
  author: AuthorWire;
  /** The text under review (a moderator's and the DSL's eyes only). */
  body: string;
  createdAt: string;
  /** Open reports per reason; reporters are never named here. */
  reports: { reason: string; count: number; notes: string[] }[];
  reportCount: number;
  /** A child-safety report or a moderator escalated it to the safeguarding lead. */
  escalated: boolean;
  /** Posts and stories: the post as the moderator sees it. */
  post: PostWire | null;
  /** Comments: the post or live session they sit on. */
  parent: { targetType: string; targetId: string } | null;
}

const reportsOf = (rows: readonly Report[], type: string, uuid: string) => {
  const mine = rows.filter((r) => r.targetType === type && r.targetId === uuid);
  const by = new Map<string, { reason: string; count: number; notes: string[] }>();
  for (const r of mine) {
    const cur = by.get(r.reason) ?? { reason: r.reason, count: 0, notes: [] };
    cur.count++;
    if (r.note) cur.notes.push(r.note);
    by.set(r.reason, cur);
  }
  return { list: [...by.values()], count: mine.length, safety: by.has("child_safety") };
};

/** Whether the caller may review an item on this node: a moderator there, or the DSL anywhere. */
const reviews = (c: Ctx, scopePath: string) => c.canOversee || canModerate(c.a, scopePath);

async function queueItems(em: Em, c: Ctx): Promise<ModerationItemWire[]> {
  const open = await em.find(ReportRow, { state: "open" }, { limit: 2000 });
  const idsOf = (type: string) => [
    ...new Set(open.filter((r) => r.targetType === type).map((r) => r.targetId)),
  ];
  const [posts, comments, lives, escalations] = await Promise.all([
    em.find(
      PostRow,
      {
        $or: [
          { state: "held" },
          { id: { $in: idsOf("post") as never[] }, state: { $ne: "removed" } },
        ],
      },
      { orderBy: { createdAt: "desc" }, limit: 300 },
    ),
    em.find(
      CommentRow,
      {
        $or: [
          { state: "held" },
          { id: { $in: idsOf("comment") as never[] }, state: { $ne: "removed" } },
        ],
      },
      { orderBy: { createdAt: "desc" }, limit: 300 },
    ),
    idsOf("live").length
      ? em.find(LiveRow, { id: { $in: idsOf("live") as never[] }, state: { $ne: "removed" } })
      : Promise.resolve([] as Live[]),
    em.find(ModerationRow, { action: "escalate" }, { limit: 2000 }),
  ]);
  const escalated = new Set(escalations.map((e) => `${e.targetType}:${e.targetId}`));
  const myPosts = posts.filter((p) => reviews(c, p.scopePath));
  const views = new Map(
    (await postViews(em, c, myPosts, { mode: "review" })).map((v) => [v.id, v]),
  );
  // A comment is reviewed by whoever reviews the item it sits on.
  const parentPosts = new Map<string, Post>();
  const parentLives = new Map<string, Live>();
  const postTargets = [
    ...new Set(comments.filter((m) => m.targetType === "post").map((m) => m.targetId)),
  ];
  const liveTargets = [
    ...new Set(comments.filter((m) => m.targetType === "live").map((m) => m.targetId)),
  ];
  if (postTargets.length)
    for (const p of await em.find(PostRow, { id: { $in: postTargets as never[] } }))
      parentPosts.set(fromPublicId("communityPost", p.id), p);
  if (liveTargets.length)
    for (const l of await em.find(LiveRow, { id: { $in: liveTargets as never[] } }))
      parentLives.set(fromPublicId("communityLive", l.id), l);

  const out: ModerationItemWire[] = [];
  for (const p of myPosts) {
    const uuid = fromPublicId("communityPost", p.id);
    const r = reportsOf(open, "post", uuid);
    out.push({
      targetType: "post",
      targetId: p.id,
      state: p.state,
      holdReason: p.holdReason ?? null,
      audience: audienceOf(p),
      author: { userId: p.authorUserId, name: p.authorName, kind: p.authorKind },
      body: p.body,
      createdAt: p.createdAt.toISOString(),
      reports: r.list,
      reportCount: r.count,
      escalated: r.safety || escalated.has(`post:${uuid}`),
      post: views.get(p.id) ?? null,
      parent: null,
    });
  }
  for (const m of comments) {
    const on = m.targetType === "post" ? parentPosts.get(m.targetId) : parentLives.get(m.targetId);
    if (!on || !reviews(c, on.scopePath)) continue;
    const uuid = fromPublicId("communityComment", m.id);
    const r = reportsOf(open, "comment", uuid);
    out.push({
      targetType: "comment",
      targetId: m.id,
      state: m.state,
      holdReason: m.holdReason ?? null,
      audience: audienceOf(on),
      author: { userId: m.authorUserId, name: m.authorName, kind: m.authorKind },
      body: m.body,
      createdAt: m.createdAt.toISOString(),
      reports: r.list,
      reportCount: r.count,
      escalated: r.safety || escalated.has(`comment:${uuid}`),
      post: null,
      parent: { targetType: m.targetType, targetId: on.id },
    });
  }
  for (const l of lives.filter((x) => reviews(c, x.scopePath))) {
    const uuid = fromPublicId("communityLive", l.id);
    const r = reportsOf(open, "live", uuid);
    out.push({
      targetType: "live",
      targetId: l.id,
      // A stream paused for review reads as held: "approve" resumes it (the lead only).
      state: l.pausedAt ? "held" : l.state,
      holdReason: l.pausedAt ? "child_safety" : null,
      audience: audienceOf(l),
      author: { userId: l.startedBy, name: l.startedByName, kind: "staff" },
      body: l.title,
      createdAt: l.createdAt.toISOString(),
      reports: r.list,
      reportCount: r.count,
      escalated: r.safety || escalated.has(`live:${uuid}`),
      post: null,
      parent: null,
    });
  }
  // Child-safety first, then the most reported, then the newest.
  return out.sort(
    (x, y) =>
      Number(y.escalated) - Number(x.escalated) ||
      y.reportCount - x.reportCount ||
      y.createdAt.localeCompare(x.createdAt),
  );
}

/** Held items and items with open reports, on the nodes the caller moderates. */
export const moderationQueue = api(
  { expose: true, auth: true, method: "GET", path: "/community/moderation" },
  async (): Promise<{ items: ModerationItemWire[]; contact: string }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        if (!c.canOversee && !c.viewer.staffPaths.some((g) => canModerate(a, g)))
          throw APIError.permissionDenied("missing permission community.moderate");
        const items = await queueItems(em, c);
        if (c.canOversee && items.length)
          await recordAudit(a, a.tenantID, {
            action: "record.viewed",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "community_moderation_queue", id: a.tenantID, label: null },
            changes: [{ field: "items", after: items.length, class: "internal" }],
            reason: "Safeguarding oversight",
          });
        return { items, contact: c.settings.moderationContact };
      });
    }),
);

// --- decisions ----------------------------------------------------------------------------------------

async function resolveReports(em: Em, type: string, uuid: string, by: string, post?: Post | null) {
  const open = await em.find(ReportRow, { targetType: type, targetId: uuid, state: "open" });
  for (const r of open) {
    r.state = "resolved";
    r.resolvedAt = new Date();
    r.resolvedBy = by as never;
  }
  // The review is closed (finding 8, CD-13): a removed post's media no longer waits with the
  // record — it goes 30 days after the removal.
  if (post && post.state === "removed" && post.removedAt && !post.mediaPurgedAt)
    post.mediaPurgeAt = communityRetention({
      removedAt: post.removedAt,
      involvesMinor: post.involvesMinor,
      hasOpenReport: false,
    }).mediaPurgeAt;
}

export const decideModeration = api(
  { expose: true, auth: true, method: "POST", path: "/community/moderation/decisions" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    targetType: string;
    targetId: string;
    /** approve | remove | restore | escalate */
    action: string;
    reason?: string;
  }): Promise<{ state: string }> =>
    guard(async () => {
      const a = await gatedCaller();
      const reason = (req.reason ?? "").trim();
      const notices: Notice[] = [];
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "decideModeration", key: req.idempotencyKey },
        async () =>
          run(a, async (em, c) => {
            let post: Post | null = null;
            let comment: Comment | null = null;
            let live: Live | null = null;
            let scopePath: string;
            let uuid: string;
            let parentOfComment: Post | Live | null = null;
            if (req.targetType === "post") {
              uuid = fromPublicId("communityPost", req.targetId);
              post = await em.findOne(PostRow, { id: req.targetId as never });
              scopePath = post?.scopePath ?? "";
            } else if (req.targetType === "comment") {
              uuid = fromPublicId("communityComment", req.targetId);
              comment = await em.findOne(CommentRow, { id: req.targetId as never });
              const on = comment
                ? comment.targetType === "post"
                  ? await em.findOne(PostRow, { id: comment.targetId as never })
                  : await em.findOne(LiveRow, { id: comment.targetId as never })
                : null;
              scopePath = on?.scopePath ?? "";
              if (!on) comment = null;
              parentOfComment = on;
            } else if (req.targetType === "live") {
              uuid = fromPublicId("communityLive", req.targetId);
              live = await em.findOne(LiveRow, { id: req.targetId as never });
              scopePath = live?.scopePath ?? "";
            } else throw APIError.invalidArgument("Unknown kind of item");
            const item = post ?? comment;
            // An item on a node the caller neither moderates nor oversees is indistinguishable
            // from none.
            if (!item && !live) throw APIError.notFound("not found");
            const moderates = canModerate(a, scopePath);
            if (!moderates && !c.canOversee) throw APIError.notFound("not found");
            // A paused stream is "held": approving it resumes it.
            const state: CommunityState = item
              ? (item.state as CommunityState)
              : live!.state === "removed"
                ? "removed"
                : live!.pausedAt
                  ? "held"
                  : "published";
            const bad = validateModeration({ action: req.action, reason, state });
            if (bad) throw APIError.invalidArgument(bad);
            const action = req.action as CommunityModerationAction;
            // Finding 3: who may clear what. Never the author; a child-safety item only by the DSL.
            const authorUserId = (item ? item.authorUserId : (live?.startedBy ?? "")) as string;
            const refusal = communityDecisionRefusal({
              action,
              actorUserId: a.userID,
              canModerate: moderates,
              canOversee: c.canOversee,
              item: {
                authorUserId,
                childSafety: await childSafetyItem(
                  em,
                  req.targetType,
                  uuid,
                  item?.holdReason ?? (live?.pausedAt ? "child_safety" : null),
                ),
                deletedByAuthor:
                  !!item && item.state === "removed" && item.removedBy === item.authorUserId,
              },
            });
            if (refusal === "not_found") throw APIError.notFound("not found");
            if (refusal) throw APIError.permissionDenied(refusal);
            if (live && (action === "restore" || (action === "approve" && !live.pausedAt)))
              throw APIError.invalidArgument("A live stream can be removed or escalated");
            // A paused stream is the safeguarding lead's: nobody else resumes, ends or removes it.
            if (live?.pausedAt && !c.canOversee)
              throw APIError.permissionDenied(
                "This stream is paused for review. Only the safeguarding lead can resume or end it.",
              );
            if (action === "approve" && live) {
              live.pausedAt = null;
              await resolveReports(em, req.targetType, uuid, a.userID);
            }

            if ((action === "approve" || action === "restore") && post) {
              // Photo consent may have changed while it waited: a moderator never overrides it.
              const tags = await tagFacts(em, post.taggedAthleteIds);
              if (!communityConsentHolds(post.taggedAthleteIds, consentFor(tags, post.media)))
                throw APIError.failedPrecondition(
                  "A tagged athlete has no photo consent. The author must remove them from the post first.",
                );
            }
            if (action === "approve" && item) {
              item.state = "published";
              item.holdReason = null;
              if (post) {
                post.publishedAt = post.publishedAt ?? new Date();
                // No longer waiting for anything: the consent-hold media window is off, and an
                // expired story kept for review goes with the next purge.
                post.mediaPurgeAt = null;
                if (post.kind === "story" && post.expiresAt && post.expiresAt <= new Date())
                  post.retainUntil = null;
              }
              await resolveReports(em, req.targetType, uuid, a.userID, post);
              if (post)
                notices.push({
                  kind: "post_approved",
                  recipientUserIds: [post.authorUserId as string],
                  dedupe: `${post.id}:approved`,
                  data: { postId: post.id },
                });
            }
            if (action === "remove") {
              if (post) await removePost(em, post, a.userID, reason);
              if (comment) await removeComment(em, comment, a.userID, reason);
              if (live) {
                // The stream is cut and every recording of it deleted at the provider.
                if (live.streamRef) {
                  if (live.state === "live") await videoProvider()?.endStream(live.streamRef);
                  await videoProvider()?.deleteStream(live.streamRef);
                } else if (live.replayAssetRef)
                  await videoProvider()?.deleteAsset(live.replayAssetRef);
                live.state = "removed";
                live.endedAt = live.endedAt ?? new Date();
                live.replayAssetRef = null;
                live.replayUntil = null;
              }
              await resolveReports(em, req.targetType, uuid, a.userID, post);
              if (post)
                notices.push({
                  kind: "post_removed",
                  recipientUserIds: [post.authorUserId as string],
                  dedupe: `${post.id}:removed`,
                  data: { postId: post.id },
                });
            }
            if (action === "restore" && item) {
              item.state = "published";
              item.holdReason = null;
              item.removedAt = null;
              item.removedBy = null;
              item.removedReason = null;
              item.retainUntil = null;
              if (post) post.mediaPurgeAt = null;
            }
            let concernRef: string | null = null;
            if (action === "escalate") {
              if (item && item.state === "published") {
                item.state = "held";
                item.holdReason = "child_safety";
              }
              notices.push(
                safetyReview(
                  await overseerIds(a.userID),
                  req.targetType,
                  req.targetId,
                  "escalated",
                ),
              );
              const tagged = post?.taggedAthleteIds ?? [];
              concernRef = await raiseConcern(
                req.idempotencyKey,
                concernAthlete(c, tagged),
                `A community moderator escalated a ${req.targetType} (${req.targetId}): ${reason}`,
              );
            }
            em.create(ModerationRow, {
              id: newPublicId("communityModeration") as never,
              tenantId: a.tenantID as never,
              targetType: req.targetType,
              targetId: uuid,
              action,
              reason,
              actorUserId: a.userID as never,
              actorName: a.displayName,
              at: new Date(),
            });
            const after = item ? item.state : live!.state;
            await recordAudit(a, a.tenantID, {
              action: `community_moderation.${action}`,
              scopePath,
              target: { type: `community_${req.targetType}`, id: req.targetId, label: null },
              changes: [
                { field: "state", before: state, after, class: "internal" },
                { field: "concernRef", after: concernRef, class: "special" },
                // The moderator's words stay in the moderation trail: they can name a child.
                { field: "reasonGiven", after: reason.length > 0, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            // Out to everyone who could see the item: a decision changes what their screens show.
            if (post) events.push(postEvent(post, a.userID));
            if (live) events.push(liveEvent(live, a.userID));
            if (comment && parentOfComment) {
              const on = parentOfComment;
              const isLive = "startedBy" in on;
              events.push({
                kind: "comment",
                targetType: isLive ? "live" : "post",
                targetId: on.id,
                audiencePath: on.scopePath,
                authorUserId: (isLive ? on.startedBy : (on as Post).authorUserId) as string,
                taggedAthleteIds: isLive ? [] : [...(on as Post).taggedAthleteIds],
                byUserId: a.userID,
                at: new Date().toISOString(),
              });
            }
            return { state: after };
          }),
      );
      await sendNotices(notices);
      await announce(a.tenantID, events);
      return out;
    }),
);

// --- DSL oversight --------------------------------------------------------------------------------------

export interface OversightPostWire {
  post: PostWire;
  comments: CommentWire[];
  actions: { action: string; reason: string; actorName: string; at: string }[];
  /** What the post said before each edit, oldest first (the safeguarding lead only). */
  versions: { body: string; taggedAthletes: number; state: string; replacedAt: string }[];
}

/**
 * Safeguarding oversight (restricted `community.oversee`, the DSL rota): every post and story of
 * the academy in any state, newest first. Each read is written to the audit log.
 */
export const communityOversight = api(
  { expose: true, auth: true, method: "GET", path: "/community/oversight" },
  async (q: {
    cursor?: Query<string>;
    /** published | held | removed; absent = all. */
    state?: Query<string>;
  }): Promise<{ items: PostWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = await gatedCaller();
      const cursor = decodeCursor(q.cursor);
      return run(a, async (em, c) => {
        if (!c.canOversee) throw APIError.permissionDenied("missing permission community.oversee");
        const rows = await em.find(
          PostRow,
          {
            ...(q.state ? { state: q.state } : {}),
            ...(cursor
              ? {
                  $or: [
                    { createdAt: { $lt: new Date(String(cursor.k)) } },
                    { createdAt: new Date(String(cursor.k)), id: { $lt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: { createdAt: "desc", id: "desc" }, limit: 31 },
        );
        const page = rows.slice(0, 30);
        await recordAudit(a, a.tenantID, {
          action: "record.viewed",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "community_oversight", id: a.tenantID, label: null },
          changes: [{ field: "posts", after: page.length, class: "internal" }],
          reason: "Safeguarding oversight",
        });
        const last = page[page.length - 1];
        return {
          items: await postViews(em, c, page, { mode: "review" }),
          nextCursor:
            rows.length > 30 && last
              ? encodeCursor({ k: last.createdAt.toISOString(), id: last.id })
              : null,
        };
      });
    }),
);

/** One post through oversight, with every comment (any state) and the moderation trail. Logged. */
export const communityOversightPost = api(
  { expose: true, auth: true, method: "GET", path: "/community/oversight/:postId" },
  async ({ postId }: { postId: string }): Promise<OversightPostWire> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        if (!c.canOversee) throw APIError.permissionDenied("missing permission community.oversee");
        const uuid = fromPublicId("communityPost", postId);
        const p = await em.findOne(PostRow, { id: postId as never });
        if (!p) throw APIError.notFound("post not found");
        await recordAudit(a, a.tenantID, {
          action: "record.viewed",
          scopePath: p.scopePath,
          target: { type: "community_post", id: p.id, label: null },
          reason: "Safeguarding oversight",
        });
        const [view] = await postViews(em, c, [p], { mode: "review" });
        const actions = await em.find(
          ModerationRow,
          { targetType: "post", targetId: uuid },
          { orderBy: { at: "asc" } },
        );
        const versions = await em.find(
          PostVersionRow,
          { postId: uuid },
          { orderBy: { replacedAt: "asc" } },
        );
        return {
          post: view!,
          versions: versions.map((v) => ({
            body: v.body,
            taggedAthletes: v.taggedAthleteIds.length,
            state: v.state,
            replacedAt: v.replacedAt.toISOString(),
          })),
          comments: await commentViews(
            em,
            c,
            { type: "post", uuid, scopePath: p.scopePath, open: false },
            await commentsOf(em, "post", uuid),
            { mode: "review" },
          ),
          actions: actions.map((x) => ({
            action: x.action,
            reason: x.reason,
            actorName: x.actorName,
            at: x.at.toISOString(),
          })),
        };
      });
    }),
);
