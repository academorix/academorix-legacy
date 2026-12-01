// Academorix file contract:
// Purpose: pins the review timeline's pure rules: the typed clock, the draft checks that mirror the server, the counts.
// Boundary: pure functions only; no React, no network.
// Runtime: node --test
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { videoClock } from "@academorix/domain";
import type { VideoEventView } from "@academorix/api";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  checkDraft,
  countByKind,
  draftOf,
  editedCount,
  emptyDraft,
  parseClock,
  playerWords,
  spotFromClick,
  type EventDraft,
} from "../events-model";

const match = { durationS: 5400, pitch: { lengthM: 60, widthM: 40 } };
const good: EventDraft = { kind: "pass", clock: "12:34", trackId: "t2", xM: "10", yM: "20" };
const ev = (over: Partial<VideoEventView>): VideoEventView => ({
  id: "vme_1",
  kind: "pass",
  tMs: 1000,
  trackId: null,
  xM: 1,
  yM: 2,
  confidence: 0.8,
  source: "detected",
  editedAt: null,
  // Match data (`video.analysis.matchData`) is null for an event with none.
  reviewState: "detected",
  side: null,
  period: null,
  receiverTrackId: null,
  endXM: null,
  endYM: null,
  lengthM: null,
  direction: null,
  outcome: null,
  setPiece: null,
  pressers: null,
  detailConfidence: null,
  ...over,
});

describe("parseClock", () => {
  it("reads minutes and seconds, hours, and whole seconds", () => {
    assert.equal(parseClock("12:34"), 754_000);
    assert.equal(parseClock("1:02:03"), 3_723_000);
    assert.equal(parseClock("90"), 90_000);
    assert.equal(parseClock(" 0:05 "), 5000);
  });
  it("refuses what is not a clock", () => {
    for (const bad of ["", "abc", "12:60", "1:2:3:4", "-5", "1.5", "12:", ":30"])
      assert.equal(parseClock(bad), null, bad);
  });
  it("round-trips with the player's own clock", () => {
    for (const ms of [0, 5000, 754_000, 3_723_000]) assert.equal(parseClock(videoClock(ms)), ms);
  });
});

describe("checkDraft (the server's checks, before the request)", () => {
  it("turns a good draft into a request; no track is null", () => {
    assert.deepEqual(checkDraft(good, match), {
      ok: true,
      value: { kind: "pass", tMs: 754_000, trackId: "t2", xM: 10, yM: 20 },
    });
    const team = checkDraft({ ...good, trackId: "" }, match);
    assert.equal(team.ok && team.value.trackId, null);
  });
  it("names the first reason per field", () => {
    const r = checkDraft(
      { kind: "header", clock: "99:99", trackId: "", xM: "abc", yM: "-1" },
      match,
    );
    assert.deepEqual(r, {
      ok: false,
      errors: { kind: "kind", clock: "clock", xM: "number", yM: "offPitch" },
    });
  });
  it("goal and save are kinds the coach can add or correct (G-10)", () => {
    for (const kind of ["goal", "save"]) {
      const r = checkDraft({ ...good, kind }, match);
      assert.equal(r.ok && r.value.kind, kind);
    }
  });
  it("the spot is optional: both blank is no spot, one blank is a mistake", () => {
    const none = checkDraft({ ...good, xM: "", yM: "" }, match);
    assert.deepEqual(none.ok && [none.value.xM, none.value.yM], [null, null]);
    const half = checkDraft({ ...good, xM: "10", yM: " " }, match);
    assert.deepEqual(half.ok ? null : half.errors, { yM: "spotBoth" });
  });
  it("refuses a time after the end and a position off the pitch", () => {
    const err = (d: EventDraft) => {
      const r = checkDraft(d, match);
      return r.ok ? null : r.errors;
    };
    assert.deepEqual(err({ ...good, clock: "91:00" }), { clock: "afterEnd" });
    assert.deepEqual(err({ ...good, xM: "61" }), { xM: "offPitch" });
    assert.deepEqual(err({ ...good, yM: "41" }), { yM: "offPitch" });
  });
  it("with no video length or pitch known only the basics are checked", () => {
    const open = { durationS: null, pitch: null };
    assert.equal(checkDraft({ ...good, clock: "999:00", xM: "500" }, open).ok, true);
    assert.equal(checkDraft({ ...good, xM: "-1" }, open).ok, false);
  });
});

describe("drafts and counts", () => {
  it("an existing event opens as a draft in the clock's words", () => {
    assert.deepEqual(
      draftOf(ev({ tMs: 754_000, trackId: "t2", xM: 10.04, yM: 20.06 }), videoClock),
      {
        kind: "pass",
        clock: "12:34",
        trackId: "t2",
        xM: "10",
        yM: "20.1",
      },
    );
  });
  it("a new event starts at the time given, with no spot", () => {
    assert.deepEqual(emptyDraft(65_000, videoClock), {
      kind: "sprint",
      clock: "01:05",
      trackId: "",
      xM: "",
      yM: "",
    });
  });
  it("an event with no spot opens with blank spot fields", () => {
    const d = draftOf(ev({ xM: null, yM: null }), videoClock);
    assert.deepEqual([d.xM, d.yM], ["", ""]);
  });
  it("counts by kind in the shared order, and the coach's edits", () => {
    const events = [
      ev({ kind: "shot" }),
      ev({ kind: "pass" }),
      ev({ kind: "pass", source: "coach_added" }),
      ev({ kind: "sprint", source: "coach_corrected" }),
    ];
    assert.deepEqual(countByKind(events), [
      { kind: "sprint", count: 1 },
      { kind: "pass", count: 2 },
      { kind: "shot", count: 1 },
    ]);
    assert.equal(editedCount(events), 2);
    assert.deepEqual(countByKind([]), []);
  });
});

describe("the pitch plan and the player words", () => {
  const pitch = { lengthM: 60, widthM: 40 };
  it("a click becomes metres along and across, clamped and rounded", () => {
    assert.deepEqual(spotFromClick({ x: 150, y: 50, width: 300, height: 100 }, pitch), {
      xM: 30,
      yM: 20,
    });
    assert.deepEqual(spotFromClick({ x: -5, y: 999, width: 300, height: 100 }, pitch), {
      xM: 0,
      yM: 40,
    });
    assert.deepEqual(spotFromClick({ x: 101, y: 33, width: 300, height: 100 }, pitch), {
      xM: 20.2,
      yM: 13.2,
    });
    assert.deepEqual(spotFromClick({ x: 5, y: 5, width: 0, height: 0 }, pitch), { xM: 0, yM: 0 });
  });
  it("who a row is for: the name, else the shirt number, else nobody linked", () => {
    const tracks = [
      { trackId: "t2", shirtNumber: 7, name: "Zayd" },
      { trackId: "t5", shirtNumber: 4, name: null },
    ];
    assert.deepEqual(playerWords("t2", tracks), { shirt: 7, name: "Zayd", linked: true });
    assert.deepEqual(playerWords("t5", tracks), { shirt: 4, name: null, linked: true });
    assert.deepEqual(playerWords(null, tracks), { shirt: null, name: null, linked: false });
    assert.deepEqual(playerWords("t9", tracks), { shirt: null, name: null, linked: false });
  });
});
