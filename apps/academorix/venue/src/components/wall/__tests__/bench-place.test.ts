import assert from "node:assert/strict";
import { test } from "node:test";

import { benchPlace, solarOffset } from "../bench-place.ts";

test("a longitude's mean solar time is in quarter hours", () => {
  assert.equal(solarOffset(55.27), 3.75); // Dubai: 3.69 h -> 3.75
  assert.equal(solarOffset(0), 0);
  assert.equal(solarOffset(-74), -5); // New York: -4.93 h
});

test("offsets stay inside the world's zones and ignore nonsense", () => {
  assert.equal(solarOffset(400), 14);
  assert.equal(solarOffset(-400), -12);
  assert.equal(solarOffset(Number.NaN), 0);
});

test("the date is today at the pin's own offset", () => {
  const now = new Date("2026-11-17T21:00:00Z");
  assert.deepEqual(benchPlace({ lat: 25.2, lng: 55.27 }, now), {
    date: "2026-11-18",
    utcOffset: 3.75,
  });
  assert.equal(benchPlace({ lat: 51.5, lng: -0.1 }, now).date, "2026-11-17");
});

test("without a pin the device's offset stands", () => {
  const now = new Date("2026-11-17T12:00:00Z");
  const p = benchPlace(null, now);
  assert.equal(p.utcOffset, -now.getTimezoneOffset() / 60);
  assert.match(p.date, /^\d{4}-\d{2}-\d{2}$/);
});
