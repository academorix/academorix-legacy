#!/usr/bin/env node
/* The welcome's notifications page: the three states and the moves between them. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  NOTIFY_START,
  isAsking,
  notifyView,
  onAnswer,
  onOsState,
} from "../../src/functions/desktop-welcome-model.function.ts";

test("the page shows what the OS says: on, ask or denied", () => {
  assert.equal(notifyView(NOTIFY_START), "ask");
  assert.equal(notifyView(onOsState(NOTIFY_START, "prompt")), "ask");
  assert.equal(notifyView(onOsState(NOTIFY_START, "granted")), "on");
  assert.equal(notifyView(onOsState(NOTIFY_START, "denied")), "denied");
  assert.equal(notifyView(onOsState(NOTIFY_START, "unavailable")), "later");
  assert.ok(isAsking(NOTIFY_START));
  assert.ok(!isAsking(onOsState(NOTIFY_START, "granted")));
});

test("allowing confirms, and going back still shows it on", () => {
  let m = onOsState(NOTIFY_START, "prompt");
  m = onAnswer(m, "granted");
  assert.equal(notifyView(m), "on");
  // Back and forward: the page looks again and the OS still says granted.
  m = onOsState(m, "granted");
  assert.equal(notifyView(m), "on");
  // Pressing the button when it is already on simply confirms.
  assert.equal(notifyView(onAnswer(m, "granted")), "on");
});

test("the page follows System Settings in both directions", () => {
  let m = onAnswer(onOsState(NOTIFY_START, "prompt"), "granted");
  m = onOsState(m, "denied"); // switched off in System Settings, window refocused
  assert.equal(notifyView(m), "denied");
  m = onOsState(m, "granted"); // switched on again
  assert.equal(notifyView(m), "on");
  m = onOsState(onAnswer(onOsState(NOTIFY_START, "prompt"), "denied"), "granted");
  assert.equal(notifyView(m), "on");
});

test("when the OS will not ask, the page says so until the OS has a real answer", () => {
  let m = onAnswer(onOsState(NOTIFY_START, "prompt"), "unavailable");
  assert.equal(notifyView(m), "later");
  m = onOsState(m, "prompt"); // looking again changes nothing: it still would not ask
  assert.equal(notifyView(m), "later");
  m = onOsState(m, "granted"); // allowed later, at the first delivery
  assert.equal(notifyView(m), "on");
  assert.equal(notifyView(onOsState(m, "prompt")), "ask", "a real answer cleared the refusal");
});
