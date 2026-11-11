#!/usr/bin/env node
/* The first-run opening: one schedule for the picture and the sound, with no offset between them. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  OPENING_PACE,
  openingFrame,
  openingSchedule,
  openingSounds,
  tickPitch,
} from "../src/lib/opening-audio.ts";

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
  assert.ok(s.end < 5, "the opening stays under five seconds");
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
