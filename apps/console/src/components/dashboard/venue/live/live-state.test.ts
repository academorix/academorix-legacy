import assert from "node:assert/strict";
import { test } from "node:test";

import { placeAt } from "./live-state.ts";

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
