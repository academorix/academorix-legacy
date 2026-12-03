import { newPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, files, identity, safety, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { MetricReadingRow } from "../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../academorix/development/src/database/orm";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoPlayerMetricRow,
  VideoTrackIdentityRow,
} from "../database/entities/entities";
import { onConsentChanged, runRetention } from "../modules/match_analysis/actions/internal.action";
import { getOrm } from "../database/orm";
import { runnerChoice } from "../modules/match_analysis/services/access.service";
import {
  LocalFakeClipRunner,
  clipRunnerFor,
} from "../modules/highlights/services/highlight-runner.service";
import { LocalFakeRunner, runnerFor } from "../modules/match_analysis/services/runner.service";
import {
  BATCH_REFUSED,
  CLOUDRUN_NEEDS_ASSESSMENT,
  CLOUDRUN_UNAVAILABLE,
} from "../modules/match_analysis/functions/runner-choice.function";
import { SAMPLE_RUNNER } from "../modules/sample/functions/sample-result.function";
import {
  LocalFakeSkillRunner,
  skillRunnerFor,
} from "../modules/skills_challenges/services/skills-runner.service";
import { attestedFor, setAi, setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * Video analysis (phase 5a, ADR 0041), Encore test: flag off does nothing; only the coach of the
 * fixture's team starts and reviews; the upload is private and signed; the local fake runs the job
 * end to end (never metered: the fake costs nothing; a real runner reserves Video Analytics videos,
 * allowance.test.ts and batch.test.ts); athletes without video consent stay unidentified
 * and get no numbers; nothing reaches development before approval, and the fake's sample result
 * never does (a real engine's approved, confident numbers do: stats.test.ts); families see their
 * own child only; a withdrawal unlinks and deletes; raw video is purged after 30 days; "batch"
 * (the Doha blur rule), and any unknown runner, is refused; each kind of work has its own runner
 * flag and "cloudrun" is refused until the video privacy assessment is signed (ADR 0073).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: VideoWorld;
let matchId = "";
const as = () => ({ authData: w.coach });
/** The coach as the service sees a caller (its academy set). */
const coachCaller = () => ({ ...w.coach, tenantID: w.tenantId });

const rows = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    matches: await em.count(VideoMatchRow, {}),
    jobs: await em.find(VideoJobRow, {}),
    identities: await em.find(VideoTrackIdentityRow, {}, { orderBy: { trackId: "asc" } }),
    metrics: await em.find(VideoPlayerMetricRow, {}),
    events: await em.count(VideoEventRow, {}),
  }));
const readings = async (athleteId: string) =>
  withTenant(await devOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(MetricReadingRow, { athleteId: athleteId as never, source: "video" }),
  );

/** Upload every part of a small fake video through the signed part URLs. */
async function upload(id: string, sizeBytes = 2048) {
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id, name: "u10.mp4", mime: "video/mp4", sizeBytes },
    as(),
  );
  for (const p of up.parts) {
    const token = tokenOf(p.url);
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(200);
  }
  return up;
}

beforeAll(async () => {
  w = await videoWorld("vid");
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("video.analysis off (the default)", () => {
  it("every endpoint is not_found and nothing is stored", async () => {
    const fake = newPublicId("videoMatch");
    // Thunks, called one at a time: an eager promise would reject unhandled while an earlier one is awaited.
    const calls: (() => Promise<unknown>)[] = [
      () =>
        video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId: w.fixtureId }, as()),
      () => video_analysis.videoMatches({ fixtureId: w.fixtureId }, as()),
      () => video_analysis.videoMatch({ id: fake }, as()),
      () =>
        video_analysis.requestMatchUpload(
          { idempotencyKey: idem(), id: fake, name: "x.mp4", mime: "video/mp4", sizeBytes: 10 },
          as(),
        ),
      () => video_analysis.matchUploaded({ idempotencyKey: idem(), id: fake }, as()),
      () => video_analysis.matchIdentities({ id: fake }, as()),
      () =>
        video_analysis.setTrackIdentity(
          { idempotencyKey: idem(), id: fake, trackId: "t2", athleteId: null },
          as(),
        ),
      () => video_analysis.approveMatch({ idempotencyKey: idem(), id: fake }, as()),
      () => video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: fake }, as()),
      () => video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: w.g3 }),
      () => video_analysis.videoMatchStats({ fixtureId: w.fixtureId }, { authData: w.g3 }),
      () => video_analysis.submitJobResult({ id: newPublicId("videoJob"), result: {} }, as()),
    ];
    for (const c of calls) expect(await code(c())).toBe("not_found");
    expect((await rows()).matches).toBe(0);
  });

  it("turned off after the upload, the workflow never starts", async () => {
    await setTenantFlag(w.tenantId, "video.analysis", true);
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixtureId },
      as(),
    );
    matchId = m.id;
    await upload(m.id);
    await setTenantFlag(w.tenantId, "video.analysis", false);
    expect(
      await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as())),
    ).toBe("not_found");
    expect((await rows()).jobs).toHaveLength(0);
    await setTenantFlag(w.tenantId, "video.analysis", true);
  });
});

describe("coach review", () => {
  it("only the coach of the fixture's team starts it; once per fixture", async () => {
    for (const who of [w.guardian, w.otherCoach, w.g3])
      expect(
        await code(
          video_analysis.createVideoMatch(
            { idempotencyKey: idem(), fixtureId: w.fixtureId },
            { authData: who },
          ),
        ),
      ).toBe("not_found");
    const again = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixtureId },
      as(),
    );
    expect(again.id).toBe(matchId);
    expect(again.status).toBe("awaiting_upload");
    expect(await code(video_analysis.videoMatch({ id: matchId }, { authData: w.otherCoach }))).toBe(
      "not_found",
    );
  });

  it("the upload is private and signed; the local fake runs the job end to end", async () => {
    const m0 = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(VideoMatchRow, { id: matchId as never }),
    );
    expect(m0.fileId).not.toBeNull();
    // Raw match video answers nobody, the uploading coach included.
    expect(await code(files.downloadUrl({ fileId: m0.fileId! }, as()))).toBe("not_found");
    const m = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
    expect(m.status).toBe("review");
    expect(m.videoState).toBe("stored");
    expect(Date.parse(m.retentionUntil!) - Date.parse(m.uploadedAt!)).toBe(30 * 86_400_000);
    expect(m.job).toMatchObject({ runner: "fake", status: "succeeded", gpuSeconds: 900 });
    // The fake's fixed result is marked a sample on every read of it (G-15): the match, the
    // identities and stats, and the events timeline.
    expect(m.sample).toBe(true);
    expect((await video_analysis.videoMatch({ id: matchId }, as())).sample).toBe(true);
    expect((await video_analysis.matchIdentities({ id: matchId }, as())).sample).toBe(true);
    expect((await video_analysis.videoEvents({ id: matchId }, as())).sample).toBe(true);
    // The demo engine ran nowhere real: no read says where it was processed (ADR 0073 addendum).
    expect(m.processedIn).toBeNull();
    expect((await video_analysis.matchIdentities({ id: matchId }, as())).processedIn).toBeNull();
    expect((await video_analysis.videoEvents({ id: matchId }, as())).processedIn).toBeNull();
    // Paid in Video Analytics videos, never in credits (and the fake is never metered): the GPU
    // seconds stay on the job for cost tracking only.
    expect(m.job!.credits).toBe(0);
    expect(m.creditsPerMatchMinute).toBeNull();
    const r = await rows();
    expect(r.identities).toHaveLength(VIDEO_FAKE_RESULT_V1.tracks.length);
    expect(r.events).toBe(VIDEO_FAKE_RESULT_V1.events.length);
    expect(r.metrics.every((x) => x.athleteId === null)).toBe(true);
  });

  it("opponents, referees and unsided tracks stay anonymous: no shirt number, no numbers", async () => {
    const r = await rows();
    const theirs = r.identities.filter((x) => x.teamSide !== "home" || x.role === "referee");
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.every((x) => x.shirtNumber === null)).toBe(true);
    const theirIds = new Set(theirs.map((x) => x.trackId));
    expect(r.metrics.filter((x) => theirIds.has(x.trackId))).toHaveLength(0);
    const events = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoEventRow, { trackId: { $in: [...theirIds] } }),
    );
    expect(events).toHaveLength(0);
    // Our side keeps its metrics for the review, and a shirt number only where it names a
    // consented player (V3): #4 is P3 (consented); #1 is P0 (no consent) and 6, 8, 10 and 14 are on
    // nobody in the roster, so those tracks are anonymous, with no number.
    const ours = r.identities.filter((x) => x.teamSide === "home" && x.role !== "referee");
    expect(ours.length).toBeGreaterThan(1);
    const numbered = ours.filter((x) => x.shirtNumber !== null);
    expect(numbered.map((x) => [x.trackId, x.shirtNumber])).toEqual([["t2", 4]]);
    expect(ours.filter((x) => x.shirtNumber === null).every((x) => x.numberConfidence === 0)).toBe(
      true,
    );
    expect(r.metrics.some((x) => x.trackId === "t1")).toBe(true);
    // The job keeps the consent it ran under: ids, numbers and a count, never a name.
    const job = (await rows()).jobs.find((j) => j.matchId === matchId);
    if (!job) throw new Error("test: expected the match's job");
    expect(job.consentRecord).toMatchObject({ basis: "roster", numbers: [3, 4, 5] });
    expect(job.consentRecord?.identified).toContain(w.p[3]);
    expect(job.consentRecord?.identified).not.toContain(w.p[0]);
    expect(job.consentReadAt).not.toBeNull();
    const wire = await video_analysis.matchIdentities({ id: matchId }, as());
    for (const x of wire.identities.filter((y) => !y.ours)) {
      expect(x.shirtNumber).toBeNull();
      expect(x.metrics).toEqual([]);
    }
  });

  it("an athlete without video consent stays unidentified and can't be assigned", async () => {
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    const t1 = ids.identities.find((x) => x.trackId === "t1")!; // #1 = P0, no consent
    const t2 = ids.identities.find((x) => x.trackId === "t2")!; // #4 = P3, consented
    expect(t1.suggestedAthleteId).toBeNull();
    expect(t2.suggestedAthleteId).toBe(w.p[3]);
    expect(ids.roster.find((x) => x.athleteId === w.p[0])!.consented).toBe(false);
    expect(ids.notConsented).toBe(2); // P0 and P1
    const set = (trackId: string, athleteId: string | null) =>
      video_analysis.setTrackIdentity(
        { idempotencyKey: idem(), id: matchId, trackId, athleteId },
        as(),
      );
    expect(await code(set("t1", w.p[0]!))).toBe("failed_precondition");
    expect(await code(set("t8", w.p[3]!))).toBe("failed_precondition"); // the other side
    expect(await code(set("t2", w.u12.athletes[0]!))).toBe("invalid_argument"); // not our roster
    const after = await rows();
    expect(after.identities.every((x) => x.athleteId !== w.p[0])).toBe(true);
  });

  it("a sample result never reaches development, before or after approval", async () => {
    const set = (trackId: string, athleteId: string | null) =>
      video_analysis.setTrackIdentity(
        { idempotencyKey: idem(), id: matchId, trackId, athleteId },
        as(),
      );
    const t2 = await set("t2", w.p[3]!);
    expect(t2).toMatchObject({ athleteId: w.p[3], confirmed: true });
    await set("t3", w.p[4]!); // #6: every number below the threshold
    await set("t4", w.p[2]!); // the adult athlete
    expect(await code(set("t5", w.p[3]!))).toBe("failed_precondition"); // already linked
    expect(await readings(w.p[3]!)).toHaveLength(0);
    expect(
      (await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: w.g3 })).matches,
    ).toEqual([]);
    // P4's guardian withdraws before the approval (the subscriber has not run): the approval's
    // own consent check unlinks t3.
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[4]!, kind: "video_analysis", granted: false },
      { authData: w.g4 },
    );

    const m = await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    expect(m.status).toBe("approved");
    // Review is over: every track of ours not linked to a consented athlete is only "excluded" —
    // no shirt number, no suggestion, no metrics, no event tied to it.
    const after = await rows();
    const excluded = after.identities.filter(
      (x) => x.teamSide === "home" && x.role !== "referee" && !x.athleteId,
    );
    expect(excluded.map((x) => x.trackId).sort()).toEqual(["t1", "t3", "t5", "t6"]);
    for (const x of excluded) {
      expect(x.shirtNumber).toBeNull();
      expect(x.suggestedAthleteId).toBeNull();
    }
    const excludedIds = new Set(excluded.map((x) => x.trackId));
    expect(after.metrics.filter((x) => excludedIds.has(x.trackId))).toHaveLength(0);
    expect(
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.count(VideoEventRow, { trackId: { $in: [...excludedIds] } }),
      ),
    ).toBe(0);
    // Linked, consented athletes keep their numbers.
    expect(after.metrics.some((x) => x.trackId === "t2")).toBe(true);
    expect(after.metrics.some((x) => x.trackId === "t4")).toBe(true);
    // The demo engine's numbers stay here, labelled "Sample result" (G-15): P3 has confident
    // ones, yet no development reading and so no PlayerCard suggestion.
    expect(
      VIDEO_FAKE_RESULT_V1.metrics.some((x) => x.trackId === "t2" && x.confidence >= 0.7),
    ).toBe(true);
    expect(m.sample).toBe(true);
    expect(await readings(w.p[3]!)).toHaveLength(0);
    expect(await readings(w.p[4]!)).toHaveLength(0);
  });

  it("families see their own child's confident numbers only", async () => {
    const g3 = await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: w.g3 });
    expect(g3.matches).toHaveLength(1);
    expect(g3.matches[0]!.athletes.map((x) => x.athleteId)).toEqual([w.p[3]]);
    expect(g3.matches[0]!.athletes[0]!.metrics.every((x) => x.confident)).toBe(true);
    // A family sees the "Sample result" label on the demo engine's numbers too (G-15).
    expect(g3.matches[0]!.sample).toBe(true);
    // P4's numbers were all below the threshold: nothing to show; P0 was never identified.
    for (const who of [w.g4, w.guardian])
      expect(
        (await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: who })).matches,
      ).toEqual([]);
    const self = await video_analysis.videoSummary(
      { fixtureId: w.fixtureId },
      { authData: w.adult },
    );
    expect(self.matches[0]?.athletes.map((x) => x.athleteId)).toEqual([w.p[2]]);
    const coach = await video_analysis.videoSummary({ fixtureId: w.fixtureId }, as());
    expect(coach.matches[0]!.athletes.map((x) => x.athleteId).sort()).toEqual(
      [w.p[2]!, w.p[3]!].sort(),
    );
  });

  it("the family footnote names who shared the numbers: the approver's name, nothing else", async () => {
    const g3 = { authData: w.g3 };
    // The world's coach has no identity account: no name, the footnote says "shared on <date>".
    const before = await video_analysis.videoSummary({ fixtureId: w.fixtureId }, g3);
    expect(before.matches[0]!.sharedBy).toBeNull();
    const u = await identity.createUser({
      email: `vid-coach-${idem()}@example.test`,
      name: "Maya Coach",
      password: null,
      givenName: "Maya",
      familyName: "Coach",
    });
    const id = before.matches[0]!.matchId;
    const setApprover = async (userId: string | null) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
        const row = await em.findOneOrFail(VideoMatchRow, { id: id as never });
        const was = row.approvedBy as string | null;
        row.approvedBy = userId as never;
        await em.flush();
        return was;
      });
    const was = await setApprover(u.userId);
    try {
      const after = await video_analysis.videoSummary({ fixtureId: w.fixtureId }, g3);
      expect(after.matches[0]!.sharedBy).toBe("Maya Coach");
      // Name only: the directory's email never reaches the family.
      expect(JSON.stringify(after)).not.toContain("@example.test");
    } finally {
      await setApprover(was);
    }
  });

  it("a result is loaded once and must match the shared schema", async () => {
    const job = (await rows()).jobs[0]!;
    expect(await code(video_analysis.submitJobResult({ id: job.id, result: {} }, as()))).toBe(
      "failed_precondition",
    );
    // A running job given a result with a face field: refused and failed, nothing stored.
    const running = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const j = em.create(VideoJobRow, {
        id: newPublicId("videoJob"),
        tenantId: job.tenantId,
        matchId: job.matchId,
        stage: "frames",
        status: "running",
        attempts: 1,
        runner: "fake",
        gpuSeconds: 0,
        credits: 0,
        errorCode: null,
        createdAt: new Date(Date.now() - 60_000),
        startedAt: new Date(),
        finishedAt: null,
      });
      await em.flush();
      return j.id;
    });
    const bad = {
      ...VIDEO_FAKE_RESULT_V1,
      tracks: [{ ...VIDEO_FAKE_RESULT_V1.tracks[0]!, faceEmbedding: [0.1, 0.2] }],
    };
    expect(
      await code(video_analysis.submitJobResult({ id: running, result: bad as never }, as())),
    ).toBe("invalid_argument");
    const after = (await rows()).jobs.find((j) => j.id === running)!;
    expect(after).toMatchObject({ status: "failed", errorCode: "invalid_result" });
  });

  it("a consent withdrawal unlinks the tracks and deletes the derived numbers", async () => {
    // Before: the track is linked and has derived numbers, so the change below is real.
    const before = await rows();
    expect(before.identities.find((x) => x.trackId === "t2")!.athleteId).toBe(w.p[3]);
    expect(before.metrics.filter((x) => x.trackId === "t2").length).toBeGreaterThan(0);
    // setConsent publishes `consent-changed`, and the real subscription (`_consentChanged`) can
    // run the same purge before or while the direct call below does. The purge is idempotent, so
    // the direct call is the awaited completion: whichever path unlinked, the state after it is
    // final, and the unlink count of a single call is 0 or 1 (never asserted as exactly 1).
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "video_analysis", granted: false },
      { authData: w.g3 },
    );
    const r = await onConsentChanged({
      version: 1,
      dedupeKey: "test-consent",
      tenantId: w.tenantId,
      athleteId: w.p[3]!,
      kind: "video_analysis",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    expect(r.unlinked).toBeLessThanOrEqual(1);
    const after = await rows();
    expect(after.identities.find((x) => x.trackId === "t2")!.athleteId).toBeNull();
    expect(after.metrics.filter((x) => x.trackId === "t2")).toHaveLength(0);
    expect(await readings(w.p[3]!)).toHaveLength(0);
    expect(
      (await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: w.g3 })).matches,
    ).toEqual([]);
    // Redelivery: nothing more to unlink.
    expect(
      (
        await onConsentChanged({
          version: 1,
          dedupeKey: "test-consent",
          tenantId: w.tenantId,
          athleteId: w.p[3]!,
          kind: "video_analysis",
          granted: false,
          occurredAt: new Date().toISOString(),
        })
      ).unlinked,
    ).toBe(0);
  });

  it("raw video is purged 30 days after upload", async () => {
    expect((await runRetention(new Date(Date.now() + 29 * 86_400_000))).purged).toBe(0);
    expect((await runRetention(new Date(Date.now() + 31 * 86_400_000))).purged).toBeGreaterThan(0);
    const m = await video_analysis.videoMatch({ id: matchId }, as());
    expect(m.videoState).toBe("purged");
    const files_ = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(VideoMatchRow, { id: matchId as never }),
    );
    expect(files_.objectKey).toBeNull();
    expect((await runRetention(new Date(Date.now() + 31 * 86_400_000))).purged).toBe(0);
    // Derived numbers stay (the academy's retention), the raw video does not.
    expect((await rows()).identities.length).toBeGreaterThan(0);
  });
});

describe("the runner seam", () => {
  it("the fake runs; batch is refused outright (the Doha blur rule); anything else is refused", () => {
    expect(runnerFor("fake")).toBeInstanceOf(LocalFakeRunner);
    // The marker's rule names the fake by the same name the runner carries.
    expect(new LocalFakeRunner().name).toBe(SAMPLE_RUNNER);
    // Whatever the environment has: video never goes to AWS, nothing outside Doha reads an original.
    expect(() => runnerFor("batch")).toThrow(BATCH_REFUSED);
    expect(() => runnerFor("batch", { assessmentSigned: true, gpuTransferAssessed: true })).toThrow(
      BATCH_REFUSED,
    );
    expect(() => runnerFor("gpu-cloud")).toThrow(/not a runner/);
  });

  it("cloudrun is refused by every selector without a signed video privacy assessment (ADR 0073)", () => {
    expect(() => runnerFor("cloudrun")).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(() => runnerFor("cloudrun", { kind: "trialDay" })).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(() => clipRunnerFor("cloudrun")).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    expect(() => clipRunnerFor("cloudrun", { kind: "trialDay" })).toThrow(
      CLOUDRUN_NEEDS_ASSESSMENT,
    );
    expect(() => skillRunnerFor("cloudrun")).toThrow(CLOUDRUN_NEEDS_ASSESSMENT);
    // Signed, but no Cloud Run job wired in this environment: still refused, with its own reason.
    const signed = { assessmentSigned: true };
    expect(() => runnerFor("cloudrun", signed)).toThrow(CLOUDRUN_UNAVAILABLE);
    expect(() => clipRunnerFor("cloudrun", signed)).toThrow(CLOUDRUN_UNAVAILABLE);
    expect(() => skillRunnerFor("cloudrun", signed)).toThrow(CLOUDRUN_UNAVAILABLE);
    // The fake is unaffected by the privacy switch either way.
    expect(runnerFor("fake", signed)).toBeInstanceOf(LocalFakeRunner);
    expect(clipRunnerFor("fake")).toBeInstanceOf(LocalFakeClipRunner);
    expect(skillRunnerFor("fake")).toBeInstanceOf(LocalFakeSkillRunner);
  });

  it("a trial day takes only fake or cloudrun: the local and batch runners are refused up front", () => {
    expect(runnerFor("fake", { kind: "trialDay" })).toBeInstanceOf(LocalFakeRunner);
    expect(() => runnerFor("rfdetr", { kind: "trialDay", allowed: true })).toThrow(
      /not a trial day runner/,
    );
    expect(() => runnerFor("batch", { kind: "trialDay" })).toThrow(/not a trial day runner/);
  });

  it("each kind reads its own flag, and cloudrun stays refused until the server reads the assessment as signed", async () => {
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
    for (const kind of ["match", "highlights", "skills", "trialDay"] as const)
      expect(await runnerChoice(coachCaller(), kind)).toEqual({
        kind,
        value: "fake",
        assessmentSigned: false,
      });
    await setGlobal("video.analysis.runner", "cloudrun");
    try {
      // Only the match kind moved; the others stay on their own (fake) flags.
      expect(await runnerChoice(coachCaller(), "match")).toEqual({
        kind: "match",
        value: "cloudrun",
        assessmentSigned: false,
      });
      for (const kind of ["highlights", "skills", "trialDay"] as const)
        expect((await runnerChoice(coachCaller(), kind)).value).toBe("fake");

      const m = await video_analysis.createVideoMatch(
        { idempotencyKey: idem(), fixtureId: w.fixture2Id },
        as(),
      );
      await upload(m.id);
      const before = (await rows()).jobs.length;
      await expect(
        video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as()),
      ).rejects.toThrow(CLOUDRUN_NEEDS_ASSESSMENT);

      await setGlobal("video.privacy.assessmentSigned", true);
      try {
        expect((await runnerChoice(coachCaller(), "match")).assessmentSigned).toBe(true);
        // Signed, but no worker target (ACA-3996: no Doha / GCP job, the Milan worker not landed):
        // the request queues, honestly, as waiting for processing capacity. Nothing is dispatched.
        const waiting = await video_analysis.matchUploaded(
          { idempotencyKey: idem(), id: m.id },
          as(),
        );
        expect(waiting.status).toBe("processing");
        expect(waiting.waitingForCapacity).toBe(true);
        expect(waiting.job).toMatchObject({ runner: "waiting", status: "queued", attempts: 0 });
      } finally {
        await setGlobal("video.privacy.assessmentSigned", null);
      }
      expect((await rows()).jobs.length).toBe(before + 1);
      const job = (await rows()).jobs.find((j) => j.matchId === m.id);
      expect(job).toMatchObject({ runner: "waiting", status: "queued", externalId: null });
      expect((await video_analysis.videoMatch({ id: m.id }, as())).waitingForCapacity).toBe(true);
      await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as());
    } finally {
      await setGlobal("video.analysis.runner", null);
    }
  });

  it("with the runner flag set to anything but fake, an upload starts no job", async () => {
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    await upload(m.id);
    const before = (await rows()).jobs.length;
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
    await setRunner("batch");
    try {
      expect(
        await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as())),
      ).toBe("failed_precondition");
    } finally {
      await setRunner(null);
    }
    expect((await rows()).jobs.length).toBe(before);
    expect((await video_analysis.videoMatch({ id: m.id }, as())).status).toBe("awaiting_upload");
    // Delete: the match and its raw video go.
    expect(
      (await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as())).ok,
    ).toBe(true);
    expect(await code(video_analysis.videoMatch({ id: m.id }, as()))).toBe("not_found");
  });

  it("with the academy's AI off no job starts; the Sidekick credit cap doesn't hold a match back", async () => {
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    await upload(m.id);
    const before = (await rows()).jobs.length;
    try {
      await setAi(w, false, null);
      expect(
        await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as())),
      ).toBe("failed_precondition");
      expect((await rows()).jobs.length).toBe(before);
      expect((await video_analysis.videoMatch({ id: m.id }, as())).status).toBe("awaiting_upload");
    } finally {
      // AI back on with no Sidekick credits left at all (cap 0): a match is paid in videos.
      await setAi(w, true, 0);
    }
    // The waiting match starts.
    const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
    expect(done.status).toBe("review");
    await setAi(w, true, null);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as());
  });

  it("a replayed upload request signs fresh part links while pending, none after the video is stored, and no old link overwrites it", async () => {
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    const req = {
      idempotencyKey: idem(),
      id: m.id,
      name: "u10.mp4",
      mime: "video/mp4",
      sizeBytes: 2048,
    };
    const first = await video_analysis.requestMatchUpload(req, as());
    const second = await video_analysis.requestMatchUpload(req, as());
    expect(second.fileId).toBe(first.fileId);
    expect(second.parts[0]!.url).not.toBe(first.parts[0]!.url);
    for (const p of second.parts)
      expect(
        (await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status,
      ).toBe(200);
    await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
    const key = await withTenant(
      await filesOrm(),
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(FileRow, { id: first.fileId as never })).objectKey,
    );
    const stored = await careFiles.download(`${key}/p/1`);
    // A replay after the video is stored hands out no link; the link signed before is refused.
    expect(await code(video_analysis.requestMatchUpload(req, as()))).toBe("failed_precondition");
    const evil = Buffer.alloc(first.parts[0]!.sizeBytes, 7);
    expect((await storeUpload(tokenOf(first.parts[0]!.url), "video/mp4", evil)).status).toBe(404);
    expect((await careFiles.download(`${key}/p/1`)).equals(stored)).toBe(true);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as());
  });

  it("an upload started and never completed is purged after 30 days, parts included", async () => {
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    await upload(m.id);
    const row = async () =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.findOneOrFail(VideoMatchRow, { id: m.id as never }),
      );
    const fileId = (await row()).fileId!;
    const key = await withTenant(
      await filesOrm(),
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(FileRow, { id: fileId as never })).objectKey,
    );
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    await runRetention(new Date(Date.now() + 29 * 86_400_000));
    expect((await row()).fileId).toBe(fileId);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    await runRetention(new Date(Date.now() + 31 * 86_400_000));
    expect((await row()).fileId).toBeNull();
    expect(await careFiles.exists(`${key}/p/1`)).toBe(false);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: m.id }, as());
  });
});
