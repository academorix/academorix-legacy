import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import { coachedFixture } from "../services/access";
import { startWorkflow } from "../services/pipeline";
import { LocalFakeRunner } from "../services/runner";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * GET /video/jobs (the Activity panel's "Jobs" tab): the video work the caller started, the
 * tenant from the session (another academy and another member see none of it), not_found while
 * `video.analysis` is off.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: VideoWorld;
let B: VideoWorld;
let jobId = "";
let fixtureId = "";

beforeAll(async () => {
  A = await videoWorld("vjoba");
  B = await videoWorld("vjobb");
  await setTenantFlag(A.tenantId, "video.analysis", true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: A.fixtureId },
    { authData: A.coach },
  );
  const coach = A.coach as AuthData & { tenantID: string };
  fixtureId = A.fixtureId;
  jobId = await startWorkflow(
    coach,
    m.id,
    await coachedFixture(coach, A.fixtureId),
    new LocalFakeRunner(),
  );
});
afterAll(async () => {
  for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("my video jobs", () => {
  it("the analysis the caller started, with its page", async () => {
    const { jobs } = await video_analysis.myVideoJobs({ authData: A.coach });
    expect(jobs).toEqual([
      expect.objectContaining({
        id: jobId,
        kind: "match_analysis",
        status: "succeeded",
        link: `/competition/video/${fixtureId}`,
      }),
    ]);
  });

  it("another member of the academy sees none of it", async () => {
    const { jobs } = await video_analysis.myVideoJobs({ authData: A.owner });
    expect(jobs.map((j) => j.id)).not.toContain(jobId);
  });

  it("another academy sees none of it, even with video on", async () => {
    await setTenantFlag(B.tenantId, "video.analysis", true);
    const { jobs } = await video_analysis.myVideoJobs({ authData: B.coach });
    expect(jobs).toEqual([]);
  });

  it("video off: not_found", async () => {
    await setTenantFlag(A.tenantId, "video.analysis", null);
    try {
      expect(await code(video_analysis.myVideoJobs({ authData: A.coach }))).toBe("not_found");
    } finally {
      await setTenantFlag(A.tenantId, "video.analysis", true);
    }
  });
});
