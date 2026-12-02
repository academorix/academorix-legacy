import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import {
  cameraLiveState,
  CAMERAS_PER_RECORDER_MAX,
  formatPairingCode,
  PAIRING_CODE_TTL_MS,
  pairingCodeState,
  pairingSecondsLeft,
  recorderCameraState,
  recorderOnline,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  ArmLeaseRow,
  FoundCameraRow,
  RecorderCodeRow,
  RecorderRow,
  RecordingRow,
  SessionRecordingRow,
  StreamInputRow,
  VenueCameraRow,
  type FoundCameraRecord,
  type StreamInputRecord,
  type RecorderCodeRecord,
  type RecorderRecord,
  type VenueCameraRecord,
} from "../../../database/entities/entities";
import { dropKeys, putPairCodeKey } from "./recorder-keys";
import {
  cleanName,
  isSpaceUnder,
  keyHash,
  newPairingCode,
  watchedSpaceIds,
} from "./recorder-rules";
import {
  placesAndSessions,
  requireCamerasOn,
  teamNames,
  type RecorderPlace,
  type RecorderSession,
} from "./recorder-shared";
import type {
  CameraSessionLineWire,
  NewRecorderCodeWire,
  RecorderCodeWire,
  RecorderWire,
  SessionRecordingWire,
  VenueCameraWire,
  VenueCamerasWire,
} from "./recorder-wire";
import { getOrm } from "../../../database/orm";
import { afterStreamCameraRemoved } from "./stream-gate";
import { actorIdOf, supportReason } from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * The venue recorder, staff side (ACA-2832, Cameras 3; boards VenueCameraAdd "Pair a recorder" and VenueCameras).
 * Behind `venue.cameras.available` + `venue.cameras` (both off everywhere): while either is off every endpoint answers
 * `not_found` before anything is read. `cameras.view` reads a venue's cameras; `cameras.manage` (owners and admins,
 * through "*") makes a pairing code, adds, renames and removes cameras, unpairs a recorder and switches recording on
 * for a session — each at the venue's (or the session's) own scope. Tenant and scope come from the session. The audit
 * holds ids, counts and words, never a code, a credential, a person or a consent answer.
 */

const DAY = 86_400_000;

export const stale = () =>
  coded.aborted(
    "facilities_camera_changed_while_you_were",
    "this changed while you were looking: reload and try again",
  );

/** A venue of the academy the caller may see with `permission`, or not_found (no existence leak). */
export function venueOr404(
  places: readonly RecorderPlace[],
  a: AuthData,
  venueId: string,
  permission: "cameras.view" | "cameras.manage",
): RecorderPlace {
  const v = places.find((p) => p.id === venueId && p.kind === "venue");
  if (!v || !can(a, permission, v.scopePath))
    throw coded.notFound("facilities_venue_not_found", "venue not found");
  return v;
}

const codeWire = (c: RecorderCodeRecord, now: number): RecorderCodeWire => {
  const facts = {
    expiresAt: c.expiresAt.toISOString(),
    usedAt: c.usedAt ? c.usedAt.toISOString() : null,
    revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
  };
  return {
    codeId: c.id,
    venueId: c.venueId,
    state: pairingCodeState(facts, now),
    expiresAt: facts.expiresAt,
    secondsLeft: pairingSecondsLeft(facts, now),
    recorderId: c.recorderId ?? null,
  };
};

/** Cancel every live code of a venue (inside the transaction); returns their ids for the key cleanup. */
async function cancelLiveCodes(em: EntityManager, venueId: string, now: Date): Promise<string[]> {
  const live = await em.find(RecorderCodeRow, {
    venueId,
    usedAt: null,
    revokedAt: null,
    expiresAt: { $gt: now },
  });
  for (const c of live) c.revokedAt = now;
  await em.flush();
  return live.map((c) => c.id);
}

/**
 * Make a one-time pairing code for one venue ("Pair a recorder" step 2). It works for 10 minutes, once, and only
 * for this venue; a newer code for the venue cancels the older one ("Get a new code"). The code itself is in this
 * answer (and the request's 24-hour replay record, keyed by academy, person and request key, which is useless once
 * the code has run out after 10 minutes); the database keeps only its SHA-256 until it is used or runs out.
 */
export const createRecorderCode = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/recorder-codes",
    sensitive: true, // the answer carries the one-time code
  },
  async (req: { venueId: string; idempotencyKey: string }): Promise<NewRecorderCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createRecorderCode",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          const now = Date.now();
          const { places } = await placesAndSessions(a, now, now + 60_000);
          const venue = venueOr404(places, a, req.venueId, "cameras.manage");
          requirePermission(a, "cameras.manage", venue.scopePath);
          const code = newPairingCode();
          const expiresAt = new Date(now + PAIRING_CODE_TTL_MS);
          const id = newPublicId("recorderCode");
          const { row, cancelled } = await withTenant(await getOrm(), a, async (em) => {
            const gone = await cancelLiveCodes(em, venue.id, new Date(now));
            const made = em.create(RecorderCodeRow, {
              id,
              tenantId: a.tenantID,
              scopeId: venue.branchScopeId,
              scopePath: venue.scopePath,
              venueId: venue.id,
              expiresAt,
              usedAt: null,
              recorderId: null,
              revokedAt: null,
              createdBy: actorIdOf(a),
              createdAt: new Date(now),
            });
            await em.flush();
            return { row: made, cancelled: gone };
          });
          await dropKeys(a.tenantID, { codeIds: cancelled });
          await putPairCodeKey(keyHash(code), a.tenantID, id, expiresAt);
          await recordAudit(a, a.tenantID, {
            action: "recorder.code_created",
            scopePath: venue.scopePath,
            target: { type: "venue_recorder", id },
            changes: [
              { field: "venueId", after: venue.id, class: "internal" },
              { field: "cancelledCodes", after: cancelled.length, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return { ...codeWire(row, now), code: formatPairingCode(code), venueName: venue.name };
        },
      );
    }),
);

async function codeOr404(a: AuthData, codeId: string): Promise<RecorderCodeRecord> {
  if (!tryFromPublicId("recorderCode", codeId))
    throw coded.notFound("facilities_recorder_code_not_found", "code not found");
  const row = await withTenant(await getOrm(), a, (em) =>
    em.findOne(RecorderCodeRow, { id: codeId }),
  );
  if (!row || !can(a, "cameras.manage", row.scopePath))
    throw coded.notFound("facilities_recorder_code_not_found", "code not found");
  return row;
}

/** Where a pairing code stands ("Waiting for the recorder", paired, run out, cancelled). Never the code itself. */
export const recorderCode = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/recorder-codes/:codeId",
  },
  async (req: { codeId: string }): Promise<RecorderCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      requirePermission(a, "cameras.manage", null);
      return codeWire(await codeOr404(a, req.codeId), Date.now());
    }),
);

/** Cancel a waiting code (the dialog's Cancel, or closing it): the box can no longer use it. */
export const cancelRecorderCode = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/recorder-codes/:codeId/cancel",
  },
  async (req: { codeId: string; idempotencyKey: string }): Promise<RecorderCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelRecorderCode",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          const found = await codeOr404(a, req.codeId);
          requirePermission(a, "cameras.manage", found.scopePath);
          const now = new Date();
          const row = await withTenant(await getOrm(), a, async (em) => {
            await em.nativeUpdate(
              RecorderCodeRow,
              { id: req.codeId, usedAt: null, revokedAt: null },
              { revokedAt: now },
            );
            return em.findOneOrFail(RecorderCodeRow, { id: req.codeId }, { refresh: true });
          });
          await dropKeys(a.tenantID, { codeIds: [req.codeId] });
          await recordAudit(a, a.tenantID, {
            action: "recorder.code_cancelled",
            scopePath: row.scopePath,
            target: { type: "venue_recorder", id: row.id },
            changes: [
              { field: "state", after: codeWire(row, now.getTime()).state, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return codeWire(row, now.getTime());
        },
      );
    }),
);

const lineOf = (
  s: RecorderSession,
  names: Map<string, string>,
  on: ReadonlySet<string>,
): CameraSessionLineWire => ({
  sessionId: s.id,
  teamName: names.get(s.teamId) ?? null,
  startsAt: s.start,
  endsAt: s.end,
  recordingOn: on.has(s.id),
});

const recorderWire = (
  r: RecorderRecord,
  found: readonly FoundCameraRecord[],
  addedKeys: ReadonlySet<string>,
  now: number,
): RecorderWire => {
  const lastSeenAt = r.lastSeenAt ? r.lastSeenAt.toISOString() : null;
  return {
    id: r.id,
    name: r.name,
    venueId: r.venueId,
    online: recorderOnline(lastSeenAt, now),
    lastSeenAt,
    pairedAt: r.pairedAt.toISOString(),
    softwareVersion: r.softwareVersion ?? null,
    bufferUsedBytes: r.bufferUsedBytes,
    bufferCapBytes: r.bufferCapBytes,
    pendingUploads: r.pendingUploads,
    lostFiles: r.lostFiles,
    found: found.map((f) => ({
      id: f.id,
      manufacturer: f.manufacturer ?? null,
      model: f.model ?? null,
      added: addedKeys.has(f.deviceKey),
      lastSeenAt: f.lastSeenAt.toISOString(),
    })),
    version: r.version,
  };
};

/**
 * A venue's cameras with their state, the session each records now and next, its last recording, and the venue's
 * recorders with the cameras they found (the VenueCameras page). `cameras.view` at the venue's scope.
 */
export const venueCameras = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/venues/:venueId/cameras",
  },
  async (req: { venueId: string }): Promise<VenueCamerasWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      requirePermission(a, "cameras.view", null);
      const now = Date.now();
      const { places, sessions } = await placesAndSessions(a, now - 7 * DAY, now + DAY);
      const venue = venueOr404(places, a, req.venueId, "cameras.view");
      const data = await withTenant(await getOrm(), a, async (em) => {
        // Drafts (a camera that streams itself still being set up, a phone not named yet) are not listed.
        const cameras = await em.find(
          VenueCameraRow,
          { venueId: venue.id, removedAt: null, draftUntil: null },
          { orderBy: { name: "asc", id: "asc" } },
        );
        const streams = cameras.length
          ? await em.find(StreamInputRow, { cameraId: { $in: cameras.map((c) => c.id) } })
          : [];
        const recorders = await em.find(
          RecorderRow,
          { venueId: venue.id, revokedAt: null },
          { orderBy: { pairedAt: "asc" } },
        );
        const found = recorders.length
          ? await em.find(
              FoundCameraRow,
              { recorderId: { $in: recorders.map((r) => r.id) } },
              { orderBy: { firstSeenAt: "asc" } },
            )
          : [];
        const ids = sessions.map((s) => s.id);
        const switches = ids.length
          ? await em.find(SessionRecordingRow, { eventId: { $in: ids }, recordingOn: true })
          : [];
        const leases = cameras.length
          ? await em.find(ArmLeaseRow, {
              cameraId: { $in: cameras.map((c) => c.id) },
              validUntil: { $gt: new Date(now) },
              issuedAt: { $lte: new Date(now) },
            })
          : [];
        const recordings = cameras.length
          ? await em.find(
              RecordingRow,
              {
                cameraId: { $in: cameras.map((c) => c.id) },
                status: { $in: ["stored", "purged"] },
              },
              { orderBy: { startedAt: "desc" }, limit: 500 },
            )
          : [];
        return { cameras, recorders, found, switches, leases, recordings, streams };
      });
      const on = new Set(data.switches.map((s) => s.eventId));
      const names = await teamNames(
        a,
        sessions.map((s) => s.teamId),
      );
      const recorderById = new Map(data.recorders.map((r) => [r.id, r]));
      const spaces = places.filter((p) => isSpaceUnder(places, venue.id, p.id));
      const cameras: VenueCameraWire[] = data.cameras.map((c) =>
        cameraWire(c, {
          places,
          sessions,
          names,
          on,
          recorder: c.recorderId ? (recorderById.get(c.recorderId) ?? null) : null,
          leased: data.leases.some((l) => l.cameraId === c.id),
          stream: data.streams.find((x) => x.cameraId === c.id) ?? null,
          recordings: data.recordings.filter((r) => r.cameraId === c.id),
          now,
        }),
      );
      const added = new Set(data.cameras.flatMap((c) => (c.deviceKey ? [c.deviceKey] : [])));
      return {
        venueId: venue.id,
        venueName: venue.name,
        spaces: spaces.map((s) => ({ id: s.id, name: s.name })),
        cameras,
        recorders: data.recorders.map((r) =>
          recorderWire(
            r,
            data.found.filter((f) => f.recorderId === r.id),
            added,
            now,
          ),
        ),
        canManage: can(a, "cameras.manage", venue.scopePath),
        at: new Date(now).toISOString(),
      };
    }),
);

/** A camera as the cameras list and the Vision home show it (state, sessions, recorder, last recording). */
export function cameraWire(
  c: VenueCameraRecord,
  ctx: {
    places: readonly RecorderPlace[];
    sessions: readonly RecorderSession[];
    names: Map<string, string>;
    on: ReadonlySet<string>;
    recorder: RecorderRecord | null;
    leased: boolean;
    stream: StreamInputRecord | null;
    recordings: readonly { eventId: string; startedAt: Date; endedAt: Date }[];
    now: number;
  },
): VenueCameraWire {
  const watched = watchedSpaceIds(ctx.places, c.spaceId ?? "");
  const mine = ctx.sessions
    .filter((s) => s.status !== "cancelled" && s.resourceIds.some((r) => watched.has(r)))
    .sort((x, y) => Date.parse(x.start) - Date.parse(y.start) || x.id.localeCompare(y.id));
  const running = mine.find((s) => Date.parse(s.start) <= ctx.now && ctx.now < Date.parse(s.end));
  const next = mine.find((s) => Date.parse(s.start) > ctx.now && ctx.on.has(s.id));
  const recorded = running ? ctx.on.has(running.id) : false;
  // A camera that streams itself reads the provider's connection and the gate's arm; a recorder's camera reads
  // the recorder's reports and its lease.
  const state = ctx.stream
    ? cameraLiveState({
        armed: !!running && ctx.stream.armedEventId === running.id,
        connected: ctx.stream.connected ?? null,
        inRecordedSession: recorded,
        offlineSince: c.offlineSince ? c.offlineSince.toISOString() : null,
        sessionStart: running ? running.start : null,
      })
    : recorderCameraState(
        {
          recorderLastSeenAt: ctx.recorder?.lastSeenAt
            ? ctx.recorder.lastSeenAt.toISOString()
            : null,
          picture: c.picture ?? null,
          offlineSince: c.offlineSince ? c.offlineSince.toISOString() : null,
          leased: ctx.leased,
          inRecordedSession: recorded,
          sessionStart: running ? running.start : null,
        },
        ctx.now,
      );
  const last = ctx.recordings[0];
  let lastRecording: VenueCameraWire["lastRecording"] = null;
  if (last) {
    const same = ctx.recordings.filter((r) => r.eventId === last.eventId);
    const ms = same.reduce((t, r) => t + (r.endedAt.getTime() - r.startedAt.getTime()), 0);
    const startedAt = new Date(Math.min(...same.map((r) => r.startedAt.getTime())));
    const s = ctx.sessions.find((x) => x.id === last.eventId);
    const sessionMs = s ? Date.parse(s.end) - Date.parse(s.start) : 0;
    lastRecording = {
      sessionId: last.eventId,
      teamName: s ? (ctx.names.get(s.teamId) ?? null) : null,
      startedAt: startedAt.toISOString(),
      minutes: Math.round(ms / 60_000),
      cutShort: s !== undefined && ms < sessionMs - 5 * 60_000,
    };
  }
  const space = ctx.places.find((p) => p.id === c.spaceId);
  return {
    id: c.id,
    name: c.name,
    venueId: c.venueId,
    spaceId: c.spaceId ?? "",
    spaceName: space ? space.name : "",
    connection: c.connection,
    recorderId: c.recorderId ?? null,
    recorderName: ctx.recorder ? ctx.recorder.name : null,
    state: state.state,
    since: state.since,
    now: running ? lineOf(running, ctx.names, ctx.on) : null,
    next: next ? lineOf(next, ctx.names, ctx.on) : null,
    lastRecording,
    pitchShare: c.pitchShare ?? null,
    version: c.version,
  };
}

/** One camera to add from what a recorder found: its name and the space it watches. */
export interface AddRecorderCameraInput {
  foundId: string;
  name: string;
  spaceId: string;
}

/** Recorders' found cameras become venue cameras ("Add 3 cameras"). Each watches a space under the recorder's venue. */
export const addRecorderCameras = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/recorders/:recorderId/cameras",
  },
  async (req: {
    recorderId: string;
    idempotencyKey: string;
    cameras: AddRecorderCameraInput[];
  }): Promise<{ cameras: { id: string; name: string; spaceId: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addRecorderCameras",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          if (!Array.isArray(req.cameras) || req.cameras.length === 0)
            throw coded.invalidArgument(
              "facilities_camera_invalid",
              "choose at least one camera to add",
            );
          if (req.cameras.length > CAMERAS_PER_RECORDER_MAX)
            throw coded.invalidArgument(
              "facilities_camera_limit_reached",
              `a recorder records at most ${CAMERAS_PER_RECORDER_MAX} cameras`,
            );
          const now = Date.now();
          const { places } = await placesAndSessions(a, now, now + 60_000);
          const out = await withTenant(await getOrm(), a, async (em) => {
            const rec = await recorderOr404(em, a, req.recorderId);
            requirePermission(a, "cameras.manage", rec.scopePath);
            const live = await em.count(VenueCameraRow, { recorderId: rec.id, removedAt: null });
            if (live + req.cameras.length > CAMERAS_PER_RECORDER_MAX)
              throw coded.failedPrecondition(
                "facilities_camera_limit_reached",
                `a recorder records at most ${CAMERAS_PER_RECORDER_MAX} cameras`,
              );
            const seenFound = new Set<string>();
            const made: VenueCameraRecord[] = [];
            for (const c of req.cameras) {
              const name = cleanName(c.name);
              if (!name)
                throw coded.invalidArgument(
                  "facilities_camera_invalid",
                  "give each camera a name of 60 characters or fewer",
                );
              if (seenFound.has(c.foundId))
                throw coded.invalidArgument(
                  "facilities_camera_invalid",
                  "a camera is listed twice",
                );
              seenFound.add(c.foundId);
              const f = tryFromPublicId("recorderFoundCamera", c.foundId)
                ? await em.findOne(FoundCameraRow, { id: c.foundId, recorderId: rec.id })
                : null;
              if (!f)
                throw coded.invalidArgument(
                  "facilities_camera_invalid",
                  "that camera was not found by this recorder",
                );
              const space = places.find((p) => p.id === c.spaceId);
              if (!space || !isSpaceUnder(places, rec.venueId, space.id))
                throw coded.invalidArgument(
                  "facilities_camera_space_invalid",
                  "a camera can only watch a space of this recorder's venue",
                );
              requirePermission(a, "cameras.manage", space.scopePath);
              const dup = await em.count(VenueCameraRow, {
                recorderId: rec.id,
                deviceKey: f.deviceKey,
                removedAt: null,
              });
              if (dup)
                throw coded.failedPrecondition(
                  "facilities_camera_already_added",
                  "that camera is already one of the venue's cameras",
                );
              made.push(
                em.create(VenueCameraRow, {
                  id: newPublicId("venueCamera"),
                  tenantId: a.tenantID,
                  scopeId: space.branchScopeId,
                  scopePath: space.scopePath,
                  venueId: rec.venueId,
                  spaceId: space.id,
                  name,
                  connection: "recorder",
                  recorderId: rec.id,
                  deviceKey: f.deviceKey,
                  picture: null,
                  lastPictureAt: null,
                  offlineSince: null,
                  removedAt: null,
                  removedBy: null,
                  version: 1,
                  createdBy: actorIdOf(a),
                  createdAt: new Date(now),
                  updatedAt: new Date(now),
                }),
              );
            }
            await em.flush();
            return { rec, made };
          });
          for (const c of out.made)
            await recordAudit(a, a.tenantID, {
              action: "camera.created",
              scopePath: c.scopePath,
              target: {
                type: "venue_camera",
                id: c.id,
                parent: { type: "venue_recorder", id: out.rec.id },
              },
              changes: [
                { field: "connection", after: "recorder", class: "internal" },
                { field: "spaceId", after: c.spaceId, class: "internal" },
              ],
              reason: supportReason(a),
              idempotencyKey: req.idempotencyKey,
            });
          return {
            cameras: out.made.map((c) => ({ id: c.id, name: c.name, spaceId: c.spaceId ?? "" })),
          };
        },
      );
    }),
);

async function recorderOr404(
  em: EntityManager,
  a: AuthData,
  recorderId: string,
): Promise<RecorderRecord> {
  const r = tryFromPublicId("venueRecorder", recorderId)
    ? await em.findOne(RecorderRow, { id: recorderId, revokedAt: null })
    : null;
  if (!r || !can(a, "cameras.view", r.scopePath))
    throw coded.notFound("facilities_recorder_not_found", "recorder not found");
  return r;
}

export async function cameraOr404(
  em: EntityManager,
  a: AuthData,
  cameraId: string,
): Promise<VenueCameraRecord> {
  const c = tryFromPublicId("venueCamera", cameraId)
    ? await em.findOne(VenueCameraRow, { id: cameraId, removedAt: null })
    : null;
  if (!c || !can(a, "cameras.view", c.scopePath))
    throw coded.notFound("facilities_camera_not_found", "camera not found");
  return c;
}

/** Rename a camera or change the space it watches (a space under the same venue). */
export const updateVenueCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/cameras/:cameraId",
  },
  async (req: {
    cameraId: string;
    idempotencyKey: string;
    version: number;
    name: string;
    spaceId: string;
  }): Promise<{ id: string; name: string; spaceId: string; version: number }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateVenueCamera",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          const name = cleanName(req.name);
          if (!name)
            throw coded.invalidArgument(
              "facilities_camera_invalid",
              "give the camera a name of 60 characters or fewer",
            );
          const now = Date.now();
          const { places } = await placesAndSessions(a, now, now + 60_000);
          const { saved, before } = await withTenant(await getOrm(), a, async (em) => {
            const c = await cameraOr404(em, a, req.cameraId);
            requirePermission(a, "cameras.manage", c.scopePath);
            if (c.version !== req.version) throw stale();
            if (c.draftUntil)
              throw coded.failedPrecondition(
                "facilities_camera_not_added",
                "finish adding this camera first",
              );
            const space = places.find((p) => p.id === req.spaceId);
            if (!space || !isSpaceUnder(places, c.venueId, space.id))
              throw coded.invalidArgument(
                "facilities_camera_space_invalid",
                "a camera can only watch a space of its own venue",
              );
            requirePermission(a, "cameras.manage", space.scopePath);
            const was = { spaceId: c.spaceId, scopePath: c.scopePath };
            const n = await em.nativeUpdate(
              VenueCameraRow,
              { id: c.id, version: req.version, removedAt: null },
              {
                name,
                spaceId: space.id,
                scopeId: space.branchScopeId,
                scopePath: space.scopePath,
                version: req.version + 1,
                updatedAt: new Date(now),
              },
            );
            if (n === 0) throw stale();
            return {
              saved: await em.findOneOrFail(VenueCameraRow, { id: c.id }, { refresh: true }),
              before: was,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "camera.updated",
            scopePath: saved.scopePath,
            target: { type: "venue_camera", id: saved.id },
            changes: [
              { field: "version", after: saved.version, class: "public" },
              { field: "spaceId", before: before.spaceId, after: saved.spaceId, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return {
            id: saved.id,
            name: saved.name,
            spaceId: saved.spaceId ?? "",
            version: saved.version,
          };
        },
      );
    }),
);

/** Remove a camera: the recorder stops recording it at its next poll; its recordings follow the 30-day rule. */
export const removeVenueCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/cameras/:cameraId/remove",
  },
  async (req: {
    cameraId: string;
    idempotencyKey: string;
    version: number;
  }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeVenueCamera",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          const c = await withTenant(await getOrm(), a, async (em) => {
            const cam = await cameraOr404(em, a, req.cameraId);
            requirePermission(a, "cameras.manage", cam.scopePath);
            const n = await em.nativeUpdate(
              VenueCameraRow,
              { id: cam.id, version: req.version, removedAt: null },
              {
                removedAt: new Date(),
                removedBy: actorIdOf(a),
                version: req.version + 1,
                updatedAt: new Date(),
              },
            );
            if (n === 0) throw stale();
            return cam;
          });
          await recordAudit(a, a.tenantID, {
            action: "camera.removed",
            scopePath: c.scopePath,
            target: { type: "venue_camera", id: c.id },
            changes: [{ field: "connection", before: c.connection, class: "internal" }],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          // A camera that streams itself stops at once and its input is retired; a phone's credential goes.
          await afterStreamCameraRemoved(a.tenantID, c);
          return { removed: true };
        },
      );
    }),
);

/**
 * Unpair a recorder: its credential goes at once (its next request is refused), its cameras are removed and nothing
 * it holds is accepted any more. A lost or stolen box is cut off here.
 */
export const unpairRecorder = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/recorders/:recorderId/unpair",
  },
  async (req: {
    recorderId: string;
    idempotencyKey: string;
    version: number;
  }): Promise<{ unpaired: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "unpairRecorder",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          const now = new Date();
          const { rec, cameras } = await withTenant(await getOrm(), a, async (em) => {
            const found = await recorderOr404(em, a, req.recorderId);
            requirePermission(a, "cameras.manage", found.scopePath);
            const n = await em.nativeUpdate(
              RecorderRow,
              { id: found.id, version: req.version, revokedAt: null },
              { revokedAt: now, revokedBy: actorIdOf(a), version: req.version + 1, updatedAt: now },
            );
            if (n === 0) throw stale();
            const removed = await em.nativeUpdate(
              VenueCameraRow,
              { recorderId: found.id, removedAt: null },
              { removedAt: now, removedBy: actorIdOf(a), updatedAt: now },
            );
            return { rec: found, cameras: removed };
          });
          await dropKeys(a.tenantID, { recorderIds: [rec.id] });
          await recordAudit(a, a.tenantID, {
            action: "recorder.unpaired",
            scopePath: rec.scopePath,
            target: { type: "venue_recorder", id: rec.id },
            changes: [{ field: "camerasRemoved", after: cameras, class: "internal" }],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return { unpaired: true };
        },
      );
    }),
);

/**
 * Switch recording on or off for one session. Nothing records a session without it; with it, a camera in the
 * session's space still records only while the consent gate arms. `cameras.manage` at the session's own scope.
 */
export const setSessionRecording = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/sessions/:eventId/recording",
  },
  async (req: {
    eventId: string;
    idempotencyKey: string;
    on: boolean;
  }): Promise<SessionRecordingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSessionRecording",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          if (typeof req.on !== "boolean")
            throw coded.invalidArgument("facilities_camera_invalid", "say whether recording is on");
          if (!tryFromPublicId("event", req.eventId))
            throw coded.notFound("facilities_session_not_found", "session not found");
          const info = await scheduling.sessionInfo({ eventId: req.eventId }).catch(() => null);
          if (!info || !can(a, "cameras.manage", info.scopePath))
            throw coded.notFound("facilities_session_not_found", "session not found");
          if (info.event.status === "cancelled" || Date.parse(info.event.endsAt) <= Date.now())
            throw coded.failedPrecondition(
              "facilities_session_recording_closed",
              "recording can only be switched for a session that has not ended",
            );
          const before = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(SessionRecordingRow, { eventId: req.eventId });
            const was = row ? row.recordingOn : false;
            if (row) {
              row.recordingOn = req.on;
              row.setBy = actorIdOf(a);
              row.setAt = new Date();
            } else
              em.create(SessionRecordingRow, {
                eventId: req.eventId,
                tenantId: a.tenantID,
                scopeId: info.event.branchScopeId,
                scopePath: info.scopePath,
                recordingOn: req.on,
                setBy: actorIdOf(a),
                setAt: new Date(),
              });
            await em.flush();
            return was;
          });
          await recordAudit(a, a.tenantID, {
            action: "camera.session_recording_set",
            scopePath: info.scopePath,
            target: { type: "venue_camera", id: req.eventId, eventId: req.eventId },
            changes: [{ field: "recordingOn", before, after: req.on, class: "internal" }],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return { sessionId: req.eventId, recordingOn: req.on };
        },
      );
    }),
);

/** Whether recording is switched on for these sessions (the cameras list and the box's windows read it). */
export async function recordingOnFor(
  em: EntityManager,
  sessionIds: readonly string[],
): Promise<Set<string>> {
  if (!sessionIds.length) return new Set();
  const rows = await em.find(SessionRecordingRow, {
    eventId: { $in: [...sessionIds] },
    recordingOn: true,
  });
  return new Set(rows.map((r) => r.eventId));
}
