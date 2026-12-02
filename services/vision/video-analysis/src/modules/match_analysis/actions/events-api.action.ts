// Academorix file contract:
// Purpose: the review timeline's endpoints: list a match's events, and let the coach add, correct and remove events while the analysis waits for review.
// Boundary: coach of the fixture's team only (competition's answer, as the caller); only while the match is in review; events tie to our side's tracks or to nobody, never to an athlete id; every change is audited with the event's kind and time words, never a name.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { videoPeriodAt } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "#lib/errors";
import { consentedAthletes, matchDataOn } from "../services/access.service";
import { caller, coachedMatch, once, scopeOf, type Caller } from "./api.action";
import { recordAudit } from "../../video_analysis/functions/audit-publish.function";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoEvent,
  type VideoMatch,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { reindexAfterChange } from "../../video_analysis/functions/search";
import { eventWire } from "../../video_analysis/functions/event-wire";
import {
  kindReason,
  trackIsOurs,
  trackShapeReason,
  whenReason,
  whereReason,
} from "../functions/events-rules.function";
import { VideoMatchPeriodRow } from "../../video_analysis/functions/match-data-entities";
import { eventDetailReason } from "../../video_analysis/functions/match-data-rules";
import { isOurs, matchResultFacts } from "../services/pipeline.service";
import type { VideoEventWire, VideoEventsWire } from "../../video_analysis/functions/wire.function";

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
 * A detected goal or save is a guess below the family floor (goals-saves.ts, G-10): the coach
 * confirms it with a correction that keeps its kind, and only confirmed or added ones count at
 * approval.
 */

export const MAX_EVENTS = 3000;
/** The timeline lists every event a match can hold, so a late event is never hidden from the coach. */
const LIST_CAP = MAX_EVENTS;
const REMOVED_CAP = 200;
/** Days a removed event can be brought back. */
export const REMOVED_EVENT_DAYS = 30;
/** Events removed since this time can still be brought back. */
const removedSince = (now = Date.now()) => new Date(now - REMOVED_EVENT_DAYS * 86_400_000);
const NOT_REVIEWABLE = "Events can be changed while the analysis waits for your review";

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** Our side's tracks of a match (the only tracks an event may name). */
export async function ourTracks(em: Em, m: VideoMatch) {
  const rows = await em.find(
    VideoTrackIdentityRow,
    { matchId: m.id as never },
    { orderBy: { trackId: "asc" } },
  );
  return rows
    .filter((t) => isOurs(m, t))
    .map((t) => ({ trackId: t.trackId, shirtNumber: t.shirtNumber ?? null }));
}

/**
 * Our side's tracks for the timeline: the shirt number, and the player's name only for a track the
 * coach linked to an athlete of the roster who still has a video consent (re-read now), like the
 * identities view. Never an athlete id.
 */
export async function playerTracks(
  em: Em,
  m: VideoMatch,
  roster: readonly { athleteId: string; name: string }[],
  consented: ReadonlySet<string>,
) {
  const names = new Map(roster.map((r) => [r.athleteId, r.name]));
  const rows = await em.find(
    VideoTrackIdentityRow,
    { matchId: m.id as never },
    { orderBy: { trackId: "asc" } },
  );
  return rows
    .filter((t) => isOurs(m, t))
    .map((t) => {
      const ath = (t.athleteId as string | null) ?? null;
      const named = ath !== null && consented.has(ath) && names.has(ath);
      return {
        trackId: t.trackId,
        shirtNumber: t.shirtNumber ?? null,
        name: named ? names.get(ath)! : null,
      };
    });
}

function checkWhen(m: VideoMatch, tMs: unknown): number {
  const why = whenReason(m.durationS, tMs);
  if (why) throw APIError.invalidArgument(why);
  return tMs as number;
}

function checkWhere(m: VideoMatch, v: unknown, axis: "xM" | "yM"): number {
  const why = whereReason(v, axis, axis === "xM" ? m.pitchLengthM : m.pitchWidthM);
  if (why) throw APIError.invalidArgument(why);
  return v as number;
}

/** The spot on the pitch: both numbers, or neither (null: counts, but has no spot on the heat map). */
function checkSpot(
  m: VideoMatch,
  x: unknown,
  y: unknown,
): { xM: number | null; yM: number | null } {
  const none = (v: unknown) => v === null || v === undefined;
  if (none(x) && none(y)) return { xM: null, yM: null };
  if (none(x) || none(y)) throw APIError.invalidArgument("A spot needs both xM and yM, or neither");
  return { xM: checkWhere(m, x, "xM"), yM: checkWhere(m, y, "yM") };
}

function checkKind(kind: unknown): string {
  const why = kindReason(kind);
  if (why) throw APIError.invalidArgument(why);
  return kind as string;
}

async function checkTrack(em: Em, m: VideoMatch, trackId: unknown): Promise<string | null> {
  if (trackId === null || trackId === undefined) return null;
  const shape = trackShapeReason(trackId);
  if (shape) throw APIError.invalidArgument(shape);
  if (!trackIsOurs(trackId as string, await ourTracks(em, m)))
    throw APIError.failedPrecondition("An event can only name a track of our side");
  return trackId as string;
}

const MATCH_DATA_OFF = "Match data is not on for this academy";

/** The match-data columns a coach's detail sets (all null for an event with none). */
interface DetailColumns {
  setPiece: string | null;
  outcome: string | null;
  receiverTrackId: string | null;
}

/** The set piece, outcome and receiver of an event, checked against its kind and our side's tracks. */
async function checkDetail(
  em: Em,
  m: VideoMatch,
  matchOn: boolean,
  kind: string,
  trackId: string | null,
  input: { setPiece?: string | null; outcome?: string | null; receiverTrackId?: string | null },
): Promise<DetailColumns> {
  const given = [input.setPiece, input.outcome, input.receiverTrackId].some(
    (v) => v !== undefined && v !== null,
  );
  if (!matchOn) {
    if (given) throw APIError.failedPrecondition(MATCH_DATA_OFF);
    return { setPiece: null, outcome: null, receiverTrackId: null };
  }
  const why = eventDetailReason(kind, input);
  if (why) throw APIError.invalidArgument(why);
  const receiver = input.receiverTrackId ?? null;
  if (receiver !== null) {
    if (!trackIsOurs(receiver, await ourTracks(em, m)))
      throw APIError.failedPrecondition("A pass can only be received by a track of our side");
    if (receiver === trackId) throw APIError.invalidArgument("A pass is not to its own passer");
  }
  return {
    setPiece: input.setPiece ?? null,
    outcome: input.outcome ?? null,
    receiverTrackId: receiver,
  };
}

/** A stored event with the match data of its old kind taken away (the kind was changed). */
function clearDetail(e: VideoEvent): void {
  e.setPiece = null;
  e.outcome = null;
  e.receiverTrackId = null;
  e.endXM = null;
  e.endYM = null;
  e.direction = null;
  e.pressers = null;
  e.detailConfidence = null;
}

/** The period a moment of the video falls in, from the match's marked periods (null: none or between). */
async function periodOf(em: Em, m: VideoMatch, tMs: number): Promise<number | null> {
  const periods = await em.find(
    VideoMatchPeriodRow,
    { matchId: m.id },
    { orderBy: { idx: "asc" } },
  );
  return videoPeriodAt(
    periods.map((p) => ({ index: p.idx, startMs: p.startMs, endMs: p.endMs })),
    tMs,
  );
}

/** Inside the write's transaction: still in review (an approval may have committed since the check). */
export async function stillInReview(em: Em, m: VideoMatch): Promise<void> {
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
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches/:id/events" },
  async ({ id }: { id: string }): Promise<VideoEventsWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatch(a, id);
      const consented = await consentedAthletes(
        a,
        fixture.roster.map((r) => r.athleteId),
      );
      return withTenant(await getOrm(), a, async (em) => {
        const tracks = await playerTracks(em, m, fixture.roster, consented);
        const events = await em.find(
          VideoEventRow,
          { matchId: m.id as never, removedAt: null },
          { orderBy: { tMs: "asc" }, limit: LIST_CAP },
        );
        const removed = await em.find(
          VideoEventRow,
          { matchId: m.id as never, removedAt: { $gte: removedSince() } },
          { orderBy: { removedAt: "desc" }, limit: REMOVED_CAP },
        );
        const matchOn = await matchDataOn(a);
        return {
          matchId: m.id,
          durationS: m.durationS ?? null,
          pitch:
            m.pitchLengthM != null && m.pitchWidthM != null
              ? { lengthM: m.pitchLengthM, widthM: m.pitchWidthM }
              : null,
          tracks,
          events: events.map((e) => eventWire(e, m.teamSide, matchOn)),
          removed: removed.map((e) => ({
            ...eventWire(e, m.teamSide, matchOn),
            removedAt: e.removedAt?.toISOString() ?? null,
          })),
          editable: m.status === "review",
          // `sample` and `processedIn` of the run whose result these events are.
          ...(await matchResultFacts(em, m.id)),
        };
      });
    }),
);

/** Add an event the run missed. */
export const addVideoEvent = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/matches/:id/events" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    kind: string;
    tMs: number;
    trackId?: string | null;
    /** The spot on the pitch, both or neither (an event without a spot has none on the heat map). */
    xM?: number | null;
    yM?: number | null;
    /** A set piece's type (`video.analysis.matchData`; required for a set piece). */
    setPiece?: string | null;
    /** A pass: complete | incomplete. A set piece: retained | lost | shot (`video.analysis.matchData`). */
    outcome?: string | null;
    /** A pass's receiver: a track of our side (`video.analysis.matchData`). */
    receiverTrackId?: string | null;
  }): Promise<VideoEventWire> =>
    guard(async () => {
      const a = await caller();
      const m = await reviewable(a, req.id);
      const matchOn = await matchDataOn(a);
      return once(a, `addVideoEvent:${m.id}`, req.idempotencyKey, async () => {
        const row = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const kind = checkKind(req.kind);
          const tMs = checkWhen(m, req.tMs);
          const spot = checkSpot(m, req.xM, req.yM);
          const trackId = await checkTrack(em, m, req.trackId);
          const detail = await checkDetail(em, m, matchOn, kind, trackId, req);
          if (
            (await em.count(VideoEventRow, { matchId: m.id as never, removedAt: null })) >=
            MAX_EVENTS
          )
            throw APIError.failedPrecondition(`A match holds at most ${MAX_EVENTS} events`);
          const job = await em.findOne(
            VideoJobRow,
            { matchId: m.id as never, kind: "match", status: "succeeded" },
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
            xM: spot.xM,
            yM: spot.yM,
            confidence: 1,
            source: "coach_added",
            editedBy: a.userID as never,
            editedAt: new Date(),
            removedAt: null,
            removedBy: null,
            ...detail,
            // The coach's own event is in a period when periods are marked, and ours when it names one of ours.
            period: matchOn ? await periodOf(em, m, tMs) : null,
            side: matchOn && trackId !== null ? m.teamSide : null,
          });
          await em.flush();
          return created;
        });
        await auditEvent(a, "video_event.added", m, row, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { events: [String(row.id)] });
        return eventWire(row, m.teamSide, matchOn);
      });
    }),
);

/** Correct an event: its kind, time, track or position. At least one field. */
export const updateVideoEvent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/video/matches/:id/events/:eventId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    eventId: string;
    kind?: string;
    tMs?: number;
    trackId?: string | null;
    /** A number sets the spot, null clears it, absent leaves it. Both together. */
    xM?: number | null;
    yM?: number | null;
    /** Match data (`video.analysis.matchData`): a set piece's type, an outcome, a pass's receiver. */
    setPiece?: string | null;
    outcome?: string | null;
    receiverTrackId?: string | null;
  }): Promise<VideoEventWire> =>
    guard(async () => {
      const a = await caller();
      const m = await reviewable(a, req.id);
      const matchOn = await matchDataOn(a);
      fromPublicId("videoEvent", req.eventId);
      if (
        req.kind === undefined &&
        req.tMs === undefined &&
        req.trackId === undefined &&
        req.xM === undefined &&
        req.yM === undefined &&
        req.setPiece === undefined &&
        req.outcome === undefined &&
        req.receiverTrackId === undefined
      )
        throw APIError.invalidArgument("Nothing to change");
      return once(a, `updateVideoEvent:${m.id}`, req.idempotencyKey, async () => {
        const row = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const e = await em.findOne(VideoEventRow, {
            id: req.eventId as never,
            matchId: m.id as never,
            removedAt: null,
          });
          if (!e) throw APIError.notFound("event not found");
          const kindBefore = e.kind;
          if (req.kind !== undefined) e.kind = checkKind(req.kind);
          if (req.tMs !== undefined) e.tMs = checkWhen(m, req.tMs);
          if (req.xM !== undefined || req.yM !== undefined) {
            const spot = checkSpot(m, req.xM ?? null, req.yM ?? null);
            e.xM = spot.xM;
            e.yM = spot.yM;
          }
          if (req.trackId !== undefined) e.trackId = await checkTrack(em, m, req.trackId);
          // A new kind drops the match data that belonged to the old one (whether or not the flag is
          // on: it must not come back wrong later); the request may set it again.
          if (e.kind !== kindBefore) clearDetail(e);
          if (matchOn) {
            const detail = await checkDetail(em, m, matchOn, e.kind, e.trackId ?? null, {
              setPiece: req.setPiece === undefined ? e.setPiece : req.setPiece,
              outcome: req.outcome === undefined ? e.outcome : req.outcome,
              receiverTrackId:
                req.receiverTrackId === undefined ? e.receiverTrackId : req.receiverTrackId,
            });
            Object.assign(e, detail);
            if (req.tMs !== undefined) e.period = await periodOf(em, m, e.tMs);
            if (e.trackId !== null && e.trackId !== undefined) e.side = m.teamSide;
          } else if (
            req.setPiece !== undefined ||
            req.outcome !== undefined ||
            req.receiverTrackId !== undefined
          )
            throw APIError.failedPrecondition(MATCH_DATA_OFF);
          e.confidence = 1;
          if (e.detailConfidence != null) e.detailConfidence = 1;
          if (e.source === "detected") e.source = "coach_corrected";
          e.editedBy = a.userID as never;
          e.editedAt = new Date();
          await em.flush();
          return e;
        });
        await auditEvent(a, "video_event.corrected", m, row, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { events: [String(row.id)] });
        return eventWire(row, m.teamSide, matchOn);
      });
    }),
);

/** Remove an event that was not real. It stays 30 days, hidden from every read and count, so it can come back. */
export const removeVideoEvent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/video/matches/:id/events/:eventId",
  },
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
            removedAt: null,
          });
          if (!e) throw APIError.notFound("event not found");
          e.removedAt = new Date();
          e.removedBy = a.userID as never;
          await em.flush();
          return { id: e.id as string, kind: e.kind, tMs: e.tMs };
        });
        await auditEvent(a, "video_event.removed", m, gone, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { events: [gone.id] });
        return { ok: true as const };
      });
    }),
);

/** Bring back an event removed in the last 30 days (the Undo of a removal). */
export const restoreVideoEvent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/events/:eventId/restore",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    eventId: string;
  }): Promise<VideoEventWire> =>
    guard(async () => {
      const a = await caller();
      const m = await reviewable(a, req.id);
      const matchOn = await matchDataOn(a);
      fromPublicId("videoEvent", req.eventId);
      return once(a, `restoreVideoEvent:${m.id}`, req.idempotencyKey, async () => {
        const row = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const e = await em.findOne(VideoEventRow, {
            id: req.eventId as never,
            matchId: m.id as never,
            // Only inside the 30 days: an older one is as good as gone (the retention cron deletes it).
            removedAt: { $gte: removedSince() },
          });
          if (!e) throw APIError.notFound("event not found");
          if (
            (await em.count(VideoEventRow, { matchId: m.id as never, removedAt: null })) >=
            MAX_EVENTS
          )
            throw APIError.failedPrecondition(`A match holds at most ${MAX_EVENTS} events`);
          e.removedAt = null;
          e.removedBy = null;
          await em.flush();
          return e;
        });
        await auditEvent(a, "video_event.restored", m, row, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { events: [String(row.id)] });
        return eventWire(row, m.teamSide, matchOn);
      });
    }),
);
