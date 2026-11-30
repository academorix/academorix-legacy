import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/refs in the guide player: the current path reached the reducer through a ref written while
 * rendering. The reducer is inline instead: React runs queued actions during render with that
 * render's reducer, so it reads the current path directly. (useLatest would be wrong here: it is
 * written after commit, so a reducer run during render would see the previous page's path.)
 */
const src = readFileSync(
  new URL("../../src/components/walkthroughs/guide-player.tsx", import.meta.url),
  "utf8",
);

test("the reducer reads the current path directly, with no ref written while rendering", () => {
  assert.match(src, /playerReducer\(steps, s, e, location\.pathname\)/);
  assert.doesNotMatch(src, /path\.current/);
});
