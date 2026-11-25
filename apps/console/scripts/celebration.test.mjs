import assert from "node:assert/strict";
import { test } from "node:test";

import {
  burstSeenKey,
  confettiPieces,
  shouldBurst,
  SPEED_BAR_CLIP,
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

test("ACA-2333: the pieces are accent-led brand speed bars", () => {
  const a = confettiPieces(28);
  const accent = a.filter((p) => p.tone === "accent").length;
  assert.ok(accent >= a.length / 2 - 1, `accent pieces ${accent} of ${a.length}`);
  // The slash: a parallelogram leaning one way, top edge offset from the bottom edge.
  assert.match(SPEED_BAR_CLIP, /^polygon\(/);
  const pts = SPEED_BAR_CLIP.slice(8, -1)
    .split(",")
    .map((p) =>
      p
        .trim()
        .split(/\s+/)
        .map((v) => parseFloat(v)),
    );
  assert.equal(pts.length, 4);
  const [tl, tr, br, bl] = pts;
  assert.equal(tl[1], 0);
  assert.equal(tr[1], 0);
  assert.equal(br[1], 100);
  assert.equal(bl[1], 100);
  assert.ok(tl[0] > bl[0] && tr[0] > br[0], "the bar leans like the brand slash");
});
