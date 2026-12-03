// Academorix file contract:
// Purpose: proves a failed analysis can be tried again by the coach: only when failed, only while the raw video is kept, at most three jobs, once per request, never for anyone else.
// Boundary: encore test world of video-analysis with the local fake runner; the failed state is set directly on the rows (the fake runner never fails); no provider is called.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notifications, settings, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { MAX_ANALYSIS_ATTEMPTS } from "../modules/match_analysis/actions/api.action";
import { setVideoAllowanceForTests } from "../modules/match_analysis/services/allowance.service";
import { VideoJobRow, VideoMatchRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { forgetSkillsSettings } from "../modules/skills_challenges/listeners/skills-settings.listener";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * The failed-job path. States of a match: awaiting_upload → processing → review (→ approved) or
 * failed. From `failed` the coach can press "Try again" (`retryMatchAnalysis`): the match moves to
 * processing and a new job starts through the same gates as the first (runner, AI budget, Video
 * Analytics allowance). Refused: a match that is not failed, a match whose raw video is gone
 * (purged after 30 days: upload again), a fourth job, and anyone but the fixture's coach. The
 * coach hears each outcome through the staff notice (analysis-notice.test.ts).
 */

let w: VideoWorld;
const as = () => ({ authData: w.coach });

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const tenantRows = async <T>(run: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, run);
const jobs = (matchId: string) =>
  tenantRows((em) => em.find(VideoJobRow, { matchId: matchId as never }));
const staffNotes = async (kind: string) =>
  (await notifications.notifications({ category: "staff" }, as())).items.filter(
    (n) => n.kind === kind,
  );

/** What a failed analysis looks like on the rows: the last job failed, the match is failed. */
async function fail(matchId: string, videoState: "stored" | "purged" = "stored") {
  await tenantRows(async (em) => {
    await em.nativeUpdate(
      VideoJobRow,
      { matchId: matchId as never },
      { status: "failed", errorCode: "runner_failed", finishedAt: new Date() },
    );
    await em.nativeUpdate(
      VideoMatchRow,
      { id: matchId as never },
      { status: "failed", videoState },
    );
  });
}

let matchId = "";

beforeAll(async () => {
  w = await videoWorld("vrt");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  matchId = m.id;
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: matchId, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts)
    await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("trying a failed analysis again", () => {
  it("a match that is not failed refuses (nothing to try again)", async () => {
    // Waiting for its video, then analysed: neither is a failure.
    expect(
      await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as())),
    ).toBe("failed_precondition");
    const m = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
    expect(m.status).toBe("review");
    expect(
      await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as())),
    ).toBe("failed_precondition");
    expect(await jobs(matchId)).toHaveLength(1);
  });

  it("only the coach of the fixture's team can try again", async () => {
    await fail(matchId);
    // (The owner can enter results for the team, so competition counts them as its coach.)
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(
        await code(
          video_analysis.retryMatchAnalysis(
            { idempotencyKey: idem(), id: matchId },
            { authData: who },
          ),
        ),
      ).toBe("not_found");
    expect(await jobs(matchId)).toHaveLength(1);
  });

  it("the coach's retry starts one new job and the match is ready for review again", async () => {
    const key = idem();
    const m = await video_analysis.retryMatchAnalysis({ idempotencyKey: key, id: matchId }, as());
    expect(m.status).toBe("review");
    expect(m.job).toMatchObject({ runner: "fake", status: "succeeded" });
    expect(await jobs(matchId)).toHaveLength(2);
    // The same request again (same key) answers the same and starts nothing.
    const again = await video_analysis.retryMatchAnalysis(
      { idempotencyKey: key, id: matchId },
      as(),
    );
    expect(again.status).toBe("review");
    expect(await jobs(matchId)).toHaveLength(2);
    // The new job's outcome is told to the coach (one notice per job).
    expect((await staffNotes("video_analysis_ready")).length).toBeGreaterThanOrEqual(2);
  });

  it("a match that is not failed any more refuses a second request with another key", async () => {
    expect(
      await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as())),
    ).toBe("failed_precondition");
    expect(await jobs(matchId)).toHaveLength(2);
  });

  it("at most three jobs per match: the third try runs, a fourth is refused", async () => {
    await fail(matchId);
    expect(
      (await video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as()))
        .status,
    ).toBe("review");
    expect(await jobs(matchId)).toHaveLength(MAX_ANALYSIS_ATTEMPTS);
    await fail(matchId);
    expect(
      await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as())),
    ).toBe("failed_precondition");
    expect(await jobs(matchId)).toHaveLength(MAX_ANALYSIS_ATTEMPTS);
    const m = await video_analysis.videoMatch({ id: matchId }, as());
    expect(m.status).toBe("failed");
  });

  it("when the raw video is no longer kept the retry refuses: upload it again", async () => {
    await fail(matchId, "purged");
    expect(
      await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as())),
    ).toBe("failed_precondition");
  });

  it("with the feature off the endpoint answers not_found", async () => {
    await setTenantFlag(w.tenantId, "video.analysis", false);
    expect(
      await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchId }, as())),
    ).toBe("not_found");
    await setTenantFlag(w.tenantId, "video.analysis", true);
  });
});

describe("who can reach a team's video analysis", () => {
  it("the academy owner, who can enter the team's result, can read it; guardians and another team's coach cannot", async () => {
    // Competition's answer decides (`canEnterResult`): the owner counts as the team's coach. If the
    // owner decides video is for the team's coaches only, this test changes with `coachedFixture`.
    expect((await video_analysis.videoMatch({ id: matchId }, { authData: w.owner })).id).toBe(
      matchId,
    );
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(await code(video_analysis.videoMatch({ id: matchId }, { authData: who }))).toBe(
        "not_found",
      );
  });

  it("the academy's choice 'coaches and families only' (video.teamAccess.ownerAdminView) closes it to the owner, not to the coach", async () => {
    const put = (value: string) =>
      settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "tenant",
          key: "video.teamAccess.ownerAdminView",
          value,
        },
        { authData: w.owner },
      );
    await put("coaches_and_families_only");
    await forgetSkillsSettings(w.tenantId);
    try {
      expect(await code(video_analysis.videoMatch({ id: matchId }, { authData: w.owner }))).toBe(
        "not_found",
      );
      expect((await video_analysis.videoMatch({ id: matchId }, as())).id).toBe(matchId);
    } finally {
      await put("owner_admin_logged");
      await forgetSkillsSettings(w.tenantId);
    }
    // Back to the platform default: owners and admins again (each view logged).
    expect((await video_analysis.videoMatch({ id: matchId }, { authData: w.owner })).id).toBe(
      matchId,
    );
  });
});

describe("cancelling a run that is going", () => {
  it("only a running analysis can be cancelled; the match is failed again and the coach is not told", async () => {
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    // Not running yet: nothing to cancel.
    expect(
      await code(video_analysis.cancelMatchAnalysis({ idempotencyKey: idem(), id: m.id }, as())),
    ).toBe("failed_precondition");
    // A run that is going: a processing match with a running job.
    await tenantRows(async (em) => {
      em.create(VideoJobRow, {
        id: newPublicId("videoJob"),
        tenantId: w.tenantId as never,
        matchId: m.id as never,
        stage: "track",
        status: "running",
        attempts: 1,
        runner: "fake",
        gpuSeconds: 0,
        credits: 0,
        errorCode: null,
        createdAt: new Date(),
        startedAt: new Date(),
        finishedAt: null,
      });
      await em.nativeUpdate(VideoMatchRow, { id: m.id as never }, { status: "processing" });
      await em.flush();
    });
    const noticesBefore = (await staffNotes("video_analysis_failed")).length;
    for (const who of [w.otherCoach, w.guardian])
      expect(
        await code(
          video_analysis.cancelMatchAnalysis(
            { idempotencyKey: idem(), id: m.id },
            { authData: who },
          ),
        ),
      ).toBe("not_found");
    const done = await video_analysis.cancelMatchAnalysis(
      { idempotencyKey: idem(), id: m.id },
      as(),
    );
    expect(done.status).toBe("failed");
    expect(done.job).toMatchObject({ status: "failed", errorCode: "cancelled" });
    expect(done.tries).toBe(1);
    expect((await staffNotes("video_analysis_failed")).length).toBe(noticesBefore);
    // Cancelled twice: nothing left to cancel.
    expect(
      await code(video_analysis.cancelMatchAnalysis({ idempotencyKey: idem(), id: m.id }, as())),
    ).toBe("failed_precondition");
  });
});

describe("cancelling gives the video back", () => {
  it("a local (non-fake) run releases its reservation; a failing release is logged, not fatal", async () => {
    const released: string[] = [];
    let refuse = false;
    setVideoAllowanceForTests({
      reserve: async (_a, refId) => ({ metered: true, refId }),
      settle: async (_a, refId) => ({ metered: true, refId }),
      release: async (_a, refId) => {
        if (refuse) throw new Error("ledger down");
        released.push(refId);
        return { metered: true, refId };
      },
    });
    try {
      for (const failing of [false, true]) {
        refuse = failing;
        // One match per fixture and team: asking again answers the one that is there.
        const m = await video_analysis.createVideoMatch(
          { idempotencyKey: idem(), fixtureId: w.fixture2Id },
          as(),
        );
        const jobId = newPublicId("videoJob");
        await tenantRows(async (em) => {
          await em.nativeDelete(VideoJobRow, { matchId: m.id as never });
          em.create(VideoJobRow, {
            id: jobId,
            tenantId: w.tenantId as never,
            matchId: m.id as never,
            stage: "track",
            status: "running",
            attempts: 1,
            runner: "rfdetr",
            gpuSeconds: 0,
            credits: 0,
            errorCode: null,
            createdAt: new Date(),
            startedAt: new Date(),
            finishedAt: null,
          });
          await em.nativeUpdate(VideoMatchRow, { id: m.id as never }, { status: "processing" });
          await em.flush();
        });
        const done = await video_analysis.cancelMatchAnalysis(
          { idempotencyKey: idem(), id: m.id },
          as(),
        );
        // Cancelled either way: a release that fails does not undo the cancel.
        expect(done.status).toBe("failed");
        expect(done.job).toMatchObject({ status: "failed", errorCode: "cancelled" });
        expect(released.includes(jobId)).toBe(!failing);
      }
    } finally {
      setVideoAllowanceForTests(null);
    }
  });
});
