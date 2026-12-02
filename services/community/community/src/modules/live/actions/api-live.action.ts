import {
  communityAthleteInAudience,
  COMMUNITY_LIMITS,
  communityCanGoLive,
  communityReplayUntil,
  summarizeCommunityReactions,
  communityMediaConsent,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { recordAudit } from "../../community/functions/audit-publish.function";
import { idemScope, idempotencyStore } from "../../community/services/cache.service";
import {
  audienceWithinReach,
  canModerate,
  resolveAudience,
  run,
  staffAllowed,
  type Ctx,
  type Em,
} from "../../access/services/context.service";
import {
  AthleteFactRow,
  LiveRow,
  ReactionRow,
  type Live,
} from "../../../database/entities/entities";
import { announce } from "../../realtime/listeners/fanout.listener";
import type { CommunityEvent } from "../../realtime/functions/hub.function";
import { followersOf, sendNotices, type Notice } from "../../feed/services/notify.service";
import { countWrite } from "../../feed/services/rate.service";
import { liveEvent } from "../../realtime/functions/signals.function";
import { memberLive, visibleLive } from "../../feed/services/targets.service";
import {
  audienceOf,
  type AudienceWire,
  type ReactionWire,
} from "../../feed/services/views.service";
import { VIDEO_OFF, videoCleanupProvider, videoProvider } from "../services/registry.service";
import { gatedCaller } from "../../access/services/gate.service";
import { requireReady } from "../../feed/actions/api-posts.action";
import { isAcademyOwner, liveEvidenceHeld } from "../../moderation/functions/review.function";
import { callerName } from "../../feed/services/caller-name";

/*
 * Live sessions (spec 055 Req 7) behind the video-provider interface (ADR 0034; fake provider
 * only). Staff with `community.live` start a stream for a team, a branch or the academy; members
 * of that audience get a playback token that lasts 15 minutes (it cannot be bound to one viewer). Live
 * comments and reactions are the ordinary ones with `targetType: "live"`. The stream key is
 * handed to the starter once and never stored, logged or audited.
 */

export interface LiveWire {
  id: string;
  title: string;
  /** scheduled | live | ended */
  state: string;
  audience: AudienceWire;
  eventId: string | null;
  startedByName: string;
  startedAt: string | null;
  endedAt: string | null;
  /** Until when the replay can be watched; null when there is none. */
  replayUntil: string | null;
  mine: boolean;
  /**
   * Paused for review after a child-safety report: viewers get no video until the safeguarding
   * lead resumes or ends it. The broadcaster sees "paused for review".
   */
  paused: boolean;
  canEnd: boolean;
  canReport: boolean;
  canComment: boolean;
  reactions: ReactionWire[];
}

export interface LiveDetailWire extends LiveWire {
  /** The stream while live, the replay once ended; null when neither is available. */
  playback: { url: string; expiresAt: string } | null;
}

export interface LiveStartWire extends LiveWire {
  /** For the broadcaster's device, shown once. Never stored or logged. */
  ingest: { url: string; streamKey: string } | null;
}

async function liveViews(em: Em, c: Ctx, rows: readonly Live[]): Promise<LiveWire[]> {
  const shown = rows.filter((l) => visibleLive(c, l) && !c.viewer.blockedUserIds.has(l.startedBy));
  if (shown.length === 0) return [];
  const uuids = shown.map((l) => fromPublicId("communityLive", l.id));
  const reactions = await em.find(ReactionRow, { targetType: "live", targetId: { $in: uuids } });
  return shown.map((l) => {
    const uuid = fromPublicId("communityLive", l.id);
    const mine = l.startedBy === c.a.userID;
    return {
      id: l.id,
      title: l.title,
      state: l.state,
      audience: audienceOf(l),
      eventId: l.eventId ?? null,
      startedByName: l.startedByName,
      startedAt: l.startedAt?.toISOString() ?? null,
      endedAt: l.endedAt?.toISOString() ?? null,
      // A stream ever under child-safety review has no public replay (N2): the lead only.
      replayUntil:
        !l.pausedAt &&
        !l.reviewHold &&
        // Consent withdrawn for a child of the audience: no replay (M4).
        !l.noReplay &&
        l.replayAssetRef &&
        l.replayUntil &&
        l.replayUntil > new Date()
          ? l.replayUntil.toISOString()
          : null,
      mine,
      paused: !!l.pausedAt,
      // While paused only the safeguarding lead ends (or resumes) it.
      // While paused the lead ends (or resumes) it; the academy owner may end it too (N4).
      canEnd:
        l.state === "live" &&
        (l.pausedAt ? c.canOversee || isAcademyOwner(c.a) : mine || canModerate(c.a, l.scopePath)),
      canReport: !mine,
      canComment:
        l.state === "live" &&
        !l.pausedAt &&
        c.participates &&
        !(c.actor.minor && !c.settings.minorsMayComment),
      reactions: summarizeCommunityReactions(
        reactions
          .filter((r) => r.targetId === uuid)
          .map((r) => ({ userId: r.userId as string, emoji: r.emoji })),
        c.a.userID,
      ),
    };
  });
}

/** Live now, scheduled, and ended sessions whose replay is still available — newest first. */
export const liveSessions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/live" },
  async (): Promise<{ sessions: LiveWire[]; video: boolean }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        const rows = await em.find(
          LiveRow,
          { state: { $in: ["scheduled", "live", "ended"] } },
          { orderBy: { createdAt: "desc" }, limit: 200 },
        );
        const now = new Date();
        const current = rows.filter(
          (l) =>
            l.state !== "ended" ||
            (!l.pausedAt &&
              !l.reviewHold &&
              !l.noReplay &&
              l.replayAssetRef &&
              l.replayUntil &&
              l.replayUntil > now),
        );
        return {
          sessions: await liveViews(em, c, current),
          video: (await videoProvider()) !== null,
        };
      });
    }),
);

/** One session with a 15-minute playback token: the stream, or the replay (the lead only while under review). */
export const liveSession = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/live/:liveId" },
  async ({ liveId }: { liveId: string }): Promise<LiveDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        const l = await memberLive(em, c, liveId);
        const [view] = await liveViews(em, c, [l]);
        if (!view) throw APIError.notFound("live session not found");
        const provider = await videoProvider();
        // Paused for review: no video for anyone but the safeguarding lead, live or replay.
        // A replay of a stream under review is the lead's only (N2).
        const underReview = !!l.pausedAt || (l.state !== "live" && l.reviewHold);
        const hidden = !c.canOversee && underReview;
        const ref = hidden
          ? null
          : l.state === "live"
            ? l.streamRef
            : // M4: a replay is read only while no consent was withdrawn for its audience. A
              // recording kept as evidence has no window until the lead closes its review
              // (N1, ACA-988): until then it is the lead's to watch.
              l.state === "ended" &&
                !l.noReplay &&
                ((l.replayUntil && l.replayUntil > new Date()) ||
                  (c.canOversee && liveEvidenceHeld(l)))
              ? l.replayAssetRef
              : null;
        const playback =
          provider && ref
            ? await provider.playback({
                ref,
                userId: a.userID,
                ttlSeconds: COMMUNITY_LIMITS.playbackTokenSeconds,
              })
            : null;
        // Review L4: the lead watching a stream under review is a safeguarding read, logged like
        // every oversight read (ids only).
        if (playback && underReview)
          await recordAudit(a, a.tenantID, {
            action: "record.viewed",
            scopePath: l.scopePath,
            target: { type: "community_live", id: l.id, label: null },
            reason: "Safeguarding oversight",
          });
        return { ...view, playback };
      });
    }),
);

/** Athletes of the audience node without video consent (count only): live is video. */
async function withoutConsent(em: Em, scopePath: string): Promise<number> {
  const rows = await em.find(AthleteFactRow, { status: "active" });
  return rows.filter(
    (f) => communityAthleteInAudience(f, scopePath) && !communityMediaConsent(f).video,
  ).length;
}

/**
 * How many athletes of an audience have no video consent (photo consent and an explicit Video
 * "yes" in the Consent Centre; finding B) — what the "Go live" screen shows
 * before the starter confirms the camera will not show them.
 */
export const livePreflight = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/community/live/preflight" },
  async (req: { scopePath: string }): Promise<{ athletesWithoutConsent: number; video: boolean }> =>
    guard(async () => {
      const a = await gatedCaller();
      const audience = await resolveAudience(req.scopePath);
      return run(a, async (em, c) => {
        if (
          c.actor.kind !== "staff" ||
          !staffAllowed(a, "community.live", audience.scopePath) ||
          !audienceWithinReach(c, audience.scopePath)
        )
          throw APIError.permissionDenied("Your role can't go live for this group");
        return {
          athletesWithoutConsent: await withoutConsent(em, audience.scopePath),
          video: (await videoProvider()) !== null,
        };
      });
    }),
);

/** Start a live stream now for a team, a branch or the academy. */
export const startLiveSession = api(
  { expose: true, auth: true, method: "POST", path: "/community/live", sensitive: true },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    scopePath: string;
    title: string;
    /** The scheduled match this stream belongs to (id only). */
    eventId?: string;
    /** Required when athletes of the audience have no video consent. */
    cameraExcludesConfirmed?: boolean;
  }): Promise<LiveStartWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const title = req.title.trim();
      if (!title || title.length > 120)
        throw APIError.invalidArgument("Give the stream a title of up to 120 characters");
      if (req.eventId) fromPublicId("event", req.eventId);
      const notices: Notice[] = [];
      const events: CommunityEvent[] = [];
      // Not idempotency-cached: the answer carries the stream key, which is never stored. A
      // retry with the same key finds the session already live and answers without the key.
      const audience = await resolveAudience(req.scopePath);
      await countWrite("post", a.tenantID, a.userID);
      const out = await run(a, async (em, c) => {
        requireReady(c);
        if (
          c.actor.kind !== "staff" ||
          !staffAllowed(a, "community.live", audience.scopePath) ||
          !audienceWithinReach(c, audience.scopePath)
        )
          throw APIError.permissionDenied("Your role can't go live for this group");
        const provider = await videoProvider();
        if (!provider) throw APIError.failedPrecondition(VIDEO_OFF);
        const mineLive = await em.findOne(LiveRow, {
          startedBy: a.userID as never,
          scopePath: audience.scopePath,
          state: "live",
        });
        if (mineLive) {
          const [view] = await liveViews(em, c, [mineLive]);
          return { ...view!, ingest: null };
        }
        const missing = await withoutConsent(em, audience.scopePath);
        const why = communityCanGoLive({
          athletesWithoutConsent: missing,
          cameraExcludesConfirmed: req.cameraExcludesConfirmed === true,
          rulesAccepted: c.actor.rulesAccepted,
        });
        if (why) throw APIError.failedPrecondition(why);
        const at = new Date();
        const id = newPublicId("communityLive");
        const stream = await provider.createStream({ tenantId: a.tenantID, liveId: id });
        const l = em.create(LiveRow, {
          id: id as never,
          tenantId: a.tenantID as never,
          title,
          state: "live",
          audienceKind: audience.kind,
          scopePath: audience.scopePath,
          audienceLabel: audience.label,
          sportKey: audience.sportKey,
          eventId: req.eventId ?? null,
          provider: provider.key,
          streamRef: stream.streamRef,
          replayAssetRef: null,
          startedBy: a.userID as never,
          startedByName: await callerName(a),
          withoutConsent: missing,
          cameraConfirmedBy: (missing > 0 ? a.userID : null) as never,
          cameraConfirmedAt: missing > 0 ? at : null,
          createdAt: at,
          startedAt: at,
          endedAt: null,
          replayUntil: null,
          replayPurgedAt: null,
        });
        // Who confirmed and when is on the row and in the audit trail; the key is in neither.
        await recordAudit(a, a.tenantID, {
          action: "community_live.started",
          scopePath: audience.scopePath,
          target: { type: "community_live", id: l.id, label: null, eventId: req.eventId ?? null },
          changes: [
            { field: "athletesWithoutConsent", after: missing, class: "internal" },
            { field: "cameraExcludesConfirmed", after: missing > 0, class: "internal" },
            { field: "provider", after: provider.key, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        await em.flush();
        events.push(liveEvent(l, a.userID));
        notices.push({
          kind: "live_started",
          recipientUserIds: await followersOf(em, audience.scopePath, a.userID, a.tenantID),
          dedupe: l.id,
          data: { liveId: l.id },
        });
        const [view] = await liveViews(em, c, [l]);
        return { ...view!, ingest: { url: stream.ingestUrl, streamKey: stream.streamKey } };
      });
      await sendNotices(notices);
      await announce(a.tenantID, events);
      return out;
    }),
);

/** End a live stream (its starter, or a moderator). The replay stays for the academy's window. */
export const endLiveSession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/community/live/:liveId/end",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; liveId: string }): Promise<LiveWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "endLiveSession", req.idempotencyKey),
        async () =>
          run(a, async (em, c) => {
            const l = await memberLive(em, c, req.liveId);
            if (l.pausedAt && !c.canOversee && !isAcademyOwner(a))
              throw APIError.permissionDenied(
                "This stream is paused for review. Only the safeguarding lead or the academy owner can end it.",
              );
            if (l.startedBy !== a.userID && !canModerate(a, l.scopePath) && !c.canOversee)
              throw APIError.permissionDenied(
                "Only the person who started it or a moderator can end it",
              );
            if (l.state === "live") {
              const provider = videoCleanupProvider();
              const ended =
                provider && l.streamRef
                  ? await provider.endStream(l.streamRef)
                  : { replayAssetRef: null };
              const at = new Date();
              const until = communityReplayUntil(at, c.settings.replayDays);
              l.state = "ended";
              l.endedAt = at;
              if (liveEvidenceHeld(l)) {
                // Evidence (N1): kept whatever the replay window; no public replay; the window
                // starts when the lead closes the review.
                l.replayAssetRef = ended.replayAssetRef;
                l.replayUntil = null;
              } else if (l.reviewHold) {
                // Its review was closed while it ran (a removal by the lead ends it first, so this
                // is a safety net): the lead's copy goes after the usual 30 days.
                l.replayAssetRef = ended.replayAssetRef;
                l.replayUntil = new Date(
                  at.getTime() + COMMUNITY_LIMITS.removedMediaDays * 86_400_000,
                );
              } else if (!until || l.noReplay) {
                // The academy keeps no replay, or consent was withdrawn for a child of the
                // audience while it ran (M4): delete the recordings at the provider straight away.
                // A failed delete is the hourly purge's to retry (`no_replay`).
                try {
                  if (l.streamRef) await provider?.deleteStream(l.streamRef);
                  l.replayPurgedAt = at;
                } catch (e) {
                  if (!l.noReplay) throw e;
                  l.replayAssetRef = ended.replayAssetRef;
                }
              } else {
                l.replayAssetRef = ended.replayAssetRef;
                // Set even when the provider hasn't listed the recording yet: the purge deletes
                // by the stream when the window ends (finding 8).
                l.replayUntil = until;
              }
              await recordAudit(a, a.tenantID, {
                action: "community_live.ended",
                scopePath: l.scopePath,
                target: { type: "community_live", id: l.id, label: null },
                changes: [
                  { field: "replay", after: !!l.replayAssetRef, class: "internal" },
                  {
                    field: "replayUntil",
                    after: l.replayUntil?.toISOString() ?? null,
                    class: "internal",
                  },
                ],
                idempotencyKey: req.idempotencyKey,
              });
              await em.flush();
              events.push(liveEvent(l, a.userID));
            }
            const [view] = await liveViews(em, c, [l]);
            return view!;
          }),
      );
      await announce(a.tenantID, events);
      return out;
    }),
);
