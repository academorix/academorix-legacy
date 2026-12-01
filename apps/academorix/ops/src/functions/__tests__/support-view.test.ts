import assert from "node:assert/strict";
import { test } from "node:test";

import { ENDS_SOON_MINUTES, endsSoon, supportAccess } from "../support-view.ts";

const NOW = Date.parse("2026-11-29T09:00:00Z");
const inMinutes = (n: number) => new Date(NOW + n * 60_000).toISOString();

test("open grants are the ones not yet expired; the next end is the soonest of them", () => {
  const grants = [
    { expiresAt: inMinutes(240) },
    { expiresAt: inMinutes(42) },
    { expiresAt: inMinutes(-5) },
    { expiresAt: inMinutes(90) },
  ];
  assert.deepEqual(supportAccess(grants, NOW), { open: 3, nextEndsAt: inMinutes(42) });
});

test("no open grant: zero and no next end", () => {
  assert.deepEqual(supportAccess([], NOW), { open: 0, nextEndsAt: null });
  assert.deepEqual(supportAccess([{ expiresAt: inMinutes(0) }, { expiresAt: "never" }], NOW), {
    open: 0,
    nextEndsAt: null,
  });
});

test("a grant ends soon within the hour, not after it and not once it has ended", () => {
  assert.equal(endsSoon({ expiresAt: inMinutes(1) }, NOW), true);
  assert.equal(endsSoon({ expiresAt: inMinutes(ENDS_SOON_MINUTES) }, NOW), true);
  assert.equal(endsSoon({ expiresAt: inMinutes(ENDS_SOON_MINUTES + 1) }, NOW), false);
  assert.equal(endsSoon({ expiresAt: inMinutes(-1) }, NOW), false);
  assert.equal(endsSoon({ expiresAt: "soon" }, NOW), false);
});
