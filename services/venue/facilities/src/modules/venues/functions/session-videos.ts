import { newPublicId, withTenant } from "@academorix/db";
import {
  pickSessionSource,
  RECORDING_RETENTION_DAYS,
  RECORDING_SLACK_MS,
  SESSION_VIDEO_MAX_ATTEMPTS,
  sessionVideoReadiness,
  sessionVideoRetryAt,
  type SessionVideoSource,
  type SessionVideoState,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError } from "encore.dev/api";
import { error } from "encore.dev/log";
import { scheduling, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  ArmLeaseRow,
  RecorderRow,
  RecordingRow,
  SessionRecordingRow,
  SessionVideoRow,
  StreamInputRow,
  StreamRetiredRow,
  StreamWindowRow,
  VenueCameraRow,
  type RecordingRecord,
  type SessionVideoRecord,
  type StreamWindowRecord,
  type VenueCameraRecord,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { recorderAcademies } from "./recorder-keys";
import { camerasOn } from "./recorder-shared";
import type { ProviderRecording } from "./stream-provider";
import { streamProviderFor } from "./stream-provider-registry";

/*
 * A session's recording becomes its match video (Cameras 2, ACA-2831; DPIA venue recorder addendum section 9). Every
 * five minutes, for every academy with cameras (facilities' own rows, never a caller), each recorded session of the
 * last 30 days that has no decision yet is looked at once it is due:
 *
 *  - Settled? (`sessionVideoReadiness`): ten minutes after the session's end, nothing still recording it (a stream
 *    window open, a recorder file still uploading, an arm lease still running), no recorder of it still holding
 *    files; an offline recorder is waited for a day, then what arrived is filed.
 *  - Which camera (`pickSessionSource`): the one that recorded the most of the session, then the one that sees the
 *    most of the pitch (its pitch marks). A recorder camera's files of the session go together (files joins them); a
 *    camera that streams itself gives its longest finished recording at the provider made inside its windows.
 *  - Filed by video-analysis (`fileSessionVideo`), as the person who switched recording on for the session (else who
 *    added the camera): a server-built caller with no grants, the tenant from our rows. It copies the recording into
 *    the private video store in the region and runs the analysis exactly as on an uploaded file, consent rules
 *    unchanged (only what the consent gate let a camera record exists to file).
 *
 * The decision is kept per session (`camera_session_videos`: ids, words, times and counts). A training session, a
 * session that already has its video, or one nothing recorded is decided once; a refusal or an outage is tried
 * again later (`sessionVideoRetryAt`), at most SESSION_VIDEO_MAX_ATTEMPTS times and never after the recording is 30
 * days old. While the cameras switches are off for the academy nothing is filed. The provider's download address is
 * handed to the copy and kept nowhere.
 */

const SYSTEM = "Session recording";
const DAY = 86_400_000;
/** At most this many sessions are filed per academy in one run (the next run takes the rest). */
const PER_RUN = 40;
/** How long the provider's download address works (the copy starts at once). */
const LINK_TTL_S = 15 * 60;
/** A provider recording belongs to a window when it starts this close to it (the encoder connects late or early). */
const STREAM_SLACK_MS = RECORDING_SLACK_MS + 60_000;
/** A session's recording settles: look again in five minutes. */
const SETTLE_RETRY_MS = 5 * 60_000;
/** The provider is still making the download: look again in two minutes. */
const PREPARING_RETRY_MS = 2 * 60_000;

/** A decision that is never taken again. */
const FINAL: ReadonlySet<SessionVideoState> = new Set([
  "filed",
  "not_a_match",
  "has_video",
  "no_recording",
  "gave_up",
]);

export interface SessionVideosOutcome {
  filed: number;
  waiting: number;
  decided: number;
  failed: number;
}

const NONE: SessionVideosOutcome = { filed: 0, waiting: 0, decided: 0, failed: 0 };

/** Everything recorded of one session that the run read from our rows. */
interface Recorded {
  eventId: string;
  recordings: RecordingRecord[];
  windows: StreamWindowRecord[];
}

/** A source with what it takes to copy it. */
type Pick = SessionVideoSource &
  (
    | { kind: "recorder"; files: RecordingRecord[] }
    | { kind: "stream"; provider: string; recording: ProviderRecording }
  );

const caller = (tenantId: string, userId: string): AuthData =>
  authAs({ tenantID: tenantId, userID: userId, name: SYSTEM });

/** Upsert one session's decision (one row per session), and audit a final one. */
async function decide(
  tenantId: string,
  cam: VenueCameraRecord | undefined,
  eventId: string,
  d: {
    state: SessionVideoState;
    reason?: string | null;
    cameraId?: string | null;
    source?: "recorder" | "stream" | null;
    files?: number;
    pitchShare?: number | null;
    matchId?: string | null;
    attempted?: boolean;
    nextTryAt?: number | null;
  },
  now: number,
): Promise<SessionVideoRecord | null> {
  const row = await withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em: EntityManager) => {
      let r = await em.findOne(SessionVideoRow, { eventId }, { filters: { scope: false } });
      if (r && FINAL.has(toState(r.state))) return null;
      const at = new Date(now);
      if (!r) {
        if (!cam) return null;
        r = em.create(SessionVideoRow, {
          id: newPublicId("cameraSessionVideo"),
          tenantId,
          scopeId: cam.scopeId,
          scopePath: cam.scopePath,
          eventId,
          state: d.state,
          reason: null,
          cameraId: null,
          source: null,
          files: 0,
          pitchShare: null,
          matchId: null,
          attempts: 0,
          nextTryAt: null,
          decidedAt: null,
          version: 1,
          createdAt: at,
          updatedAt: at,
        });
      } else r.version += 1;
      r.state = d.state;
      r.reason = d.reason === undefined ? r.reason : (d.reason?.slice(0, 80) ?? null);
      if (d.cameraId !== undefined) r.cameraId = d.cameraId;
      if (d.source !== undefined) r.source = d.source;
      if (d.files !== undefined) r.files = d.files;
      if (d.pitchShare !== undefined) r.pitchShare = d.pitchShare;
      if (d.matchId !== undefined) r.matchId = d.matchId;
      if (d.attempted) r.attempts += 1;
      r.nextTryAt =
        d.nextTryAt === null || d.nextTryAt === undefined ? null : new Date(d.nextTryAt);
      if (FINAL.has(d.state)) {
        r.decidedAt = at;
        r.nextTryAt = null;
      }
      r.updatedAt = at;
      await em.flush();
      return r;
    },
  );
  if (row && FINAL.has(d.state))
    await recordSystemAudit(tenantId, SYSTEM, {
      action: "camera.session_video_decided",
      scopePath: row.scopePath,
      target: { type: "camera_session_video", id: row.id },
      changes: [
        { field: "eventId", after: eventId, class: "internal" },
        { field: "state", after: d.state, class: "internal" },
        { field: "reason", after: row.reason ?? null, class: "internal" },
        { field: "cameraId", after: row.cameraId ?? null, class: "internal" },
        { field: "files", after: row.files, class: "internal" },
      ],
      dedupeKey: `camera.session_video_decided:${row.id}`,
    });
  return row;
}

const STATES: readonly SessionVideoState[] = [
  "waiting",
  "filed",
  "not_a_match",
  "has_video",
  "no_recording",
  "held",
  "gave_up",
];
const toState = (s: string): SessionVideoState => STATES.find((x) => x === s) ?? "held";

/** A failed try: held for later, or given up after the last try or once the recording is too old to keep. */
function heldOrGaveUp(
  row: { attempts: number } | undefined,
  oldestAt: number,
  now: number,
): { state: SessionVideoState; nextTryAt: number | null } {
  const attempts = (row?.attempts ?? 0) + 1;
  const next = sessionVideoRetryAt(attempts, now);
  if (attempts >= SESSION_VIDEO_MAX_ATTEMPTS || next >= oldestAt + RECORDING_RETENTION_DAYS * DAY)
    return { state: "gave_up", nextTryAt: null };
  return { state: "held", nextTryAt: next };
}

/** A refusal's stable code (the `code` field), else its kind. */
function codeOf(e: unknown): string {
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

/** The finished provider recordings a streaming camera made inside its windows of the session, longest first. */
async function streamRecordings(
  tenantId: string,
  cameraId: string,
  windows: readonly StreamWindowRecord[],
): Promise<{ provider: string; recording: ProviderRecording }[]> {
  const [inputs, retired] = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => [
    await em.find(StreamInputRow, { cameraId }),
    await em.find(StreamRetiredRow, { cameraId }),
  ]);
  const out: { provider: string; recording: ProviderRecording }[] = [];
  for (const input of [...inputs, ...retired]) {
    const provider = streamProviderFor(input.provider);
    if (!provider) throw new Error("camera stream provider unavailable");
    for (const r of await provider.recordings(input.inputRef)) {
      if (!r.ready) continue;
      const at = r.createdAt.getTime();
      const inside = windows.some(
        (w) =>
          at >= w.armedAt.getTime() - STREAM_SLACK_MS &&
          at <= (w.stoppedAt ?? w.armedAt).getTime() + STREAM_SLACK_MS,
      );
      if (inside) out.push({ provider: input.provider, recording: r });
    }
  }
  const length = (r: ProviderRecording) => r.durationS ?? 0;
  return out.sort((a, b) => length(b.recording) - length(a.recording));
}

/** File the due recorded sessions of one academy (the cron's work per academy). */
export async function fileSessionVideosFor(
  tenantId: string,
  now = Date.now(),
): Promise<SessionVideosOutcome> {
  const out = { ...NONE };
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const since = new Date(now - RECORDING_RETENTION_DAYS * DAY);
  const read = await withTenant(orm, t, async (em) => {
    const recordings = await em.find(
      RecordingRow,
      { startedAt: { $gte: since }, status: { $in: ["stored", "uploading"] } },
      // Oldest first, and in a fixed order when two start together (the id, a time-ordered uuid):
      // the sessions a run takes (PER_RUN) and the order it asks in never depend on the planner.
      { filters: { scope: false }, orderBy: { startedAt: "asc", id: "asc" } },
    );
    const windows = await em.find(
      StreamWindowRow,
      { armedAt: { $gte: since } },
      { filters: { scope: false }, orderBy: { armedAt: "asc", id: "asc" } },
    );
    const eventIds = [
      ...new Set([...recordings.map((r) => r.eventId), ...windows.map((w) => w.eventId)]),
    ];
    const decided = eventIds.length
      ? await em.find(
          SessionVideoRow,
          { eventId: { $in: eventIds } },
          { filters: { scope: false } },
        )
      : [];
    return { recordings, windows, eventIds, decided };
  });
  const decidedBy = new Map(read.decided.map((d) => [String(d.eventId), d]));
  const due: Recorded[] = [];
  for (const eventId of read.eventIds) {
    const d = decidedBy.get(eventId);
    if (d && (FINAL.has(toState(d.state)) || (d.nextTryAt && d.nextTryAt.getTime() > now)))
      continue;
    due.push({
      eventId,
      recordings: read.recordings.filter((r) => r.eventId === eventId),
      windows: read.windows.filter((w) => w.eventId === eventId),
    });
    if (due.length >= PER_RUN) break;
  }
  if (!due.length) return out;

  const cameraIds = [
    ...new Set(due.flatMap((s) => [...s.recordings, ...s.windows].map((x) => x.cameraId))),
  ];
  const facts = await withTenant(orm, t, async (em) => {
    const cameras = await em.find(
      VenueCameraRow,
      { id: { $in: cameraIds } },
      { filters: { scope: false } },
    );
    const recorderIds = [
      ...new Set(due.flatMap((s) => s.recordings.map((r) => String(r.recorderId)))),
    ];
    const recorders = recorderIds.length
      ? await em.find(RecorderRow, { id: { $in: recorderIds } }, { filters: { scope: false } })
      : [];
    const eventIds = due.map((s) => s.eventId);
    const switches = await em.find(
      SessionRecordingRow,
      { eventId: { $in: eventIds } },
      { filters: { scope: false } },
    );
    const leases = await em.find(ArmLeaseRow, {
      eventId: { $in: eventIds },
      validUntil: { $gt: new Date(now) },
    });
    return { cameras, recorders, switches, leases };
  });
  const cameraOf = new Map(facts.cameras.map((c) => [String(c.id), c]));
  const anyCamera = facts.cameras[0];
  if (!anyCamera) return out;
  // The academy's switches: off, nothing is filed (the sessions stay due for when they are on).
  if (!(await camerasOn(caller(tenantId, anyCamera.createdBy)))) return out;

  // When each session ended (scheduling); a session it no longer has ends with its last recording.
  const ends = new Map<string, number>();
  try {
    const ids = due.map((s) => s.eventId);
    for (let i = 0; i < ids.length; i += 300) {
      const { sessions } = await scheduling.sessionsInfo(
        { eventIds: ids.slice(i, i + 300) },
        { authData: caller(tenantId, anyCamera.createdBy) },
      );
      for (const s of sessions) ends.set(s.event.id, Date.parse(s.event.endsAt));
    }
  } catch (e) {
    error("session videos: scheduling unavailable", {
      err: e instanceof Error ? e.message : "unknown",
    });
    return { ...out, failed: due.length };
  }

  for (const s of due) {
    try {
      const r = await fileOne(tenantId, s, {
        now,
        cameraOf,
        recorders: facts.recorders,
        setBy: facts.switches.find((x) => x.eventId === s.eventId)?.setBy ?? null,
        leased: facts.leases.some((l) => l.eventId === s.eventId),
        endsAt: ends.get(s.eventId) ?? null,
        prior: decidedBy.get(s.eventId),
      });
      out[r]++;
    } catch (e) {
      out.failed++;
      error("session videos: a session could not be filed yet", {
        eventId: s.eventId,
        err: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return out;
}

async function fileOne(
  tenantId: string,
  s: Recorded,
  ctx: {
    now: number;
    cameraOf: Map<string, VenueCameraRecord>;
    recorders: readonly { id: string; pendingUploads: number; revokedAt?: Date | null }[];
    setBy: string | null;
    leased: boolean;
    endsAt: number | null;
    prior: SessionVideoRecord | undefined;
  },
): Promise<keyof SessionVideosOutcome> {
  const { now } = ctx;
  const firstCam = ctx.cameraOf.get(
    String(s.recordings[0]?.cameraId ?? s.windows[0]?.cameraId ?? ""),
  );
  const lastEnd = Math.max(
    0,
    ...s.recordings.map((r) => r.endedAt.getTime()),
    ...s.windows.map((w) => (w.stoppedAt ?? w.armedAt).getTime()),
  );
  const oldest = Math.min(
    now,
    ...s.recordings.map((r) => r.startedAt.getTime()),
    ...s.windows.map((w) => w.armedAt.getTime()),
  );
  const stillRecording =
    ctx.leased ||
    s.windows.some((w) => !w.stoppedAt) ||
    s.recordings.some((r) => r.status === "uploading");
  const recorderIds = new Set(s.recordings.map((r) => String(r.recorderId)));
  const pendingUploads = ctx.recorders.some(
    (r) => recorderIds.has(String(r.id)) && !r.revokedAt && r.pendingUploads > 0,
  );

  // The sources: each recorder camera's stored files of the session; each streaming camera's longest recording.
  const sources: Pick[] = [];
  const byCamera = new Map<string, RecordingRecord[]>();
  for (const r of s.recordings)
    if (r.status === "stored" && r.fileId)
      byCamera.set(String(r.cameraId), [...(byCamera.get(String(r.cameraId)) ?? []), r]);
  for (const [cameraId, files] of byCamera) {
    const startedAt = Math.min(...files.map((f) => f.startedAt.getTime()));
    const endedAt = Math.max(...files.map((f) => f.endedAt.getTime()));
    sources.push({
      cameraId,
      kind: "recorder",
      startedAt,
      endedAt,
      pitchShare: ctx.cameraOf.get(cameraId)?.pitchShare ?? null,
      files,
    });
  }
  const windowsBy = new Map<string, StreamWindowRecord[]>();
  for (const w of s.windows)
    if (w.stoppedAt)
      windowsBy.set(String(w.cameraId), [...(windowsBy.get(String(w.cameraId)) ?? []), w]);
  for (const [cameraId, windows] of windowsBy) {
    const found = (await streamRecordings(tenantId, cameraId, windows))[0];
    if (!found) continue;
    const startedAt = found.recording.createdAt.getTime();
    const stopped = Math.max(...windows.map((w) => (w.stoppedAt ?? w.armedAt).getTime()));
    sources.push({
      cameraId,
      kind: "stream",
      startedAt,
      endedAt:
        found.recording.durationS !== null ? startedAt + found.recording.durationS * 1000 : stopped,
      pitchShare: ctx.cameraOf.get(cameraId)?.pitchShare ?? null,
      provider: found.provider,
      recording: found.recording,
    });
  }

  const readiness = sessionVideoReadiness({
    now,
    sessionEndsAt: ctx.endsAt ?? lastEnd,
    stillRecording,
    pendingUploads,
    sources: sources.length,
  });
  if (readiness === "wait") {
    await decide(
      tenantId,
      firstCam,
      s.eventId,
      { state: "waiting", nextTryAt: now + SETTLE_RETRY_MS },
      now,
    );
    return "waiting";
  }
  if (readiness === "nothing") {
    await decide(tenantId, firstCam, s.eventId, { state: "no_recording", reason: null }, now);
    return "decided";
  }
  const chosen = pickChosen(sources);
  if (!chosen) {
    await decide(tenantId, firstCam, s.eventId, { state: "no_recording", reason: null }, now);
    return "decided";
  }
  const cam = ctx.cameraOf.get(chosen.cameraId) ?? firstCam;
  const requestedBy = ctx.setBy ?? cam?.createdBy ?? firstCam?.createdBy;
  if (!requestedBy) return "failed";
  const base: { cameraId: string; source: "recorder" | "stream"; pitchShare: number | null } = {
    cameraId: chosen.cameraId,
    source: chosen.kind,
    pitchShare: chosen.pitchShare,
  };

  let streamUrl: string | undefined;
  if (chosen.kind === "stream") {
    const provider = streamProviderFor(chosen.provider);
    let link: string | null = null;
    try {
      if (!provider) throw new Error("camera stream provider unavailable");
      link = await provider.downloadLink(chosen.recording.uid, LINK_TTL_S);
    } catch {
      const next = heldOrGaveUp(ctx.prior, oldest, now);
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, ...next, reason: "provider_unavailable", attempted: true },
        now,
      );
      return next.state === "gave_up" ? "decided" : "failed";
    }
    if (!link) {
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, state: "waiting", reason: "preparing", nextTryAt: now + PREPARING_RETRY_MS },
        now,
      );
      return "waiting";
    }
    streamUrl = link;
  }

  let answer: Awaited<ReturnType<typeof video_analysis.fileSessionVideo>>;
  try {
    answer = await video_analysis.fileSessionVideo(
      {
        eventId: s.eventId,
        cameraId: chosen.cameraId,
        recordedAt: new Date(chosen.startedAt).toISOString(),
        ...(chosen.kind === "recorder"
          ? {
              recordings: chosen.files.flatMap((f) =>
                f.fileId
                  ? [{ ownerId: f.id, fileId: f.fileId, startedAt: f.startedAt.toISOString() }]
                  : [],
              ),
            }
          : { streamUrl }),
      },
      { authData: caller(tenantId, requestedBy) },
    );
  } catch (e) {
    const next = heldOrGaveUp(ctx.prior, oldest, now);
    await decide(
      tenantId,
      firstCam,
      s.eventId,
      { ...base, ...next, reason: codeOf(e), attempted: true },
      now,
    );
    return next.state === "gave_up" ? "decided" : "failed";
  }
  const files = chosen.kind === "recorder" ? answer.joined : 1;
  switch (answer.outcome) {
    case "filed":
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, state: "filed", files, matchId: answer.matchId, reason: answer.reason },
        now,
      );
      return "filed";
    case "not_a_match":
    case "has_video":
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, state: answer.outcome, matchId: answer.matchId, reason: null },
        now,
      );
      return "decided";
    case "too_late":
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, state: "gave_up", reason: "too_late" },
        now,
      );
      return "decided";
    case "busy":
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, state: "waiting", reason: "busy", nextTryAt: now + SETTLE_RETRY_MS },
        now,
      );
      return "waiting";
    case "analysis_off": {
      // Video analysis is off for the academy: try again in a few hours while the recording is kept.
      const next = now + 6 * 3_600_000;
      const tooOld = next >= oldest + RECORDING_RETENTION_DAYS * DAY;
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        tooOld
          ? { ...base, state: "gave_up", reason: "analysis_off" }
          : { ...base, state: "held", reason: "analysis_off", nextTryAt: next },
        now,
      );
      return tooOld ? "decided" : "waiting";
    }
    case "refused": {
      const next = heldOrGaveUp(ctx.prior, oldest, now);
      await decide(
        tenantId,
        firstCam,
        s.eventId,
        { ...base, ...next, reason: answer.reason ?? "refused", attempted: true },
        now,
      );
      return next.state === "gave_up" ? "decided" : "failed";
    }
  }
}

/** The domain's pick, mapped back to the source that carries what the copy needs. */
function pickChosen(sources: readonly Pick[]): Pick | null {
  const chosen = pickSessionSource(sources);
  return chosen ? (sources.find((x) => x.cameraId === chosen.cameraId) ?? null) : null;
}

/** The cron: file the due recorded sessions of every academy with cameras. */
export const sessionVideosTick = api(
  { expose: false, method: "POST", path: "/internal/facilities/session-videos" },
  async (): Promise<SessionVideosOutcome & { academies: number }> => {
    const total = { ...NONE, academies: 0 };
    for (const tenantId of await recorderAcademies()) {
      try {
        const r = await fileSessionVideosFor(tenantId);
        total.academies++;
        total.filed += r.filed;
        total.waiting += r.waiting;
        total.decided += r.decided;
        total.failed += r.failed;
      } catch (e) {
        total.failed++;
        error("session videos failed for an academy", {
          err: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return total;
  },
);
