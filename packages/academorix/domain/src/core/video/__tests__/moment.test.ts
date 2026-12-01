import { describe, expect, it } from "vitest";

import { parseBoardContent } from "#core/studio/schema";
import { SURFACES } from "#core/studio/surfaces";
import { VIDEO_FAKE_RESULT_V1 } from "../fixtures/result-v1";
import {
  videoClipRange,
  videoClock,
  videoMomentBoard,
  videoMomentPlacements,
  videoMomentSurface,
  videoPositionAt,
  videoTokenLabel,
  type VideoMomentTrack,
} from "../moment";
import { VideoResultV1 } from "../result-schema";

/*
 * "Open this moment in Coach Studio" (`video.studioMoment`): positions at a moment from the
 * sampled paths, mapped onto the sport's Studio surface. The service decides who may see which
 * name (moment.test.ts in services/academorix/coaching/video-analysis); here only the mapping.
 */

const path = (xy: (number | null)[], stepMs = 1000) => ({ trackId: "t1", stepMs, xy });

describe("videoPositionAt", () => {
  it("interpolates between two seen samples", () => {
    expect(videoPositionAt(path([0, 0, 10, 20]), 500)).toEqual({ xM: 5, yM: 10 });
    expect(videoPositionAt(path([0, 0, 10, 20]), 0)).toEqual({ xM: 0, yM: 0 });
  });

  it("takes the nearest sample when its neighbour was unseen, else nothing", () => {
    const p = path([1, 2, null, null, null, null, 7, 8]);
    expect(videoPositionAt(p, 400)).toEqual({ xM: 1, yM: 2 });
    expect(videoPositionAt(p, 1500)).toBeNull();
    expect(videoPositionAt(p, 2600)).toEqual({ xM: 7, yM: 8 });
    expect(videoPositionAt(p, 9000)).toBeNull();
    expect(videoPositionAt(p, -1)).toBeNull();
  });
});

describe("videoMomentPlacements", () => {
  const tracks: VideoMomentTrack[] = [
    { trackId: "t1", teamSide: "home", role: "goalkeeper", shirtNumber: 1, athlete: null },
    {
      trackId: "t2",
      teamSide: "home",
      role: "player",
      shirtNumber: 4,
      athlete: { id: "ath_p3", name: "Omar Khalid" },
    },
    { trackId: "t7", teamSide: "away", role: "player", shirtNumber: 9, athlete: null },
    { trackId: "t9", teamSide: "unknown", role: "referee", shirtNumber: null, athlete: null },
    { trackId: "t8", teamSide: "away", role: "player", shirtNumber: 5, athlete: null },
  ];
  const paths = [
    { trackId: "t1", stepMs: 1000, xy: [3, 20, 3, 20] },
    { trackId: "t2", stepMs: 1000, xy: [10, 10, 20, 10] },
    { trackId: "t7", stepMs: 1000, xy: [40, 30, 42, 30] },
    { trackId: "t8", stepMs: 1000, xy: [null, null, null, null] },
    { trackId: "t9", stepMs: 1000, xy: [30, 20, 30, 20] },
    { trackId: "ball", stepMs: 1000, xy: [12, 11, 14, 11] },
  ];

  it("our side as players, theirs as opponents, the ball last; names only where given", () => {
    const r = videoMomentPlacements({ ourSide: "home", tracks, paths, tMs: 500 });
    expect(r.placements).toEqual([
      { kind: "player", trackId: "t1", xM: 3, yM: 20, number: 1, athleteId: null, label: "" },
      {
        kind: "player",
        trackId: "t2",
        xM: 15,
        yM: 10,
        number: 4,
        athleteId: "ath_p3",
        label: "Omar K.",
      },
      { kind: "opponent", trackId: "t7", xM: 41, yM: 30, number: 9, athleteId: null, label: "" },
      { kind: "ball", trackId: "ball", xM: 13, yM: 11, number: null, athleteId: null, label: "" },
    ]);
    // #5 was not seen at that moment; the referee is never counted.
    expect(r.leftOut).toBe(1);
  });

  it("an opponent never carries an athlete, and the away coach sees the home side as opponents", () => {
    const named = tracks.map((t) =>
      t.trackId === "t7" ? { ...t, athlete: { id: "ath_x", name: "Not Ours" } } : t,
    );
    const r = videoMomentPlacements({ ourSide: "away", tracks: named, paths, tMs: 0 });
    const t2 = r.placements.find((p) => p.trackId === "t2")!;
    expect(t2).toMatchObject({ kind: "opponent", athleteId: null, label: "" });
    const t7 = r.placements.find((p) => p.trackId === "t7")!;
    expect(t7).toMatchObject({ kind: "player", athleteId: "ath_x", label: "Not O." });
    expect(r.placements[0]!.kind).toBe("player");
  });

  it("caps the board at 60 tokens with the ball", () => {
    const many: VideoMomentTrack[] = Array.from({ length: 70 }, (_, i) => ({
      trackId: `t${i + 1}`,
      teamSide: i % 2 ? "away" : "home",
      role: "player",
      shirtNumber: i,
      athlete: null,
    }));
    const p = many.map((t) => ({ trackId: t.trackId, stepMs: 1000, xy: [1, 1] }));
    p.push({ trackId: "ball", stepMs: 1000, xy: [2, 2] });
    const r = videoMomentPlacements({ ourSide: "home", tracks: many, paths: p, tMs: 0 });
    expect(r.placements).toHaveLength(60);
    expect(r.placements.at(-1)!.kind).toBe("ball");
    expect(r.leftOut).toBe(11);
  });
});

describe("videoMomentBoard", () => {
  it("picks the full-field surface closest to the pitch; none for a sport without a field board", () => {
    expect(videoMomentSurface("football", { lengthM: 60, widthM: 40 })).toBe("football-7");
    expect(videoMomentSurface("football", { lengthM: 105, widthM: 68 })).toBe("football-11");
    expect(videoMomentSurface("swimming", { lengthM: 25, widthM: 12 })).toBeNull();
  });

  it("scales metres onto the surface and the content is a valid board", () => {
    const b = videoMomentBoard({
      sportKey: "football",
      pitch: { lengthM: 60, widthM: 40 },
      placements: [
        { kind: "player", trackId: "t2", xM: 30, yM: 20, number: 4, athleteId: null, label: "" },
        { kind: "ball", trackId: "ball", xM: 60, yM: 0, number: null, athleteId: null, label: "" },
        { kind: "opponent", trackId: "t7", xM: 70, yM: 50, number: 9, athleteId: null, label: "" },
      ],
    })!;
    const f = SURFACES[b.surfaceId].field;
    const v = SURFACES[b.surfaceId].viewBox;
    expect(b.content.tokens.map((t) => [t.id, t.kind, t.x, t.y])).toEqual([
      ["vm_t2", "player", f.w / 2, f.h / 2],
      ["vm_ball", "ball", f.w, 0],
      // Off the pitch: kept inside the board's view.
      ["vm_t7", "opponent", v.x + v.w, v.y + v.h],
    ]);
    expect(() => parseBoardContent(b.content)).not.toThrow();
  });

  it("maps the shared fake result at a moment onto a valid board", () => {
    const r = VideoResultV1.parse(VIDEO_FAKE_RESULT_V1);
    expect(r.paths?.length).toBe(r.tracks.length + 1);
    const tracks = r.tracks.map((t) => ({ ...t, athlete: null }));
    const at = videoMomentPlacements({ ourSide: "home", tracks, paths: r.paths!, tMs: 125_000 });
    const players = r.tracks.filter((t) => t.role !== "referee" && t.teamSide !== "unknown");
    expect(at.placements.filter((p) => p.kind !== "ball").length + at.leftOut).toBe(players.length);
    expect(at.placements.some((p) => p.kind === "ball")).toBe(true);
    const b = videoMomentBoard({
      sportKey: "football",
      pitch: r.pitch,
      placements: at.placements,
    })!;
    expect(parseBoardContent(b.content).tokens.length).toBe(at.placements.length);
  });
});

describe("helpers", () => {
  it("short labels, clip ranges and the match clock", () => {
    expect(videoTokenLabel("  Adam   bin Hassan ")).toBe("Adam H.");
    expect(videoTokenLabel("Mo")).toBe("Mo");
    expect(videoClipRange(2000, 600)).toEqual({ fromMs: 0, toMs: 7000 });
    expect(videoClipRange(598_000, 600)).toEqual({ fromMs: 593_000, toMs: 600_000 });
    expect(videoClock(754_000)).toBe("12:34");
    expect(videoClock(3_723_000)).toBe("1:02:03");
  });
});
