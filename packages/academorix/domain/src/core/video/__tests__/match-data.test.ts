import { describe, expect, it } from "vitest";

import fixtureJson from "../fixtures/result-v1.json";
import { videoDetectedConfidence, VIDEO_HEURISTIC_MAX_CONFIDENCE } from "../goals-saves";
import {
  VIDEO_MARK_MAX_MS,
  VIDEO_MARK_MIN_MS,
  videoMarkWindowReason,
  videoMatchDataSupport,
  videoPassDirection,
  videoPassLengthM,
  videoPeriodAt,
  videoPeriodsReason,
  videoPlaylistTitleReason,
  videoReviewState,
  videoSideOfUs,
  videoTagColourReason,
  videoTagNameReason,
  videoTagNoteReason,
  videoTagPreset,
} from "../match-data";
import {
  VIDEO_EVENT_KINDS,
  VIDEO_METRICS,
  VIDEO_PERIOD_METRICS,
  parseVideoResult,
} from "../result-schema";
import { sportMatchData, VIDEO_DEFAULT_MATCH_DATA } from "../sport-video";

/*
 * Match data (ACA-2829): the review state of every new field, the sides, the periods, the pass
 * geometry, what each sport's pipeline produces and the tag and playlist rules. The schema side is
 * in result-schema-match-data.test.ts.
 */

describe("review state", () => {
  it("a coach's event is confirmed, whatever it was", () => {
    for (const source of ["coach_added", "coach_corrected"])
      expect(videoReviewState({ kind: "goal", source, confidence: 1 })).toBe("confirmed");
  });

  it("a goal, save, press or set piece found by the run always waits for a check", () => {
    for (const kind of ["goal", "save", "press", "set_piece"])
      expect(videoReviewState({ kind, source: "detected", confidence: 0.9 })).toBe("needs_review");
  });

  it("a pass is detected at or above the family floor, and needs review below it or when its detail is below", () => {
    const pass = { kind: "pass", source: "detected" };
    expect(videoReviewState({ ...pass, confidence: 0.75, detailConfidence: 0.7 })).toBe("detected");
    expect(videoReviewState({ ...pass, confidence: 0.75 })).toBe("detected");
    expect(videoReviewState({ ...pass, confidence: 0.69 })).toBe("needs_review");
    expect(videoReviewState({ ...pass, confidence: 0.75, detailConfidence: 0.69 })).toBe(
      "needs_review",
    );
  });
});

describe("heuristic kinds stay below the family floor", () => {
  it("caps a press and a set piece at 0.6, like a goal", () => {
    expect(VIDEO_HEURISTIC_MAX_CONFIDENCE).toBe(0.6);
    expect(videoDetectedConfidence("press", 0.95)).toBe(0.6);
    expect(videoDetectedConfidence("set_piece", 0.8)).toBe(0.6);
    expect(videoDetectedConfidence("set_piece", 0.3)).toBe(0.3);
    expect(videoDetectedConfidence("pass", 0.75)).toBe(0.75);
    expect(videoDetectedConfidence("goal", 0.95)).toBe(0.6);
  });

  it("the new kind is in the shared list and no new number joins the readings development takes", () => {
    expect(VIDEO_EVENT_KINDS).toContain("set_piece");
    expect(VIDEO_EVENT_KINDS).toContain("press");
    // passes_received and presses are analytics data, not development readings.
    expect(VIDEO_METRICS).not.toContain("passes_received");
    expect(VIDEO_METRICS).not.toContain("presses");
    expect(VIDEO_PERIOD_METRICS).toEqual(expect.arrayContaining(["passes_received", "presses"]));
  });
});

describe("sides", () => {
  it("is ours, theirs or unknown, and never guesses", () => {
    expect(videoSideOfUs("home", "home")).toBe("ours");
    expect(videoSideOfUs("away", "home")).toBe("theirs");
    expect(videoSideOfUs("home", "away")).toBe("theirs");
    expect(videoSideOfUs("unknown", "home")).toBe("unknown");
    expect(videoSideOfUs(undefined, "home")).toBe("unknown");
    expect(videoSideOfUs("home", null)).toBe("unknown");
  });
});

describe("periods", () => {
  const halves = [
    { index: 1, startMs: 0, endMs: 2_700_000 },
    { index: 2, startMs: 3_600_000, endMs: 6_300_000 },
  ];

  it("finds the period of a moment; the break and an unmarked match are null", () => {
    expect(videoPeriodAt(halves, 0)).toBe(1);
    expect(videoPeriodAt(halves, 2_699_999)).toBe(1);
    expect(videoPeriodAt(halves, 2_700_000)).toBeNull();
    expect(videoPeriodAt(halves, 3_600_000)).toBe(2);
    expect(videoPeriodAt(halves, 6_300_000)).toBe(2);
    expect(videoPeriodAt(halves, 6_300_001)).toBeNull();
    expect(videoPeriodAt([], 5)).toBeNull();
  });

  it("refuses marks that are not in order, overlap, or run past the video", () => {
    expect(videoPeriodsReason(halves, 6_400)).toBeNull();
    expect(videoPeriodsReason([], 100)).toMatch(/at least one/);
    expect(videoPeriodsReason([{ startMs: 5, endMs: 5 }], 100)).toMatch(/ends after/);
    expect(
      videoPeriodsReason(
        [
          { startMs: 0, endMs: 10 },
          { startMs: 9, endMs: 20 },
        ],
        100,
      ),
    ).toMatch(/order/);
    expect(videoPeriodsReason([{ startMs: 0, endMs: 200_000 }], 100)).toMatch(/past the end/);
    expect(videoPeriodsReason([{ startMs: 0.5, endMs: 9 }], 100)).toMatch(/whole milliseconds/);
    expect(
      videoPeriodsReason(
        Array.from({ length: 9 }, (_, i) => ({ startMs: i * 10, endMs: i * 10 + 5 })),
        100,
      ),
    ).toMatch(/at most eight/);
  });
});

describe("pass geometry", () => {
  it("measures a pass and reads its direction against the way the team attacks", () => {
    expect(videoPassLengthM({ xM: 10, yM: 10 }, { endXM: 13, endYM: 14 })).toBe(5);
    expect(videoPassDirection(10, 20, 1)).toBe("forward");
    expect(videoPassDirection(20, 10, 1)).toBe("backward");
    expect(videoPassDirection(20, 10, -1)).toBe("forward");
    expect(videoPassDirection(10, 11.5, 1)).toBe("lateral");
    // Never guessed: no attacking direction, no direction.
    expect(videoPassDirection(10, 40, null)).toBeNull();
  });
});

describe("what the pipeline produces, by sport", () => {
  it("football has pressing and the six set pieces, two halves of forty-five", () => {
    const s = videoMatchDataSupport("football");
    expect(s.press).toBe(true);
    expect(s.setPieces).toEqual([
      "corner",
      "free_kick",
      "throw_in",
      "penalty",
      "goal_kick",
      "kick_off",
    ]);
    expect(s.periods).toEqual({ count: 2, minutes: 45 });
    expect(sportMatchData("football").setPieceGeometry?.penaltyMarkM).toBe(11);
  });

  it("other sports get their own periods and none of what has no rule: that is 'needs the pipeline'", () => {
    expect(videoMatchDataSupport("basketball").periods).toEqual({ count: 4, minutes: 10 });
    expect(videoMatchDataSupport("handball").periods).toEqual({ count: 2, minutes: 30 });
    for (const key of ["basketball", "handball", "volleyball", "swimming", "generic", null]) {
      const s = videoMatchDataSupport(key);
      expect(s.press).toBe(false);
      expect(s.setPieces).toEqual([]);
    }
    expect(sportMatchData("swimming")).toBe(VIDEO_DEFAULT_MATCH_DATA);
  });

  it("never offers expected goals", () => {
    for (const key of ["football", "basketball", "swimming", null])
      expect(videoMatchDataSupport(key).expectedGoals).toBe(false);
  });

  it("each sport suggests tags with a theme colour, and a preset is looked up by key", () => {
    expect(videoTagPreset("football", "pressing_trigger")).toEqual({
      key: "pressing_trigger",
      colour: "accent",
    });
    expect(videoTagPreset("football", "nope")).toBeNull();
    expect(videoTagPreset("basketball", "pressing_trigger")).toBeNull();
    expect(videoTagPreset("swimming", "good_play")?.colour).toBe("success");
  });
});

describe("tag, mark and playlist rules", () => {
  it("a tag name is 1 to 40 plain characters", () => {
    expect(videoTagNameReason("Press trigger")).toBeNull();
    expect(videoTagNameReason("  ")).toMatch(/needs a name/);
    expect(videoTagNameReason("x".repeat(41))).toMatch(/at most 40/);
    expect(videoTagNameReason("a\u0007b")).toMatch(/plain text/);
    expect(videoTagNameReason(5)).toMatch(/needs a name/);
  });

  it("a note is optional, at most 200 characters, plain text (newlines allowed)", () => {
    expect(videoTagNoteReason(null)).toBeNull();
    expect(videoTagNoteReason(undefined)).toBeNull();
    expect(videoTagNoteReason("two\nlines")).toBeNull();
    expect(videoTagNoteReason("x".repeat(201))).toMatch(/at most 200/);
    expect(videoTagNoteReason("a\u0000b")).toMatch(/plain text/);
    expect(videoTagNoteReason(3)).toMatch(/is text/);
  });

  it("a playlist needs a title of at most 60 characters and a colour is a theme colour", () => {
    expect(videoPlaylistTitleReason("Corners, first half")).toBeNull();
    expect(videoPlaylistTitleReason("")).toMatch(/needs a title/);
    expect(videoPlaylistTitleReason("x".repeat(61))).toMatch(/at most 60/);
    expect(videoTagColourReason("accent")).toBeNull();
    expect(videoTagColourReason("#ff0000")).toMatch(/colour must be/);
  });

  it("a tagged moment is a whole-millisecond clip of 1 to 60 seconds inside the video", () => {
    expect(videoMarkWindowReason(5_000, 10_000, 600)).toBeNull();
    expect(videoMarkWindowReason(5_000, VIDEO_MARK_MIN_MS, null)).toBeNull();
    expect(videoMarkWindowReason(5_000, VIDEO_MARK_MAX_MS, 600)).toBeNull();
    expect(videoMarkWindowReason(5_000, VIDEO_MARK_MIN_MS - 1, 600)).toMatch(/1 and 60/);
    expect(videoMarkWindowReason(5_000, VIDEO_MARK_MAX_MS + 1, 600)).toMatch(/1 and 60/);
    expect(videoMarkWindowReason(601_000, 10_000, 600)).toMatch(/after the end/);
    expect(videoMarkWindowReason(-1, 10_000, 600)).toMatch(/whole number/);
    expect(videoMarkWindowReason(1.5, 10_000, 600)).toMatch(/whole number/);
  });
});

describe("the fixture still parses with the new optional fields absent", () => {
  it("a result made without match data is valid and has none of it", () => {
    const r = parseVideoResult(structuredClone(fixtureJson));
    if (!r.ok) throw new Error(r.error);
    expect(r.result.periods).toBeUndefined();
    expect(r.result.periodMetrics).toBeUndefined();
    expect(r.result.events.every((e) => e.side === undefined && e.period === undefined)).toBe(true);
  });
});
