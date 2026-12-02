import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyCache,
  classifyUpgrade,
} from "../../src/core/scripts/deploy/edge-check.script.mjs";

test("cache passes only when the second GET is a HIT", () => {
  assert.equal(classifyCache("MISS", "HIT").ok, true);
  assert.equal(classifyCache("DYNAMIC", "DYNAMIC").ok, false);
  assert.equal(classifyCache("MISS", "MISS").ok, false);
  assert.equal(classifyCache(undefined, undefined).ok, false);
});

test("upgrade passes on 101, or on a gateway 401 when no token was sent", () => {
  assert.equal(classifyUpgrade(101, { hasToken: true, encore: true }).ok, true);
  assert.equal(classifyUpgrade(401, { hasToken: false, encore: true }).ok, true);
  assert.equal(classifyUpgrade(401, { hasToken: true, encore: true }).ok, false);
  assert.equal(classifyUpgrade(401, { hasToken: false, encore: false }).ok, false);
  assert.equal(classifyUpgrade(400, { hasToken: false, encore: true }).ok, false);
});
