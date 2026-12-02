import { describe, expect, it } from "vitest";

import { VIDEO_FAKE_RESULT_V1 } from "../fixtures/result-v1";
import awayJson from "../fixtures/tracking-result-v1-away.json";
import homeJson from "../fixtures/tracking-result-v1-home.json";
import { VIDEO_FAKE_TRACKING_RESULT_V1 } from "../fixtures/tracking-result-v1";
import { isVideoSeasonKey, parseVideoTrackingResult, videoSeasonKey } from "../tracking";

const fixture = (side: "home" | "away"): unknown => (side === "home" ? homeJson : awayJson);

const recompute = () => structuredClone(VIDEO_FAKE_TRACKING_RESULT_V1.home);

describe("the tracking result (ADR 0080)", () => {
  it("reads both shared fixtures, and the mirror equals the JSON the worker wrote", () => {
    for (const side of ["home", "away"] as const) {
      const r = parseVideoTrackingResult(fixture(side));
      expect(r.ok).toBe(true);
      expect(VIDEO_FAKE_TRACKING_RESULT_V1[side]).toEqual(fixture(side));
    }
  });

  it("speaks for one side of the shared fake match, by its track ids", () => {
    for (const side of ["home", "away"] as const) {
      const ours = new Set(
        VIDEO_FAKE_RESULT_V1.tracks
          .filter((t) => t.teamSide === side && t.role !== "referee")
          .map((t) => t.trackId),
      );
      const r = VIDEO_FAKE_TRACKING_RESULT_V1[side];
      expect(new Set(r.metrics.map((m) => m.trackId))).toEqual(ours);
      for (const e of r.passEdges) {
        expect(ours.has(e.fromTrackId) && ours.has(e.toTrackId)).toBe(true);
      }
    }
  });

  it("refuses any field outside the schema: an athlete id, a name, an embedding", () => {
    const base = recompute();
    const bad: unknown[] = [
      { ...base, athleteId: "ath_1" },
      { ...base, metrics: [{ ...base.metrics[0], name: "Sara" }] },
      { ...base, windows: [{ ...base.windows[0], embedding: [0.1, 0.2] }] },
      { ...base, file: { ...base.file, url: "https://x" } },
      { ...base, metrics: [{ ...base.metrics[0], trackId: "ath_1" }] },
      { ...base, metrics: [{ ...base.metrics[0], metric: "face_score" }] },
      { ...base, schemaVersion: 2 },
      { ...base, kind: "match" },
    ];
    for (const raw of bad) expect(parseVideoTrackingResult(raw).ok).toBe(false);
  });

  it("refuses unsorted file ids, a pair written the wrong way round and out-of-range numbers", () => {
    const base = recompute();
    expect(
      parseVideoTrackingResult({ ...base, file: { ...base.file, trackIds: ["t2", "t1"] } }).ok,
    ).toBe(false);
    expect(
      parseVideoTrackingResult({
        ...base,
        togetherEdges: [{ aTrackId: "t3", bTrackId: "t2", period: 0, seconds: 4 }],
      }).ok,
    ).toBe(false);
    expect(
      parseVideoTrackingResult({ ...base, metrics: [{ ...base.metrics[0], confidence: 1.5 }] }).ok,
    ).toBe(false);
    expect(
      parseVideoTrackingResult({ ...base, passEdges: [{ ...base.passEdges[0], count: 0 }] }).ok,
    ).toBe(false);
  });

  it("a rewrite returns the new file only, without any track it dropped", () => {
    const file = { rows: 10, trackIds: ["ball", "t1"], bytes: 100, sha256: "a".repeat(64) };
    const ok = parseVideoTrackingResult({
      schemaVersion: 1,
      kind: "tracking",
      op: "rewrite",
      file,
      droppedTracks: ["t2"],
    });
    expect(ok.ok).toBe(true);
    expect(
      parseVideoTrackingResult({
        schemaVersion: 1,
        kind: "tracking",
        op: "rewrite",
        file: { ...file, trackIds: ["ball", "t1", "t2"] },
        droppedTracks: ["t2"],
      }).ok,
    ).toBe(false);
    expect(
      parseVideoTrackingResult({
        schemaVersion: 1,
        kind: "tracking",
        op: "rewrite",
        file,
        droppedTracks: ["t2"],
        metrics: recompute().metrics.slice(0, 1),
      }).ok,
    ).toBe(false);
    expect(parseVideoTrackingResult({ ...recompute(), droppedTracks: ["t9"] }).ok).toBe(false);
  });
});

describe("the season a match counts in", () => {
  it("runs from July to June, in UTC", () => {
    expect(videoSeasonKey(new Date("2026-09-01T10:00:00Z"))).toBe("2026/27");
    expect(videoSeasonKey(new Date("2026-07-01T00:00:00Z"))).toBe("2026/27");
    expect(videoSeasonKey(new Date("2026-06-30T23:59:59Z"))).toBe("2025/26");
    expect(videoSeasonKey(new Date("2027-01-15T00:00:00Z"))).toBe("2026/27");
    expect(videoSeasonKey(new Date("2099-12-31T00:00:00Z"))).toBe("2099/00");
    expect(isVideoSeasonKey("2026/27")).toBe(true);
    expect(isVideoSeasonKey("2026-27")).toBe(false);
  });
});
