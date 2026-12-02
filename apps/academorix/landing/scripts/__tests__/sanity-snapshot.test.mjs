/**
 * A Sanity read that times out or cannot connect during `next build` serves the bundled snapshot
 * and logs one line; it never fails the build. At runtime, and for a query or token error, the
 * failure still throws. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { isUnreachable, mayServeSnapshot, orSnapshot, resetSnapshotState } =
  await import("../../src/functions/sanity/snapshot.function.ts");

beforeEach(() => resetSnapshotState());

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

test("source guard: every Sanity read of the content loader runs inside orSnapshot", async () => {
  const { readFileSync } = await import("node:fs");
  const lines = readFileSync(
    new URL("../../src/constants/marketing/content/index.ts", import.meta.url),
    "utf8",
  ).split("\n");
  // Helpers that only ever do the read; every CALL of one must sit inside orSnapshot.
  const helpers = ["fetchDoc", "fetchLibrary", "fetchOne", "readNavigation", "readSiteSettings"];
  const inside = (i) =>
    lines.slice(Math.max(0, i - 8), i + 1).some((l) => l.includes("orSnapshot("));
  const unwrapped = [];
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    if (line.includes("sanityFetch<")) {
      let owner = null;
      for (let j = i; j >= 0 && !owner; j--) {
        const m = lines[j].match(
          /^(?:export )?(?:async )?function (\w+)|^\s{0,2}const (fetchNav|fetchSettings|fetchOne) =/,
        );
        if (m) owner = m[1] ?? m[2];
      }
      if (!inside(i) && ![...helpers, "fetchNav", "fetchSettings"].includes(owner))
        unwrapped.push(`${i + 1}: ${line.trim()}`);
    }
    for (const h of helpers) {
      const call =
        new RegExp(`(?<!function |const )\\b${h}\\(`).test(line) &&
        !new RegExp(`(function|const) ${h}\\b`).test(line);
      if (call && !inside(i)) unwrapped.push(`${i + 1}: ${line.trim()}`);
    }
  });
  assert.deepEqual(
    unwrapped,
    [],
    "a Sanity read outside orSnapshot would fail the build when Sanity times out",
  );
});

test("after the first unreachable read the build stops asking: one timeout, not one per page", async () => {
  await quiet(async () => {
    let reads = 0;
    const read = () => {
      reads += 1;
      return Promise.reject(timeout());
    };
    assert.equal(await orSnapshot(read, () => "snapshot", true), "snapshot");
    for (let page = 0; page < 50; page += 1) {
      assert.equal(await orSnapshot(read, () => "snapshot", true), "snapshot");
    }
    assert.equal(reads, 1);
  });
});

test("the stop applies to the build only: a runtime read is still attempted and still throws", async () => {
  await quiet(async () => {
    await orSnapshot(
      () => Promise.reject(timeout()),
      () => "snapshot",
      true,
    );
    let reads = 0;
    await assert.rejects(
      orSnapshot(
        () => {
          reads += 1;
          return Promise.reject(timeout());
        },
        () => "snapshot",
        false,
      ),
      { name: "TimeoutError" },
    );
    assert.equal(reads, 1);
  });
});
