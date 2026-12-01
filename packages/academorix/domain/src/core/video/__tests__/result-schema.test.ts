import { describe, expect, it } from "vitest";

import fixtureJson from "../fixtures/result-v1.json";
import { VIDEO_FAKE_RESULT_V1 } from "../fixtures/result-v1";
import {
  parseVideoResult,
  VIDEO_FAMILY_CONFIDENCE,
  VIDEO_METRICS,
  videoConfident,
  VideoResultV1,
} from "../result-schema";

/*
 * The shared fixture (`fixtures/result-v1.json`) is the worker's fake pipeline output; pytest
 * (`workers/academorix/vision-worker/src/worker/__tests__/schema_fixture_test.py`) checks the same file against the
 * pydantic mirror. Here: zod accepts it, its TS mirror is equal, and nothing outside the schema
 * (a face crop, an embedding, an athlete id) gets through.
 */

// The JSON file itself (not its TS mirror), cloned so no test mutates the module's copy.
const fixture = structuredClone(fixtureJson) as unknown as Record<string, unknown>;

const withExtra = (path: "root" | "track" | "metric", extra: Record<string, unknown>) => {
  const copy = structuredClone(fixture) as {
    tracks: Record<string, unknown>[];
    metrics: Record<string, unknown>[];
  } & Record<string, unknown>;
  if (path === "root") Object.assign(copy, extra);
  if (path === "track") Object.assign(copy.tracks[0]!, extra);
  if (path === "metric") Object.assign(copy.metrics[0]!, extra);
  return copy;
};

describe("VideoResultV1 over the shared fixture", () => {
  it("accepts the fixture the worker wrote", () => {
    const r = VideoResultV1.safeParse(fixture);
    expect(r.success, r.success ? "" : JSON.stringify(r.error.issues[0])).toBe(true);
  });

  it("the TS mirror the fake runner returns is the JSON fixture", () => {
    expect(VIDEO_FAKE_RESULT_V1).toEqual(fixture);
  });

  it("the fixture has the shape the review screens rely on", () => {
    const r = VideoResultV1.parse(fixture);
    expect(r.runner).toBe("fake");
    expect(r.tracks.filter((t) => t.role !== "referee")).toHaveLength(12);
    // #14 and #6 are read with low confidence: the coach confirms them.
    const low = r.tracks.filter((t) => t.shirtNumber !== null && t.shirtNumberConfidence < 0.7);
    expect(low.map((t) => t.shirtNumber).sort()).toEqual([14, 6]);
    // The occluded player's metrics fall under the family threshold.
    const six = r.tracks.find((t) => t.teamSide === "home" && t.shirtNumber === 6)!;
    expect(
      r.metrics
        .filter((m) => m.trackId === six.trackId)
        .every((m) => !videoConfident(m.confidence)),
    ).toBe(true);
    for (const m of r.metrics) expect(VIDEO_METRICS).toContain(m.metric);
  });

  it("refuses any field outside the schema (no face data, crops or athlete ids)", () => {
    for (const bad of [
      withExtra("root", { frames: ["…"] }),
      withExtra("track", { faceEmbedding: [0.1, 0.2] }),
      withExtra("track", { crop: "data:image/png;base64,AAAA" }),
      withExtra("track", { athleteId: "ath_x" }),
      withExtra("metric", { athleteName: "Omar" }),
    ])
      expect(parseVideoResult(bad).ok).toBe(false);
  });

  it("refuses a face, crop, embedding, image or frame at every level of the result", () => {
    const names = [
      "faceEmbedding",
      "face",
      "crop",
      "embedding",
      "image",
      "frame",
      "thumbnail",
      "photo",
    ];
    const levels: [string, (r: Record<string, unknown>) => Record<string, unknown> | undefined][] =
      [
        ["root", (r) => r],
        ["pitch", (r) => r.pitch as Record<string, unknown>],
        ["track", (r) => (r.tracks as Record<string, unknown>[])[0]],
        ["event", (r) => (r.events as Record<string, unknown>[])[0]],
        ["metric", (r) => (r.metrics as Record<string, unknown>[])[0]],
        ["heatmap", (r) => (r.heatmaps as Record<string, unknown>[] | undefined)?.[0]],
        ["path", (r) => (r.paths as Record<string, unknown>[] | undefined)?.[0]],
      ];
    let checked = 0;
    for (const [level, pick] of levels)
      for (const name of names) {
        const copy = structuredClone(fixture) as Record<string, unknown>;
        const at = pick(copy);
        if (!at) continue; // the fixture has no heat maps or paths at this level
        at[name] = "x";
        expect({ level, name, ok: parseVideoResult(copy).ok }).toEqual({ level, name, ok: false });
        checked++;
      }
    // Every level the result schema has (root, pitch, track, event, metric) was exercised.
    expect(checked).toBeGreaterThanOrEqual(5 * names.length);
  });

  it("refuses dangling track references and out-of-range values", () => {
    const dangling = structuredClone(fixture) as { metrics: { trackId: string }[] };
    dangling.metrics[0]!.trackId = "t999";
    expect(parseVideoResult(dangling)).toMatchObject({ ok: false });
    const conf = structuredClone(fixture) as { events: { confidence: number }[] };
    conf.events[0]!.confidence = 1.5;
    expect(parseVideoResult(conf).ok).toBe(false);
    expect(parseVideoResult({ ...fixture, schemaVersion: 2 }).ok).toBe(false);
    expect(parseVideoResult(null).ok).toBe(false);
  });

  it("the family threshold is 0.7, inclusive", () => {
    expect(VIDEO_FAMILY_CONFIDENCE).toBe(0.7);
    expect(videoConfident(0.7)).toBe(true);
    expect(videoConfident(0.69)).toBe(false);
  });
});

describe("VideoResultV1 paths (video.studioMoment)", () => {
  const withPaths = (edit: (p: { trackId: string; stepMs: number; xy: unknown[] }[]) => void) => {
    const copy = structuredClone(fixture) as {
      paths: { trackId: string; stepMs: number; xy: unknown[] }[];
    } & Record<string, unknown>;
    edit(copy.paths);
    return parseVideoResult(copy);
  };

  it("the fixture's paths parse: one per track and the ball", () => {
    const r = VideoResultV1.parse(fixture);
    expect(r.paths!.map((p) => p.trackId)).toEqual([...r.tracks.map((t) => t.trackId), "ball"]);
  });

  it("refuses an unknown track, a duplicate, half a point, an odd length and a path past the end", () => {
    expect(withPaths((p) => (p[0]!.trackId = "t999")).ok).toBe(false);
    expect(withPaths((p) => p.push(structuredClone(p.at(-1)!))).ok).toBe(false);
    expect(withPaths((p) => (p[0]!.xy[0] = null)).ok).toBe(false);
    expect(withPaths((p) => p[0]!.xy.push(1)).ok).toBe(false);
    expect(withPaths((p) => p[0]!.xy.push(1, 1, 1, 1)).ok).toBe(false);
    expect(withPaths((p) => Object.assign(p[0]!, { crop: "x" })).ok).toBe(false);
  });
});
