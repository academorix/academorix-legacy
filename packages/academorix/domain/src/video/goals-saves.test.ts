import { describe, expect, it } from "vitest";

import {
  confirmedGoalSaveMetrics,
  VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE,
  videoCountedFromConfirmed,
  videoDetectedConfidence,
  videoEventNeedsCheck,
  videoNeedsCoachConfirm,
  type ReviewedEvent,
} from "./goals-saves";
import { planHighlightClips } from "./highlights";
import {
  parseVideoResult,
  VIDEO_EVENT_KINDS,
  VIDEO_FAMILY_CONFIDENCE,
  VIDEO_METRICS,
  videoConfident,
} from "./result-schema";
import { VIDEO_FAKE_RESULT_V1 } from "./fixtures/result-v1";
import { VIDEO_METRIC_DISPLAY } from "./wire";

/*
 * Goals and saves (G-10, ACA-853): both are event kinds and per-player numbers; a detection is a
 * guess below the family floor; only what a coach confirmed or added counts at approval, and a
 * confirmed one makes a highlight clip while a detection alone never does.
 */

const ev = (
  kind: string,
  trackId: string | null,
  source: "detected" | "coach_corrected" | "coach_added" = "detected",
): ReviewedEvent => ({ kind, trackId, source });

describe("kinds and metrics", () => {
  it("goal and save are event kinds and goals / saves are metrics with a display", () => {
    expect(VIDEO_EVENT_KINDS).toEqual(expect.arrayContaining(["goal", "save"]));
    // The first kind stays the timeline's default for a new event.
    expect(VIDEO_EVENT_KINDS[0]).toBe("sprint");
    expect(VIDEO_METRICS).toEqual(expect.arrayContaining(["goals", "saves"]));
    expect(VIDEO_METRIC_DISPLAY.goals).toEqual({ unit: "count", factor: 1, decimals: 0 });
    expect(VIDEO_METRIC_DISPLAY.saves).toEqual({ unit: "count", factor: 1, decimals: 0 });
  });

  it("a result may carry a goal, a save and their counts", () => {
    const r = structuredClone(VIDEO_FAKE_RESULT_V1) as unknown as {
      events: {
        kind: string;
        tMs: number;
        trackId: string | null;
        xM: number;
        yM: number;
        confidence: number;
      }[];
      metrics: { trackId: string; metric: string; value: number; confidence: number }[];
      tracks: { trackId: string }[];
    };
    const t = r.tracks[0]!.trackId;
    r.events.push({ kind: "goal", tMs: 1000, trackId: t, xM: 0, yM: 20, confidence: 0.5 });
    r.events.push({ kind: "save", tMs: 2000, trackId: t, xM: 1, yM: 20, confidence: 0.4 });
    r.metrics.push({ trackId: t, metric: "goals", value: 1, confidence: 0.5 });
    r.metrics.push({ trackId: t, metric: "saves", value: 1, confidence: 0.4 });
    expect(parseVideoResult(r).ok).toBe(true);
  });
});

describe("a detection is a guess", () => {
  it("the cap stays below the family floor", () => {
    expect(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE).toBeLessThan(VIDEO_FAMILY_CONFIDENCE);
    expect(videoConfident(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE)).toBe(false);
  });

  it("caps goal and save events and the goals / saves counts, and nothing else", () => {
    expect(videoDetectedConfidence("goal", 0.95)).toBe(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE);
    expect(videoDetectedConfidence("save", 0.8)).toBe(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE);
    expect(videoDetectedConfidence("goals", 0.9)).toBe(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE);
    expect(videoDetectedConfidence("saves", 0.9)).toBe(VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE);
    expect(videoDetectedConfidence("goal", 0.3)).toBe(0.3);
    expect(videoDetectedConfidence("shot", 0.9)).toBe(0.9);
    expect(videoDetectedConfidence("shots", 0.9)).toBe(0.9);
  });

  it("only a detected goal or save asks the coach for a check", () => {
    expect(videoNeedsCoachConfirm("goal")).toBe(true);
    expect(videoNeedsCoachConfirm("shot")).toBe(false);
    expect(videoCountedFromConfirmed("saves")).toBe(true);
    expect(videoCountedFromConfirmed("shots")).toBe(false);
    expect(videoEventNeedsCheck(ev("goal", "t2"))).toBe(true);
    expect(videoEventNeedsCheck(ev("save", "t1"))).toBe(true);
    expect(videoEventNeedsCheck(ev("goal", "t2", "coach_corrected"))).toBe(false);
    expect(videoEventNeedsCheck(ev("goal", "t2", "coach_added"))).toBe(false);
    expect(videoEventNeedsCheck(ev("shot", "t2"))).toBe(false);
  });
});

describe("confirmedGoalSaveMetrics", () => {
  it("counts the track's confirmed and added goals and saves, confidence 1", () => {
    const events = [
      ev("goal", "t2", "coach_corrected"),
      ev("goal", "t2", "coach_added"),
      ev("goal", "t2"), // a detection the coach never confirmed
      ev("save", "t2", "coach_corrected"),
      ev("goal", "t3", "coach_added"), // another player's
      ev("goal", null, "coach_added"), // a team-level goal
      ev("shot", "t2", "coach_added"),
    ];
    expect(confirmedGoalSaveMetrics(events, "t2")).toEqual([
      { metric: "goals", value: 2, confidence: 1 },
      { metric: "saves", value: 1, confidence: 1 },
    ]);
  });

  it("no confirmed event, no number (never a zero the coach did not check)", () => {
    expect(confirmedGoalSaveMetrics([ev("goal", "t2"), ev("save", "t2")], "t2")).toEqual([]);
    expect(confirmedGoalSaveMetrics([], "t2")).toEqual([]);
  });
});

describe("highlights", () => {
  it("a detected goal makes no clip; once the coach confirms it, it does", () => {
    const detected = [{ kind: "goal", tMs: 60_000, trackId: "t2", confidence: 0.6 }];
    expect(planHighlightClips(detected, "t2", 600)).toEqual([]);
    const confirmed = [{ kind: "goal", tMs: 60_000, trackId: "t2", confidence: 1 }];
    const clips = planHighlightClips(confirmed, "t2", 600);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ kind: "goal", eventTMs: 60_000 });
  });

  it("a confirmed save is a save clip for the goalkeeper", () => {
    const clips = planHighlightClips(
      [{ kind: "save", tMs: 30_000, trackId: "t1", confidence: 1 }],
      "t1",
      600,
    );
    expect(clips.map((c) => c.kind)).toEqual(["save"]);
  });
});
