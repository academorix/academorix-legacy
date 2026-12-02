import assert from "node:assert/strict";
import { test } from "node:test";

import { floorAfterChoice, isStale, placeAt } from "../live-state.ts";

test("placeAt gives the academy's date and offset at the instant", () => {
  assert.deepEqual(placeAt("2026-11-12T10:00:00Z", "Asia/Dubai"), {
    date: "2026-11-12",
    utcOffset: 4,
  });
});

test("placeAt moves to the next day when the zone is ahead of UTC", () => {
  assert.equal(placeAt("2026-11-12T21:00:00Z", "Asia/Dubai").date, "2026-11-13");
});

test("placeAt keeps half hours and follows summer time", () => {
  assert.equal(placeAt("2026-11-12T10:00:00Z", "Asia/Kolkata").utcOffset, 5.5);
  assert.equal(placeAt("2026-07-01T10:00:00Z", "Europe/London").utcOffset, 1);
  assert.equal(placeAt("2026-12-01T10:00:00Z", "Europe/London").utcOffset, 0);
});

test("placeAt accepts a time in milliseconds", () => {
  assert.equal(placeAt(Date.parse("2026-11-12T10:00:00Z"), "Asia/Dubai").utcOffset, 4);
});

test("choosing a space on a floor shown alone moves to its floor, in Plan and in 3D", () => {
  assert.equal(floorAfterChoice(0, 2, true, true), 2);
  assert.equal(floorAfterChoice(2, 0, false, true), 0);
  assert.equal(floorAfterChoice(1, 1, true, true), 1);
});

test("on All floors the Plan brings another floor up, and the 3D keeps All floors", () => {
  assert.equal(floorAfterChoice(null, 1, true, true), 1, "Plan draws one floor");
  assert.equal(floorAfterChoice(null, 1, false, true), null, "3D shows every floor");
  assert.equal(
    floorAfterChoice(null, 0, true, true),
    null,
    "the ground is what the Plan draws already",
  );
});

test("a venue with no levels, or a space with none, never changes the floor", () => {
  assert.equal(floorAfterChoice(null, 1, true, false), null);
  assert.equal(floorAfterChoice(0, 1, true, false), 0);
  assert.equal(floorAfterChoice(null, null, true, true), null);
  assert.equal(floorAfterChoice(1, undefined, true, true), 1);
});

test("the page is stale when there is an answer to keep and the refresh failed, paused or is offline", () => {
  const ok = { isError: false, online: true, fetchStatus: "idle" as const, hasData: true };
  assert.equal(isStale(ok), false);
  assert.equal(isStale({ ...ok, isError: true }), true);
  assert.equal(isStale({ ...ok, online: false }), true);
  assert.equal(isStale({ ...ok, fetchStatus: "paused" }), true);
  assert.equal(isStale({ ...ok, fetchStatus: "fetching" }), false);
});

test("with no answer yet nothing is stale", () => {
  assert.equal(
    isStale({ isError: true, online: false, fetchStatus: "paused", hasData: false }),
    false,
  );
});
