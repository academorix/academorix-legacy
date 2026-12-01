/**
 * The share cards' Arabic shaping (`src/functions/marketing/og/arabic-shape.function.ts`): Presentation Forms-B
 * in visual order, isolated letters as their own base-letter pieces, lam-alef ligatures, and
 * bidi placement of punctuation. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { rtlWords, shapeRtlWord } from "../../src/functions/marketing/og/arabic-shape.function.ts";

const cps = (pieces) => pieces.map((p) => [...p].map((c) => c.codePointAt(0).toString(16)));

test("a joined word becomes contextual forms, reversed", () => {
  // بحر: beh initial, hah medial, reh final → visual order reh, hah, beh.
  assert.deepEqual(cps(shapeRtlWord("بحر")), [["feae", "fea4", "fe91"]]);
});

test("an isolated letter keeps its base code point in its own piece", () => {
  // وا + ضحة: waw and alef never join forward, so both stand alone.
  const pieces = shapeRtlWord("واضحة");
  assert.deepEqual(cps(pieces), [["fe94", "fea4", "febf"], ["627"], ["648"]]);
});

test("lam + alef is one ligature", () => {
  assert.deepEqual(cps(shapeRtlWord("لا")), [["fefb"]]);
  // الأسعار: after a lone alef, lam + hamza-alef is the isolated ligature.
  assert.ok(shapeRtlWord("الأسعار").some((p) => p.includes("ﻷ")));
});

test("diacritics are dropped", () => {
  assert.deepEqual(shapeRtlWord("بَحْر"), shapeRtlWord("بحر"));
});

test("trailing punctuation moves to the visual left, Latin stays as is", () => {
  assert.equal(shapeRtlWord("واحد،")[0], "،");
  assert.deepEqual(shapeRtlWord("2026."), [".", "2026"]);
  assert.deepEqual(shapeRtlWord("Academorix"), ["Academorix"]);
});

test("rtlWords keeps reading order of words", () => {
  const words = rtlWords("انضم إلى Academorix");
  assert.equal(words.length, 3);
  assert.deepEqual(words[2], ["Academorix"]);
});
