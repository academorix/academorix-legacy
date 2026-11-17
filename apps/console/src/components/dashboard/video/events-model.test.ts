// Academorix file contract:
// Purpose: pins the review timeline's pure rules: the typed clock, the draft checks that mirror the server, the counts.
// Boundary: pure functions only; no React, no network.
// Runtime: node --test
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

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
  type EventDraft,
} from "./events-model";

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
    const r = checkDraft({ kind: "goal", clock: "99:99", trackId: "", xM: "", yM: "-1" }, match);
    assert.deepEqual(r, {
      ok: false,
      errors: { kind: "kind", clock: "clock", xM: "number", yM: "offPitch" },
    });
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
  it("a new event starts at the time given, in the middle of the pitch", () => {
    assert.deepEqual(emptyDraft(65_000, match.pitch, videoClock), {
      kind: "sprint",
      clock: "01:05",
      trackId: "",
      xM: "30",
      yM: "20",
    });
    const none = emptyDraft(0, null, videoClock);
    assert.deepEqual([none.xM, none.yM], ["", ""]);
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
