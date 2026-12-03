// Academorix file contract:
// Purpose: proves the coach notice reaches only the starter, names no child or team, and never repeats.
// Boundary: encore test world of video-analysis; no provider is called.
// Runtime: vitest (encore test)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notifications, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import { noticeCoach } from "../functions/analysis-notice.function";
import { VideoJobRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * The coach who started a video analysis hears when it settles (ready for review, or could not
 * finish): in the staff inbox, once per job and outcome, kind-only wording (no child, team,
 * opponent or error), nobody else (not another coach, not a family, not the academy's owner).
 */

let w: VideoWorld;
const as = () => ({ authData: w.coach });

const staffNotes = async (who: VideoWorld["coach"], kind: string) =>
  (await notifications.notifications({ category: "staff" }, { authData: who })).items.filter(
    (n) => n.kind === kind,
  );

/** The names the world gives its athletes and team: none may appear in a notice. */
const NAMES = ["P0", "P1", "P2", "P3", "P4", "U10Boys", "U10 Boys"];

async function uploadMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts)
    await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
  return m.id;
}

beforeAll(async () => {
  w = await videoWorld("vidnote");
  await setTenantFlag(w.tenantId, "video.analysis", true);
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("video analysis notices to the coach", () => {
  let matchId = "";

  it("a finished analysis tells only the coach who started it, with no name in it", async () => {
    matchId = await uploadMatch(w.fixtureId);
    const m = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
    expect(m.status).toBe("review");

    const mine = await staffNotes(w.coach, "video_analysis_ready");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.data).toEqual({ matchId, fixtureId: w.fixtureId });
    const text = `${mine[0]!.title} ${mine[0]!.body}`;
    for (const name of NAMES) expect(text).not.toContain(name);
    expect(JSON.stringify(mine[0])).not.toMatch(/error|failed/i);

    for (const who of [w.otherCoach, w.guardian, w.g3, w.owner])
      expect(await staffNotes(who, "video_analysis_ready")).toHaveLength(0);
  });

  it("telling the coach again for the same job and outcome adds nothing", async () => {
    const job = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(VideoJobRow, { matchId: matchId as never }),
    );
    const caller = { ...w.coach, tenantID: w.tenantId };
    for (let i = 0; i < 2; i++)
      await noticeCoach(caller, {
        jobId: job.id,
        matchId,
        fixtureId: w.fixtureId,
        outcome: "ready",
        startedBy: w.coach.userID,
      });
    expect(await staffNotes(w.coach, "video_analysis_ready")).toHaveLength(1);
  });

  it("a job that could not finish sends the failed notice once, kind-only, to its starter", async () => {
    const jobId = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const j = em.create(VideoJobRow, {
        id: newPublicId("videoJob"),
        tenantId: w.tenantId as never,
        matchId: matchId as never,
        stage: "frames",
        status: "running",
        attempts: 1,
        runner: "fake",
        gpuSeconds: 0,
        credits: 0,
        errorCode: null,
        createdAt: new Date(Date.now() - 60_000),
        startedAt: new Date(),
        finishedAt: null,
        startedBy: w.coach.userID as never,
      });
      await em.flush();
      return j.id;
    });
    const bad = {
      ...VIDEO_FAKE_RESULT_V1,
      tracks: [{ ...VIDEO_FAKE_RESULT_V1.tracks[0]!, faceEmbedding: [0.1, 0.2] }],
    };
    const send = () =>
      video_analysis.submitJobResult({ id: jobId, result: bad as never }, as()).catch(() => null);
    await send();
    // A replay finds the job already failed: refused, and nobody is told twice.
    await send();

    const failed = await staffNotes(w.coach, "video_analysis_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]!.data).toEqual({ matchId, fixtureId: w.fixtureId });
    const text = `${failed[0]!.title} ${failed[0]!.body}`;
    for (const name of NAMES) expect(text).not.toContain(name);
    // No error detail: not the refusal's reason, the error code or the field that was refused.
    expect(JSON.stringify(failed[0])).not.toMatch(/invalid_result|faceEmbedding|invalid/);
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(await staffNotes(who, "video_analysis_failed")).toHaveLength(0);
  });
});
