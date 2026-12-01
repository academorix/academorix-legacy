import assert from "node:assert/strict";
import { test } from "node:test";

import { dubaiToday, isDay, readProblem, READER_NAME_MAX } from "../words-read.function.ts";

test("today is the date in Dubai, not in UTC", () => {
  // 21:30 UTC on 14 Nov is already 15 Nov in Dubai.
  assert.equal(dubaiToday(new Date("2026-11-14T21:30:00Z")), "2026-11-15");
  assert.equal(dubaiToday(new Date("2026-11-14T10:00:00Z")), "2026-11-14");
});

test("a day is a real calendar day", () => {
  assert.equal(isDay("2026-11-30"), true);
  assert.equal(isDay("2026-11-31"), false);
  assert.equal(isDay("2026-02-29"), false);
  assert.equal(isDay("2028-02-29"), true);
  assert.equal(isDay("15/11/2026"), false);
  assert.equal(isDay(""), false);
});

test("a read needs a reader's name and a day that is not in the future", () => {
  const today = "2026-11-16";
  assert.equal(readProblem("Priya Nair", "2026-11-15", today), null);
  assert.equal(readProblem("Priya Nair", today, today), null);
  assert.equal(readProblem("  ", "2026-11-15", today), "reader_missing");
  assert.equal(readProblem("x".repeat(READER_NAME_MAX + 1), "2026-11-15", today), "reader_long");
  assert.equal(readProblem("Priya Nair", "2026-13-01", today), "day_invalid");
  assert.equal(readProblem("Priya Nair", "2026-11-17", today), "day_future");
});
