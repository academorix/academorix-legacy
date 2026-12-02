import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import {
  CAMERA_DRAFT_HOURS,
  CAMERAS_PER_ACADEMY_MAX,
  formatPairingCode,
  PAIRING_CODE_TTL_MS,
  pairingCodeState,
  pairingSecondsLeft,
  streamDraftUntil,
  streamSetupState,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { hit, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  PhoneCodeRow,
  StreamInputRow,
  VenueCameraRow,
  type PhoneCodeRecord,
  type StreamInputRecord,
  type VenueCameraRecord,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { dropKeys, putPhoneCodeKey, rememberAcademy } from "./recorder-keys";
import { recorderLimits } from "./recorder-limit";
import { cleanName, isSpaceUnder, keyHash, newPairingCode } from "./recorder-rules";
import { placesAndSessions, requireCamerasOn } from "./recorder-shared";
import { cameraOr404, stale, venueOr404 } from "./recorder-staff";
import { regateAcademy, retireInput } from "./stream-gate";
import { safeIngest, type CameraStreamProvider } from "./stream-provider";
import { streamProvider, streamProviderFor } from "./stream-provider-registry";
import type {
  NewPhoneCodeWire,
  PhoneCodeWire,
  StreamCameraWire,
  StreamKeyWire,
} from "./stream-wire";
import { actorIdOf, supportReason } from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * Cameras that stream themselves, staff side (ACA-2830, Cameras 1; board VenueCameraAdd "A camera that sends its own
 * stream" and "A phone on a tripod"). Behind `venue.cameras.available` + `venue.cameras` (both off everywhere): while
 * either is off every endpoint answers `not_found` before anything is read. `cameras.manage` (owners and admins,
 * through "*") at the venue's or the camera's own scope for every write and for the key; `cameras.view` reads a
 * camera's setup state. Tenant and scope come from the session.
 *
 * The key: the streaming provider holds the only copy. `showStreamKey` reads it from the provider for one person once
 * (the first time), or makes a new one (the old one stops working at once). Its answer is never kept in the replay
 * store: a repeat of the same request is refused, never answered again. The audit records that a key was shown or
 * replaced and its last four characters at most; never the key, an address, a code or a person's name.
 */

/** Key views per camera: a person sets a camera up once or twice an hour at most. */
const KEY_VIEWS: RateLimitRule = { bucket: "camera-key-views", max: 10, windowMs: 60 * 60_000 };
/** A key request is answered once: the same request key again is refused for the replay window. */
const KEY_ONCE: RateLimitRule = { bucket: "camera-key-once", max: 1, windowMs: 30 * 60_000 };

const unavailable = () =>
  coded.failedPrecondition(
    "facilities_camera_stream_unavailable",
    "cameras that send their own stream are not available here yet",
  );

const notStreaming = () => coded.notFound("facilities_camera_not_found", "camera not found");

function wireOf(c: VenueCameraRecord, i: StreamInputRecord, now: number): StreamCameraWire {
  const draftUntil = c.draftUntil ? c.draftUntil.toISOString() : null;
  const firstPictureAt = i.firstPictureAt ? i.firstPictureAt.toISOString() : null;
  return {
    id: c.id,
    name: c.name,
    venueId: c.venueId,
    spaceId: c.spaceId ?? null,
    connection: c.connection === "phone" ? "phone" : "own_stream",
    setup: streamSetupState({ draftUntil, firstPictureAt }, now),
    draftUntil,
    connected: i.connected ?? null,
    firstPictureAt,
    keyTail: i.keyTail ?? null,
    keyShownAt: i.keyShownAt ? i.keyShownAt.toISOString() : null,
    version: c.version,
  };
}

/** A streaming camera of the academy the caller may see, with its input, or not_found. */
async function streamingOr404(
  em: EntityManager,
  a: AuthData,
  cameraId: string,
): Promise<{ cam: VenueCameraRecord; input: StreamInputRecord }> {
  const cam = await cameraOr404(em, a, cameraId);
  if (cam.connection !== "own_stream" && cam.connection !== "phone") throw notStreaming();
  const input = await em.findOne(StreamInputRow, { cameraId: cam.id });
  if (!input) throw notStreaming();
  return { cam, input };
}

/**
 * Start a camera that sends its own stream ("Get the address and key"): a draft camera watching a space of the venue
 * and its own live input at the provider, switched on and not recording. The key is not in this answer:
 * `showStreamKey` shows it once. Nothing records until "Add the camera", a session with recording on and the gate.
 */
export const createStreamCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/stream-cameras",
  },
  async (req: {
    venueId: string;
    idempotencyKey: string;
    name: string;
    spaceId: string;
  }): Promise<StreamCameraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createStreamCamera",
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
          const provider = streamProvider();
          if (!provider) throw unavailable();
          const now = Date.now();
          const { places } = await placesAndSessions(a, now, now + 60_000);
          const venue = venueOr404(places, a, req.venueId, "cameras.manage");
          const space = places.find((p) => p.id === req.spaceId);
          if (!space || !isSpaceUnder(places, venue.id, space.id))
            throw coded.invalidArgument(
              "facilities_camera_space_invalid",
              "a camera can only watch a space of this venue",
            );
          requirePermission(a, "cameras.manage", space.scopePath);
          const orm = await getOrm();
          const live = await withTenant(orm, a, (em) =>
            em.count(VenueCameraRow, { removedAt: null }, { filters: { scope: false } }),
          );
          if (live >= CAMERAS_PER_ACADEMY_MAX)
            throw coded.failedPrecondition(
              "facilities_camera_limit_reached",
              `an academy may have at most ${CAMERAS_PER_ACADEMY_MAX} cameras`,
            );
          const cameraId = newPublicId("venueCamera");
          const { inputRef } = await provider.createInput({ tenantId: a.tenantID, cameraId });
          try {
            const out = await withTenant(orm, a, async (em) => {
              const cam = em.create(VenueCameraRow, {
                id: cameraId,
                tenantId: a.tenantID,
                scopeId: space.branchScopeId,
                scopePath: space.scopePath,
                venueId: venue.id,
                spaceId: space.id,
                name,
                connection: "own_stream",
                draftUntil: streamDraftUntil(now, CAMERA_DRAFT_HOURS),
                recorderId: null,
                deviceKey: null,
                picture: null,
                lastPictureAt: null,
                offlineSince: null,
                removedAt: null,
                removedBy: null,
                version: 1,
                createdBy: actorIdOf(a),
                createdAt: new Date(now),
                updatedAt: new Date(now),
              });
              const input = em.create(StreamInputRow, {
                id: newPublicId("cameraStreamInput"),
                tenantId: a.tenantID,
                cameraId,
                provider: provider.key,
                inputRef,
                keyTail: null,
                keyShownAt: null,
                keyShownBy: null,
                connected: null,
                checkedAt: null,
                firstPictureAt: null,
                armedEventId: null,
                armedAt: null,
                disabledAt: null,
                stopOwedAt: null,
                recordEventId: null,
                recordAt: null,
                version: 1,
                createdAt: new Date(now),
                updatedAt: new Date(now),
              });
              await em.flush();
              return { cam, input };
            });
            await rememberAcademy(a.tenantID, keyHash(`academy:${a.tenantID}`));
            await recordAudit(a, a.tenantID, {
              action: "camera.created",
              scopePath: out.cam.scopePath,
              target: { type: "venue_camera", id: out.cam.id },
              changes: [
                { field: "connection", after: "own_stream", class: "internal" },
                { field: "spaceId", after: space.id, class: "internal" },
                { field: "draft", after: true, class: "internal" },
              ],
              reason: supportReason(a),
              idempotencyKey: req.idempotencyKey,
            });
            return wireOf(out.cam, out.input, now);
          } catch (e) {
            // Nothing was saved: the provider's input goes again (it never received a picture or a key view).
            await provider.deleteInput(inputRef).catch(() => null);
            throw e;
          }
        },
      );
    }),
);

/**
 * A streaming camera's setup state: waiting for the first picture, picture arrived, added, or run out. While it is a
 * draft the provider is asked whether a picture arrives, so the dialog's "Add the camera" lights up. Never the key.
 */
export const streamCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/cameras/:cameraId/stream",
  },
  async (req: { cameraId: string }): Promise<StreamCameraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      requirePermission(a, "cameras.view", null);
      const orm = await getOrm();
      const { cam, input } = await withTenant(orm, a, (em) => streamingOr404(em, a, req.cameraId));
      const now = Date.now();
      if (cam.draftUntil && !input.firstPictureAt) {
        const provider = streamProviderFor(input.provider);
        const connected = provider
          ? await provider.connected(input.inputRef).catch(() => null)
          : null;
        const at = new Date(now);
        const fresh = await withTenant(orm, a, async (em) => {
          await em.nativeUpdate(
            StreamInputRow,
            { id: input.id },
            connected === true
              ? { connected, checkedAt: at, firstPictureAt: at }
              : { connected, checkedAt: at },
          );
          return em.findOneOrFail(StreamInputRow, { id: input.id }, { refresh: true });
        });
        return wireOf(cam, fresh, now);
      }
      return wireOf(cam, input, now);
    }),
);

/**
 * Show a camera's addresses and key (board: "Put these two into the camera"), `cameras.manage` at the camera's scope.
 * The first time it shows the key the camera already has; after that only `replace: true` works, which makes a new
 * key (the old one stops working at once, and a recording in progress stops). The answer is never stored, logged or
 * replayed: the same request key again is refused. Rate-limited per camera.
 */
export const showStreamKey = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/cameras/:cameraId/stream-key",
    sensitive: true, // the answer carries the stream key
  },
  async (req: {
    cameraId: string;
    idempotencyKey: string;
    replace: boolean;
  }): Promise<StreamKeyWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      requirePermission(a, "cameras.manage", null);
      if (typeof req.replace !== "boolean")
        throw coded.invalidArgument("facilities_camera_invalid", "say whether to make a new key");
      if (typeof req.idempotencyKey !== "string" || req.idempotencyKey.length < 8)
        throw coded.invalidArgument("facilities_camera_invalid", "a request key is needed");
      const orm = await getOrm();
      const { cam, input } = await withTenant(orm, a, (em) => streamingOr404(em, a, req.cameraId));
      requirePermission(a, "cameras.manage", cam.scopePath);
      // A phone's key goes to the paired phone only, while it records: never shown to anyone.
      if (cam.connection === "phone") throw notStreaming();
      await hit(recorderLimits, KEY_VIEWS, cam.id, Date.now(), true);
      // Answered once: a repeat of this request (a retry, a replay) is refused, never shown the key again.
      await hit(
        recorderLimits,
        KEY_ONCE,
        keyHash(`${a.tenantID}:${idempotencyActor(a)}:${req.idempotencyKey}`),
        Date.now(),
        true,
      );
      if (!req.replace && input.keyShownAt)
        throw coded.failedPrecondition(
          "facilities_camera_key_shown_once",
          "the key was shown once: make a new key to see one again",
        );
      const provider = streamProviderFor(input.provider);
      if (!provider) throw unavailable();
      let current: StreamInputRecord = input;
      if (req.replace) current = await replaceKey(a, a.tenantID, provider, cam, input);
      const shown = safeIngest(await provider.ingest(current.inputRef));
      if (!shown)
        throw coded.failedPrecondition(
          "facilities_camera_stream_unavailable",
          "the streaming service did not give a usable address: try again",
        );
      const now = new Date();
      await withTenant(orm, a, (em) =>
        em.nativeUpdate(
          StreamInputRow,
          { id: current.id },
          { keyTail: shown.keyTail, keyShownAt: now, keyShownBy: actorIdOf(a), updatedAt: now },
        ),
      );
      await recordAudit(a, a.tenantID, {
        action: req.replace ? "camera.stream_key_replaced" : "camera.stream_key_shown",
        scopePath: cam.scopePath,
        target: { type: "venue_camera", id: cam.id },
        changes: [{ field: "keyTail", after: shown.keyTail, class: "internal" }],
        reason: supportReason(a),
        idempotencyKey: req.idempotencyKey,
      });
      return {
        cameraId: cam.id,
        rtmps: shown.rtmps,
        srt: shown.srt,
        keyTail: shown.keyTail,
        shownAt: now.toISOString(),
      };
    }),
);

/** Make a new key: a new input at the provider, the old one switched off and retired; the camera keeps its id. */
async function replaceKey(
  a: AuthData,
  tenantId: string,
  provider: CameraStreamProvider,
  cam: VenueCameraRecord,
  input: StreamInputRecord,
): Promise<StreamInputRecord> {
  const { inputRef } = await provider.newKey({
    tenantId,
    cameraId: cam.id,
    inputRef: input.inputRef,
  });
  const now = new Date();
  const orm = await getOrm();
  const saved = await withTenant(orm, a, async (em) => {
    const n = await em.nativeUpdate(
      StreamInputRow,
      { id: input.id, version: input.version },
      {
        inputRef,
        keyTail: null,
        connected: null,
        checkedAt: null,
        armedEventId: null,
        armedAt: null,
        disabledAt: null,
        stopOwedAt: null,
        version: input.version + 1,
        updatedAt: now,
      },
    );
    if (n === 0) return null;
    return em.findOneOrFail(StreamInputRow, { id: input.id }, { refresh: true });
  });
  if (!saved) {
    // Someone changed it meanwhile: the new input goes, and the person reloads.
    await provider.deleteInput(inputRef).catch(() => null);
    throw stale();
  }
  // The old input was switched off by `newKey` (its key no longer works): keep it until its recordings age out.
  await retireInput(tenantId, cam, input, "new_key", provider, true);
  return saved;
}

/**
 * "Add the camera": a draft becomes one of the venue's cameras, with its name and the space it watches. A camera
 * that sends its own stream needs its first picture first (the board's "Waiting for the first picture"); a phone is
 * added once paired (it sends a picture only while it records).
 */
export const addStreamCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/cameras/:cameraId/stream/add",
  },
  async (req: {
    cameraId: string;
    idempotencyKey: string;
    version: number;
    name: string;
    spaceId: string;
  }): Promise<StreamCameraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addStreamCamera",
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
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { cam, input } = await streamingOr404(em, a, req.cameraId);
            requirePermission(a, "cameras.manage", cam.scopePath);
            if (cam.version !== req.version) throw stale();
            if (!cam.draftUntil)
              throw coded.failedPrecondition(
                "facilities_camera_already_added",
                "that camera is already one of the venue's cameras",
              );
            if (cam.draftUntil.getTime() <= now)
              throw coded.failedPrecondition(
                "facilities_camera_setup_expired",
                "this setup ran out: start again",
              );
            if (cam.connection === "own_stream" && !input.firstPictureAt)
              throw coded.failedPrecondition(
                "facilities_camera_no_picture_yet",
                "the camera is added when its first picture arrives",
              );
            const space = places.find((p) => p.id === req.spaceId);
            if (!space || !isSpaceUnder(places, cam.venueId, space.id))
              throw coded.invalidArgument(
                "facilities_camera_space_invalid",
                "a camera can only watch a space of its own venue",
              );
            requirePermission(a, "cameras.manage", space.scopePath);
            const n = await em.nativeUpdate(
              VenueCameraRow,
              { id: cam.id, version: req.version, removedAt: null },
              {
                name,
                spaceId: space.id,
                scopeId: space.branchScopeId,
                scopePath: space.scopePath,
                draftUntil: null,
                version: req.version + 1,
                updatedAt: new Date(now),
              },
            );
            if (n === 0) throw stale();
            return {
              cam: await em.findOneOrFail(VenueCameraRow, { id: cam.id }, { refresh: true }),
              input,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "camera.stream_added",
            scopePath: out.cam.scopePath,
            target: { type: "venue_camera", id: out.cam.id },
            changes: [
              { field: "connection", after: out.cam.connection, class: "internal" },
              { field: "spaceId", after: out.cam.spaceId ?? "", class: "internal" },
              { field: "version", after: out.cam.version, class: "public" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          // Decide at once: a session with recording on may already run in its space.
          await regateAcademy(a.tenantID, out.cam.id).catch(() => null);
          return wireOf(out.cam, out.input, now);
        },
      );
    }),
);

const phoneCodeWire = (c: PhoneCodeRecord, now: number): PhoneCodeWire => {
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
    cameraId: c.cameraId ?? null,
  };
};

/**
 * Make a one-time code that pairs a phone with one venue ("Use a phone", step 2). It works for 10 minutes, once, for
 * this venue only; a newer code cancels the older one. The code is in this answer (and the 24-hour replay record,
 * useless after its 10 minutes); the database keeps only its SHA-256 until it is used or runs out.
 */
export const createPhoneCode = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/phone-codes",
    sensitive: true, // the answer carries the one-time code
  },
  async (req: { venueId: string; idempotencyKey: string }): Promise<NewPhoneCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createPhoneCode",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          if (!streamProvider()) throw unavailable();
          const now = Date.now();
          const { places } = await placesAndSessions(a, now, now + 60_000);
          const venue = venueOr404(places, a, req.venueId, "cameras.manage");
          requirePermission(a, "cameras.manage", venue.scopePath);
          const code = newPairingCode();
          const expiresAt = new Date(now + PAIRING_CODE_TTL_MS);
          const id = newPublicId("phoneCameraCode");
          const { row, cancelled } = await withTenant(await getOrm(), a, async (em) => {
            const live = await em.find(PhoneCodeRow, {
              venueId: venue.id,
              usedAt: null,
              revokedAt: null,
              expiresAt: { $gt: new Date(now) },
            });
            for (const c of live) c.revokedAt = new Date(now);
            const made = em.create(PhoneCodeRow, {
              id,
              tenantId: a.tenantID,
              scopeId: venue.branchScopeId,
              scopePath: venue.scopePath,
              venueId: venue.id,
              expiresAt,
              usedAt: null,
              cameraId: null,
              revokedAt: null,
              createdBy: actorIdOf(a),
              createdAt: new Date(now),
            });
            await em.flush();
            return { row: made, cancelled: live.map((c) => c.id) };
          });
          await dropKeys(a.tenantID, { phoneCodeIds: cancelled });
          await putPhoneCodeKey(keyHash(code), a.tenantID, id, expiresAt);
          await recordAudit(a, a.tenantID, {
            action: "camera.phone_code_created",
            scopePath: venue.scopePath,
            target: { type: "venue_camera", id },
            changes: [
              { field: "venueId", after: venue.id, class: "internal" },
              { field: "cancelledCodes", after: cancelled.length, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return {
            ...phoneCodeWire(row, now),
            code: formatPairingCode(code),
            venueName: venue.name,
          };
        },
      );
    }),
);

async function phoneCodeOr404(a: AuthData, codeId: string): Promise<PhoneCodeRecord> {
  if (!tryFromPublicId("phoneCameraCode", codeId))
    throw coded.notFound("facilities_phone_code_not_found", "code not found");
  const row = await withTenant(await getOrm(), a, (em) => em.findOne(PhoneCodeRow, { id: codeId }));
  if (!row || !can(a, "cameras.manage", row.scopePath))
    throw coded.notFound("facilities_phone_code_not_found", "code not found");
  return row;
}

/** Where a phone code stands ("Waiting for the phone", paired, run out, cancelled). Never the code itself. */
export const phoneCode = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/phone-codes/:codeId",
  },
  async (req: { codeId: string }): Promise<PhoneCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      requirePermission(a, "cameras.manage", null);
      return phoneCodeWire(await phoneCodeOr404(a, req.codeId), Date.now());
    }),
);

/** Cancel a waiting phone code (the dialog's Cancel, or closing it): the phone can no longer use it. */
export const cancelPhoneCode = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/phone-codes/:codeId/cancel",
  },
  async (req: { codeId: string; idempotencyKey: string }): Promise<PhoneCodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelPhoneCode",
          key: req.idempotencyKey,
        },
        async () => {
          requirePermission(a, "cameras.manage", null);
          const found = await phoneCodeOr404(a, req.codeId);
          requirePermission(a, "cameras.manage", found.scopePath);
          const now = new Date();
          const row = await withTenant(await getOrm(), a, async (em) => {
            await em.nativeUpdate(
              PhoneCodeRow,
              { id: req.codeId, usedAt: null, revokedAt: null },
              { revokedAt: now },
            );
            return em.findOneOrFail(PhoneCodeRow, { id: req.codeId }, { refresh: true });
          });
          await dropKeys(a.tenantID, { phoneCodeIds: [req.codeId] });
          await recordAudit(a, a.tenantID, {
            action: "camera.phone_code_cancelled",
            scopePath: row.scopePath,
            target: { type: "venue_camera", id: row.id },
            changes: [
              { field: "state", after: phoneCodeWire(row, now.getTime()).state, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return phoneCodeWire(row, now.getTime());
        },
      );
    }),
);
