/*
 * ACA-2816: the scroll-pinned bands, the sticky page navigation and the scroll-spies.
 *
 * Behaviour: `spyLine` / `spyIndex` (src/components/land/util/scroll-spy.ts), the one rule of the
 * About chapters' rail and the article's contents: start on the first item, move only with a real
 * scroll, never read a tall window as "everything is above the line".
 * Source pins: the pinned /ai journey and the Coach Studio scrub fall back to a plain picture when
 * their driver does not run; the add-on page navigation cannot be taken out of the stack by a
 * hero's own rule; the generated live-shot sheet's scroll entrances never hide a picture.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { SPY_LINE_CAP, spyIndex, spyLine } from "../../src/components/land/util/scroll-spy.ts";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(resolve(web, ...p), "utf8");
const css = (name) => read("src", "styles", "land", name);

describe("scroll-spy", () => {
  it("caps the line, so a tall window reads like a normal one", () => {
    assert.equal(spyLine(900, 1 / 3), 300);
    assert.equal(spyLine(20000, 1 / 3), SPY_LINE_CAP);
    assert.equal(spyLine(20000, 0.5), SPY_LINE_CAP);
    assert.equal(spyLine(-5, 0.5), 0);
  });

  it("is on the first item at the top of the page, whatever the tops say", () => {
    // every heading already above the line (a window as tall as the page): still item 1
    assert.equal(spyIndex([-400, -200, -10, 5], 300, 0), 0);
    assert.equal(spyIndex([-400, -200, -10, 5], 300, 0.4), 0);
    assert.equal(spyIndex([], 300, 0), 0);
  });

  it("follows a real scroll: the last item whose top has reached the line", () => {
    assert.equal(spyIndex([-900, -300, 250, 700], 300, 1200), 2);
    assert.equal(spyIndex([100, 600, 1100, 1600], 300, 40), 0);
    assert.equal(spyIndex([-2000, -1500, -900, -10], 300, 4000), 3);
  });

  it("stays on the first item when none has reached the line yet", () => {
    assert.equal(spyIndex([400, 900], 300, 80), 0);
  });
});

describe("the /ai journey is a plain article until its script has run", () => {
  const src = read("src", "components", "land", "sections", "ai", "scroll-journey.tsx");
  const ai = css("ai.css");

  it("marks its root `data-driver` only once mounted, and drives nothing before that", () => {
    assert.match(src, /const driven = useMounted\(\);/);
    assert.match(src, /data-driver=\{driven \? "" : undefined\}/);
    assert.match(src, /if \(!el \|\| !driven\) return;/);
  });

  it("styles the pin only where the driver is: the same article rules for a root with none", () => {
    for (const sel of [
      ".sj:not([data-driver]) .sj-pin",
      ".sj:not([data-driver]) .sj-words",
      ".sj:not([data-driver]) .sj-block",
      ".sj:not([data-driver]) .sj-stage-wrap",
    ])
      assert.ok(ai.includes(sel), `${sel} is missing from ai.css`);
    assert.match(ai, /\.sj:not\(\[data-driver\]\) \{\s*height: auto;/);
  });

  it("hides a block that is not shown once its fade has run, and shows every block in the article", () => {
    assert.match(ai, /visibility: hidden;\s*transition:/);
    assert.match(ai, /visibility 0s linear var\(--aj-dur-sweep\)/);
    // the article renderings (media list and no-driver) reset it
    assert.equal((ai.match(/visibility: visible;/g) ?? []).length >= 3, true);
  });

  it("reserves less scroll than the first build (62 svh a unit)", () => {
    const unit = Number(/const UNIT_SVH = (\d+);/.exec(src)?.[1]);
    assert.ok(unit > 0 && unit <= 48, `UNIT_SVH is ${unit}`);
  });
});

describe("the Coach Studio scrub settles without its driver", () => {
  const cs = css("coach-studio.css");

  it("flips the track to the finished stack, no pin and no run, if it is never marked data-scrub", () => {
    assert.match(
      cs,
      /\.csl-scrub:not\(\[data-scrub\]\) \{\s*animation: csl-no-driver 1ms 3s forwards;/,
    );
    const frames = /@keyframes csl-no-driver \{([\s\S]*?)\n  \}/.exec(cs)?.[1] ?? "";
    for (const p of ["--sp: 1", "--csl-run: 0px", "--csl-pos: static", "--csl-pin-h: 0px"])
      assert.ok(frames.includes(p), `${p} is missing from csl-no-driver`);
    assert.match(cs, /position: var\(--csl-pos, sticky\);/);
    assert.match(cs, /min-height: var\(--csl-pin-h, /);
  });

  it("reserves at most one screen of run on a desktop", () => {
    const run = Number(/--csl-run: (\d+)svh;/.exec(cs)?.[1]);
    assert.ok(run > 0 && run <= 100, `--csl-run is ${run}svh`);
  });
});

describe("the add-on page navigation stays in the stack", () => {
  it("the e-signatures hero's every-child rule leaves the bar alone", () => {
    const sms = css("addons-sms-sender.css");
    assert.match(sms, /\.ao-es-hero > :not\(\.ao-subnav\) \{\s*position: relative;/);
    assert.doesNotMatch(sms, /\.ao-es-hero > \* \{\s*position: relative;/);
  });

  it("an unlayered guard keeps the bar fixed whatever a hero says about its children", () => {
    const ao = css("addons.css");
    const i = ao.indexOf(".ao-hero > .ao-subnav.lk-pbar {");
    assert.ok(i > 0, "the guard is missing");
    assert.match(ao.slice(i, i + 120), /position: fixed;/);
    // outside any layer: after the last layer block closes at column 0
    assert.ok(
      ao.lastIndexOf("\n}\n", i) > ao.indexOf("@layer components"),
      "the guard sits inside the layer",
    );
  });
});

describe("the generated live-shot sheet's scroll entrances never hide a picture", () => {
  it("the fallbacks sheet is imported after the generated one", () => {
    const g = read("src", "styles", "globals.css");
    assert.ok(g.indexOf("live-shots-box.css") < g.indexOf("scroll-fallbacks.css"));
  });

  it("sets the set-up card's pieces to `forwards` and, under reduced motion, no animation", () => {
    const f = css("scroll-fallbacks.css");
    assert.match(f, /animation-fill-mode: forwards;/);
    assert.match(f, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none;/);
    assert.ok(f.includes(".su-stage,"));
  });
});

describe("the share bar waits for the article", () => {
  it("is parked until the reader has begun it", () => {
    const src = read("src", "components", "land", "sections", "library", "article-client.tsx");
    assert.match(src, /data-parked=\{variant === "bar" && !begun \? "" : undefined\}/);
    assert.match(css("library.css"), /\.rs-sharebar\[data-parked\] \{\s*visibility: hidden;/);
  });
});
