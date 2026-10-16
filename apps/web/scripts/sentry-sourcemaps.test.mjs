/** The landing's source-map upload: off without CI credentials, never prints or embeds the token. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { mapFiles, PROJECT, sentryPlan } from "./sentry-sourcemaps.mjs";

test("no token or no org: nothing is uploaded", () => {
  assert.equal(sentryPlan({}), null);
  assert.equal(sentryPlan({ SENTRY_ORG: "acme" }), null);
  assert.equal(sentryPlan({ SENTRY_AUTH_TOKEN: "t" }), null);
  assert.equal(sentryPlan({ SENTRY_AUTH_TOKEN: "__unset__", SENTRY_ORG: "acme" }), null);
});

test("with credentials: inject then upload to the landing project, token only via the environment", () => {
  const plan = sentryPlan({ SENTRY_AUTH_TOKEN: "secret-token", SENTRY_ORG: "acme" }, "/static");
  assert.deepEqual(plan[0], ["sourcemaps", "inject", "/static"]);
  assert.deepEqual(plan[1].slice(0, 3), ["sourcemaps", "upload", "/static"]);
  assert.ok(plan[1].includes(PROJECT));
  assert.ok(!plan[1].includes("--release"));
  assert.ok(!JSON.stringify(plan).includes("secret-token"));
});

test("a release name is passed when the deploy sets one", () => {
  const plan = sentryPlan(
    { SENTRY_AUTH_TOKEN: "t", SENTRY_ORG: "acme", NEXT_PUBLIC_APP_VERSION: "abc1234" },
    "/static",
  );
  assert.deepEqual(plan[1].slice(-2), ["--release", "abc1234"]);
});

test("mapFiles finds source maps at any depth and nothing else", () => {
  const dir = mkdtempSync(join(tmpdir(), "maps-"));
  try {
    mkdirSync(join(dir, "chunks"));
    writeFileSync(join(dir, "a.js"), "");
    writeFileSync(join(dir, "a.js.map"), "");
    writeFileSync(join(dir, "chunks", "b.js.map"), "");
    assert.deepEqual(mapFiles(dir).sort(), [
      join(dir, "a.js.map"),
      join(dir, "chunks", "b.js.map"),
    ]);
    assert.deepEqual(mapFiles(join(dir, "missing")), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
