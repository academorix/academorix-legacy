import assert from "node:assert/strict";
import { test } from "node:test";

import { allStopped, startAllList, stopAllList, type SwitchedOff } from "../ai-stop.ts";

// The domain's rule, restated for the test: exact, or a parent (`coach` covers `coach.brief`).
const isOff: SwitchedOff = (list, c) => list.some((e) => c === e || c.startsWith(`${e}.`));

const FEATURES = ["assistant.chat", "coach", "studio"];

test("stop all adds every running feature and keeps what is off already", () => {
  assert.deepEqual(stopAllList([], FEATURES, isOff), FEATURES);
  assert.deepEqual(stopAllList(["coach", "vision"], FEATURES, isOff), [
    "coach",
    "vision",
    "assistant.chat",
    "studio",
  ]);
});

test("a parent already off counts: its feature is not added twice", () => {
  assert.deepEqual(stopAllList(["assistant"], FEATURES, isOff), ["assistant", "coach", "studio"]);
});

test("all stopped only when every listed feature is off", () => {
  assert.equal(allStopped([], FEATURES, isOff), false);
  assert.equal(allStopped(["coach"], FEATURES, isOff), false);
  assert.equal(allStopped(stopAllList([], FEATURES, isOff), FEATURES, isOff), true);
  assert.equal(allStopped(["assistant", "coach", "studio"], FEATURES, isOff), true);
  assert.equal(allStopped([], [], isOff), false);
});

test("switch all back on removes the listed features and keeps extra entries", () => {
  assert.deepEqual(startAllList(["coach", "vision", "studio", "assistant.chat"], FEATURES), [
    "vision",
  ]);
  assert.deepEqual(startAllList([], FEATURES), []);
});
