import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const { fold, matches } = await import("../../src/components/land/sections/demo/picker-match.ts");

const L = ["Café", "Football", "Müller", "إمارات", "Ёлка"];
const hits = (q) => L.filter((l) => matches(l, q));

test("a blank query matches everything", () => {
  assert.deepEqual(hits(""), L);
  assert.deepEqual(hits("   "), L);
});

test("case and Latin accents do not matter", () => {
  assert.deepEqual(hits("cafe"), ["Café"]);
  assert.deepEqual(hits("FOOT"), ["Football"]);
  assert.deepEqual(hits("muller"), ["Müller"]);
});

test("Arabic alef forms and Russian ё fold together", () => {
  assert.equal(fold("إمارات"), fold("امارات"));
  assert.deepEqual(hits("امارات"), ["إمارات"]);
  assert.deepEqual(hits("елка"), ["Ёлка"]);
});

test("nothing matching is an empty list", () => {
  assert.deepEqual(hits("zzz"), []);
});

test("the picker keeps its words in the library: no hand-built popover, sheet or focus code", () => {
  const src = readFileSync(
    new URL("../../src/components/land/sections/demo/pickers.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!/<dialog\b/.test(src), "no phone sheet");
  assert.ok(!/addEventListener\(/.test(src), "no hand-built outside-press or key listeners");
  assert.ok(!/matchMedia\(/.test(src), "no phone check");
  assert.ok(/Autocomplete\b/.test(src) && /selectionMode: "multiple"/.test(src));
});
