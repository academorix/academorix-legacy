// Academorix file contract:
// Purpose: proves the operator's video runs view counts runs per academy, shows failures by stable code, and answers platform operators only.
// Boundary: encore test world of video-analysis with the local fake runner; the failed run is set on the rows; no provider is called; the answer holds no athlete, no name of a person and no error text.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { VideoJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { operatorAuth, setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * Operator view of runs (lead's queue, step 2; Ops board OpsVideoRuns). Internal endpoint, served
 * to the Ops app by support. Platform operators only (the roster flag and a second factor, never
 * inside a support session): a coach, an owner, a guardian and an operator without the factor are
 * refused. The answer is counts, runner words, stable error codes and GPU seconds.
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

beforeAll(async () => {
  w = await videoWorld("vop");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  // One analysed match (a succeeded run) ...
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
  // ... and one failed run on the same match.
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(VideoJobRow, {
      id: newPublicId("videoJob"),
      tenantId: w.tenantId as never,
      matchId: m.id as never,
      stage: "frames",
      status: "failed",
      attempts: 1,
      // A real runner that held the GPU for 120 seconds, then failed (the fake holds none).
      runner: "batch",
      gpuSeconds: 120,
      credits: 0,
      errorCode: "runner_failed",
      createdAt: new Date(),
      startedAt: new Date(),
      finishedAt: new Date(),
    });
    await em.flush();
  });
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("the operator's video runs", () => {
  it("counts the academy's runs, the failure by its stable code and the GPU seconds", async () => {
    const r = await video_analysis.videoOperatorRuns({ days: 7 }, { authData: operatorAuth() });
    expect(r.days).toBe(7);
    const mine = r.academies.find((x) => x.tenantId === w.tenantId)!;
    expect(mine).toMatchObject({ runs: 2, succeeded: 1, failed: 1, open: 0 });
    // 120 GPU seconds at the GPU's hourly price: an estimate in micro-US$, never a bill.
    expect(mine.estimatedCostMicros).toBeGreaterThan(0);
    expect(r.month.budgetMicros).toBe(150_000_000);
    expect(r.month.perDay).toHaveLength(14);
    expect(r.month.spendMicros).toBeGreaterThanOrEqual(mine.estimatedCostMicros);
    // The fake run was never metered and the real one failed: no video used, none held, no credits.
    expect(mine).toMatchObject({ videosUsed: 0, videosHeld: 0, credits: 0 });
    expect(mine.gpuSeconds).toBeGreaterThanOrEqual(120);
    expect(r.failures.find((x) => x.errorCode === "runner_failed")!.count).toBeGreaterThanOrEqual(
      1,
    );
    const run = r.recent.find((x) => x.tenantId === w.tenantId && x.status === "failed")!;
    expect(run).toMatchObject({ runner: "batch", errorCode: "runner_failed", gpuSeconds: 120 });
    expect(run.estimatedCostMicros).toBeGreaterThan(0);
    // The fake runner's succeeded run holds no GPU: no cost.
    const fakeRun = r.recent.find((x) => x.tenantId === w.tenantId && x.runner === "fake")!;
    expect(fakeRun.estimatedCostMicros).toBe(0);
    // Newest first, capped.
    const times = r.recent.map((x) => x.createdAt);
    expect(times).toEqual(times.slice().sort((a, b) => b.localeCompare(a)));
    expect(r.recent.length).toBeLessThanOrEqual(50);
  });

  it("holds no athlete, video, name of a person or error text", async () => {
    const r = await video_analysis.videoOperatorRuns({}, { authData: operatorAuth() });
    // No field named after a person, a video or an error text, and none of the world's names in a value.
    const keys: string[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) {
          keys.push(k);
          walk(x);
        }
    };
    walk(r);
    expect(
      keys.filter((k) => /athlete|object_?key|file_?id|user_?id|message|stack/i.test(k)),
    ).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/P3 U10Boys|G3 Parent|Sara Parent/);
    expect(r.days).toBe(30);
  });

  it("the window is clamped to 1 to 90 days", async () => {
    expect(
      (await video_analysis.videoOperatorRuns({ days: 5000 }, { authData: operatorAuth() })).days,
    ).toBe(90);
    expect(
      (await video_analysis.videoOperatorRuns({ days: 0 }, { authData: operatorAuth() })).days,
    ).toBe(30);
  });

  it("platform operators only: everyone else and an operator without the second factor is refused", async () => {
    for (const who of [w.coach, w.owner, w.guardian, w.g3])
      expect(await code(video_analysis.videoOperatorRuns({}, { authData: who }))).toBe(
        "permission_denied",
      );
    const noFactor = { ...operatorAuth(), secondFactor: undefined } as never;
    expect(await code(video_analysis.videoOperatorRuns({}, { authData: noFactor }))).toBe(
      "permission_denied",
    );
  });
});
