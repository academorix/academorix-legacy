import assert from "node:assert/strict";
import { test } from "node:test";

import { recordGate } from "../record-gate-model";

test("a failed query is an error, even with old data", () => {
  assert.equal(recordGate({ isError: true, hasData: true }, true), "error");
});

test("no data yet is loading", () => {
  assert.equal(recordGate({ isError: false, hasData: false }, false), "loading");
});

test("data without the id is missing; with it, ready", () => {
  assert.equal(recordGate({ isError: false, hasData: true }, false), "missing");
  assert.equal(recordGate({ isError: false, hasData: true }, true), "ready");
});
