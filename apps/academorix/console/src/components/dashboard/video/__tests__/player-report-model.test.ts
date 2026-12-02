// Academorix file contract:
// Purpose: pins the Players tab's pure rules: the roster split, the numbers in reading order and the shared / held split.
// Boundary: pure functions only; no React, no network.
// Runtime: node --test
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoIdentities } from "@academorix/api";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  REPORT_BALL,
  REPORT_NUMBERS,
  reportNumbers,
  reportRoster,
  shareSplit,
} from "../player-report-model";

const m = (metric: string, value: number, confidence: number, confident = confidence >= 0.7) => ({
  metric,
  value,
  confidence,
  confident,
});
const who = (trackId: string, over: Record<string, unknown> = {}) => ({
  trackId,
  teamSide: "home" as const,
  role: "player" as const,
  shirtNumber: Number(trackId.slice(1)),
  numberConfidence: 0.9,
  avgXM: 0,
  avgYM: 0,
  ours: true,
  athleteId: null,
  athleteName: null,
  suggestedAthleteId: null,
  suggestedName: null,
  confirmed: false,
  metrics: [],
  heatmap: null,
  ...over,
});
const data = (identities: unknown[], notConsented = 0) =>
  ({ identities, notConsented }) as unknown as Pick<VideoIdentities, "identities" | "notConsented">;

describe("reportRoster", () => {
  it("splits confirmed players from the ones still to confirm, by shirt number, and counts the unconsented", () => {
    const r = reportRoster(
      data(
        [
          who("t9", {
            confirmed: true,
            athleteId: "ath_1",
            athleteName: "Yousef",
            metrics: [m("minutes_on_pitch", 50, 0.9)],
          }),
          who("t7", { confirmed: true, athleteId: "ath_2", athleteName: "Zayd" }),
          who("t3", { suggestedName: "Faris" }),
          who("t4", { ours: false }),
          who("t5", { role: "referee" }),
          who("t6", { shirtNumber: null }),
        ],
        2,
      ),
    );
    assert.deepEqual(
      r.readable.map((x) => x.athleteName),
      ["Zayd", "Yousef"],
    );
    assert.equal(r.readable[1]?.minutes, 50);
    assert.deepEqual(
      r.toConfirm.map((x) => x.trackId),
      ["t3", "t6"],
    );
    assert.equal(r.toConfirm[0]?.suggestedName, "Faris");
    assert.equal(r.notConsented, 2);
  });
  it("treats a confirmed track with no athlete as still to confirm", () => {
    const r = reportRoster(data([who("t2", { confirmed: true, athleteId: null })]));
    assert.equal(r.readable.length, 0);
    assert.equal(r.toConfirm.length, 1);
  });
});

describe("reportNumbers and shareSplit", () => {
  const metrics = [
    m("sprints", 9, 0.9),
    m("distance_m", 3100, 0.91),
    m("high_speed_distance_m", 420, 0.64),
    m("passes", 14, 0.78),
  ];
  it("lists only measured metrics, in the asked order, with the server's shared word", () => {
    const n = reportNumbers(metrics, REPORT_NUMBERS);
    assert.deepEqual(
      n.map((x) => x.metric),
      ["distance_m", "sprints", "high_speed_distance_m"],
    );
    assert.equal(n[2]?.shared, false);
    assert.deepEqual(
      reportNumbers(metrics, REPORT_BALL).map((x) => x.metric),
      ["passes"],
    );
  });
  it("counts what reaches the family and what is held back", () => {
    assert.deepEqual(shareSplit(reportNumbers(metrics, REPORT_NUMBERS)), { shared: 2, held: 1 });
    assert.deepEqual(shareSplit([]), { shared: 0, held: 0 });
  });
});
