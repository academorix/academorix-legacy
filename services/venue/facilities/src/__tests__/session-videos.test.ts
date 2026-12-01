// Academorix file contract:
// Purpose: proves a recorded session becomes its match video (ACA-2831, Cameras 2) on facilities' side: nothing is filed while the switches are off; a session is filed only once it has settled (after the end, nothing still recording, no recorder holding files, an offline recorder waited for a day); one camera is chosen (most of the session, then most of the pitch); a recorder camera's files go in recording order and a streaming camera's finished provider recording goes as a short-lived address that is kept nowhere; video-analysis is asked as the person who switched recording on; each outcome is kept once (filed, not a match, has a video, nothing recorded) or tried again later (refused, outage, analysis off) until it gives up; a camera's pitch marks give the share the cameras list shows; another academy is never touched.
// Boundary: no network, no camera: rows are written here as the recorder and the gate would leave them, the provider is the fake (`fakeStreams`), and video-analysis' answer is stubbed (its own suite files for real).
// Runtime: encore test (written; run by the suite, not here)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

import { randomBytes } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { SESSION_VIDEO_SETTLE_MS, SESSION_VIDEO_WAIT_MAX_MS } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, facilities, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import {
  RecorderRow,
  RecordingRow,
  SessionRecordingRow,
  SessionVideoRow,
  StreamInputRow,
  StreamWindowRow,
  VenueCameraRow,
} from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { fileSessionVideosFor } from "../modules/venues/functions/session-videos";
import { fakeStreams } from "../modules/venues/functions/stream-provider-registry";

const MIN = 60_000;
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
/** An override; null clears it (a global one back to the platform default: the kill switch off). */
const flag = (layer: "global" | "tenant", key: string, value: boolean | null, tenantId?: string) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer,
      ...(tenantId ? { tenantId } : {}),
      key,
      value,
      reason: "test",
    },
    { authData: operator },
  );

const filing = vi.spyOn(video_analysis, "fileSessionVideo");
const audit = vi.spyOn(auditRecorded, "publish");
afterEach(() => {
  filing.mockReset();
  audit.mockClear();
});

const answer = (
  outcome: "filed" | "analysis_off" | "not_a_match" | "has_video" | "busy" | "too_late" | "refused",
  over: { matchId?: string | null; reason?: string | null; joined?: number } = {},
) => ({ outcome, matchId: null, reason: null, joined: 0, ...over });

/** What video-analysis was asked for one session (the last time), and as whom. */
function callFor(eventId: string) {
  const call = filing.mock.calls.filter(([req]) => req.eventId === eventId).at(-1);
  if (!call) throw new Error("test: video-analysis was not asked for this session");
  const [req, opts] = call;
  return { req, as: opts?.authData };
}

const inTenant = async <T>(w: OpsWorld, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);

/** A camera (as the recorder pairing or "Add a camera" leaves it), with pitch marks' share when given. */
async function camera(
  w: OpsWorld,
  connection: "recorder" | "own_stream",
  over: { recorderId?: string; pitchShare?: number | null } = {},
): Promise<string> {
  const id = newPublicId("venueCamera");
  await inTenant(w, async (em) => {
    const now = new Date();
    em.create(VenueCameraRow, {
      id,
      tenantId: w.tenantId,
      scopeId: w.branch.id,
      scopePath: w.branch.path,
      venueId: w.resources.venue,
      spaceId: w.resources.pitch1,
      name: `Camera ${id.slice(-4)}`,
      connection,
      draftUntil: null,
      recorderId: over.recorderId ?? null,
      deviceKey: connection === "recorder" ? randomBytes(32).toString("hex") : null,
      picture: true,
      lastPictureAt: now,
      offlineSince: null,
      pitchShare: over.pitchShare ?? null,
      removedAt: null,
      removedBy: null,
      version: 1,
      createdBy: w.owner.userID,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
  return id;
}

async function recorder(w: OpsWorld, pendingUploads = 0): Promise<string> {
  const id = newPublicId("venueRecorder");
  await inTenant(w, async (em) => {
    const now = new Date();
    em.create(RecorderRow, {
      id,
      tenantId: w.tenantId,
      scopeId: w.branch.id,
      scopePath: w.branch.path,
      venueId: w.resources.venue,
      name: "Equipment room recorder",
      pairedAt: now,
      pairedBy: w.owner.userID,
      codeId: newPublicId("recorderCode"),
      softwareVersion: "1.0.0",
      lastSeenAt: now,
      bufferUsedBytes: 0,
      bufferCapBytes: 1,
      pendingUploads,
      lostFiles: 0,
      liveVenueUrl: null,
      revokedAt: null,
      revokedBy: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
  return id;
}

/** One file the recorder stored for a session. */
async function file(
  w: OpsWorld,
  cameraId: string,
  recorderId: string,
  eventId: string,
  startedAt: number,
  minutes: number,
  status: "stored" | "uploading" = "stored",
): Promise<{ id: string; fileId: string }> {
  const id = newPublicId("cameraRecording");
  const fileId = newPublicId("file");
  await inTenant(w, async (em) => {
    const now = new Date();
    em.create(RecordingRow, {
      id,
      tenantId: w.tenantId,
      scopeId: w.branch.id,
      scopePath: w.branch.path,
      cameraId,
      recorderId,
      eventId,
      startedAt: new Date(startedAt),
      endedAt: new Date(startedAt + minutes * MIN),
      sizeBytes: 1000,
      sha256: "b".repeat(64),
      status,
      discardReason: null,
      fileId: status === "stored" ? fileId : null,
      decidedAt: now,
      storedAt: status === "stored" ? now : null,
      purgedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
  return { id, fileId };
}

async function recordingSwitch(w: OpsWorld, eventId: string, by: AuthData): Promise<void> {
  await inTenant(w, async (em) => {
    em.create(SessionRecordingRow, {
      eventId,
      tenantId: w.tenantId,
      scopeId: w.branch.id,
      scopePath: w.branch.path,
      recordingOn: true,
      setBy: by.userID,
      setAt: new Date(),
    });
    await em.flush();
  });
}

const decision = async (w: OpsWorld, eventId: string) =>
  inTenant(w, (em) =>
    em.findOne(SessionVideoRow, { eventId }, { filters: { scope: false }, refresh: true }),
  );

describe("session videos: switched off", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld();
    // The platform kill switch as it ships (no global override): test files share one database and
    // run one after another, so an earlier camera file may have left it on.
    await flag("global", "venue.cameras.available", null);
  }, 120_000);

  it("files nothing while the cameras switches are off", async () => {
    const rec = await recorder(w);
    const cam = await camera(w, "recorder", { recorderId: rec });
    const eventId = newPublicId("event");
    const start = Date.now() - 3 * 3_600_000;
    await file(w, cam, rec, eventId, start, 15);
    const r = await fileSessionVideosFor(w.tenantId);
    expect(r).toEqual({ filed: 0, waiting: 0, decided: 0, failed: 0 });
    expect(filing).not.toHaveBeenCalled();
    expect(await decision(w, eventId)).toBeNull();
  });
});

describe("session videos: switched on", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  beforeAll(async () => {
    fakeStreams.reset();
    w = await opsWorld();
    other = await opsWorld();
    await flag("global", "venue.cameras.available", true);
    await flag("tenant", "venue.cameras", true, w.tenantId);
    await flag("tenant", "venue.cameras", true, other.tenantId);
  }, 120_000);
  // Put the platform kill switch back (no global override), so the next file starts from the default.
  afterAll(() => flag("global", "venue.cameras.available", null));

  it("files a settled session: the recorder's files in order, asked as who switched recording on", async () => {
    const rec = await recorder(w);
    const cam = await camera(w, "recorder", { recorderId: rec, pitchShare: 0.78 });
    const eventId = newPublicId("event");
    const start = Date.now() - 2 * 3_600_000;
    const second = await file(w, cam, rec, eventId, start + 15 * MIN, 15);
    const first = await file(w, cam, rec, eventId, start, 15);
    await recordingSwitch(w, eventId, w.headCoach);
    const matchId = newPublicId("videoMatch");
    filing.mockResolvedValue(answer("filed", { matchId, joined: 2 }));
    const r = await fileSessionVideosFor(w.tenantId);
    expect(r.filed).toBe(1);
    const { req, as } = callFor(eventId);
    expect(req.eventId).toBe(eventId);
    expect(req.cameraId).toBe(cam);
    expect(req.recordedAt).toBe(new Date(start).toISOString());
    expect(req.recordings?.map((x) => x.ownerId)).toEqual([first.id, second.id]);
    expect(req.streamUrl).toBeUndefined();
    expect(as?.userID).toBe(w.headCoach.userID);
    expect(as?.tenantID).toBe(w.tenantId);
    expect(as?.grants).toEqual([]);
    const d = await decision(w, eventId);
    expect(d?.state).toBe("filed");
    expect(d?.matchId).toBe(matchId);
    expect(d?.files).toBe(2);
    expect(d?.pitchShare).toBe(0.78);
    // Decided once: the next run leaves it alone.
    filing.mockClear();
    await fileSessionVideosFor(w.tenantId);
    expect(filing).not.toHaveBeenCalled();
    // The audit holds ids, words and counts only.
    const lines = audit.mock.calls.map(([e]) => JSON.stringify(e));
    expect(lines.some((l) => l.includes("camera.session_video_decided"))).toBe(true);
  });

  it("waits until the session has settled: after its end, nothing still uploading, no recorder holding files", async () => {
    const rec = await recorder(w);
    const cam = await camera(w, "recorder", { recorderId: rec });
    const fresh = newPublicId("event");
    const now = Date.now();
    await file(w, cam, rec, fresh, now - 20 * MIN, 15);
    filing.mockResolvedValue(answer("filed", { matchId: newPublicId("videoMatch"), joined: 1 }));
    await fileSessionVideosFor(w.tenantId, now);
    expect((await decision(w, fresh))?.state).toBe("waiting");
    expect(filing.mock.calls.some(([req]) => req.eventId === fresh)).toBe(false);

    const uploading = newPublicId("event");
    const old = now - 3 * 3_600_000;
    await file(w, cam, rec, uploading, old, 15);
    await file(w, cam, rec, uploading, old + 15 * MIN, 15, "uploading");
    await fileSessionVideosFor(w.tenantId, now + SESSION_VIDEO_SETTLE_MS);
    expect((await decision(w, uploading))?.state).toBe("waiting");

    const busyBox = await recorder(w, 3);
    const cam2 = await camera(w, "recorder", { recorderId: busyBox });
    const held = newPublicId("event");
    await file(w, cam2, busyBox, held, old, 15);
    await fileSessionVideosFor(w.tenantId, now);
    expect((await decision(w, held))?.state).toBe("waiting");
    // An offline recorder is waited for a day, then what arrived is filed.
    filing.mockClear();
    await fileSessionVideosFor(w.tenantId, old + 15 * MIN + SESSION_VIDEO_WAIT_MAX_MS + MIN);
    expect(filing.mock.calls.some(([req]) => req.eventId === held)).toBe(true);
  });

  it("chooses the camera that recorded most of the session, then the one that sees more of the pitch", async () => {
    const rec = await recorder(w);
    const short = await camera(w, "recorder", { recorderId: rec, pitchShare: 1 });
    const long = await camera(w, "recorder", { recorderId: rec, pitchShare: 0.6 });
    const narrow = await camera(w, "recorder", { recorderId: rec, pitchShare: 0.5 });
    const eventId = newPublicId("event");
    const start = Date.now() - 3 * 3_600_000;
    await file(w, short, rec, eventId, start + 45 * MIN, 15);
    await file(w, long, rec, eventId, start, 60);
    await file(w, narrow, rec, eventId, start, 60);
    filing.mockResolvedValue(answer("filed", { matchId: newPublicId("videoMatch"), joined: 1 }));
    await fileSessionVideosFor(w.tenantId);
    expect(callFor(eventId).req.cameraId).toBe(long);
  });

  it("a streaming camera: its finished recording at the provider, as an address kept nowhere", async () => {
    const cam = await camera(w, "own_stream");
    const { inputRef } = await fakeStreams.createInput({ tenantId: w.tenantId, cameraId: cam });
    const eventId = newPublicId("event");
    const armedAt = Date.now() - 3 * 3_600_000;
    await inTenant(w, async (em) => {
      const now = new Date();
      em.create(StreamInputRow, {
        id: newPublicId("cameraStreamInput"),
        tenantId: w.tenantId,
        cameraId: cam,
        provider: fakeStreams.key,
        inputRef,
        keyTail: null,
        keyShownAt: null,
        keyShownBy: null,
        connected: false,
        checkedAt: null,
        firstPictureAt: now,
        armedEventId: null,
        armedAt: null,
        disabledAt: null,
        stopOwedAt: null,
        recordEventId: null,
        recordAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      em.create(StreamWindowRow, {
        id: newPublicId("cameraStreamWindow"),
        tenantId: w.tenantId,
        scopeId: w.branch.id,
        scopePath: w.branch.path,
        cameraId: cam,
        eventId,
        armedAt: new Date(armedAt),
        stoppedAt: new Date(armedAt + 60 * MIN),
        stopReason: "session_over",
        checkedIn: 8,
      });
      await em.flush();
    });
    // One recording outside the window (another session) and the session's, whose download is not made yet.
    fakeStreams.addRecording(inputRef, new Date(armedAt - 5 * 3_600_000));
    fakeStreams.addRecording(inputRef, new Date(armedAt + 20_000), {
      durationS: 3580,
      downloadNow: false,
    });
    filing.mockResolvedValue(answer("filed", { matchId: newPublicId("videoMatch"), joined: 1 }));
    await fileSessionVideosFor(w.tenantId);
    expect(filing.mock.calls.some(([req]) => req.eventId === eventId)).toBe(false);
    const waiting = await decision(w, eventId);
    expect(waiting?.state).toBe("waiting");
    expect(waiting?.reason).toBe("preparing");
    // Ask again once due: the provider made the download; the address goes to video-analysis only.
    const later = Date.now() + 3 * MIN;
    await fileSessionVideosFor(w.tenantId, later);
    await fileSessionVideosFor(w.tenantId, later + 3 * MIN);
    const { req } = callFor(eventId);
    expect(req.cameraId).toBe(cam);
    expect(req.recordings).toBeUndefined();
    expect(req.streamUrl).toMatch(/^data:video\/mp4;base64,/);
    const d = await decision(w, eventId);
    expect(d?.state).toBe("filed");
    expect(d?.source).toBe("stream");
    expect(JSON.stringify(d)).not.toContain("base64");
    expect(audit.mock.calls.map(([e]) => JSON.stringify(e)).join("")).not.toContain("base64");
  });

  it("keeps a final answer once, and tries a refusal or an outage again later until it gives up", async () => {
    const rec = await recorder(w);
    const cam = await camera(w, "recorder", { recorderId: rec });
    const start = Date.now() - 3 * 3_600_000;
    const training = newPublicId("event");
    await file(w, cam, rec, training, start, 15);
    filing.mockResolvedValueOnce(answer("not_a_match"));
    const refused = newPublicId("event");
    await file(w, cam, rec, refused, start, 15);
    filing.mockImplementation(async (req) =>
      req.eventId === refused
        ? answer("refused", { reason: "files_session_video_not_joinable" })
        : answer("not_a_match"),
    );
    await fileSessionVideosFor(w.tenantId);
    expect((await decision(w, training))?.state).toBe("not_a_match");
    const held = await decision(w, refused);
    expect(held?.state).toBe("held");
    expect(held?.reason).toBe("files_session_video_not_joinable");
    expect(held?.attempts).toBe(1);
    expect(held?.nextTryAt?.getTime() ?? 0).toBeGreaterThan(Date.now());
    // Each later try is due after its back-off; after the last one it gives up.
    let at = Date.now();
    for (let i = 0; i < 12; i++) {
      at += 7 * 3_600_000;
      await fileSessionVideosFor(w.tenantId, at);
      const d = await decision(w, refused);
      if (d?.state === "gave_up") break;
    }
    expect((await decision(w, refused))?.state).toBe("gave_up");

    const outage = newPublicId("event");
    await file(w, cam, rec, outage, start, 15);
    filing.mockRejectedValue(new Error("unavailable"));
    await fileSessionVideosFor(w.tenantId);
    expect((await decision(w, outage))?.state).toBe("held");

    const off = newPublicId("event");
    await file(w, cam, rec, off, start, 15);
    filing.mockResolvedValue(answer("analysis_off"));
    await fileSessionVideosFor(w.tenantId);
    const offRow = await decision(w, off);
    expect(offRow?.state).toBe("held");
    expect(offRow?.reason).toBe("analysis_off");
  });

  it("a session nothing recorded is decided as such", async () => {
    const cam = await camera(w, "own_stream");
    const { inputRef } = await fakeStreams.createInput({ tenantId: w.tenantId, cameraId: cam });
    const eventId = newPublicId("event");
    const armedAt = Date.now() - 3 * 3_600_000;
    await inTenant(w, async (em) => {
      const now = new Date();
      em.create(StreamInputRow, {
        id: newPublicId("cameraStreamInput"),
        tenantId: w.tenantId,
        cameraId: cam,
        provider: fakeStreams.key,
        inputRef,
        keyTail: null,
        keyShownAt: null,
        keyShownBy: null,
        connected: false,
        checkedAt: null,
        firstPictureAt: now,
        armedEventId: null,
        armedAt: null,
        disabledAt: null,
        stopOwedAt: null,
        recordEventId: null,
        recordAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      em.create(StreamWindowRow, {
        id: newPublicId("cameraStreamWindow"),
        tenantId: w.tenantId,
        scopeId: w.branch.id,
        scopePath: w.branch.path,
        cameraId: cam,
        eventId,
        armedAt: new Date(armedAt),
        stoppedAt: new Date(armedAt + 30 * MIN),
        stopReason: "consent_missing",
        checkedIn: 3,
      });
      await em.flush();
    });
    await fileSessionVideosFor(w.tenantId);
    expect((await decision(w, eventId))?.state).toBe("no_recording");
    expect(filing.mock.calls.some(([req]) => req.eventId === eventId)).toBe(false);
  });

  it("never touches another academy's sessions", async () => {
    const rec = await recorder(other);
    const cam = await camera(other, "recorder", { recorderId: rec });
    const eventId = newPublicId("event");
    await file(other, cam, rec, eventId, Date.now() - 3 * 3_600_000, 15);
    filing.mockResolvedValue(answer("filed", { matchId: newPublicId("videoMatch"), joined: 1 }));
    await fileSessionVideosFor(w.tenantId);
    expect(filing.mock.calls.some(([req]) => req.eventId === eventId)).toBe(false);
    expect(await decision(w, eventId)).toBeNull();
    await fileSessionVideosFor(other.tenantId);
    expect(callFor(eventId).as?.tenantID).toBe(other.tenantId);
  });

  it("a coach's marks of the camera's picture give the share the cameras list shows; another academy can't", async () => {
    const rec = await recorder(w);
    const cam = await camera(w, "recorder", { recorderId: rec });
    // The left half of the pitch fills the frame.
    const points = [
      { landmark: "corner_far_left", u: 0, v: 0 },
      { landmark: "corner_near_left", u: 0, v: 1 },
      { landmark: "halfway_far", u: 1, v: 0 },
      { landmark: "halfway_near", u: 1, v: 1 },
    ];
    const r = await facilities.recordCameraPitch(
      { cameraId: cam, sportKey: "football", points, lengthM: 60, widthM: 40 },
      { authData: w.headCoach },
    );
    expect(r.pitchShare).toBeCloseTo(0.5, 2);
    const list = await facilities.venueCameras(
      { venueId: w.resources.venue },
      { authData: w.owner },
    );
    expect(list.cameras.find((c) => c.id === cam)?.pitchShare).toBeCloseTo(0.5, 2);
    let refused = "ok";
    try {
      await facilities.recordCameraPitch(
        { cameraId: cam, sportKey: "football", points, lengthM: 60, widthM: 40 },
        { authData: other.headCoach },
      );
    } catch (e) {
      refused = e instanceof Error && "code" in e ? String(e.code) : String(e);
    }
    expect(refused).toBe("not_found");
    // Marks the share can't be read from are kept with no share (the list says nothing).
    const line = await facilities.recordCameraPitch(
      {
        cameraId: cam,
        sportKey: "football",
        points: points.map((p) => ({ ...p, v: 0.5 })),
        lengthM: 60,
        widthM: 40,
      },
      { authData: w.headCoach },
    );
    expect(line.pitchShare).toBeNull();
  });
});
