import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PIN_LENGTHS,
  pinActionOf,
  pinEnd,
  pinLengthOf,
  repinUntil,
  spaceDepth,
  spaceHref,
} from "../spaces-model.ts";

const now = new Date("2026-11-29T10:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

test("a space's address carries its path only, encoded", () => {
  assert.equal(spaceHref("t_1.b2.u10"), "/communication/community/spaces/t_1.b2.u10");
  assert.equal(spaceHref("a b"), "/communication/community/spaces/a%20b");
});

test("pin lengths end on the right day; forever has no end; none passes 30 days", () => {
  assert.equal(pinEnd("forever", now), null);
  assert.equal(pinEnd("day", now), new Date(now.getTime() + DAY).toISOString());
  assert.equal(pinEnd("week", now), new Date(now.getTime() + 7 * DAY).toISOString());
  for (const l of PIN_LENGTHS) {
    const end = pinEnd(l, now);
    if (end) assert.ok(new Date(end).getTime() - now.getTime() <= 30 * DAY);
  }
});

test("a picker's answer becomes a pin length or nothing", () => {
  assert.equal(pinLengthOf("weeks2"), "weeks2");
  assert.equal(pinLengthOf("year"), null);
  assert.equal(pinLengthOf(null), null);
});

test("the menu offers pin or unpin only on the server's say-so", () => {
  assert.equal(pinActionOf({ canPin: false, pinned: false }), null);
  assert.equal(pinActionOf({ canPin: false, pinned: true }), null);
  assert.equal(pinActionOf({ canPin: true, pinned: false }), "pin");
  assert.equal(pinActionOf({ canPin: true, pinned: true }), "unpin");
});

test("undoing an unpin keeps an end that is still ahead, and drops one that passed", () => {
  const ahead = new Date(now.getTime() + DAY).toISOString();
  const passed = new Date(now.getTime() - DAY).toISOString();
  assert.equal(repinUntil({ pinnedUntil: ahead }, now), ahead);
  assert.equal(repinUntil({ pinnedUntil: passed }, now), undefined);
  assert.equal(repinUntil({ pinnedUntil: null }, now), undefined);
});

test("a space's depth follows its listed parents, and a loop can't hang it", () => {
  const byPath = new Map([
    ["r", { parentPath: null }],
    ["r.b", { parentPath: "r" }],
    ["r.b.t", { parentPath: "r.b" }],
  ]);
  assert.equal(spaceDepth({ parentPath: null }, byPath), 0);
  assert.equal(spaceDepth({ parentPath: "r" }, byPath), 1);
  assert.equal(spaceDepth({ parentPath: "r.b" }, byPath), 2);
  const loop = new Map([
    ["x", { parentPath: "y" }],
    ["y", { parentPath: "x" }],
  ]);
  assert.ok(spaceDepth({ parentPath: "x" }, loop) <= 2);
});
