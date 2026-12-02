import assert from "node:assert/strict";
import { test } from "node:test";

import { compareChips, layoutChips, type ChipCandidate } from "../chip-layout.ts";

const chip = (id: string, over: Partial<ChipCandidate> = {}): ChipCandidate => ({
  id,
  x: 100,
  y: 100,
  visible: true,
  status: "free",
  area: 100,
  selected: false,
  hovered: false,
  full: { w: 120, h: 22 },
  short: { w: 60, h: 22 },
  ...over,
});

const formOf = (cs: ChipCandidate[]) =>
  Object.fromEntries(layoutChips(cs).map((p) => [p.id, p.form]));

test("chips far apart all show in full", () => {
  const f = formOf([chip("a", { x: 100 }), chip("b", { x: 400 }), chip("c", { x: 700 })]);
  assert.deepEqual(f, { a: "full", b: "full", c: "full" });
});

test("priority: selected, hovered, then status, then area, then id", () => {
  const order = [
    chip("e", { status: "free", area: 900 }),
    chip("d", { status: "clash", area: 10 }),
    chip("c", { status: "live", area: 10 }),
    chip("b", { hovered: true }),
    chip("a", { selected: true }),
  ]
    .sort(compareChips)
    .map((c) => c.id);
  assert.deepEqual(order, ["a", "b", "d", "c", "e"]);
  assert.ok(
    compareChips(chip("x", { area: 200 }), chip("y", { area: 100 })) < 0,
    "the larger place wins a tie",
  );
  assert.ok(compareChips(chip("a"), chip("b")) < 0, "the id breaks the last tie");
});

test("an overlapping chip shrinks to its short form before it is hidden", () => {
  // two chips 110 px apart: 120 px wide overlaps, 60 px wide (plus the gap) fits
  const f = formOf([
    chip("busy", { x: 100, status: "live" }),
    chip("other", { x: 210, status: "next", full: { w: 120, h: 22 }, short: { w: 60, h: 22 } }),
  ]);
  assert.equal(f.busy, "full");
  assert.equal(f.other, "short");
});

test("only the lowest priorities are hidden when there is no room at all", () => {
  const f = formOf([
    chip("clash", { status: "clash" }),
    chip("live", { status: "live", x: 105 }),
    chip("free", { status: "free", x: 110 }),
  ]);
  assert.equal(f.clash, "full");
  assert.equal(f.live, "hidden");
  assert.equal(f.free, "hidden");
});

test("the chosen and the hovered space always show in full, whatever they overlap", () => {
  const f = formOf([
    chip("a", { status: "clash" }),
    chip("sel", { selected: true, x: 110 }),
    chip("hov", { hovered: true, x: 112 }),
  ]);
  assert.equal(f.sel, "full");
  assert.equal(f.hov, "full");
});

test("a chip with no short form (a free place) is hidden, not shortened, when it clashes", () => {
  const same = { full: { w: 60, h: 22 }, short: { w: 60, h: 22 } };
  const f = formOf([chip("a", { ...same, status: "live" }), chip("b", { ...same, x: 130 })]);
  assert.equal(f.b, "hidden");
});

test("a chip behind the camera or on a hidden level is hidden and takes no room", () => {
  const f = formOf([chip("gone", { visible: false, status: "clash" }), chip("here")]);
  assert.equal(f.gone, "hidden");
  assert.equal(f.here, "full");
});

test("positions put the chip centred over its point, bottom edge on it", () => {
  const [p] = layoutChips([chip("a", { x: 200, y: 150 })]);
  assert.deepEqual([p!.x, p!.y], [140, 128]);
});

test("the layout is stable: the same input gives the same answer, and the input is not changed", () => {
  const input = [chip("b", { x: 100 }), chip("a", { x: 110 }), chip("c", { x: 120 })];
  const ids = input.map((c) => c.id);
  const first = layoutChips(input);
  const second = layoutChips(input);
  assert.deepEqual(first, second);
  assert.deepEqual(
    input.map((c) => c.id),
    ids,
  );
});
