// Academorix file contract:
// Purpose: proves goals and saves end to end in the service: a detected goal or save is stored as a guess below the family floor, the coach adds or confirms one, and approval turns only those into the player's goals / saves for development.
// Boundary: encore test world of video-analysis with a stub runner (synthetic result, no footage); no provider is called; development readings carry no detection the coach did not confirm.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import {
  VIDEO_FAKE_RESULT_V1,
  VIDEO_FAMILY_CONFIDENCE,
  VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE,
  type VideoResultV1,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { MetricReadingRow } from "../../../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../academorix/development/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import { coachedFixture } from "../services/access.service";
import { VideoPlayerMetricRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { startWorkflow } from "../services/pipeline.service";
import type { VideoJobRunner } from "../services/runner.service";
import {
  asRealEngineResult,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../__tests__/test-world";

/*
 * Goals and saves (G-10, ACA-853), Encore test. The worker's goal / save events and counts are
 * guesses: stored capped below the family floor whatever the worker sent. The coach adds a goal the
 * run missed and confirms a detected save (a correction that keeps the kind); a detected goal the
 * coach never confirmed stays a guess. At approval the player's goals and saves are counted from the
 * confirmed and added events only, and only those reach development.
 */

let w: VideoWorld;
let matchId = "";
let track = "";
const as = () => ({ authData: w.coach });
const coach = () => ({ ...w.coach, tenantID: w.tenantId });

/** A runner that answers at once with the given result (the fake's name, so it meters as fake). */
const stubRunner = (result: unknown): VideoJobRunner => ({
  name: "fake",
  needsLocalVideo: false,
  run: () => Promise.resolve({ kind: "done", result }),
});

/** The fixture result plus a detected goal and save on `trackId`, sent over-confident on purpose. */
function withGoalAndSave(trackId: string): VideoResultV1 {
  const r: VideoResultV1 = structuredClone(VIDEO_FAKE_RESULT_V1);
  r.events.push({ kind: "goal", tMs: 3000, trackId, xM: 0.5, yM: 20, confidence: 0.95 });
  r.events.push({ kind: "save", tMs: 4000, trackId, xM: 1, yM: 20, confidence: 0.9 });
  r.metrics.push({ trackId, metric: "goals", value: 1, confidence: 0.95 });
  r.metrics.push({ trackId, metric: "saves", value: 1, confidence: 0.9 });
  return r;
}

beforeAll(async () => {
  w = await videoWorld("vgs");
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
  const ids = await video_analysis.matchIdentities({ id: matchId }, as());
  const t = ids.identities.find((x) => x.suggestedAthleteId === w.p[3]);
  if (!t) throw new Error("no track suggested for P3 (jersey 4)");
  track = t.trackId;
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("goals and saves", () => {
  it("a detected goal or save is stored as a guess below the family floor", async () => {
    const fixture = await coachedFixture(coach(), w.fixtureId);
    await startWorkflow(coach(), matchId, fixture, stubRunner(withGoalAndSave(track)));
    const t = await video_analysis.videoEvents({ id: matchId }, as());
    const guesses = t.events.filter((e) => e.kind === "goal" || e.kind === "save");
    expect(guesses.map((e) => e.kind).sort()).toEqual(["goal", "save"]);
    for (const e of guesses) {
      expect(e.source).toBe("detected");
      expect(e.confidence).toBeLessThanOrEqual(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE);
      expect(e.confidence).toBeLessThan(VIDEO_FAMILY_CONFIDENCE);
    }
    const counts = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoPlayerMetricRow, {
        matchId,
        metric: { $in: ["goals", "saves"] },
      }),
    );
    expect(counts).toHaveLength(2);
    for (const c of counts) expect(c.confidence).toBeLessThan(VIDEO_FAMILY_CONFIDENCE);
  });

  it("the coach adds a goal and confirms the save; approval counts only those", async () => {
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: track, athleteId: w.p[3]! },
      as(),
    );
    const added = await video_analysis.addVideoEvent(
      {
        idempotencyKey: idem(),
        id: matchId,
        kind: "goal",
        tMs: 6000,
        trackId: track,
        xM: 1,
        yM: 20,
      },
      as(),
    );
    expect(added).toMatchObject({ kind: "goal", confidence: 1, source: "coach_added" });
    const save = (await video_analysis.videoEvents({ id: matchId }, as())).events.find(
      (e) => e.kind === "save",
    )!;
    const confirmed = await video_analysis.updateVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: save.id, kind: "save" },
      as(),
    );
    expect(confirmed).toMatchObject({ kind: "save", confidence: 1, source: "coach_corrected" });

    // The stub answers as the demo engine, whose sample never reaches development: this result
    // stands for a real engine's.
    await asRealEngineResult(w.tenantId, matchId);
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());

    const counts = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoPlayerMetricRow, {
        matchId,
        trackId: track,
        metric: { $in: ["goals", "saves"] },
      }),
    );
    // One goal (the coach's; the detected one was never confirmed) and one save, both certain.
    expect(counts.map((c) => [c.metric, c.value, c.confidence]).sort()).toEqual([
      ["goals", 1, 1],
      ["saves", 1, 1],
    ]);
    const readings = await withTenant(await devOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(MetricReadingRow, {
        athleteId: w.p[3],
        source: "video",
        metricKey: { $in: ["video.goals", "video.saves"] },
      }),
    );
    expect(readings.map((r) => [r.metricKey, r.value]).sort()).toEqual([
      ["video.goals", 1],
      ["video.saves", 1],
    ]);
  });
});
