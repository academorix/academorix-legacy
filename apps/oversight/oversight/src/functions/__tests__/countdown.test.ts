import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COUNTDOWN_LIMIT_SECONDS,
  clock,
  deadlineOf,
  isWaiting,
  retryAfterOf,
  secondsLeft,
  waitState,
} from "../countdown.function.ts";

test("the wait is read from a refusal that named one, in whole seconds", () => {
  assert.equal(retryAfterOf({ code: "resource_exhausted", retryAfterSeconds: 45 }), 45);
  assert.equal(retryAfterOf({ code: "unavailable", retryAfterSeconds: 2.2 }), 3);
  assert.equal(retryAfterOf({ code: "resource_exhausted" }), undefined);
  assert.equal(retryAfterOf({ code: "resource_exhausted", retryAfterSeconds: 0 }), undefined);
  assert.equal(retryAfterOf({ code: "resource_exhausted", retryAfterSeconds: -4 }), undefined);
  assert.equal(
    retryAfterOf({ code: "resource_exhausted", retryAfterSeconds: Number.NaN }),
    undefined,
  );
  // Another kind of failure never makes a wait, whatever else it carries.
  assert.equal(retryAfterOf({ code: "permission_denied", retryAfterSeconds: 30 }), undefined);
  assert.equal(retryAfterOf(null), undefined);
  assert.equal(retryAfterOf("x"), undefined);
});

test("the deadline is set once and the seconds left come from the clock", () => {
  const deadline = deadlineOf(45, 1_000_000);
  assert.equal(deadline, 1_045_000);
  assert.equal(secondsLeft(deadline, 1_000_000), 45);
  assert.equal(secondsLeft(deadline, 1_000_001), 45);
  assert.equal(secondsLeft(deadline, 1_001_000), 44);
  assert.equal(secondsLeft(deadline, 1_044_001), 1);
  assert.equal(secondsLeft(deadline, 1_045_000), 0);
  assert.equal(secondsLeft(deadline, 9_000_000), 0);
  assert.equal(secondsLeft(null, 1), 0);
  assert.equal(deadlineOf(undefined, 5), null);
  assert.equal(deadlineOf(0, 5), null);
});

test("a screen that was hidden for a minute shows what is truly left", () => {
  const deadline = deadlineOf(90, 0);
  assert.equal(secondsLeft(deadline, 60_000), 30);
  assert.equal(isWaiting(deadline, 60_000), true);
  assert.equal(isWaiting(deadline, 90_000), false);
});

test("the clock is m:ss, with hours only when there are some, in Latin digits", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(5), "0:05");
  assert.equal(clock(45), "0:45");
  assert.equal(clock(60), "1:00");
  assert.equal(clock(725), "12:05");
  assert.equal(clock(3723), "1:02:03");
  assert.equal(clock(-3), "0:00");
  assert.equal(clock(7.9), "0:07");
});

test("a wait is none, counting, long or over", () => {
  assert.equal(waitState(undefined, null, 0), "none");
  assert.equal(waitState(30, deadlineOf(30, 0), 1000), "counting");
  assert.equal(waitState(30, deadlineOf(30, 0), 30_000), "over");
  const long = COUNTDOWN_LIMIT_SECONDS + 1;
  assert.equal(waitState(long, deadlineOf(long, 0), 1000), "long");
  assert.equal(waitState(long, deadlineOf(long, 0), long * 1000), "over");
});
