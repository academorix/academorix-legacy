import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_IDLE_MINUTES, idleExpired, msUntilExpiry, timerDelay } from "../idle.function.ts";

const now = Date.parse("2026-11-13T12:00:00Z");
const min = 60_000;

test("idle: locks at the timeout, not before", () => {
  assert.equal(idleExpired(now - 29 * min, now, 30), false);
  assert.equal(idleExpired(now - 30 * min, now, 30), true);
  assert.equal(idleExpired(now - 5 * min, now, 5), true);
  assert.equal(idleExpired(now, now, 5), false);
});

test("idle: a timeout the server did not give reads as the default, never as 'no lock'", () => {
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(idleExpired(now - (DEFAULT_IDLE_MINUTES - 1) * min, now, bad), false);
    assert.equal(idleExpired(now - DEFAULT_IDLE_MINUTES * min, now, bad), true);
  }
});

test("expiry: time left until the operator maximum age", () => {
  assert.equal(msUntilExpiry("2026-11-13T12:10:00Z", now), 10 * min);
  assert.equal(msUntilExpiry("2026-11-13T11:00:00Z", now), 0);
  assert.equal(msUntilExpiry(null, now), null);
  assert.equal(msUntilExpiry("not a time", now), null);
});

test("timer delays stay inside what setTimeout takes", () => {
  assert.equal(timerDelay(5_000), 5_000);
  assert.equal(timerDelay(40 * 86_400_000), 86_400_000);
});
