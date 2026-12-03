// Academorix file contract:
// Purpose: proves the Vision pilot (ACA-2506) on the fake providers: video analysis and the Doha CPU runner switched on for ONE academy through the tenant override path, the whole CPU-only path in Doha (upload, the Doha CPU job reading the original, outputs, result, coach review and approval) with no GPU, no blur and no transfer assessment, another academy refused and left on the global defaults, and a tenant override never turning the GPU on while the global GPU switch is off.
// Boundary: synthetic zero bytes only (no person, no frame, no real footage); the Encore runtime, the test database, the local fake storage and a fake Cloud Run client; no network, no provider.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/runbooks/vision-pilot.md, apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { fromPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { runnerChoice } from "../modules/match_analysis/services/access.service";
import {
  setVideoAllowanceForTests,
  type VideoAllowanceHook,
} from "../modules/match_analysis/services/allowance.service";
import { handleWorkerCall } from "../modules/match_analysis/services/batch-runner.service";
import { VideoBlurRow } from "../modules/blur/functions/blur-entities.function";
import {
  FAKE_CLOUD_RUN_TARGET,
  FAKE_GPU_EU_TARGET,
  FakeCloudRunClient,
} from "../modules/cloudrun/functions/cloudrun-client.function";
import {
  cloudRunExecutions,
  setCloudRunRuntimeForTests,
  setGpuRuntimesForTests,
  type CloudRunRuntime,
} from "../modules/cloudrun/services/cloudrun-config.service";
import { VideoJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  cloudRunRefusal,
  GPU_NEEDS_TRANSFER_ASSESSMENT,
  RUNNER_FLAGS,
  VIDEO_RUNNER_KINDS,
} from "../modules/match_analysis/functions/runner-choice.function";
import { attestedFor, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

/*
 * The pilot academy (A) gets two tenant overrides, exactly as apps/academorix/docs/src/internal/runbooks/vision-pilot.md sets
 * them: `video.analysis` = true and `video.analysis.runner` = "cloudrun". The one global switch the
 * Doha CPU path needs is `video.privacy.assessmentSigned`; `video.privacy.gpuTransferAssessed` is
 * never set here. Academy B has no override at all.
 */

const SECRET = "test-video-callback-secret-pilot";
const CALLBACK = "https://api.example.test/video/worker/callback";

let a: VideoWorld;
let b: VideoWorld;
let cpu: FakeCloudRunClient;
let gpu: FakeCloudRunClient;
let cpuRt: CloudRunRuntime;
let gpuRt: CloudRunRuntime;
const accept: VideoAllowanceHook = {
  reserve: (_a: AuthData, refId: string) => Promise.resolve({ metered: true, refId }),
  settle: (_a, refId) => Promise.resolve({ metered: true, refId }),
  release: (_a, refId) => Promise.resolve({ metered: true, refId }),
};

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};
const message = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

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
    { authData: a.operator },
  );
/** The pilot's switch: one academy's tenant override (the runbook's exact keys). */
const setAcademy = (w: VideoWorld, key: string, value: string | boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "pilot" },
    { authData: w.operator },
  );

const inA = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: a.tenantId }, fn);
const job = (id: string) => inA((em) => em.findOneOrFail(VideoJobRow, { id }));
const resultKey = (jobId: string) =>
  `${fromPublicId("tenant", a.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/result.json`;

/** A coach's match with its synthetic video stored (not yet marked uploaded). */
async function storedMatch(w: VideoWorld, fixtureId: string): Promise<string> {
  const as = { authData: w.coach };
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as);
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "synthetic.mp4", mime: "video/mp4", sizeBytes: 4096 },
    as,
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  return m.id;
}

let nonceN = 0;
const attemptKeys = new Map<string, string>();
const enrolToken = (jobId: string) => {
  const i = cpu.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
  return cpu.envOf(i).VIDEO_ENROL_TOKEN ?? "";
};
/** One signed worker call for academy A's job, as the Python worker makes it. */
async function call(jobId: string, action: string, fields: Record<string, unknown> = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: a.tenantId, jobId, action, ...fields });
  const key = action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32));
  const ts = String(nowS);
  const nonce = `1${(++nonceN).toString(16).padStart(31, "0")}`;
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

beforeAll(async () => {
  a = await videoWorld("vpla");
  b = await videoWorld("vplb");
  cpu = new FakeCloudRunClient(FAKE_CLOUD_RUN_TARGET);
  gpu = new FakeCloudRunClient(FAKE_GPU_EU_TARGET);
  cpuRt = { client: cpu, target: FAKE_CLOUD_RUN_TARGET, secret: SECRET, callbackUrl: CALLBACK };
  gpuRt = { client: gpu, target: FAKE_GPU_EU_TARGET, secret: SECRET, callbackUrl: CALLBACK };
  setCloudRunRuntimeForTests(cpuRt);
  // A GPU job is even wired: the pilot's path must never reach it.
  setGpuRuntimesForTests({ eu: gpuRt, us: null });
  setVideoAllowanceForTests(accept);
  // The one global switch the Doha CPU path needs; the GPU transfer switch is never set.
  await setGlobal("video.privacy.assessmentSigned", true);
  // The pilot: one academy only.
  await setAcademy(a, "video.analysis", true);
  await setAcademy(a, "video.analysis.runner", "cloudrun");
});
afterAll(async () => {
  setCloudRunRuntimeForTests(undefined);
  setGpuRuntimesForTests(undefined);
  setVideoAllowanceForTests(null);
  await setAcademy(a, "video.analysis.runner", null);
  await setAcademy(a, "video.analysis", null);
  await setGlobal("video.privacy.assessmentSigned", null);
});

describe("the pilot switch is one academy's override; the global defaults stay", () => {
  it("the pilot academy reads cloudrun; another academy still reads the global fake", async () => {
    const pilot = await runnerChoice({ ...a.coach, tenantID: a.tenantId }, "match");
    expect(pilot).toMatchObject({ value: "cloudrun", assessmentSigned: true });
    // The CPU choice never even reads the GPU switches.
    expect(pilot.gpuTransferAssessed).toBeUndefined();
    expect((await runnerChoice({ ...b.coach, tenantID: b.tenantId }, "match")).value).toBe("fake");
  });

  it("another academy can't start a job: video analysis does not exist for it", async () => {
    const before = cpu.runs.length;
    expect(
      await code(
        video_analysis.createVideoMatch(
          { idempotencyKey: idem(), fixtureId: b.fixtureId },
          { authData: b.coach },
        ),
      ),
    ).toBe("not_found");
    expect(cpu.runs.length).toBe(before);
  });
});

describe("the CPU-only Doha path, end to end, with no GPU at all", () => {
  let matchId = "";
  let jobId = "";

  it("upload: one execution on the Doha CPU job, no blur, nothing held", async () => {
    matchId = await storedMatch(a, a.fixtureId);
    const done = await video_analysis.matchUploaded(
      { idempotencyKey: idem(), id: matchId },
      { authData: a.coach },
    );
    expect(done.job).toMatchObject({ runner: "cloudrun", status: "queued" });
    jobId = done.job?.id ?? "";
    expect(cpu.runs).toHaveLength(1);
    expect(gpu.runs).toHaveLength(0);
    const j = await job(jobId);
    expect(j.externalId).toContain("/locations/me-central1/");
    expect(j).toMatchObject({ blurId: null, blurVersion: null });
    expect(await inA((em) => em.count(VideoBlurRow, {}))).toBe(0);
  });

  it("start: the Doha CPU job reads the original inside Doha (no blur needed: nothing leaves)", async () => {
    cpu.setState((await job(jobId)).externalId ?? "", "running");
    const s = await call(jobId, "start");
    expect(s.status).toBe(200);
    expect(s.body.kind).toBe("match");
    const input = Array.isArray(s.body.input) ? s.body.input : [];
    const sizes = input.map((p: unknown) =>
      typeof p === "object" && p !== null && "sizeBytes" in p && typeof p.sizeBytes === "number"
        ? p.sizeBytes
        : 0,
    );
    // The whole stored original, in its parts; never a blurred copy.
    expect(sizes.reduce((n: number, x: number) => n + x, 0)).toBe(4096);
    expect(decodeURIComponent(JSON.stringify(input))).not.toContain("blurred.mp4");
    expect(s.body.spec).toMatchObject({ jobId, analysisFps: 5 });
  });

  it("outputs and complete: the result is loaded and the match waits for the coach", async () => {
    const out = await call(jobId, "outputs", { outputs: [{ name: "result.json" }] });
    expect(out.status).toBe(200);
    const result = { ...JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)), runner: "cloudrun" };
    await careFiles.upload(resultKey(jobId), Buffer.from(JSON.stringify(result)), {
      contentType: "application/json",
    });
    const done = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 600 });
    expect(done).toEqual({ status: 200, body: { ok: true, status: "succeeded" } });
    const m = await video_analysis.videoMatch({ id: matchId }, { authData: a.coach });
    expect(m.status).toBe("review");
    // A real engine's result, processed in Doha: not a sample, nothing abroad to disclose.
    expect(m.sample).toBe(false);
    expect(m.processedIn).toBeNull();
  });

  it("coach review: nothing reaches a family before the coach confirms and approves", async () => {
    // Before approval the consented child's guardian sees nothing.
    const early = await video_analysis.videoSummary({ fixtureId: a.fixtureId }, { authData: a.g3 });
    expect(early.matches).toEqual([]);
    const ids = await video_analysis.matchIdentities({ id: matchId }, { authData: a.coach });
    expect(ids.identities.length).toBe(VIDEO_FAKE_RESULT_V1.tracks.length);
    const linked = await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: "t2", athleteId: a.p[3] ?? "" },
      { authData: a.coach },
    );
    expect(linked).toMatchObject({ athleteId: a.p[3], confirmed: true });
    const approved = await video_analysis.approveMatch(
      { idempotencyKey: idem(), id: matchId },
      { authData: a.coach },
    );
    expect(approved.status).toBe("approved");
    expect(gpu.runs).toHaveLength(0);
    expect(await inA((em) => em.count(VideoBlurRow, {}))).toBe(0);
  });
});

describe("a tenant override never turns the GPU on while the global GPU switch is off", () => {
  it("the pilot academy overridden to cloudrun-gpu is refused before anything is created", async () => {
    await setAcademy(a, "video.analysis.runner", "cloudrun-gpu");
    try {
      const id = await storedMatch(a, a.fixture2Id);
      const before = { cpu: cpu.runs.length, gpu: gpu.runs.length };
      const p = video_analysis.matchUploaded({ idempotencyKey: idem(), id }, { authData: a.coach });
      expect(await message(p)).toContain(GPU_NEEDS_TRANSFER_ASSESSMENT);
      expect({ cpu: cpu.runs.length, gpu: gpu.runs.length }).toEqual(before);
      expect((await video_analysis.videoMatch({ id }, { authData: a.coach })).job).toBeNull();
      // No blur was started either: nothing was asked of the GPU path at all.
      expect(await inA((em) => em.count(VideoBlurRow, {}))).toBe(0);
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, { authData: a.coach });
    } finally {
      await setAcademy(a, "video.analysis.runner", "cloudrun");
    }
  });
});

describe("no academy flag can turn the GPU on while the global GPU switches are off (ACA-2506)", () => {
  it("the GPU switches themselves can't be overridden for one academy", async () => {
    for (const key of ["video.privacy.gpuTransferAssessed", "video.gpu.usFallback"])
      expect(await code(setAcademy(a, key, true)), key).toBe("failed_precondition");
    const choice = await runnerChoice({ ...a.coach, tenantID: a.tenantId }, "match");
    expect(choice.gpuTransferAssessed).toBeUndefined();
  });

  it("every kind's runner overridden to cloudrun-gpu for the academy is still refused on the server", async () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      const key = RUNNER_FLAGS[kind];
      await setAcademy(a, key, "cloudrun-gpu");
      try {
        const choice = await runnerChoice({ ...a.coach, tenantID: a.tenantId }, kind);
        expect(choice, kind).toMatchObject({
          value: "cloudrun-gpu",
          assessmentSigned: true,
          gpuTransferAssessed: false,
        });
        // A GPU job wired, the assessment signed: refused all the same.
        expect(cloudRunRefusal(choice, true), kind).toContain(GPU_NEEDS_TRANSFER_ASSESSMENT);
      } finally {
        await setAcademy(a, key, kind === "match" ? "cloudrun" : null);
      }
    }
    expect(gpu.runs).toHaveLength(0);
  });
});
