// Academorix file contract:
// Purpose: proves that raw match video really goes (its bytes, its file row) 30 days after upload and with its match, and that only a video consent withdrawal unlinks an athlete.
// Boundary: Encore test world of video-analysis with the local fake runner and the local fake storage; no provider is called; derived numbers follow the academy's retention, not this file.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { careFiles } from "../../../../../../platform/files/src/infra/buckets";
import { FileRow } from "../../../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../../platform/files/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
} from "../../../database/entities/entities";
import { onConsentChanged, runRetention } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * Deletion (DPIA section 6 and 12; AGENTS.md "Retention" and "Consent decides who exists"):
 * - the raw video of a stored match is gone 30 days after upload: its parts leave the private
 *   bucket, its `files` row goes, the match says `purged`, the derived numbers stay;
 * - deleting a match removes its video and its rows;
 * - only a withdrawal of `video_analysis` or `video` unlinks an athlete: a grant, another kind of
 *   consent and an event of another version change nothing.
 */

let w: VideoWorld;
const as = () => ({ authData: w.coach });
const DAY = 86_400_000;

const tenantRows = async <T>(run: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, run);
const matchRow = (id: string) =>
  tenantRows((em) => em.findOneOrFail(VideoMatchRow, { id: id as never }));
const fileRow = async (fileId: string) =>
  withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOne(FileRow, { id: fileId as never }),
  );
const identity = (matchId: string, trackId: string) =>
  tenantRows((em) =>
    em.findOneOrFail(VideoTrackIdentityRow, { matchId: matchId as never, trackId }),
  );

/** Upload every part of a small fake video through the signed part URLs, then start the analysis. */
async function uploadedMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    {
      idempotencyKey: idem(),
      id: m.id,
      name: "match.mp4",
      mime: "video/mp4",
      sizeBytes: 2048,
    },
    as(),
  );
  for (const p of up.parts) {
    const token = tokenOf(p.url);
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(200);
  }
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  expect(done.videoState).toBe("stored");
  const row = await matchRow(m.id);
  const file = await fileRow(row.fileId!);
  return { matchId: m.id, fileId: row.fileId!, key: file!.objectKey };
}

const withdrawal = (athleteId: string, over: Record<string, unknown> = {}) => ({
  version: 1 as const,
  dedupeKey: "test-deletion",
  tenantId: w.tenantId,
  athleteId,
  kind: "video_analysis" as const,
  granted: false,
  occurredAt: new Date().toISOString(),
  ...over,
});

beforeAll(async () => {
  w = await videoWorld("vdl");
  await setTenantFlag(w.tenantId, "video.analysis", true);
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("the raw video of a stored match", () => {
  it("is still there at 29 days, gone at 31: its parts, its file row and the key on the match", async () => {
    const { matchId, fileId, key } = await uploadedMatch(w.fixtureId);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    expect(await fileRow(fileId)).not.toBeNull();

    expect((await runRetention(new Date(Date.now() + 29 * DAY))).purged).toBe(0);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    expect((await matchRow(matchId)).videoState).toBe("stored");

    expect((await runRetention(new Date(Date.now() + 31 * DAY))).purged).toBeGreaterThan(0);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(false);
    expect(await fileRow(fileId)).toBeNull();
    const after = await matchRow(matchId);
    expect(after).toMatchObject({ videoState: "purged", objectKey: null });
    // The derived numbers stay with the academy's own retention; only the raw video went.
    const identities = await tenantRows((em) =>
      em.count(VideoTrackIdentityRow, { matchId: matchId as never }),
    );
    expect(identities).toBeGreaterThan(0);
    // The job's record stays too (cost tracking), without the video.
    expect(await tenantRows((em) => em.count(VideoJobRow, { matchId: matchId as never }))).toBe(1);
    // A second run finds nothing left.
    expect((await runRetention(new Date(Date.now() + 31 * DAY))).purged).toBe(0);
  });

  it("goes with its match when the coach deletes the match, bytes included", async () => {
    const { matchId, fileId, key } = await uploadedMatch(w.fixture2Id);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    expect(
      (await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as())).ok,
    ).toBe(true);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(false);
    expect(await fileRow(fileId)).toBeNull();
    expect(await tenantRows((em) => em.count(VideoMatchRow, { id: matchId as never }))).toBe(0);
    expect(
      await tenantRows((em) => em.count(VideoTrackIdentityRow, { matchId: matchId as never })),
    ).toBe(0);
  });

  it("is purged after 30 days even when the match never learned its file was stored", async () => {
    // The files service marked the upload stored, but the match's own second step never happened
    // (the match still says "none"): the FILE's age (started 30 days ago or more) tells retention
    // it is abandoned.
    const { matchId, fileId, key } = await uploadedMatch(w.fixture2Id);
    await tenantRows(async (em) => {
      await em.nativeUpdate(
        VideoMatchRow,
        { id: matchId as never },
        { videoState: "none", objectKey: null, retentionUntil: null, uploadedAt: null },
      );
    });
    expect((await runRetention(new Date(Date.now() + 10 * DAY))).purged).toBe(0);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);

    expect((await runRetention(new Date(Date.now() + 31 * DAY))).purged).toBeGreaterThan(0);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(false);
    expect(await fileRow(fileId)).toBeNull();
    expect((await matchRow(matchId)).fileId).toBeNull();
    // Leave the fixture free for what follows.
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("a 40-day-old match with an upload started today loses nothing (the file's age counts, not the record's)", async () => {
    const { matchId, fileId, key } = await uploadedMatch(w.fixture2Id);
    await tenantRows(async (em) => {
      await em.nativeUpdate(
        VideoMatchRow,
        { id: matchId as never },
        {
          videoState: "none",
          objectKey: null,
          retentionUntil: null,
          uploadedAt: null,
          createdAt: new Date(Date.now() - 40 * DAY),
        },
      );
    });
    // Retention runs today: the match record is 40 days old, its file was started today.
    await runRetention(new Date());
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    expect(await fileRow(fileId)).not.toBeNull();
    expect((await matchRow(matchId)).fileId).toBe(fileId);

    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("the match's file id is cleared only when the purged file is the one it points at", async () => {
    // An old file the files service marked stored but the match never learned (31 days old)...
    const { matchId, fileId: oldId, key: oldKey } = await uploadedMatch(w.fixture2Id);
    await tenantRows(async (em) => {
      await em.nativeUpdate(
        VideoMatchRow,
        { id: matchId as never },
        { videoState: "none", objectKey: null, retentionUntil: null, uploadedAt: null },
      );
    });
    await withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeUpdate(
        FileRow,
        { id: oldId as never },
        { createdAt: new Date(Date.now() - 31 * DAY) },
      ),
    );
    // ...and a new upload started today: the match now points at the new pending file.
    await video_analysis.requestMatchUpload(
      {
        idempotencyKey: idem(),
        id: matchId,
        name: "again.mp4",
        mime: "video/mp4",
        sizeBytes: 2048,
      },
      as(),
    );
    const newId = (await matchRow(matchId)).fileId!;
    expect(newId).not.toBe(oldId);

    await runRetention(new Date());
    // The old file is purged, bytes and row; the live upload and its link stay.
    expect(await careFiles.exists(`${oldKey}/p/1`)).toBe(false);
    expect(await fileRow(oldId)).toBeNull();
    expect(await fileRow(newId)).not.toBeNull();
    expect((await matchRow(matchId)).fileId).toBe(newId);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });
});

describe("what unlinks an athlete", () => {
  let matchId = "";
  beforeAll(async () => {
    // Both home fixtures are used above; a fresh match on the first one (its earlier match was
    // purged, not deleted, so it is reused) is linked here.
    const existing = (await video_analysis.videoMatches({ fixtureId: w.fixtureId }, as())).matches;
    matchId = existing[0]!.id;
    // The purged match keeps its tracks; link P3's track (#4 = t2) as the coach would.
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: "t2", athleteId: w.p[3]! },
      as(),
    );
  });

  it("a grant, another kind of consent and another event version change nothing", async () => {
    for (const over of [{ granted: true }, { kind: "photo" }, { kind: "ai" }, { version: 2 }]) {
      const r = await onConsentChanged(withdrawal(w.p[3]!, over) as never);
      expect(r.unlinked).toBe(0);
      expect((await identity(matchId, "t2")).athleteId).toBe(w.p[3]);
    }
  });

  it("a withdrawal of the child's video consent (kind video) unlinks and clears the track, removed events included", async () => {
    // Two events on the child's track: one still on the timeline, one removed (kept 30 days).
    const onTrack = async (tMs: number) =>
      video_analysis.addVideoEvent(
        {
          idempotencyKey: idem(),
          id: matchId,
          kind: "pass",
          tMs,
          trackId: "t2",
          xM: 10,
          yM: 10,
        } as never,
        as(),
      );
    const live = await onTrack(2_000);
    const removed = await onTrack(3_000);
    await video_analysis.removeVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: removed.id },
      as(),
    );
    const tied = () =>
      tenantRows((em) => em.find(VideoEventRow, { id: { $in: [live.id, removed.id] as never[] } }));
    expect((await tied()).map((e) => e.trackId)).toEqual(["t2", "t2"]);

    const r = await onConsentChanged(withdrawal(w.p[3]!, { kind: "video" }) as never);
    expect(r.unlinked).toBe(1);
    // No event, removed or not, still points at the child's track.
    expect((await tied()).map((e) => e.trackId)).toEqual([null, null]);
    const t = await identity(matchId, "t2");
    expect([t.athleteId, t.suggestedAthleteId, t.shirtNumber, t.confirmedAt]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    // A redelivery finds nothing.
    expect((await onConsentChanged(withdrawal(w.p[3]!, { kind: "video" }) as never)).unlinked).toBe(
      0,
    );
  });
});
