// Academorix file contract:
// Purpose: the review timeline's endpoints: list a match's events, and let the coach add, correct and remove events while the analysis waits for review.
// Boundary: coach of the fixture's team only (competition's answer, as the caller); only while the match is in review; events tie to our side's tracks or to nobody, never to an athlete id; every change is audited with the event's kind and time words, never a name.
// Runtime: encore service (video-analysis)
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { VIDEO_EVENT_KINDS } from "@academorix/domain";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { caller, coachedMatch, once, scopeOf, type Caller } from "./api";
import { recordAudit } from "./audit-publish";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoEvent,
  type VideoMatch,
} from "./entities";
import { getOrm } from "./orm";
import { isOurs } from "./pipeline";
import type { VideoEventWire, VideoEventsWire } from "./wire";

/*
 * Review timeline (lead's queue, step 2): the run's events are a draft the coach reads on a
 * timeline and fixes before approving: move one in time, change its kind or its track, take a wrong
 * one away, add one the run missed. Only while the match is `review` (not processing, approved or
 * failed). A retry replaces every event, edits included. At most `MAX_EVENTS` per match.
 *
 * Rules: the kind is one of the shared list (`VIDEO_EVENT_KINDS`); the time is inside the video
 * (when its length is known); the position is on the pitch (when its size is known); the track is
 * one of OUR side's tracks of this match, or none (a team-level event): an opponent, a referee or
 * an unsided track never gets an event (DPIA section 6). An event a coach added or corrected has
 * confidence 1 and `source` says so, so the review and the assistant can tell it from a detection.
 */

export const MAX_EVENTS = 3000;
const LIST_CAP = 2000;
const NOT_REVIEWABLE = "Events can be changed while the analysis waits for your review";

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const eventWire = (e: VideoEvent): VideoEventWire => ({
  id: e.id as string,
  kind: e.kind,
  tMs: e.tMs,
  trackId: e.trackId ?? null,
  xM: e.xM,
  yM: e.yM,
  confidence: e.confidence,
  source: e.source,
  editedAt: e.editedAt?.toISOString() ?? null,
});

/** Our side's tracks of a match (the only tracks an event may name). */
async function ourTracks(em: Em, m: VideoMatch) {
  const rows = await em.find(
    VideoTrackIdentityRow,
    { matchId: m.id as never },
    { orderBy: { trackId: "asc" } },
  );
  return rows
    .filter((t) => isOurs(m, t))
    .map((t) => ({ trackId: t.trackId, shirtNumber: t.shirtNumber ?? null }));
}

function checkWhen(m: VideoMatch, tMs: unknown): number {
  if (!Number.isInteger(tMs) || (tMs as number) < 0)
    throw APIError.invalidArgument("tMs must be a whole number of milliseconds, 0 or more");
  if (m.durationS != null && (tMs as number) > m.durationS * 1000)
    throw APIError.invalidArgument("The time is after the end of the video");
  return tMs as number;
}

function checkWhere(m: VideoMatch, v: unknown, axis: "xM" | "yM"): number {
  if (typeof v !== "number" || !Number.isFinite(v))
    throw APIError.invalidArgument(`${axis} must be a number of metres`);
  const max = axis === "xM" ? m.pitchLengthM : m.pitchWidthM;
  if (v < 0 || (max != null && v > max))
    throw APIError.invalidArgument("The position is outside the pitch");
  return v;
}

function checkKind(kind: unknown): string {
  if (typeof kind !== "string" || !(VIDEO_EVENT_KINDS as readonly string[]).includes(kind))
    throw APIError.invalidArgument(`kind must be one of ${VIDEO_EVENT_KINDS.join(", ")}`);
  return kind;
}

async function checkTrack(em: Em, m: VideoMatch, trackId: unknown): Promise<string | null> {
  if (trackId === null || trackId === undefined) return null;
  if (typeof trackId !== "string") throw APIError.invalidArgument("trackId must be text or null");
  const ours = await ourTracks(em, m);
  if (!ours.some((t) => t.trackId === trackId))
    throw APIError.failedPrecondition("An event can only name a track of our side");
  return trackId;
}

/** Inside the write's transaction: still in review (an approval may have committed since the check). */
async function stillInReview(em: Em, m: VideoMatch): Promise<void> {
  // A shared row lock: an approval that wants to change the status waits for this edit to commit.
  const cur = await em.findOne(
    VideoMatchRow,
    { id: m.id as never },
    { lockMode: LockMode.PESSIMISTIC_READ },
  );
  if (!cur || cur.status !== "review") throw APIError.failedPrecondition(NOT_REVIEWABLE);
}

/** The match, for a coach, and only while it is in review. */
async function reviewable(a: Caller, id: string) {
  const { m } = await coachedMatch(a, id);
  if (m.status !== "review") throw APIError.failedPrecondition(NOT_REVIEWABLE);
  return m;
}

const auditEvent = (
  a: Caller,
  action: string,
  m: VideoMatch,
  e: { id: unknown; kind: string; tMs: number },
  key: string,
) =>
  recordAudit(a, a.tenantID, {
    action,
    scopePath: scopeOf(a),
    target: { type: "video_match", id: m.id, label: "match event", eventId: e.id as string },
    changes: [
      { field: "kind", after: e.kind, class: "internal" },
      { field: "tMs", after: e.tMs, class: "internal" },
    ],
    idempotencyKey: key,
  });

/** A match's events for the review timeline (any state the coach can read; edits need `review`). */
export const videoEvents = api(
  { expose: true, auth: true, method: "GET", path: "/video/matches/:id/events" },
  async ({ id }: { id: string }): Promise<VideoEventsWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await coachedMatch(a, id);
      return withTenant(await getOrm(), a, async (em) => {
        const events = await em.find(
          VideoEventRow,
          { matchId: m.id as never },
          { orderBy: { tMs: "asc" }, limit: LIST_CAP },
        );
        return {
          matchId: m.id,
          durationS: m.durationS ?? null,
          pitch:
            m.pitchLengthM != null && m.pitchWidthM != null
              ? { lengthM: m.pitchLengthM, widthM: m.pitchWidthM }
              : null,
          tracks: await ourTracks(em, m),
          events: events.map(eventWire),
          editable: m.status === "review",
        };
      });
    }),
);

/** Add an event the run missed. */
export const addVideoEvent = api(
  { expose: true, auth: true, method: "POST", path: "/video/matches/:id/events" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    kind: string;
    tMs: number;
    trackId?: string | null;
    xM: number;
    yM: number;
  }): Promise<VideoEventWire> =>
    guard(async () => {
      const a = await caller();
      const m = await reviewable(a, req.id);
      return once(a, `addVideoEvent:${m.id}`, req.idempotencyKey, async () => {
        const row = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const kind = checkKind(req.kind);
          const tMs = checkWhen(m, req.tMs);
          const xM = checkWhere(m, req.xM, "xM");
          const yM = checkWhere(m, req.yM, "yM");
          const trackId = await checkTrack(em, m, req.trackId);
          if ((await em.count(VideoEventRow, { matchId: m.id as never })) >= MAX_EVENTS)
            throw APIError.failedPrecondition(`A match holds at most ${MAX_EVENTS} events`);
          const job = await em.findOne(
            VideoJobRow,
            { matchId: m.id as never, status: "succeeded" },
            { orderBy: { createdAt: "desc" } },
          );
          if (!job) throw APIError.failedPrecondition(NOT_REVIEWABLE);
          const created = em.create(VideoEventRow, {
            id: newPublicId("videoEvent"),
            tenantId: a.tenantID as never,
            matchId: m.id,
            jobId: job.id,
            kind,
            tMs,
            trackId,
            xM,
            yM,
            confidence: 1,
            source: "coach_added",
            editedBy: a.userID as never,
            editedAt: new Date(),
          });
          await em.flush();
          return created;
        });
        await auditEvent(a, "video_event.added", m, row, req.idempotencyKey);
        return eventWire(row);
      });
    }),
);

/** Correct an event: its kind, time, track or position. At least one field. */
export const updateVideoEvent = api(
  { expose: true, auth: true, method: "PATCH", path: "/video/matches/:id/events/:eventId" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    eventId: string;
    kind?: string;
    tMs?: number;
    trackId?: string | null;
    xM?: number;
    yM?: number;
  }): Promise<VideoEventWire> =>
    guard(async () => {
      const a = await caller();
      const m = await reviewable(a, req.id);
      fromPublicId("videoEvent", req.eventId);
      if (
        req.kind === undefined &&
        req.tMs === undefined &&
        req.trackId === undefined &&
        req.xM === undefined &&
        req.yM === undefined
      )
        throw APIError.invalidArgument("Nothing to change");
      return once(a, `updateVideoEvent:${m.id}`, req.idempotencyKey, async () => {
        const row = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const e = await em.findOne(VideoEventRow, {
            id: req.eventId as never,
            matchId: m.id as never,
          });
          if (!e) throw APIError.notFound("event not found");
          if (req.kind !== undefined) e.kind = checkKind(req.kind);
          if (req.tMs !== undefined) e.tMs = checkWhen(m, req.tMs);
          if (req.xM !== undefined) e.xM = checkWhere(m, req.xM, "xM");
          if (req.yM !== undefined) e.yM = checkWhere(m, req.yM, "yM");
          if (req.trackId !== undefined) e.trackId = await checkTrack(em, m, req.trackId);
          e.confidence = 1;
          if (e.source === "detected") e.source = "coach_corrected";
          e.editedBy = a.userID as never;
          e.editedAt = new Date();
          await em.flush();
          return e;
        });
        await auditEvent(a, "video_event.corrected", m, row, req.idempotencyKey);
        return eventWire(row);
      });
    }),
);

/** Remove an event that was not real. */
export const removeVideoEvent = api(
  { expose: true, auth: true, method: "DELETE", path: "/video/matches/:id/events/:eventId" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    eventId: string;
  }): Promise<{ ok: true }> =>
    guard(async () => {
      const a = await caller();
      const m = await reviewable(a, req.id);
      fromPublicId("videoEvent", req.eventId);
      return once(a, `removeVideoEvent:${m.id}`, req.idempotencyKey, async () => {
        const gone = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const e = await em.findOne(VideoEventRow, {
            id: req.eventId as never,
            matchId: m.id as never,
          });
          if (!e) throw APIError.notFound("event not found");
          const kept = { id: e.id as string, kind: e.kind, tMs: e.tMs };
          await em.nativeDelete(VideoEventRow, { id: e.id as never });
          return kept;
        });
        await auditEvent(a, "video_event.removed", m, gone, req.idempotencyKey);
        return { ok: true as const };
      });
    }),
);
