/*
 * ACA-2823: mockups stay legible on a phone.
 *
 * Behaviour: the fit maths (src/components/land/kit/fit-rule.ts) keeps a live screen at a readable
 * scale on a phone and says when the box shows a crop that scrolls; a desktop width is unchanged.
 * Source pins: every live screen asks for the floor; the crop mode, the table scroll cue and the
 * code block that scrolls inside its card are in the stylesheets; the scrolling table cards are
 * keyboard stops with a name; the /product/staff name no longer shares a line with its caption.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { fitCrops, fitScale } from "../../src/components/land/kit/fit-rule.ts";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(resolve(web, ...p), "utf8");
const css = (name) => read("src", "styles", "land", name);

const PHONE = 390;
const DESKTOP = 1440;
const rule = { w: 1440, min: 0.85, minBelow: 767 };

describe("fit maths", () => {
  it("fits a board to its box on a desktop, floor or not", () => {
    assert.equal(fitScale(720, 0, rule, DESKTOP), 0.5);
    assert.equal(fitCrops(720, 0, rule, DESKTOP), false);
  });

  it("keeps a desktop board at a readable scale on a phone and says the box crops", () => {
    // 358 px of box for a 1440 px board would be 0.249 (13 px text at about 3 px)
    assert.equal(fitScale(358, 0, rule, PHONE), 0.85);
    assert.equal(fitCrops(358, 0, rule, PHONE), true);
  });

  it("leaves a phone-sized board alone on a phone (it fits above the floor)", () => {
    const phoneBoard = { w: 390, min: 0.85, minBelow: 767 };
    assert.equal(fitScale(358, 0, phoneBoard, PHONE), 358 / 390);
    assert.equal(fitCrops(358, 0, phoneBoard, PHONE), false);
  });

  it("is unchanged for a rule without a floor, and without a viewport the floor waits", () => {
    assert.equal(fitScale(358, 0, { w: 1440 }, PHONE), 358 / 1440);
    assert.equal(fitScale(358, 0, rule), 358 / 1440);
    assert.equal(fitScale(400, 300, { w: 1600, h: 600, max: 2 }), 0.5);
  });

  it("a floor without minBelow applies at every width", () => {
    assert.equal(fitScale(358, 0, { w: 1440, min: 0.6 }, DESKTOP), 0.6);
  });
});

describe("source pins", () => {
  it("every live screen asks for the readable floor on a phone", () => {
    const src = read("src", "components", "land", "kit", "live-shot.tsx");
    assert.match(src, /LIVE_SHOT_READABLE_SCALE = 0\.85/);
    assert.match(src, /min: LIVE_SHOT_READABLE_SCALE, minBelow: LIVE_SHOT_PHONE_MAX/);
    assert.match(src, /"--fit-h"/);
  });

  it("the fit hook marks a cropped box and makes it a keyboard stop", () => {
    const src = read("src", "components", "land", "kit", "fit-scale.tsx");
    assert.match(src, /data-fit-crop/);
    assert.match(src, /setAttribute\("tabindex", "0"\)/);
  });

  it("the crop mode and the scroll cue are in fit.css", () => {
    const fit = css("fit.css");
    assert.match(fit, /\[data-fit\]\[data-fit-crop\] \{/);
    assert.match(fit, /overflow-x: auto !important/);
    assert.match(fit, /\.ld-scroll-cue \{/);
    assert.match(fit, /background-attachment: local, local, scroll, scroll/);
  });

  it("the scrolling table cards are keyboard stops with a name and a cue", () => {
    const ai = read("src", "components", "land", "sections", "ai", "sections.tsx");
    assert.match(ai, /className="ai-table-wrap ld-scroll-cue"\s+role="region"\s+tabIndex=\{0\}/);
    const wl = read("src", "components", "land", "sections", "white-label", "sections.tsx");
    assert.equal((wl.match(/ld-scroll-cue is-ground/g) ?? []).length, 2);
    assert.equal((wl.match(/tabIndex=\{0\}/g) ?? []).length >= 2, true);
    const addons = read(
      "src",
      "components",
      "land",
      "sections",
      "addons",
      "shared",
      "sections.tsx",
    );
    assert.match(addons, /ao-table-wrap ld-scroll-cue/);
  });

  it("the webhook code block scrolls inside its card", () => {
    const grow = css("tours-grow.css");
    assert.match(grow, /\.tg-code \{[^}]*align-self: stretch;[^}]*max-inline-size: 100%;/);
    const blocks = read("src", "components", "land", "sections", "tours-grow", "blocks.tsx");
    assert.match(blocks, /className="tg-code" role="region" tabIndex=\{0\}/);
  });

  it("the /product/staff name and caption no longer share one line", () => {
    const staff = css("staff-frames.css");
    assert.match(
      staff,
      /\[data-shot="modules\/staff-photos-2"\][^{]*\.row:has\(> \.ms-av\) \{\s*flex-wrap: wrap;/,
    );
  });
});
