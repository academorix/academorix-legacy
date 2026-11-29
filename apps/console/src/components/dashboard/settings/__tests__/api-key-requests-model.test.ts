import assert from "node:assert/strict";
import { test } from "node:test";

import { requestOutcome } from "../api-key-requests-model.ts";

test("API key request outcome names each status class in a word (ACA-949)", () => {
  assert.equal(requestOutcome(200), "succeeded");
  assert.equal(requestOutcome(304), "succeeded");
  assert.equal(requestOutcome(404), "refused");
  assert.equal(requestOutcome(429), "refused");
  assert.equal(requestOutcome(500), "failed");
  assert.equal(requestOutcome(503), "failed");
});
