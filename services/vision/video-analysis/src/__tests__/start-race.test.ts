// Academorix file contract:
// Purpose: proves two concurrent starts can never both start a job (ACA-2506): two upload calls at once for one match (two idempotency keys) create one job and one execution, the other is aborted with nothing reserved for it; two signed starts of one attempt at once are accepted once (the held GPU job's two releases at once are in blur.test.ts).
// Boundary: synthetic zero bytes only (no person, no frame, no real footage); the Encore runtime, the test database, the local fake storage and a fake Cloud Run client; no network, no provider.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { withTenant } from "@academorix/db";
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
import { handleWorkerCall } from "../modules/match_analysis/services/batch-runner.service";
import {
  FAKE_CLOUD_RUN_TARGET,
  FakeCloudRunClient,
} from "../modules/cloudrun/functions/cloudrun-client.function";
import { setCloudRunRuntimeForTests } from "../modules/cloudrun/services/cloudrun-config.service";
import { VideoJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { attestedFor, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

const SECRET = "test-video-callback-secret-start-race";

let w: VideoWorld;
let cpu: FakeCloudRunClient;
const allowance: { op: string; refId: string }[] = [];
const recording: VideoAllowanceHook = {
  reserve: (_a: AuthData, refId: string) => {
    allowance.push({ op: "reserve", refId });
    return Promise.resolve({ metered: true, refId });
  },
  settle: (_a, refId) => {
    allowance.push({ op: "settle", refId });
    return Promise.resolve({ metered: true, refId });
  },
  release: (_a, refId) => {
    allowance.push({ op: "release", refId });
    return Promise.resolve({ metered: true, refId });
  },
};

const as = () => ({ authData: w.coach });
const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};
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
const jobsOf = async (matchId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(VideoJobRow, { matchId, kind: "match" }),
  );

/** A match whose synthetic video is stored, not yet marked uploaded. */
async function storedMatch(fixtureId: string): Promise<string> {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "synthetic.mp4", mime: "video/mp4", sizeBytes: 4096 },
    as(),
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  return m.id;
}

let nonceN = 0;
/** One signed start, as the Python worker makes it (with the enrol token its run was given). */
async function start(jobId: string) {
  const nowS = Math.floor(Date.now() / 1000);
  const i = cpu.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
  const key = cpu.envOf(i).VIDEO_ENROL_TOKEN ?? "";
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action: "start" });
  const ts = String(nowS);
  const nonce = `2${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  return handleWorkerCall(body, headers, { secret: SECRET, cloudRun: cpu }, nowS);
}

beforeAll(async () => {
  w = await videoWorld("vsrc");
  cpu = new FakeCloudRunClient(FAKE_CLOUD_RUN_TARGET);
  setCloudRunRuntimeForTests({
    client: cpu,
    target: FAKE_CLOUD_RUN_TARGET,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  });
  setVideoAllowanceForTests(recording);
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

describe("two concurrent starts never both start a job", () => {
  it("two upload calls at once for one match: one job, one execution; the other is aborted, its reservation given back", async () => {
    const matchId = await storedMatch(w.fixtureId);
    const runs = cpu.runs.length;
    const mark = allowance.length;
    const raced = await Promise.all(
      [idem(), idem()].map((key) =>
        outcome(video_analysis.matchUploaded({ idempotencyKey: key, id: matchId }, as())),
      ),
    );
    expect(raced.sort()).toEqual(["aborted", "ok"]);
    const jobs = await jobsOf(matchId);
    expect(jobs).toHaveLength(1);
    expect(cpu.runs.length).toBe(runs + 1);
    // One job holds one reservation: the loser's was given back.
    const ops = allowance.slice(mark).map((x) => x.op);
    expect(
      ops.filter((o) => o === "reserve").length - ops.filter((o) => o === "release").length,
    ).toBe(1);
    // A later upload call (a retry of either) creates nothing more.
    await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
    expect(await jobsOf(matchId)).toHaveLength(1);
    expect(cpu.runs.length).toBe(runs + 1);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });

  it("two signed starts of one attempt at once: exactly one is accepted", async () => {
    const matchId = await storedMatch(w.fixture2Id);
    const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
    const jobId = done.job?.id ?? "";
    const [j] = await jobsOf(matchId);
    cpu.setState(j?.externalId ?? "", "running");
    const replies = await Promise.all([start(jobId), start(jobId)]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(replies.find((r) => r.status === 409)?.body).toEqual({
      error: "attempt already started",
    });
    const [after] = await jobsOf(matchId);
    expect(after).toMatchObject({ status: "running", attempts: 1 });
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
  });
});
