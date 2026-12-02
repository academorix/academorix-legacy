import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import {
  isRecorderCredential,
  isVenueLiveUrl,
  leaseValidUntil,
  normalisePairingCode,
  RECORDER_HORIZON_MS,
  RECORDER_POLL_SECONDS,
  recorderWindows,
  RECORDING_MAX_BYTES,
  RECORDING_SLACK_MS,
  recordingUploadDecision,
  type RecordingGateDecision,
  type RecordingUploadDecision,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { clientIp, hit, limitNetworkOf } from "../../../../../../platform/service-kit/rate-limit";
import { recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  ArmLeaseRow,
  FoundCameraRow,
  RecorderCodeRow,
  RecorderRow,
  RecordingRow,
  VenueCameraRow,
  type RecorderRecord,
  type RecordingRecord,
} from "../../../database/entities/entities";
import { liveForRecorder } from "./live-view-shared";
import { getOrm } from "../../../database/orm";
import { credentialOwner, dropKeys, redeemPairCode, rememberAcademy } from "./recorder-keys";
import { recorderLimits } from "./recorder-limit";
import { QUARANTINED_SWITCHED_OFF } from "./recorder-retention";
import {
  cleanDeviceWord,
  cleanName,
  cleanVersion,
  count,
  isDeviceKey,
  isSha256,
  keyHash,
  newRecorderCredential,
  PAIR_GLOBAL,
  PAIR_PER_NETWORK,
  PER_RECORDER,
  plausibleInstant,
  sessionById,
  watchedSpaceIds,
} from "./recorder-rules";
import {
  camerasOn,
  gateNow,
  placesAndSessions,
  RECORDER_ACTOR,
  recorderCaller,
} from "./recorder-shared";
import { recordingOnFor } from "./recorder-staff";
import type {
  RecorderPairWire,
  RecorderRecordingWire,
  RecorderReportWire,
  RecorderUploadLinksWire,
  RecorderWindowWire,
} from "./recorder-wire";
import { gate } from "../../facilities/functions/gate.function";

/*
 * The venue recorder, the box's side (ACA-2832, Cameras 3; DPIA addendum 2026-11-29). The box calls these over
 * outbound HTTPS; nothing here ever calls the box. No session: pairing answers to a one-time code, everything else to
 * the box's credential in `X-Recorder-Credential` (looked up by its SHA-256 in `recorder_keys`; an unpaired recorder
 * is refused at once). The academy comes from the recorder's own row, never from the request, and every read and
 * write runs under that academy's RLS. The box is told its venue's name, its cameras' ids and the start and end of the
 * sessions to record; never a name, a roster, a check-in or a consent answer.
 */

/** The most found cameras one report may list (a venue network rarely has more). */
const FOUND_MAX = 64;

const notPaired = () =>
  coded.unauthenticated(
    "facilities_recorder_not_paired",
    "this recorder is not paired: pair it again",
  );

const badCode = () =>
  coded.invalidArgument(
    "facilities_recorder_code_invalid",
    "that code is not valid any more: make a new one in Academorix",
  );

/** The recorder a credential opens, its academy and the server-built caller its requests act through. */
export async function recorderOf(
  credential: string | undefined,
): Promise<{ tenantId: string; rec: RecorderRecord; auth: AuthData }> {
  if (!isRecorderCredential(credential)) throw notPaired();
  const owner = await credentialOwner(keyHash(credential));
  if (!owner) throw notPaired();
  const rec = await withTenant(await getOrm(), { tenantID: owner.tenantId }, (em) =>
    em.findOne(RecorderRow, { id: owner.recorderId, revokedAt: null }),
  );
  if (!rec) throw notPaired();
  await hit(recorderLimits, PER_RECORDER, rec.id);
  return { tenantId: owner.tenantId, rec, auth: recorderCaller(owner.tenantId, rec.pairedBy) };
}

/**
 * Pair a box with the venue its code was made for. The code works once (its key is deleted in the same transaction
 * that stores the new credential) and only until it runs out; any wrong, used, cancelled or expired code gets the
 * same answer. Rate-limited per network and across the platform. The credential is in this answer only.
 */
export const pairRecorder = api(
  { expose: true, auth: false, method: "POST", path: "/facilities/recorder/pair", sensitive: true },
  async (req: {
    code: string;
    name?: string;
    softwareVersion?: string;
  }): Promise<RecorderPairWire> =>
    guard(async () => {
      // Fail closed: with the counters down, guessing codes is refused rather than unmetered.
      await hit(recorderLimits, PAIR_PER_NETWORK, limitNetworkOf(clientIp()), Date.now(), true);
      await hit(recorderLimits, PAIR_GLOBAL, "all", Date.now(), true);
      const code = normalisePairingCode(req.code);
      if (!code) throw badCode();
      const recorderId = newPublicId("venueRecorder");
      const credential = newRecorderCredential();
      const redeemed = await redeemPairCode(keyHash(code), keyHash(credential), recorderId);
      if (!redeemed) throw badCode();
      const { tenantId, codeId } = redeemed;
      try {
        const orm = await getOrm();
        const codeRow = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.findOne(RecorderCodeRow, { id: codeId }),
        );
        if (!codeRow) throw badCode();
        const auth = recorderCaller(tenantId, codeRow.createdBy);
        await gate.requireModuleForAcademy("facilities", tenantId);
        if (!(await camerasOn(auth))) throw badCode();
        const now = Date.now();
        const { places } = await placesAndSessions(auth, now, now + 60_000);
        const venue = places.find((p) => p.id === codeRow.venueId && p.kind === "venue");
        if (!venue) throw badCode();
        const rec = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          // Single use again under RLS: the code row flips only while it is still waiting.
          const n = await em.nativeUpdate(
            RecorderCodeRow,
            { id: codeId, usedAt: null, revokedAt: null, expiresAt: { $gt: new Date(now) } },
            { usedAt: new Date(now), recorderId },
          );
          if (n === 0) throw badCode();
          const row = em.create(RecorderRow, {
            id: recorderId,
            tenantId,
            scopeId: codeRow.scopeId,
            scopePath: codeRow.scopePath,
            venueId: codeRow.venueId,
            name: cleanName(req.name) ?? "Recorder",
            pairedAt: new Date(now),
            pairedBy: codeRow.createdBy,
            codeId,
            softwareVersion: cleanVersion(req.softwareVersion),
            lastSeenAt: new Date(now),
            bufferUsedBytes: 0,
            bufferCapBytes: 0,
            pendingUploads: 0,
            lostFiles: 0,
            revokedAt: null,
            revokedBy: null,
            version: 1,
            createdAt: new Date(now),
            updatedAt: new Date(now),
          });
          await em.flush();
          return row;
        });
        await rememberAcademy(tenantId, keyHash(`academy:${tenantId}`));
        await recordSystemAudit(tenantId, RECORDER_ACTOR, {
          action: "recorder.paired",
          scopePath: rec.scopePath,
          target: { type: "venue_recorder", id: rec.id },
          changes: [
            { field: "venueId", after: rec.venueId, class: "internal" },
            { field: "codeId", after: codeId, class: "internal" },
          ],
          dedupeKey: `recorder.paired:${rec.id}`,
        });
        return {
          recorderId: rec.id,
          credential,
          venueName: venue.name,
          pollSeconds: RECORDER_POLL_SECONDS,
        };
      } catch (e) {
        // Nothing paired: the credential stored with the redeem goes again (the code stays used up).
        await dropKeys(tenantId, { recorderIds: [recorderId] });
        throw e;
      }
    }),
);

/** One camera the box found on the venue's network. */
export interface ReportFoundCamera {
  deviceKey: string;
  manufacturer?: string;
  model?: string;
}

/** One of the box's cameras and whether it gives a picture. */
export interface ReportCamera {
  cameraId: string;
  picture: boolean;
}

export interface RecorderReportRequest {
  credential?: Header<"X-Recorder-Credential">;
  softwareVersion?: string;
  found?: ReportFoundCamera[];
  cameras?: ReportCamera[];
  buffer?: {
    usedBytes?: number;
    capacityBytes?: number;
    pendingUploads?: number;
    lostFiles?: number;
  };
  /**
   * Where the box serves the coach live view on the venue's network (ACA-2833): `https://`, a private address or a
   * `.local` name. Anything else (a public address above all) is ignored and the venue way is not offered.
   */
  venueLive?: { url?: string };
}

/**
 * The box's poll (every 30 seconds): it says what it found and how its cameras and buffer are, and is told its
 * cameras and the windows to record for the next day. For a window running now the server evaluates the consent gate
 * and, only when it arms, gives an arm lease (the box records only while it holds one). While a switch is off there
 * are no windows at all (`switchedOn: false`): nothing new is recorded.
 */
export const recorderReport = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/facilities/recorder/report",
    sensitive: true,
  },
  async (req: RecorderReportRequest): Promise<RecorderReportWire> =>
    guard(async () => {
      const { tenantId, rec, auth } = await recorderOf(req.credential);
      await gate.requireModuleForAcademy("facilities", tenantId);
      const now = Date.now();
      const orm = await getOrm();
      const found = (req.found ?? []).slice(0, FOUND_MAX).filter((f) => isDeviceKey(f.deviceKey));
      const health = new Map(
        (req.cameras ?? []).flatMap((c) =>
          typeof c.cameraId === "string" && typeof c.picture === "boolean"
            ? [[c.cameraId, c.picture]]
            : [],
        ),
      );
      const cameras = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        await em.nativeUpdate(
          RecorderRow,
          { id: rec.id, revokedAt: null },
          {
            lastSeenAt: new Date(now),
            softwareVersion: cleanVersion(req.softwareVersion) ?? rec.softwareVersion ?? null,
            bufferUsedBytes: count(req.buffer?.usedBytes),
            bufferCapBytes: count(req.buffer?.capacityBytes),
            pendingUploads: count(req.buffer?.pendingUploads, 100_000),
            lostFiles: count(req.buffer?.lostFiles, 100_000),
            liveVenueUrl: isVenueLiveUrl(req.venueLive?.url) ? req.venueLive.url : null,
            updatedAt: new Date(now),
          },
        );
        for (const f of found) {
          const row = await em.findOne(FoundCameraRow, {
            recorderId: rec.id,
            deviceKey: f.deviceKey,
          });
          if (row) {
            row.lastSeenAt = new Date(now);
            row.manufacturer = cleanDeviceWord(f.manufacturer) ?? row.manufacturer ?? null;
            row.model = cleanDeviceWord(f.model) ?? row.model ?? null;
          } else
            em.create(FoundCameraRow, {
              id: newPublicId("recorderFoundCamera"),
              tenantId,
              recorderId: rec.id,
              deviceKey: f.deviceKey,
              manufacturer: cleanDeviceWord(f.manufacturer),
              model: cleanDeviceWord(f.model),
              firstSeenAt: new Date(now),
              lastSeenAt: new Date(now),
            });
        }
        const cams = await em.find(
          VenueCameraRow,
          { recorderId: rec.id, removedAt: null },
          { orderBy: { id: "asc" } },
        );
        for (const c of cams) {
          const picture = health.get(c.id);
          if (picture === undefined) continue;
          if (picture) {
            c.picture = true;
            c.lastPictureAt = new Date(now);
            c.offlineSince = null;
          } else {
            if (c.picture !== false) c.offlineSince = new Date(now);
            c.picture = false;
          }
        }
        await em.flush();
        return cams;
      });
      const base = {
        serverTime: new Date(now).toISOString(),
        pollSeconds: RECORDER_POLL_SECONDS,
        cameras: cameras.flatMap((c) =>
          c.deviceKey ? [{ cameraId: c.id, deviceKey: c.deviceKey, name: c.name }] : [],
        ),
      };
      const switchesOn = await camerasOn(auth);
      const { places, sessions } = await placesAndSessions(
        auth,
        now - RECORDING_SLACK_MS,
        now + RECORDER_HORIZON_MS,
      );
      const venueName = places.find((p) => p.id === rec.venueId)?.name ?? "";
      if (!switchesOn || !cameras.length)
        return {
          ...base,
          venueName,
          switchedOn: switchesOn,
          windows: [],
          live: { views: [], feeds: [] },
        };
      const on = await withTenant(orm, { tenantID: tenantId }, (em) =>
        recordingOnFor(
          em,
          sessions.map((s) => s.id),
        ),
      );
      const windows = recorderWindows(
        cameras.map((c) => ({ id: c.id, spaceIds: watchedSpaceIds(places, c.spaceId ?? "") })),
        sessions,
        on,
        now - RECORDING_SLACK_MS,
      );
      const out: RecorderWindowWire[] = [];
      const gates = new Map<string, RecordingGateDecision>();
      for (const w of windows) {
        const running =
          Date.parse(w.startsAt) - RECORDING_SLACK_MS <= now && now < Date.parse(w.endsAt);
        if (!running) {
          out.push({ ...w, leaseId: null, leaseValidUntil: null, hold: "upcoming" });
          continue;
        }
        let verdict = gates.get(w.sessionId);
        if (!verdict) {
          verdict = await gateNow(auth, w.sessionId, true, switchesOn);
          gates.set(w.sessionId, verdict);
        }
        if (!verdict.arm) {
          out.push({ ...w, leaseId: null, leaseValidUntil: null, hold: verdict.hold });
          continue;
        }
        const checkedIn = verdict.checkedIn;
        const lease = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const live = await em.findOne(
            ArmLeaseRow,
            { cameraId: w.cameraId, eventId: w.sessionId, validUntil: { $gt: new Date(now) } },
            { orderBy: { issuedAt: "asc" } },
          );
          if (live) return { lease: live, fresh: false };
          const row = em.create(ArmLeaseRow, {
            id: newPublicId("cameraArmLease"),
            tenantId,
            cameraId: w.cameraId,
            recorderId: rec.id,
            eventId: w.sessionId,
            issuedAt: new Date(now),
            validUntil: new Date(leaseValidUntil(w.endsAt)),
            checkedIn,
          });
          await em.flush();
          return { lease: row, fresh: true };
        });
        if (lease.fresh)
          await recordSystemAudit(tenantId, RECORDER_ACTOR, {
            action: "camera.recording_armed",
            scopePath: rec.scopePath,
            target: { type: "venue_camera", id: w.cameraId, eventId: w.sessionId },
            changes: [{ field: "checkedIn", after: checkedIn, class: "internal" }],
            dedupeKey: `camera.recording_armed:${lease.lease.id}`,
          });
        out.push({
          ...w,
          leaseId: lease.lease.id,
          leaseValidUntil: lease.lease.validUntil.toISOString(),
          hold: null,
        });
      }
      // The coach live view (ACA-2833): the views it may serve, decided by the same gates as the windows above.
      const live = await liveForRecorder(
        auth,
        cameras.map((c) => c.id),
        gates,
        now,
      );
      return { ...base, venueName, switchedOn: true, windows: out, live };
    }),
);

export interface AnnounceRecordingRequest {
  credential?: Header<"X-Recorder-Credential">;
  cameraId: string;
  sessionId: string;
  /** The lease the box held when it started (the server checks its own record, not this id alone). */
  leaseId?: string;
  startedAt: string;
  endedAt: string;
  sizeBytes: number;
  sha256: string;
}

/** How long the box waits before asking again about a file the server could not decide yet. */
const LATER_SECONDS = 300;

async function linksFor(
  auth: AuthData,
  row: RecordingRecord,
): Promise<RecorderUploadLinksWire | null> {
  if (row.fileId) {
    const again = await files.resignRecordingUpload(
      { ownerId: row.id, fileId: row.fileId },
      { authData: auth },
    );
    if (again.pending)
      return {
        fileId: row.fileId,
        uploadId: again.uploadId,
        partSize: again.partSize,
        parts: again.parts,
        ...(again.resumable ? { resumable: again.resumable } : {}),
        expiresAt: again.expiresAt,
      };
    return null;
  }
  const up = await files.requestRecordingUpload(
    { ownerId: row.id, sizeBytes: row.sizeBytes },
    { authData: auth },
  );
  await withTenant(await getOrm(), { tenantID: row.tenantId }, (em) =>
    em.nativeUpdate(
      RecordingRow,
      { id: row.id, fileId: null },
      { fileId: up.file.id, updatedAt: new Date() },
    ),
  );
  return {
    fileId: up.file.id,
    uploadId: up.uploadId,
    partSize: up.partSize,
    parts: up.parts,
    ...(up.resumable ? { resumable: up.resumable } : {}),
    expiresAt: up.expiresAt,
  };
}

/**
 * The box announces one recording file and asks where to send it. The server decides it again
 * (`recordingUploadDecision`): `upload` with fresh links into the private video storage, `discard` (the box deletes
 * the file now), or `later` (the server could not read the switches, attendance or consent: keep it and ask again).
 * The same file announced again (a retry after the internet came back) gets the same recording, fresh links while it
 * is still uploading, or `stored`; never a second slot.
 */
export const announceRecording = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/facilities/recorder/recordings",
    sensitive: true,
  },
  async (req: AnnounceRecordingRequest): Promise<RecorderRecordingWire> =>
    guard(async () => {
      const { tenantId, rec, auth } = await recorderOf(req.credential);
      await gate.requireModuleForAcademy("facilities", tenantId);
      const now = Date.now();
      if (
        !tryFromPublicId("venueCamera", req.cameraId) ||
        !tryFromPublicId("event", req.sessionId) ||
        !plausibleInstant(req.startedAt, now) ||
        !plausibleInstant(req.endedAt, now) ||
        !isSha256(req.sha256) ||
        !Number.isInteger(req.sizeBytes) ||
        req.sizeBytes <= 0 ||
        req.sizeBytes > RECORDING_MAX_BYTES
      )
        throw coded.invalidArgument(
          "facilities_recording_invalid",
          "that recording's details are not valid",
        );
      const orm = await getOrm();
      const startedAt = new Date(req.startedAt);
      const existing = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.findOne(RecordingRow, { cameraId: req.cameraId, eventId: req.sessionId, startedAt }),
      );
      if (existing) {
        if (
          existing.recorderId !== rec.id ||
          existing.sha256 !== req.sha256 ||
          existing.sizeBytes !== req.sizeBytes
        )
          throw coded.invalidArgument(
            "facilities_recording_invalid",
            "a different file was already announced for this camera, session and start",
          );
        return replayAnswer(auth, existing);
      }
      const switchesOn = await camerasOn(auth);
      const camera = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.findOne(VenueCameraRow, { id: req.cameraId, recorderId: rec.id, removedAt: null }),
      );
      const start = startedAt.getTime();
      const end = Date.parse(req.endedAt);
      const { places, sessions } = await placesAndSessions(
        auth,
        start - 6 * 3_600_000,
        end + 6 * 3_600_000,
      );
      const watched = camera ? watchedSpaceIds(places, camera.spaceId ?? "") : new Set<string>();
      const found = sessionById(sessions, req.sessionId);
      const session = found && found.resourceIds.some((r) => watched.has(r)) ? found : null;
      const { recordingOn, leaseIssuedAt } = await withTenant(
        orm,
        { tenantID: tenantId },
        async (em) => {
          const on = await recordingOnFor(em, [req.sessionId]);
          const lease = camera
            ? await em.findOne(
                ArmLeaseRow,
                { cameraId: camera.id, eventId: req.sessionId, recorderId: rec.id },
                { orderBy: { issuedAt: "asc" } },
              )
            : null;
          return {
            recordingOn: on.has(req.sessionId),
            leaseIssuedAt: lease ? lease.issuedAt.toISOString() : null,
          };
        },
      );
      const verdict = await gateNow(auth, req.sessionId, recordingOn, switchesOn);
      const decision: RecordingUploadDecision = recordingUploadDecision({
        switchesOn,
        cameraActive: camera !== null,
        session,
        recordingOn,
        leaseIssuedAt,
        startedAt: req.startedAt,
        endedAt: req.endedAt,
        sizeBytes: req.sizeBytes,
        gate: verdict,
        now,
      });
      if (decision.decision === "later")
        return {
          recordingId: null,
          decision: "later",
          reason: decision.reason,
          upload: null,
          retryAfterSeconds: LATER_SECONDS,
        };
      // A file that never matched one of this recorder's cameras is not kept at all (nothing to attach it to).
      if (!camera)
        return {
          recordingId: null,
          decision: "discard",
          reason: "camera_removed",
          upload: null,
          retryAfterSeconds: null,
        };
      const row = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const made = em.create(RecordingRow, {
          id: newPublicId("cameraRecording"),
          tenantId,
          scopeId: camera.scopeId,
          scopePath: camera.scopePath,
          cameraId: camera.id,
          recorderId: rec.id,
          eventId: req.sessionId,
          startedAt,
          endedAt: new Date(end),
          sizeBytes: req.sizeBytes,
          sha256: req.sha256,
          status: decision.decision === "upload" ? "uploading" : "discarded",
          discardReason: decision.decision === "discard" ? decision.reason : null,
          fileId: null,
          decidedAt: new Date(now),
          storedAt: null,
          purgedAt: null,
          createdAt: new Date(now),
          updatedAt: new Date(now),
        });
        await em.flush();
        return made;
      });
      await recordSystemAudit(tenantId, RECORDER_ACTOR, {
        action:
          decision.decision === "upload"
            ? "camera.recording_accepted"
            : "camera.recording_discarded",
        scopePath: row.scopePath,
        target: { type: "venue_camera", id: camera.id, eventId: req.sessionId },
        changes: [
          { field: "recordingId", after: row.id, class: "internal" },
          {
            field: "decision",
            after: decision.decision === "discard" ? decision.reason : "upload",
            class: "internal",
          },
          { field: "minutes", after: Math.round((end - start) / 60_000), class: "internal" },
        ],
        dedupeKey: `camera.recording_decided:${row.id}`,
      });
      if (decision.decision === "discard")
        return {
          recordingId: row.id,
          decision: "discard",
          reason: decision.reason,
          upload: null,
          retryAfterSeconds: null,
        };
      return {
        recordingId: row.id,
        decision: "upload",
        reason: null,
        upload: await linksFor(auth, row),
        retryAfterSeconds: null,
      };
    }),
);

async function replayAnswer(auth: AuthData, row: RecordingRecord): Promise<RecorderRecordingWire> {
  if (row.status === "stored" || row.status === "purged")
    return {
      recordingId: row.id,
      decision: "stored",
      reason: null,
      upload: null,
      retryAfterSeconds: null,
    };
  if (row.status === "discarded")
    return {
      recordingId: row.id,
      decision: "discard",
      reason: row.discardReason ?? null,
      upload: null,
      retryAfterSeconds: null,
    };
  const links = await linksFor(auth, row);
  if (!links)
    return {
      recordingId: row.id,
      decision: "stored",
      reason: null,
      upload: null,
      retryAfterSeconds: null,
    };
  return {
    recordingId: row.id,
    decision: "upload",
    reason: null,
    upload: links,
    retryAfterSeconds: null,
  };
}

const switchedOffAtFinish = () =>
  coded.failedPrecondition(
    "facilities_cameras_not_available",
    "cameras are switched off: this recording is not kept, delete the file",
  );

/**
 * The finish of an upload while a camera switch is off (the academy's `venue.cameras` or the platform's
 * `venue.cameras.available`; ACA-2958 r1). Nothing is stored: the row stays out of every list (`discarded`, reason
 * `switched_off`) and keeps its file id, which is the quarantine — the slot is never completed, so nobody can read
 * it, and the recorder retention (`purgeOldRecordings`) deletes it on its next run; there is no other deleter. A
 * replayed announce answers `discard`, so the box deletes its copy too. The audit carries ids only.
 */
async function quarantineAtFinish(tenantId: string, row: RecordingRecord): Promise<never> {
  const now = new Date();
  const n = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.nativeUpdate(
      RecordingRow,
      { id: row.id, status: "uploading" },
      { status: "discarded", discardReason: QUARANTINED_SWITCHED_OFF, updatedAt: now },
    ),
  );
  if (n > 0)
    await recordSystemAudit(tenantId, RECORDER_ACTOR, {
      action: "camera.recording_discarded",
      scopePath: row.scopePath,
      target: { type: "venue_camera", id: row.cameraId, eventId: row.eventId },
      changes: [
        { field: "recordingId", after: row.id, class: "internal" },
        { field: "decision", after: QUARANTINED_SWITCHED_OFF, class: "internal" },
      ],
      dedupeKey: `camera.recording_quarantined:${row.id}`,
    });
  throw switchedOffAtFinish();
}

/**
 * Every part arrived: the recording is stored (the files service checks the size against what was declared). Only
 * while both camera switches are on: switched off, the finish is refused and the file quarantined for retention to
 * delete (`quarantineAtFinish`).
 */
export const recordingUploaded = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/facilities/recorder/recordings/:recordingId/done",
    sensitive: true,
  },
  async (req: {
    credential?: Header<"X-Recorder-Credential">;
    recordingId: string;
  }): Promise<{ recordingId: string; stored: boolean }> =>
    guard(async () => {
      const { tenantId, rec, auth } = await recorderOf(req.credential);
      await gate.requireModuleForAcademy("facilities", tenantId);
      if (!tryFromPublicId("cameraRecording", req.recordingId))
        throw coded.notFound("facilities_recording_not_found", "recording not found");
      const orm = await getOrm();
      const row = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.findOne(RecordingRow, { id: req.recordingId, recorderId: rec.id }),
      );
      if (!row) throw coded.notFound("facilities_recording_not_found", "recording not found");
      if (row.status === "stored" || row.status === "purged")
        return { recordingId: row.id, stored: true };
      if (row.status !== "uploading" || !row.fileId)
        throw coded.failedPrecondition(
          "facilities_recording_not_uploading",
          "that recording is not being uploaded",
        );
      // The camera switches again, at the finish (ACA-2958 r1): the same fresh reads as every other device call, a
      // failed read is off. Off, the file is never stored: it is quarantined and retention deletes it.
      if (!(await camerasOn(auth))) return quarantineAtFinish(tenantId, row);
      await files.completeRecordingUpload(
        { ownerId: row.id, fileId: row.fileId },
        { authData: auth },
      );
      const now = new Date();
      const n = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.nativeUpdate(
          RecordingRow,
          { id: row.id, status: "uploading" },
          { status: "stored", storedAt: now, updatedAt: now },
        ),
      );
      // A finish that lost the race to a switched-off one (the row is quarantined now) stores nothing either.
      if (n === 0) {
        const after = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.findOne(RecordingRow, { id: row.id, recorderId: rec.id }),
        );
        if (after?.status === "stored" || after?.status === "purged")
          return { recordingId: row.id, stored: true };
        throw switchedOffAtFinish();
      }
      await recordSystemAudit(tenantId, RECORDER_ACTOR, {
        action: "camera.recording_stored",
        scopePath: row.scopePath,
        target: { type: "venue_camera", id: row.cameraId, eventId: row.eventId },
        changes: [{ field: "recordingId", after: row.id, class: "internal" }],
        dedupeKey: `camera.recording_stored:${row.id}`,
      });
      return { recordingId: row.id, stored: true };
    }),
);
