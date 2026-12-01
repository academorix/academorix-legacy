import { fromPublicId, newPublicId, tryFromPublicId } from "@academorix/db";
import { sessionVideoRetainUntil } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { competition, config, files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import { runnerChoice, type CoachedFixture } from "../../match_analysis/services/access.service";
import { recordAudit } from "./audit-publish.function";
import { VideoMatchRow } from "../../../database/entities/entities";
import { inTenant, startWorkflow } from "../../match_analysis/services/pipeline.service";
import { runnerFor } from "../../match_analysis/services/runner.service";
import { choiceGates } from "../../match_analysis/functions/runner-choice.function";

/*
 * A session's recording filed as its match video (Cameras 2, ACA-2831; DPIA venue recorder addendum section 9).
 * Facilities asks when a recorded session has settled, as the person who switched recording on for it (a server-built
 * caller: the tenant from facilities' own rows, never from a client), with one camera's recording: the recorder's
 * files of the session, or a camera that streams itself's recording at the provider (a short-lived signed address).
 *
 * The session's fixture of our team comes from competition (`videoFixture`, by the match event scheduling linked to
 * it): a training session, a session of another pairing or another academy's is not a match (`not_a_match`), and
 * nothing is copied. Otherwise the fixture's match (made now when the coach has not opened one) gets the recording as
 * its `match_video`, copied server side by files into the private video store in the region, and the analysis starts
 * exactly as after an upload: the same runner choice, AI admission, Video Analytics allowance, consent snapshot
 * (`rosterConsent`, re-read at the worker's start), review and family rules. The raw copy goes 30 days after the
 * recording started (`sessionVideoRetainUntil`), never later because it was copied late. A match that already has a
 * video, or an upload under way, keeps it (`has_video`). While `video.analysis` is off for the academy nothing is
 * filed (`analysis_off`); facilities tries again later.
 */

/** What filing a session's video came to (a word facilities stores, never a name). */
export type SessionVideoOutcome =
  | "filed"
  | "analysis_off"
  | "not_a_match"
  | "has_video"
  | "busy"
  | "too_late"
  | "refused";

export interface SessionVideoAnswerWire {
  outcome: SessionVideoOutcome;
  /** The match the video was filed as (filed, has_video), else null. */
  matchId: string | null;
  /** Why it was refused, or why the analysis did not start after filing: a stable code, never a name or a message. */
  reason: string | null;
  /** How many of the recording's files went into the match video. */
  joined: number;
}

/** A filing that started this long ago and never finished is over (its copy failed with the process). */
const COPY_CLAIM_MS = 60 * 60_000;

/** Where the fixture's match stands for this filing: already has a video, a copy under way, or claimed now. */
interface MatchClaim {
  kind: "has_video" | "busy" | "claimed";
  matchId: string;
  /** Whether the match was made by this filing (audited as created). */
  made: boolean;
}

/** A copy of the session's recording is under way for this match (the coach's upload waits). */
export const copyUnderWay = (m: { copyStartedAt?: Date | null }, now = Date.now()): boolean =>
  !!m.copyStartedAt && now - m.copyStartedAt.getTime() < COPY_CLAIM_MS;

const answer = (
  outcome: SessionVideoOutcome,
  over: Partial<Omit<SessionVideoAnswerWire, "outcome">> = {},
): SessionVideoAnswerWire => ({ outcome, matchId: null, reason: null, joined: 0, ...over });

/** A refusal's stable code (the `code` field `coded` errors carry), else its kind. */
function reasonOf(e: unknown): string {
  if (!(e instanceof APIError)) return "unavailable";
  const details: unknown = e.details;
  if (
    details &&
    typeof details === "object" &&
    "fields" in details &&
    Array.isArray(details.fields)
  )
    for (const f of details.fields) {
      if (!f || typeof f !== "object" || !("field" in f) || !("message" in f)) continue;
      if (
        f.field === "code" &&
        typeof f.message === "string" &&
        /^[a-z0-9_]{1,80}$/.test(f.message)
      )
        return f.message;
    }
  return String(e.code);
}

export interface SessionVideoRequest {
  /** The recorded session (scheduling's event). */
  eventId: string;
  /** The camera whose recording it is (facilities' id; kept on the match so its pitch marks can follow). */
  cameraId: string;
  /** When the recording started (the raw copy goes 30 days later). */
  recordedAt: string;
  /** The recorder's files of the session (`venue_recording` slots), or none for a stream. */
  recordings?: { ownerId: string; fileId: string; startedAt: string }[];
  /** A camera that streams itself: the provider's short-lived signed download address (never kept). */
  streamUrl?: string;
}

/*
 * The two calls to other services live in helpers, not in the endpoint's handler: Encore's parser refuses a service
 * client named inside `typeof` within a handler ("invalid service client usage", which stops `encore gen client`).
 */

/** The session's fixture of our team (competition `videoFixture`), or null when the session is not a match. */
async function fixtureOfSession(a: AuthData, eventId: string) {
  let f: Awaited<ReturnType<typeof competition.videoFixture>>;
  try {
    f = await competition.videoFixture({ eventId }, { authData: a });
  } catch (e) {
    if (e instanceof APIError && e.code === "not_found") return null;
    throw e;
  }
  return f;
}

/** Copy the session's recording into the match's video slot: the recorder's files joined, or the stream's copy. */
async function copyRecording(a: AuthData, matchId: string, req: SessionVideoRequest) {
  let copied: Awaited<ReturnType<typeof files.fileStreamAsMatchVideo>>;
  if ((req.recordings ?? []).length > 0)
    copied = await files.fileRecordingsAsMatchVideo(
      { ownerId: matchId, recordings: req.recordings ?? [] },
      { authData: a },
    );
  else
    copied = await files.fileStreamAsMatchVideo(
      { ownerId: matchId, url: req.streamUrl ?? "" },
      { authData: a },
    );
  return copied;
}

export const fileSessionVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/video/session-videos",
    sensitive: true, // the request may carry the provider's short-lived signed download address
    tags: ["writes-as-caller"],
  },
  async (req: SessionVideoRequest): Promise<SessionVideoAnswerWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("event", req.eventId);
      fromPublicId("venueCamera", req.cameraId);
      const recordedAt = Date.parse(req.recordedAt);
      if (!Number.isFinite(recordedAt)) throw APIError.invalidArgument("recordedAt must be a date");
      const hasFiles = (req.recordings ?? []).length > 0;
      if (hasFiles === (typeof req.streamUrl === "string" && req.streamUrl.length > 0))
        throw APIError.invalidArgument("Send the recorder's files or a stream address");
      const on = await config.capabilityFlag({ key: "video.analysis" }, { authData: a }).then(
        (r) => r.on,
        () => false,
      );
      if (!on) return answer("analysis_off");
      const retainUntil = sessionVideoRetainUntil(recordedAt);
      if (retainUntil <= Date.now()) return answer("too_late");

      const f = await fixtureOfSession(a, req.eventId);
      if (!f) return answer("not_a_match");
      const fixture: CoachedFixture = {
        fixtureId: f.fixtureId,
        teamId: f.teamId,
        sportKey: f.sportKey,
        teamSide: f.ourSide,
        startsAt: f.startsAt,
        venue: f.venue,
        roster: f.roster.map((r) => ({ athleteId: r.athleteId, name: "", jersey: r.jersey })),
      };

      // The fixture's match (one per fixture and team), made now when the coach has not opened one; then the claim:
      // one filing at a time, never over a video or an upload under way.
      const claim = await inTenant(a.tenantID, async (em): Promise<MatchClaim> => {
        await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
          `video-match-of:${f.fixtureId}:${f.teamId}`,
        ]);
        let m = await em.findOne(VideoMatchRow, { fixtureId: f.fixtureId, teamId: f.teamId });
        let made = false;
        if (!m) {
          await em.execute(
            "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
            [fromPublicId("tenant", a.tenantID)],
          );
          m = em.create(VideoMatchRow, {
            id: newPublicId("videoMatch"),
            tenantId: a.tenantID,
            fixtureId: f.fixtureId,
            teamId: f.teamId,
            sportKey: f.sportKey,
            teamSide: f.ourSide,
            startsAt: new Date(f.startsAt),
            status: "awaiting_upload",
            videoState: "none",
            fileId: null,
            objectKey: null,
            durationS: null,
            pitchLengthM: null,
            pitchWidthM: null,
            uploadedAt: null,
            retentionUntil: null,
            source: "upload",
            sourceCameraId: null,
            sourceEventId: null,
            copyStartedAt: null,
            createdBy: a.userID,
            createdAt: new Date(),
            approvedBy: null,
            approvedAt: null,
          });
          made = true;
        }
        if (m.videoState !== "none" || m.fileId) {
          await em.flush();
          return { kind: "has_video", matchId: String(m.id), made };
        }
        if (copyUnderWay(m)) {
          await em.flush();
          return { kind: "busy", matchId: String(m.id), made };
        }
        m.copyStartedAt = new Date();
        m.sourceCameraId = req.cameraId;
        m.sourceEventId = req.eventId;
        await em.flush();
        return { kind: "claimed", matchId: String(m.id), made };
      });
      if (claim.made)
        await recordAudit(a, a.tenantID, {
          action: "video_match.created",
          scopePath: "",
          target: { type: "video_match", id: claim.matchId, label: "match video" },
          changes: [{ field: "fixtureId", after: f.fixtureId, class: "internal" }],
        });
      if (claim.kind === "has_video") return answer("has_video", { matchId: claim.matchId });
      if (claim.kind === "busy") return answer("busy", { matchId: claim.matchId });
      const matchId = claim.matchId;
      const release = () =>
        inTenant(a.tenantID, async (em) => {
          const m = await em.findOne(VideoMatchRow, { id: matchId });
          if (!m || m.videoState !== "none") return;
          m.copyStartedAt = null;
          m.sourceCameraId = null;
          m.sourceEventId = null;
          await em.flush();
        });

      // The runner first (as after an upload): anything but what may run is refused before anything is copied.
      let runner: ReturnType<typeof runnerFor>;
      try {
        const choice = await runnerChoice(a, "match");
        runner = runnerFor(choice.value, choiceGates(choice));
      } catch (e) {
        await release();
        return answer("refused", { matchId, reason: reasonOf(e) });
      }

      let copied: Awaited<ReturnType<typeof copyRecording>>;
      try {
        copied = await copyRecording(a, matchId, req);
      } catch (e) {
        await release();
        if (e instanceof APIError && e.code === "unavailable") throw e;
        return answer("refused", { matchId, reason: reasonOf(e) });
      }

      // Filed: the match points at the copy, unless a coach's upload got in meanwhile (theirs stays, ours goes).
      const filed = await inTenant(a.tenantID, async (em) => {
        await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
          `video-match-of:${f.fixtureId}:${f.teamId}`,
        ]);
        const m = await em.findOneOrFail(VideoMatchRow, { id: matchId });
        if (m.videoState !== "none" || m.fileId) return false;
        const now = new Date();
        m.fileId = copied.file.id;
        m.objectKey = copied.objectKey;
        m.videoState = "stored";
        m.uploadedAt = now;
        m.retentionUntil = new Date(retainUntil);
        m.source = "session_recording";
        m.copyStartedAt = null;
        await em.flush();
        return true;
      });
      if (!filed) {
        await files
          .purgeMatchVideo({ tenantId: a.tenantID, ownerId: matchId, fileId: copied.file.id })
          .catch(() => warn("video: a session copy that lost to an upload was not removed yet"));
        return answer("has_video", { matchId });
      }
      await recordAudit(a, a.tenantID, {
        action: "video_match.filed_from_session",
        scopePath: "",
        target: { type: "video_match", id: matchId, label: "match video" },
        changes: [
          { field: "eventId", after: req.eventId, class: "internal" },
          { field: "cameraId", after: req.cameraId, class: "internal" },
          { field: "files", after: copied.joined, class: "internal" },
          { field: "sizeBytes", after: copied.sizeBytes, class: "internal" },
          { field: "runner", after: runner.name, class: "internal" },
        ],
        dedupeKey: `video_match.filed_from_session:${matchId}:${req.eventId}`,
      });

      // The analysis starts as after an upload. A start that is refused (the AI switch, the budget, the allowance,
      // the open-job cap) leaves the video filed and the match failed, so its coach can press "Try again".
      try {
        await startWorkflow(a, matchId, fixture, runner, { firstJob: true });
      } catch (e) {
        const reason = reasonOf(e);
        await inTenant(a.tenantID, async (em) => {
          const m = await em.findOne(VideoMatchRow, { id: matchId });
          if (m && m.status === "awaiting_upload") {
            m.status = "failed";
            await em.flush();
          }
        });
        return answer("filed", { matchId, reason, joined: copied.joined });
      }
      return answer("filed", { matchId, joined: copied.joined });
    }),
);

/** Whether a match's camera id may be read (an id of the right kind), for the calibration hand-off. */
export const cameraIdOf = (m: { sourceCameraId?: string | null }): string | null =>
  m.sourceCameraId && tryFromPublicId("venueCamera", m.sourceCameraId) ? m.sourceCameraId : null;
