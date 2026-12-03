// Academorix file contract:
// Purpose: proves the Doha face-blur gate end to end against fake Cloud Run jobs: a GPU match waits on a blur job run on the Doha CPU job, the blur's result releases it, its signed start is served only the blurred copy (never the original), a GPU start without a usable blur is refused and failed, a failed blur fails its held GPU job, a held job is never released before its spec is stored, two releases at once run it once, a spec that never came is failed after an hour, the GPU switch off stops a held or starting GPU job, and expired copies are swept.
// Boundary: no network, no real Cloud Run, no real footage (zero bytes, synthetic); the Encore runtime and the test database only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../../../platform/files/src/infra/buckets";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  setVideoAllowanceForTests,
  type VideoAllowanceHook,
} from "../../match_analysis/services/allowance.service";
import { failBatchJob, handleWorkerCall } from "../../match_analysis/services/batch-runner.service";
import { settleHeldGpuJobs, sweepBlurs } from "../services/blur.service";
import { VideoBlurRow, type VideoBlurStatus } from "../functions/blur-entities.function";
import {
  BLUR_TTL_MS,
  BLUR_UNAVAILABLE,
  BLUR_VERSION,
  blurWorkerSpec,
  CURRENT_BLUR_PARAMS_SHA256,
  HELD_SPEC_MISSING,
  HELD_SPEC_WAIT_MS,
} from "../functions/blur-rules.function";
import {
  FAKE_CLOUD_RUN_TARGET,
  FAKE_GPU_EU_TARGET,
  FakeCloudRunClient,
} from "../../cloudrun/functions/cloudrun-client.function";
import {
  cloudRunExecutions,
  setCloudRunRuntimeForTests,
  setGpuRuntimesForTests,
  type CloudRunRuntime,
} from "../../cloudrun/services/cloudrun-config.service";
import { VideoJobRow, VideoMatchRow } from "../../../database/entities/entities";
// Registers the kinds' loaders (the blur's among them) as the worker endpoint does.
import "../../kind/functions/kind-loaders.function";
import { SWITCHED_OFF } from "../../video_analysis/functions/kill-switch-rules.function";
import { getOrm } from "../../../database/orm";
import {
  attestedFor,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../__tests__/test-world";
import {
  deriveEnrolKey,
  signWorkerCall,
} from "../../match_analysis/functions/worker-auth.function";

/*
 * ADR 0073 phase B, owner ruling 28 Nov 2026: no GPU job outside Doha reads an original. Tests run
 * by box-green (Encore runtime); the pure rules are in blur-rules.test.ts, the store in
 * platform/files gcs-video.test.ts.
 */

const SECRET = "test-video-callback-secret-blur";
const CALLBACK = "https://api.example.test/video/worker/callback";

let w: VideoWorld;
let cpu: FakeCloudRunClient;
let gpu: FakeCloudRunClient;
let cpuRt: CloudRunRuntime;
let gpuRt: CloudRunRuntime;
const allowance: { op: string; refId: string; extra?: unknown }[] = [];
const recording: VideoAllowanceHook = {
  reserve: (_a: AuthData, refId: string, minutes: number) => {
    allowance.push({ op: "reserve", refId, extra: minutes });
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
const setGlobal = (key: string, value: string | boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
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
const blurRow = (id: string) => inW((em) => em.findOneOrFail(VideoBlurRow, { id }));
const tenantUuid = () => fromPublicId("tenant", w.tenantId);
const outputKey = (jobId: string, name: string) =>
  `${tenantUuid()}/video-jobs/${fromPublicId("videoJob", jobId)}/${name}`;

async function uploadedMatch(fixtureId: string) {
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
  return { matchId: m.id, jobId: done.job?.id ?? "", view: done };
}

/** The fake that ran a job, and the job's enrol token from its run's environment. */
function runOf(jobId: string): { fake: FakeCloudRunClient; token: string } {
  for (const fake of [cpu, gpu]) {
    const i = fake.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
    if (i >= 0) return { fake, token: fake.envOf(i).VIDEO_ENROL_TOKEN ?? "" };
  }
  return { fake: gpu, token: deriveEnrolKey(SECRET, w.tenantId, jobId) };
}

let nonceN = 0;
const attemptKeys = new Map<string, string>();
/** One signed worker call, as the Python worker makes it. */
async function call(jobId: string, action: string, fields: Record<string, unknown> = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action, ...fields });
  const key = action === "start" ? runOf(jobId).token : (attemptKeys.get(jobId) ?? "00".repeat(32));
  const ts = String(nowS);
  const nonce = `b${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  const r = await handleWorkerCall(
    body,
    headers,
    { secret: SECRET, cloudRun: cloudRunExecutions([cpuRt, gpuRt]) },
    nowS,
  );
  if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
  return r;
}

const running = async (jobId: string, retried = 0) =>
  runOf(jobId).fake.setState((await job(jobId)).externalId ?? "", "running", retried);

/** The blur job writes its blurred copy and its result, as the worker would (synthetic bytes). */
async function blurWrote(blurJobId: string) {
  const bytes = Buffer.alloc(64, 7);
  await careFiles.upload(outputKey(blurJobId, "blurred.mp4"), bytes, { contentType: "video/mp4" });
  const result = {
    schemaVersion: 1,
    blur: {
      version: BLUR_VERSION,
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
      sizeBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      durationMs: 1000,
      regionsBlurred: 3,
    },
    gpuSeconds: 5,
    runner: "cloudrun",
  };
  await careFiles.upload(outputKey(blurJobId, "result.json"), Buffer.from(JSON.stringify(result)), {
    contentType: "application/json",
  });
}

beforeAll(async () => {
  w = await videoWorld("vblr");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  cpu = new FakeCloudRunClient(FAKE_CLOUD_RUN_TARGET);
  gpu = new FakeCloudRunClient(FAKE_GPU_EU_TARGET);
  cpuRt = { client: cpu, target: FAKE_CLOUD_RUN_TARGET, secret: SECRET, callbackUrl: CALLBACK };
  gpuRt = { client: gpu, target: FAKE_GPU_EU_TARGET, secret: SECRET, callbackUrl: CALLBACK };
  setCloudRunRuntimeForTests(cpuRt);
  setGpuRuntimesForTests({ eu: gpuRt, us: null });
  setVideoAllowanceForTests(recording);
  await setGlobal("video.analysis.runner", "cloudrun-gpu");
  await setGlobal("video.privacy.assessmentSigned", true);
  await setGlobal("video.privacy.gpuTransferAssessed", true);
});
afterAll(async () => {
  setCloudRunRuntimeForTests(undefined);
  setGpuRuntimesForTests(undefined);
  setVideoAllowanceForTests(null);
  await setGlobal("video.analysis.runner", null);
  await setGlobal("video.privacy.assessmentSigned", null);
  await setGlobal("video.privacy.gpuTransferAssessed", null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("a GPU job waits on a Doha blur and reads only the blurred copy", () => {
  let matchId = "";
  let gpuJobId = "";
  let blurId = "";
  let blurJobId = "";

  it("asking for GPU analysis runs a blur job on the Doha CPU job first and holds the GPU job", async () => {
    const r = await uploadedMatch(w.fixtureId);
    matchId = r.matchId;
    gpuJobId = r.jobId;
    expect(r.view.job).toMatchObject({ runner: "cloudrun-gpu", status: "queued" });
    // Nothing ran on the GPU: the job is held, with no execution and no deadline yet.
    expect(gpu.runs).toHaveLength(0);
    const g = await job(gpuJobId);
    expect(g).toMatchObject({ externalId: null, deadlineAt: null, blurVersion: BLUR_VERSION });
    blurId = String(g.blurId);
    const b = await blurRow(blurId);
    expect(b).toMatchObject({
      status: "queued",
      ownerId: matchId,
      blurVersion: BLUR_VERSION,
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
    });
    blurJobId = String(b.jobId);
    // The blur ran on the Doha CPU job, metered 0 footage minutes, with the versioned spec only.
    expect(cpu.runs).toHaveLength(1);
    const bj = await job(blurJobId);
    expect(bj).toMatchObject({ kind: "blur", runner: "cloudrun", matchId, footageMinutes: 0 });
    expect(bj.workerSpec).toEqual(blurWorkerSpec());
    expect(allowance.some((x) => x.op === "reserve" && x.refId === blurJobId)).toBe(false);
  });

  it("the blur job reads the original in Doha and may write its result and blurred copy only", async () => {
    await running(blurJobId);
    const s = await call(blurJobId, "start");
    expect(s.status).toBe(200);
    expect(s.body.kind).toBe("blur");
    expect(s.body.spec).toEqual(blurWorkerSpec());
    const refused = await call(blurJobId, "outputs", {
      outputs: [{ name: "hlc_aaaaaaaaaaaa.mp4" }],
    });
    expect(refused).toEqual({ status: 400, body: { error: "unknown output name" } });
    const out = await call(blurJobId, "outputs", {
      outputs: [{ name: "result.json" }, { name: "blurred.mp4" }],
    });
    expect(out.status).toBe(200);
    expect(Array.isArray(out.body.urls) ? out.body.urls.length : 0).toBe(2);
  });

  it("the blur's result succeeds it with its attempt and expiry, keeps the copy, and runs the held GPU job", async () => {
    await blurWrote(blurJobId);
    const done = await call(blurJobId, "complete", { status: "succeeded", gpuSeconds: 5 });
    expect(done).toEqual({ status: 200, body: { ok: true, status: "succeeded" } });
    const b = await blurRow(blurId);
    expect(b).toMatchObject({
      status: "succeeded",
      jobAttempt: 1,
      regionsBlurred: 3,
      sizeBytes: 64,
    });
    const left = (b.expiresAt?.getTime() ?? 0) - Date.now();
    expect(left).toBeGreaterThan(BLUR_TTL_MS - 60_000);
    expect(left).toBeLessThanOrEqual(BLUR_TTL_MS);
    // The copy stays for the GPU job; the result went with the job.
    expect(await careFiles.exists(outputKey(blurJobId, "blurred.mp4"))).toBe(true);
    expect(await careFiles.exists(outputKey(blurJobId, "result.json"))).toBe(false);
    expect(gpu.runs).toHaveLength(1);
    const g = await job(gpuJobId);
    expect(g.externalId).toContain("/locations/europe-west4/");
    expect(g.deadlineAt?.getTime() ?? 0).toBeGreaterThan(Date.now());
  });

  it("the GPU job's start is served one signed GET of the blurred copy, never the original", async () => {
    const m = await inW((em) => em.findOneOrFail(VideoMatchRow, { id: matchId }));
    await running(gpuJobId);
    const s = await call(gpuJobId, "start");
    expect(s.status).toBe(200);
    const input: unknown[] = Array.isArray(s.body.input) ? s.body.input : [];
    expect(input).toHaveLength(1);
    const part = input[0];
    const url =
      typeof part === "object" && part !== null && "url" in part && typeof part.url === "string"
        ? decodeURIComponent(part.url)
        : "";
    expect(part).toMatchObject({ sizeBytes: 64 });
    expect(url).toContain(`/video-jobs/${fromPublicId("videoJob", blurJobId)}/blurred.mp4`);
    expect(url).not.toContain(String(m.objectKey));
    expect((await job(gpuJobId)).blurVersion).toBe(BLUR_VERSION);
  });

  it("the GPU job settles through its own complete (its open slot is given back)", async () => {
    const done = await call(gpuJobId, "complete", { status: "failed", errorCode: "worker_failed" });
    expect(done).toEqual({ status: 200, body: { ok: true, status: "failed" } });
    expect(allowance).toContainEqual({ op: "release", refId: gpuJobId, extra: "failed" });
  });

  it("expired copies are swept: the copy goes and the blur can never be read again", async () => {
    await inW((em) =>
      em.nativeUpdate(VideoBlurRow, { id: blurId }, { expiresAt: new Date(Date.now() - 1000) }),
    );
    expect(await sweepBlurs(w.tenantId)).toBe(1);
    expect(await careFiles.exists(outputKey(blurJobId, "blurred.mp4"))).toBe(false);
    expect((await blurRow(blurId)).deletedAt).not.toBeNull();
  });
});

describe("the GPU runner refuses to start without a usable blur of its own file", () => {
  /** A GPU job row on the match with this blur, its execution running on the GPU fake. */
  async function gpuJobOn(matchId: string, blurId: string | null): Promise<string> {
    const jobId = newPublicId("videoJob");
    const run = await gpu.runJob({
      env: [
        { name: "VIDEO_JOB_ID", value: jobId },
        { name: "VIDEO_ENROL_TOKEN", value: deriveEnrolKey(SECRET, w.tenantId, jobId) },
      ],
      timeoutSeconds: 900,
    });
    await inW(async (em) => {
      em.create(VideoJobRow, {
        id: jobId,
        tenantId: w.tenantId,
        matchId,
        kind: "match",
        ownerId: matchId,
        stage: "frames",
        status: "queued",
        attempts: 0,
        runner: "cloudrun-gpu",
        gpuSeconds: 0,
        credits: 0,
        footageSeconds: 60,
        footageMinutes: 10,
        errorCode: null,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null,
        externalId: run.execution,
        startedBy: null,
        deadlineAt: new Date(Date.now() + 3600_000),
        workerSpec: {},
        rosterSnapshot: null,
        outputsClearedAt: null,
        blurId,
        blurVersion: BLUR_VERSION,
      });
      await em.flush();
    });
    gpu.setState(run.execution, "running");
    return jobId;
  }

  async function blurOf(
    fileId: string,
    over: Partial<{ expiresAt: Date; status: VideoBlurStatus }> = {},
  ) {
    const id = newPublicId("videoBlur");
    await inW(async (em) => {
      em.create(VideoBlurRow, {
        id,
        tenantId: w.tenantId,
        ownerId: "vmt_synthetic",
        fileId,
        blurVersion: BLUR_VERSION,
        paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
        status: "succeeded",
        jobId: newPublicId("videoJob"),
        jobAttempt: 1,
        createdAt: new Date(),
        finishedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600_000),
        ...over,
      });
      await em.flush();
    });
    return id;
  }

  /** The GPU job's start, and the job afterwards (what the server answered and stored). */
  const startOf = async (jobId: string) => {
    const reply = await call(jobId, "start");
    const after = await job(jobId);
    return { reply, status: after.status, errorCode: after.errorCode };
  };
  const REFUSED = {
    reply: { status: 409, body: { error: "blur unavailable" } },
    status: "failed",
    errorCode: BLUR_UNAVAILABLE,
  };

  it("no blur, an expired blur, or a blur of another file: refused, failed, no URL minted", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    const m = await inW((em) => em.findOneOrFail(VideoMatchRow, { id: r.matchId }));
    const fileId = String(m.fileId);
    // No blur at all: refused, failed, and the answer carries no URL.
    expect(await startOf(await gpuJobOn(r.matchId, null))).toEqual(REFUSED);
    const expired = await blurOf(fileId, { expiresAt: new Date(Date.now() - 1000) });
    expect(await startOf(await gpuJobOn(r.matchId, expired))).toEqual(REFUSED);
    const elsewhere = await blurOf(newPublicId("file"));
    expect(await startOf(await gpuJobOn(r.matchId, elsewhere))).toEqual(REFUSED);
    const notReady = await blurOf(fileId, { status: "running" });
    expect(await startOf(await gpuJobOn(r.matchId, notReady))).toEqual(REFUSED);
  });

  it("a failed blur fails the GPU job held on it, and gives its videos back", async () => {
    const [spare] = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
    if (!spare) throw new Error("test world: expected a third fixture");
    const r = await uploadedMatch(spare);
    const g = await job(r.jobId);
    const b = await blurRow(String(g.blurId));
    const blurJobId = String(b.jobId);
    expect(b.status).toBe("queued");
    await running(blurJobId);
    expect((await call(blurJobId, "start")).status).toBe(200);
    const failed = await call(blurJobId, "complete", {
      status: "failed",
      errorCode: "worker_failed",
    });
    expect(failed).toEqual({ status: 200, body: { ok: true, status: "failed" } });
    expect((await blurRow(String(g.blurId))).status).toBe("failed");
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: BLUR_UNAVAILABLE });
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "failed" });
  });
});

describe("a held GPU job is never released before its spec is stored (the held-job race)", () => {
  it("a ready blur leaves a spec-less held job held; once its spec is stored it runs", async () => {
    const used = new Set([w.fixtureId, w.fixture2Id]);
    const spares = w.fixtureIds.filter((id) => !used.has(id));
    const fx = spares[1];
    if (!fx) throw new Error("test world: expected a fourth fixture");
    // A stored video and no job yet (the match's upload is not marked done).
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: fx },
      as(),
    );
    const up = await video_analysis.requestMatchUpload(
      {
        idempotencyKey: idem(),
        id: m.id,
        name: "synthetic.mp4",
        mime: "video/mp4",
        sizeBytes: 4096,
      },
      as(),
    );
    for (const p of up.parts)
      expect(
        (await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status,
      ).toBe(200);
    const match = await inW((em) => em.findOneOrFail(VideoMatchRow, { id: m.id }));
    const blurId = newPublicId("videoBlur");
    const jobId = newPublicId("videoJob");
    await inW(async (em) => {
      // The blur finished between the job row's insert and `recordHeld` storing its spec.
      em.create(VideoBlurRow, {
        id: blurId,
        tenantId: w.tenantId,
        ownerId: m.id,
        fileId: String(match.fileId),
        blurVersion: BLUR_VERSION,
        paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
        status: "succeeded",
        jobId: newPublicId("videoJob"),
        jobAttempt: 1,
        createdAt: new Date(),
        finishedAt: new Date(),
        expiresAt: new Date(Date.now() + BLUR_TTL_MS),
      });
      em.create(VideoJobRow, {
        id: jobId,
        tenantId: w.tenantId,
        matchId: m.id,
        kind: "match",
        ownerId: m.id,
        stage: "frames",
        status: "queued",
        attempts: 0,
        runner: "cloudrun-gpu",
        gpuSeconds: 0,
        credits: 0,
        footageSeconds: 60,
        footageMinutes: 10,
        errorCode: null,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null,
        externalId: null,
        startedBy: w.coach.userID,
        deadlineAt: null,
        workerSpec: null,
        rosterSnapshot: null,
        outputsClearedAt: null,
        blurId,
        blurVersion: BLUR_VERSION,
      });
      await em.flush();
    });
    const runs = gpu.runs.length;
    // The copy is ready, but the spec is not stored: the job stays held, nothing runs.
    expect(await settleHeldGpuJobs(w.tenantId)).toBe(0);
    expect(await job(jobId)).toMatchObject({
      status: "queued",
      externalId: null,
      deadlineAt: null,
    });
    expect(gpu.runs.length).toBe(runs);
    // `recordHeld` stores the spec: the next settle (the blur's load, or the poll) runs it once.
    await inW((em) =>
      em.nativeUpdate(VideoJobRow, { id: jobId }, { workerSpec: { jobId, analysisFps: 5 } }),
    );
    expect(await settleHeldGpuJobs(w.tenantId)).toBe(1);
    expect(gpu.runs.length).toBe(runs + 1);
    const g = await job(jobId);
    expect(g.externalId).toContain("/locations/europe-west4/");
    expect(g.deadlineAt?.getTime() ?? 0).toBeGreaterThan(Date.now());
    // Claimed once: a second settle runs nothing more.
    expect(await settleHeldGpuJobs(w.tenantId)).toBe(0);
    expect(gpu.runs.length).toBe(runs + 1);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as());
  });
});

describe("held GPU jobs: released once, switches read again, a lost spec swept (ACA-2506)", () => {
  let matchId = "";
  beforeAll(async () => {
    const used = new Set([w.fixtureId, w.fixture2Id]);
    const fx = w.fixtureIds.filter((id) => !used.has(id))[2];
    if (!fx) throw new Error("test world: expected a fifth fixture");
    matchId = (
      await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId: fx }, as())
    ).id;
  });
  afterAll(async () => {
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  /**
   * A GPU job of the match on a ready blur: held (no execution, no deadline) with its spec stored,
   * or not; or, with `execution`, already released and running on the GPU fake.
   */
  async function gpuJob(
    over: { spec?: boolean; createdAt?: Date; execution?: boolean } = {},
  ): Promise<string> {
    const jobId = newPublicId("videoJob");
    const blurId = newPublicId("videoBlur");
    const run = over.execution
      ? await gpu.runJob({
          env: [
            { name: "VIDEO_JOB_ID", value: jobId },
            { name: "VIDEO_ENROL_TOKEN", value: deriveEnrolKey(SECRET, w.tenantId, jobId) },
          ],
          timeoutSeconds: 900,
        })
      : null;
    await inW(async (em) => {
      em.create(VideoBlurRow, {
        id: blurId,
        tenantId: w.tenantId,
        ownerId: matchId,
        fileId: newPublicId("file"),
        blurVersion: BLUR_VERSION,
        paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
        status: "succeeded",
        jobId: newPublicId("videoJob"),
        jobAttempt: 1,
        createdAt: new Date(),
        finishedAt: new Date(),
        expiresAt: new Date(Date.now() + BLUR_TTL_MS),
      });
      em.create(VideoJobRow, {
        id: jobId,
        tenantId: w.tenantId,
        matchId,
        kind: "match",
        ownerId: matchId,
        stage: "frames",
        status: "queued",
        attempts: 0,
        runner: "cloudrun-gpu",
        gpuSeconds: 0,
        credits: 0,
        footageSeconds: 60,
        footageMinutes: 10,
        errorCode: null,
        createdAt: over.createdAt ?? new Date(),
        startedAt: null,
        finishedAt: null,
        externalId: run ? run.execution : null,
        startedBy: w.coach.userID,
        deadlineAt: run ? new Date(Date.now() + 3600_000) : null,
        workerSpec: over.spec === false ? null : { jobId, analysisFps: 5 },
        rosterSnapshot: null,
        outputsClearedAt: null,
        blurId,
        blurVersion: BLUR_VERSION,
      });
      await em.flush();
    });
    if (run) gpu.setState(run.execution, "running");
    return jobId;
  }

  it("two releases at once run a held GPU job exactly once", async () => {
    const jobId = await gpuJob();
    const runs = gpu.runs.length;
    const settled = await Promise.all([
      settleHeldGpuJobs(w.tenantId),
      settleHeldGpuJobs(w.tenantId),
    ]);
    expect(settled.reduce((n, x) => n + x, 0)).toBe(1);
    expect(gpu.runs.length).toBe(runs + 1);
    const g = await job(jobId);
    expect(g.externalId).toContain("/locations/europe-west4/");
    // A third release finds nothing held.
    expect(await settleHeldGpuJobs(w.tenantId)).toBe(0);
    expect(gpu.runs.length).toBe(runs + 1);
    await failBatchJob(w.tenantId, jobId, "cancelled", "cancelled");
  });

  it("a held job whose spec never came is failed after an hour, its videos given back; a younger one waits", async () => {
    const old = await gpuJob({
      spec: false,
      createdAt: new Date(Date.now() - HELD_SPEC_WAIT_MS - 60_000),
    });
    const young = await gpuJob({ spec: false, createdAt: new Date(Date.now() - 10 * 60_000) });
    const runs = gpu.runs.length;
    expect(await settleHeldGpuJobs(w.tenantId)).toBe(1);
    expect(await job(old)).toMatchObject({ status: "failed", errorCode: HELD_SPEC_MISSING });
    expect(allowance).toContainEqual({ op: "release", refId: old, extra: "failed" });
    expect(await job(young)).toMatchObject({
      status: "queued",
      externalId: null,
      deadlineAt: null,
    });
    expect(gpu.runs.length).toBe(runs);
    await failBatchJob(w.tenantId, young, "cancelled", "cancelled");
  });

  it("the global GPU switch off: a held job is never run, and a released job's start is told to stop", async () => {
    const held = await gpuJob();
    const started = await gpuJob({ execution: true });
    const runs = gpu.runs.length;
    await setGlobal("video.privacy.gpuTransferAssessed", null);
    try {
      expect(await settleHeldGpuJobs(w.tenantId)).toBe(1);
      expect(await job(held)).toMatchObject({ status: "failed", errorCode: SWITCHED_OFF });
      expect(allowance).toContainEqual({ op: "release", refId: held, extra: "cancelled" });
      expect(gpu.runs.length).toBe(runs);
      // The worker's start: a typed stop, no read link, the execution cancelled.
      const r = await call(started, "start");
      expect(r).toEqual({ status: 409, body: { error: "stopped", code: SWITCHED_OFF } });
      const g = await job(started);
      expect(g).toMatchObject({ status: "failed", errorCode: SWITCHED_OFF, attempts: 0 });
      expect(gpu.cancelled).toContain(g.externalId);
    } finally {
      await setGlobal("video.privacy.gpuTransferAssessed", true);
    }
  });
});
