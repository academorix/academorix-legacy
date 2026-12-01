// Academorix file contract:
// Purpose: proves the rules of a match's tracking file (ADR 0080 decisions 1 to 3 and 10): what a recompute may report and must not read, what approval and a withdrawal drop, the job's spec and outputs, the checks on a rewrite's result, and when a pending rewrite runs, waits or deletes the whole file (fail closed).
// Boundary: pure.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { VIDEO_FAKE_TRACKING_RESULT_V1, type VideoTrackingResultV1 } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { academySwitchesFor } from "../modules/video_analysis/functions/kill-switch-rules.function";
import {
  allowedOutputNames,
  MATCH_KINDS,
  outputNamesRefusal,
} from "../modules/kind/functions/kind-jobs-rules.function";
import {
  afterRewrite,
  approvalDrops,
  asksTrackingFile,
  keepTracksFor,
  keptRecompute,
  MAX_REWRITE_ATTEMPTS,
  recomputeSpec,
  REWRITE_GRACE_MS,
  rewriteRefusal,
  rewriteSpec,
  rewriteStep,
  specIds,
  specOp,
  trackingOutputNames,
  withDrops,
} from "../modules/video_analysis/functions/tracking-rules";

const tracks = [
  { trackId: "t1", teamSide: "home", athleteId: null },
  { trackId: "t2", teamSide: "home", athleteId: "ath_P3" },
  { trackId: "t3", teamSide: "home", athleteId: null },
  { trackId: "t7", teamSide: "away", athleteId: null },
  { trackId: "t13", teamSide: "unknown", athleteId: null },
];

const rewrite = (trackIds: string[], dropped: string[]): VideoTrackingResultV1 => ({
  schemaVersion: 1,
  kind: "tracking",
  op: "rewrite",
  file: { rows: 10, trackIds, bytes: 100, sha256: "a".repeat(64) },
  metrics: [],
  windows: [],
  passEdges: [],
  togetherEdges: [],
  network: [],
  team: [],
  droppedTracks: dropped,
});

describe("what a recompute may report", () => {
  it("our side's tracks in review; after approval only the linked ones; never a dropped one", () => {
    expect(keepTracksFor(tracks, "home", false, [])).toEqual(["t1", "t2", "t3"]);
    expect(keepTracksFor(tracks, "home", true, [])).toEqual(["t2"]);
    expect(keepTracksFor(tracks, "home", false, ["t3"])).toEqual(["t1", "t2"]);
    expect(keepTracksFor(tracks, "away", false, [])).toEqual(["t7"]);
  });

  it("the spec names kept tracks only, drops everything else it must not read, and caps the events", () => {
    const spec = recomputeSpec("vtf_x", {
      keep: ["t2", "t1"],
      drop: ["t3", "t2", "ball"],
      periods: [{ index: 1, startMs: 0, endMs: 1000 }],
      events: [
        { kind: "pass", tMs: 10, trackId: "t2", receiverTrackId: "t3", outcome: "complete" },
        { kind: "pass", tMs: 20, trackId: "t1", receiverTrackId: "t2", outcome: "complete" },
        { kind: "sprint", tMs: 30, trackId: "t2", receiverTrackId: null, outcome: null },
        { kind: "face", tMs: 40, trackId: "t2", receiverTrackId: null, outcome: null },
        ...Array.from({ length: 3100 }, (_, i) => ({
          kind: "shot",
          tMs: 100 + i,
          trackId: "t2",
          receiverTrackId: null,
          outcome: null,
        })),
      ],
    });
    expect(spec.keepTracks).toEqual(["t1", "t2"]);
    expect(spec.dropTracks).toEqual(["ball", "t3"]);
    const events = Array.isArray(spec.events) ? spec.events : [];
    expect(events).toHaveLength(3000);
    // A receiver we do not keep is left out; sprints and unknown kinds are not sent.
    expect(events[0]).toEqual({ kind: "pass", tMs: 10, trackId: "t2", outcome: "complete" });
    expect(events[1]).toEqual({
      kind: "pass",
      tMs: 20,
      trackId: "t1",
      receiverTrackId: "t2",
      outcome: "complete",
    });
    expect(JSON.stringify(spec)).not.toMatch(/ath_|face|sprint/);
  });
});

describe("what leaves the file", () => {
  it("approval keeps only the ball and our consented players", () => {
    expect(approvalDrops(["ball", "t1", "t13", "t2", "t3", "t7"], ["t2"])).toEqual([
      "t1",
      "t13",
      "t3",
      "t7",
    ]);
    expect(withDrops(["t3"], ["t1", "t3", "ath_x"])).toEqual(["t1", "t3"]);
  });

  it("a rewrite asks for the file without the drop list; only then may it write a file", () => {
    const spec = rewriteSpec("vtf_x", ["t3", "t1", "t3"]);
    expect(spec).toEqual({ jobId: "vtf_x", op: "rewrite", dropTracks: ["t1", "t3"] });
    expect(specOp(spec)).toBe("rewrite");
    expect(specIds(spec, "dropTracks")).toEqual(["t1", "t3"]);
    expect([...trackingOutputNames(spec)].sort()).toEqual(["result.json", "tracking.parquet"]);
    expect([...trackingOutputNames({ op: "recompute" })]).toEqual(["result.json"]);
    // The worker protocol's own rule agrees (kind-jobs-rules.ts).
    expect(allowedOutputNames("tracking", spec).has("tracking.parquet")).toBe(true);
    expect(
      outputNamesRefusal("tracking", { op: "recompute" }, ["tracking.parquet"]),
    ).not.toBeNull();
    expect(allowedOutputNames("match", { trackingStore: true }).has("tracking.parquet")).toBe(true);
    expect(allowedOutputNames("match", {}).has("tracking.parquet")).toBe(false);
    expect(allowedOutputNames("highlights", { trackingStore: true }).has("tracking.parquet")).toBe(
      false,
    );
    expect(asksTrackingFile({ trackingStore: true })).toBe(true);
    expect(asksTrackingFile({ trackingStore: "yes" })).toBe(false);
    expect(MATCH_KINDS.includes("tracking")).toBe(true);
  });

  it("a rewrite's result must name every dropped track and hold none of them", () => {
    expect(rewriteRefusal(rewrite(["ball", "t2"], ["t1", "t3"]), ["t1", "t3"])).toBeNull();
    expect(rewriteRefusal(rewrite(["ball", "t2", "t3"], ["t1"]), ["t1", "t3"])).toBe(
      "invalid_result",
    );
    expect(rewriteRefusal(rewrite(["ball", "t2"], ["t1"]), ["t1", "t3"])).toBe("invalid_result");
    expect(rewriteRefusal({ ...VIDEO_FAKE_TRACKING_RESULT_V1.home }, [])).toBe("invalid_result");
  });

  it("drops added while a rewrite ran keep the file pending", () => {
    expect(afterRewrite(["t1", "t3"], ["t1", "t3"])).toEqual({ state: "stored", dropTracks: [] });
    expect(afterRewrite(["t1", "t3", "t4"], ["t1", "t3"])).toEqual({
      state: "rewrite_pending",
      dropTracks: ["t4"],
    });
  });
});

describe("a pending rewrite: run, wait, or delete the whole file (fail closed)", () => {
  const now = new Date("2026-11-29T10:00:00Z");
  const due = new Date(now.getTime() + REWRITE_GRACE_MS);
  const step = (over: Partial<Parameters<typeof rewriteStep>[0]>) =>
    rewriteStep({ dueAt: due, now, attempts: 0, open: false, runnerAvailable: true, ...over });

  it("submits while it can, waits for a running one", () => {
    expect(step({})).toBe("submit");
    expect(step({ open: true })).toBe("wait");
  });

  it("deletes the file past the deadline (even while a job runs), after three failures, or with no Doha job", () => {
    expect(step({ dueAt: now })).toBe("delete_overdue");
    expect(step({ dueAt: now, open: true })).toBe("delete_overdue");
    expect(step({ attempts: MAX_REWRITE_ATTEMPTS })).toBe("delete_failed");
    expect(step({ runnerAvailable: false })).toBe("delete_unavailable");
  });

  it("a tracking job answers the academy's video and data platform switches", () => {
    expect(academySwitchesFor("tracking", null)).toEqual([
      "video.analysis",
      "video.analysis.dataPlatform",
    ]);
  });
});

describe("what of a recompute is kept", () => {
  const sample = VIDEO_FAKE_TRACKING_RESULT_V1.home;
  const reported = [...new Set(sample.metrics.map((m) => m.trackId))].sort();

  it("everything for an unchanged keep set", () => {
    const kept = keptRecompute(sample, new Set(reported), reported);
    expect(kept.stale).toBe(false);
    expect(kept.metrics).toHaveLength(sample.metrics.length);
    expect(kept.team).toEqual(sample.team);
  });

  it("only the tracks still kept, and no team or network numbers when the keep set changed", () => {
    const keep = new Set(["t2"]);
    const kept = keptRecompute(sample, keep, reported);
    expect(kept.stale).toBe(true);
    expect(new Set(kept.metrics.map((m) => m.trackId))).toEqual(keep);
    expect(new Set(kept.windows.map((m) => m.trackId))).toEqual(keep);
    expect(kept.passEdges.every((e) => keep.has(e.fromTrackId) && keep.has(e.toTrackId))).toBe(
      true,
    );
    expect(kept.togetherEdges).toEqual([]);
    expect(kept.network).toEqual([]);
    expect(kept.team).toEqual([]);
  });
});
