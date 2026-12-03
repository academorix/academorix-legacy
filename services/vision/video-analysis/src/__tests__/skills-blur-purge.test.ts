// Academorix file contract:
// Purpose: proves a skills attempt's face-blurred copies (the Doha blur pass, ADR 0073 phase B) go with the attempt at once, never 20 hours later: on a consent withdrawal (onSkillsConsentChanged), on the attempt's deletion (deleteSkillAttempt) and when its raw clip is purged (purgeClip, the retention path); another attempt's copy stays; a withdrawal also cancels the athlete's open scoring and blur jobs on their own runtime (ACA-2506).
// Boundary: no network, no real footage (zero bytes, synthetic); the Encore runtime, the test database and the local fake storage only.
// Runtime: encore test (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B)

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safety, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  OUTPUTS_SWEEP_GRACE_MS,
  sweepJobOutputs,
} from "../modules/match_analysis/services/batch-runner.service";
import { VideoBlurRow } from "../modules/blur/functions/blur-entities.function";
import {
  BLUR_TTL_MS,
  BLUR_VERSION,
  CURRENT_BLUR_PARAMS_SHA256,
} from "../modules/blur/functions/blur-rules.function";
import {
  FAKE_CLOUD_RUN_TARGET,
  FakeCloudRunClient,
} from "../modules/cloudrun/functions/cloudrun-client.function";
import { setCloudRunRuntimeForTests } from "../modules/cloudrun/services/cloudrun-config.service";
import { VideoJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { SkillAttemptRow } from "../modules/skills_challenges/functions/skills-entities.function";
import { onSkillsConsentChanged } from "../modules/skills_challenges/actions/skills-internal.action";
import { purgeClip } from "../modules/skills_challenges/services/skills-pipeline.service";
import { setTenantFlag, skillsWorld, type SkillsWorld } from "./test-world";

let w: SkillsWorld;
let challengeId = "";
const as = (who: AuthData) => ({ authData: who });
const inW = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);
const blurredKey = (jobId: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/blurred.mp4`;

/** A recorded attempt (its clip stored through the signed part links), not yet scored. */
async function recorded(who: AuthData, athleteId: string): Promise<string> {
  const a = await video_analysis.startSkillAttempt(
    { idempotencyKey: idem(), id: challengeId, athleteId },
    as(who),
  );
  const up = await video_analysis.requestSkillUpload(
    {
      idempotencyKey: idem(),
      id: a.id,
      name: "keepups.mp4",
      mime: "video/mp4",
      sizeBytes: 4096,
      durationS: 30,
    },
    as(who),
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  return a.id;
}

/**
 * A succeeded blur of the attempt's clip with its copy in the bucket, as a GPU skills job's blur
 * pass leaves it (synthetic bytes). Returns the blur job id that names the copy's prefix.
 */
async function blurOf(attemptId: string): Promise<{ blurId: string; jobId: string }> {
  const x = await inW((em) => em.findOneOrFail(SkillAttemptRow, { id: attemptId }));
  const blurId = newPublicId("videoBlur");
  const jobId = newPublicId("videoJob");
  await inW(async (em) => {
    em.create(VideoBlurRow, {
      id: blurId,
      tenantId: w.tenantId,
      ownerId: attemptId,
      fileId: x.fileId ?? newPublicId("file"),
      blurVersion: BLUR_VERSION,
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
      status: "succeeded",
      jobId,
      jobAttempt: 1,
      createdAt: new Date(),
      finishedAt: new Date(),
      expiresAt: new Date(Date.now() + BLUR_TTL_MS),
    });
    await em.flush();
  });
  await careFiles.upload(blurredKey(jobId), Buffer.alloc(64, 7), { contentType: "video/mp4" });
  expect(await careFiles.exists(blurredKey(jobId))).toBe(true);
  return { blurId, jobId };
}

const blursOf = (attemptId: string) => inW((em) => em.count(VideoBlurRow, { ownerId: attemptId }));

beforeAll(async () => {
  w = await skillsWorld("sbpg");
  await setTenantFlag(w.tenantId, "video.skillsChallenges", true);
  const c = await video_analysis.createSkillChallenge(
    { idempotencyKey: idem(), teamId: w.u10.id, kind: "keepups" },
    as(w.coach),
  );
  challengeId = c.id;
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.skillsChallenges", null);
});

describe("a skills attempt's blurred copies go with it", () => {
  it("deleting the attempt removes its blurred copy and its blur rows; another attempt's copy stays", async () => {
    const mine = await recorded(w.g3, w.p[3] ?? "");
    const other = await recorded(w.g3, w.p[3] ?? "");
    const a = await blurOf(mine);
    const b = await blurOf(other);
    await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: mine }, as(w.g3));
    expect(await careFiles.exists(blurredKey(a.jobId))).toBe(false);
    expect(await blursOf(mine)).toBe(0);
    // Not anyone else's.
    expect(await careFiles.exists(blurredKey(b.jobId))).toBe(true);
    expect(await blursOf(other)).toBe(1);
    await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: other }, as(w.g3));
    expect(await careFiles.exists(blurredKey(b.jobId))).toBe(false);
  });

  it("purging the raw clip (the retention path) removes its blurred copy too; the attempt stays", async () => {
    const id = await recorded(w.g3, w.p[3] ?? "");
    const { jobId } = await blurOf(id);
    await purgeClip(w.tenantId, id);
    expect(await careFiles.exists(blurredKey(jobId))).toBe(false);
    expect(await blursOf(id)).toBe(0);
    const x = await inW((em) => em.findOne(SkillAttemptRow, { id }));
    expect(x?.clipState).toBe("purged");
    // Idempotent: a second purge finds nothing more to remove.
    await purgeClip(w.tenantId, id);
    expect(await blursOf(id)).toBe(0);
    await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id }, as(w.g3));
  });

  it("a skills challenges consent withdrawal removes every blurred copy of the athlete's attempts at once", async () => {
    const first = await recorded(w.g4, w.p[4] ?? "");
    const second = await recorded(w.g4, w.p[4] ?? "");
    const a = await blurOf(first);
    const b = await blurOf(second);
    // P3's attempt is not P4's: its copy must stay.
    const p3 = await recorded(w.g3, w.p[3] ?? "");
    const c = await blurOf(p3);
    await safety.setConsent(
      {
        idempotencyKey: idem(),
        athleteId: w.p[4] ?? "",
        kind: "skills_challenges",
        granted: false,
      },
      as(w.g4),
    );
    const r = await onSkillsConsentChanged({
      version: 1,
      dedupeKey: "test-skills-blur-consent",
      tenantId: w.tenantId,
      athleteId: w.p[4] ?? "",
      kind: "skills_challenges",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    expect(r.removed).toBe(2);
    for (const j of [a.jobId, b.jobId]) expect(await careFiles.exists(blurredKey(j))).toBe(false);
    expect(await blursOf(first)).toBe(0);
    expect(await blursOf(second)).toBe(0);
    expect(await careFiles.exists(blurredKey(c.jobId))).toBe(true);
    expect(await blursOf(p3)).toBe(1);
    await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: p3 }, as(w.g3));
  });
});

describe("a skills withdrawal stops the athlete's open jobs (ACA-2506)", () => {
  const cpu = new FakeCloudRunClient(FAKE_CLOUD_RUN_TARGET);
  beforeAll(() => {
    setCloudRunRuntimeForTests({
      client: cpu,
      target: FAKE_CLOUD_RUN_TARGET,
      secret: "test-video-callback-secret-skills-purge",
      callbackUrl: "https://api.example.test/video/worker/callback",
    });
  });
  afterAll(() => setCloudRunRuntimeForTests(undefined));

  /** An open job of this kind for this owner, running on the Doha CPU fake. */
  async function openJob(kind: "skills" | "blur", ownerId: string): Promise<string> {
    const id = newPublicId("videoJob");
    const run = await cpu.runJob({
      env: [{ name: "VIDEO_JOB_ID", value: id }],
      timeoutSeconds: 900,
    });
    cpu.setState(run.execution, "running");
    await inW(async (em) => {
      em.create(VideoJobRow, {
        id,
        tenantId: w.tenantId,
        matchId: null,
        kind,
        ownerId,
        stage: "frames",
        status: "running",
        attempts: 1,
        runner: "cloudrun",
        gpuSeconds: 0,
        credits: 0,
        footageSeconds: 30,
        footageMinutes: 0,
        errorCode: null,
        createdAt: new Date(),
        startedAt: new Date(),
        finishedAt: null,
        externalId: run.execution,
        startedBy: null,
        deadlineAt: new Date(Date.now() + 3600_000),
        workerSpec: {},
        rosterSnapshot: null,
        outputsClearedAt: null,
      });
      await em.flush();
    });
    return id;
  }
  const jobOf = (id: string) => inW((em) => em.findOneOrFail(VideoJobRow, { id }));

  it("the scoring job of each attempt and the blur job of its blur are cancelled; another athlete's job runs on", async () => {
    // P4 withdrew above: P3's attempt is the one that goes here; the other job is not P3's.
    const mine = await recorded(w.g3, w.p[3] ?? "");
    const { blurId } = await blurOf(mine);
    const scoring = await openJob("skills", mine);
    const blurJob = await openJob("blur", blurId);
    const other = await openJob("skills", newPublicId("skillAttempt"));
    // Each job has an output in its prefix (synthetic bytes): the withdrawal removes the two
    // cancelled jobs' at once; the other athlete's job keeps its own.
    for (const id of [scoring, blurJob, other])
      await careFiles.upload(blurredKey(id), Buffer.alloc(64, 3), { contentType: "video/mp4" });
    const r = await onSkillsConsentChanged({
      version: 1,
      dedupeKey: "test-skills-jobs-consent",
      tenantId: w.tenantId,
      athleteId: w.p[3] ?? "",
      kind: "skills_challenges",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    expect(r.removed).toBe(1);
    for (const id of [scoring, blurJob]) {
      const j = await jobOf(id);
      expect(j).toMatchObject({ status: "failed", errorCode: "cancelled" });
      expect(cpu.cancelled).toContain(j.externalId);
      // Its outputs were removed now, not left for the sweep ...
      expect(await careFiles.exists(blurredKey(id))).toBe(false);
      // ... but the job is not recorded cleared yet: a PUT link handed out before the withdrawal
      // lives 15 minutes, so the sweep takes a late upload once it has expired.
      expect(j.outputsClearedAt).toBeNull();
    }
    const left = await jobOf(other);
    expect(left).toMatchObject({ status: "running", errorCode: null });
    expect(cpu.cancelled).not.toContain(left.externalId);
    expect(await careFiles.exists(blurredKey(other))).toBe(true);

    // The late upload through such a link, then the poll's sweep after the grace period.
    await careFiles.upload(blurredKey(scoring), Buffer.alloc(64, 5), { contentType: "video/mp4" });
    expect(await careFiles.exists(blurredKey(scoring))).toBe(true);
    await sweepJobOutputs(w.tenantId, new Date(Date.now() + OUTPUTS_SWEEP_GRACE_MS + 60_000));
    for (const id of [scoring, blurJob]) {
      expect(await careFiles.exists(blurredKey(id))).toBe(false);
      expect((await jobOf(id)).outputsClearedAt).not.toBeNull();
    }
    // An open job is never swept.
    expect(await careFiles.exists(blurredKey(other))).toBe(true);
    expect((await jobOf(other)).outputsClearedAt).toBeNull();
  });
});
