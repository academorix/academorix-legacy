// Academorix file contract:
// Purpose: proves the signed worker protocol's guards on the Doha CPU job (moved here from the AWS Batch suite when "batch" was refused): expired, forged, cross-academy and replayed calls, the enrol token signing nothing but start, outputs limited to the job's own names, a settled job's idempotent complete, a worker-reported failure, the poll's no_result, refused results, timeouts and late uploads swept, GPU seconds raised to the time held, the open-job cap under racing starts, and a used-up or refused allowance.
// Boundary: no network, no real Cloud Run, no real footage (zero bytes); the Encore runtime, the test database and a fake Cloud Run client only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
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
import {
  handleWorkerCall,
  OUTPUTS_SWEEP_GRACE_MS,
  sweepJobOutputs,
} from "../modules/match_analysis/services/batch-runner.service";
import {
  FAKE_CLOUD_RUN_TARGET,
  FakeCloudRunClient,
} from "../modules/cloudrun/functions/cloudrun-client.function";
import {
  setCloudRunRuntimeForTests,
  type CloudRunRuntime,
} from "../modules/cloudrun/services/cloudrun-config.service";
import { pollCloudRunTenant } from "../modules/cloudrun/services/cloudrun-runner.service";
import { VideoJobRow, VideoTrackIdentityRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { attestedFor, setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

const SECRET = "test-video-callback-secret-protocol";
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};

let w: VideoWorld;
let fake: FakeCloudRunClient;
let rt: CloudRunRuntime;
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
const override = (layer: "global" | "tenant", key: string, value: string | boolean | null) =>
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

async function uploadedMatch(fixtureId: string) {
  const id = await storedMatch(fixtureId);
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as());
  return { matchId: id, jobId: done.job?.id ?? "", view: done };
}

let nonceN = 0;
/** The attempt key each job's last accepted start answered (the worker keeps it in memory). */
const attemptKeys = new Map<string, string>();
const runIndex = (jobId: string) =>
  fake.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
const enrolToken = (jobId: string) => fake.envOf(runIndex(jobId)).VIDEO_ENROL_TOKEN ?? "";
const execution = async (jobId: string) => (await job(jobId)).externalId ?? "";
/** Cloud Run reports the job's attempt running (what the worker's start needs). */
const running = async (jobId: string, retried = 0) =>
  fake.setState(await execution(jobId), "running", retried);

/** One signed worker call, as the Python worker makes it. */
function call(
  jobId: string,
  action: string,
  fields: Record<string, unknown> = {},
  opts: { nowS?: number; ts?: number; key?: string; tenantId?: string } = {},
) {
  const nowS = opts.nowS ?? Math.floor(Date.now() / 1000);
  const tenantId = opts.tenantId ?? w.tenantId;
  const body = JSON.stringify({ v: 1, tenantId, jobId, action, ...fields });
  const key =
    opts.key ??
    (action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32)));
  const ts = String(opts.ts ?? nowS);
  const nonce = `d${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  const run = async () => {
    const r = await handleWorkerCall(body, headers, { secret: SECRET, cloudRun: fake }, nowS);
    if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
    return r;
  };
  return { run, headers, body };
}

/** Our fixtures other than the two the other tests use (a match per fixture). */
const spareFixtures = (): [string, string, string, string] => {
  const spare = w.fixtureIds.filter((id) => id !== w.fixtureId && id !== w.fixture2Id);
  const [a, b, c, d] = spare;
  if (!a || !b || !c || !d) throw new Error("test world: expected four more fixtures");
  return [a, b, c, d];
};

const resultKey = (jobId: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/result.json`;
const putResult = (jobId: string, body: unknown) =>
  careFiles.upload(resultKey(jobId), Buffer.from(JSON.stringify(body)), {
    contentType: "application/json",
  });
const realResult = (gpuSeconds: number) => ({
  ...JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)),
  runner: "cloudrun",
  gpuSeconds,
});

beforeAll(async () => {
  w = await videoWorld("vwpr");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  fake = new FakeCloudRunClient(FAKE_CLOUD_RUN_TARGET);
  rt = {
    client: fake,
    target: FAKE_CLOUD_RUN_TARGET,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  };
  setCloudRunRuntimeForTests(rt);
  setVideoAllowanceForTests(recording);
  // The Doha CPU job for this academy only (the pilot's override); the assessment is global.
  await override("tenant", "video.analysis.runner", "cloudrun");
  await override("global", "video.privacy.assessmentSigned", true);
});
afterAll(async () => {
  setCloudRunRuntimeForTests(undefined);
  setVideoAllowanceForTests(null);
  await override("tenant", "video.analysis.runner", null);
  await override("global", "video.privacy.assessmentSigned", null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("the signed worker protocol on the Doha CPU job", () => {
  let matchId = "";
  let jobId = "";

  it("start: expired, forged, cross-academy and replayed calls are refused; no secret closes the door", async () => {
    const r0 = await uploadedMatch(w.fixtureId);
    matchId = r0.matchId;
    jobId = r0.jobId;
    expect(r0.view.job).toMatchObject({ runner: "cloudrun", status: "queued" });
    await running(jobId);
    const now = Math.floor(Date.now() / 1000);
    expect((await call(jobId, "start", {}, { ts: now - 301, nowS: now }).run()).body).toEqual({
      error: "expired",
    });
    const forged = await call(jobId, "start", {}, { key: "ab".repeat(32) }).run();
    expect(forged).toEqual({ status: 401, body: { error: "bad_signature" } });
    // Another academy's id with this job's token derives a different key: refused.
    const other = await call(jobId, "start", {}, { tenantId: newPublicId("tenant") }).run();
    expect(other).toEqual({ status: 401, body: { error: "bad_signature" } });
    expect(await job(jobId)).toMatchObject({ status: "queued", attempts: 0 });

    const ok = call(jobId, "start");
    const r = await ok.run();
    expect(r.status).toBe(200);
    expect(await job(jobId)).toMatchObject({ status: "running", attempts: 1 });
    const replay = await handleWorkerCall(ok.body, ok.headers, { secret: SECRET, cloudRun: fake });
    expect(replay).toEqual({ status: 409, body: { error: "replayed" } });
    expect((await handleWorkerCall(ok.body, ok.headers, { secret: null })).status).toBe(503);
  });

  it("the enrol token signs nothing but start: no outputs, no complete", async () => {
    const byToken = await call(
      jobId,
      "outputs",
      { outputs: [{ name: "result.json" }] },
      { key: enrolToken(jobId) },
    ).run();
    expect(byToken).toEqual({ status: 401, body: { error: "bad_signature" } });
    const done = await call(
      jobId,
      "complete",
      { status: "failed", errorCode: "worker_failed" },
      { key: enrolToken(jobId) },
    ).run();
    expect(done).toEqual({ status: 401, body: { error: "bad_signature" } });
    expect((await job(jobId)).status).toBe("running");
  });

  it("outputs: upload links for the job's own names only", async () => {
    const r = await call(jobId, "outputs", { outputs: [{ name: "result.json" }] }).run();
    expect(r.status).toBe(200);
    const bad = await call(jobId, "outputs", { outputs: [{ name: "../x" }] }).run();
    expect(bad.status).toBeGreaterThanOrEqual(400);
    // A match job writes no clip (clips are a highlight cut's, with their own retention).
    const clip = await call(jobId, "outputs", { outputs: [{ name: "clip-01.mp4" }] }).run();
    expect(clip.status).toBe(400);
    // The blurred copy is the blur job's alone.
    const blurred = await call(jobId, "outputs", { outputs: [{ name: "blurred.mp4" }] }).run();
    expect(blurred.status).toBe(400);
  });

  it("complete: loaded once; a retried complete answers the settled state; a settled job gets no links", async () => {
    await putResult(jobId, realResult(1234));
    const r = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 1234 }).run();
    expect(r).toEqual({ status: 200, body: { ok: true, status: "succeeded" } });
    expect(await job(jobId)).toMatchObject({ status: "succeeded", rosterSnapshot: null });
    const ids = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(VideoTrackIdentityRow, { matchId }),
    );
    expect(ids).toBeGreaterThan(0);
    const again = await call(jobId, "complete", { status: "succeeded", gpuSeconds: 1 }).run();
    expect(again).toEqual({
      status: 200,
      body: { ok: true, status: "succeeded", duplicate: true },
    });
    expect((await job(jobId)).gpuSeconds).toBe(1234);
    expect((await call(jobId, "start").run()).status).toBe(409);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("a failure the worker reports fails the job and the match, and releases the videos", async () => {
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

  it("the poll: a finished execution with no result, or one that never started, is no_result", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    await running(r.jobId);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    fake.setState(await execution(r.jobId), "succeeded");
    expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ failed: 1, loaded: 0 });
    expect(await job(r.jobId)).toMatchObject({ status: "failed", errorCode: "no_result" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());

    const r2 = await uploadedMatch(w.fixture2Id);
    fake.setState(await execution(r2.jobId), "succeeded");
    expect(await pollCloudRunTenant(w.tenantId, rt)).toMatchObject({ failed: 1 });
    expect(await job(r2.jobId)).toMatchObject({ status: "failed", errorCode: "no_result" });
    expect(allowance).toContainEqual({ op: "release", refId: r2.jobId, extra: "failed" });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r2.matchId }, as());
  });

  it("a refused result, a timeout, a late upload and a deleted match leave no job objects", async () => {
    const [fx1, fx2] = spareFixtures();
    // The result is refused (invalid): the job fails and its result object goes with it.
    const r1 = await uploadedMatch(fx1);
    await running(r1.jobId);
    expect((await call(r1.jobId, "start").run()).status).toBe(200);
    await putResult(r1.jobId, { not: "a result" });
    const refused = await call(r1.jobId, "complete", { status: "succeeded", gpuSeconds: 1 }).run();
    expect(refused.status).toBe(422);
    expect(await job(r1.jobId)).toMatchObject({ status: "failed", errorCode: "invalid_result" });
    expect(await careFiles.exists(resultKey(r1.jobId))).toBe(false);

    // Uploaded, then the deadline passed: timed out, and the uploaded result is removed.
    const r2 = await uploadedMatch(fx2);
    await running(r2.jobId);
    expect((await call(r2.jobId, "start").run()).status).toBe(200);
    await putResult(r2.jobId, {});
    await pollCloudRunTenant(w.tenantId, rt, new Date(Date.now() + 15 * 3600_000));
    expect(await job(r2.jobId)).toMatchObject({ status: "failed", errorCode: "timeout" });
    expect(await careFiles.exists(resultKey(r2.jobId))).toBe(false);

    // A PUT link handed out before the job settled is used after it: the sweep removes the
    // object once the link has expired, records it, and doesn't visit the job again.
    await putResult(r2.jobId, {});
    const finished = (await job(r2.jobId)).finishedAt ?? new Date();
    expect(await sweepJobOutputs(w.tenantId, new Date(finished.getTime() + 60_000))).toBe(0);
    expect(await careFiles.exists(resultKey(r2.jobId))).toBe(true);
    const later = new Date(finished.getTime() + OUTPUTS_SWEEP_GRACE_MS + 60_000);
    expect(await sweepJobOutputs(w.tenantId, later)).toBeGreaterThanOrEqual(1);
    expect(await careFiles.exists(resultKey(r2.jobId))).toBe(false);
    expect((await job(r2.jobId)).outputsClearedAt).not.toBeNull();
    expect(await sweepJobOutputs(w.tenantId, later)).toBe(0);

    // A settled job's leftover object, then the match is deleted (its job rows go with it).
    await putResult(r1.jobId, {});
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r1.matchId }, as());
    expect(await careFiles.exists(resultKey(r1.jobId))).toBe(false);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r2.matchId }, as());
  });

  it("the recorded compute seconds follow the time held: an under-reported figure is raised", async () => {
    const r = await uploadedMatch(w.fixture2Id);
    await running(r.jobId);
    expect((await call(r.jobId, "start").run()).status).toBe(200);
    // The accepted start was an hour ago; the result claims one second.
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeUpdate(VideoJobRow, { id: r.jobId }, { startedAt: new Date(Date.now() - 3600_000) }),
    );
    await putResult(r.jobId, realResult(1));
    const done = await call(r.jobId, "complete", { status: "succeeded", gpuSeconds: 1 }).run();
    expect(done.status).toBe(200);
    expect((await job(r.jobId)).gpuSeconds).toBeGreaterThanOrEqual(3600);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: r.matchId }, as());
  });

  it("an academy may have two remote jobs open at once, even when starts race; the third is refused", async () => {
    const [fx1, fx2, fx3, fx4] = spareFixtures();
    const a1 = await uploadedMatch(fx1);
    // Two starts at once with one slot left: exactly one gets it (the insert takes a lock).
    const m2 = await storedMatch(fx2);
    const m3 = await storedMatch(fx3);
    const before = fake.runs.length;
    const mark = allowance.length;
    const raced = await Promise.all(
      [m2, m3].map((id) =>
        code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as())),
      ),
    );
    expect(raced.sort()).toEqual(["ok", "resource_exhausted"]);
    expect(fake.runs.length).toBe(before + 1);
    // A reservation the cap refused is given back: one job holds one reservation.
    const ops = allowance.slice(mark).map((x) => x.op);
    expect(
      ops.filter((o) => o === "reserve").length - ops.filter((o) => o === "release").length,
    ).toBe(1);
    // Both slots taken: the next start is refused before anything is reserved or run.
    const m4 = await storedMatch(fx4);
    const mark4 = allowance.length;
    expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m4 }, as()))).toBe(
      "resource_exhausted",
    );
    expect(fake.runs.length).toBe(before + 1);
    expect(allowance.length).toBe(mark4);
    for (const id of [a1.matchId, m2, m3, m4])
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
  });

  it("a used-up or refused Video Analytics allowance refuses the job: nothing is created or run", async () => {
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
      const before = fake.runs.length;
      expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as()))).toBe(
        "resource_exhausted",
      );
      expect(fake.runs.length).toBe(before);
      expect((await video_analysis.videoMatch({ id }, as())).job).toBeNull();
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
    } finally {
      setVideoAllowanceForTests(recording);
    }
    refuseReservations = true;
    try {
      const id = await storedMatch(w.fixture2Id);
      const before = fake.runs.length;
      expect(await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id }, as()))).toBe(
        "resource_exhausted",
      );
      expect(fake.runs.length).toBe(before);
      expect((await video_analysis.videoMatch({ id }, as())).job).toBeNull();
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id }, as());
    } finally {
      refuseReservations = false;
    }
  });
});
