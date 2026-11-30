import assert from "node:assert/strict";
import { test } from "node:test";

import {
  answerBlock,
  AVAILABILITY_CHOICES,
  availabilityChoice,
  deskMode,
  isFinished,
  loggableCallId,
  loggedTotal,
  mmss,
  oldestWaitNow,
  secondsLeft,
  secondsRunning,
} from "../call-desk.function.ts";

const desk = (over: Record<string, unknown> = {}) =>
  ({
    provider: { status: "up" },
    agent: { availability: "available" },
    queue: [],
    session: null,
    ...over,
  }) as never;

test("the mode is the call in hand, else the queue, else idle", () => {
  assert.equal(deskMode(desk({ session: { state: "open" } })), "on_call");
  assert.equal(deskMode(desk({ session: { state: "wrapping" } })), "wrapping");
  assert.equal(deskMode(desk({ queue: [{ callId: "c1" }] })), "ringing");
  assert.equal(deskMode(desk()), "idle");
  // A call in hand wins over calls ringing behind it.
  assert.equal(
    deskMode(desk({ session: { state: "open" }, queue: [{ callId: "c1" }] })),
    "on_call",
  );
});

test("Answer is blocked by the provider first, then a call in hand, then the agent's own availability", () => {
  assert.equal(answerBlock(desk()), null);
  assert.equal(answerBlock(desk({ provider: { status: "down" } })), "provider_down");
  assert.equal(answerBlock(desk({ provider: { status: "degraded" } })), null);
  assert.equal(answerBlock(desk({ session: { state: "open" } })), "agent_busy");
  assert.equal(answerBlock(desk({ agent: { availability: "busy" } })), "agent_busy");
  assert.equal(answerBlock(desk({ agent: { availability: "away" } })), "agent_unavailable");
  assert.equal(answerBlock(desk({ agent: { availability: "offline" } })), "agent_unavailable");
  assert.equal(
    answerBlock(desk({ provider: { status: "down" }, agent: { availability: "away" } })),
    "provider_down",
  );
});

test("countdowns run on this device's clock between answers and stop at zero", () => {
  assert.equal(secondsLeft(20, 1000, 1000), 20);
  assert.equal(secondsLeft(20, 1000, 6500), 15);
  assert.equal(secondsLeft(20, 1000, 99_000), 0);
  assert.equal(secondsLeft(undefined, 1000, 5000), 0);
  // A clock that went back never adds time.
  assert.equal(secondsLeft(20, 5000, 1000), 20);
  assert.equal(secondsRunning(60, 1000, 4000), 63);
});

test("the timer reads minutes and seconds", () => {
  assert.equal(mmss(0), "00:00");
  assert.equal(mmss(65), "01:05");
  assert.equal(mmss(3725), "62:05");
});

test("an agent chooses available, away or offline; busy is the server's and shows no choice", () => {
  assert.deepEqual([...AVAILABILITY_CHOICES], ["available", "away", "offline"]);
  assert.equal(availabilityChoice("available"), "available");
  assert.equal(availabilityChoice("away"), "away");
  assert.equal(availabilityChoice("offline"), "offline");
  assert.equal(availabilityChoice("busy"), null);
});

test("the wait of the oldest call behind this one is the server's, counted on from the answer", () => {
  assert.equal(oldestWaitNow({ oldestWaitSeconds: 12 }, 1_000, 6_900), 17);
  assert.equal(oldestWaitNow({ oldestWaitSeconds: 0 }, 1_000, 1_000), 0);
  assert.equal(oldestWaitNow({ oldestWaitSeconds: null }, 1_000, 6_900), null);
});

test("a log links to the agent's own call while it is open or wrapping, never to another state", () => {
  assert.equal(loggableCallId({ callId: "c1", state: "open" }), "c1");
  assert.equal(loggableCallId({ callId: "c1", state: "wrapping" }), "c1");
  assert.equal(loggableCallId({ callId: "c1", state: "ringing" }), undefined);
  assert.equal(loggableCallId({ callId: "c1", state: "ended" }), undefined);
  assert.equal(loggableCallId(null), undefined);
});

test("a finished call is ended or missed; the logs on a call add up", () => {
  assert.equal(isFinished("ended"), true);
  assert.equal(isFinished("missed"), true);
  assert.equal(isFinished("wrapping"), false);
  assert.equal(loggedTotal({ complaints: 2, unlicensed: 1, safety: 1 }), 4);
});
