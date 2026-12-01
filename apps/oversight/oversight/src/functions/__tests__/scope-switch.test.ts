import assert from "node:assert/strict";
import { test } from "node:test";

import { MOST_SEGMENTS, PHONE_FIT, scopeSwitchShape } from "../scope-switch.ts";

test("one office in reach draws nothing: there is nothing to choose between", () => {
  assert.equal(scopeSwitchShape([]), "none");
  assert.equal(scopeSwitchShape(["All"]), "none");
  assert.equal(scopeSwitchShape(["All", "Dubai"]), "none");
});

test("three short options are a segmented control at every width, a phone's included", () => {
  assert.equal(scopeSwitchShape(["All", "Dubai", "Sharjah"]), "segment");
  // Nine letters is the most that still fits.
  assert.equal(scopeSwitchShape(["All", "Abcdefghi", "Dubai"]), "segment");
  // Letters are counted as characters a person sees, not UTF-16 units.
  assert.equal(scopeSwitchShape(["الكل", "دبي", "الشارقة"]), "segment");
});

test("a label over nine letters, or a fourth option, keeps the segment off a phone (the picker there instead)", () => {
  assert.equal(scopeSwitchShape(["All", "Abcdefghij", "Dubai"]), "segment_wide");
  assert.equal(scopeSwitchShape(["All", "Dubai", "Sharjah", "Ajman"]), "segment_wide");
});

test("more options than a segmented control holds are the picker at every width", () => {
  assert.equal(scopeSwitchShape(["All", "A", "B", "C", "D"]), "picker");
  assert.equal(MOST_SEGMENTS, 4);
  assert.deepEqual(PHONE_FIT, { options: 3, letters: 9 });
});
