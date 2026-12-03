// Academorix file contract:
// Purpose: proves the other kinds of video work on the Doha CPU job against a fake Cloud Run client: selection per kind flag, one execution per kind job with ids only, the start answer's kind and spec, outputs limited to what the job's own spec names, footage minutes metered and reserved per kind, refusals and failures reaching the kind's records, and a match's reads untouched by a cut.
// Boundary: no network, no real Cloud Run, no real footage (zero bytes); the Encore runtime and the test database only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  setVideoAllowanceForTests,
  VIDEO_ALLOWANCE_MISSING,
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
import {
  CloudRunJobRunner,
  pollCloudRunTenant,
} from "../modules/cloudrun/services/cloudrun-runner.service";
import { VideoJobRow } from "../database/entities/entities";
import {
  clipRunnerFor,
  CloudRunClipRunner,
} from "../modules/highlights/services/highlight-runner.service";
import { submitCloudRunKindJob } from "../modules/kind/services/kind-jobs.service";
import "../modules/kind/functions/kind-loaders.function";
import { getOrm } from "../database/orm";
import { MAX_OPEN_BATCH_JOBS } from "../modules/match_analysis/services/pipeline.service";
import { runnerFor } from "../modules/match_analysis/services/runner.service";
import {
  CLOUDRUN_NEEDS_ASSESSMENT,
  CLOUDRUN_UNAVAILABLE,
} from "../modules/match_analysis/functions/runner-choice.function";
import {
  CloudRunSkillRunner,
  skillRunnerFor,
} from "../modules/skills_challenges/services/skills-runner.service";
import {
  attestedFor,
  operatorAuth,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

/*
 * ADR 0073 decisions 13 and 14: highlight cuts, skills clips and a trial day's analysis and clips
 * run on the same Doha CPU job as a match, through the same signed protocol, each metered in
 * footage minutes by its kind. Tests run by box-green (Encore runtime); the pure rules are in
 * kind-jobs-rules.test.ts and metering-rules.test.ts.
 */

const SECRET = "test-video-callback-secret-kinds";

let w: VideoWorld;
let fake: FakeCloudRunClient;
let rt: CloudRunRuntime;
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

const coach = () => w.coach as AuthData & { tenantID: string };
const as = () => ({ authData: w.coach });
const job = async (id: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(VideoJobRow, { id: id as never }),
  );
const execution = async (jobId: string) => (await job(jobId)).externalId ?? "";
const runIndex = (jobId: string) =>
  fake.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
const enrolToken = (jobId: string) => fake.envOf(runIndex(jobId)).VIDEO_ENROL_TOKEN ?? "";
const outputKey = (jobId: string, name: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/${name}`;

let nonceN = 0;
const attemptKeys = new Map<string, string>();

/** One signed worker call, as the Python worker makes it. */
async function call(jobId: string, action: string, fields: Record<string, unknown> = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action, ...fields });
  const key = action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32));
  const ts = String(nowS);
  const nonce = `3${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  const r = await handleWorkerCall(body, headers, { secret: SECRET, cloudRun: fake }, nowS);
  if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
  return r;
}

/** A match with its (zero-byte) video stored, analysed by the default fake runner. */
async function storedMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 4096 },
    as(),
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  return { matchId: m.id, matchJobId: done.job?.id ?? "" };
}

const REEL = newPublicId("highlightReel");
const CLIP_A = newPublicId("highlightClip");
const CLIP_B = newPublicId("highlightClip");
/** What a cut's worker gets: clip windows and track ids only (no person, no URL). */
const cutSpec = (matchId: string) => ({
  cut: {
    schemaVersion: 1,
    jobId: REEL,
    objectKey: `${matchId}-key`,
    blur: { mode: "box", padRatio: 0.15, wholePictureWithoutBoxes: true },
    reels: [
      {
        reelId: REEL,
        featuredTrackId: "t1",
        keepTrackIds: ["t1"],
        clips: [
          { clipId: CLIP_A, kind: "goal", startMs: 0, endMs: 6000 },
          { clipId: CLIP_B, kind: "shot", startMs: 9000, endMs: 15000 },
        ],
      },
    ],
  },
  analysis: { analysisFps: 5, pitch: { lengthM: 60, widthM: 40 }, detector: "rf-detr" },
  expectTracks: [{ trackId: "t1", avgXM: 30, avgYM: 20 }],
});

beforeAll(async () => {
  w = await videoWorld("vckd");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  fake = new FakeCloudRunClient();
  rt = {
    client: fake,
    target: FAKE_CLOUD_RUN_TARGET,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  };
  setVideoAllowanceForTests(recording);
});
afterAll(async () => {
  setCloudRunRuntimeForTests(undefined);
  setVideoAllowanceForTests(null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("selection per kind (ADR 0073 decision 13)", () => {
  it("each kind gets its CPU runner only with the signed assessment, a wired job and an allowance", () => {
    expect(clipRunnerFor("cloudrun", { assessmentSigned: true, cloudRun: rt })).toBeInstanceOf(
      CloudRunClipRunner,
    );
    expect(
      clipRunnerFor("cloudrun", { assessmentSigned: true, kind: "trialDay", cloudRun: rt }),
    ).toBeInstanceOf(CloudRunClipRunner);
    expect(skillRunnerFor("cloudrun", { assessmentSigned: true, cloudRun: rt })).toBeInstanceOf(
      CloudRunSkillRunner,
    );
    setCloudRunRuntimeForTests(rt);
    expect(runnerFor("cloudrun", { assessmentSigned: true, kind: "trialDay" })).toBeInstanceOf(
      CloudRunJobRunner,
    );
    expect(() => clipRunnerFor("cloudrun", { cloudRun: rt })).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(() => skillRunnerFor("cloudrun", { cloudRun: rt })).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(() => clipRunnerFor("cloudrun", { assessmentSigned: true, cloudRun: null })).toThrow(
      CLOUDRUN_UNAVAILABLE,
    );
    expect(() => skillRunnerFor("cloudrun", { assessmentSigned: true, cloudRun: null })).toThrow(
      CLOUDRUN_UNAVAILABLE,
    );
    // The fake stays the default for every kind.
    expect(clipRunnerFor("fake").name).toBe("fake");
    expect(skillRunnerFor("fake").name).toBe("fake");
    expect(fake.runs).toHaveLength(0);
  });

  it("fails closed without a registered allowance: nothing reaches Cloud Run", async () => {
    setVideoAllowanceForTests(null);
    try {
      expect(() => clipRunnerFor("cloudrun", { assessmentSigned: true, cloudRun: rt })).toThrow(
        VIDEO_ALLOWANCE_MISSING,
      );
      expect(() => skillRunnerFor("cloudrun", { assessmentSigned: true, cloudRun: rt })).toThrow(
        VIDEO_ALLOWANCE_MISSING,
      );
      await expect(
        submitCloudRunKindJob(
          coach(),
          {
            kind: "skills",
            ownerId: newPublicId("skillAttempt"),
            matchId: null,
            footageS: 30,
            workerSpec: {},
          },
          rt,
        ),
      ).rejects.toThrow(APIError);
    } finally {
      setVideoAllowanceForTests(recording);
    }
    expect(fake.runs).toHaveLength(0);
  });
});

describe("a highlight cut on the CPU job", () => {
  let matchId = "";
  let matchJobId = "";
  let jobId = "";
  // The switches a running cut answers to (kill-switch-rules.ts): the academy's video.analysis
  // and video.highlights, and the global signed assessment, as in any environment that cuts one.
  const setGlobal = (key: string, value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key,
        value,
        reason: "test",
        ...attestedFor(key, value),
      },
      { authData: operatorAuth() },
    );
  beforeAll(async () => {
    await setTenantFlag(w.tenantId, "video.highlights", true);
    await setGlobal("video.privacy.assessmentSigned", true);
  });
  afterAll(async () => {
    await setTenantFlag(w.tenantId, "video.highlights", null);
    await setGlobal("video.privacy.assessmentSigned", null);
  });

  it("is one execution: its row keeps the kind, the match and the first reel; no footage minutes", async () => {
    ({ matchId, matchJobId } = await storedMatch(w.fixtureId));
    jobId = await submitCloudRunKindJob(
      coach(),
      { kind: "highlights", ownerId: REEL, matchId, footageS: 3000, workerSpec: cutSpec(matchId) },
      rt,
    );
    const j = await job(jobId);
    expect(j).toMatchObject({
      kind: "highlights",
      ownerId: REEL,
      matchId,
      runner: "cloudrun",
      status: "queued",
      attempts: 0,
      footageSeconds: 3000,
      // A cut re-reads footage its analysis already metered (kind-jobs-rules.ts).
      footageMinutes: 0,
    });
    expect(j.deadlineAt?.getTime() ?? 0).toBeGreaterThan(Date.now());
    expect(j.externalId).toContain("/locations/me-central1/");
    const env = fake.envOf(runIndex(jobId));
    expect(Object.keys(env).sort()).toEqual([
      "VIDEO_CALLBACK_URL",
      "VIDEO_ENROL_TOKEN",
      "VIDEO_JOB_ID",
      "VIDEO_TENANT_ID",
    ]);
    // The spec (clip windows, track ids) reaches the worker only in the signed start answer.
    expect(JSON.stringify(fake.runs)).not.toContain("keepTrackIds");
    expect(allowance.find((x) => x.refId === jobId)).toBeUndefined();
  });

  it("leaves the match's own reads alone: its latest run is still the analysis", async () => {
    const view = await video_analysis.videoMatch({ id: matchId }, as());
    expect(view.job?.id).toBe(matchJobId);
    expect(view.job?.id).not.toBe(jobId);
  });

  it("start answers the kind, the stored spec and the match video's read URLs", async () => {
    fake.setState(await execution(jobId), "running");
    const r = await call(jobId, "start");
    expect(r.status).toBe(200);
    expect(r.body.kind).toBe("highlights");
    expect(r.body.spec).toEqual(cutSpec(matchId));
    expect((r.body.input as unknown[]).length).toBeGreaterThan(0);
  });

  it("outputs: the result and the spec's own clips and reel; anything else is refused whole", async () => {
    const ok = await call(jobId, "outputs", {
      outputs: [
        { name: "result.json" },
        { name: `${CLIP_A}.mp4` },
        { name: `${CLIP_B}.mp4` },
        { name: `${REEL}.mp4` },
      ],
    });
    expect(ok.status).toBe(200);
    expect((ok.body.urls as unknown[]).length).toBe(4);
    const other = newPublicId("highlightClip");
    expect(await call(jobId, "outputs", { outputs: [{ name: `${other}.mp4` }] })).toEqual({
      status: 400,
      body: { error: "unknown output name" },
    });
    expect(await call(jobId, "outputs", { outputs: [{ name: "boxes.json" }] })).toEqual({
      status: 400,
      body: { error: "unknown output name" },
    });
  });

  it("a refused result fails the job and its outputs go", async () => {
    await careFiles.upload(outputKey(jobId, "result.json"), Buffer.from(JSON.stringify({})), {
      contentType: "application/json",
    });
    await careFiles.upload(outputKey(jobId, `${CLIP_A}.mp4`), Buffer.alloc(16), {
      contentType: "video/mp4",
    });
    const r = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 60 });
    expect(r).toEqual({ status: 422, body: { error: "result refused" } });
    expect(await job(jobId)).toMatchObject({ status: "failed", errorCode: "invalid_result" });
    expect(await careFiles.exists(outputKey(jobId, `${CLIP_A}.mp4`))).toBe(false);
  });
});

describe("metering per kind and the shared cap", () => {
  const jobs: string[] = [];

  it("a trial day's analysis reserves its footage; a skills clip reserves none", async () => {
    const trial = await submitCloudRunKindJob(
      coach(),
      {
        kind: "trial_analysis",
        ownerId: newPublicId("videoTrialSession"),
        matchId: null,
        footageS: 1500,
        workerSpec: { analysisFps: 5, pitch: { lengthM: 60, widthM: 40 }, detector: "rf-detr" },
      },
      rt,
    );
    const skills = await submitCloudRunKindJob(
      coach(),
      {
        kind: "skills",
        ownerId: newPublicId("skillAttempt"),
        matchId: null,
        footageS: 30,
        workerSpec: { source: "rtmpose", challenge: { counter: "juggles", windowS: 30 } },
      },
      rt,
    );
    jobs.push(trial, skills);
    expect(await job(trial)).toMatchObject({
      kind: "trial_analysis",
      matchId: null,
      footageSeconds: 1500,
      footageMinutes: 25,
    });
    expect(allowance).toContainEqual({ op: "reserve", refId: trial, extra: 25 });
    expect(await job(skills)).toMatchObject({ kind: "skills", footageMinutes: 0 });
    expect(allowance.find((x) => x.refId === skills)).toBeUndefined();
  });

  it("every kind shares the academy's open remote jobs cap", async () => {
    expect(MAX_OPEN_BATCH_JOBS).toBe(2);
    const before = fake.runs.length;
    await expect(
      submitCloudRunKindJob(
        coach(),
        {
          kind: "skills",
          ownerId: newPublicId("skillAttempt"),
          matchId: null,
          footageS: 20,
          workerSpec: {},
        },
        rt,
      ),
    ).rejects.toThrow(/analyses waiting/);
    expect(fake.runs.length).toBe(before);
  });

  it("the poll fails a kind job whose execution failed, and gives its minutes back", async () => {
    const [trial, skills] = jobs as [string, string];
    fake.setState(await execution(trial), "failed", 0, "NON_ZERO_EXIT_CODE");
    fake.setState(await execution(skills), "cancelled", 0, "CANCELLED");
    expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ failed: 2, loaded: 0 });
    expect(await job(trial)).toMatchObject({ status: "failed", errorCode: "worker_failed" });
    expect(await job(skills)).toMatchObject({ status: "failed", errorCode: "cancelled" });
    expect(allowance).toContainEqual({ op: "release", refId: trial, extra: "failed" });
  });

  it("a run error leaves the kind job failed runner_failed and its minutes given back", async () => {
    fake.failRun = true;
    try {
      await expect(
        submitCloudRunKindJob(
          coach(),
          {
            kind: "trial_analysis",
            ownerId: newPublicId("videoTrialSession"),
            matchId: null,
            footageS: 600,
            workerSpec: {},
          },
          rt,
        ),
      ).rejects.toThrow();
    } finally {
      fake.failRun = false;
    }
    const failed = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoJobRow, { kind: "trial_analysis", errorCode: "runner_failed" }),
    );
    expect(failed).toHaveLength(1);
    expect(failed[0]?.footageMinutes).toBe(10);
    expect(allowance).toContainEqual({ op: "release", refId: failed[0]?.id, extra: "failed" });
  });

  it("a match the fake analysed records its footage seconds but no metered minutes", async () => {
    const [fx] = w.fixtureIds.filter((id) => id !== w.fixtureId);
    const r = await storedMatch(fx ?? w.fixture2Id);
    const j = await job(r.matchJobId);
    expect(j).toMatchObject({ kind: "match", runner: "fake", footageMinutes: 0 });
    expect(j.footageSeconds).toBeGreaterThan(0);
  });
});
