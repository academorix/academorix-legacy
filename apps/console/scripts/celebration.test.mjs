import assert from "node:assert/strict";
import { test } from "node:test";

import {
  burstSeenKey,
  confettiPieces,
  shouldBurst,
} from "../src/components/onboarding/celebration-model.ts";

test("the burst plays once, only for a run completed in this session", () => {
  assert.equal(shouldBurst({ fresh: true, seen: false, reducedMotion: false }), true);
  assert.equal(shouldBurst({ fresh: false, seen: false, reducedMotion: false }), false);
  assert.equal(shouldBurst({ fresh: true, seen: true, reducedMotion: false }), false);
});

test("reduced motion never throws confetti", () => {
  assert.equal(shouldBurst({ fresh: true, seen: false, reducedMotion: true }), false);
});

test("the seen key names the run", () => {
  assert.notEqual(burstSeenKey("a"), burstSeenKey("b"));
});

test("the pieces are the same every time, spread both sides, brand tones only", () => {
  const a = confettiPieces(28);
  assert.deepEqual(a, confettiPieces(28));
  assert.equal(a.length, 28);
  assert.ok(a.some((p) => p.dx < 0) && a.some((p) => p.dx > 0));
  assert.ok(a.every((p) => ["accent", "success", "warning", "foreground"].includes(p.tone)));
  assert.ok(a.every((p) => p.delay >= 0 && p.delay < 0.25));
});
