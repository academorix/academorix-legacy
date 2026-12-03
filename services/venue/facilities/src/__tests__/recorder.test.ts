// Academorix file contract:
// Purpose: proves the venue recorder (ACA-2832) end to end on the server: both switches off answer not_found; a
// pairing code works for 10 minutes, once and for one venue (a newer code or Cancel kills the older); only
// cameras.manage makes one; a recorder's windows are only booked sessions with recording on; the consent gate gives
// an arm lease only when every checked-in athlete has a filming consent; every upload is decided again (upload,
// discard, later), a replay never makes a second slot, an unpaired recorder is cut off, recordings go after 30 days,
// and another academy sees and reaches nothing.
// Boundary: no network, no camera, no box: the box's calls are made here with its credential header; uploads go to
// the local fake video storage (zero bytes of real footage).
// Runtime: encore test (facilities, with scheduling, attendance, safety, files, config)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md

import { withGlobal, withTenant } from "@academorix/db";
import { PAIRING_CODE_ALPHABET } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance, config, facilities, files, safety, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  giveFamilyConsent,
  syncU10IntoSafety,
} from "../../../../care/safety/src/__tests__/test-world";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  opsWorld,
  soonSession,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { RecorderCodeRow, RecordingRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { purgeOldRecordings } from "../modules/venues/functions/recorder-retention";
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

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof Error && "code" in e && typeof e.code === "string") return e.code;
    return String(e);
  }
}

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

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
const SHA = "c".repeat(64);
const MIN = 60_000;

describe("venue recorder: switched off", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld();
    // The platform kill switch as it ships (no global override): test files share one database and
    // run one after another, so an earlier camera file may have left it on.
    await setGlobalFlag("venue.cameras.available", null);
  }, 120_000);

  it("every staff endpoint answers not_found while the switches are off (the default everywhere)", async () => {
    const as = { authData: w.owner };
    expect(
      await code(
        facilities.createRecorderCode({ venueId: w.resources.venue, idempotencyKey: idem() }, as),
      ),
    ).toBe("not_found");
    expect(await code(facilities.venueCameras({ venueId: w.resources.venue }, as))).toBe(
      "not_found",
    );
    expect(
      await code(
        facilities.setSessionRecording({ eventId: "evt_x", idempotencyKey: idem(), on: true }, as),
      ),
    ).toBe("not_found");
  });

  it("the academy switch alone is not enough: the platform kill switch is off", async () => {
    await setTenantFlag(w.tenantId, "venue.cameras", true);
    expect(
      await code(
        facilities.createRecorderCode(
          { venueId: w.resources.venue, idempotencyKey: idem() },
          { authData: w.owner },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("venue recorder: switched on", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let branchManager: AuthData;
  let venue2: string;
  let court2: string;

  beforeAll(async () => {
    // This file pairs ten times: its own pairing allowance, whatever the camera files before it spent.
    await freshPairingAllowance();
    w = await opsWorld();
    other = await opsWorld();
    await setGlobalFlag("venue.cameras.available", true);
    await setTenantFlag(w.tenantId, "venue.cameras", true);
    await setTenantFlag(other.tenantId, "venue.cameras", true);
    branchManager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.branch.path)],
      name: "Branch Manager",
    });
    const v2 = await scheduling.saveResource(
      { idempotencyKey: idem(), kind: "venue", name: "North Park", branchScopeId: w.branch.id },
      { authData: w.owner },
    );
    venue2 = v2.id;
    const c2 = await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        kind: "court",
        name: "Court 2",
        branchScopeId: w.branch.id,
        parentId: venue2,
      },
      { authData: w.owner },
    );
    court2 = c2.id;
  }, 180_000);
  // Put the platform kill switch back (no global override), so the next file starts from the default.
  afterAll(() => setGlobalFlag("venue.cameras.available", null));

  const newCode = (venueId = w.resources.venue, who: AuthData = w.owner) =>
    facilities.createRecorderCode({ venueId, idempotencyKey: idem() }, { authData: who });
  const pair = (c: string, name = "Equipment room recorder") =>
    facilities.pairRecorder({ code: c, name, softwareVersion: "1.0.0" });
  const report = (credential: string, body: Record<string, unknown> = {}) =>
    facilities.recorderReport({ credential, ...body });

  describe("pairing", () => {
    it("a code is 6 symbols of the alphabet, shown as two groups, waiting for 10 minutes", async () => {
      const c = await newCode();
      expect(c.code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
      for (const ch of c.code.replace("-", "")) expect(PAIRING_CODE_ALPHABET).toContain(ch);
      expect(c.state).toBe("waiting");
      expect(c.secondsLeft).toBeGreaterThan(590);
      expect(c.secondsLeft).toBeLessThanOrEqual(600);
      expect(c.venueName).toBe("Sports Park");
      // The audit names the venue and never the code.
      const line = audited().find((e) => e.action === "recorder.code_created");
      expect(JSON.stringify(line)).not.toContain(c.code.replace("-", ""));
    });

    it("works once: the second pairing with the same code is refused, the code reads paired", async () => {
      const c = await newCode();
      const p = await pair(c.code.toLowerCase());
      expect(p.credential).toMatch(/^rec_[A-Za-z0-9_-]{43}$/);
      expect(p.venueName).toBe("Sports Park");
      expect(p.pollSeconds).toBe(30);
      expect(await stable(pair(c.code))).toBe("facilities_recorder_code_invalid");
      const after = await facilities.recorderCode({ codeId: c.codeId }, { authData: w.owner });
      expect(after.state).toBe("paired");
      expect(after.recorderId).toBe(p.recorderId);
    });

    it("runs out after 10 minutes: an expired code pairs nothing and reads expired", async () => {
      const c = await newCode();
      const past = new Date(Date.now() - MIN);
      await withGlobal(await getOrm(), (em) =>
        em.execute(`UPDATE recorder_keys SET expires_at = ? WHERE kind = 'pair_code'`, [past]),
      );
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.nativeUpdate(
          RecorderCodeRow,
          { id: c.codeId },
          { expiresAt: past, createdAt: new Date(past.getTime() - MIN) },
        ),
      );
      expect(await stable(pair(c.code))).toBe("facilities_recorder_code_invalid");
      expect(
        (await facilities.recorderCode({ codeId: c.codeId }, { authData: w.owner })).state,
      ).toBe("expired");
    });

    it("a newer code for the venue cancels the older; Cancel kills a waiting code", async () => {
      const first = await newCode();
      const second = await newCode();
      expect(
        (await facilities.recorderCode({ codeId: first.codeId }, { authData: w.owner })).state,
      ).toBe("cancelled");
      expect(await stable(pair(first.code))).toBe("facilities_recorder_code_invalid");
      const cancelled = await facilities.cancelRecorderCode(
        { codeId: second.codeId, idempotencyKey: idem() },
        { authData: w.owner },
      );
      expect(cancelled.state).toBe("cancelled");
      expect(await stable(pair(second.code))).toBe("facilities_recorder_code_invalid");
    });

    it("anything that is not a code gets the same answer as a wrong one", async () => {
      expect(await stable(pair("K0M-4Q9"))).toBe("facilities_recorder_code_invalid");
      expect(await stable(pair("AAAAAA"))).toBe("facilities_recorder_code_invalid");
    });

    it("only cameras.manage makes a code; a branch manager sees cameras but can't pair", async () => {
      expect(await code(newCode(w.resources.venue, branchManager))).toBe("permission_denied");
      expect(await code(newCode(w.resources.venue, w.coach))).toBe("permission_denied");
      expect(await code(newCode(w.resources.venue, w.guardian))).toBe("permission_denied");
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: branchManager },
      );
      expect(list.canManage).toBe(false);
    });

    it("is for one venue only: the recorder's cameras can't watch a space of another venue", async () => {
      const c = await newCode();
      const p = await pair(c.code);
      await report(p.credential, {
        found: [{ deviceKey: KEY_A, manufacturer: "Acme", model: "IPC-1" }],
      });
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      const rec = list.recorders.find((r) => r.id === p.recorderId);
      const found = rec?.found[0];
      expect(found?.manufacturer).toBe("Acme");
      expect(
        await stable(
          facilities.addRecorderCameras(
            {
              recorderId: p.recorderId,
              idempotencyKey: idem(),
              cameras: [{ foundId: found?.id ?? "", name: "Court cam", spaceId: court2 }],
            },
            { authData: w.owner },
          ),
        ),
      ).toBe("facilities_camera_space_invalid");
      // The other venue lists none of it.
      const there = await facilities.venueCameras({ venueId: venue2 }, { authData: w.owner });
      expect(there.recorders).toEqual([]);
      expect(there.cameras).toEqual([]);
    });
  });

  describe("recording", () => {
    let credential: string;
    let recorderId: string;
    let cameraId: string;
    let armedSession: string;

    beforeAll(async () => {
      const c = await newCode();
      const p = await pair(c.code);
      credential = p.credential;
      recorderId = p.recorderId;
      await report(credential, { found: [{ deviceKey: KEY_B }] });
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      const found = list.recorders.find((r) => r.id === recorderId)?.found[0];
      const added = await facilities.addRecorderCameras(
        {
          recorderId,
          idempotencyKey: idem(),
          cameras: [
            { foundId: found?.id ?? "", name: "Pitch 1 north", spaceId: w.resources.pitch1 },
          ],
        },
        { authData: w.owner },
      );
      cameraId = added.cameras[0]?.id ?? "";
      // Safety knows U10 and its guardians (the ops world's links). Athlete 0's guardian agrees to
      // filming (and the first-use family consent); athlete 1 has none.
      await syncU10IntoSafety(w);
      await giveFamilyConsent(w.guardian);
      await safety.setConsent(
        {
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[0] ?? "",
          kind: "video",
          granted: true,
        },
        { authData: w.guardian },
      );
    }, 180_000);

    const mark = (eventId: string, athleteId: string) =>
      attendance.markAthlete(
        {
          eventId,
          idempotencyKey: idem(),
          athleteId,
          status: "present",
          method: "manual",
          note: null,
        },
        { authData: w.headCoach },
      );

    it("a session without recording switched on is never a window", async () => {
      // Two hours on, so it never overlaps the armed session below on the same pitch.
      await soonSession(w, 120, { resourceIds: [w.resources.pitch1] });
      const r = await report(credential, { cameras: [{ cameraId, picture: true }] });
      expect(r.switchedOn).toBe(true);
      expect(r.cameras).toEqual([{ cameraId, deviceKey: KEY_B, name: "Pitch 1 north" }]);
      expect(r.windows).toEqual([]);
    });

    it("recording on: a window, but no lease until someone is checked in (unknown is never nobody)", async () => {
      armedSession = await soonSession(w, 1, { resourceIds: [w.resources.pitch1] });
      await facilities.setSessionRecording(
        { eventId: armedSession, idempotencyKey: idem(), on: true },
        { authData: w.owner },
      );
      const r = await report(credential);
      const win = r.windows.find((x) => x.sessionId === armedSession);
      expect(win?.cameraId).toBe(cameraId);
      expect(win?.leaseId).toBeNull();
      expect(win?.hold).toBe("unknown");
    });

    it("every checked-in athlete has a filming consent: the gate arms and the box gets a lease", async () => {
      await mark(armedSession, w.u10.athletes[0] ?? "");
      const r = await report(credential);
      const win = r.windows.find((x) => x.sessionId === armedSession);
      expect(win?.leaseId).toMatch(/^rcl_/);
      expect(win?.hold).toBeNull();
      // The audit counts who was in; it names nobody.
      const armed = audited().find((e) => e.action === "camera.recording_armed");
      expect(armed?.changes).toEqual([{ field: "checkedIn", after: 1, class: "internal" }]);
      // The cameras list reads recording.
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      expect(list.cameras.find((c) => c.id === cameraId)?.state).toBe("recording");
    });

    it("the file of an armed session uploads, stores, and a replay never makes a second slot", async () => {
      const startedAt = new Date(Date.now() + 30_000).toISOString();
      const endedAt = new Date(Date.now() + 10 * MIN).toISOString();
      const ask = () =>
        facilities.announceRecording({
          credential,
          cameraId,
          sessionId: armedSession,
          startedAt,
          endedAt,
          sizeBytes: 4096,
          sha256: SHA,
        });
      const first = await ask();
      expect(first.decision).toBe("upload");
      const parts = first.upload?.parts ?? [];
      expect(parts.length).toBeGreaterThan(0);
      for (const part of parts)
        expect(
          (await storeUpload(tokenOf(part.url), "video/mp4", Buffer.alloc(part.sizeBytes))).status,
        ).toBe(200);
      const done = await facilities.recordingUploaded({
        credential,
        recordingId: first.recordingId ?? "",
      });
      expect(done.stored).toBe(true);
      const again = await ask();
      expect(again).toMatchObject({ recordingId: first.recordingId, decision: "stored" });
      // The same start with a different file is refused, not stored twice.
      expect(
        await stable(
          facilities.announceRecording({
            credential,
            cameraId,
            sessionId: armedSession,
            startedAt,
            endedAt,
            sizeBytes: 4096,
            sha256: KEY_A,
          }),
        ),
      ).toBe("facilities_recording_invalid");
      // The stored file is sealed: no one gets a download link for it, its slot's uploader included.
      const fileId = first.upload?.fileId ?? "";
      expect(await code(files.downloadUrl({ fileId }, { authData: w.owner }))).not.toBe("ok");
    });

    it("an athlete without consent checks in: no lease any more, and a file of that session is discarded", async () => {
      await mark(armedSession, w.u10.athletes[1] ?? "");
      const r = await report(credential);
      const win = r.windows.find((x) => x.sessionId === armedSession);
      expect(win?.leaseId).toBeNull();
      expect(win?.hold).toBe("consent_missing");
      const late = await facilities.announceRecording({
        credential,
        cameraId,
        sessionId: armedSession,
        startedAt: new Date(Date.now() + 60_000).toISOString(),
        endedAt: new Date(Date.now() + 5 * MIN).toISOString(),
        sizeBytes: 4096,
        sha256: SHA,
      });
      expect(late).toMatchObject({ decision: "discard", reason: "consent_missing", upload: null });
    });

    it("a file with no lease before it started is discarded (nothing records 'just in case')", async () => {
      // Later today, on the same pitch, after the other sessions: recording on, never armed.
      const s = await soonSession(w, 200, { resourceIds: [w.resources.pitch1] });
      await facilities.setSessionRecording(
        { eventId: s, idempotencyKey: idem(), on: true },
        { authData: w.owner },
      );
      const out = await facilities.announceRecording({
        credential,
        cameraId,
        sessionId: s,
        startedAt: new Date(Date.now() + 201 * MIN).toISOString(),
        endedAt: new Date(Date.now() + 205 * MIN).toISOString(),
        sizeBytes: 4096,
        sha256: SHA,
      });
      expect(out).toMatchObject({ decision: "discard", reason: "no_lease" });
    });

    it("switched off by the academy's Ops switch: no windows, and a buffered file waits (later)", async () => {
      await setTenantFlag(w.tenantId, "venue.cameras", false);
      const r = await report(credential);
      expect(r).toMatchObject({ switchedOn: false, windows: [] });
      const out = await facilities.announceRecording({
        credential,
        cameraId,
        sessionId: armedSession,
        startedAt: new Date(Date.now() + 90_000).toISOString(),
        endedAt: new Date(Date.now() + 6 * MIN).toISOString(),
        sizeBytes: 4096,
        sha256: SHA,
      });
      expect(out).toMatchObject({ decision: "later", reason: "switched_off", recordingId: null });
      await setTenantFlag(w.tenantId, "venue.cameras", true);
    });

    it("another academy's recorder reaches none of this academy's cameras or sessions", async () => {
      const c = await facilities.createRecorderCode(
        { venueId: other.resources.venue, idempotencyKey: idem() },
        { authData: other.owner },
      );
      const theirs = await pair(c.code);
      const out = await facilities.announceRecording({
        credential: theirs.credential,
        cameraId,
        sessionId: armedSession,
        startedAt: new Date(Date.now() + 120_000).toISOString(),
        endedAt: new Date(Date.now() + 7 * MIN).toISOString(),
        sizeBytes: 4096,
        sha256: SHA,
      });
      expect(out).toMatchObject({
        decision: "discard",
        reason: "camera_removed",
        recordingId: null,
      });
      expect(
        await code(
          facilities.venueCameras({ venueId: w.resources.venue }, { authData: other.owner }),
        ),
      ).toBe("not_found");
      const list = await facilities.venueCameras(
        { venueId: other.resources.venue },
        { authData: other.owner },
      );
      expect(list.cameras).toEqual([]);
      // RLS fails closed: read without the academy, the recordings table answers nothing.
      const unwrapped = await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM camera_recordings`),
      );
      expect(unwrapped[0]?.n).toBe("0");
    });

    it("recordings go 30 days after they were made, file and all", async () => {
      const stored = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(RecordingRow, { status: "stored" }),
      );
      expect(stored.length).toBeGreaterThan(0);
      const purged = await purgeOldRecordings(w.tenantId, new Date(Date.now() + 31 * 86_400_000));
      expect(purged).toBe(stored.length);
      const rows = await withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(FileRow, { purpose: "venue_recording" }),
      );
      expect(rows).toEqual([]);
      const after = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(RecordingRow, { id: { $in: stored.map((s) => s.id) } }),
      );
      expect(after.every((r) => r.status === "purged")).toBe(true);
    });

    it("unpairing cuts the box off at once and removes its cameras", async () => {
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      const rec = list.recorders.find((r) => r.id === recorderId);
      await facilities.unpairRecorder(
        { recorderId, idempotencyKey: idem(), version: rec?.version ?? 1 },
        { authData: w.owner },
      );
      expect(await stable(report(credential))).toBe("facilities_recorder_not_paired");
      const after = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      expect(after.cameras.find((c) => c.id === cameraId)).toBeUndefined();
      expect(after.recorders.find((r) => r.id === recorderId)).toBeUndefined();
    });
  });

  it("a made-up credential is refused before anything is read", async () => {
    expect(await stable(report(`rec_${"x".repeat(43)}`))).toBe("facilities_recorder_not_paired");
    expect(await stable(report("not-a-credential"))).toBe("facilities_recorder_not_paired");
  });
});
