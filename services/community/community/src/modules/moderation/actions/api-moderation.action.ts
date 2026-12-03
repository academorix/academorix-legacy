import {
  COMMUNITY_LIMITS,
  communityConsentHolds,
  communityDecisionRefusal,
  communityModerationChoices,
  communityRetention,
  communityReportOutcome,
  communityReportReasonFits,
  validateCommunityReport,
  validateModeration,
  type CommunityModerationAction,
  type CommunityReportReason,
  type CommunityState,
} from "@academorix/domain";
import type { AuditAction } from "@academorix/audit";
import { decodeCursor, encodeCursor, fromPublicId, newPublicId } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { removeComment } from "../../feed/actions/api-social.action";
import { removePost } from "../../feed/actions/api-posts.action";
import { recordAudit } from "../../community/functions/audit-publish.function";
import { idemScope, idempotencyStore } from "../../community/services/cache.service";
import { escalationSummary, handOffConcern, reportSummary } from "../services/concerns.service";
import {
  canModerate,
  run,
  tagFacts,
  type Ctx,
  type Em,
  consentFor,
} from "../../access/services/context.service";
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
} from "../../../database/entities/entities";
import { announce } from "../../realtime/listeners/fanout.listener";
import type { CommunityEvent } from "../../realtime/functions/hub.function";
import {
  markTakeDown,
  sendTakeDownNotices,
} from "../../external_publishing/services/external-records.service";
import {
  moderatorIds,
  safetyRecipients,
  sendNotices,
  type Notice,
} from "../../feed/services/notify.service";
import {
  liveEvidenceHeld,
  openEscalations,
  reviewOf,
  underReview,
} from "../functions/review.function";
import { liveEvent, onItemEvent, postEvent } from "../../realtime/functions/signals.function";
import { countWrite } from "../../feed/services/rate.service";
import { memberTarget } from "../../feed/services/targets.service";
import {
  audienceOf,
  commentsOf,
  commentViews,
  postViews,
  type AudienceWire,
  type AuthorWire,
  type CommentWire,
  type PostWire,
} from "../../feed/services/views.service";
import { videoCleanupProvider } from "../../live/services/registry.service";
import { gatedCaller } from "../../access/services/gate.service";
import { callerName } from "../../feed/services/caller-name";

/*
 * The audit catalogue's name for each moderator decision (`<noun>.<past tense>`): the audit
 * subscriber refuses an action it does not know, so every decision must map to a catalogued one.
 */
const MODERATION_AUDIT_ACTION: Record<CommunityModerationAction, AuditAction> = {
  approve: "community_moderation.approved",
  remove: "community_moderation.removed",
  restore: "community_moderation.restored",
  escalate: "community_moderation.escalated",
  close: "community_moderation.closed",
};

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
  /** The report or the request that raised it: every report notifies again (finding E). */
  key: string,
): Notice => ({
  kind: "safety_review",
  recipientUserIds,
  dedupe: `${targetId}:${key}`,
  data: { targetType, targetId },
});

// --- report -----------------------------------------------------------------------------------------

/**
 * Whether a reported post shows a photo or clip: its own media, or for a share (which copies no
 * media) the original's. A share of a text post, or of a removed original, has no picture.
 */
async function postHasPicture(em: Em, post: Post | null | undefined): Promise<boolean> {
  if (!post) return false;
  if (post.media.length > 0) return true;
  if (!post.sharedPostId) return false;
  const original = await em.findOne(PostRow, { id: post.sharedPostId });
  return !!original && original.media.length > 0;
}

/** First tagged athlete the reporter is related to, else the first tagged: who a concern is about. */
function concernAthlete(c: Ctx, tagged: readonly string[]): string | null {
  const own = [...c.viewer.childIds, ...(c.viewer.selfAthleteId ? [c.viewer.selfAthleteId] : [])];
  return tagged.find((t) => own.includes(t)) ?? tagged[0] ?? null;
}

export const reportContent = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/community/reports" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** `post` (a post or story), `comment` or `live`. */
    targetType: string;
    targetId: string;
    /** inappropriate | child_safety | no_photo_consent (pictures only) | bullying | spam | other */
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
      let takeDown = 0;
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "reportContent", req.idempotencyKey),
        async () => {
          await countWrite("report", a.tenantID, a.userID);
          return run(a, async (em, c) => {
            const t = await memberTarget(em, c, req.targetType, req.targetId);
            if (t.authorUserId === a.userID)
              throw APIError.failedPrecondition("You can't report your own item");
            // "A child without a photo yes" is about a picture (ACA-3280): a post or story with a
            // photo or clip, or a share of one. A share carries no media of its own, so it counts
            // only when its original has a picture. A comment, a text-only post (or a share of
            // one) or a live stream is refused, so nothing is hidden on a reason that can't apply.
            const hasPicture = await postHasPicture(em, t.type === "post" ? t.post : null);
            if (!communityReportReasonFits(reason, { targetType: t.type, hasPicture }))
              throw APIError.invalidArgument(
                "This reason is for a photo or video. Choose another reason.",
              );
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
            // N3: the same member's child-safety report on a stream the lead already looked at
            // and resumed alerts the lead again but doesn't pause it a second time.
            const repeat =
              !!existing &&
              existing.state === "resolved" &&
              reason === "child_safety" &&
              !!t.live?.reviewHold;
            if (existing) {
              if (existing.state === "resolved") existing.reopened += 1;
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
              if (t.type === "live" && t.live && reason === "child_safety") {
                // Evidence from now on, running or ended: the recording is kept and never a public
                // replay until the lead closes the review (N1, N2).
                t.live.reviewHold = true;
                t.live.reviewClosedAt = null;
                if (t.live.state === "live" && !t.live.pausedAt && !repeat) {
                  t.live.pausedAt = new Date();
                  held = true;
                }
                pausedLive = t.live;
              }
            }
            if (outcome.escalate && !row.concernRef)
              // M1: always a safeguarding case, raised as the system (a comment carries the tags
              // of the post it sits on; a live stream or an untagged post names no athlete).
              row.concernRef = await handOffConcern(a.tenantID, {
                key: req.idempotencyKey,
                athleteId: concernAthlete(c, t.taggedAthleteIds),
                raisedBy: a.userID,
                summary: reportSummary(t.type, t.id),
              });
            // A post under child-safety review that was shared to social channels must come down
            // there too (CD-22): its records are marked with the report. So must one reported for
            // a child without a photo yes (ACA-3280): the picture is held while it is checked.
            if (
              (reason === "child_safety" || reason === "no_photo_consent") &&
              t.type === "post" &&
              t.post
            )
              takeDown = await markTakeDown(em, t.post.id, "review");
            await recordAudit(a, a.tenantID, {
              action: "community_content.reported",
              scopePath: t.scopePath,
              target: { type: `community_${t.type}`, id: t.id, label: null },
              changes: [
                { field: "reason", after: reason, class: "internal" },
                { field: "held", after: held, class: "internal" },
                { field: "concernRef", after: row.concernRef, class: "special" },
                { field: "externalTakeDown", after: takeDown, class: "internal" },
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
                recipientUserIds: await moderatorIds(a.userID, t.scopePath),
                dedupe: `${t.id}:${reason}`,
                data: { targetType: t.type, targetId: t.id },
              });
            // Finding 3: every child-safety report reaches the safeguarding lead rota, whether or
            // not a safeguarding case could be opened (no tagged child, a comment, a live stream).
            if (reason === "child_safety")
              notices.push(
                safetyReview(
                  await safetyRecipients(a.userID),
                  t.type,
                  t.id,
                  `reported:${req.idempotencyKey}`,
                ),
              );
            return {
              reported: true as const,
              held,
              message:
                reason === "child_safety"
                  ? "Thank you. It has been taken down while the academy's safeguarding lead looks at it."
                  : reason === "no_photo_consent"
                    ? // Worded from what happened: "taken down" only when this report held it.
                      held
                      ? "Thank you. It has been taken down while the academy checks the photo consent."
                      : "Thank you. The academy will check the photo consent."
                    : "Thank you. You won't see it again, and a moderator will look at it.",
            };
          });
        },
      );
      await sendNotices(notices);
      if (takeDown) await sendTakeDownNotices(a.tenantID, { must: false });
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
  /** The decisions this caller can make on it now (the server's answer; show only these). */
  actions: string[];
  /**
   * Open reports raised again by members after an earlier one was dismissed (N3): the lead sees
   * how often; the reporters are never named.
   */
  repeatReports: number;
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
  return {
    list: [...by.values()],
    count: mine.length,
    safety: by.has("child_safety"),
    repeat: mine.reduce((n, r) => n + (r.reopened > 0 ? 1 : 0), 0),
  };
};

/** Whether the caller may review an item on this node: a moderator there, or the DSL anywhere. */
const reviews = (c: Ctx, scopePath: string) => c.canOversee || canModerate(c.a, scopePath);

/** What this caller may decide on one queue item (`communityModerationChoices`). */
function choices(
  c: Ctx,
  x: {
    state: string;
    review: boolean;
    live: boolean;
    authorUserId: string;
    childSafety: boolean;
    deletedByAuthor: boolean;
    scopePath: string;
  },
): string[] {
  const moderates = canModerate(c.a, x.scopePath);
  const paused = x.live && x.state === "held";
  // A paused stream is the safeguarding lead's alone.
  if (paused && !c.canOversee) return [];
  return communityModerationChoices({
    state: x.state as CommunityState,
    underReview: x.review || x.childSafety,
    live: x.live,
    actorUserId: c.a.userID,
    canModerate: moderates,
    canOversee: c.canOversee,
    item: {
      authorUserId: x.authorUserId,
      childSafety: x.childSafety,
      deletedByAuthor: x.deletedByAuthor,
    },
  });
}

async function queueItems(em: Em, c: Ctx): Promise<ModerationItemWire[]> {
  const open = await em.find(ReportRow, { state: "open" }, { limit: 2000 });
  const idsOf = (type: string) => [
    ...new Set(open.filter((r) => r.targetType === type).map((r) => r.targetId)),
  ];
  // Findings C and D: an item stays in the queue while its review is open — an open report or
  // an open escalation — even once removed, until the decision that closes it.
  const [openPostEsc, openCommentEsc] = await Promise.all([
    openEscalations(em, "post"),
    openEscalations(em, "comment"),
  ]);
  const [posts, comments, lives, escalations] = await Promise.all([
    em.find(
      PostRow,
      {
        $or: [{ state: "held" }, { id: { $in: [...idsOf("post"), ...openPostEsc] as never[] } }],
      },
      { orderBy: { createdAt: "desc" }, limit: 300 },
    ),
    em.find(
      CommentRow,
      {
        $or: [
          { state: "held" },
          { id: { $in: [...idsOf("comment"), ...openCommentEsc] as never[] } },
        ],
      },
      { orderBy: { createdAt: "desc" }, limit: 300 },
    ),
    // N7: a stream with an open report, or whose recording is still under child-safety review,
    // stays in the queue even once removed or ended.
    em.find(LiveRow, {
      $or: [{ id: { $in: idsOf("live") as never[] } }, { reviewHold: true, reviewClosedAt: null }],
    }),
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
    // B1: a moderator never finds their OWN item under child-safety review in their queue (they
    // can't decide it, and the row would tell the subject of a concern about the report).
    if (
      p.authorUserId === c.a.userID &&
      (r.safety || openPostEsc.includes(uuid) || p.holdReason === "child_safety")
    )
      continue;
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
      repeatReports: r.repeat,
      escalated: r.safety || escalated.has(`post:${uuid}`),
      actions: choices(c, {
        state: p.state,
        review: r.count > 0 || openPostEsc.includes(uuid),
        live: false,
        authorUserId: p.authorUserId as string,
        childSafety: r.safety || escalated.has(`post:${uuid}`) || p.holdReason === "child_safety",
        deletedByAuthor: p.state === "removed" && p.removedBy === p.authorUserId,
        scopePath: p.scopePath,
      }),
      post: views.get(p.id) ?? null,
      parent: null,
    });
  }
  for (const m of comments) {
    const on = m.targetType === "post" ? parentPosts.get(m.targetId) : parentLives.get(m.targetId);
    if (!on || !reviews(c, on.scopePath)) continue;
    const uuid = fromPublicId("communityComment", m.id);
    const r = reportsOf(open, "comment", uuid);
    if (
      m.authorUserId === c.a.userID &&
      (r.safety || openCommentEsc.includes(uuid) || m.holdReason === "child_safety")
    )
      continue;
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
      repeatReports: r.repeat,
      escalated: r.safety || escalated.has(`comment:${uuid}`),
      actions: choices(c, {
        state: m.state,
        review: r.count > 0 || openCommentEsc.includes(uuid),
        live: false,
        authorUserId: m.authorUserId as string,
        childSafety:
          r.safety || escalated.has(`comment:${uuid}`) || m.holdReason === "child_safety",
        deletedByAuthor: m.state === "removed" && m.removedBy === m.authorUserId,
        scopePath: on.scopePath,
      }),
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
      state:
        l.pausedAt && l.state === "live"
          ? "held"
          : l.state === "removed" || (l.state !== "live" && liveEvidenceHeld(l))
            ? "removed"
            : l.state,
      holdReason: l.reviewHold ? "child_safety" : null,
      audience: audienceOf(l),
      author: { userId: l.startedBy, name: l.startedByName, kind: "staff" },
      body: l.title,
      createdAt: l.createdAt.toISOString(),
      reports: r.list,
      reportCount: r.count,
      repeatReports: r.repeat,
      escalated: r.safety || escalated.has(`live:${uuid}`),
      actions: choices(c, {
        state:
          l.pausedAt && l.state === "live"
            ? "held"
            : l.state === "removed" || (l.state !== "live" && liveEvidenceHeld(l))
              ? "removed"
              : "published",
        review: r.count > 0 || !!l.pausedAt || liveEvidenceHeld(l),
        live: true,
        authorUserId: l.startedBy as string,
        childSafety: r.safety || escalated.has(`live:${uuid}`) || liveEvidenceHeld(l),
        deletedByAuthor: false,
        scopePath: l.scopePath,
      }),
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
  { expose: true, auth: true, method: "GET", path: "/community/moderation", sensitive: true },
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

async function resolveReports(
  em: Em,
  type: string,
  uuid: string,
  by: string,
  post?: Post | null,
  /** A moderator's decision leaves child-safety reports open for the lead (finding D). */
  keepChildSafety = false,
  /** The decision closes the review: only then does a removed post's media window restart (N5). */
  closesReview = false,
) {
  const open = await em.find(ReportRow, { targetType: type, targetId: uuid, state: "open" });
  if (keepChildSafety && open.some((r) => r.reason === "child_safety")) {
    for (const r of open.filter((x) => x.reason !== "child_safety")) {
      r.state = "resolved";
      r.resolvedAt = new Date();
      r.resolvedBy = by as never;
    }
    return;
  }
  for (const r of open) {
    r.state = "resolved";
    r.resolvedAt = new Date();
    r.resolvedBy = by as never;
  }
  // The review is closed (finding 8, CD-13): a removed post's media no longer waits with the
  // record — it goes 30 days after the removal.
  if (closesReview && post && post.state === "removed" && post.removedAt && !post.mediaPurgedAt)
    post.mediaPurgeAt = communityRetention({
      removedAt: post.removedAt,
      involvesMinor: post.involvesMinor,
      hasOpenReport: false,
    }).mediaPurgeAt;
}

export const decideModeration = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/community/moderation/decisions",
  },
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
      // Records of this post on social channels marked for taking down (CD-22).
      let takeDown = 0;
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "decideModeration", req.idempotencyKey),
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
            // A live stream: paused while live = held (approve resumes it); removed, or ended with
            // its recording under review = removed (the lead closes it, never un-pauses, N2).
            const state: CommunityState = item
              ? (item.state as CommunityState)
              : live!.state === "removed"
                ? "removed"
                : live!.pausedAt && live!.state === "live"
                  ? "held"
                  : live!.state !== "live" && liveEvidenceHeld(live!)
                    ? "removed"
                    : "published";
            const review = await reviewOf(em, req.targetType, uuid);
            // Before the decision: was the post ever shown to its audience?
            const wasEverPublished = !!post?.publishedAt;
            const open =
              underReview(review, item?.holdReason ?? null) ||
              !!live?.pausedAt ||
              (!!live && liveEvidenceHeld(live));
            const bad = validateModeration({
              action: req.action,
              reason,
              state,
              underReview: open,
              live: !!live,
            });
            if (bad) throw APIError.invalidArgument(bad);
            const action = req.action as CommunityModerationAction;
            // Finding 3: who may clear what. Never the author; a child-safety item only by the DSL.
            const childSafety = await childSafetyItem(
              em,
              req.targetType,
              uuid,
              item?.holdReason ?? (live?.pausedAt ? "child_safety" : null),
            );
            // Finding D: only the lead's decision closes a child-safety review; a moderator's
            // removal hides the item and leaves the review open for the lead.
            const closesReview =
              (action === "approve" ||
                action === "remove" ||
                action === "close" ||
                action === "restore") &&
              (c.canOversee || !childSafety);
            const keepChildSafety = !c.canOversee;
            const authorUserId = (item ? item.authorUserId : (live?.startedBy ?? "")) as string;
            const refusal = communityDecisionRefusal({
              action,
              actorUserId: a.userID,
              canModerate: moderates,
              canOversee: c.canOversee,
              item: {
                authorUserId,
                childSafety,
                deletedByAuthor:
                  !!item && item.state === "removed" && item.removedBy === item.authorUserId,
              },
            });
            if (refusal === "not_found") throw APIError.notFound("not found");
            if (refusal) throw APIError.permissionDenied(refusal);
            // A paused stream is the safeguarding lead's: nobody else resumes, ends or removes it.
            if (live?.pausedAt && !c.canOversee)
              throw APIError.permissionDenied(
                "This stream is paused for review. Only the safeguarding lead can resume or end it.",
              );
            if (action === "approve" && live) {
              // The lead resumes it: viewers get it back and the reports are dismissed. Resuming is
              // not "Close review" (CD-18, ACA-988): the recording keeps the paused part, so it is
              // evidence (review_hold stays, review_closed_at stays empty) and the stream stays in
              // the lead's queue until the lead closes the review; only then does the 30-day
              // deletion window start.
              live.pausedAt = null;
              await resolveReports(
                em,
                req.targetType,
                uuid,
                a.userID,
                null,
                keepChildSafety,
                false,
              );
            }
            if (action === "close") {
              // The review of a removed item ends: its reports close and the media window starts.
              await resolveReports(
                em,
                req.targetType,
                uuid,
                a.userID,
                post,
                keepChildSafety,
                closesReview,
              );
              if (live) {
                // Never un-paused (N2); the lead's copy goes 30 days from now (N1).
                live.reviewClosedAt = new Date();
                if (!live.replayPurgedAt)
                  live.replayUntil = new Date(
                    Date.now() + COMMUNITY_LIMITS.removedMediaDays * 86_400_000,
                  );
              }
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
              await resolveReports(
                em,
                req.targetType,
                uuid,
                a.userID,
                post,
                keepChildSafety,
                closesReview,
              );
              if (post)
                notices.push({
                  kind: "post_approved",
                  recipientUserIds: [post.authorUserId as string],
                  dedupe: `${post.id}:approved`,
                  data: { postId: post.id },
                });
            }
            if (action === "remove") {
              if (post) takeDown = await removePost(em, post, a.userID, reason);
              if (comment) await removeComment(em, comment, a.userID, reason);
              if (live && (childSafety || liveEvidenceHeld(live))) {
                // Evidence (N1): the stream is cut but its recording is kept, never shown, until
                // the review closes — now if the lead removed it (30 days from now), else later.
                if (live.state === "live" && live.streamRef)
                  await videoCleanupProvider()?.endStream(live.streamRef);
                live.reviewHold = true;
                if (closesReview) {
                  live.reviewClosedAt = new Date();
                  live.replayUntil = new Date(
                    Date.now() + COMMUNITY_LIMITS.removedMediaDays * 86_400_000,
                  );
                } else {
                  live.reviewClosedAt = null;
                  live.replayUntil = null;
                }
                live.state = "removed";
                live.endedAt = live.endedAt ?? new Date();
              } else if (live) {
                // The stream is cut and every recording of it deleted at the provider.
                if (live.streamRef) {
                  if (live.state === "live")
                    await videoCleanupProvider()?.endStream(live.streamRef);
                  await videoCleanupProvider()?.deleteStream(live.streamRef);
                } else if (live.replayAssetRef)
                  await videoCleanupProvider()?.deleteAsset(live.replayAssetRef);
                live.state = "removed";
                live.endedAt = live.endedAt ?? new Date();
                live.replayAssetRef = null;
                live.replayUntil = null;
              }
              await resolveReports(
                em,
                req.targetType,
                uuid,
                a.userID,
                post,
                keepChildSafety,
                closesReview,
              );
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
              if (post) takeDown = await markTakeDown(em, post.id, "review");
              notices.push(
                safetyReview(
                  await safetyRecipients(a.userID),
                  req.targetType,
                  req.targetId,
                  `escalated:${req.idempotencyKey}`,
                ),
              );
              // A comment carries the tags of the post it sits on.
              const escalatedTags =
                post?.taggedAthleteIds ??
                (parentOfComment && "taggedAthleteIds" in parentOfComment
                  ? parentOfComment.taggedAthleteIds
                  : []);
              // M1 / L5: always a case, as the system, with ids only (the moderator's reason
              // stays in the community's own moderation trail).
              concernRef = await handOffConcern(a.tenantID, {
                key: req.idempotencyKey,
                athleteId: concernAthlete(c, escalatedTags),
                raisedBy: a.userID,
                summary: escalationSummary(req.targetType, req.targetId),
              });
            }
            em.create(ModerationRow, {
              id: newPublicId("communityModeration") as never,
              tenantId: a.tenantID as never,
              targetType: req.targetType,
              targetId: uuid,
              action,
              reason,
              actorUserId: a.userID as never,
              actorName: await callerName(a),
              at: new Date(),
              closesReview,
            });
            const after = item ? item.state : live!.state;
            await recordAudit(a, a.tenantID, {
              action: MODERATION_AUDIT_ACTION[action],
              scopePath,
              target: { type: `community_${req.targetType}`, id: req.targetId, label: null },
              changes: [
                { field: "state", before: state, after, class: "internal" },
                { field: "concernRef", after: concernRef, class: "special" },
                // The moderator's words stay in the moderation trail: they can name a child.
                { field: "reasonGiven", after: reason.length > 0, class: "internal" },
                { field: "externalTakeDown", after: takeDown, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            // Out to everyone who could see the item: a decision changes what their screens show.
            // A post nobody but its author has ever seen (held since it was made, finding H) is
            // announced to its author only.
            if (post)
              events.push(
                postEvent(
                  post,
                  a.userID,
                  state !== "published" && after !== "published" && !wasEverPublished
                    ? [post.authorUserId as string]
                    : undefined,
                ),
              );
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
      if (takeDown) await sendTakeDownNotices(a.tenantID, { must: false });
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
  versions: {
    body: string;
    /** The poster headline it carried then; null when it had none (ACA-881). */
    posterTitle: string | null;
    taggedAthletes: number;
    state: string;
    replacedAt: string;
  }[];
}

/**
 * Safeguarding oversight (restricted `community.oversee`, the DSL rota): every post and story of
 * the academy in any state, newest first. Each read is written to the audit log.
 */
export const communityOversight = api(
  { expose: true, auth: true, method: "GET", path: "/community/oversight", sensitive: true },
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
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/community/oversight/:postId",
    sensitive: true,
  },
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
        // S4: the table refuses a read without this (the lead's oversight, checked above).
        await em.execute("select set_config('app.community_oversight', 'on', true)");
        const versions = await em.find(
          PostVersionRow,
          { postId: uuid },
          { orderBy: { replacedAt: "asc" } },
        );
        return {
          post: view!,
          versions: versions.map((v) => ({
            body: v.body,
            posterTitle: v.posterTitle ?? null,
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
