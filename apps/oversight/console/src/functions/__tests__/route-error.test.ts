import assert from "node:assert/strict";
import { test } from "node:test";

import { isChunkLoadError, requestIdOf } from "../route-error.function.ts";

test("a lazy chunk that did not arrive is told apart from a fault of the page", () => {
  assert.equal(
    isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/x.js")),
    true,
  );
  assert.equal(isChunkLoadError(new Error("error loading dynamically imported module")), true);
  assert.equal(isChunkLoadError(new TypeError("Importing a module script failed.")), true);
  const named = new Error("x");
  named.name = "ChunkLoadError";
  assert.equal(isChunkLoadError(named), true);
  assert.equal(isChunkLoadError(new Error("Cannot read properties of undefined")), false);
  assert.equal(isChunkLoadError(undefined), false);
  assert.equal(isChunkLoadError(null), false);
});

test("the request id of an ApiError is shown, nothing else is invented", () => {
  assert.equal(requestIdOf(Object.assign(new Error("x"), { requestId: "req_123" })), "req_123");
  assert.equal(requestIdOf(Object.assign(new Error("x"), { requestId: "" })), undefined);
  assert.equal(requestIdOf(new Error("x")), undefined);
  assert.equal(requestIdOf("req_1"), undefined);
  assert.equal(requestIdOf(null), undefined);
});
