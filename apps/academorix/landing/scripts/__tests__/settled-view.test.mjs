// The settled page never depends on an observer (ACA-2815, "demos that did not draw at 1440"):
// the rect verdict of the settled-view check, and static checks that the runtimes use it, that a
// page number keeps its real value until it is about to be seen, and that the AI sidekick's first
// frame is the readable intro. No browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { SETTLE_CHECKS_MS, viewVerdict } = await import(
  join(root, "src/components/land/kit/settled-view.ts")
);
const read = (p) => readFileSync(join(root, p), "utf8");
const ENTER_TS = read("src/components/land/kit/enter-client.ts");
const MOTION_TSX = read("src/components/land/kit/motion-client.tsx");
const SIDEKICK_TSX = read("src/components/land/sections/home/ai-sidekick/sidekick-client.tsx");

const box = (top, height, left = 100, width = 600) => ({
  top,
  bottom: top + height,
  left,
  right: left + width,
  width,
  height,
});
const W = 1440;
const H = 900;

describe("viewVerdict: the rect rule of the in-view check", () => {
  it("waits for a box below the window", () => {
    assert.equal(viewVerdict(box(1200, 400), W, H), "wait");
    assert.equal(viewVerdict(box(H, 400), W, H), "wait");
  });

  it("sees a box with 200 px of it, or 25 % of a small one, on screen", () => {
    assert.equal(viewVerdict(box(H - 200, 2000), W, H), "seen");
    assert.equal(viewVerdict(box(H - 199, 2000), W, H), "wait");
    assert.equal(viewVerdict(box(H - 25, 100), W, H), "seen", "25 % of a 100 px box");
    assert.equal(viewVerdict(box(H - 24, 100), W, H), "wait");
  });

  it("sees a tall box that fills the window", () => {
    assert.equal(viewVerdict(box(-300, 2000), W, H), "seen");
  });

  it("calls a box scrolled past 'passed' (entered settled)", () => {
    assert.equal(viewVerdict(box(-700, 600), W, H), "passed");
    assert.equal(viewVerdict(box(-600, 600), W, H), "passed", "bottom exactly at the top edge");
  });

  it("leaves a box with no size alone (display none, collapsed)", () => {
    assert.equal(viewVerdict(box(-50, 0), W, H), "wait");
    assert.equal(viewVerdict(box(100, 300, 0, 0), W, H), "wait");
  });

  it("does not see a box that is off the side (a rail's later cards)", () => {
    assert.equal(viewVerdict(box(100, 300, W + 20, 300), W, H), "wait");
    assert.equal(viewVerdict(box(100, 300, -400, 300), W, H), "wait");
  });
});

describe("the runtimes use the check", () => {
  it("looks again a few times after the start, ending within 5 s", () => {
    assert.ok(SETTLE_CHECKS_MS.length >= 2);
    assert.ok(Math.max(...SETTLE_CHECKS_MS) <= 5000);
  });

  it("enter-client runs it over the parts it still watches, and stops it at teardown", () => {
    assert.match(ENTER_TS, /onViewSettled\(sweepWatched\)/);
    assert.match(ENTER_TS, /stopSweep\?\.\(\)/);
    assert.match(ENTER_TS, /viewVerdict\(/);
  });

  it("motion-client runs it over the entrances it still observes, and stops it at teardown", () => {
    assert.match(MOTION_TSX, /onViewSettled\(sweepEntrances\)/);
    assert.match(MOTION_TSX, /stopSettled\(\);/);
    assert.match(MOTION_TSX, /viewVerdict\(/);
  });

  it("the check reads every rect before it writes", () => {
    for (const [name, text] of [
      ["sweepWatched", ENTER_TS],
      ["sweepEntrances", MOTION_TSX],
    ]) {
      const at = text.indexOf(`const ${name} = () => {`);
      assert.ok(at > -1, `${name} exists`);
      const body = text.slice(at, at + 1400);
      const read = body.indexOf("getBoundingClientRect");
      const write = body.search(/reveal\(|setAttribute\(/);
      assert.ok(read > -1 && write > read, `${name}: rects first, writes after`);
    }
  });
});

describe("a page number keeps its real value until it is about to be seen (item 5)", () => {
  it("the scan never sets a number to its start value", () => {
    const scan = ENTER_TS.slice(ENTER_TS.indexOf("const scanPage = () => {"));
    const numbers = scan.slice(scan.indexOf("big plain numbers on the page"));
    const block = numbers.slice(0, numbers.indexOf("let queued"));
    assert.ok(block.length > 100, "found the page-numbers block");
    assert.ok(!/\barm\(/.test(block), "scanPage does not call arm() for a page number");
    assert.match(block, /observe\(it\.host, "number"\)/);
  });

  it("a number is armed by the preparing observer or on arrival, not at boot", () => {
    assert.match(ENTER_TS, /else if \(counts\.has\(el\)\) armNumber\(el\);/);
    assert.match(ENTER_TS, /if \(kind !== "enter"\) ioPrep\.observe\(el\);/);
    assert.match(ENTER_TS, /armNumber\(host\);\s*played\.add\(host\);/);
  });
});

describe("the AI sidekick's first frame is the readable intro", () => {
  it("the tip and the four role cards are in the markup shown, whatever the phase", () => {
    assert.match(SIDEKICK_TSX, /className="aisk-tip" data-in=""/);
    assert.match(SIDEKICK_TSX, /className="aisk-roles" data-in=""/);
    assert.ok(!/tipShown/.test(SIDEKICK_TSX));
  });
});
