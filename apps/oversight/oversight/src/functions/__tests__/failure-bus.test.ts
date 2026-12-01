import assert from "node:assert/strict";
import { test } from "node:test";

import { HUSH_MS, createFailureBus } from "../failure-bus.function.ts";

test("listeners hear a failure and a replay, and stop when they unsubscribe", () => {
  const bus = createFailureBus(() => 0);
  const heard: unknown[] = [];
  let replays = 0;
  const off = bus.onFailed((e) => heard.push(e));
  const offReplay = bus.onReplayed(() => (replays += 1));
  bus.failed("a");
  bus.replayed();
  off();
  offReplay();
  bus.failed("b");
  bus.replayed();
  assert.deepEqual(heard, ["a"]);
  assert.equal(replays, 1);
});

test("a listener that unsubscribes while the bus is calling does not break the others", () => {
  const bus = createFailureBus(() => 0);
  const heard: string[] = [];
  const off = bus.onFailed(() => {
    heard.push("first");
    off();
  });
  bus.onFailed(() => heard.push("second"));
  bus.failed(1);
  bus.failed(2);
  assert.deepEqual(heard, ["first", "second", "second"]);
});

test("toasts are hushed for a moment and then speak again, each kind on its own", () => {
  let clock = 1000;
  const bus = createFailureBus(() => clock);
  assert.equal(bus.isHushed("error"), false);
  bus.hush("error");
  assert.equal(bus.isHushed("error"), true);
  assert.equal(bus.isHushed("success"), false);
  clock += HUSH_MS - 1;
  assert.equal(bus.isHushed("error"), true);
  clock += 1;
  assert.equal(bus.isHushed("error"), false);
});

test("a shorter hush never cuts a longer one", () => {
  let clock = 0;
  const bus = createFailureBus(() => clock);
  bus.hush("success", 5000);
  bus.hush("success", 100);
  clock = 4000;
  assert.equal(bus.isHushed("success"), true);
  clock = 5000;
  assert.equal(bus.isHushed("success"), false);
});
