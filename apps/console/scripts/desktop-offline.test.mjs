#!/usr/bin/env node
/* Backlog 3D.9: the "can't reach Academorix" retry rhythm and the probe. */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  BACKOFF_FIRST_MS,
  BACKOFF_MAX_MS,
  DOWN_AFTER_MS,
  nextBackoff,
  reachable,
} from "../src/lib/desktop/connectivity.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("the retry delay doubles from 5 s to a ceiling of 60 s", () => {
  const seen = [];
  let d = BACKOFF_FIRST_MS;
  for (let i = 0; i < 6; i++) {
    seen.push(d);
    d = nextBackoff(d);
  }
  assert.deepEqual(seen, [5000, 10000, 20000, 40000, 60000, 60000]);
  assert.equal(nextBackoff(BACKOFF_MAX_MS), BACKOFF_MAX_MS);
  assert.equal(DOWN_AFTER_MS, 10_000);
});

test("any HTTP answer, even a 404, means the API is reachable; a network error means not", async () => {
  globalThis.fetch = async () => new Response("nope", { status: 404 });
  assert.equal(await reachable("https://api.example.test"), true);
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  assert.equal(await reachable("https://api.example.test"), false);
});

test("the probe sends no credentials and reads no body", async () => {
  let init;
  globalThis.fetch = async (_url, i) => {
    init = i;
    return new Response(null, { status: 200 });
  };
  await reachable("https://api.example.test");
  assert.equal(init.method, "HEAD");
  assert.equal(init.mode, "no-cors");
  assert.equal(init.cache, "no-store");
  assert.equal(init.credentials, undefined);
});
