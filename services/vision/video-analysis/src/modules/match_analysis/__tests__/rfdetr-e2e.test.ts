import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, describe, expect, it } from "vitest";
import { config, development, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  DevEnrollmentRow,
  MetricReadingRow,
  SuggestionRow,
} from "../../../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../academorix/development/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import { LOCAL_WORKER } from "../services/runner.service";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * Opt-in end to end on a developer machine: job API → the real worker (runner "rfdetr":
 * RF-DETR + ByteTrack + PaddleOCR in ~/.cache/academorix/video-venv) → results → coach review →
 * development readings and suggestions. Skipped unless the venv, the fine-tuned weights and the
 * adult-football sample (~/.cache/academorix/video-samples/sample-adult-football-17s.mp4, licence
 * next to it) are all on this machine. Normal runs keep the fake runner. The run's figures are
 * written next to the sample as `last-encore-e2e.json`.
 */

const SAMPLE = join(homedir(), ".cache/academorix/video-samples/sample-adult-football-17s.mp4");
const READY =
  existsSync(LOCAL_WORKER.python) && existsSync(LOCAL_WORKER.weights) && existsSync(SAMPLE);

let w: VideoWorld;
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

afterAll(async () => {
  if (!READY) return;
  await setRunner(null);
  for (const k of ["video.analysis", "video.analysis.playerStats", "video.analysis.calibration"])
    await setTenantFlag(w.tenantId, k, null);
});

describe.skipIf(!READY)("runner rfdetr end to end (opt-in)", () => {
  it(
    "uploads the sample, runs the real worker, reviews and approves",
    async () => {
      w = await videoWorld("vrf");
      for (const k of [
        "video.analysis",
        "video.analysis.playerStats",
        "video.analysis.calibration",
      ])
        await setTenantFlag(w.tenantId, k, true);
      await setRunner("rfdetr");
      const m = await video_analysis.createVideoMatch(
        { idempotencyKey: idem(), fixtureId: w.fixtureId },
        as(),
      );
      // The sample's camera, marked roughly by hand (indicative metres only).
      await video_analysis.setMatchCalibration(
        {
          idempotencyKey: idem(),
          id: m.id,
          points: [
            { landmark: "corner_far_left", u: 150 / 1920, v: 752 / 1080 },
            { landmark: "halfway_far", u: 1150 / 1920, v: 722 / 1080 },
            { landmark: "centre_spot", u: 1150 / 1920, v: 770 / 1080 },
            { landmark: "penalty_spot_left", u: 560 / 1920, v: 792 / 1080 },
          ],
        },
        as(),
      );
      const bytes = await readFile(SAMPLE);
      const up = await video_analysis.requestMatchUpload(
        {
          idempotencyKey: idem(),
          id: m.id,
          name: "sample.mp4",
          mime: "video/mp4",
          sizeBytes: bytes.length,
        },
        as(),
      );
      for (const p of up.parts) {
        const start = (p.partNumber - 1) * up.partSize;
        const res = await storeUpload(
          tokenOf(p.url),
          "video/mp4",
          bytes.subarray(start, start + p.sizeBytes),
        );
        expect(res.status).toBe(200);
      }
      const started = Date.now();
      let view = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
      expect(view.job?.runner).toBe("rfdetr");
      while (view.status === "processing" && Date.now() - started < 20 * 60_000) {
        await new Promise((r) => setTimeout(r, 2000));
        view = await video_analysis.videoMatch({ id: m.id }, as());
      }
      const wallS = (Date.now() - started) / 1000;
      expect(view.status, `job ${JSON.stringify(view.job)}`).toBe("review");

      const ids = await video_analysis.matchIdentities({ id: m.id }, as());
      const ours = ids.identities.filter((t) => t.ours);
      expect(ours.length).toBeGreaterThan(0);
      // Seed two earlier matches of top speed for P3 so a third makes a card suggestion. Pick the
      // track whose top speed is most confident: only a number at or above the family threshold
      // (0.7) becomes a development reading, and a short fragment never gets there.
      const topConfidence = (t: (typeof ours)[number]) =>
        t.metrics.find((x) => x.metric === "top_speed_mps")?.confidence ?? -1;
      const pick = ours.reduce((best, t) => (topConfidence(t) > topConfidence(best) ? t : best));
      await video_analysis.setTrackIdentity(
        { idempotencyKey: idem(), id: m.id, trackId: pick.trackId, athleteId: w.p[3]! },
        as(),
      );
      for (const [i, v] of [6.8, 7.0].entries())
        // Earlier kick-offs, a week apart.
        await development
          .recordVideoMeasurements(
            {
              matchId: newPublicId("videoMatch"),
              sportKey: "football",
              teamId: w.u10.id,
              measuredAt: new Date(Date.now() - (i + 2) * 7 * 86_400_000).toISOString(),
              athletes: [
                {
                  athleteId: w.p[3]!,
                  metrics: [{ metric: "top_speed_mps", value: v, confidence: 0.9 }],
                },
              ],
            },
            as(),
          )
          .catch(() => undefined);
      // A card to suggest against (a suggestion moves an existing rating), as a coach's
      // assessment would have set it.
      const enrollment = await withTenant(await devOrm(), { tenantID: w.tenantId }, (em) =>
        em.findOneOrFail(
          DevEnrollmentRow,
          { athleteId: w.p[3] as never, teamId: w.u10.id as never },
          { filters: { scope: false } },
        ),
      );
      await development.saveAssessment(
        { idempotencyKey: idem(), enrollmentId: enrollment.id, values: { pac: 50, sho: 45 } },
        { authData: w.owner },
      );
      await video_analysis.approveMatch({ idempotencyKey: idem(), id: m.id }, as());
      const dev = await withTenant(await devOrm(), { tenantID: w.tenantId }, async (em) => ({
        readings: (
          await em.find(MetricReadingRow, { athleteId: w.p[3] as never, source: "video" })
        ).map((r) => `${r.metricKey}=${r.value}`),
        suggestions: (
          await em.find(SuggestionRow, { athleteId: w.p[3] as never, source: "video" })
        ).map((s) => `${s.attribute} ${s.fromValue}->${s.toValue}`),
      }));
      await writeFile(
        join(homedir(), ".cache/academorix/video-samples/last-encore-e2e.json"),
        JSON.stringify(
          {
            wallS,
            job: view.job,
            tracks: ids.identities.length,
            ours: ours.length,
            withNumber: ids.identities.filter((t) => t.shirtNumber !== null).length,
            picked: { trackId: pick.trackId, metrics: pick.metrics, heatmap: !!pick.heatmap },
            dev,
          },
          null,
          2,
        ),
      );
      expect(view.job?.status).toBe("succeeded");
      // The approved match is the third top-speed reading: a pending PlayerCard suggestion
      // (source video) waits for the coach, as the wearable ones do.
      expect(dev.readings.filter((r) => r.startsWith("video.top_speed_mps=")).length).toBe(3);
      expect(dev.suggestions.length).toBeGreaterThan(0);
    },
    25 * 60_000,
  );
});
