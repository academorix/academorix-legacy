// Academorix file contract:
// Purpose: proves the superseded AWS Batch runner (ADR 0045) is refused by the Doha blur rule (owner ruling 28 Nov 2026): selection refuses "batch" with its code whatever is wired, AWS credentials and configuration in the environment included (fake values), a match is never submitted to Batch, a batch row from before the ruling is refused at its signed start with no read link of the original, and such a row still settles through the poll and the match's deletion.
// Boundary: no network, no AWS, no real footage (zero bytes); the Encore runtime, the test database and a fake Batch client only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B)

import { newPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  setVideoAllowanceForTests,
  type VideoAllowanceHook,
} from "../modules/match_analysis/services/allowance.service";
import { FakeBatchClient } from "../modules/match_analysis/functions/batch-client.function";
import {
  batchTargetFor,
  setBatchRuntimeForTests,
  type BatchRuntime,
} from "../modules/match_analysis/services/batch-config.service";
import {
  handleWorkerCall,
  pollTenant,
} from "../modules/match_analysis/services/batch-runner.service";
import { BLUR_UNAVAILABLE } from "../modules/blur/functions/blur-rules.function";
import { VideoJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { runnerFor } from "../modules/match_analysis/services/runner.service";
import { BATCH_REFUSED } from "../modules/match_analysis/functions/runner-choice.function";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import {
  deriveEnrolKey,
  signWorkerCall,
} from "../modules/match_analysis/functions/worker-auth.function";

/*
 * The shared worker protocol (signatures, start once per attempt, outputs, complete, the poll, the
 * sweep, the open-job cap, the allowance) is proven on the Doha CPU job in worker-protocol.test.ts
 * and cloudrun.test.ts. Here: the AWS Batch seam can no longer run anything.
 */

const SECRET = "test-video-callback-secret";
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};

let w: VideoWorld;
let fake: FakeBatchClient;
let rt: BatchRuntime;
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
const setRunner = (value: string | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: "video.analysis.runner",
      value,
      reason: "test",
    },
    { authData: w.operator },
  );
const job = async (id: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(VideoJobRow, { id }),
  );

/** A match whose video is stored, not yet marked uploaded (no job started). */
async function storedMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 1024 },
    as(),
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  return m.id;
}

/**
 * A match whose video is stored the real way: uploaded, then marked uploaded (`videoState`
 * "stored"), with the runner flag at its default, so the fake run settles at once and no Batch
 * job is made. Only a stored video has anything for a start to refuse the original of.
 */
async function uploadedMatch(fixtureId: string) {
  const id = await storedMatch(fixtureId);
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as());
  expect(done.videoState).toBe("stored");
  expect(done.job).toMatchObject({ runner: "fake" });
  expect(fake.submitted).toHaveLength(0);
  return id;
}

/**
 * A batch job row as one made before the ruling would be: queued on its match, submitted to (fake)
 * Batch, with a deadline and its spec. Nothing today can create one.
 */
async function legacyBatchRow(matchId: string): Promise<{ jobId: string; ext: string }> {
  const jobId = newPublicId("videoJob");
  const { jobId: ext } = await fake.submitJob({
    jobName: "vjb-legacy",
    jobQueue: rt.target.jobQueue,
    jobDefinition: rt.target.jobDefinition,
    attemptDurationSeconds: 900,
    environment: [{ name: "VIDEO_JOB_ID", value: jobId }],
    tags: {},
  });
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(VideoJobRow, {
      id: jobId,
      tenantId: w.tenantId,
      matchId,
      kind: "match",
      ownerId: matchId,
      stage: "frames",
      status: "queued",
      attempts: 0,
      runner: "batch",
      gpuSeconds: 0,
      credits: 0,
      footageSeconds: 60,
      footageMinutes: 1,
      errorCode: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
      externalId: ext,
      startedBy: w.coach.userID,
      deadlineAt: new Date(Date.now() + 3600_000),
      workerSpec: { jobId, analysisFps: 5 },
      rosterSnapshot: null,
      outputsClearedAt: null,
      blurId: null,
      blurVersion: null,
    });
    await em.flush();
  });
  return { jobId, ext };
}

let nonceN = 0;
/** The worker's signed start, as the Python worker makes it (with the job's enrol token). */
async function start(jobId: string) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action: "start" });
  const ts = String(nowS);
  const nonce = `a${(++nonceN).toString(16).padStart(31, "0")}`;
  const key = deriveEnrolKey(SECRET, w.tenantId, jobId);
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  return handleWorkerCall(body, headers, { secret: SECRET, client: fake }, nowS);
}

/** Our fixtures other than the first (a match per fixture). */
const spareFixtures = (): [string, string, string] => {
  const spare = w.fixtureIds.filter((id) => id !== w.fixtureId);
  const [a, b, c] = spare;
  if (!a || !b || !c) throw new Error("test world: expected three more fixtures");
  return [a, b, c];
};

beforeAll(async () => {
  w = await videoWorld("vbat");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  fake = new FakeBatchClient();
  const target = batchTargetFor("staging");
  if (!target) throw new Error("test: expected the staging batch target");
  rt = {
    client: fake,
    target,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  };
  // Everything "batch" once needed is wired: the refusal must not depend on any of it missing.
  setBatchRuntimeForTests(rt);
  setVideoAllowanceForTests(recording);
});
afterAll(async () => {
  setBatchRuntimeForTests(undefined);
  setVideoAllowanceForTests(null);
  await setRunner(null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("runner flag left at fake (the default)", () => {
  it("never touches Batch", async () => {
    const id = await storedMatch(w.fixtureId);
    const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as());
    expect(done.job).toMatchObject({ runner: "fake", status: "succeeded" });
    expect(fake.submitted).toHaveLength(0);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
  });
});

describe("the batch runner is refused (the Doha blur rule)", () => {
  it("selection refuses batch with its code, with the runtime, the allowance and every switch wired", () => {
    let thrown: unknown = null;
    try {
      runnerFor("batch", { assessmentSigned: true, gpuTransferAssessed: true, usFallback: true });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(APIError);
    expect(thrown instanceof APIError ? thrown.code : "").toBe("failed_precondition");
    expect(thrown instanceof APIError ? thrown.message : "").toBe(BATCH_REFUSED);
    expect(JSON.stringify(thrown instanceof APIError ? thrown.details : null)).toContain(
      "video_batch_runner_refused",
    );
    expect(fake.submitted).toHaveLength(0);
  });

  it("AWS credentials and configuration present (fake values) change nothing: still refused with its code", async () => {
    // Every variable an AWS SDK or our own credential chain reads (batch-client.ts
    // `runtimeCredentials`), set to obviously fake values for this test only; restored after.
    const fakeAws: Record<string, string> = {
      AWS_ACCESS_KEY_ID: "fake-access-key-id-for-test",
      AWS_SECRET_ACCESS_KEY: "fake-secret-access-key-for-test",
      AWS_SESSION_TOKEN: "fake-session-token-for-test",
      AWS_REGION: "me-central-1",
      AWS_DEFAULT_REGION: "me-central-1",
      AWS_PROFILE: "fake-profile-for-test",
      AWS_CONFIG_FILE: "/nonexistent/test-fake-aws-config",
      AWS_SHARED_CREDENTIALS_FILE: "/nonexistent/test-fake-aws-credentials",
      AWS_CONTAINER_CREDENTIALS_FULL_URI: "http://127.0.0.1:1/test-fake-credentials",
      AWS_CONTAINER_AUTHORIZATION_TOKEN: "fake-container-token-for-test",
      AWS_ROLE_ARN: "arn:aws:iam::000000000000:role/test-fake-role",
      AWS_WEB_IDENTITY_TOKEN_FILE: "/nonexistent/test-fake-web-identity-token",
    };
    const before = new Map(Object.keys(fakeAws).map((k) => [k, process.env[k]]));
    Object.assign(process.env, fakeAws);
    await setRunner("batch");
    try {
      let thrown: unknown = null;
      try {
        runnerFor("batch", { assessmentSigned: true, gpuTransferAssessed: true, usFallback: true });
      } catch (e) {
        thrown = e;
      }
      expect(thrown instanceof APIError ? thrown.code : "").toBe("failed_precondition");
      expect(JSON.stringify(thrown instanceof APIError ? thrown.details : null)).toContain(
        "video_batch_runner_refused",
      );
      // The upload's start too: refused before anything is reserved, created or submitted.
      const [fx] = spareFixtures();
      const id = await storedMatch(fx);
      const mark = allowance.length;
      expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as()))).toBe(
        "failed_precondition",
      );
      expect(fake.submitted).toHaveLength(0);
      expect(allowance.length).toBe(mark);
      expect((await video_analysis.videoMatch({ id }, as())).job).toBeNull();
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
    } finally {
      await setRunner(null);
      for (const [k, v] of before)
        if (v === undefined) Reflect.deleteProperty(process.env, k);
        else process.env[k] = v;
    }
  });

  it("the flag set to batch: the upload's start is refused before anything is reserved, created or submitted", async () => {
    await setRunner("batch");
    try {
      const [fx] = spareFixtures();
      const id = await storedMatch(fx);
      const mark = allowance.length;
      expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as()))).toBe(
        "failed_precondition",
      );
      expect(fake.submitted).toHaveLength(0);
      expect(allowance.length).toBe(mark);
      expect((await video_analysis.videoMatch({ id }, as())).job).toBeNull();
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
    } finally {
      await setRunner(null);
    }
  });

  it("a batch row from before the ruling: its signed start gets no read link of the original, and the job fails", async () => {
    const [, fx] = spareFixtures();
    // Stored for real: the refusal under test is the Doha blur rule (no usable blur, so no read
    // link of the original), not a video that was never stored.
    const matchId = await uploadedMatch(fx);
    const { jobId, ext } = await legacyBatchRow(matchId);
    fake.setStatus(ext, "RUNNING");
    const r = await start(jobId);
    expect(r).toEqual({ status: 409, body: { error: "blur unavailable" } });
    expect(r.body).not.toHaveProperty("input");
    expect(await job(jobId)).toMatchObject({ status: "failed", errorCode: BLUR_UNAVAILABLE });
    expect(allowance).toContainEqual({ op: "release", refId: jobId, extra: "failed" });
    // A second try changes nothing: the job is settled.
    expect((await start(jobId)).status).toBe(409);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("the poll still ends a batch row from before: past its deadline it is terminated and timed out", async () => {
    const [, , fx] = spareFixtures();
    const matchId = await storedMatch(fx);
    const { jobId, ext } = await legacyBatchRow(matchId);
    expect(await pollTenant(w.tenantId, rt)).toMatchObject({ checked: 1, timedOut: 0 });
    const later = new Date(Date.now() + 2 * 3600_000);
    expect(await pollTenant(w.tenantId, rt, later)).toMatchObject({ timedOut: 1 });
    expect(fake.terminated).toContainEqual({ jobId: ext, reason: "Academorix: deadline passed" });
    expect(await job(jobId)).toMatchObject({ status: "failed", errorCode: "timeout" });
    expect(allowance).toContainEqual({ op: "release", refId: jobId, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("deleting the match stops a batch row from before and gives its videos back", async () => {
    const [fx] = spareFixtures();
    const matchId = await storedMatch(fx);
    const { jobId, ext } = await legacyBatchRow(matchId);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
    expect(fake.terminated).toContainEqual({ jobId: ext, reason: "Academorix: analysis deleted" });
    expect(allowance).toContainEqual({ op: "release", refId: jobId, extra: "cancelled" });
  });
});
