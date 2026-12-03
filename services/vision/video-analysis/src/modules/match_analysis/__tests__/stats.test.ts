import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { withTenant } from "@academorix/db";
import { sportVideo, VIDEO_FAKE_RESULT_V1, type VideoResultV1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { MetricReadingRow } from "../../../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../academorix/development/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import { coachedFixture } from "../services/access.service";
import {
  VideoEventRow,
  VideoPlayerMetricRow,
  VideoTrackHeatmapRow,
  VideoTrackIdentityRow,
  VideoVenueCalibrationRow,
} from "../../../database/entities/entities";
import { onConsentChanged } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { jobSpecFor, startWorkflow } from "../services/pipeline.service";
import {
  GENERIC_WEIGHTS_KEY,
  LOCAL_ONLY,
  LocalWorkerRunner,
  runnerFor,
  type Spawner,
  type VideoJobRunner,
} from "../services/runner.service";
import {
  asRealEngineResult,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../__tests__/test-world";

/*
 * Video core, AI scope wave 2 (slice w2-detector-stats), Encore test:
 * - `video.analysis.playerStats` off (the default): minutes, involvements and heat maps in a
 *   result are dropped at ingest — nothing stored, shown or sent to development; on: stored,
 *   shown to the coach, and (after approval) development readings.
 * - `video.analysis.calibration` off (the default): the calibration endpoints are not_found and no
 *   calibration reaches the worker; on: a coach marks landmarks once per venue, checked, and the
 *   job spec carries them in metres with the sport's thresholds and the squad's shirt numbers.
 * - runner "rfdetr": refused off a developer machine or without the venv / weights; the local
 *   worker runner hands its result back through the same ingest, cleaning up its files.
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
const coach = () => ({ ...w.coach, tenantID: w.tenantId });

/** The fixture result with player stats: minutes and involvements per metric track, heat maps. */
function withStats(): VideoResultV1 {
  const r: VideoResultV1 = structuredClone(VIDEO_FAKE_RESULT_V1);
  const tracks = [...new Set(r.metrics.map((m) => m.trackId))];
  const conf = new Map(r.metrics.map((m) => [m.trackId, m.confidence]));
  for (const t of tracks) {
    r.metrics.push({
      trackId: t,
      metric: "minutes_on_pitch",
      value: 9.5,
      confidence: conf.get(t)!,
    });
    r.metrics.push({ trackId: t, metric: "involvements", value: 3, confidence: conf.get(t)! });
  }
  r.heatmaps = tracks.map((t) => ({ trackId: t, cols: 2, rows: 2, cells: [400, 300, 200, 100] }));
  return r;
}

/** A runner that answers at once with the given result (the fake's name, so it meters as fake). */
const stubRunner = (result: unknown): VideoJobRunner => ({
  name: "fake",
  needsLocalVideo: false,
  run: () => Promise.resolve({ kind: "done", result }),
});

const stored = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    heatmaps: await em.count(VideoTrackHeatmapRow, { matchId: matchId as never }),
    stats: await em.count(VideoPlayerMetricRow, {
      matchId: matchId as never,
      metric: { $in: ["minutes_on_pitch", "involvements"] },
    }),
  }));

beforeAll(async () => {
  w = await videoWorld("vst");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  matchId = m.id;
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts) {
    const res = await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
    if (res.status !== 200) throw new Error(`part upload answered ${res.status}`);
  }
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  if (done.status !== "review") throw new Error(`the fake run left the match ${done.status}`);
});
afterAll(async () => {
  for (const k of ["video.analysis", "video.analysis.playerStats", "video.analysis.calibration"])
    await setTenantFlag(w.tenantId, k, null);
});

describe("video.analysis.playerStats", () => {
  it("off (the default): stats in a result are dropped, nothing stored or shown", async () => {
    const fixture = await coachedFixture(coach(), w.fixtureId);
    await startWorkflow(coach(), matchId, fixture, stubRunner(withStats()));
    expect(await stored()).toEqual({ heatmaps: 0, stats: 0 });
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    expect(ids.playerStats).toBe(false);
    for (const t of ids.identities) {
      expect(t.heatmap).toBeNull();
      expect(t.metrics.map((m) => m.metric)).not.toContain("minutes_on_pitch");
    }
  });

  it("on: heat maps and the new metrics are stored and shown to the coach", async () => {
    await setTenantFlag(w.tenantId, "video.analysis.playerStats", true);
    const fixture = await coachedFixture(coach(), w.fixtureId);
    await startWorkflow(coach(), matchId, fixture, stubRunner(withStats()));
    const s = await stored();
    expect(s.heatmaps).toBeGreaterThan(0);
    expect(s.stats).toBe(2 * s.heatmaps);
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    expect(ids.playerStats).toBe(true);
    const withMap = ids.identities.find((t) => t.heatmap);
    expect(withMap?.heatmap).toEqual({ cols: 2, rows: 2, cells: [400, 300, 200, 100] });
    expect(withMap?.metrics.map((m) => m.metric)).toContain("minutes_on_pitch");
  });

  it("a real engine's approved, confident stats of a consented athlete become development readings", async () => {
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    const t = ids.identities.find((x) => x.suggestedAthleteId === w.p[3]);
    expect(t, "a track suggested for P3 (jersey 4)").toBeDefined();
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: t!.trackId, athleteId: w.p[3]! },
      as(),
    );
    // The stub answers as the demo engine, whose sample never reaches development (video.test.ts):
    // this result stands for a real engine's.
    await asRealEngineResult(w.tenantId, matchId);
    const approved = await video_analysis.approveMatch(
      { idempotencyKey: idem(), id: matchId },
      as(),
    );
    expect(approved.sample).toBe(false);
    // After review only the linked, consented track keeps a heat map (finding #27).
    const maps = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoTrackHeatmapRow, { matchId: matchId as never }),
    );
    expect(maps.map((h) => h.trackId)).toEqual([t!.trackId]);
    const keys = await withTenant(await devOrm(), { tenantID: w.tenantId }, async (em) =>
      (await em.find(MetricReadingRow, { athleteId: w.p[3] as never, source: "video" })).map(
        (r) => r.metricKey,
      ),
    );
    const confident = t!.metrics.find((m) => m.metric === "minutes_on_pitch")!.confident;
    expect(keys.includes("video.minutes_on_pitch")).toBe(confident);
    // The family sees it in their child's summary (approved, confident, consented).
    const summary = await video_analysis.videoSummary(
      { fixtureId: w.fixtureId },
      { authData: w.g3 },
    );
    const mine = summary.matches[0]?.athletes.find((a) => a.athleteId === w.p[3]);
    expect(mine?.metrics.some((m) => m.metric === "minutes_on_pitch")).toBe(confident);
  });

  it("a consent withdrawal deletes the child's numbers and heat map and clears their shirt number", async () => {
    const tracksOf = async () =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
        const ids = await em.find(VideoTrackIdentityRow, { matchId: matchId as never });
        // P3's track: linked by the coach, or (for a re-run) still only suggested.
        const mine = ids
          .filter((t) => t.athleteId === w.p[3] || t.suggestedAthleteId === w.p[3])
          .map((t) => t.trackId);
        return mine;
      });
    const mine = await tracksOf();
    expect(mine.length).toBeGreaterThan(0);
    const left = async () =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
        heatmaps: await em.count(VideoTrackHeatmapRow, {
          matchId: matchId as never,
          trackId: { $in: mine },
        }),
        metrics: await em.count(VideoPlayerMetricRow, {
          matchId: matchId as never,
          trackId: { $in: mine },
        }),
        events: await em.count(VideoEventRow, {
          matchId: matchId as never,
          trackId: { $in: mine },
        }),
        numbers: (
          await em.find(VideoTrackIdentityRow, {
            matchId: matchId as never,
            trackId: { $in: mine },
          })
        ).map((t) => t.shirtNumber),
        otherHeatmaps: await em.count(VideoTrackHeatmapRow, {
          matchId: matchId as never,
          trackId: { $nin: mine },
        }),
      }));
    const before = await left();
    expect(before.heatmaps).toBeGreaterThan(0);
    await onConsentChanged({
      version: 1,
      dedupeKey: "test-consent",
      tenantId: w.tenantId,
      athleteId: w.p[3]!,
      kind: "video_analysis",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    const after = await left();
    expect(after).toEqual({
      heatmaps: 0,
      metrics: 0,
      events: 0,
      numbers: mine.map(() => null),
      otherHeatmaps: before.otherHeatmaps,
    });
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    for (const t of ids.identities.filter((x) => mine.includes(x.trackId))) {
      expect(t.heatmap).toBeNull();
      expect(t.metrics).toEqual([]);
      expect(t.shirtNumber).toBeNull();
    }
  });

  it("turned off again, stored stats are hidden from the coach and the family", async () => {
    await setTenantFlag(w.tenantId, "video.analysis.playerStats", false);
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    for (const t of ids.identities) {
      expect(t.heatmap).toBeNull();
      expect(t.metrics.map((m) => m.metric)).not.toContain("involvements");
    }
    const summary = await video_analysis.videoSummary(
      { fixtureId: w.fixtureId },
      { authData: w.g3 },
    );
    for (const m of summary.matches)
      for (const a of m.athletes)
        expect(a.metrics.map((x) => x.metric)).not.toContain("minutes_on_pitch");
  });
});

const corners = [
  { landmark: "corner_far_left", u: 0.1, v: 0.3 },
  { landmark: "corner_far_right", u: 0.9, v: 0.3 },
  { landmark: "corner_near_right", u: 1, v: 0.9 },
  { landmark: "corner_near_left", u: 0, v: 0.9 },
];
const rfdetrStub: VideoJobRunner = { ...stubRunner(null), name: "rfdetr" };

describe("video.analysis.calibration", () => {
  it("off (the default): not_found, nothing saved, no calibration in the job spec", async () => {
    expect(await code(video_analysis.matchCalibration({ id: matchId }, as()))).toBe("not_found");
    expect(
      await code(
        video_analysis.setMatchCalibration(
          { idempotencyKey: idem(), id: matchId, points: corners },
          as(),
        ),
      ),
    ).toBe("not_found");
    const n = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(VideoVenueCalibrationRow, {}),
    );
    expect(n).toBe(0);
    const fixture = await coachedFixture(coach(), w.fixtureId);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      fixture,
      rfdetrStub,
    );
    expect(spec.calibration).toBeNull();
  });

  it("on: the coach saves a checked calibration once per venue; others get not_found", async () => {
    await setTenantFlag(w.tenantId, "video.analysis.calibration", true);
    const empty = await video_analysis.matchCalibration({ id: matchId }, as());
    expect(empty.calibration).toBeNull();
    expect(empty.landmarks.find((l) => l.key === "centre_spot")).toEqual({
      key: "centre_spot",
      xM: 52.5,
      yM: 34,
    });
    expect(
      await code(
        video_analysis.setMatchCalibration(
          { idempotencyKey: idem(), id: matchId, points: corners.slice(0, 3) },
          as(),
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        video_analysis.setMatchCalibration(
          { idempotencyKey: idem(), id: matchId, points: corners },
          { authData: w.otherCoach },
        ),
      ),
    ).toBe("not_found");
    const saved = await video_analysis.setMatchCalibration(
      { idempotencyKey: idem(), id: matchId, points: corners },
      as(),
    );
    expect(saved.calibration?.points).toHaveLength(4);
    expect(saved.calibration?.setByMe).toBe(true);
    // Saving again replaces the venue's calibration (one row per venue and sport).
    await video_analysis.setMatchCalibration(
      { idempotencyKey: idem(), id: matchId, points: corners, pitch: { lengthM: 90, widthM: 60 } },
      as(),
    );
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoVenueCalibrationRow, {}),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ venueKey: "sports park", pitchLengthM: 90 });
  });

  it("the real runner's job spec: calibration in metres, the sport's thresholds, numbers only", async () => {
    const fixture = await coachedFixture(coach(), w.fixtureId);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      fixture,
      rfdetrStub,
    );
    const cfg = sportVideo("football");
    expect(spec.detector).toBe("rf-detr");
    expect(spec.pitch).toEqual({ lengthM: 90, widthM: 60 });
    expect(spec.calibration?.points).toContainEqual({ u: 0.9, v: 0.3, xM: 90, yM: 0 });
    expect(spec.speeds).toEqual({
      highSpeedMps: cfg.highSpeedMps,
      sprintMps: cfg.sprintMps,
      sprintMinS: cfg.sprintMinS,
      involvementRadiusM: cfg.involvementRadiusM,
    });
    // Only consented players' numbers (V3): P2, P3 and P4 wear 3, 4 and 5; P0 (#1) and P1 (#2)
    // have no video consent, so their numbers are never read.
    expect(spec.squadNumbers).toEqual([3, 4, 5]);
    expect(spec.ourSide).toBe("home");
    // Never an athlete id or a name in what the worker receives.
    expect(JSON.stringify(spec)).not.toMatch(/ath_|P3|U10Boys/);
  });
});

describe("runner rfdetr", () => {
  it("is refused off a developer machine and without the venv / weights", () => {
    expect(() => runnerFor("rfdetr", { allowed: false })).toThrow(LOCAL_ONLY);
    expect(() =>
      runnerFor("rfdetr", {
        allowed: true,
        files: { python: "/nonexistent/python", weights: "/nonexistent/weights.pt" },
      }),
    ).toThrow(/not set up/);
  });

  it("the local worker hands its result back through the hooks and removes its files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vst-"));
    const video = join(dir, "match.mp4");
    await writeFile(video, "x");
    let seenArgs: string[] = [];
    let seenEnv: Record<string, string> = {};
    const spawner: Spawner = async (_cmd, args, opts) => {
      seenArgs = args;
      seenEnv = opts.env;
      const job = JSON.parse(await readFile(args[args.indexOf("--job") + 1]!, "utf8")) as {
        detector: string;
      };
      expect(job.detector).toBe("rf-detr");
      await writeFile(args[args.indexOf("--out") + 1]!, JSON.stringify({ ok: 1 }));
      return { code: 0 };
    };
    const runner = runnerFor("rfdetr", {
      allowed: true,
      files: { python: video, weights: video },
      spawner,
    });
    expect(runner).toBeInstanceOf(LocalWorkerRunner);
    const got = await new Promise<unknown>((resolve, reject) => {
      void runner
        .run(
          {
            jobId: "vjb_x",
            objectKey: "k",
            durationS: 10,
            analysisFps: 5,
            pitch: { lengthM: 105, widthM: 68 },
            detector: "rf-detr",
            videoPath: video,
          },
          { done: async (r) => resolve(r), failed: async (c) => reject(new Error(c)) },
        )
        .then((o) => expect(o.kind).toBe("submitted"));
    });
    expect(got).toEqual({ ok: 1 });
    expect(seenArgs.slice(0, 3)).toEqual(["-I", "-m", "worker.main"]);
    expect(Object.keys(seenEnv).sort()).toEqual(
      [
        "ACADEMORIX_DETECTOR_WEIGHTS",
        "ACADEMORIX_RFDETR_WEIGHTS",
        "HOME",
        "PATH",
        "PYTHONDONTWRITEBYTECODE",
      ].sort(),
    );
    // No weights key given: the generic detector's key (runner.ts), never a per-academy one.
    expect(seenEnv.ACADEMORIX_DETECTOR_WEIGHTS).toBe(GENERIC_WEIGHTS_KEY);
    // Wait for the cleanup that follows the hook.
    for (let i = 0; i < 50 && existsSync(video); i++) await new Promise((r) => setTimeout(r, 20));
    expect(existsSync(video)).toBe(false);
    await rm(dir, { recursive: true, force: true });
  });

  it("a failing worker fails the job through the hooks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vst-"));
    const video = join(dir, "match.mp4");
    await writeFile(video, "x");
    const runner = runnerFor("rfdetr", {
      allowed: true,
      files: { python: video, weights: video },
      spawner: async () => ({ code: 3 }),
    });
    const failed = await new Promise<string>((resolve) => {
      void runner.run(
        {
          jobId: "vjb_y",
          objectKey: "k",
          durationS: 10,
          analysisFps: 5,
          pitch: { lengthM: 105, widthM: 68 },
          detector: "rf-detr",
          videoPath: video,
        },
        { done: async () => resolve("done"), failed: async (c) => resolve(c) },
      );
    });
    expect(failed).toBe("worker_failed");
    await rm(dir, { recursive: true, force: true });
  });
});
