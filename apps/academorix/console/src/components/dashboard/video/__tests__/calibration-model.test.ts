// Academorix file contract:
// Purpose: pins the pitch calibration rules: marked and needed counts, the "not on one line" check, and the marked and free lists.
// Boundary: pure functions only.
// Runtime: node --test
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  allOnOneLine,
  calibrationStatus,
  fitMarks,
  NOT_ON_ONE_LINE,
  splitLandmarks,
  type PitchLandmark,
} from "../calibration-model.ts";

const L: PitchLandmark[] = [
  { key: "corner_far_left", xM: 0, yM: 45 },
  { key: "corner_far_right", xM: 70, yM: 45 },
  { key: "corner_near_right", xM: 70, yM: 0 },
  { key: "corner_near_left", xM: 0, yM: 0 },
  { key: "centre_spot", xM: 35, yM: 22.5 },
  { key: "halfway_far", xM: 35, yM: 45 },
  { key: "halfway_near", xM: 35, yM: 0 },
];
const marks = (...keys: string[]) => keys.map((landmark) => ({ landmark }));

describe("allOnOneLine", () => {
  it("fewer than three points are on a line; a triangle is not", () => {
    assert.equal(allOnOneLine([]), true);
    assert.equal(
      allOnOneLine([
        { x: 0, y: 0 },
        { x: 5, y: 5 },
      ]),
      true,
    );
    assert.equal(
      allOnOneLine([
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 2, y: 3 },
      ]),
      false,
    );
  });
  it("points along a touchline, or along any slope, are on one line", () => {
    assert.equal(
      allOnOneLine([
        { x: 0, y: 0 },
        { x: 35, y: 0 },
        { x: 70, y: 0 },
      ]),
      true,
    );
    assert.equal(
      allOnOneLine([
        { x: 0, y: 0 },
        { x: 1, y: 2 },
        { x: 2, y: 4 },
        { x: 5, y: 10 },
      ]),
      true,
    );
    assert.equal(
      allOnOneLine([
        { x: 0, y: 0 },
        { x: 1, y: 2 },
        { x: 2, y: 4.5 },
      ]),
      false,
    );
  });
  it("the same point repeated is a line", () => {
    assert.equal(
      allOnOneLine([
        { x: 3, y: 3 },
        { x: 3, y: 3 },
        { x: 3, y: 3 },
      ]),
      true,
    );
  });
});

describe("calibrationStatus", () => {
  it("counts what is marked and what is still needed", () => {
    const s = calibrationStatus(marks("corner_far_left", "corner_far_right"), L, 4);
    assert.deepEqual(s, { total: 7, marked: 2, needed: 2, onOneLine: false, enough: false });
  });
  it("four corners are enough", () => {
    const s = calibrationStatus(
      marks("corner_far_left", "corner_far_right", "corner_near_right", "corner_near_left"),
      L,
      4,
    );
    assert.deepEqual(s, { total: 7, marked: 4, needed: 0, onOneLine: false, enough: true });
  });
  it("four marks all on the halfway line are not enough", () => {
    const line: PitchLandmark[] = [
      { key: "a", xM: 35, yM: 0 },
      { key: "b", xM: 35, yM: 10 },
      { key: "c", xM: 35, yM: 22.5 },
      { key: "d", xM: 35, yM: 45 },
    ];
    const s = calibrationStatus(marks("a", "b", "c", "d"), line, 4);
    assert.equal(s.onOneLine, true);
    assert.equal(s.enough, false);
    assert.equal(s.needed, 0);
  });
  it("a mark with no landmark of that name is ignored", () => {
    assert.equal(calibrationStatus(marks("nope"), L, 4).marked, 0);
  });
});

describe("calibrationStatus with the server's answer", () => {
  const four = marks(
    "corner_far_left",
    "corner_far_right",
    "corner_near_right",
    "corner_near_left",
  );
  it("is enough only when the shared rule has no objection", () => {
    assert.equal(calibrationStatus(four, L, 4, null).enough, true);
    const bad = calibrationStatus(four, L, 4, NOT_ON_ONE_LINE);
    assert.deepEqual([bad.onOneLine, bad.enough], [true, false]);
  });
  it("any other reason also blocks saving without claiming a line", () => {
    const s = calibrationStatus(four, L, 4, "A point is outside the video");
    assert.deepEqual([s.onOneLine, s.enough], [false, false]);
  });
});

describe("splitLandmarks", () => {
  it("lists the marked ones with their number in the order marked, then the rest in pitch order", () => {
    const s = splitLandmarks(L, marks("centre_spot", "corner_far_left"));
    assert.deepEqual(
      s.marked.map((x) => [x.landmark.key, x.number]),
      [
        ["centre_spot", 1],
        ["corner_far_left", 2],
      ],
    );
    assert.deepEqual(
      s.free.map((x) => x.key),
      ["corner_far_right", "corner_near_right", "corner_near_left", "halfway_far", "halfway_near"],
    );
  });
});

describe("fitMarks", () => {
  const pitch = { lengthM: 70, widthM: 45 };
  // A pitch seen from one side: pitch metres map to shares of the frame by a fixed plane map.
  const view = (x: number, y: number) => {
    const w = 1 + 0.004 * x - 0.003 * y;
    return { u: (0.1 + 0.008 * x + 0.002 * y) / w, v: (0.15 + 0.005 * x + 0.012 * y) / w };
  };
  const at = (key: string, jitter = 0) => {
    const l = L.find((x) => x.key === key)!;
    const p = view(l.xM, l.yM);
    return { landmark: key, u: p.u + jitter, v: p.v };
  };
  const four = ["corner_far_left", "corner_far_right", "corner_near_right", "corner_near_left"];

  it("needs four marks that can fix the pitch", () => {
    assert.equal(
      fitMarks(
        four.slice(0, 3).map((k) => at(k)),
        L,
        pitch,
      ),
      null,
    );
    // Three on the far touchline and one more on it: all on one line.
    assert.equal(
      fitMarks(
        ["corner_far_left", "halfway_far", "corner_far_right", "corner_far_left"].map((k) => at(k)),
        L,
        pitch,
      ),
      null,
    );
  });
  it("exact marks fit with no gap and draw the 10 m grid", () => {
    const fit = fitMarks(
      [...four, "centre_spot", "halfway_far"].map((k) => at(k)),
      L,
      pitch,
    )!;
    assert.equal(fit.fits, true);
    assert.ok(fit.biggestM < 1e-6);
    // 8 lines across the length (0..70) and 6 along the width (0..40 and the far edge at 45): 14.
    assert.equal(fit.grid.length, 8 + 6);
    const first = fit.grid[0]!;
    const p = view(0, 0);
    assert.ok(Math.abs(first.from[0] - p.u) < 1e-6 && Math.abs(first.from[1] - p.v) < 1e-6);
  });
  it("a mark placed off by a little shows as a gap, and a big miss does not fit", () => {
    const keys = [...four, "centre_spot", "halfway_far"];
    const small = fitMarks(
      keys.map((k) => at(k, k === "centre_spot" ? 0.004 : 0)),
      L,
      pitch,
    )!;
    assert.ok(small.biggestM > 0 && small.biggestM < 1.5);
    assert.ok(small.typicalM <= small.biggestM);
    const big = fitMarks(
      keys.map((k) => at(k, k === "centre_spot" ? 0.15 : 0)),
      L,
      pitch,
    )!;
    assert.equal(big.fits, false);
    assert.ok(big.biggestM > small.biggestM);
    assert.equal(big.gaps.length, 6);
  });
});
