import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MUTATION_NETWORK_MODE,
  QUERY_NETWORK_MODE,
  ageMinutes,
  isWaitingForNetwork,
  networkBannerOf,
  staleKindOf,
} from "./network.ts";

test("reads pause with no network and writes are never queued", () => {
  assert.equal(QUERY_NETWORK_MODE, "online");
  assert.equal(MUTATION_NETWORK_MODE, "always");
});

test("the strip says offline for the browser and unreachable for a server that does not answer", () => {
  assert.equal(networkBannerOf({ online: false, live: "live" }), "offline");
  assert.equal(networkBannerOf({ online: false, live: null }), "offline");
  assert.equal(networkBannerOf({ online: true, live: "offline" }), "unreachable");
  assert.equal(networkBannerOf({ online: true, live: "delayed" }), null);
  assert.equal(networkBannerOf({ online: true, live: "live" }), null);
  // A role with no live surfaces has no word to give, which is not a lost connection.
  assert.equal(networkBannerOf({ online: true, live: null }), null);
});

const base = {
  hasData: true,
  paused: false,
  refreshFailed: false,
  updatedAt: 1_000_000,
  nowMs: 1_000_000,
};

test("a view with rows says why they may be old", () => {
  assert.equal(staleKindOf(base), null);
  assert.equal(staleKindOf({ ...base, paused: true }), "paused");
  assert.equal(staleKindOf({ ...base, refreshFailed: true }), "failed");
  // Paused wins over a failed refresh: nothing newer can come while there is no network.
  assert.equal(staleKindOf({ ...base, paused: true, refreshFailed: true }), "paused");
});

test("rows go old only past the age the surface allows", () => {
  const o = { ...base, staleAfterSeconds: 60 };
  assert.equal(staleKindOf({ ...o, nowMs: 1_000_000 + 60_000 }), null);
  assert.equal(staleKindOf({ ...o, nowMs: 1_000_000 + 60_001 }), "old");
  // No age given: any age is fine. No answer yet: nothing to age.
  assert.equal(staleKindOf({ ...base, nowMs: 9_000_000 }), null);
  assert.equal(staleKindOf({ ...o, updatedAt: 0, nowMs: 9_000_000 }), null);
});

test("a view with no rows has no stale line; a paused one waits for the network", () => {
  assert.equal(staleKindOf({ ...base, hasData: false, paused: true }), null);
  assert.equal(isWaitingForNetwork({ hasData: false, paused: true }), true);
  assert.equal(isWaitingForNetwork({ hasData: true, paused: true }), false);
  assert.equal(isWaitingForNetwork({ hasData: false, paused: false }), false);
});

test("an age is whole minutes", () => {
  assert.equal(ageMinutes(0, 59_999), 0);
  assert.equal(ageMinutes(0, 60_000), 1);
  assert.equal(ageMinutes(0, 7 * 60_000 + 5), 7);
  assert.equal(ageMinutes(10, 5), 0);
});
