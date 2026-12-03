// Academorix file contract:
// Purpose: proves the consent gate of a remote match job (V3) end to end: the consent is read server-side when the job is created and again at the worker's signed start, recorded on the job (ids, numbers and a count), the worker is told only the still-consented players' shirt numbers, a withdrawal before the start or the load stops identification, and a later job starts from the later consent.
// Boundary: no network, no real Cloud Run, no real footage (zero bytes); the Encore runtime, the test database and the safety service's consents set by the guardians in the world.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B, decision 8)

import { fromPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, safety, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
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
import {
  setCloudRunRuntimeForTests,
  type CloudRunRuntime,
} from "../modules/cloudrun/services/cloudrun-config.service";
import { VideoJobRow, VideoTrackIdentityRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { attestedFor, setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import { signWorkerCall } from "../modules/match_analysis/functions/worker-auth.function";

/*
 * In the test world P0 (#1) and P1 (#2) have no video consent; P2 (#3, an adult, for themself), P3
 * (#4, guardian G3) and P4 (#5, guardian G4) have. The fake result's home tracks wear 1, 4, 6, 8,
 * 10 and 14 (t2 wears 4).
 */

const SECRET = "test-video-callback-secret-consent-gate";

let w: VideoWorld;
let fake: FakeCloudRunClient;
let rt: CloudRunRuntime;
const accept: VideoAllowanceHook = {
  reserve: (_a: AuthData, refId: string) => Promise.resolve({ metered: true, refId }),
  settle: (_a, refId) => Promise.resolve({ metered: true, refId }),
  release: (_a, refId) => Promise.resolve({ metered: true, refId }),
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
    em.findOneOrFail(VideoJobRow, { id }),
  );
const setP3Consent = (granted: boolean) =>
  safety.setConsent(
    { idempotencyKey: idem(), athleteId: w.p[3] ?? "", kind: "video_analysis", granted },
    { authData: w.g3 },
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
  return { matchId: m.id, jobId: done.job?.id ?? "" };
}

let nonceN = 0;
const attemptKeys = new Map<string, string>();
const runIndex = (jobId: string) =>
  fake.runs.findIndex((r) => r.env.some((e) => e.value === jobId));
const enrolToken = (jobId: string) => fake.envOf(runIndex(jobId)).VIDEO_ENROL_TOKEN ?? "";

/** One signed worker call, as the Python worker makes it. */
async function call(jobId: string, action: string, fields: Record<string, unknown> = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ v: 1, tenantId: w.tenantId, jobId, action, ...fields });
  const key = action === "start" ? enrolToken(jobId) : (attemptKeys.get(jobId) ?? "00".repeat(32));
  const ts = String(nowS);
  const nonce = `e${(++nonceN).toString(16).padStart(31, "0")}`;
  const headers = { timestamp: ts, nonce, signature: signWorkerCall(key, ts, nonce, body) };
  const r = await handleWorkerCall(body, headers, { secret: SECRET, cloudRun: fake }, nowS);
  if (action === "start" && r.status === 200) attemptKeys.set(jobId, String(r.body.key));
  return r;
}

const sorted = (ids: (string | undefined)[]) => ids.map((x) => x ?? "").sort();
const resultKey = (jobId: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/result.json`;

beforeAll(async () => {
  w = await videoWorld("vcgt");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  fake = new FakeCloudRunClient();
  rt = {
    client: fake,
    target: FAKE_CLOUD_RUN_TARGET,
    secret: SECRET,
    callbackUrl: "https://api.example.test/video/worker/callback",
  };
  setVideoAllowanceForTests(accept);
  setCloudRunRuntimeForTests(rt);
  await setGlobal("video.analysis.runner", "cloudrun");
  await setGlobal("video.privacy.assessmentSigned", true);
});
afterAll(async () => {
  setCloudRunRuntimeForTests(undefined);
  setVideoAllowanceForTests(null);
  await setGlobal("video.analysis.runner", null);
  await setGlobal("video.privacy.assessmentSigned", null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("the consent gate of a match job", () => {
  let first = { matchId: "", jobId: "" };

  it("is read server-side when the job is created and recorded on it; the worker gets those numbers only", async () => {
    first = await uploadedMatch(w.fixtureId);
    const j = await job(first.jobId);
    expect(j.consentRecord).toEqual({
      v: 1,
      basis: "roster",
      identified: sorted([w.p[2], w.p[3], w.p[4]]),
      numbers: [3, 4, 5],
      anonymous: 2,
    });
    expect(j.consentReadAt).not.toBeNull();
    expect(j.workerSpec).toMatchObject({ squadNumbers: [3, 4, 5] });
    // Ids, numbers and a count: never a name (the roster's names are P0..P4).
    expect(JSON.stringify(j.consentRecord)).not.toMatch(/"P\d/);
  });

  it("is read again at the worker's start: a withdrawal since leaves, and its number is not read", async () => {
    const createdRead = (await job(first.jobId)).consentReadAt?.getTime() ?? 0;
    const withdrawal = (await setP3Consent(false)).current.video_analysis;
    fake.setState((await job(first.jobId)).externalId ?? "", "running");
    const r = await call(first.jobId, "start");
    expect(r.status).toBe(200);
    expect(r.body.spec).toMatchObject({ squadNumbers: [3, 5] });
    const j = await job(first.jobId);
    expect(j.consentRecord).toEqual({
      v: 1,
      basis: "roster",
      identified: sorted([w.p[2], w.p[4]]),
      numbers: [3, 5],
      anonymous: 3,
    });
    expect(j.consentReadAt?.getTime() ?? 0).toBeGreaterThanOrEqual(createdRead);
    expect(j.workerSpec).toMatchObject({ squadNumbers: [3, 5] });
    // The read is never recorded before the withdrawal it saw (milliseconds, never whole seconds).
    expect(withdrawal.granted).toBe(false);
    expect(j.consentReadAt?.getTime() ?? 0).toBeGreaterThanOrEqual(Date.parse(withdrawal.at ?? ""));
  });

  it("the result: the withdrawn player and the unconsented one stay anonymous tracks with no number", async () => {
    // A result that still reads #4 (as a worker that ignored its spec would): not kept.
    const result = {
      ...JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)),
      runner: "cloudrun",
      gpuSeconds: 600,
    };
    await careFiles.upload(resultKey(first.jobId), Buffer.from(JSON.stringify(result)), {
      contentType: "application/json",
    });
    const r = await call(first.jobId, "complete", { status: "succeeded", gpuSeconds: 600 });
    expect(r).toEqual({ status: 200, body: { ok: true, status: "succeeded" } });
    const ids = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoTrackIdentityRow, { matchId: first.matchId }),
    );
    expect(ids.length).toBe(VIDEO_FAKE_RESULT_V1.tracks.length);
    expect(ids.every((t) => t.shirtNumber === null && t.numberConfidence === 0)).toBe(true);
    expect(ids.every((t) => t.suggestedAthleteId === null && t.athleteId === null)).toBe(true);
  });

  it("a later job starts from the later consent; a consent given again counts for the job after it", async () => {
    const later = await uploadedMatch(w.fixture2Id);
    expect((await job(later.jobId)).consentRecord).toMatchObject({
      identified: sorted([w.p[2], w.p[4]]),
      numbers: [3, 5],
    });
    await setP3Consent(true);
    const spare = w.fixtureIds.find((id) => id !== w.fixtureId && id !== w.fixture2Id);
    if (!spare) throw new Error("test world: expected a third fixture");
    const again = await uploadedMatch(spare);
    expect((await job(again.jobId)).consentRecord).toMatchObject({
      identified: sorted([w.p[2], w.p[3], w.p[4]]),
      numbers: [3, 4, 5],
    });
    // The earlier job is not widened by the new consent: it ran under the one it read.
    expect((await job(later.jobId)).consentRecord?.identified).not.toContain(w.p[3]);
  });
});
