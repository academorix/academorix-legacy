// Academorix file contract:
// Purpose: proves the "cloudrun" runner end to end against a fake Cloud Run client: refused until the assessment is signed and a job is wired, then one execution per analysis with ids only, the signed start once per task attempt while Cloud Run runs it, the result loaded like the fake's, the poll's failure mapping and timeout, and cancellation on delete.
// Boundary: no network, no real Cloud Run, no real footage (zero bytes); the Encore runtime and the test database only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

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
import {
  setVideoAllowanceForTests,
  type VideoAllowanceHook,
} from "../modules/match_analysis/services/allowance.service";
import { WORKER_URL_TTL_S } from "../modules/match_analysis/functions/batch-plan.function";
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
import { getOrm } from "../database/orm";
import { runnerFor } from "../modules/match_analysis/services/runner.service";
import {
  CLOUDRUN_NEEDS_ASSESSMENT,
  CLOUDRUN_UNAVAILABLE,
} from "../modules/match_analysis/functions/runner-choice.function";
import { attestedFor, setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

/*
 * The Doha CPU job (ADR 0073) through the same signed worker protocol as the GPU job. Tests run by
 * box-green (Encore runtime); the pure Cloud Run client is in cloudrun-client.test.ts.
 */

const SECRET = "test-video-callback-secret-cloudrun";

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
const job = async (id: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(VideoJobRow, { id: id as never }),
  );

async function uploadedMatch(fixtureId: string) {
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
  return { matchId: m.id, jobId: done.job?.id ?? "", view: done };
}

let nonceN = 0;
const attemptKeys = new Map<string, string>();
const runIndex = (jobId: string) =>
  fake.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
const enrolToken = (jobId: string) => fake.envOf(runIndex(jobId)).VIDEO_ENROL_TOKEN ?? "";
const execution = async (jobId: string) => (await job(jobId)).externalId ?? "";

/** One signed worker call, as the Python worker makes it. */
function call(
  jobId: string,
  action: string,
  fields: Record<string, unknown> = {},
  opts: { key?: string } = {},
) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action, ...fields });
  const key =
    opts.key ??
    (action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32)));
  const ts = String(nowS);
  const nonce = `c${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  return {
    run: async () => {
      const r = await handleWorkerCall(body, headers, { secret: SECRET, cloudRun: fake }, nowS);
      if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
      return r;
    },
  };
}

const spareFixtures = () => {
  const spare = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
  const [a, b, c] = spare;
  if (!a || !b || !c) throw new Error("test world: expected three more fixtures");
  return [a, b, c] as const;
};

const resultKey = (jobId: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/result.json`;

beforeAll(async () => {
  w = await videoWorld("vcrn");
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
  await setGlobal("video.analysis.runner", null);
  await setGlobal("video.privacy.assessmentSigned", null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("selection", () => {
  it("cloudrun needs the signed assessment AND a wired job; a match and a trial day run on it", () => {
    setCloudRunRuntimeForTests(null);
    expect(() => runnerFor("cloudrun")).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(() => runnerFor("cloudrun", { assessmentSigned: true })).toThrow(CLOUDRUN_UNAVAILABLE);
    setCloudRunRuntimeForTests(rt);
    expect(() => runnerFor("cloudrun")).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(runnerFor("cloudrun", { assessmentSigned: true })).toBeInstanceOf(CloudRunJobRunner);
    // A trial day's analysis runs on the job too (G-9, a kind job: cloudrun-kinds.test.ts).
    expect(runnerFor("cloudrun", { assessmentSigned: true, kind: "trialDay" })).toBeInstanceOf(
      CloudRunJobRunner,
    );
    expect(fake.runs).toHaveLength(0);
  });

  it("fails closed without a registered allowance: nothing reaches Cloud Run", () => {
    setVideoAllowanceForTests(null);
    try {
      expect(() => runnerFor("cloudrun", { assessmentSigned: true })).toThrow(APIError);
    } finally {
      setVideoAllowanceForTests(recording);
    }
    expect(fake.runs).toHaveLength(0);
  });
});

describe("cloudrun runner", () => {
  let matchId = "";
  let jobId = "";

  it("runs one execution: queued, a deadline, only ids, the callback and an enrol token", async () => {
    setCloudRunRuntimeForTests(rt);
    await setGlobal("video.analysis.runner", "cloudrun");
    await setGlobal("video.privacy.assessmentSigned", true);
    const r = await uploadedMatch(w.fixtureId);
    matchId = r.matchId;
    jobId = r.jobId;
    expect(r.view.status).toBe("processing");
    expect(r.view.job).toMatchObject({ runner: "cloudrun", status: "queued", attempts: 0 });
    expect(fake.runs).toHaveLength(1);
    expect(fake.runs[0]?.timeoutSeconds).toBe(21_600);
    const env = fake.envOf(0);
    expect(Object.keys(env).sort()).toEqual([
      "VIDEO_CALLBACK_URL",
      "VIDEO_ENROL_TOKEN",
      "VIDEO_JOB_ID",
      "VIDEO_TENANT_ID",
    ]);
    expect(env.VIDEO_JOB_ID).toBe(jobId);
    expect(env.VIDEO_ENROL_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(fake.runs[0])).not.toContain(SECRET);
    const j = await job(jobId);
    expect(j.externalId).toContain("/locations/me-central1/jobs/academorix-video-worker-test/");
    expect(j.deadlineAt?.getTime() ?? 0).toBeGreaterThan(Date.now());
    expect(j.workerSpec).toMatchObject({ jobId, analysisFps: 5 });
    expect(j.workerSpec).not.toHaveProperty("tenantId");
    expect(allowance).toContainEqual({ op: "reserve", refId: jobId, extra: 120 });
  });

  it("start: a pending execution answers retry later; once running, accepted once per attempt", async () => {
    expect(await call(jobId, "start").run()).toEqual({ status: 503, body: { error: "not ready" } });
    expect(await job(jobId)).toMatchObject({ status: "queued", attempts: 0 });
    fake.setState(await execution(jobId), "running");
    const r = await call(jobId, "start").run();
    expect(r.status).toBe(200);
    expect(r.body.key).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.key).not.toBe(enrolToken(jobId));
    expect(await job(jobId)).toMatchObject({ status: "running", attempts: 1 });
    // A copied enrol token (it is in the execution's overrides) can't start the attempt again.
    expect(await call(jobId, "start").run()).toEqual({
      status: 409,
      body: { error: "attempt already started" },
    });
    // The token never signs anything but start.
    const byToken = await call(
      jobId,
      "outputs",
      { outputs: [{ name: "result.json" }] },
      { key: enrolToken(jobId) },
    ).run();
    expect(byToken).toEqual({ status: 401, body: { error: "bad_signature" } });
  });

  it("a retried task attempt starts again with a new key; the retired key signs nothing", async () => {
    const old = attemptKeys.get(jobId) ?? "";
    fake.setState(await execution(jobId), "running", 1);
    const r = await call(jobId, "start").run();
    expect(r.status).toBe(200);
    expect(r.body.key).not.toBe(old);
    expect((await job(jobId)).attempts).toBe(2);
    const stale = await call(
      jobId,
      "outputs",
      { outputs: [{ name: "result.json" }] },
      { key: old },
    ).run();
    expect(stale).toEqual({ status: 401, body: { error: "bad_signature" } });
  });

  it("input: fresh read links of 15 minutes at most, for the running attempt only (V4)", async () => {
    // start's links live 15 minutes too: no worker link is long-lived.
    const before = Date.now();
    const r = await call(jobId, "input").run();
    expect(r.status).toBe(200);
    const parts = r.body.input;
    expect(Array.isArray(parts) && parts.length > 0).toBe(true);
    const ttl = Date.parse(String(r.body.expiresAt)) - before;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(WORKER_URL_TTL_S * 1000 + 5000);
    // Only what start answers again: no key, no spec.
    expect(Object.keys(r.body).sort()).toEqual(["expiresAt", "input"]);
    // The runtime moved on to another attempt: this attempt's key gets no links.
    fake.setState(await execution(jobId), "running", 2);
    expect(await call(jobId, "input").run()).toEqual({
      status: 409,
      body: { error: "attempt not running" },
    });
    fake.setState(await execution(jobId), "running", 1);
  });

  it("complete: the stored result is loaded like the fake's and the allowance settled", async () => {
    const result = {
      ...JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)),
      runner: "cloudrun",
      gpuSeconds: 1800,
    };
    await careFiles.upload(resultKey(jobId), Buffer.from(JSON.stringify(result)), {
      contentType: "application/json",
    });
    const r = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 1800 }).run();
    expect(r).toEqual({ status: 200, body: { ok: true, status: "succeeded" } });
    expect(await job(jobId)).toMatchObject({ status: "succeeded", gpuSeconds: 1800 });
    expect((await video_analysis.videoMatch({ id: matchId }, as())).status).toBe("review");
    expect(allowance).toContainEqual({ op: "settle", refId: jobId });
    expect(await careFiles.exists(resultKey(jobId))).toBe(false);
    // A settled job gets no more read links.
    expect(await call(jobId, "input").run()).toEqual({
      status: 409,
      body: { error: "job not running" },
    });
  });

  it("the poll: a failed execution fails the job with Cloud Run's code mapped, videos released", async () => {
    const [fx] = spareFixtures();
    const r = await uploadedMatch(fx);
    fake.setState(await execution(r.jobId), "failed", 0, "NON_ZERO_EXIT_CODE");
    expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ failed: 1, loaded: 0 });
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "worker_failed" });
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("the poll: past the deadline the execution is cancelled and the job times out", async () => {
    const [, fx] = spareFixtures();
    const r = await uploadedMatch(fx);
    const name = await execution(r.jobId);
    fake.setState(name, "running");
    expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ checked: 1, timedOut: 0 });
    const later = new Date(Date.now() + 15 * 3600_000);
    expect(await pollCloudRunTenant(w.tenantId, rt, later)).toMatchObject({ timedOut: 1 });
    expect(fake.cancelled).toContain(name);
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "timeout" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("deleting the match cancels its execution and gives the videos back", async () => {
    const [, , fx] = spareFixtures();
    const r = await uploadedMatch(fx);
    const name = await execution(r.jobId);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
    expect(fake.cancelled).toContain(name);
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "cancelled" });
  });

  it("a run error fails the job and releases its videos", async () => {
    fake.failRun = true;
    try {
      await expect(uploadedMatch(w.fixture2Id)).rejects.toThrow();
    } finally {
      fake.failRun = false;
    }
    const failed = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoJobRow, { runner: "cloudrun", errorCode: "runner_failed" }),
    );
    expect(failed.length).toBe(1);
    expect(allowance).toContainEqual({ op: "release", refId: failed[0]?.id, extra: "failed" });
  });
});
