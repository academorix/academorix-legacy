import { newPublicId, withTenant } from "@academorix/db";
import {
  recordingGate,
  sessionForCamera,
  streamArmAction,
  type RecordingGateDecision,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { authAs } from "../../lib/synthetic-auth";
import { recordSystemAudit } from "./audit-publish";
import {
  SessionRecordingRow,
  StreamInputRow,
  StreamRetiredRow,
  StreamWindowRow,
  VenueCameraRow,
  type StreamInputRecord,
  type VenueCameraRecord,
} from "./entities";
import { getOrm } from "./orm";
import { dropKeys, recorderAcademies } from "./recorder-keys";
import { watchedSpaceIds } from "./recorder-rules";
import {
  camerasOn,
  gateNow,
  placesAndSessions,
  type RecorderPlace,
  type RecorderSession,
} from "./recorder-shared";
import type { CameraStreamProvider } from "./stream-provider";
import { streamProvider, streamProviderFor } from "./stream-provider-registry";

/*
 * The consent gate for cameras that stream themselves (ACA-2830, Cameras 1), decided on the server only:
 *   - every minute (the `facilities-stream-gate` cron), for every academy with cameras;
 *   - at once when a guardian withdraws a video consent (`safety.consent-changed`), when an athlete checks in
 *     (`attendance.member-checked-in`) or when a register is recorded (`attendance.attendance-recorded`): an athlete
 *     without consent arriving, or a consent going, stops recording within the handling of that event;
 *   - at once for one camera when a phone's Record is pressed or stopped, and when a camera is removed.
 * A camera records only a booked session in its space with recording switched on, only while the academy's Ops
 * switch and the platform kill switch are on, and only while every checked-in athlete has a current filming consent;
 * a phone only after a coach pressed Record for that session. Every read that fails holds (fails closed): a stop that
 * the provider refuses is tried again on the next tick and the window stays open until it succeeds.
 *
 * The caller every gate read acts through is built by the server: the academy from the camera's own row, the person
 * who added the camera as the user (answerable for it), no grants. Ids go into attendance and safety and only the
 * decision and its counts come back; nothing here keeps a name, a check-in or a consent answer.
 */

export const STREAM_ACTOR = "Camera consent gate";

/** The caller the gate's reads act through for an academy (no grants; the academy from the camera's row). */
export function gateCaller(tenantId: string, userId: string): AuthData {
  return authAs({ tenantID: tenantId, userID: userId, name: STREAM_ACTOR });
}

export interface RegateOutcome {
  armed: number;
  stopped: number;
  resumed: number;
  failed: number;
}

const NONE: RegateOutcome = { armed: 0, stopped: 0, resumed: 0, failed: 0 };

const holdWord = (d: RecordingGateDecision, sessionOver: boolean): string =>
  d.arm ? "session_over" : sessionOver ? "session_over" : d.hold;

async function auditGate(
  tenantId: string,
  cam: VenueCameraRecord,
  action: "camera.stream_armed" | "camera.stream_stopped",
  eventId: string,
  changes: { field: string; after: string | number }[],
  dedupe: string,
): Promise<void> {
  await recordSystemAudit(tenantId, STREAM_ACTOR, {
    action,
    scopePath: cam.scopePath,
    target: { type: "venue_camera", id: cam.id, eventId },
    changes: changes.map((c): { field: string; after: string | number; class: "internal" } => ({
      field: c.field,
      after: c.after,
      class: "internal",
    })),
    dedupeKey: dedupe,
  });
}

/** Close the open window of a camera (inside a transaction). */
async function closeWindow(
  em: EntityManager,
  cameraId: string,
  at: Date,
  reason: string,
): Promise<void> {
  await em.nativeUpdate(
    StreamWindowRow,
    { cameraId, stoppedAt: null },
    { stoppedAt: at, stopReason: reason.slice(0, 40) },
  );
}

/**
 * Apply the gate to one camera and its input now. `sessions` / `places` null means scheduling could not be read
 * (every camera then holds). Returns what was done.
 */
export async function regateOne(
  tenantId: string,
  provider: CameraStreamProvider,
  cam: VenueCameraRecord,
  input: StreamInputRecord,
  ctx: {
    auth: AuthData;
    switchesOn: boolean;
    places: readonly RecorderPlace[] | null;
    sessions: readonly RecorderSession[] | null;
    recordingOn: ReadonlySet<string>;
    now: number;
  },
): Promise<RegateOutcome> {
  const out = { ...NONE };
  const orm = await getOrm();
  const nowDate = new Date(ctx.now);
  const isPhone = cam.connection === "phone";
  let session: RecorderSession | null = null;
  let decision: RecordingGateDecision;
  if (cam.draftUntil !== null || cam.spaceId === null || cam.spaceId === undefined) {
    // A draft never records.
    decision = recordingGate({
      switchesOn: false,
      sessionId: null,
      recordingOn: false,
      checkedIn: null,
      consented: null,
    });
  } else if (!ctx.switchesOn) {
    decision = recordingGate({
      switchesOn: false,
      sessionId: null,
      recordingOn: false,
      checkedIn: null,
      consented: null,
    });
  } else if (ctx.places === null || ctx.sessions === null) {
    decision = { arm: false, hold: "unknown", missing: 0 };
  } else {
    const found = sessionForCamera(ctx.sessions, watchedSpaceIds(ctx.places, cam.spaceId), ctx.now);
    session = found ? (ctx.sessions.find((s) => s.id === found.id) ?? null) : null;
    decision = session
      ? await gateNow(ctx.auth, session.id, ctx.recordingOn.has(session.id), true)
      : recordingGate({
          switchesOn: true,
          sessionId: null,
          recordingOn: false,
          checkedIn: null,
          consented: null,
        });
  }
  // A phone's Record request lasts one session: it lapses once that session is no longer the one running.
  const requested =
    isPhone && input.recordEventId && session && session.id === input.recordEventId
      ? input.recordEventId
      : null;
  const action = streamArmAction(
    {
      armedEventId: input.armedEventId ?? null,
      disabledAt: input.disabledAt ? input.disabledAt.toISOString() : null,
    },
    decision,
    ctx.now,
    isPhone ? { requestedEventId: requested } : null,
  );
  try {
    if (action.do === "arm") {
      await provider.arm(input.inputRef);
      const checkedIn = decision.arm ? decision.checkedIn : 1;
      const won = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        // Guarded by the version this run read: a concurrent run (the cron and an event at once) that got there
        // first wins, and this one opens no second window.
        const n = await em.nativeUpdate(
          StreamInputRow,
          { id: input.id, version: input.version },
          {
            armedEventId: action.eventId,
            armedAt: nowDate,
            disabledAt: null,
            updatedAt: nowDate,
            version: input.version + 1,
          },
        );
        if (n === 0) return false;
        await closeWindow(em, cam.id, nowDate, "rearmed");
        em.create(StreamWindowRow, {
          id: newPublicId("cameraStreamWindow"),
          tenantId,
          scopeId: cam.scopeId,
          scopePath: cam.scopePath,
          cameraId: cam.id,
          eventId: action.eventId,
          armedAt: nowDate,
          stoppedAt: null,
          stopReason: null,
          checkedIn,
        });
        await em.flush();
        return true;
      });
      if (!won) return out;
      out.armed++;
      await auditGate(
        tenantId,
        cam,
        "camera.stream_armed",
        action.eventId,
        [
          { field: "checkedIn", after: checkedIn },
          { field: "connection", after: cam.connection },
        ],
        `camera.stream_armed:${cam.id}:${action.eventId}:${ctx.now}`,
      );
    } else if (action.do === "stop") {
      const was = input.armedEventId ?? "";
      const reason = holdWord(decision, !session || session.id !== was);
      await provider.stop(input.inputRef);
      const won = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const n = await em.nativeUpdate(
          StreamInputRow,
          { id: input.id, version: input.version },
          {
            armedEventId: null,
            armedAt: null,
            disabledAt: nowDate,
            updatedAt: nowDate,
            version: input.version + 1,
          },
        );
        if (n === 0) return false;
        await closeWindow(em, cam.id, nowDate, reason);
        return true;
      });
      // A concurrent run already stopped it (the provider stop above was a harmless repeat).
      if (!won) return out;
      out.stopped++;
      await auditGate(
        tenantId,
        cam,
        "camera.stream_stopped",
        was,
        [
          { field: "reason", after: reason },
          { field: "missing", after: decision.arm ? 0 : decision.missing },
        ],
        `camera.stream_stopped:${cam.id}:${was}:${ctx.now}`,
      );
    } else if (action.do === "resume") {
      await provider.resume(input.inputRef);
      await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.nativeUpdate(
          StreamInputRow,
          { id: input.id, version: input.version },
          { disabledAt: null, updatedAt: nowDate, version: input.version + 1 },
        ),
      );
      out.resumed++;
    }
  } catch (e) {
    // The provider refused (or the row write failed): nothing changes here, so a stop is tried again on the next
    // tick and its window stays open until it succeeds. The error names the operation only (no body, no key).
    out.failed++;
    error("camera stream gate step failed", {
      op: action.do,
      cameraId: cam.id,
      err: e instanceof Error ? e.message : "unknown",
    });
  }
  // Housekeeping: a lapsed Record request goes; the provider's connection answer is kept for the list.
  const connected = await provider.connected(input.inputRef).catch(() => null);
  const inRecorded = !!session && ctx.recordingOn.has(session.id);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const patch: Partial<{
      connected: boolean | null;
      checkedAt: Date;
      firstPictureAt: Date;
      recordEventId: null;
      recordAt: null;
    }> = { connected, checkedAt: nowDate };
    if (connected === true && !input.firstPictureAt) patch.firstPictureAt = nowDate;
    if (isPhone && input.recordEventId && !requested) {
      patch.recordEventId = null;
      patch.recordAt = null;
    }
    await em.nativeUpdate(StreamInputRow, { id: input.id }, patch);
    if (connected === true)
      await em.nativeUpdate(
        VenueCameraRow,
        { id: cam.id, offlineSince: { $ne: null } },
        { offlineSince: null, lastPictureAt: nowDate },
      );
    else if (inRecorded)
      await em.nativeUpdate(
        VenueCameraRow,
        { id: cam.id, offlineSince: null },
        {
          offlineSince: nowDate,
        },
      );
  });
  return out;
}

/** The academy's streaming cameras and their inputs (drafts included: they never arm, but their picture is read). */
async function streamingOf(
  tenantId: string,
  onlyCameraId: string | null,
): Promise<{ cam: VenueCameraRecord; input: StreamInputRecord }[]> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const cams = await em.find(
      VenueCameraRow,
      {
        connection: { $in: ["own_stream", "phone"] },
        removedAt: null,
        ...(onlyCameraId ? { id: onlyCameraId } : {}),
      },
      { filters: { scope: false } },
    );
    if (!cams.length) return [];
    const inputs = await em.find(StreamInputRow, { cameraId: { $in: cams.map((c) => c.id) } });
    const byCam = new Map(inputs.map((i) => [i.cameraId, i]));
    return cams.flatMap((cam) => {
      const input = byCam.get(cam.id);
      return input ? [{ cam, input }] : [];
    });
  });
}

/** Run the gate for an academy's streaming cameras now (or one camera of it). */
export async function regateAcademy(
  tenantId: string,
  onlyCameraId: string | null = null,
  now = Date.now(),
): Promise<RegateOutcome> {
  const list = await streamingOf(tenantId, onlyCameraId);
  const first = list[0];
  if (!first) return { ...NONE };
  const auth = gateCaller(tenantId, first.cam.createdBy);
  const switchesOn = await camerasOn(auth);
  let places: RecorderPlace[] | null = null;
  let sessions: RecorderSession[] | null = null;
  let recordingOn = new Set<string>();
  if (switchesOn) {
    try {
      const read = await placesAndSessions(auth, now - 12 * 3_600_000, now + 60_000);
      places = read.places;
      sessions = read.sessions;
      const ids = sessions.map((s) => s.id);
      if (ids.length) {
        const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
          em.find(
            SessionRecordingRow,
            { eventId: { $in: ids }, recordingOn: true },
            { filters: { scope: false } },
          ),
        );
        recordingOn = new Set(rows.map((r) => r.eventId));
      }
    } catch {
      places = null;
      sessions = null;
    }
  }
  const total = { ...NONE };
  for (const { cam, input } of list) {
    const provider = streamProviderFor(input.provider);
    if (!provider) {
      // The input's provider is not reachable here: nothing can be armed, and an armed one can't be stopped.
      if (input.armedEventId) {
        total.failed++;
        error("camera stream gate: provider unavailable for an armed input", { cameraId: cam.id });
      }
      continue;
    }
    const r = await regateOne(tenantId, provider, cam, input, {
      auth,
      switchesOn,
      places,
      sessions,
      recordingOn,
      now,
    });
    total.armed += r.armed;
    total.stopped += r.stopped;
    total.resumed += r.resumed;
    total.failed += r.failed;
  }
  return total;
}

/**
 * Stop and retire a camera's input (the camera was removed, or a new key replaced the input): recording stops at
 * once, the open window closes, and the input is kept switched off until its recordings reach the 30-day rule.
 */
export async function retireInput(
  tenantId: string,
  cam: { id: string },
  input: StreamInputRecord,
  reason: "removed" | "new_key",
  provider: CameraStreamProvider | null,
  alreadyStopped = false,
): Promise<void> {
  const at = new Date();
  if (provider && !alreadyStopped) await provider.stop(input.inputRef);
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    await closeWindow(em, cam.id, at, reason);
    em.create(StreamRetiredRow, {
      id: newPublicId("cameraStreamInput"),
      tenantId,
      cameraId: cam.id,
      provider: input.provider,
      inputRef: input.inputRef,
      retiredAt: at,
      reason,
    });
    await em.flush();
  });
}

/**
 * After a streaming camera was removed (`removeVenueCamera`): its input stops at once and is retired (recordings
 * follow the 30-day rule), and a phone's credential goes, so the phone can do nothing more.
 */
export async function afterStreamCameraRemoved(
  tenantId: string,
  cam: VenueCameraRecord,
): Promise<void> {
  if (cam.connection !== "own_stream" && cam.connection !== "phone") return;
  const input = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(StreamInputRow, { cameraId: cam.id }),
  );
  if (cam.connection === "phone") await dropKeys(tenantId, { cameraIds: [cam.id] });
  if (!input) return;
  const provider = streamProviderFor(input.provider);
  if (cam.draftUntil && !input.armedEventId && provider) {
    // A draft never recorded: its input goes at once.
    await provider.deleteInput(input.inputRef);
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.nativeDelete(StreamInputRow, { id: input.id }),
    );
    return;
  }
  if (!provider)
    error("camera removed while its stream provider is unavailable: input retired unstopped", {
      cameraId: cam.id,
    });
  await retireInput(tenantId, cam, input, "removed", provider);
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.nativeDelete(StreamInputRow, { id: input.id }),
  );
}

/** The cron: the gate for every academy with cameras, every minute. */
export const streamGateTick = api(
  { expose: false, method: "POST", path: "/internal/facilities/stream-gate" },
  async (): Promise<RegateOutcome & { academies: number }> => {
    if (!streamProvider()) return { ...NONE, academies: 0 };
    const total = { ...NONE, academies: 0 };
    for (const tenantId of await recorderAcademies()) {
      try {
        const r = await regateAcademy(tenantId);
        total.academies++;
        total.armed += r.armed;
        total.stopped += r.stopped;
        total.resumed += r.resumed;
        total.failed += r.failed;
      } catch (e) {
        total.failed++;
        error("camera stream gate failed for an academy", {
          err: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return total;
  },
);
