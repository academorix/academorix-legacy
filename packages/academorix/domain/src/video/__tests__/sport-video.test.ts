import { describe, expect, it } from "vitest";

import fixtureJson from "../fixtures/result-v1.json";
import { parseVideoResult, VIDEO_PLAYER_STATS_METRICS, VIDEO_METRICS } from "../result-schema";
import {
  checkVideoCalibration,
  sportVideo,
  VIDEO_DEFAULT_CONFIG,
  videoLandmarks,
  videoVenueKey,
} from "../sport-video";
import { videoMetricDisplay } from "../wire";

describe("sportVideo", () => {
  it("answers the sport's own block, or the generic defaults", () => {
    expect(sportVideo("football").pitch).toEqual({ lengthM: 105, widthM: 68 });
    expect(sportVideo("football").sprintMps).toBeGreaterThan(sportVideo("football").highSpeedMps);
    expect(sportVideo("swimming")).toBe(VIDEO_DEFAULT_CONFIG);
    expect(sportVideo(null)).toBe(VIDEO_DEFAULT_CONFIG);
  });

  it("puts landmarks in metres on the given pitch", () => {
    const l = new Map(videoLandmarks("football").map((x) => [x.key, x]));
    expect(l.get("centre_spot")).toEqual({ key: "centre_spot", xM: 52.5, yM: 34 });
    expect(l.get("penalty_spot_right")).toEqual({ key: "penalty_spot_right", xM: 94, yM: 34 });
    expect(l.get("box_left_far")).toEqual({ key: "box_left_far", xM: 16.5, yM: 13.84 });
    const small = new Map(
      videoLandmarks("generic", { lengthM: 40, widthM: 20 }).map((x) => [x.key, x]),
    );
    expect(small.get("corner_near_right")).toEqual({ key: "corner_near_right", xM: 40, yM: 20 });
    expect(small.has("penalty_spot_left")).toBe(false);
  });
});

describe("checkVideoCalibration", () => {
  const four = [
    { landmark: "corner_far_left", u: 0.1, v: 0.3 },
    { landmark: "corner_far_right", u: 0.9, v: 0.3 },
    { landmark: "corner_near_right", u: 1, v: 0.9 },
    { landmark: "corner_near_left", u: 0, v: 0.9 },
  ];

  it("accepts four corners", () => {
    expect(checkVideoCalibration("football", four)).toBeNull();
  });

  it("accepts every landmark the sport defines (football has more than twelve)", () => {
    const all = videoLandmarks("football");
    expect(all.length).toBeGreaterThan(12);
    // The pitch seen from one side: a plane map of the metres into shares of the picture.
    const points = all.map((l) => {
      const w = 1 + 0.002 * l.xM - 0.003 * l.yM;
      return {
        landmark: l.key,
        u: (0.05 + 0.008 * l.xM + 0.001 * l.yM) / w,
        v: (0.05 + 0.002 * l.xM + 0.008 * l.yM) / w,
      };
    });
    expect(points.every((p) => p.u >= 0 && p.u <= 1 && p.v >= 0 && p.v <= 1)).toBe(true);
    expect(checkVideoCalibration("football", points)).toBeNull();
  });

  it("refuses too few, repeated, unknown, outside or collinear points", () => {
    expect(checkVideoCalibration("football", four.slice(0, 3))).toMatch(/four/);
    expect(checkVideoCalibration("football", [...four.slice(0, 3), four[0]!])).toMatch(/once/);
    expect(
      checkVideoCalibration("generic", [
        ...four.slice(0, 3),
        { landmark: "penalty_spot_left", u: 0.5, v: 0.5 },
      ]),
    ).toMatch(/Unknown/);
    expect(
      checkVideoCalibration("football", [...four.slice(0, 3), { ...four[3]!, u: 1.2 }]),
    ).toMatch(/outside/);
    const line = [
      { landmark: "corner_far_left", u: 0.1, v: 0.3 },
      { landmark: "halfway_far", u: 0.5, v: 0.3 },
      { landmark: "corner_far_right", u: 0.9, v: 0.3 },
      { landmark: "centre_spot", u: 0.5, v: 0.31 },
    ];
    expect(checkVideoCalibration("football", line)).toMatch(/one line/);
  });

  it("keys venues by their normalised name", () => {
    expect(videoVenueKey("  Pitch   2 ")).toBe("pitch 2");
  });
});

describe("player stats in the result schema", () => {
  const base = structuredClone(fixtureJson) as unknown as {
    tracks: { trackId: string }[];
    metrics: unknown[];
  } & Record<string, unknown>;

  it("the new metrics are part of the closed list and display in minutes / counts", () => {
    for (const m of VIDEO_PLAYER_STATS_METRICS) expect(VIDEO_METRICS).toContain(m);
    expect(videoMetricDisplay("minutes_on_pitch", 41.6)).toEqual({
      value: 42,
      unit: "min",
      decimals: 0,
    });
  });

  it("accepts heat maps and the rfdetr runner, refuses a wrong grid or an unknown track", () => {
    const t = base.tracks[0]!.trackId;
    const ok = {
      ...base,
      runner: "rfdetr",
      heatmaps: [{ trackId: t, cols: 2, rows: 2, cells: [500, 250, 250, 0] }],
    };
    expect(parseVideoResult(ok).ok).toBe(true);
    const wrong = { ...ok, heatmaps: [{ trackId: t, cols: 2, rows: 2, cells: [1000] }] };
    expect(parseVideoResult(wrong)).toMatchObject({ ok: false });
    const unknown = {
      ...ok,
      heatmaps: [{ trackId: "t999", cols: 2, rows: 2, cells: [0, 0, 0, 0] }],
    };
    expect(parseVideoResult(unknown)).toMatchObject({ ok: false });
    const extra = {
      ...ok,
      heatmaps: [{ trackId: t, cols: 2, rows: 2, cells: [0, 0, 0, 0], image: "x" }],
    };
    expect(parseVideoResult(extra)).toMatchObject({ ok: false });
  });
});
