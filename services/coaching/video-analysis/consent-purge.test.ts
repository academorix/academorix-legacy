// Academorix file contract:
// Purpose: proves a video consent withdrawal (ACA-2506 pilot blocker) removes at once every face-blurred copy and job output in derived/ of the matches that can show the athlete, never on the 2-day backstop: the listing of the job outputs holds nothing of them afterwards, the running GPU job is cancelled with its own runtime and its videos given back, a match that can't show the athlete keeps its copy, and the purge is audited with ids and counts only (once; a redelivery removes nothing more).
// Boundary: no network, no real Cloud Run, no real footage (zero bytes, synthetic); the Encore runtime, the test database, the local fake storage and fake Cloud Run clients only.
// Runtime: encore test (video-analysis)
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), docs/runbooks/vision-pilot.md

import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import type { ConsentChangedV1 } from "../../care/safety/events";
import { auditRecorded } from "../../platform/audit/events";
import { careFiles } from "../../platform/files/bucket";
import { storeUpload } from "../../platform/files/upload";
import { setVideoAllowanceForTests, type VideoAllowanceHook } from "./allowance";
import { handleWorkerCall } from "./batch-runner";
import { VideoBlurRow } from "./blur-entities";
import { BLUR_TTL_MS, BLUR_VERSION, CURRENT_BLUR_PARAMS_SHA256 } from "./blur-rules";
import { FAKE_CLOUD_RUN_TARGET, FAKE_GPU_EU_TARGET, FakeCloudRunClient } from "./cloudrun-client";
import {
  cloudRunExecutions,
  setCloudRunRuntimeForTests,
  setGpuRuntimesForTests,
  type CloudRunRuntime,
} from "./cloudrun-config";
import { CONSENT_PURGE_ACTION } from "./consent-purge-rules";
import { VideoJobRow } from "./entities";
import { onConsentChanged } from "./internal";
// Registers the kinds' loaders (the blur's among them) as the worker endpoint does.
import "./kind-loaders";
import { getOrm } from "./orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "./worker-auth";

const SECRET = "test-video-callback-secret-consent-purge";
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
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: w.operator },
  );
const inW = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);
const job = (id: string) => inW((em) => em.findOneOrFail(VideoJobRow, { id }));
const jobsPrefix = () => `${fromPublicId("tenant", w.tenantId)}/video-jobs/`;
const outputKey = (jobId: string, name: string) =>
  `${jobsPrefix()}${fromPublicId("videoJob", jobId)}/${name}`;

/** The fake GCS listing of every job output of the academy (blurred copies included). */
async function listed(): Promise<string[]> {
  const names: string[] = [];
  for await (const e of careFiles.list({ prefix: jobsPrefix() })) names.push(e.name);
  return names.sort();
}
/** The listed outputs of these jobs (by their uuid in the key). */
const listedOf = async (...jobIds: string[]) => {
  const uuids = jobIds.map((id) => `/${fromPublicId("videoJob", id)}/`);
  return (await listed()).filter((n) => uuids.some((u) => n.includes(u)));
};

async function uploadedMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "synthetic.mp4", mime: "video/mp4", sizeBytes: 4096 },
    as(),
  );
  for (const p of up.parts)
    expect(
      (await storeUpload(p.url.split("/").pop() ?? "", "video/mp4", Buffer.alloc(p.sizeBytes)))
        .status,
    ).toBe(200);
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  return { matchId: m.id, jobId: done.job?.id ?? "" };
}

function runOf(jobId: string): { fake: FakeCloudRunClient; token: string } {
  for (const fake of [cpu, gpu]) {
    const i = fake.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
    if (i >= 0) return { fake, token: fake.envOf(i).VIDEO_ENROL_TOKEN ?? "" };
  }
  return { fake: gpu, token: "" };
}

let nonceN = 0;
const attemptKeys = new Map<string, string>();
async function call(jobId: string, action: string, fields: Record<string, unknown> = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action, ...fields });
  const key = action === "start" ? runOf(jobId).token : (attemptKeys.get(jobId) ?? "00".repeat(32));
  const ts = String(nowS);
  const nonce = `c${(++nonceN).toString(16).padStart(31, "0")}`;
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

const running = async (jobId: string) =>
  runOf(jobId).fake.setState((await job(jobId)).externalId ?? "", "running");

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

/**
 * A match whose only job recorded P4 alone (P3 neither in its consent snapshot nor in a roster),
 * with a live blurred copy: P3's withdrawal must leave it.
 */
async function matchNotShowingP3(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const blurJobId = newPublicId("videoJob");
  const blurId = newPublicId("videoBlur");
  await inW(async (em) => {
    em.create(VideoJobRow, {
      id: newPublicId("videoJob"),
      tenantId: w.tenantId,
      matchId: m.id,
      kind: "match",
      ownerId: m.id,
      stage: "metrics",
      status: "succeeded",
      attempts: 1,
      runner: "cloudrun-gpu",
      gpuSeconds: 60,
      credits: 0,
      footageSeconds: 60,
      footageMinutes: 1,
      errorCode: null,
      createdAt: new Date(),
      startedAt: new Date(),
      finishedAt: new Date(),
      externalId: null,
      startedBy: w.coach.userID,
      deadlineAt: null,
      workerSpec: {},
      rosterSnapshot: null,
      outputsClearedAt: new Date(),
      blurId,
      blurVersion: BLUR_VERSION,
      consentRecord: {
        v: 1,
        basis: "roster",
        identified: [w.p[4] ?? ""],
        numbers: [5],
        anonymous: 4,
      },
      consentReadAt: new Date(),
    });
    em.create(VideoBlurRow, {
      id: blurId,
      tenantId: w.tenantId,
      ownerId: m.id,
      fileId: newPublicId("file"),
      blurVersion: BLUR_VERSION,
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
      status: "succeeded",
      jobId: blurJobId,
      jobAttempt: 1,
      createdAt: new Date(),
      finishedAt: new Date(),
      expiresAt: new Date(Date.now() + BLUR_TTL_MS),
    });
    await em.flush();
  });
  await careFiles.upload(outputKey(blurJobId, "blurred.mp4"), Buffer.alloc(64, 9), {
    contentType: "video/mp4",
  });
  return { matchId: m.id, blurJobId };
}

const withdrawal = (athleteId: string, at: string): ConsentChangedV1 => ({
  version: 1,
  dedupeKey: `test-consent-purge-${at}`,
  tenantId: w.tenantId,
  athleteId,
  kind: "video_analysis",
  granted: false,
  occurredAt: at,
});

beforeAll(async () => {
  w = await videoWorld("vcpg");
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

/** The audit entries published while `fn` runs (the bus is not reached), and its answer. */
async function audited<T>(fn: () => Promise<T>) {
  const spy = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
  try {
    const out = await fn();
    const purges = spy.mock.calls.map((c) => c[0]).filter((m) => m.action === CONSENT_PURGE_ACTION);
    return { out, purges };
  } finally {
    spy.mockRestore();
  }
}

describe("a consent withdrawal purges every derived copy that can show the athlete, at once", () => {
  it("withdraw: no blurred copy or output of the match remains, its GPU job is cancelled, audited with ids and counts", async () => {
    // P3 (consented) is on the match: the GPU job's consent snapshot and roster both record P3.
    const r = await uploadedMatch(w.fixtureId);
    const g = await job(r.jobId);
    const blur = await inW((em) => em.findOneOrFail(VideoBlurRow, { id: String(g.blurId) }));
    const blurJobId = String(blur.jobId);
    expect(g.consentRecord?.identified).toContain(w.p[3]);
    // The blur runs in Doha and writes its copy; its result releases the held GPU job.
    await running(blurJobId);
    expect((await call(blurJobId, "start")).status).toBe(200);
    await blurWrote(blurJobId);
    expect((await call(blurJobId, "complete", { status: "succeeded", gpuSeconds: 5 })).status).toBe(
      200,
    );
    // The GPU job is running and has written part of its output already.
    await running(r.jobId);
    expect((await call(r.jobId, "start")).status).toBe(200);
    await careFiles.upload(outputKey(r.jobId, "result.json"), Buffer.from("{}"), {
      contentType: "application/json",
    });
    const other = await matchNotShowingP3(w.fixture2Id);
    expect(await listedOf(blurJobId, r.jobId)).toEqual([
      outputKey(blurJobId, "blurred.mp4"),
      outputKey(r.jobId, "result.json"),
    ]);

    const { out, purges } = await audited(() =>
      onConsentChanged(withdrawal(w.p[3] ?? "", new Date().toISOString())),
    );

    // Nothing of the match is left in the listing; the other match's copy stays.
    expect(await listedOf(blurJobId, r.jobId)).toEqual([]);
    expect(await listedOf(other.blurJobId)).toEqual([outputKey(other.blurJobId, "blurred.mp4")]);
    expect(await inW((em) => em.count(VideoBlurRow, { ownerId: r.matchId }))).toBe(0);
    expect(await inW((em) => em.count(VideoBlurRow, { ownerId: other.matchId }))).toBe(1);
    // The running GPU job was cancelled with its own runtime, its videos given back.
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "cancelled" });
    expect(gpu.cancelled).toContain((await job(r.jobId)).externalId);
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "cancelled" });
    expect(out.purged).toEqual({
      matchIds: [r.matchId],
      jobsCancelled: 1,
      blursRemoved: 1,
      // The blur job's and the cancelled GPU job's outputs, cleared now (not after the sweep).
      outputsRemoved: 2,
    });
    // One audit entry: the athlete's id, the consent kind and counts only.
    const [entry, ...more] = purges;
    expect(more).toEqual([]);
    expect(entry?.target).toMatchObject({
      type: "video_match",
      id: w.p[3],
      athleteId: w.p[3],
      label: "video_analysis",
    });
    expect(entry?.changes.map((c) => [c.field, typeof c.after])).toEqual([
      ["matches", "number"],
      ["jobsCancelled", "number"],
      ["blursRemoved", "number"],
      ["outputsRemoved", "number"],
    ]);
    const text = JSON.stringify(entry);
    for (const leak of ["video-jobs", "blurred", ".mp4", "U10Boys", r.matchId, blurJobId])
      expect(text).not.toContain(leak);

    // A redelivery finds nothing more to remove and writes no second entry.
    const again = await audited(() =>
      onConsentChanged(withdrawal(w.p[3] ?? "", new Date().toISOString())),
    );
    expect(again.out.purged).toEqual({
      matchIds: [],
      jobsCancelled: 0,
      blursRemoved: 0,
      outputsRemoved: 0,
    });
    expect(again.purges).toEqual([]);
    for (const id of [r.matchId, other.matchId])
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
  });

  it("a grant, or another kind of consent, purges nothing", async () => {
    const granted = { ...withdrawal(w.p[4] ?? "", new Date().toISOString()), granted: true };
    const photo = { ...withdrawal(w.p[4] ?? "", new Date().toISOString()), kind: "photo" };
    for (const msg of [granted, photo]) {
      const { out, purges } = await audited(() => onConsentChanged(msg));
      expect(out.purged.matchIds).toEqual([]);
      expect(purges).toEqual([]);
    }
  });
});
