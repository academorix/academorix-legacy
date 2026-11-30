import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConnectionState, CustomConnection } from "@academorix/oversight-api";

import {
  addedActions,
  addedTone,
  isWaiting,
  needsAttention,
  splitAdded,
} from "../connection-states.function.ts";

const conn = (id: string, status: ConnectionState) => ({ id, status }) as CustomConnection;

test("a state's tone: connected is done, waiting is waiting, failing and expired are problems", () => {
  assert.equal(addedTone("connected"), "done");
  assert.equal(addedTone("asked"), "waiting");
  assert.equal(addedTone("testing"), "waiting");
  assert.equal(addedTone("failing"), "problem");
  assert.equal(addedTone("expired"), "problem");
  assert.equal(addedTone("not_connected"), "off");
});

test("the list is read again while a connection waits for the other system or a check", () => {
  assert.equal(isWaiting(undefined), false);
  assert.equal(
    isWaiting([conn("a", "connected"), conn("b", "failing"), conn("c", "expired")]),
    false,
  );
  assert.equal(isWaiting([conn("a", "connected"), conn("b", "asked")]), true);
  assert.equal(isWaiting([conn("a", "testing")]), true);
});

test("each state allows its own actions: check, reconnect, disconnect", () => {
  const can = { test: true };
  assert.deepEqual(addedActions("connected", can), {
    test: true,
    reconnect: false,
    disconnect: true,
  });
  assert.deepEqual(addedActions("failing", can), {
    test: true,
    reconnect: false,
    disconnect: true,
  });
  assert.deepEqual(addedActions("expired", can), {
    test: false,
    reconnect: true,
    disconnect: true,
  });
  assert.deepEqual(addedActions("asked", can), { test: false, reconnect: false, disconnect: true });
  assert.deepEqual(addedActions("testing", can), {
    test: false,
    reconnect: false,
    disconnect: true,
  });
  assert.deepEqual(addedActions("not_connected", can), {
    test: false,
    reconnect: false,
    disconnect: true,
  });
});

test("without the right to change settings a card offers nothing", () => {
  for (const s of ["connected", "failing", "expired", "asked"] as const)
    assert.deepEqual(addedActions(s, { test: false }), {
      test: false,
      reconnect: false,
      disconnect: false,
    });
});

test("the views: connected ones, and everything else needs someone", () => {
  assert.equal(needsAttention("connected"), false);
  assert.equal(needsAttention("asked"), true);
  const { connected, needs } = splitAdded([
    conn("a", "connected"),
    conn("b", "failing"),
    conn("c", "asked"),
    conn("d", "connected"),
  ]);
  assert.deepEqual(
    connected.map((c) => c.id),
    ["a", "d"],
  );
  assert.deepEqual(
    needs.map((c) => c.id),
    ["b", "c"],
  );
});
