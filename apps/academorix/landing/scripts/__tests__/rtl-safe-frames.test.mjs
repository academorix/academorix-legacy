import assert from "node:assert/strict";
import test from "node:test";

import { rtlSafeFrames } from "../rtl-safe-frames.mjs";

test("a full-bleed or symmetric box becomes inset-inline", () => {
  assert.equal(rtlSafeFrames("a{top:0;left:0;right:0}"), "a{top:0;inset-inline:0}");
  assert.equal(
    rtlSafeFrames("a{left:25%;right:25%;height:12px}"),
    "a{inset-inline:25%;height:12px}",
  );
});

test("a box centred with a negative half-width margin keeps its place in both directions", () => {
  assert.equal(
    rtlSafeFrames("a{position:absolute;left:50%;width:126px;margin-left:-63px}"),
    "a{position:absolute;inset-inline:0;width:126px;margin-inline:auto}",
  );
});

test("a box centred with translateX(-50%) is centred by its margins instead", () => {
  assert.equal(
    rtlSafeFrames("a{position:absolute;left:50%;top:7px;transform:translateX(-50%);min-width:44%}"),
    "a{position:absolute;inset-inline:0;margin-inline:auto;width:fit-content;top:7px;min-width:44%}",
  );
});

test("a frame scaled from its top-left corner keeps its physical side, marked", () => {
  assert.equal(
    rtlSafeFrames("a{left:var(--bz);transform-origin:0 0}"),
    "a{left:var(--bz); /* rtl-physical: scaled from transform-origin 0 0 (no logical form) */transform-origin:0 0;}",
  );
});

test("an auto !important reset of the inline position is marked", () => {
  assert.equal(
    rtlSafeFrames(".sx-win{position:relative;left:auto !important}"),
    ".sx-win{position:relative;left:auto !important; /* rtl-physical: resets the physical position the generated markup sets inline */}",
  );
});

test("a named physical part is marked with its reason", () => {
  assert.match(
    rtlSafeFrames(".fr-iphone .fr-btns i:nth-child(4){left:auto;right:-4.5px}"),
    /left:auto; \/\* rtl-physical: the phone's hardware buttons .*right:-4\.5px; \/\* rtl-physical: the phone's hardware buttons/,
  );
});

test("anything else is left for check-rtl to name", () => {
  for (const css of [
    "a{left:36px;top:0}",
    "a{left:50%;width:120px;margin-left:-40px}",
    "a{left:50%;transform:translateX(-50%);width:20px}",
    "a{left:0;left:auto;right:0}",
    "a{left:0;right:auto}",
  ])
    assert.equal(rtlSafeFrames(css), css);
});

test("a stylesheet with no physical side is returned as it is", () => {
  const css = "/* x */\n@media (min-width: 1px) {\n  .a {\n    inset-inline: 0;\n  }\n}\n";
  assert.equal(rtlSafeFrames(css), css);
});
