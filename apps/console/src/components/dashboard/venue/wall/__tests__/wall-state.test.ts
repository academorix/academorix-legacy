import assert from "node:assert/strict";
import { test } from "node:test";

import {
  estimateChip,
  fitPlan,
  isStale,
  liveSignature,
  MAX_FONT_PX,
  MIN_FONT_PX,
  STALE_AFTER_MS,
  wallDetail,
  wallFontPx,
} from "../wall-state.ts";

const live = (over: Record<string, unknown> = {}) => ({
  at: "2026-11-17T10:00:00Z",
  lightsOn: ["b", "a"],
  spaces: {
    a: { status: "live" as const, line: "Under-10", count: { in: 13, expected: 14 } },
    b: { status: "hired" as const, line: "Hired" },
  },
  ...over,
});

const words = {
  live: "On now",
  next: "Next",
  hired: "Hired",
  clash: "Clash",
  free: "Free",
  closed: "Closed",
};
const countLine = (c: { in: number; expected: number } | null) =>
  c ? `${c.in} of ${c.expected} in` : null;

test("fresh data is not stale; old data and a failing refresh are", () => {
  const now = 1_000_000;
  assert.equal(isStale({ receivedAt: now - 5_000, now, failing: false }), false);
  assert.equal(isStale({ receivedAt: now - STALE_AFTER_MS - 1, now, failing: false }), true);
  assert.equal(isStale({ receivedAt: now - 1_000, now, failing: true }), true);
});

test("nothing received yet is nothing to stamp", () => {
  assert.equal(isStale({ receivedAt: 0, now: 5_000_000, failing: true }), false);
  assert.equal(isStale({ receivedAt: null, now: 5_000_000, failing: false }), false);
  assert.equal(isStale({ receivedAt: undefined, now: 5_000_000, failing: false }), false);
});

test("the stale limit can be changed", () => {
  assert.equal(isStale({ receivedAt: 0 + 1, now: 20_001, failing: false, maxAgeMs: 10_000 }), true);
});

test("a poll that says the same thing has the same signature, whatever its moment", () => {
  const a = liveSignature(live());
  const b = liveSignature(live({ at: "2026-11-17T10:00:05Z", lightsOn: ["a", "b"] }));
  assert.equal(a, b);
});

test("a changed status, count or floodlight changes the signature", () => {
  const base = liveSignature(live());
  assert.notEqual(
    base,
    liveSignature(
      live({
        spaces: {
          a: { status: "live", line: "Under-10", count: { in: 14, expected: 14 } },
          b: { status: "hired", line: "Hired" },
        },
      }),
    ),
  );
  assert.notEqual(base, liveSignature(live({ lightsOn: ["a"] })));
  assert.notEqual(base, liveSignature(null));
});

test("the wall says the status word and the counts, never what is on", () => {
  const l = live();
  assert.equal(wallDetail("a", l, words, countLine), "On now · 13 of 14 in");
  assert.equal(wallDetail("b", l, words, countLine), "Hired");
  assert.ok(!String(wallDetail("a", l, words, countLine)).includes("Under-10"));
});

test("a free space and a missing state say nothing", () => {
  assert.equal(wallDetail("zzz", live(), words, countLine), null);
  assert.equal(wallDetail("a", null, words, countLine), null);
});

test("the label font grows with the screen between 14 and 30 px", () => {
  assert.equal(wallFontPx(0), MIN_FONT_PX);
  assert.equal(wallFontPx(Number.NaN), MIN_FONT_PX);
  assert.equal(wallFontPx(800), MIN_FONT_PX);
  assert.equal(wallFontPx(1920), 27);
  assert.equal(wallFontPx(7680), MAX_FONT_PX);
});

test("the plan fits its box like an SVG with meet: centred, the shorter side decides", () => {
  const fit = fitPlan({ w: 1000, h: 400 }, [96, 36]); // viewBox 100 x 40 -> scale 10 both ways
  assert.equal(fit.scale, 10);
  assert.equal(fit.x(0), 20);
  assert.equal(fit.y(0), 20);
  const tall = fitPlan({ w: 400, h: 1000 }, [96, 36]); // width decides: scale 4, centred in height
  assert.equal(tall.scale, 4);
  assert.equal(tall.x(0), 8);
  assert.equal(tall.y(0), 8 + (1000 - 160) / 2);
});

test("an estimated label is wider with more text and with a dot", () => {
  const short = estimateChip(6, 20, false);
  const long = estimateChip(20, 20, false);
  assert.ok(long.w > short.w);
  assert.ok(estimateChip(6, 20, true).w > short.w);
  assert.equal(short.h, 35);
});
