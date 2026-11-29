/*
 * The pure parts of the landing's motion kit (ACA-2385, ui.md 5g.11 "Kit"): the in-view rule, the
 * loop's frames, the typewriter's characters and pauses, the count-up's numbers and the phases of a
 * panel that comes and goes (Presence). Also checks that the kit's one entry
 * (src/components/land/kit/motion-kit.tsx) names every piece, so a component never has to reach past it.
 * No browser and no React render: the client pieces are thin over these.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../packages/academorix/cli/src/scripts/structure/ts-resolve.script.mjs";

const KIT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "components",
  "land",
  "kit",
);
const core = await import(join(KIT, "motion-kit-core.ts"));
const tokens = await import(join(KIT, "motion-tokens.ts"));
const inView = await import(join(KIT, "in-view.ts"));

const {
  KIT_TIMINGS,
  countValue,
  graphemes,
  loopFrame,
  presenceDrawn,
  presenceMs,
  presenceNext,
  presenceShown,
  typeDelays,
  typedText,
} = core;

describe("the in-view rule (25 % of the element or 200 px, whichever comes first)", () => {
  const { FIRST_CHANGE_MS, IN_VIEW_PX, IN_VIEW_RATIO, IN_VIEW_STEPS, meetsInView } = inView;
  it("has the numbers ui.md names", () => {
    assert.equal(IN_VIEW_RATIO, 0.25);
    assert.equal(IN_VIEW_PX, 200);
    assert.ok(FIRST_CHANGE_MS <= 1500, "the first change comes within 1.5 s");
  });
  it("a short block needs a quarter of it", () => {
    assert.equal(meetsInView(99, 400), false);
    assert.equal(meetsInView(100, 400), true);
  });
  it("a tall block needs 200 px, never a quarter of a long page", () => {
    assert.equal(meetsInView(199, 2000), false);
    assert.equal(meetsInView(200, 2000), true);
  });
  it("nothing on screen is never in view (no start on mount)", () => {
    assert.equal(meetsInView(0, 0), false);
    assert.equal(meetsInView(0, 100), false);
    assert.equal(meetsInView(-5, 100), false);
  });
  it("the shared observer's steps are fine enough (every 2 %)", () => {
    assert.equal(IN_VIEW_STEPS.length, 51);
    assert.equal(IN_VIEW_STEPS[0], 0);
    assert.equal(IN_VIEW_STEPS.at(-1), 1);
  });
});

describe("loopFrame", () => {
  it("starts on the settled first frame and wraps", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5].map((s) => loopFrame(s, 3)),
      [0, 1, 2, 0, 1, 2],
    );
  });
  it("a demo of fewer than two frames stays put", () => {
    assert.equal(loopFrame(7, 1), 0);
    assert.equal(loopFrame(7, 0), 0);
  });
  it("odd steps never give a frame outside the demo", () => {
    assert.equal(loopFrame(-1, 4), 3);
    assert.equal(loopFrame(Number.NaN, 4), 0);
    assert.equal(loopFrame(2.9, 4), 2);
  });
});

describe("typewriter", () => {
  it("counts characters as a reader sees them", () => {
    assert.deepEqual(graphemes("abc"), ["a", "b", "c"]);
    // an emoji with its skin-tone modifier is one character
    assert.equal(graphemes("👋🏽!").length, 2);
    // an Arabic letter keeps its mark (shadda + fatha on the second letter)
    const ar = graphemes("مُدَرِّب", "ar");
    assert.equal(ar.length, 4);
    assert.equal(ar.join(""), "مُدَرِّب");
  });
  it("types the first n characters, all of them past the end", () => {
    const p = graphemes("Hello");
    assert.equal(typedText(p, 0), "");
    assert.equal(typedText(p, 2), "He");
    assert.equal(typedText(p, 99), "Hello");
    assert.equal(typedText(p, -1), "");
  });
  it("waits longer after a space and longer still after a sentence", () => {
    const d = typeDelays(graphemes("Hi. Go on"), 10);
    // H i . ␠ G o ␠ o n
    assert.deepEqual(d, [10, 10, 10, 40, 20, 10, 10, 20, 10]);
    // Arabic punctuation counts too
    assert.equal(typeDelays(graphemes("نعم، لا"), 10)[4], 40);
  });
  it("a step is a quarter of --motion-quick", () => {
    assert.equal(tokens.TYPE_STEP_MS, Math.round(tokens.DURATION.quick / 4));
    assert.equal(KIT_TIMINGS.typeStep, tokens.TYPE_STEP_MS);
  });
});

describe("count-up", () => {
  it("starts at from and lands on the exact value", () => {
    assert.equal(countValue(0, 1240, 0), 0);
    assert.equal(countValue(0, 1240, 1), 1240);
    assert.equal(countValue(0, 0.1 + 0.2, 1, 2), 0.1 + 0.2, "never a rounding of the target");
  });
  it("runs on the burst curve: most of the way early", () => {
    const half = countValue(0, 1000, 0.25);
    assert.ok(half > 600 && half < 1000, `at a quarter it shows ${half}`);
  });
  it("money in minor units stays whole", () => {
    for (const p of [0.1, 0.33, 0.5, 0.77, 0.99]) {
      assert.ok(Number.isInteger(countValue(0, 149900, p)), `at ${p}`);
    }
  });
  it("keeps the decimals asked for", () => {
    const v = countValue(0, 9.75, 0.5, 1);
    assert.equal(Math.round(v * 10), v * 10);
  });
  it("counts down as well as up", () => {
    const v = countValue(100, 0, 0.5);
    assert.ok(v < 100 && v > 0);
  });
  it("runs over two sweeps", () => {
    assert.equal(tokens.COUNT_UP_MS, tokens.DURATION.sweep * 2);
  });
});

describe("presence", () => {
  it("opens, settles, closes and settles", () => {
    let p = "closed";
    p = presenceNext(p, "show");
    assert.equal(p, "opening");
    p = presenceNext(p, "done");
    assert.equal(p, "open");
    p = presenceNext(p, "hide");
    assert.equal(p, "closing");
    p = presenceNext(p, "done");
    assert.equal(p, "closed");
  });
  it("turns round from where it is when cut short", () => {
    assert.equal(presenceNext("closing", "show"), "opening");
    assert.equal(presenceNext("opening", "hide"), "closing");
  });
  it("ignores what does not change it", () => {
    assert.equal(presenceNext("open", "show"), "open");
    assert.equal(presenceNext("closed", "hide"), "closed");
    assert.equal(presenceNext("open", "done"), "open");
  });
  it("in on snap, out on quick (snap × exit-ratio), instant under reduced motion", () => {
    assert.equal(presenceMs("opening", false), tokens.DURATION.snap);
    assert.equal(presenceMs("closing", false), tokens.DURATION.quick);
    assert.equal(presenceMs("opening", true), 0);
    assert.equal(presenceMs("closing", true), 0);
    assert.equal(presenceMs("open", false), 0);
    assert.equal(KIT_TIMINGS.presenceIn, tokens.DURATION.snap);
    assert.equal(KIT_TIMINGS.presenceOut, tokens.DURATION.quick);
  });
  it("draws the content unless closed, and tells assistive tech only what stays", () => {
    assert.equal(presenceDrawn("closed"), false);
    assert.equal(presenceDrawn("closing"), true);
    assert.equal(presenceShown("closing"), false);
    assert.equal(presenceShown("opening"), true);
  });
});

describe("the kit's one entry", () => {
  const entry = readFileSync(join(KIT, "motion-kit.tsx"), "utf8");
  it("names every piece", () => {
    for (const name of [
      "useDemoInView",
      "useLoop",
      "useReducedMotion",
      "useTabHidden",
      "Reveal",
      "Stagger",
      "LoopDemo",
      "LoopStage",
      "Typewriter",
      "CountUp",
      "Presence",
      "MotionRuntime",
    ]) {
      assert.match(entry, new RegExp(`\\b${name}\\b`), name);
    }
    assert.match(entry, /export \* from "\.\/motion-tokens"/);
  });
  it("Presence's CSS reads the tokens, never a typed time", () => {
    const css = readFileSync(join(KIT, "..", "..", "..", "styles", "land", "motion.css"), "utf8");
    const at = css.indexOf(".mk-presence {");
    assert.ok(at > 0, "no .mk-presence block");
    const block = css.slice(at, css.indexOf(".mk-presence-in", at));
    assert.doesNotMatch(block, /\d+m?s\b/);
    assert.match(block, /var\(--motion-snap\) var\(--ease-burst\)/);
    assert.match(block, /var\(--motion-quick\) var\(--ease-drive\)/);
  });
});
