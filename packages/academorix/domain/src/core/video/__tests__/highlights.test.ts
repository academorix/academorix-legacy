import { describe, expect, it } from "vitest";

import { VIDEO_FAKE_RESULT_V1 } from "../fixtures/result-v1";
import {
  checkHighlightResult,
  HIGHLIGHT_MAX_CLIPS,
  HIGHLIGHT_MAX_REEL_MS,
  highlightDeliverable,
  HighlightJobSpecV1,
  highlightPeople,
  highlightRetentionUntil,
  planHighlightClips,
  type HighlightJobSpecV1 as Spec,
} from "../highlights";

/*
 * Player highlight reels (video.highlights): which moments become clips, who stays visible (fail
 * closed: only confirmed, video-consented athletes), the strict clip step contract (no athlete id
 * in, nothing extra out), the result check that refuses anyone left visible who was not kept, and
 * how long a reel is kept.
 */

const ev = (kind: string, tMs: number, trackId: string | null = "t2", confidence = 0.9) => ({
  kind,
  tMs,
  trackId,
  confidence,
});

describe("planHighlightClips", () => {
  it("cuts a window around the player's confident moments only", () => {
    const clips = planHighlightClips(
      [
        ev("shot", 60_000),
        ev("pass", 120_000, "t3"), // another player's
        ev("press", 180_000), // not a clip kind
        ev("sprint", 240_000, "t2", 0.4), // below the family confidence
      ],
      "t2",
      600,
    );
    expect(clips).toEqual([{ kind: "shot", eventTMs: 60_000, startMs: 56_000, endMs: 63_000 }]);
  });

  it("joins overlapping windows under the strongest kind and keeps the video's bounds", () => {
    const clips = planHighlightClips(
      [ev("pass", 1000), ev("shot", 3000), ev("goal", 599_000)],
      "t2",
      600,
    );
    expect(clips[0]).toEqual({ kind: "shot", eventTMs: 3000, startMs: 0, endMs: 6000 });
    expect(clips[1]).toEqual({ kind: "goal", eventTMs: 599_000, startMs: 593_000, endMs: 600_000 });
  });

  it("keeps the strongest clips within the caps, in match order", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      ev(i % 3 === 0 ? "shot" : "pass", 20_000 * (i + 1)),
    );
    const clips = planHighlightClips(many, "t2", 3600);
    expect(clips.length).toBeLessThanOrEqual(HIGHLIGHT_MAX_CLIPS);
    expect(clips.reduce((n, c) => n + c.endMs - c.startMs, 0)).toBeLessThanOrEqual(
      HIGHLIGHT_MAX_REEL_MS,
    );
    expect(clips.filter((c) => c.kind === "shot").length).toBeGreaterThan(0);
    expect([...clips].sort((a, b) => a.startMs - b.startMs)).toEqual(clips);
  });

  it("the fake analysis gives a consented player of the fixture at least one clip", () => {
    const tracks = new Set(VIDEO_FAKE_RESULT_V1.events.map((e) => e.trackId).filter(Boolean));
    const some = [...tracks].some(
      (t) =>
        planHighlightClips(VIDEO_FAKE_RESULT_V1.events, t!, VIDEO_FAKE_RESULT_V1.durationS).length >
        0,
    );
    expect(some).toBe(true);
  });
});

describe("highlightPeople (fail closed)", () => {
  const linked = [
    { trackId: "t2", athleteId: "ath_a" },
    { trackId: "t3", athleteId: "ath_b" },
    { trackId: "t4", athleteId: "ath_c" },
  ];

  it("no reel for a player without video consent", () => {
    const p = highlightPeople({
      featuredAthleteId: "ath_a",
      linked,
      consented: new Set(["ath_b"]),
    });
    expect(p).toEqual({
      deliverable: false,
      featuredTrackId: null,
      keepTrackIds: [],
      visibleAthleteIds: [],
    });
  });

  it("no reel for a player no coach confirmed", () => {
    expect(
      highlightPeople({ featuredAthleteId: "ath_z", linked, consented: new Set(["ath_z"]) })
        .deliverable,
    ).toBe(false);
  });

  it("keeps only confirmed tracks of consented athletes; everyone else is blurred", () => {
    const p = highlightPeople({
      featuredAthleteId: "ath_a",
      linked,
      consented: new Set(["ath_a", "ath_c"]),
    });
    expect(p.deliverable).toBe(true);
    expect(p.featuredTrackId).toBe("t2");
    expect(p.keepTrackIds).toEqual(["t2", "t4"]); // t3 (no consent) and every unconfirmed track: blurred
    expect(p.visibleAthleteIds).toEqual(["ath_a", "ath_c"]);
  });

  it("delivery needs the featured athlete and everyone visible to still consent", () => {
    const people = [{ athleteId: "ath_a" }, { athleteId: "ath_c" }];
    expect(highlightDeliverable(people, "ath_a", new Set(["ath_a", "ath_c"]))).toBe(true);
    expect(highlightDeliverable(people, "ath_a", new Set(["ath_a"]))).toBe(false);
    expect(highlightDeliverable(people, "ath_a", new Set(["ath_c"]))).toBe(false);
  });
});

const spec: Spec = {
  schemaVersion: 1,
  jobId: "vhr_job",
  objectKey: "tenant/video/file",
  blur: { mode: "box", padRatio: 0.15, wholePictureWithoutBoxes: true },
  reels: [
    {
      reelId: "vhr_1",
      featuredTrackId: "t2",
      keepTrackIds: ["t2", "t4"],
      clips: [{ clipId: "vhc_1", kind: "shot", startMs: 1000, endMs: 5000 }],
    },
  ],
};
const result = (clip: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  runner: "fake",
  gpuSeconds: 10,
  reels: [
    {
      reelId: "vhr_1",
      durationMs: 4000,
      sizeBytes: 100,
      clips: [
        {
          clipId: "vhc_1",
          durationMs: 4000,
          sizeBytes: 100,
          blurredTrackIds: ["t5", "t8"],
          unblurredTrackIds: ["t2", "t4"],
          untrackedBlurred: 1,
          wholePictureBlurs: 0,
          ...clip,
        },
      ],
    },
  ],
});

describe("the clip step contract", () => {
  it("the spec carries no athlete id, name or URL: extra fields are refused", () => {
    expect(HighlightJobSpecV1.safeParse(spec).success).toBe(true);
    const bad = structuredClone(spec) as unknown as { reels: Record<string, unknown>[] };
    bad.reels[0]!.athleteId = "ath_a";
    expect(HighlightJobSpecV1.safeParse(bad).success).toBe(false);
    const noKeep = structuredClone(spec);
    noKeep.reels[0]!.keepTrackIds = ["t4"];
    expect(HighlightJobSpecV1.safeParse(noKeep).success).toBe(false);
  });

  it("accepts a result that blurred everyone not kept", () => {
    expect(checkHighlightResult(spec, result()).ok).toBe(true);
  });

  it("refuses a result that left an unconfirmed track visible", () => {
    const r = checkHighlightResult(spec, result({ unblurredTrackIds: ["t2", "t5"] }));
    expect(r).toEqual({ ok: false, error: "reels.vhr_1: t5 was left visible but is not kept" });
  });

  it("refuses a face, a frame or any extra field, and a missing clip", () => {
    expect(checkHighlightResult(spec, result({ faceCrop: "x" })).ok).toBe(false);
    const missing = result();
    missing.reels[0]!.clips = [];
    expect(checkHighlightResult(spec, missing).ok).toBe(false);
  });
});

describe("highlightRetentionUntil", () => {
  const kickOff = new Date("2026-11-01T10:00:00Z");
  it("keeps a reel until the end of the season", () => {
    expect(highlightRetentionUntil(kickOff, "2027-06-30").toISOString()).toBe(
      "2027-06-30T23:59:59.000Z",
    );
  });
  it("a year without a usable season end", () => {
    const year = "2027-11-01T10:00:00.000Z";
    for (const end of [null, "2026-10-01", "2029-01-01", "not a date"])
      expect(highlightRetentionUntil(kickOff, end).toISOString()).toBe(year);
  });
});
