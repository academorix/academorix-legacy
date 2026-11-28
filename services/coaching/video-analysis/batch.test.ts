import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { careFiles } from "../../platform/files/bucket";
import { storeUpload } from "../../platform/files/upload";
import { setVideoAllowanceForTests, type VideoAllowanceHook } from "./allowance";
import { FakeBatchClient } from "./batch-client";
import { batchTargetFor, setBatchRuntimeForTests, type BatchRuntime } from "./batch-config";
import {
  handleWorkerCall,
  OUTPUTS_SWEEP_GRACE_MS,
  pollTenant,
  sweepJobOutputs,
} from "./batch-runner";
import { VideoJobRow, VideoTrackIdentityRow } from "./entities";
import { getOrm } from "./orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "./worker-auth";

/*
 * The AWS Batch runner end to end with a fake Batch client (ADR 0045): submit (job queued, only
 * ids, the callback URL and an enrol token go to Batch), the worker's signed start / outputs /
 * complete (valid, expired, forged, replayed; start once per Batch attempt, only while Batch runs
 * it, and the enrol token signing nothing else), the result loaded exactly like the fake's and the
 * allowance settled, a worker-reported failure and a Batch failure released, the poll's timeout
 * terminating the job, deletion cancelling it, a submit error, a refused reservation, and the flag
 * left at "fake" never touching Batch.
 */

const SECRET = "test-video-callback-secret";
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: VideoWorld;
let fake: FakeBatchClient;
let rt: BatchRuntime;
const allowance: { op: string; refId: string; extra?: unknown }[] = [];
let refuseReservations = false;
const recording: VideoAllowanceHook = {
  reserve: (_a: AuthData, refId: string, minutes: number) => {
    if (refuseReservations)
      return Promise.reject(APIError.resourceExhausted("No videos left this month"));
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
    em.findOneOrFail(VideoJobRow, { id: id as never }),
  );

/** A match whose video is stored, not yet marked uploaded (no job started). */
async function storedMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 1024 },
    as(),
  );
  for (const p of up.parts)
    await storeUpload(p.url.split("/").pop()!, "video/mp4", Buffer.alloc(p.sizeBytes));
  return m.id;
}

async function uploadedMatch(fixtureId: string) {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 4096 },
    as(),
  );
  for (const p of up.parts)
    expect(
      (await storeUpload(p.url.split("/").pop()!, "video/mp4", Buffer.alloc(p.sizeBytes))).status,
    ).toBe(200);
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  return { matchId: m.id, jobId: done.job?.id ?? "", view: done };
}

let nonceN = 0;
/** The attempt key each job's last accepted start answered (the worker keeps it in memory). */
const attemptKeys = new Map<string, string>();
const enrolToken = (jobId: string) =>
  fake.envOf(fake.submitted.findIndex((s) => envHas(s, jobId))).VIDEO_ENROL_TOKEN!;
/** Batch reports the job's attempt running (what the worker's start needs). */
const running = async (jobId: string, attemptsEnded = 0) =>
  fake.setStatus((await job(jobId)).externalId!, "RUNNING", attemptsEnded);
/** One signed worker call, as the Python worker makes it. */
function call(
  jobId: string,
  action: string,
  fields: Record<string, unknown> = {},
  opts: { nowS?: number; ts?: number; nonce?: string; key?: string; tenantId?: string } = {},
) {
  const nowS = opts.nowS ?? Math.floor(Date.now() / 1000);
  const tenantId = opts.tenantId ?? w.tenantId;
  const body = JSON.stringify({ v: 1, tenantId, jobId, action, ...fields });
  const key =
    opts.key ??
    (action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32)));
  const ts = String(opts.ts ?? nowS);
  const nonce = opts.nonce ?? (++nonceN).toString(16).padStart(32, "0");
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  const run = async () => {
    const r = await handleWorkerCall(body, headers, { secret: SECRET, client: fake }, nowS);
    if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
    return r;
  };
  return { run, headers, body };
}
const envHas = (s: FakeBatchClient["submitted"][number], jobId: string) =>
  s.environment.some((e) => e.name === "VIDEO_JOB_ID" && e.value === jobId);

/** Our fixtures other than the two the other tests use (a match per fixture). */
const spareFixtures = () => {
  const spare = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
  const [a, b, c, d] = spare;
  if (!a || !b || !c || !d) throw new Error("test world: expected four more fixtures");
  return [a, b, c, d] as const;
};

const resultKey = (jobId: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/result.json`;

beforeAll(async () => {
  w = await videoWorld("vbat");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  fake = new FakeBatchClient();
  rt = {
    client: fake,
    target: batchTargetFor("staging")!,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  };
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
    const { matchId, view } = await uploadedMatch(w.fixture2Id);
    expect(view.job).toMatchObject({ runner: "fake", status: "succeeded" });
    // The demo engine's result is marked by the server (G-15): the apps label it "Sample result".
    expect(view.sample).toBe(true);
    expect(fake.submitted).toHaveLength(0);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });
});

describe("batch runner", () => {
  let matchId = "";
  let jobId = "";

  it("submits: queued, a deadline, only ids, the callback and an enrol token go to Batch", async () => {
    await setRunner("batch");
    const r = await uploadedMatch(w.fixtureId);
    matchId = r.matchId;
    jobId = r.jobId;
    expect(r.view.status).toBe("processing");
    expect(r.view.job).toMatchObject({ runner: "batch", status: "queued", attempts: 0 });
    expect(fake.submitted).toHaveLength(1);
    const s = fake.submitted[0]!;
    expect(s).toMatchObject({
      jobQueue: "academorix-video-staging",
      jobDefinition: "academorix-video-worker-staging",
      jobName: `vjb-${fromPublicId("videoJob", jobId)}`,
      attemptDurationSeconds: 21_600,
    });
    const env = fake.envOf(0);
    expect(Object.keys(env).sort()).toEqual([
      "VIDEO_CALLBACK_URL",
      "VIDEO_ENROL_TOKEN",
      "VIDEO_JOB_ID",
      "VIDEO_TENANT_ID",
    ]);
    expect(env.VIDEO_CALLBACK_URL).toBe("https://api.example.test/video/worker/callback");
    expect(env.VIDEO_ENROL_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    expect(env.VIDEO_ENROL_TOKEN).not.toContain(SECRET);
    const j = await job(jobId);
    expect(j.externalId).toBe("aws-job-1");
    expect(j.deadlineAt!.getTime()).toBeGreaterThan(Date.now());
    expect(j.workerSpec).toMatchObject({ jobId, analysisFps: 5 });
    expect(j.workerSpec).not.toHaveProperty("tenantId");
    expect(j.rosterSnapshot!.length).toBeGreaterThan(0);
    expect(allowance).toContainEqual({ op: "reserve", refId: jobId, extra: 120 });
  });

  it("start: signed calls only; expired, forged and replayed calls are refused", async () => {
    // Batch hasn't started the container yet: the token (visible in DescribeJobs) starts nothing.
    expect(await call(jobId, "start").run()).toEqual({
      status: 409,
      body: { error: "attempt not running" },
    });
    expect(await job(jobId)).toMatchObject({ status: "queued", attempts: 0 });
    await running(jobId);
    const now = Math.floor(Date.now() / 1000);
    expect((await call(jobId, "start", {}, { ts: now - 301, nowS: now }).run()).body).toEqual({
      error: "expired",
    });
    const forged = await call(jobId, "start", {}, { key: "ab".repeat(32) }).run();
    expect(forged).toEqual({ status: 401, body: { error: "bad_signature" } });
    // Another academy's id with this job's key derives a different key: refused.
    const otherTenant = await call(jobId, "start", {}, { tenantId: newPublicId("tenant") }).run();
    expect(otherTenant).toEqual({ status: 401, body: { error: "bad_signature" } });

    const ok = call(jobId, "start");
    const r = await ok.run();
    expect(r.status).toBe(200);
    expect(r.body.spec).toMatchObject({ jobId, analysisFps: 5 });
    const input = r.body.input as { partNumber: number; url: string; sizeBytes: number }[];
    expect(input.length).toBeGreaterThan(0);
    expect(input.reduce((n, p) => n + p.sizeBytes, 0)).toBe(4096);
    expect(await job(jobId)).toMatchObject({ status: "running", attempts: 1 });

    expect(r.body.key).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.key).not.toBe(enrolToken(jobId));

    const replay = await handleWorkerCall(ok.body, ok.headers, { secret: SECRET, client: fake });
    expect(replay).toEqual({ status: 409, body: { error: "replayed" } });
    // No callback secret: the endpoint is closed.
    expect((await handleWorkerCall(ok.body, ok.headers, { secret: null })).status).toBe(503);
  });

  it("a copied enrol token can't start the attempt again, sign outputs, or reuse a retired key", async () => {
    // Anyone who read the Batch job's environment holds the token: a second start is refused.
    expect(await call(jobId, "start").run()).toEqual({
      status: 409,
      body: { error: "attempt already started" },
    });
    expect((await job(jobId)).attempts).toBe(1);
    // The token never signs anything but start.
    const byToken = await call(
      jobId,
      "outputs",
      { outputs: [{ name: "result.json" }] },
      {
        key: enrolToken(jobId),
      },
    ).run();
    expect(byToken).toEqual({ status: 401, body: { error: "bad_signature" } });
    const done = await call(
      jobId,
      "complete",
      { status: "failed", errorCode: "worker_failed" },
      {
        key: enrolToken(jobId),
      },
    ).run();
    expect(done).toEqual({ status: 401, body: { error: "bad_signature" } });
    expect((await job(jobId)).status).toBe("running");
  });

  it("outputs: presigned PUT URLs for the allowed names only", async () => {
    const r = await call(jobId, "outputs", { outputs: [{ name: "result.json" }] }).run();
    expect(r.status).toBe(200);
    expect((r.body.urls as { name: string }[]).map((u) => u.name)).toEqual(["result.json"]);
    const bad = await call(jobId, "outputs", { outputs: [{ name: "../x" }] }).run();
    expect(bad.status).toBeGreaterThanOrEqual(400);
    // Clips (video of children) wait for the clips lane's own retention and withdrawal deletion.
    const clip = await call(jobId, "outputs", { outputs: [{ name: "clip-01.mp4" }] }).run();
    expect(clip.status).toBe(400);
  });

  it("complete: the stored result is loaded like the fake's, the allowance settled, the result removed", async () => {
    const result = {
      ...JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)),
      runner: "batch",
      gpuSeconds: 1234,
    };
    await careFiles.upload(resultKey(jobId), Buffer.from(JSON.stringify(result)), {
      contentType: "application/json",
    });
    const r = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 1234 }).run();
    expect(r).toEqual({ status: 200, body: { ok: true, status: "succeeded" } });
    const j = await job(jobId);
    expect(j).toMatchObject({ status: "succeeded", gpuSeconds: 1234, rosterSnapshot: null });
    // Paid in videos (the settled reservation below), never metered into credits.
    expect(j.credits).toBe(0);
    const m = await video_analysis.videoMatch({ id: matchId }, as());
    expect(m.status).toBe("review");
    // A real runner's result is not a sample, on every read of its output (G-15).
    expect(m.sample).toBe(false);
    expect((await video_analysis.matchIdentities({ id: matchId }, as())).sample).toBe(false);
    expect((await video_analysis.videoEvents({ id: matchId }, as())).sample).toBe(false);
    // The superseded batch seam names no processing place (only the Cloud Run jobs do).
    expect(m.processedIn).toBeNull();
    expect((await video_analysis.videoEvents({ id: matchId }, as())).processedIn).toBeNull();
    const ids = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(VideoTrackIdentityRow, { matchId: matchId as never }),
    );
    expect(ids).toBeGreaterThan(0);
    expect(allowance).toContainEqual({ op: "settle", refId: jobId });
    expect(await careFiles.exists(resultKey(jobId))).toBe(false);
    // A retried complete (fresh nonce) answers the settled state and changes nothing.
    const again = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 1 }).run();
    expect(again).toEqual({
      status: 200,
      body: { ok: true, status: "succeeded", duplicate: true },
    });
    expect((await job(jobId)).gpuSeconds).toBe(1234);
    // A settled job gives out no more URLs.
    expect((await call(jobId, "start").run()).status).toBe(409);
  });

  it("a failure the worker reports fails the job and releases the videos", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    await running(r.jobId);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    const res = await call(r.jobId, "complete", {
      status: "failed",
      errorCode: "weights_mismatch",
    }).run();
    expect(res.status).toBe(200);
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "weights_mismatch" });
    expect((await video_analysis.videoMatch({ id: r.matchId }, as())).status).toBe("failed");
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("the poll: past the deadline the Batch job is terminated, the job times out, videos released", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    const ext = (await job(r.jobId)).externalId!;
    expect(await pollTenant(w.tenantId, rt)).toMatchObject({ checked: 1, timedOut: 0 });
    const later = new Date(Date.now() + 15 * 3600_000);
    expect(await pollTenant(w.tenantId, rt, later)).toMatchObject({ timedOut: 1 });
    expect(fake.terminated).toContainEqual({ jobId: ext, reason: "Academorix: deadline passed" });
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "timeout" });
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("the poll: a Batch failure fails the job; a success without a result is no_result", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    const ext = (await job(r.jobId)).externalId!;
    await running(r.jobId);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    fake.statuses.set(ext, { jobId: ext, status: "SUCCEEDED" });
    expect(await pollTenant(w.tenantId, rt)).toMatchObject({ failed: 1, loaded: 0 });
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "no_result" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());

    const r2 = await uploadedMatch(w.fixture2Id);
    const ext2 = (await job(r2.jobId)).externalId!;
    fake.statuses.set(ext2, {
      jobId: ext2,
      status: "FAILED",
      statusReason: "Essential container exited",
    });
    expect(await pollTenant(w.tenantId, rt)).toMatchObject({ failed: 1 });
    expect(await job(r2.jobId)).toMatchObject({ status: "failed", errorCode: "worker_failed" });
    expect(allowance).toContainEqual({ op: "release", refId: r2.jobId, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r2.matchId }, as());
  });

  it("a spot retry's next attempt starts again with a new key; the old attempt's key is retired", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    await running(r.jobId);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    const first = attemptKeys.get(r.jobId)!;
    // The host was reclaimed: Batch's first attempt ended, the second runs.
    await running(r.jobId, 1);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    expect(await job(r.jobId)).toMatchObject({ status: "running", attempts: 2 });
    const second = attemptKeys.get(r.jobId)!;
    expect(second).not.toBe(first);
    const stale = await call(
      r.jobId,
      "outputs",
      { outputs: [{ name: "result.json" }] },
      {
        key: first,
      },
    ).run();
    expect(stale.status).toBe(401);
    const fresh = await call(r.jobId, "outputs", { outputs: [{ name: "result.json" }] }).run();
    expect(fresh.status).toBe(200);
    // And the second attempt's start is single-use too.
    expect((await call(r.jobId, "start").run()).status).toBe(409);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("a refused result, a timeout, a late upload and a deleted match leave no job objects", async () => {
    const put = (id: string, body: unknown = {}) =>
      careFiles.upload(resultKey(id), Buffer.from(JSON.stringify(body)), {
        contentType: "application/json",
      });
    // A match per fixture: two are open at once here (two more of our fixtures).
    const [fx1, fx2] = spareFixtures();
    // The result is refused (invalid): the job fails and its result object goes with it.
    const r1 = await uploadedMatch(fx1);
    await running(r1.jobId);
    expect((await call(r1.jobId, "start").run()).status).toBe(200);
    await put(r1.jobId, { not: "a result" });
    const refused = await call(r1.jobId, "complete", { status: "succeeded", gpuSeconds: 1 }).run();
    expect(refused.status).toBe(422);
    expect(await job(r1.jobId)).toMatchObject({ status: "failed", errorCode: "invalid_result" });
    expect(await careFiles.exists(resultKey(r1.jobId))).toBe(false);

    // Uploaded, then the deadline passed: timed out, and the uploaded result is removed.
    const r2 = await uploadedMatch(fx2);
    await running(r2.jobId);
    expect((await call(r2.jobId, "start").run()).status).toBe(200);
    await put(r2.jobId);
    await pollTenant(w.tenantId, rt, new Date(Date.now() + 15 * 3600_000));
    expect(await job(r2.jobId)).toMatchObject({ status: "failed", errorCode: "timeout" });
    expect(await careFiles.exists(resultKey(r2.jobId))).toBe(false);

    // A PUT URL handed out before the job settled is used after it: the sweep removes the object
    // once the URL has expired, records it, and doesn't visit the job again.
    await put(r2.jobId);
    const finished = (await job(r2.jobId)).finishedAt!;
    expect(await sweepJobOutputs(w.tenantId, new Date(finished.getTime() + 60_000))).toBe(0);
    expect(await careFiles.exists(resultKey(r2.jobId))).toBe(true);
    const later = new Date(finished.getTime() + OUTPUTS_SWEEP_GRACE_MS + 60_000);
    expect(await sweepJobOutputs(w.tenantId, later)).toBeGreaterThanOrEqual(1);
    expect(await careFiles.exists(resultKey(r2.jobId))).toBe(false);
    expect((await job(r2.jobId)).outputsClearedAt).not.toBeNull();
    const again = await sweepJobOutputs(w.tenantId, later);
    expect(again).toBe(0);

    // A settled job's leftover object, then the match is deleted (its job rows go with it).
    await put(r1.jobId);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r1.matchId }, as());
    expect(await careFiles.exists(resultKey(r1.jobId))).toBe(false);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r2.matchId }, as());
  });

  it("the recorded GPU seconds follow the time the GPU was held: an under-reported figure is raised", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    await running(r.jobId);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    // The accepted start was an hour ago; the result claims one second.
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeUpdate(
        VideoJobRow,
        { id: r.jobId as never },
        { startedAt: new Date(Date.now() - 3600_000) },
      ),
    );
    const result = { ...JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)), gpuSeconds: 1 };
    await careFiles.upload(resultKey(r.jobId), Buffer.from(JSON.stringify(result)), {
      contentType: "application/json",
    });
    const done = await call(r.jobId, "complete", { status: "succeeded", gpuSeconds: 1 }).run();
    expect(done.status).toBe(200);
    expect((await job(r.jobId)).gpuSeconds).toBeGreaterThanOrEqual(3600);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("an academy may have two GPU jobs open at once, even when starts race; the third is refused", async () => {
    // One match per fixture: four of our fixtures.
    const [fx1, fx2, fx3, fx4] = spareFixtures();
    const a1 = await uploadedMatch(fx1);
    // Two starts at once with one slot left: exactly one gets it (the insert takes a lock).
    const m2 = await storedMatch(fx2);
    const m3 = await storedMatch(fx3);
    const before = fake.submitted.length;
    const mark = allowance.length;
    const raced = await Promise.all(
      [m2, m3].map((id) =>
        code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as())),
      ),
    );
    expect(raced.sort()).toEqual(["ok", "resource_exhausted"]);
    expect(fake.submitted.length).toBe(before + 1);
    // A reservation the cap refused is given back: one job holds one reservation.
    const ops = allowance.slice(mark).map((x) => x.op);
    expect(
      ops.filter((o) => o === "reserve").length - ops.filter((o) => o === "release").length,
    ).toBe(1);
    // Both slots taken: the next start is refused before anything is reserved or submitted.
    const m4 = await storedMatch(fx4);
    const mark4 = allowance.length;
    expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m4 }, as()))).toBe(
      "resource_exhausted",
    );
    expect(fake.submitted.length).toBe(before + 1);
    expect(allowance.length).toBe(mark4);
    for (const id of [a1.matchId, m2, m3, m4])
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
  });

  it("fails closed: with no allowance registered, batch is refused and nothing reaches Batch", async () => {
    setVideoAllowanceForTests(null);
    try {
      const id = await storedMatch(w.fixture2Id);
      const before = fake.submitted.length;
      expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as()))).toBe(
        "failed_precondition",
      );
      expect(fake.submitted.length).toBe(before);
      expect((await video_analysis.videoMatch({ id }, as())).job).toBeNull();
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
    } finally {
      setVideoAllowanceForTests(recording);
    }
  });

  it("a used-up Video Analytics allowance refuses the job: nothing is created or submitted", async () => {
    const usedUp: VideoAllowanceHook = {
      reserve: () =>
        Promise.reject(
          APIError.resourceExhausted("This academy's Video Analytics videos are used up"),
        ),
      settle: (_a, refId) => Promise.resolve({ metered: true, refId }),
      release: (_a, refId) => Promise.resolve({ metered: true, refId }),
    };
    setVideoAllowanceForTests(usedUp);
    try {
      const id = await storedMatch(w.fixture2Id);
      const before = fake.submitted.length;
      expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as()))).toBe(
        "resource_exhausted",
      );
      expect(fake.submitted.length).toBe(before);
      expect((await video_analysis.videoMatch({ id }, as())).job).toBeNull();
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
    } finally {
      setVideoAllowanceForTests(recording);
    }
  });

  it("deleting the match stops its Batch job and gives the videos back", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    const ext = (await job(r.jobId)).externalId!;
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
    expect(fake.terminated).toContainEqual({ jobId: ext, reason: "Academorix: analysis deleted" });
    expect(allowance).toContainEqual({ op: "release", refId: r.jobId, extra: "cancelled" });
  });

  it("a submit error fails the job and releases; a refused reservation creates nothing", async () => {
    fake.failSubmit = true;
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    const up = await video_analysis.requestMatchUpload(
      { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 1024 },
      as(),
    );
    for (const p of up.parts)
      await storeUpload(p.url.split("/").pop()!, "video/mp4", Buffer.alloc(p.sizeBytes));
    expect(
      await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as())),
    ).not.toBe("ok");
    fake.failSubmit = false;
    const failed = (await video_analysis.videoMatch({ id: m.id }, as())).job!;
    expect(failed).toMatchObject({ status: "failed", errorCode: "runner_failed" });
    expect(allowance).toContainEqual({ op: "release", refId: failed.id, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as());

    refuseReservations = true;
    try {
      const m2 = await video_analysis.createVideoMatch(
        { idempotencyKey: idem(), fixtureId: w.fixture2Id },
        as(),
      );
      const up2 = await video_analysis.requestMatchUpload(
        { idempotencyKey: idem(), id: m2.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 1024 },
        as(),
      );
      for (const p of up2.parts)
        await storeUpload(p.url.split("/").pop()!, "video/mp4", Buffer.alloc(p.sizeBytes));
      const before = fake.submitted.length;
      expect(
        await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m2.id }, as())),
      ).toBe("resource_exhausted");
      expect(fake.submitted.length).toBe(before);
      expect((await video_analysis.videoMatch({ id: m2.id }, as())).job).toBeNull();
    } finally {
      refuseReservations = false;
    }
  });
});
