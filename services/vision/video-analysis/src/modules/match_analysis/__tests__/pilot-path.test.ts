// Academorix file contract:
// Purpose: one test that runs the whole pilot path locally on a synthetic clip: upload in parts, the analysis run, results stored, the review screen's reads, the coach's confirmation, approval, the family's view, the coach notice and the 30-day purge.
// Boundary: the clip is synthetic bytes (no real person, no frame); the local fake runner and the local fake storage only; no provider is called.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notifications, video_analysis } from "~encore/clients";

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
  VideoPlayerMetricRow,
  VideoTrackIdentityRow,
} from "../../../database/entities/entities";
import { runRetention } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * The pilot path, end to end, in one test (lead's queue, step 1): a coach starts the analysis for
 * a fixture, uploads a recorded match in parts, the local fake runner produces the result, the
 * result is stored and the review screen reads it, the coach confirms who is who (a shirt number,
 * never a face), approves, the family sees only their own child's confident numbers, the coach was
 * told once in the inbox with no name in the notice, and 30 days later the raw video is gone while
 * the numbers stay. The "footage" is synthetic zero bytes in two parts (8 MiB + a little): it holds
 * no person, and the fake runner returns the shared fixture result whatever the bytes are.
 */

let w: VideoWorld;
const as = () => ({ authData: w.coach });
const DAY = 86_400_000;
const PART = 8 * 1024 * 1024;
const NAMES = ["P0", "P1", "P2", "P3", "P4", "U10Boys", "U10 Boys"];

const counts = async (matchId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    identities: await em.count(VideoTrackIdentityRow, { matchId: matchId as never }),
    events: await em.count(VideoEventRow, { matchId: matchId as never }),
    metrics: await em.count(VideoPlayerMetricRow, { matchId: matchId as never }),
    jobs: await em.count(VideoJobRow, { matchId: matchId as never }),
  }));

beforeAll(async () => {
  w = await videoWorld("vpp");
  await setTenantFlag(w.tenantId, "video.analysis", true);
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("the pilot path", () => {
  it("upload, run, store, review, confirm, approve, family view, notice, purge", async () => {
    // 1. The coach starts the analysis for the fixture (one per fixture and team).
    const m0 = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixtureId },
      as(),
    );
    expect(m0.status).toBe("awaiting_upload");
    const matchId = m0.id;

    // 2. A synthetic clip in two parts goes straight to the private slot through single-use links.
    const size = PART + 1024;
    const up = await video_analysis.requestMatchUpload(
      {
        idempotencyKey: idem(),
        id: matchId,
        name: "sample.mp4",
        mime: "video/mp4",
        sizeBytes: size,
      },
      as(),
    );
    expect(up.parts).toHaveLength(2);
    expect(up.parts.reduce((n, p) => n + p.sizeBytes, 0)).toBe(size);
    for (const p of up.parts) {
      const token = tokenOf(p.url);
      expect((await storeUpload(token, "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(200);
    }
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(VideoMatchRow, { id: matchId as never }),
    );
    const file = await withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(FileRow, { id: row.fileId as never }),
    );
    expect(await careFiles.exists(`${file.objectKey}/p/1`)).toBe(true);

    // 3. "Uploaded": the fake runner runs and the match is ready for review, 30 days of retention.
    const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
    expect(done.status).toBe("review");
    expect(done.videoState).toBe("stored");
    expect(done.job).toMatchObject({ runner: "fake", status: "succeeded" });
    expect(Date.parse(done.retentionUntil!) - Date.parse(done.uploadedAt!)).toBe(30 * DAY);

    // 4. The result is stored, and exactly what the shared schema holds.
    const stored = await counts(matchId);
    expect(stored.identities).toBe(VIDEO_FAKE_RESULT_V1.tracks.length);
    expect(stored.events).toBe(VIDEO_FAKE_RESULT_V1.events.length);
    expect(stored.jobs).toBe(1);

    // 5. The review screen reads it: tracks with confidence, the roster with consent, suggestions
    //    only for consented athletes of our side, nothing for the other side.
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    expect(ids.identities).toHaveLength(VIDEO_FAKE_RESULT_V1.tracks.length);
    expect(ids.roster.find((r) => r.athleteId === w.p[0])!.consented).toBe(false);
    expect(ids.roster.find((r) => r.athleteId === w.p[3])!.consented).toBe(true);
    expect(ids.identities.filter((x) => !x.ours).every((x) => x.shirtNumber === null)).toBe(true);
    const t2 = ids.identities.find((x) => x.trackId === "t2")!;
    expect(t2.suggestedAthleteId).toBe(w.p[3]);
    expect(done.counts.toConfirm).toBeGreaterThan(0);

    // 6. The coach confirms P3's track (the shirt number suggested it; a coach decides).
    const linked = await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: "t2", athleteId: w.p[3]! },
      as(),
    );
    expect(linked).toMatchObject({ athleteId: w.p[3], confirmed: true });

    // 7. Approval: the numbers reach development; the family sees their own child only.
    const approved = await video_analysis.approveMatch(
      { idempotencyKey: idem(), id: matchId },
      as(),
    );
    expect(approved.status).toBe("approved");
    const g3 = await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: w.g3 });
    expect(g3.matches[0]!.athletes.map((a) => a.athleteId)).toEqual([w.p[3]]);
    expect(g3.matches[0]!.athletes[0]!.metrics.every((x) => x.confident)).toBe(true);
    for (const other of [w.g4, w.guardian])
      expect(
        (await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: other }))
          .matches,
      ).toEqual([]);

    // 8. The coach was told once, in the inbox, with no name in the notice; nobody else was.
    const inbox = (await notifications.notifications({ category: "staff" }, as())).items.filter(
      (n) => n.kind === "video_analysis_ready",
    );
    expect(inbox).toHaveLength(1);
    const text = `${inbox[0]!.title} ${inbox[0]!.body}`;
    for (const name of NAMES) expect(text).not.toContain(name);
    for (const who of [w.otherCoach, w.g3, w.guardian])
      expect(
        (await notifications.notifications({ category: "staff" }, { authData: who })).items.filter(
          (n) => n.kind === "video_analysis_ready",
        ),
      ).toHaveLength(0);

    // 9. Thirty days on the raw video is gone (bytes and file row); the numbers stay.
    expect((await runRetention(new Date(Date.now() + 31 * DAY))).purged).toBeGreaterThan(0);
    expect(await careFiles.exists(`${file.objectKey}/p/1`)).toBe(false);
    const after = await video_analysis.videoMatch({ id: matchId }, as());
    expect(after).toMatchObject({ status: "approved", videoState: "purged" });
    expect((await counts(matchId)).identities).toBe(VIDEO_FAKE_RESULT_V1.tracks.length);
  });
});
