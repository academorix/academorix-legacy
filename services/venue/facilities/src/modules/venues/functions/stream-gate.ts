import { newPublicId, withTenant } from "@academorix/db";
import {
  recordingGate,
  sessionForCamera,
  streamArmAction,
  type RecordingGateDecision,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { getArmIntentOrm } from "./arm-intent-orm";
import { recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  SessionRecordingRow,
  StreamArmIntentRow,
  StreamInputRow,
  StreamRetiredRow,
  StreamWindowRow,
  VenueCameraRow,
  type StreamInputRecord,
  type VenueCameraRecord,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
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
 * The provider and the rows never drift apart (DPIA addendum section 8, S2): every change to an input (a gate step, a
 * phone's Record or Stop, a removal) takes that input's row lock and writes its rows in the transaction that holds the
 * provider call, and an arm lands only while the input is unchanged since its run read it (`applyGateStep`). Before the
 * provider is asked to record, a write-ahead marker of the arm is committed on its own (`camera_stream_arm_intents`,
 * through its own connection pool, so a step holding a lock never waits on the pool the runs queued behind that lock
 * fill), and the transaction that writes the arm into the rows deletes it: whatever fails after the provider took the
 * arm (its answer, the rows, the undo's own write, the undo's stop), the marker stays and the next step sends a stop before
 * anything else. An arm the provider may have taken while its answer failed is switched off again at once (`undoArm`). A removed camera's input is
 * stopped before it is retired; while the provider refuses, every run tries again.
 *
 * The caller every gate read acts through is built by the server: the academy from the camera's own row, the person
 * who added the camera as the user (answerable for it), no grants. Ids go into attendance and safety and only the
 * decision and its counts come back; nothing here keeps a name, a check-in or a consent answer.
 */

export const STREAM_ACTOR = "Camera consent gate";

/** The stop reason of a stop an arm behind the rows left owed (`undoArm`). */
const STOP_OWED = "stop_owed";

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
    // An owed stop ended no session in the rows: the target then names the camera only.
    target: eventId
      ? { type: "venue_camera", id: cam.id, eventId }
      : { type: "venue_camera", id: cam.id },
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

/** What one gate run read and decided for a camera, before it touches the provider. */
export interface GateStep {
  /** The input as this run read it, before any of its gate reads began: its version guards an arm. */
  input: StreamInputRecord;
  decision: RecordingGateDecision;
  /** The session running in the camera's space now, or null. */
  sessionId: string | null;
  now: number;
  /**
   * A run started by something that can make a recording stop (a consent change, a check-in, a register mark): it
   * moves the input's version on even when it changes nothing, so an arm decided on reads older than it can't land.
   */
  urgent: boolean;
}

/** What a gate step did (`gone`: the input was retired meanwhile). */
export interface GateStepResult {
  done: "arm" | "stop" | "resume" | "keep" | "gone";
  /** The session armed, or the one a stop ended ("" for none). */
  eventId: string;
  reason: string;
  checkedIn: number;
  inputRef: string;
  /** The phone's Record request as the step found it, and whether it still stands. */
  recordEventId: string | null;
  requested: string | null;
}

const lockInput = (em: EntityManager, id: string) =>
  em.findOne(StreamInputRow, { id }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });

/**
 * Commit the write-ahead marker of an arm (its own transaction) while the step holds the input's row lock. It goes
 * through the marker's own pool (`arm-intent-orm.ts`), never the pool the step's lock holds a connection from: a burst
 * of runs queued on that lock can fill the gate's pool, and the lock holder must still finish. The table has no foreign
 * key to the input, so this insert never waits on the lock the step itself holds. Throws when it can't be written (no
 * marker connection within the acquire timeout included): the arm is then never sent.
 */
async function writeArmIntent(
  tenantId: string,
  input: { id: string; cameraId: string; inputRef: string },
  eventId: string,
  at: Date,
): Promise<void> {
  await withTenant(await getArmIntentOrm(), { tenantID: tenantId }, async (em) => {
    em.create(StreamArmIntentRow, {
      id: input.id,
      tenantId,
      cameraId: input.cameraId,
      inputRef: input.inputRef,
      eventId,
      writtenAt: at,
    });
    await em.flush();
  });
}

/**
 * Carry out one gate decision on a camera's input, under that input's row lock and in one transaction with the rows
 * it writes, so the provider and the rows can't drift apart:
 *   - gate steps on one input run one at a time (the cron, an event's run, a phone's press and a removal all take the
 *     lock), and each decides its action again from the row as it is once it holds the lock;
 *   - an arm lands only while the input is unchanged since this run read it: anything that moved it on since (another
 *     step, a phone's Record or Stop, an urgent run that changed nothing) may stand on newer reads (a consent withdrawn,
 *     an athlete checked in), so this run holds and the next one decides on fresh reads. A stop always lands;
 *   - a provider call that fails rolls the rows back (a refused stop leaves the input armed in the rows and is tried
 *     again by the next run); an arm that failed (it may still have reached the provider) or that the rows then fail
 *     to take is switched off again at the provider, and owed to the next step when that stop fails (`undoArm`);
 *   - an arm is written ahead: its marker is committed before the provider is asked, and deleted only with the arm in
 *     the rows, so even when the rows, the undo's write and the undo's stop all fail the next step still owes a stop.
 */
export async function applyGateStep(
  tenantId: string,
  provider: CameraStreamProvider,
  cam: VenueCameraRecord,
  step: GateStep,
): Promise<GateStepResult> {
  const orm = await getOrm();
  const nowDate = new Date(step.now);
  const isPhone = cam.connection === "phone";
  const armed: { ref: string; at: Date | null } = { ref: "", at: null };
  try {
    return await withTenant(orm, { tenantID: tenantId }, async (em): Promise<GateStepResult> => {
      const fresh = await lockInput(em, step.input.id);
      if (!fresh)
        return {
          done: "gone",
          eventId: "",
          reason: "",
          checkedIn: 0,
          inputRef: step.input.inputRef,
          recordEventId: null,
          requested: null,
        };
      // Only a step holding this lock writes or deletes a marker, so one found here is from a step that ended: its arm
      // never reached the rows and the provider may be recording, so a stop goes first (the stop deletes the marker; a
      // marker left from an input reference a new key replaced costs one stop of the new input, never a recording).
      const intentOwed =
        (await em.findOne(StreamArmIntentRow, { id: fresh.id }, { refresh: true })) !== null;
      const recordEventId = fresh.recordEventId ?? null;
      // A phone's Record request lasts one session: it lapses once that session is no longer the one running.
      const requested =
        isPhone && recordEventId !== null && step.sessionId === recordEventId
          ? recordEventId
          : null;
      let action = streamArmAction(
        {
          armedEventId: fresh.armedEventId ?? null,
          disabledAt: fresh.disabledAt ? fresh.disabledAt.toISOString() : null,
          stopOwed: !!fresh.stopOwedAt || intentOwed,
        },
        step.decision,
        step.now,
        isPhone ? { requestedEventId: requested } : null,
      );
      if (action.do === "arm" && fresh.version !== step.input.version) action = { do: "keep" };
      const base = { inputRef: fresh.inputRef, recordEventId, requested };
      if (action.do === "arm") {
        // Write-ahead: the marker is committed before the provider hears of the arm, and only this transaction (with
        // the arm in the rows) deletes it. When the marker can't be written the arm is never sent.
        await writeArmIntent(tenantId, fresh, action.eventId, nowDate);
        armed.at = nowDate;
        // Set before the call: the provider can take the arm and still answer with an error (a timeout, a 5xx, a
        // dropped connection), and then it must be switched off again like any arm the rows did not take.
        armed.ref = fresh.inputRef;
        await provider.arm(fresh.inputRef);
        const checkedIn = step.decision.arm ? step.decision.checkedIn : 1;
        await em.nativeUpdate(
          StreamInputRow,
          { id: fresh.id },
          {
            armedEventId: action.eventId,
            armedAt: nowDate,
            disabledAt: null,
            stopOwedAt: null,
            updatedAt: nowDate,
            version: fresh.version + 1,
          },
        );
        await em.nativeDelete(StreamArmIntentRow, { id: fresh.id, writtenAt: nowDate });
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
        return { ...base, done: "arm", eventId: action.eventId, reason: "", checkedIn };
      }
      if (action.do === "stop") {
        const was = fresh.armedEventId ?? "";
        // Nothing armed in the rows: the stop an arm behind the rows left owed.
        const reason = was ? holdWord(step.decision, step.sessionId !== was) : STOP_OWED;
        await provider.stop(fresh.inputRef);
        await em.nativeUpdate(
          StreamInputRow,
          { id: fresh.id },
          {
            armedEventId: null,
            armedAt: null,
            disabledAt: nowDate,
            stopOwedAt: null,
            updatedAt: nowDate,
            version: fresh.version + 1,
          },
        );
        // The stop pays any arm a marker left behind.
        await em.nativeDelete(StreamArmIntentRow, { id: fresh.id });
        await closeWindow(em, cam.id, nowDate, reason);
        return { ...base, done: "stop", eventId: was, reason, checkedIn: 0 };
      }
      if (action.do === "resume") {
        await provider.resume(fresh.inputRef);
        await em.nativeUpdate(
          StreamInputRow,
          { id: fresh.id },
          { disabledAt: null, updatedAt: nowDate, version: fresh.version + 1 },
        );
        return { ...base, done: "resume", eventId: "", reason: "", checkedIn: 0 };
      }
      if (step.urgent)
        await em.nativeUpdate(StreamInputRow, { id: fresh.id }, { version: fresh.version + 1 });
      return { ...base, done: "keep", eventId: "", reason: "", checkedIn: 0 };
    });
  } catch (e) {
    // The provider may have taken the arm but the rows did not: switch it off again, so the rows never say less than
    // it does, and when that fails too the next step sends the stop before anything else.
    if (armed.ref) await undoArm(tenantId, cam.id, step.input.id, armed.ref, armed.at, provider);
    throw e;
  }
}

/**
 * Undo an arm the rows did not take, after the step's transaction rolled back: the stop is also written down as owed
 * in its own transaction, then sent, and the debt and the arm's write-ahead marker are cleared only once the provider
 * took it (the input then counts as switched off, so it is switched on again, unrecorded, after the pause). A stop that
 * fails leaves the debt, and the next gate step on the input (every minute at the latest) sends it first
 * (`streamArmAction`). The marker was committed before the arm was sent, so the debt stands even when the database
 * failing under the step also fails this write: the provider never stays armed behind the rows with nothing left to
 * stop it. Errors name the operation only.
 */
async function undoArm(
  tenantId: string,
  cameraId: string,
  inputId: string,
  inputRef: string,
  intentAt: Date | null,
  provider: CameraStreamProvider,
): Promise<void> {
  const orm = await getOrm();
  const owedAt = new Date();
  const why = (err: unknown) => (err instanceof Error ? err.message : "unknown");
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.nativeUpdate(
      StreamInputRow,
      { id: inputId, inputRef },
      { stopOwedAt: owedAt, updatedAt: owedAt },
    ),
  ).catch((err: unknown) =>
    error("camera stream gate could not write down an owed stop", { cameraId, err: why(err) }),
  );
  try {
    await provider.stop(inputRef);
  } catch (err) {
    error("camera stream gate could not undo an arm: the next step stops it", {
      cameraId,
      err: why(err),
    });
    return;
  }
  // Only the debt and the marker this undo's step wrote, and only while nothing is armed in the rows (a later step owns
  // anything newer).
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.nativeUpdate(
      StreamInputRow,
      { id: inputId, inputRef, stopOwedAt: owedAt, armedEventId: null },
      { stopOwedAt: null, disabledAt: owedAt },
    );
    if (intentAt)
      await em.nativeDelete(StreamArmIntentRow, { id: inputId, inputRef, writtenAt: intentAt });
  }).catch((err: unknown) =>
    error("camera stream gate could not clear a paid stop: the next step sends it again", {
      cameraId,
      err: why(err),
    }),
  );
}

/**
 * Apply the gate to one camera and its input now. `sessions` / `places` null means scheduling could not be read
 * (every camera then holds). `input` must have been read before the gate's reads began. Returns what was done.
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
    urgent: boolean;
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
  let step: GateStepResult | null = null;
  try {
    step = await applyGateStep(tenantId, provider, cam, {
      input,
      decision,
      sessionId: session ? session.id : null,
      now: ctx.now,
      urgent: ctx.urgent,
    });
  } catch (e) {
    // The provider refused (or the row write failed): the rows are as they were, so a stop is tried again on the next
    // run and its window stays open until it succeeds. The error names the operation only (no body, no key).
    out.failed++;
    error("camera stream gate step failed", {
      cameraId: cam.id,
      err: e instanceof Error ? e.message : "unknown",
    });
  }
  if (step?.done === "gone") return out;
  if (step?.done === "arm") {
    out.armed++;
    await auditGate(
      tenantId,
      cam,
      "camera.stream_armed",
      step.eventId,
      [
        { field: "checkedIn", after: step.checkedIn },
        { field: "connection", after: cam.connection },
      ],
      `camera.stream_armed:${cam.id}:${step.eventId}:${ctx.now}`,
    );
  } else if (step?.done === "stop") {
    out.stopped++;
    await auditGate(
      tenantId,
      cam,
      "camera.stream_stopped",
      step.eventId,
      [
        { field: "reason", after: step.reason },
        { field: "missing", after: decision.arm ? 0 : decision.missing },
      ],
      `camera.stream_stopped:${cam.id}:${step.eventId}:${ctx.now}`,
    );
  } else if (step?.done === "resume") {
    out.resumed++;
  }
  // Housekeeping: a lapsed Record request goes; the provider's connection answer is kept for the list.
  const inputRef = step ? step.inputRef : input.inputRef;
  const connected = await provider.connected(inputRef).catch(() => null);
  const inRecorded = !!session && ctx.recordingOn.has(session.id);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const patch: Partial<{ connected: boolean | null; checkedAt: Date; firstPictureAt: Date }> = {
      connected,
      checkedAt: nowDate,
    };
    if (connected === true && !input.firstPictureAt) patch.firstPictureAt = nowDate;
    await em.nativeUpdate(StreamInputRow, { id: input.id }, patch);
    // Only the request this run saw lapse: a newer press meanwhile is left alone.
    if (isPhone && step && step.recordEventId !== null && step.requested === null)
      await em.nativeUpdate(
        StreamInputRow,
        { id: input.id, recordEventId: step.recordEventId },
        { recordEventId: null, recordAt: null },
      );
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

interface StreamingCamera {
  cam: VenueCameraRecord;
  input: StreamInputRecord;
}

/**
 * The academy's streaming cameras with an input, read before any gate read (their versions guard an arm): `live`
 * (drafts included: they never arm, but their picture is read) and `removed` (a camera removed whose input is not
 * retired yet: its stop is owed, and every run tries it until the provider takes it).
 */
async function streamingOf(
  tenantId: string,
  onlyCameraId: string | null,
): Promise<{ live: StreamingCamera[]; removed: StreamingCamera[]; marked: Set<string> }> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const inputs = await em.find(StreamInputRow, onlyCameraId ? { cameraId: onlyCameraId } : {});
    if (!inputs.length) return { live: [], removed: [], marked: new Set<string>() };
    const intents = await em.find(StreamArmIntentRow, { id: { $in: inputs.map((i) => i.id) } });
    const marked = new Set(intents.map((i) => i.id));
    const cams = await em.find(
      VenueCameraRow,
      { id: { $in: inputs.map((i) => i.cameraId) }, connection: { $in: ["own_stream", "phone"] } },
      { filters: { scope: false } },
    );
    const byId = new Map(cams.map((c) => [c.id, c]));
    const live: StreamingCamera[] = [];
    const removed: StreamingCamera[] = [];
    for (const input of inputs) {
      const cam = byId.get(input.cameraId);
      if (!cam) continue;
      (cam.removedAt ? removed : live).push({ cam, input });
    }
    return { live, removed, marked };
  });
}

/**
 * Stop, retire and delete the input of a removed camera, under the input's lock and in one transaction: a stop the
 * provider refuses leaves every row as it was (the input still armed in the rows, nothing retired), and the gate's
 * next run tries again. A draft's input (it never recorded) is deleted at the provider instead. False when another
 * run finished it first.
 */
async function finishRemoved(
  tenantId: string,
  cam: VenueCameraRecord,
  inputId: string,
  provider: CameraStreamProvider,
): Promise<boolean> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const fresh = await lockInput(em, inputId);
    if (!fresh) return false;
    if (cam.draftUntil && !fresh.armedEventId) {
      await provider.deleteInput(fresh.inputRef);
      await em.nativeDelete(StreamArmIntentRow, { id: fresh.id });
      await em.nativeDelete(StreamInputRow, { id: fresh.id });
      return true;
    }
    const at = new Date();
    await provider.stop(fresh.inputRef);
    await closeWindow(em, cam.id, at, "removed");
    await em.nativeDelete(StreamArmIntentRow, { id: fresh.id });
    await em.nativeDelete(StreamInputRow, { id: fresh.id });
    em.create(StreamRetiredRow, {
      id: newPublicId("cameraStreamInput"),
      tenantId,
      cameraId: cam.id,
      provider: fresh.provider,
      inputRef: fresh.inputRef,
      retiredAt: at,
      reason: "removed",
    });
    await em.flush();
    return true;
  });
}

/** Run the gate for an academy's streaming cameras now (or one camera of it). */
export async function regateAcademy(
  tenantId: string,
  onlyCameraId: string | null = null,
  now = Date.now(),
  opts: { urgent?: boolean } = {},
): Promise<RegateOutcome> {
  const { live, removed, marked } = await streamingOf(tenantId, onlyCameraId);
  const total = { ...NONE };
  for (const { cam, input } of removed) {
    const provider = streamProviderFor(input.provider);
    if (!provider) {
      total.failed++;
      error("camera stream gate: provider unavailable for a removed camera's input", {
        cameraId: cam.id,
      });
      continue;
    }
    try {
      if (await finishRemoved(tenantId, cam, input.id, provider)) total.stopped++;
    } catch (e) {
      total.failed++;
      error("camera stream gate: a removed camera's input could not be stopped yet", {
        cameraId: cam.id,
        err: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  const first = live[0];
  if (!first) return total;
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
  for (const { cam, input } of live) {
    const provider = streamProviderFor(input.provider);
    if (!provider) {
      // The input's provider is not reachable here: nothing can be armed, and an armed one can't be stopped.
      if (input.armedEventId || input.stopOwedAt || marked.has(input.id)) {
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
      urgent: opts.urgent ?? false,
    });
    total.armed += r.armed;
    total.stopped += r.stopped;
    total.resumed += r.resumed;
    total.failed += r.failed;
  }
  return total;
}

/**
 * Retire a camera's input that a new key replaced: the old input was switched off by the provider's `newKey`, the
 * open window closes, and the input is kept switched off until its recordings reach the 30-day rule.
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
 * After a streaming camera was removed (`removeVenueCamera`): a phone's credential goes, so the phone can do nothing
 * more, and its input is stopped and retired at once (recordings follow the 30-day rule). When the provider refuses
 * the stop, or is not reachable here, nothing is retired unstopped: the input stays armed in the rows, and the gate
 * (every minute) tries the stop again until it lands, then retires it.
 */
export async function afterStreamCameraRemoved(
  tenantId: string,
  cam: VenueCameraRecord,
): Promise<void> {
  if (cam.connection !== "own_stream" && cam.connection !== "phone") return;
  if (cam.connection === "phone") await dropKeys(tenantId, { cameraIds: [cam.id] });
  const input = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(StreamInputRow, { cameraId: cam.id }),
  );
  if (!input) return;
  const provider = streamProviderFor(input.provider);
  if (!provider) {
    error("camera removed while its stream provider is unavailable: the gate stops it later", {
      cameraId: cam.id,
    });
    return;
  }
  try {
    await finishRemoved(tenantId, cam, input.id, provider);
  } catch (e) {
    error("camera removed but its stream input could not be stopped yet: the gate tries again", {
      cameraId: cam.id,
      err: e instanceof Error ? e.message : "unknown",
    });
  }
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
