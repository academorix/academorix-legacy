#!/usr/bin/env node
/* The first-run opening: one schedule for the picture and the sound, with no offset between them. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AUDIO_CEILING_MS,
  AV_OFFSET_MS,
  avOffset,
  DESKTOP_OPENING_PACE,
  MARK_S,
  OPENING_MAX_S,
  OPENING_PACE,
  audioGate,
  openingFrame,
  openingState,
  outputDelay,
  pictureElapsed,
  openingSchedule,
  openingSounds,
  tickPitch,
} from "../../src/functions/opening-audio.function.ts";

const near = (a, b) => Math.abs(a - b) < 1e-9;

test("the cuts quicken, then the gather, the landing and the rest follow", () => {
  const s = openingSchedule(10);
  assert.equal(s.cuts.length, 10);
  assert.equal(s.cuts[0], 0);
  const gaps = s.cuts.slice(1).map((t, i) => t - s.cuts[i]);
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] < gaps[i - 1], "each cut is shorter");
  assert.ok(near(gaps[0], OPENING_PACE.firstCutMs / 1000));
  assert.ok(s.gather > s.cuts.at(-1));
  assert.ok(near(s.landing, s.gather + OPENING_PACE.gatherMs / 1000));
  assert.ok(near(s.end, s.landing + OPENING_PACE.holdMs / 1000));
  assert.ok(s.end < 5, "the shared opening stays under five seconds");
  assert.equal(OPENING_MAX_S, 3);
});

test("the desktop's own pace never runs over three seconds (ACA-2835)", () => {
  const s = openingSchedule(10, DESKTOP_OPENING_PACE);
  assert.ok(s.end <= OPENING_MAX_S, `ends at ${s.end}s`);
  assert.ok(near(s.cuts[1] - s.cuts[0], DESKTOP_OPENING_PACE.firstCutMs / 1000));
});

test("every tick is at its cut and the hit is at the landing: zero offset", () => {
  for (const n of [1, 4, 10]) {
    const s = openingSchedule(n);
    const sounds = openingSounds(s);
    assert.deepEqual(
      sounds.ticks.map((t) => t.at),
      s.cuts,
    );
    assert.equal(sounds.hit.at, s.landing);
  }
  const custom = openingSchedule(3, { firstCutMs: 100, lastCutMs: 100, gatherMs: 500, holdMs: 0 });
  assert.deepEqual(custom.cuts, [0, 0.1, 0.2]);
  assert.ok(near(custom.gather, 0.3));
  assert.ok(near(openingSounds(custom).hit.at, 0.8));
});

test("the ticks step up in pitch across the run", () => {
  const pitches = Array.from({ length: 10 }, (_, i) => tickPitch(i, 10));
  for (let i = 1; i < pitches.length; i++) assert.ok(pitches[i] > pitches[i - 1]);
  assert.equal(pitches[0], 1400);
  assert.equal(pitches.at(-1), 2800);
  assert.equal(tickPitch(0, 1), 1400);
});

test("the picture follows the same schedule", () => {
  const s = openingSchedule(4, { firstCutMs: 100, lastCutMs: 100, gatherMs: 500, holdMs: 1000 });
  assert.deepEqual(openingFrame(s, -0.05), { phase: "cut", index: 0 });
  assert.deepEqual(openingFrame(s, 0), { phase: "cut", index: 0 });
  assert.deepEqual(openingFrame(s, 0.15), { phase: "cut", index: 1 });
  assert.deepEqual(openingFrame(s, 0.39), { phase: "cut", index: 3 });
  assert.deepEqual(openingFrame(s, 0.4), { phase: "gather" });
  assert.deepEqual(openingFrame(s, 1.89), { phase: "gather" });
  assert.deepEqual(openingFrame(s, 1.9), { phase: "done" });
});

test("the state at an elapsed time: cuts, the gather's progress, the rest, done", () => {
  const s = openingSchedule(4, { firstCutMs: 100, lastCutMs: 100, gatherMs: 500, holdMs: 1000 });
  // Before the clock starts (and during the lead) the first pictogram stands still.
  assert.deepEqual(openingState(s, -0.2), { phase: "cut", index: 0 });
  assert.deepEqual(openingState(s, 0), { phase: "cut", index: 0 });
  assert.deepEqual(openingState(s, 0.25), { phase: "cut", index: 2 });
  assert.deepEqual(openingState(s, 0.4), { phase: "gather", ring: 0, mark: 0 });
  const mid = openingState(s, 0.65);
  assert.equal(mid.phase, "gather");
  assert.ok(Math.abs(mid.ring - 0.5) < 1e-9, "half way through the gather the ring is half closed");
  // The mark only starts once the gather has MARK_S left, and has settled at the landing.
  assert.equal(openingState(s, s.landing - MARK_S - 0.01).mark, 0);
  const late = openingState(s, s.landing - 0.001);
  assert.ok(late.ring > 0.99 && late.mark > 0.99);
  assert.deepEqual(openingState(s, s.landing), { phase: "rest" });
  assert.deepEqual(openingState(s, s.end - 0.001), { phase: "rest" });
  assert.deepEqual(openingState(s, s.end), { phase: "done" });
  // Progress never runs backwards.
  let before = -1;
  for (let t = s.gather; t < s.landing; t += 0.01) {
    const g = openingState(s, t);
    assert.ok(g.ring >= before);
    before = g.ring;
  }
});

test("the opening starts only when the audio clock is running and advancing", () => {
  const base = { firstTime: 0.5, waitedMs: 20 };
  assert.equal(audioGate({ ...base, state: "running", currentTime: 0.52 }), "go");
  // "running" but the clock has not moved yet: one more frame.
  assert.equal(audioGate({ ...base, state: "running", currentTime: 0.5 }), "wait");
  assert.equal(audioGate({ ...base, state: "suspended", currentTime: 0.5 }), "wait");
  // A suspended context's clock does not count even if it reads ahead.
  assert.equal(audioGate({ ...base, state: "suspended", currentTime: 0.9 }), "wait");
});

test("past the ceiling the opening plays silently instead of waiting", () => {
  const stuck = { state: "suspended", firstTime: 0, currentTime: 0 };
  assert.equal(audioGate({ ...stuck, waitedMs: AUDIO_CEILING_MS - 1 }), "wait");
  assert.equal(audioGate({ ...stuck, waitedMs: AUDIO_CEILING_MS }), "silent");
  assert.equal(audioGate({ ...stuck, waitedMs: 50, ceilingMs: 40 }), "silent");
  // Sound that arrives exactly at the ceiling still counts.
  assert.equal(
    audioGate({ state: "running", firstTime: 0, currentTime: 0.01, waitedMs: AUDIO_CEILING_MS }),
    "go",
  );
});

test("the picture is shifted by the output delay, so a tick is heard as its cut is seen", () => {
  assert.equal(outputDelay({ outputLatency: 0.02, baseLatency: 0.005 }), 0.02);
  assert.equal(outputDelay({ outputLatency: 0, baseLatency: 0.005 }), 0.005);
  assert.equal(outputDelay({}), 0);
  assert.equal(outputDelay({ outputLatency: Number.NaN }), 0);
  assert.equal(outputDelay({ outputLatency: 3 }), 0.5);
  // A tick scheduled at t0 + 0.2 with 30 ms of output delay is on screen at t0 + 0.23.
  assert.ok(near(pictureElapsed(10.23, 10, 0.03), 0.2));
  assert.ok(pictureElapsed(10, 10.13, 0) < 0, "during the lead the picture has not started");
});

test("a fixed correction delays the picture further, and a test build can change it", () => {
  assert.deepEqual(AV_OFFSET_MS, { mac: 90, other: 60 });
  assert.equal(avOffset("mac"), 0.09);
  assert.equal(avOffset("other"), 0.06);
  assert.equal(avOffset("mac", 140), 0.14);
  assert.equal(avOffset("mac", 0), 0);
  assert.equal(avOffset("mac", -20), -0.02);
  // Nonsense falls back to the constant.
  for (const bad of [null, undefined, Number.NaN, Infinity, 5000, "120"])
    assert.equal(avOffset("mac", bad), 0.09);
  // A tick scheduled at t0 + 0.2, nothing reported, the Mac constant: on screen at t0 + 0.29.
  assert.ok(near(pictureElapsed(10.29, 10, 0 + avOffset("mac")), 0.2));
  // With 20 ms reported as well: on screen at t0 + 0.31.
  assert.ok(near(pictureElapsed(10.31, 10, 0.02 + avOffset("mac")), 0.2));
});
