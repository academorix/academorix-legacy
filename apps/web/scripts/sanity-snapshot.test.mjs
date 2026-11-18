/**
 * A Sanity read that times out or cannot connect during `next build` serves the bundled snapshot
 * and logs one line; it never fails the build. At runtime, and for a query or token error, the
 * failure still throws. Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { isUnreachable, mayServeSnapshot, orSnapshot } = await import("../lib/sanity/snapshot.ts");

const timeout = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
const quiet = (fn) => {
  const warn = console.warn;
  const lines = [];
  console.warn = (line) => lines.push(line);
  return fn(lines).finally(() => {
    console.warn = warn;
  });
};

test("the DOMException TIMEOUT_ERR of the failing build counts as unreachable", () => {
  assert.equal(timeout().code, 23);
  assert.equal(isUnreachable(timeout()), true);
});

test("network failures and server errors are unreachable, query and token errors are not", () => {
  assert.equal(
    isUnreachable(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })),
    true,
  );
  assert.equal(isUnreachable(Object.assign(new Error("boom"), { code: "ECONNRESET" })), true);
  assert.equal(isUnreachable(Object.assign(new Error("Bad Gateway"), { statusCode: 502 })), true);
  assert.equal(isUnreachable(Object.assign(new Error("Unauthorized"), { statusCode: 401 })), false);
  assert.equal(isUnreachable(new Error("Expected a GROQ projection")), false);
});

test("a fetch that rejects with a timeout during the build returns the snapshot, with one log line", async () => {
  await quiet(async (lines) => {
    const read = () => Promise.reject(timeout());
    assert.equal(await orSnapshot(read, () => "snapshot", true), "snapshot");
    assert.equal(await orSnapshot(read, async () => "snapshot", true), "snapshot");
    assert.equal(lines.filter((l) => String(l).startsWith("[sanity] unreachable")).length, 1);
  });
});

test("outside the build a timeout still throws, so Next keeps its last good page", async () => {
  await assert.rejects(
    orSnapshot(
      () => Promise.reject(timeout()),
      () => "snapshot",
      false,
    ),
    {
      name: "TimeoutError",
    },
  );
});

test("during the build a query error still throws, and a good read is returned as is", async () => {
  const bad = Object.assign(new Error("Unauthorized"), { statusCode: 401 });
  await assert.rejects(
    orSnapshot(
      () => Promise.reject(bad),
      () => "snapshot",
      true,
    ),
    bad,
  );
  assert.equal(
    await orSnapshot(
      async () => "live",
      () => "snapshot",
      true,
    ),
    "live",
  );
});

test("any next build may serve the snapshot except the production deploy build", () => {
  const build = { NEXT_PHASE: "phase-production-build" };
  assert.equal(mayServeSnapshot(build), true);
  assert.equal(mayServeSnapshot({ ...build, ACADEMORIX_APP_ENV: "staging" }), true);
  assert.equal(mayServeSnapshot({ ...build, ACADEMORIX_APP_ENV: "development" }), true);
  assert.equal(mayServeSnapshot({ ...build, ACADEMORIX_APP_ENV: "production" }), false);
  assert.equal(mayServeSnapshot({ ...build, DEPLOY_TARGET: "prod" }), false);
  assert.equal(mayServeSnapshot({ ...build, DEPLOY_TARGET: "staging" }), true);
  // Not a build at all (runtime): never.
  assert.equal(mayServeSnapshot({}), false);
  assert.equal(mayServeSnapshot({ ACADEMORIX_APP_ENV: "staging" }), false);
});
