// Academorix file contract:
// Purpose: proves `processedIn` on the reads against the database: a match's reads answer only from the newest SUCCEEDED run (a GPU run queued, running or failed says nothing, a succeeded EU run says "eu", a succeeded Doha run nothing), and each other GPU-capable kind (highlight reel, skills attempt, trial session, trial clips) finds the succeeded job that made it, in its own scope.
// Boundary: encore test world of video-analysis with the local fake runner; GPU and CPU job rows are set on the database, no provider is called, no footage (zero bytes).
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { VideoJobRow } from "../database/entities/entities";
import type { VideoJobKind } from "../modules/kind/functions/kind-jobs-rules.function";
import { getOrm } from "../database/orm";
import { placesOf } from "../modules/video_analysis/functions/processed-in-reads.function";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * The owner's EU GPU decision (27 Nov 2026): processing in the EU (US fallback) is always disclosed,
 * and only for a result that is shown. The pure rules are in processing-place.test.ts; this proves
 * the reads pick the right rows.
 */

let w: VideoWorld;
let matchId: string;
const as = () => ({ authData: w.coach });
const exec = (region: string) =>
  `projects/academorix-prod/locations/${region}/jobs/academorix-vision-gpu/executions/exec-${region}`;
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** One `video_jobs` row as the runners store it. */
function addJob(
  em: EntityManager,
  job: {
    kind: VideoJobKind;
    status: string;
    runner: string;
    region: string | null;
    createdAt: Date;
    matchId?: string | null;
    ownerId?: string | null;
    workerSpec?: Record<string, unknown> | null;
  },
): void {
  em.create(VideoJobRow, {
    id: newPublicId("videoJob"),
    tenantId: w.tenantId as never,
    matchId: (job.matchId ?? null) as never,
    kind: job.kind,
    ownerId: job.ownerId ?? null,
    stage: "frames",
    status: job.status,
    attempts: 1,
    runner: job.runner,
    gpuSeconds: 0,
    credits: 0,
    footageSeconds: 0,
    footageMinutes: 0,
    errorCode: job.status === "failed" ? "runner_failed" : null,
    createdAt: job.createdAt,
    startedAt: job.createdAt,
    finishedAt: job.status === "succeeded" || job.status === "failed" ? job.createdAt : null,
    externalId: job.region ? exec(job.region) : null,
    startedBy: null,
    deadlineAt: null,
    workerSpec: job.workerSpec ?? null,
    rosterSnapshot: null,
    outputsClearedAt: null,
  });
}

const inTenant = async <T>(fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);

/** The place every read of the match's analysis output says. */
async function matchPlaces() {
  const m = await video_analysis.videoMatch({ id: matchId }, as());
  const ids = await video_analysis.matchIdentities({ id: matchId }, as());
  const events = await video_analysis.videoEvents({ id: matchId }, as());
  return [m.processedIn, ids.processedIn, events.processedIn];
}

beforeAll(async () => {
  w = await videoWorld("vpi");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  // One match the demo engine analysed (a succeeded fake run): it waits for review.
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts)
    await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
  await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  matchId = m.id;
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("a match's reads: only the succeeded run whose result is shown", () => {
  it("the demo engine's result says nothing", async () => {
    expect(await matchPlaces()).toEqual([null, null, null]);
  });

  it("a newer GPU run that is running or failed says nothing: the fake's result is still shown", async () => {
    await inTenant(async (em) => {
      addJob(em, {
        kind: "match",
        matchId,
        status: "running",
        runner: "cloudrun-gpu",
        region: "europe-west4",
        createdAt: minutesAgo(1),
      });
      addJob(em, {
        kind: "match",
        matchId,
        status: "failed",
        runner: "cloudrun-gpu",
        region: "us-central1",
        createdAt: minutesAgo(0),
      });
      await em.flush();
    });
    expect(await matchPlaces()).toEqual([null, null, null]);
  });

  it("a succeeded run in the EU says the EU on every read", async () => {
    await inTenant(async (em) => {
      addJob(em, {
        kind: "match",
        matchId,
        status: "succeeded",
        runner: "cloudrun-gpu",
        region: "europe-west4",
        createdAt: new Date(),
      });
      await em.flush();
    });
    expect(await matchPlaces()).toEqual(["eu", "eu", "eu"]);
  });

  it("a newer succeeded run in Doha discloses nothing (D2)", async () => {
    await inTenant(async (em) => {
      addJob(em, {
        kind: "match",
        matchId,
        status: "succeeded",
        runner: "cloudrun",
        region: "me-central1",
        createdAt: new Date(Date.now() + 1000),
      });
      await em.flush();
    });
    expect(await matchPlaces()).toEqual([null, null, null]);
  });
});

describe("every other GPU-capable kind finds the succeeded job that made it", () => {
  it("a skills attempt: its own job; a running one says nothing; the demo engine nothing", async () => {
    const scored = newPublicId("skillAttempt");
    const pending = newPublicId("skillAttempt");
    const places = await inTenant(async (em) => {
      addJob(em, {
        kind: "skills",
        ownerId: scored,
        status: "succeeded",
        runner: "cloudrun-gpu",
        region: "europe-west4",
        createdAt: new Date(),
      });
      addJob(em, {
        kind: "skills",
        ownerId: pending,
        status: "running",
        runner: "cloudrun-gpu",
        region: "europe-west4",
        createdAt: new Date(),
      });
      await em.flush();
      return placesOf(
        em,
        "skills",
        [
          { id: scored, runner: "cloudrun-gpu" },
          { id: pending, runner: "cloudrun-gpu" },
        ],
        { by: "owner" },
      );
    });
    expect(places.get(scored)).toBe("eu");
    expect(places.get(pending)).toBeNull();
    const fake = await inTenant((em) =>
      placesOf(em, "skills", [{ id: scored, runner: "fake" }], { by: "owner" }),
    );
    expect(fake.get(scored)).toBeNull();
  });

  it("a highlight reel: the cut of its match that names it, even when it is not the cut's owner", async () => {
    const first = newPublicId("highlightReel");
    const second = newPublicId("highlightReel");
    const places = await inTenant(async (em) => {
      addJob(em, {
        kind: "highlights",
        matchId,
        ownerId: first,
        status: "succeeded",
        runner: "cloudrun-gpu",
        region: "us-central1",
        createdAt: new Date(),
        workerSpec: {
          cut: {
            reels: [
              { reelId: first, clips: [] },
              { reelId: second, clips: [] },
            ],
          },
        },
      });
      await em.flush();
      return placesOf(em, "highlights", [{ id: second, runner: "cloudrun-gpu" }], {
        by: "match",
        matchId,
      });
    });
    expect(places.get(second)).toBe("us");
    // Another match's cuts are never read for it.
    const elsewhere = await inTenant((em) =>
      placesOf(em, "highlights", [{ id: second, runner: "cloudrun-gpu" }], {
        by: "match",
        matchId: newPublicId("videoMatch"),
      }),
    );
    expect(elsewhere.get(second)).toBeNull();
  });

  it("a trial session's analysis and its trialists' clips (named in the cut's spec, since the session)", async () => {
    const session = newPublicId("videoTrialSession");
    const a1 = newPublicId("videoTrialAssessment");
    const a2 = newPublicId("videoTrialAssessment");
    const since = minutesAgo(5);
    const found = await inTenant(async (em) => {
      addJob(em, {
        kind: "trial_analysis",
        ownerId: session,
        status: "succeeded",
        runner: "cloudrun-gpu",
        region: "us-central1",
        createdAt: minutesAgo(2),
      });
      addJob(em, {
        kind: "trial_clips",
        ownerId: a1,
        status: "succeeded",
        runner: "cloudrun-gpu",
        region: "europe-west4",
        createdAt: minutesAgo(1),
        workerSpec: {
          sessionId: session,
          cut: {
            reels: [
              { reelId: a1, clips: [] },
              { reelId: a2, clips: [] },
            ],
          },
        },
      });
      await em.flush();
      return {
        session: await placesOf(em, "trial_analysis", [{ id: session, runner: "cloudrun-gpu" }], {
          by: "owner",
        }),
        clips: await placesOf(em, "trial_clips", [{ id: a2, runner: "cloudrun-gpu" }], {
          by: "since",
          since,
        }),
        later: await placesOf(em, "trial_clips", [{ id: a2, runner: "cloudrun-gpu" }], {
          by: "since",
          since: new Date(Date.now() + 60_000),
        }),
      };
    });
    expect(found.session.get(session)).toBe("us");
    expect(found.clips.get(a2)).toBe("eu");
    expect(found.later.get(a2)).toBeNull();
  });
});
