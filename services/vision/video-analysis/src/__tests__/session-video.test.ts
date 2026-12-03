// Academorix file contract:
// Purpose: proves a recorded session's recording becomes its match video (ACA-2831, Cameras 2) on video-analysis' side: nothing is filed while video analysis is off; a session with no fixture of our team (a training session, another academy's) is not a match; otherwise the fixture's match gets the recorder's files joined (or a stream recording copied) as its stored match video, kept 30 days from the recording, and the analysis runs exactly as after an upload (a job started by the person who switched recording on, the consent snapshot taken); a match with a video keeps it; a coach's upload waits for a copy under way, and a claim older than an hour is over.
// Boundary: encore test world of video-analysis with the local fake runner and the fake video store; made-up fragmented MP4 bytes (never video); facilities is not involved (its suite stubs this call).
// Runtime: encore test (written; run by the suite, not here)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2), apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { competition, files, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { file as recorderFile } from "../../../../platform/files/src/modules/files/actions/fmp4-fixture";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { VideoJobRow, VideoMatchRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

const DAY = 86_400_000;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
}

/** The stable code an error carries in its details, else its kind. */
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
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
}

let w: VideoWorld;
let B: VideoWorld;
/** Who switched recording on for the sessions: the facilities cron calls as them, with no grants. */
let switcher: AuthData;

const rows = async <T>(fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);

/** A stored venue recording (what the recorder box uploads; facilities' slot). */
async function storedRecording(bytes: Uint8Array, startedAt: string) {
  const ownerId = newPublicId("cameraRecording");
  const up = await files.requestRecordingUpload(
    { ownerId, sizeBytes: bytes.length },
    { authData: switcher },
  );
  let at = 0;
  for (const p of up.parts) {
    const token = tokenOf(p.url);
    await storeUpload(token, "video/mp4", Buffer.from(bytes.subarray(at, at + p.sizeBytes)));
    at += p.sizeBytes;
  }
  await files.completeRecordingUpload({ ownerId, fileId: up.file.id }, { authData: switcher });
  return { ownerId, fileId: up.file.id, startedAt };
}

/** A session scheduling made for a fixture (the link competition keeps). */
async function sessionOf(fixtureId: string): Promise<string> {
  const eventId = newPublicId("event");
  await competition.linkFixtureEvent({ tenantId: w.tenantId, fixtureId, eventId });
  return eventId;
}

beforeAll(async () => {
  w = await videoWorld("vsesv");
  B = await videoWorld("vsesvb");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  switcher = authAs({ tenantID: w.tenantId, name: "Session recording" });
}, 240_000);

describe("a session's recording filed as its match video", () => {
  it("files nothing while video analysis is off for the academy", async () => {
    const off = authAs({ tenantID: B.tenantId, name: "Session recording" });
    const r = await video_analysis.fileSessionVideo(
      {
        eventId: newPublicId("event"),
        cameraId: newPublicId("venueCamera"),
        recordedAt: new Date().toISOString(),
        streamUrl: "data:video/mp4;base64,AAAA",
      },
      { authData: off },
    );
    expect(r.outcome).toBe("analysis_off");
    expect(r.matchId).toBeNull();
  });

  it("a session with no fixture of our team is not a match: nothing is made or copied", async () => {
    const before = await rows((em) => em.count(VideoMatchRow, {}));
    const r = await video_analysis.fileSessionVideo(
      {
        eventId: newPublicId("event"),
        cameraId: newPublicId("venueCamera"),
        recordedAt: new Date().toISOString(),
        streamUrl: "data:video/mp4;base64,AAAA",
      },
      { authData: switcher },
    );
    expect(r.outcome).toBe("not_a_match");
    expect(await rows((em) => em.count(VideoMatchRow, {}))).toBe(before);
  });

  it("files the recorder's files as the fixture's match video and runs the analysis as after an upload", async () => {
    const eventId = await sessionOf(w.fixtureId);
    const cameraId = newPublicId("venueCamera");
    const recordedAt = new Date(Date.now() - 2 * 3_600_000);
    const first = await storedRecording(recorderFile("a"), recordedAt.toISOString());
    const second = await storedRecording(
      recorderFile("b"),
      new Date(recordedAt.getTime() + 15 * 60_000).toISOString(),
    );
    const r = await video_analysis.fileSessionVideo(
      { eventId, cameraId, recordedAt: recordedAt.toISOString(), recordings: [second, first] },
      { authData: switcher },
    );
    expect(r.outcome).toBe("filed");
    expect(r.joined).toBe(2);
    expect(r.reason).toBeNull();
    const matchId = r.matchId ?? "";
    const m = await rows((em) => em.findOneOrFail(VideoMatchRow, { id: matchId }));
    expect(m.fixtureId).toBe(w.fixtureId);
    expect(m.teamId).toBe(w.u10.id);
    expect(m.source).toBe("session_recording");
    expect(m.sourceCameraId).toBe(cameraId);
    expect(m.sourceEventId).toBe(eventId);
    expect(m.videoState).toBe("stored");
    expect(m.copyStartedAt).toBeNull();
    // Kept 30 days from the recording, not from the copy.
    expect(m.retentionUntil?.getTime()).toBe(recordedAt.getTime() + 30 * DAY);
    // The analysis started as after an upload: one match job, started by who switched recording on, with the
    // consent snapshot taken.
    const jobs = await rows((em) => em.find(VideoJobRow, { matchId, kind: "match" }));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.startedBy).toBe(switcher.userID);
    expect(jobs[0]?.consentReadAt).not.toBeNull();
    // The coach sees it as the fixture's match.
    const seen = await video_analysis.videoMatches(
      { fixtureId: w.fixtureId },
      { authData: w.coach },
    );
    expect(seen.matches.map((x) => x.id)).toContain(matchId);

    // The same session again: the match keeps its video.
    const again = await video_analysis.fileSessionVideo(
      { eventId, cameraId, recordedAt: recordedAt.toISOString(), recordings: [first] },
      { authData: switcher },
    );
    expect(again.outcome).toBe("has_video");
    expect(again.matchId).toBe(matchId);
  });

  it("a copy under way: the coach's upload waits, a second filing is busy", async () => {
    const fixtureId = w.fixture2Id;
    const made = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId },
      { authData: w.coach },
    );
    await rows(async (em) => {
      const m = await em.findOneOrFail(VideoMatchRow, { id: made.id });
      m.copyStartedAt = new Date();
      m.sourceCameraId = newPublicId("venueCamera");
      m.sourceEventId = newPublicId("event");
      await em.flush();
    });
    expect(
      await stable(
        video_analysis.requestMatchUpload(
          {
            idempotencyKey: idem(),
            id: made.id,
            name: "match.mp4",
            mime: "video/mp4",
            sizeBytes: 1000,
          },
          { authData: w.coach },
        ),
      ),
    ).toBe("video_match_session_copy_under_way");
    const eventId = await sessionOf(fixtureId);
    const r = await video_analysis.fileSessionVideo(
      {
        eventId,
        cameraId: newPublicId("venueCamera"),
        recordedAt: new Date().toISOString(),
        streamUrl: "data:video/mp4;base64,AAAA",
      },
      { authData: switcher },
    );
    expect(r.outcome).toBe("busy");
    // A claim older than an hour is over: the stream recording is filed.
    await rows(async (em) => {
      const m = await em.findOneOrFail(VideoMatchRow, { id: made.id });
      m.copyStartedAt = new Date(Date.now() - 2 * 3_600_000);
      await em.flush();
    });
    const bytes = recorderFile("s");
    const filed = await video_analysis.fileSessionVideo(
      {
        eventId,
        cameraId: newPublicId("venueCamera"),
        recordedAt: new Date().toISOString(),
        streamUrl: `data:video/mp4;base64,${Buffer.from(bytes).toString("base64")}`,
      },
      { authData: switcher },
    );
    expect(filed.outcome).toBe("filed");
    expect(filed.matchId).toBe(made.id);
  });

  it("a recording older than 30 days is not filed", async () => {
    const eventId = await sessionOf(w.fixtureIds[2] ?? w.fixtureId);
    const r = await video_analysis.fileSessionVideo(
      {
        eventId,
        cameraId: newPublicId("venueCamera"),
        recordedAt: new Date(Date.now() - 31 * DAY).toISOString(),
        streamUrl: "data:video/mp4;base64,AAAA",
      },
      { authData: switcher },
    );
    expect(r.outcome).toBe("too_late");
  });

  it("another academy's caller can't reach this academy's session", async () => {
    await setTenantFlag(B.tenantId, "video.analysis", true);
    const eventId = await sessionOf(w.fixtureIds[3] ?? w.fixtureId);
    const elsewhere = authAs({ tenantID: B.tenantId, name: "Session recording" });
    const r = await video_analysis.fileSessionVideo(
      {
        eventId,
        cameraId: newPublicId("venueCamera"),
        recordedAt: new Date().toISOString(),
        streamUrl: "data:video/mp4;base64,AAAA",
      },
      { authData: elsewhere },
    );
    expect(r.outcome).toBe("not_a_match");
  });

  it("asks for exactly one source and a known session and camera", async () => {
    expect(
      await code(
        video_analysis.fileSessionVideo(
          {
            eventId: newPublicId("event"),
            cameraId: newPublicId("venueCamera"),
            recordedAt: new Date().toISOString(),
          },
          { authData: switcher },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        video_analysis.fileSessionVideo(
          {
            eventId: "nope",
            cameraId: newPublicId("venueCamera"),
            recordedAt: new Date().toISOString(),
            streamUrl: "data:video/mp4;base64,AAAA",
          },
          { authData: switcher },
        ),
      ),
    ).toBe("invalid_argument");
  });
});
