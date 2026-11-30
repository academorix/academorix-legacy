import assert from "node:assert/strict";
import { test } from "node:test";
import {
  missingProviders,
  parseList,
} from "../../src/core/scripts/deploy/provider-smoke.script.mjs";

test("parses the expected provider list", () => {
  assert.deepEqual(parseList(" google, apple ,,"), ["google", "apple"]);
  assert.deepEqual(parseList(undefined), []);
});

test("reports expected providers that are not enabled", () => {
  assert.deepEqual(missingProviders(["google", "apple"], ["google"]), ["apple"]);
  assert.deepEqual(missingProviders([], ["google"]), []);
});
