// Academorix file contract:
// Purpose: proves the venue recorder's finish respects the camera switches (ACA-2958 r1): with the platform kill
// switch or the academy's Ops switch off, `recordingUploaded` refuses, nothing is stored, the file is quarantined
// (row `discarded`, reason `switched_off`, file id kept, slot never completed) and the recorder retention deletes it
// on its next run; a switch flipped off between the links and the finish is refused the same way; switched on, the
// finish stores exactly as before. The audit carries ids only.
// Boundary: no network, no camera, no box: the box's calls are made here with its credential header; uploads go to
// the local fake video storage (zero bytes of real footage).
// Runtime: encore test (facilities, with scheduling, attendance, safety, files, config)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md

import { withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance, config, facilities, safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  giveFamilyConsent,
  syncU10IntoSafety,
} from "../../../../care/safety/src/__tests__/test-world";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import {
  opsWorld,
  soonSession,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { RecordingRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  purgeOldRecordings,
  QUARANTINED_SWITCHED_OFF,
} from "../modules/venues/functions/recorder-retention";
import { freshPairingAllowance } from "../modules/venues/functions/test-world";

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());
const audited = () => spy.mock.calls.map(([e]) => e);

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const setTenantFlag = (tenantId: string, key: string, value: boolean) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );
/** A global override; null clears it (the platform default: the kill switch off). */
const setGlobalFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

/** The stable code an error carries in its details (`withCode`), else its gRPC-style code. */
async function stable(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    const details = e instanceof Error && "details" in e ? e.details : null;
    const fields =
      details && typeof details === "object" && "fields" in details && Array.isArray(details.fields)
        ? details.fields
        : [];
    for (const f of fields)
      if (f && typeof f === "object" && "message" in f && typeof f.message === "string")
        return f.message;
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
}

const KEY = "d".repeat(64);
const SHA = "e".repeat(64);
const MIN = 60_000;
const CAMERA_NAME = "Pitch 1 south";

describe("venue recorder: the finish respects the camera switches", () => {
  let w: OpsWorld;
  let credential: string;
  let cameraId: string;
  let armedSession: string;

  beforeAll(async () => {
    await freshPairingAllowance();
    w = await opsWorld();
    await setGlobalFlag("venue.cameras.available", true);
    await setTenantFlag(w.tenantId, "venue.cameras", true);
    const c = await facilities.createRecorderCode(
      { venueId: w.resources.venue, idempotencyKey: idem() },
      { authData: w.owner },
    );
    const p = await facilities.pairRecorder({ code: c.code, name: "Kill switch recorder" });
    credential = p.credential;
    await facilities.recorderReport({ credential, found: [{ deviceKey: KEY }] });
    const list = await facilities.venueCameras(
      { venueId: w.resources.venue },
      { authData: w.owner },
    );
    const found = list.recorders.find((r) => r.id === p.recorderId)?.found[0];
    const added = await facilities.addRecorderCameras(
      {
        recorderId: p.recorderId,
        idempotencyKey: idem(),
        cameras: [{ foundId: found?.id ?? "", name: CAMERA_NAME, spaceId: w.resources.pitch1 }],
      },
      { authData: w.owner },
    );
    cameraId = added.cameras[0]?.id ?? "";
    // Athlete 0's guardian agrees to filming; athlete 0 is the only one checked in, so the gate arms.
    await syncU10IntoSafety(w);
    await giveFamilyConsent(w.guardian);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.u10.athletes[0] ?? "", kind: "video", granted: true },
      { authData: w.guardian },
    );
    armedSession = await soonSession(w, 1, { resourceIds: [w.resources.pitch1] });
    await facilities.setSessionRecording(
      { eventId: armedSession, idempotencyKey: idem(), on: true },
      { authData: w.owner },
    );
    await attendance.markAthlete(
      {
        eventId: armedSession,
        idempotencyKey: idem(),
        athleteId: w.u10.athletes[0] ?? "",
        status: "present",
        method: "manual",
        note: null,
      },
      { authData: w.headCoach },
    );
    const r = await facilities.recorderReport({ credential });
    // The gate armed: the box holds a lease for the session (the files below are leased, not "just in case").
    if (!r.windows.find((x) => x.sessionId === armedSession)?.leaseId?.startsWith("rcl_"))
      throw new Error("the armed session gave no lease");
  }, 240_000);
  // Put the platform kill switch back (no global override), so the next file starts from the default.
  afterAll(() => setGlobalFlag("venue.cameras.available", null));

  /** Announce one file of the armed session, `offsetSeconds` from now (each test its own start). */
  const announce = (offsetSeconds: number) =>
    facilities.announceRecording({
      credential,
      cameraId,
      sessionId: armedSession,
      startedAt: new Date(Date.now() + offsetSeconds * 1000).toISOString(),
      endedAt: new Date(Date.now() + 8 * MIN).toISOString(),
      sizeBytes: 4096,
      sha256: SHA,
    });
  const put = async (parts: { url: string; sizeBytes: number }[]) => {
    for (const part of parts)
      expect(
        (
          await storeUpload(
            part.url.split("/").pop() ?? "",
            "video/mp4",
            Buffer.alloc(part.sizeBytes),
          )
        ).status,
      ).toBe(200);
  };
  const recording = async (id: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.findOne(RecordingRow, { id }));
  const slots = async (ownerId: string) =>
    withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(FileRow, { ownerId, purpose: "venue_recording" }),
    );
  const finish = (recordingId: string) => facilities.recordingUploaded({ credential, recordingId });

  it("switched on: a finished upload is stored exactly as before", async () => {
    const a = await announce(30);
    expect(a.decision).toBe("upload");
    await put(a.upload?.parts ?? []);
    const done = await finish(a.recordingId ?? "");
    expect(done).toEqual({ recordingId: a.recordingId, stored: true });
    expect((await recording(a.recordingId ?? ""))?.status).toBe("stored");
    expect(audited().some((e) => e.action === "camera.recording_stored")).toBe(true);
  });

  it("the platform kill switch off at the finish: refused, nothing stored, quarantined, deleted by retention", async () => {
    const a = await announce(40);
    expect(a.decision).toBe("upload");
    const id = a.recordingId ?? "";
    await put(a.upload?.parts ?? []);
    await setGlobalFlag("venue.cameras.available", false);
    try {
      expect(await stable(finish(id))).toBe("facilities_cameras_not_available");
      // Nothing stored: the row is out of every list, keeps its file id (the quarantine), the slot is not completed.
      const row = await recording(id);
      expect(row).toMatchObject({
        status: "discarded",
        discardReason: QUARANTINED_SWITCHED_OFF,
        storedAt: null,
        purgedAt: null,
      });
      expect(row?.fileId).toBe(a.upload?.fileId);
      const held = await slots(id);
      expect(held.length).toBeGreaterThan(0);
      expect(held.every((f) => f.status !== "stored" && f.status !== "clean")).toBe(true);
      // The audit: ids and the reason word only, never a camera, venue or file name.
      const line = audited().find((e) => e.action === "camera.recording_discarded");
      expect(line?.changes).toEqual([
        { field: "recordingId", after: id, class: "internal" },
        { field: "decision", after: QUARANTINED_SWITCHED_OFF, class: "internal" },
      ]);
      const text = JSON.stringify(line);
      for (const word of [CAMERA_NAME, "Sports Park", "Kill switch recorder", ".mp4"])
        expect(text).not.toContain(word);
      // A second finish stores nothing; the box asking again is told to delete its copy.
      expect(await stable(finish(id))).toBe("facilities_recording_not_uploading");
      expect((await recording(id))?.status).toBe("discarded");
      // A new file announced while off makes no row at all (the box keeps it and asks later).
      const rows = async () =>
        withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.count(RecordingRow, { cameraId }),
        );
      const before = await rows();
      const off = await announce(50);
      expect(off).toMatchObject({ decision: "later", reason: "switched_off", recordingId: null });
      expect(await rows()).toBe(before);
    } finally {
      await setGlobalFlag("venue.cameras.available", true);
    }
    const kept = await recording(id);
    const replay = await facilities.announceRecording({
      credential,
      cameraId,
      sessionId: armedSession,
      startedAt: kept?.startedAt.toISOString() ?? "",
      endedAt: kept?.endedAt.toISOString() ?? "",
      sizeBytes: 4096,
      sha256: SHA,
    });
    expect(replay).toMatchObject({
      recordingId: id,
      decision: "discard",
      reason: QUARANTINED_SWITCHED_OFF,
      upload: null,
    });
    // Switching back on never revives it: the finish is still refused.
    expect(await stable(finish(id))).toBe("facilities_recording_not_uploading");
    // The recorder retention (the only deleter) removes the quarantined file on its next run, whatever its age.
    spy.mockClear();
    expect(await purgeOldRecordings(w.tenantId)).toBeGreaterThanOrEqual(1);
    expect(await slots(id)).toEqual([]);
    const after = await recording(id);
    expect(after?.status).toBe("discarded");
    expect(after?.purgedAt).not.toBeNull();
    const purged = audited().find(
      (e) => e.action === "camera.recording_purged" && JSON.stringify(e).includes(id),
    );
    expect(purged?.changes).toEqual([{ field: "recordingId", after: id, class: "internal" }]);
    // Run again: nothing left to delete for it.
    spy.mockClear();
    await purgeOldRecordings(w.tenantId);
    expect(
      audited().some(
        (e) => e.action === "camera.recording_purged" && JSON.stringify(e).includes(id),
      ),
    ).toBe(false);
  });

  it("the academy switch flipped off mid-upload: refused at the finish", async () => {
    const a = await announce(60);
    expect(a.decision).toBe("upload");
    const id = a.recordingId ?? "";
    const parts = a.upload?.parts ?? [];
    const half = Math.ceil(parts.length / 2);
    await put(parts.slice(0, half));
    await setTenantFlag(w.tenantId, "venue.cameras", false);
    try {
      await put(parts.slice(half));
      expect(await stable(finish(id))).toBe("facilities_cameras_not_available");
      expect(await recording(id)).toMatchObject({
        status: "discarded",
        discardReason: QUARANTINED_SWITCHED_OFF,
        storedAt: null,
      });
    } finally {
      await setTenantFlag(w.tenantId, "venue.cameras", true);
    }
    await purgeOldRecordings(w.tenantId);
    expect(await slots(id)).toEqual([]);
  });
});
