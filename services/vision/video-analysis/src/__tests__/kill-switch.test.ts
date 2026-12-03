// Academorix file contract:
// Purpose: proves the kill switches stop work that is already running on the Doha CPU job (ACA-2506): with the academy's video.analysis switched off, or the global signed assessment withdrawn, the worker's signed input refresh, outputs and succeeded complete are answered a typed stop, the execution is cancelled, the job fails switched_off with its outputs removed and its videos given back, and a stored result is never loaded, not by the poll either when the complete call was lost; a job whose switches stay on runs on.
// Boundary: synthetic zero bytes only (no person, no frame, no real footage); the Encore runtime, the test database, the local fake storage and a fake Cloud Run client; no network, no provider.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/runbooks/vision-pilot.md (kill switch), apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { fromPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  setVideoAllowanceForTests,
  type VideoAllowanceHook,
} from "../modules/match_analysis/services/allowance.service";
import { handleWorkerCall } from "../modules/match_analysis/services/batch-runner.service";
import {
  FAKE_CLOUD_RUN_TARGET,
  FakeCloudRunClient,
} from "../modules/cloudrun/functions/cloudrun-client.function";
import {
  setCloudRunRuntimeForTests,
  type CloudRunRuntime,
} from "../modules/cloudrun/services/cloudrun-config.service";
import { pollCloudRunTenant } from "../modules/cloudrun/services/cloudrun-runner.service";
import { VideoJobRow, VideoMatchRow } from "../database/entities/entities";
import { SWITCHED_OFF } from "../modules/video_analysis/functions/kill-switch-rules.function";
import { getOrm } from "../database/orm";
import { attestedFor, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

const SECRET = "test-video-callback-secret-kill-switch";
const STOP = { status: 409, body: { error: "stopped", code: SWITCHED_OFF } };

let w: VideoWorld;
let cpu: FakeCloudRunClient;
let rt: CloudRunRuntime;
const allowance: { op: string; refId: string; extra?: unknown }[] = [];
const recording: VideoAllowanceHook = {
  reserve: (_a: AuthData, refId: string) => {
    allowance.push({ op: "reserve", refId });
    return Promise.resolve({ metered: true, refId });
  },
  settle: (_a, refId) => {
    allowance.push({ op: "settle", refId });
    return Promise.resolve({ metered: true, refId });
  },
  release: (_a, refId, reason) => {
    allowance.push({ op: "release", refId, extra: reason });
    return Promise.resolve({ metered: true, refId });
  },
};

const as = () => ({ authData: w.coach });
const setFlag = (layer: "global" | "tenant", key: string, value: string | boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer,
      ...(layer === "tenant" ? { tenantId: w.tenantId } : {}),
      key,
      value,
      reason: "test",
      ...attestedFor(key, value),
    },
    { authData: w.operator },
  );
const inW = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);
const job = (id: string) => inW((em) => em.findOneOrFail(VideoJobRow, { id }));
const outputKey = (jobId: string, name: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/${name}`;

let nonceN = 0;
const attemptKeys = new Map<string, string>();
const enrolToken = (jobId: string) => {
  const i = cpu.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
  return cpu.envOf(i).VIDEO_ENROL_TOKEN ?? "";
};
/** One signed worker call, as the Python worker makes it. */
async function call(jobId: string, action: string, fields: Record<string, unknown> = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action, ...fields });
  const key = action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32));
  const ts = String(nowS);
  const nonce = `f${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  const r = await handleWorkerCall(body, headers, { secret: SECRET, cloudRun: cpu }, nowS);
  if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
  return r;
}

/** A match uploaded on the Doha CPU job, its attempt started (the worker holds its key). */
async function runningJob(fixtureId: string): Promise<{ matchId: string; jobId: string }> {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "synthetic.mp4", mime: "video/mp4", sizeBytes: 4096 },
    as(),
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  const jobId = done.job?.id ?? "";
  cpu.setState((await job(jobId)).externalId ?? "", "running");
  expect((await call(jobId, "start")).status).toBe(200);
  return { matchId: m.id, jobId };
}

const putResult = (jobId: string) =>
  careFiles.upload(
    outputKey(jobId, "result.json"),
    Buffer.from(JSON.stringify({ ...VIDEO_FAKE_RESULT_V1, runner: "cloudrun" })),
    { contentType: "application/json" },
  );

/** The job stopped by a switch: failed switched_off, execution cancelled, videos back, no output. */
async function expectStopped(matchId: string, jobId: string) {
  const j = await job(jobId);
  expect(j).toMatchObject({ status: "failed", errorCode: SWITCHED_OFF });
  expect(cpu.cancelled).toContain(j.externalId);
  expect(allowance).toContainEqual({ op: "release", refId: jobId, extra: "cancelled" });
  expect(allowance).not.toContainEqual({ op: "settle", refId: jobId });
  expect(await careFiles.exists(outputKey(jobId, "result.json"))).toBe(false);
  // Nothing was loaded: the match never reached the coach's review.
  const m = await inW((em) => em.findOneOrFail(VideoMatchRow, { id: matchId }));
  expect(m.status).toBe("failed");
}

beforeAll(async () => {
  w = await videoWorld("vksw");
  cpu = new FakeCloudRunClient(FAKE_CLOUD_RUN_TARGET);
  rt = {
    client: cpu,
    target: FAKE_CLOUD_RUN_TARGET,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  };
  setCloudRunRuntimeForTests(rt);
  setVideoAllowanceForTests(recording);
  // The pilot's switches (apps/academorix/docs/src/internal/runbooks/vision-pilot.md): one academy, the Doha CPU job.
  await setFlag("global", "video.privacy.assessmentSigned", true);
  await setFlag("tenant", "video.analysis", true);
  await setFlag("tenant", "video.analysis.runner", "cloudrun");
});
afterAll(async () => {
  setCloudRunRuntimeForTests(undefined);
  setVideoAllowanceForTests(null);
  await setFlag("tenant", "video.analysis.runner", null);
  await setFlag("tenant", "video.analysis", null);
  await setFlag("global", "video.privacy.assessmentSigned", null);
});

describe("the kill switches stop a job that is already running", () => {
  it("the academy's video.analysis off: the input refresh is told to stop and the job ends with nothing written", async () => {
    const { matchId, jobId } = await runningJob(w.fixtureId);
    // The worker had already written part of its outputs.
    await putResult(jobId);
    await setFlag("tenant", "video.analysis", false);
    try {
      expect(await call(jobId, "input")).toEqual(STOP);
      await expectStopped(matchId, jobId);
      // The worker's last word changes nothing: the job is settled, no result is loaded.
      expect((await call(jobId, "complete", { status: "succeeded" })).body).toMatchObject({
        duplicate: true,
        status: "failed",
      });
    } finally {
      await setFlag("tenant", "video.analysis", true);
    }
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("the global assessment withdrawn: outputs gets no upload link, only the stop", async () => {
    const { matchId, jobId } = await runningJob(w.fixture2Id);
    await setFlag("global", "video.privacy.assessmentSigned", null);
    try {
      const r = await call(jobId, "outputs", { outputs: [{ name: "result.json" }] });
      expect(r).toEqual(STOP);
      expect(r.body).not.toHaveProperty("urls");
      await expectStopped(matchId, jobId);
    } finally {
      await setFlag("global", "video.privacy.assessmentSigned", true);
    }
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("switched off before a succeeded complete: the stored result is never loaded", async () => {
    const [fx] = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
    if (!fx) throw new Error("test world: expected a third fixture");
    const { matchId, jobId } = await runningJob(fx);
    expect((await call(jobId, "outputs", { outputs: [{ name: "result.json" }] })).status).toBe(200);
    await putResult(jobId);
    await setFlag("tenant", "video.analysis", false);
    try {
      expect(await call(jobId, "complete", { status: "succeeded", gpuSeconds: 60 })).toEqual(STOP);
      await expectStopped(matchId, jobId);
    } finally {
      await setFlag("tenant", "video.analysis", true);
    }
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("switched off, then the execution succeeds with no complete call: the poll never loads the stored result", async () => {
    const { matchId, jobId } = await runningJob(w.fixtureId);
    expect((await call(jobId, "outputs", { outputs: [{ name: "result.json" }] })).status).toBe(200);
    await putResult(jobId);
    await setFlag("tenant", "video.analysis", false);
    try {
      // The worker finished and wrote its result, but its complete call was lost.
      const execution = (await job(jobId)).externalId ?? "";
      cpu.setState(execution, "succeeded");
      expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ failed: 1, loaded: 0 });
      const j = await job(jobId);
      expect(j).toMatchObject({ status: "failed", errorCode: SWITCHED_OFF });
      expect(allowance).toContainEqual({ op: "release", refId: jobId, extra: "cancelled" });
      expect(allowance).not.toContainEqual({ op: "settle", refId: jobId });
      expect(await careFiles.exists(outputKey(jobId, "result.json"))).toBe(false);
      // Nothing was loaded: the match never reached the coach's review.
      const m = await inW((em) => em.findOneOrFail(VideoMatchRow, { id: matchId }));
      expect(m.status).toBe("failed");
      // The next round finds the job settled and loads nothing either.
      expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ checked: 0, loaded: 0 });
    } finally {
      await setFlag("tenant", "video.analysis", true);
    }
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("with every switch on, the same calls go through and the result loads", async () => {
    const [, fx] = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
    if (!fx) throw new Error("test world: expected a fourth fixture");
    const { matchId, jobId } = await runningJob(fx);
    expect((await call(jobId, "input")).status).toBe(200);
    expect((await call(jobId, "outputs", { outputs: [{ name: "result.json" }] })).status).toBe(200);
    await putResult(jobId);
    expect(await call(jobId, "complete", { status: "succeeded", gpuSeconds: 60 })).toEqual({
      status: 200,
      body: { ok: true, status: "succeeded" },
    });
    expect(cpu.cancelled).not.toContain((await job(jobId)).externalId);
    expect((await video_analysis.videoMatch({ id: matchId }, as())).status).toBe("review");
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });
});
