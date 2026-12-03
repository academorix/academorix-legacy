// Academorix file contract:
// Purpose: proves a video consent withdrawal (ACA-2506 pilot blocker) removes at once every face-blurred copy and job output in derived/ of the matches that can show the athlete, never on the 2-day backstop: the listing of the job outputs holds nothing of them afterwards, the running GPU job is cancelled with its own runtime and its videos given back, a late upload into the cancelled job's prefix is swept once its link has expired, a match that can't show the athlete keeps its copy, an athlete who never consented and was never tracked is found through the match team's squad after the job settled, a trialist's withdrawal reaches their trial sessions' blurred copies and open jobs, and each purge is audited with ids and counts only (once; a redelivery removes nothing more).
// Boundary: no network, no real Cloud Run, no real footage (zero bytes, synthetic); the Encore runtime, the test database, the local fake storage and fake Cloud Run clients only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), apps/academorix/docs/src/internal/runbooks/vision-pilot.md

import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import type { TrialVideoConsentChangedV1 } from "../../../../../../academorix/people/src/infra/topics";
import type { ConsentChangedV1 } from "../../../../../../care/safety/src/infra/topics";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { careFiles } from "../../../../../../platform/files/src/infra/buckets";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  setVideoAllowanceForTests,
  type VideoAllowanceHook,
} from "../../match_analysis/services/allowance.service";
import {
  handleWorkerCall,
  sweepJobOutputs,
} from "../../match_analysis/services/batch-runner.service";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { VideoBlurRow } from "../../blur/functions/blur-entities.function";
import {
  BLUR_TTL_MS,
  BLUR_VERSION,
  CURRENT_BLUR_PARAMS_SHA256,
} from "../../blur/functions/blur-rules.function";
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
import { CONSENT_PURGE_ACTION } from "../functions/consent-purge-rules.function";
import { VideoJobRow, VideoMatchRow } from "../../../database/entities/entities";
import { onConsentChanged } from "../../match_analysis/actions/internal.action";
// Registers the kinds' loaders (the blur's among them) as the worker endpoint does.
import "../../kind/functions/kind-loaders.function";
import { getOrm } from "../../../database/orm";
import {
  attestedFor,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../__tests__/test-world";
import { onTrialVideoConsentChanged } from "../../trial_day/actions/trial-day-api.action";
import { TrialVideoSessionRow } from "../../trial_day/functions/trial-entities.function";
import { signWorkerCall } from "../../match_analysis/functions/worker-auth.function";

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
const jobsPrefix = () => `${fromPublicId("tenant", w.tenantId)}/video-jobs/`;
const outputKey = (jobId: string, name: string) =>
  `${jobsPrefix()}${fromPublicId("videoJob", jobId)}/${name}`;

/**
 * Keys in the order the listing returns them (by name). Job ids are UUIDv7s made within the same
 * millisecond, so their name order is not the order they were created in: never assume it.
 */
const sortedKeys = (...keys: string[]) => [...keys].sort();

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
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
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
 * A match played before P3 joined the team (the world's placements start on 1 Sep 2025), whose
 * only job recorded P4 alone (P3 neither in its consent snapshot nor in a roster), with a live
 * blurred copy: P3's withdrawal must leave it.
 */
async function matchNotShowingP3(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const blurJobId = newPublicId("videoJob");
  const blurId = newPublicId("videoBlur");
  await inW(async (em) => {
    const row = await em.findOneOrFail(VideoMatchRow, { id: m.id });
    row.startsAt = new Date("2025-06-01T15:00:00Z");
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

/**
 * A match of our team whose GPU job settled an hour ago (its roster snapshot cleared, its consent
 * snapshot naming P3 alone), with a live blurred copy and a leftover output: nothing on it records
 * P0, who never consented and was never tracked.
 */
async function settledMatchWithoutP0Records(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const jobId = newPublicId("videoJob");
  const blurJobId = newPublicId("videoJob");
  const blurId = newPublicId("videoBlur");
  const hourAgo = new Date(Date.now() - 3_600_000);
  await inW(async (em) => {
    em.create(VideoJobRow, {
      id: jobId,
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
      createdAt: hourAgo,
      startedAt: hourAgo,
      finishedAt: hourAgo,
      externalId: null,
      startedBy: w.coach.userID,
      deadlineAt: null,
      workerSpec: {},
      rosterSnapshot: null,
      outputsClearedAt: null,
      blurId,
      blurVersion: BLUR_VERSION,
      consentRecord: {
        v: 1,
        basis: "roster",
        identified: [w.p[3] ?? ""],
        numbers: [4],
        anonymous: 4,
      },
      consentReadAt: hourAgo,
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
      createdAt: hourAgo,
      finishedAt: hourAgo,
      expiresAt: new Date(Date.now() + BLUR_TTL_MS),
    });
    await em.flush();
  });
  await careFiles.upload(outputKey(blurJobId, "blurred.mp4"), Buffer.alloc(64, 5), {
    contentType: "video/mp4",
  });
  await careFiles.upload(outputKey(jobId, "result.json"), Buffer.from("{}"), {
    contentType: "application/json",
  });
  return { matchId: m.id, jobId, blurJobId };
}

/**
 * A trial session of `slotId` with its face-blurred copy (blur owner vts_, made by a settled Doha
 * blur job) and a running GPU trial analysis that has written part of its output.
 */
async function trialSessionWithCopies(slotId: string) {
  const sessionId = newPublicId("videoTrialSession");
  const blurId = newPublicId("videoBlur");
  const blurJobId = newPublicId("videoJob");
  const analysisJobId = newPublicId("videoJob");
  const { execution } = await gpu.runJob({ env: [], timeoutSeconds: 900 });
  gpu.setState(execution, "running");
  const now = new Date();
  const jobBase = {
    tenantId: w.tenantId,
    matchId: null,
    stage: "frames",
    attempts: 1,
    gpuSeconds: 0,
    credits: 0,
    footageSeconds: 60,
    footageMinutes: 1,
    errorCode: null,
    createdAt: now,
    startedAt: now,
    startedBy: w.coach.userID,
    deadlineAt: null,
    workerSpec: {},
    rosterSnapshot: null,
    outputsClearedAt: null,
    consentRecord: null,
    consentReadAt: null,
  };
  await inW(async (em) => {
    em.create(TrialVideoSessionRow, {
      id: sessionId,
      tenantId: w.tenantId,
      slotId,
      teamId: w.u10.id,
      sportKey: "football",
      startsAt: now,
      status: "analysing",
      videoState: "stored",
      fileId: newPublicId("file"),
      objectKey: null,
      durationS: 60,
      runner: "cloudrun-gpu",
      gpuSeconds: 0,
      credits: 0,
      errorCode: null,
      moments: [],
      uploadedAt: now,
      retentionUntil: new Date(now.getTime() + 30 * 86_400_000),
      createdBy: w.coach.userID,
      createdAt: now,
    });
    em.create(VideoBlurRow, {
      id: blurId,
      tenantId: w.tenantId,
      ownerId: sessionId,
      fileId: newPublicId("file"),
      blurVersion: BLUR_VERSION,
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
      status: "succeeded",
      jobId: blurJobId,
      jobAttempt: 1,
      createdAt: now,
      finishedAt: now,
      expiresAt: new Date(now.getTime() + BLUR_TTL_MS),
    });
    em.create(VideoJobRow, {
      ...jobBase,
      id: blurJobId,
      kind: "blur",
      ownerId: blurId,
      status: "succeeded",
      runner: "cloudrun",
      finishedAt: now,
      externalId: null,
      blurId: null,
      blurVersion: null,
    });
    em.create(VideoJobRow, {
      ...jobBase,
      id: analysisJobId,
      kind: "trial_analysis",
      ownerId: sessionId,
      status: "running",
      runner: "cloudrun-gpu",
      finishedAt: null,
      externalId: execution,
      blurId,
      blurVersion: BLUR_VERSION,
    });
    await em.flush();
  });
  await careFiles.upload(outputKey(blurJobId, "blurred.mp4"), Buffer.alloc(64, 3), {
    contentType: "video/mp4",
  });
  await careFiles.upload(outputKey(analysisJobId, "result.json"), Buffer.from("{}"), {
    contentType: "application/json",
  });
  return { sessionId, blurJobId, analysisJobId, execution };
}

const trialWithdrawal = (candidateId: string, slotId: string): TrialVideoConsentChangedV1 => ({
  version: 1,
  tenantId: w.tenantId,
  candidateId,
  slotId,
  granted: false,
  occurredAt: new Date().toISOString(),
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

/** The audit entries of `action` published while `fn` runs (the bus is not reached), and its answer. */
async function audited<T>(fn: () => Promise<T>, action: string = CONSENT_PURGE_ACTION) {
  const spy = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
  try {
    const out = await fn();
    const purges = spy.mock.calls.map((c) => c[0]).filter((m) => m.action === action);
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
    expect(await listedOf(blurJobId, r.jobId)).toEqual(
      sortedKeys(outputKey(blurJobId, "blurred.mp4"), outputKey(r.jobId, "result.json")),
    );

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

    // A PUT link the cancelled GPU job was handed before the withdrawal is used after it: the job
    // is not recorded cleared yet, so the poll's sweep removes the late upload once the link has
    // expired (20 minutes), never the bucket's 2-day lifecycle.
    expect((await job(r.jobId)).outputsClearedAt).toBeNull();
    await careFiles.upload(outputKey(r.jobId, "result.json"), Buffer.from("{}"), {
      contentType: "application/json",
    });
    expect(await listedOf(r.jobId)).toEqual([outputKey(r.jobId, "result.json")]);
    await sweepJobOutputs(w.tenantId, new Date(Date.now() + 21 * 60_000));
    expect(await listedOf(r.jobId)).toEqual([]);
    expect((await job(r.jobId)).outputsClearedAt).not.toBeNull();
    for (const id of [r.matchId, other.matchId])
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
  });

  it("an athlete who never consented and was never tracked is found through the match team's squad after the job settled", async () => {
    const [fx] = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
    if (!fx) throw new Error("test world: expected a third fixture");
    const s = await settledMatchWithoutP0Records(fx);
    expect(await listedOf(s.blurJobId, s.jobId)).toEqual(
      sortedKeys(outputKey(s.blurJobId, "blurred.mp4"), outputKey(s.jobId, "result.json")),
    );

    // P0 is in U10 Boys' squad (placed since 1 Sep 2025) on the match day; nothing else names them.
    const { out, purges } = await audited(() =>
      onConsentChanged(withdrawal(w.p[0] ?? "", new Date().toISOString())),
    );

    expect(await listedOf(s.blurJobId, s.jobId)).toEqual([]);
    expect(await inW((em) => em.count(VideoBlurRow, { ownerId: s.matchId }))).toBe(0);
    expect(out.purged).toEqual({
      matchIds: [s.matchId],
      jobsCancelled: 0,
      blursRemoved: 1,
      // The blur job's copy and the settled job's leftover output.
      outputsRemoved: 2,
    });
    // Settled an hour ago: its last link has expired, so it is recorded cleared now.
    expect((await job(s.jobId)).outputsClearedAt).not.toBeNull();
    const [entry, ...more] = purges;
    expect(more).toEqual([]);
    expect(entry?.target).toMatchObject({ id: w.p[0], athleteId: w.p[0] });
    for (const leak of ["video-jobs", "blurred", ".mp4", s.matchId, s.blurJobId])
      expect(JSON.stringify(entry)).not.toContain(leak);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: s.matchId }, as());
  });

  it("a trialist's withdrawal removes the blurred copies of their slot's sessions and cancels the open trial jobs, audited with counts", async () => {
    const candidateId = newPublicId("trialCandidate");
    const slotId = newPublicId("trialSlot");
    const t = await trialSessionWithCopies(slotId);
    // Another slot's session: the trialist was never in it, its copy stays.
    const other = await trialSessionWithCopies(newPublicId("trialSlot"));
    expect(await listedOf(t.blurJobId, t.analysisJobId)).toEqual(
      sortedKeys(outputKey(t.blurJobId, "blurred.mp4"), outputKey(t.analysisJobId, "result.json")),
    );

    const { out, purges } = await audited(
      () => onTrialVideoConsentChanged(trialWithdrawal(candidateId, slotId)),
      "video_trial.consent_withdrawn",
    );

    expect(await listedOf(t.blurJobId, t.analysisJobId)).toEqual([]);
    expect(await inW((em) => em.count(VideoBlurRow, { ownerId: t.sessionId }))).toBe(0);
    expect(await listedOf(other.blurJobId, other.analysisJobId)).toEqual(
      sortedKeys(
        outputKey(other.blurJobId, "blurred.mp4"),
        outputKey(other.analysisJobId, "result.json"),
      ),
    );
    expect(await inW((em) => em.count(VideoBlurRow, { ownerId: other.sessionId }))).toBe(1);
    // The running GPU trial analysis was cancelled with its own runtime, its videos given back.
    expect(await job(t.analysisJobId)).toMatchObject({ status: "failed", errorCode: "cancelled" });
    expect(gpu.cancelled).toContain(t.execution);
    expect(gpu.cancelled).not.toContain(other.execution);
    expect(allowance).toContainEqual({ op: "release", refId: t.analysisJobId, extra: "cancelled" });
    expect(out).toEqual({
      assessments: 0,
      tracks: 0,
      sessions: 1,
      jobsCancelled: 1,
      blursRemoved: 1,
      // The blur job's copy and the cancelled analysis' output.
      outputsRemoved: 2,
    });
    // One audit entry: the trialist's id and counts only.
    const [entry, ...more] = purges;
    expect(more).toEqual([]);
    expect(entry?.target).toMatchObject({ type: "video_trial", id: candidateId });
    expect(entry?.changes.map((c) => [c.field, c.after])).toEqual([
      ["assessments", 0],
      ["tracks", 0],
      ["sessions", 1],
      ["jobsCancelled", 1],
      ["blursRemoved", 1],
      ["outputsRemoved", 2],
    ]);
    const text = JSON.stringify(entry);
    for (const leak of ["video-jobs", "blurred", ".mp4", t.sessionId, t.blurJobId, slotId])
      expect(text).not.toContain(leak);

    // A redelivery finds nothing more and writes no second entry.
    const again = await audited(
      () => onTrialVideoConsentChanged(trialWithdrawal(candidateId, slotId)),
      "video_trial.consent_withdrawn",
    );
    expect(again.out).toEqual({
      assessments: 0,
      tracks: 0,
      sessions: 0,
      jobsCancelled: 0,
      blursRemoved: 0,
      outputsRemoved: 0,
    });
    expect(again.purges).toEqual([]);
    // The other session's copy goes with its own purge (nothing of this suite left behind).
    await purgeBlursOf(w.tenantId, other.sessionId);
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
