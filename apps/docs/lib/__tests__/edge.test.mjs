// The Worker entry gate (scripts/check-worker-entry.mjs) and the edge rules it checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as edge from "../edge.mjs";
import {
  edgeBehaviourProblems,
  ENTRY,
  workerEntryProblems,
} from "../../scripts/check-worker-entry.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const wrangler = readFileSync(join(app, "wrangler.jsonc"), "utf8");
const entry = readFileSync(join(app, ENTRY), "utf8");

test("the committed wrangler.jsonc and Worker entry pass the gate", () => {
  assert.deepEqual(workerEntryProblems(wrangler, entry), []);
  assert.deepEqual(edgeBehaviourProblems(edge), []);
});

test("the gate refuses OpenNext's bare worker as an entry", () => {
  const bare = wrangler.replace(`"main": "${ENTRY}"`, '"main": ".open-next/worker.js"');
  assert.ok(workerEntryProblems(bare, entry).some((p) => p.includes(".open-next/worker.js")));
});

test("the gate refuses an entry that forwards credentials", () => {
  const leaky = entry.replace(
    "openNext.fetch(withoutCredentials(request)",
    "openNext.fetch(request",
  );
  assert.ok(workerEntryProblems(wrangler, leaky).some((p) => p.includes("withoutCredentials")));
});

test("both environments are on help.academorix.com hosts, staging never indexable", () => {
  assert.match(wrangler, /"pattern": "help\.academorix\.com", "custom_domain": true/);
  assert.match(wrangler, /"pattern": "staging\.help\.academorix\.com", "custom_domain": true/);
  // staging-aws: a zone route on its own domain (a deploy never creates DNS; review-loop.md §4.1).
  assert.match(
    wrangler,
    /"pattern": "help\.academorix\.online\/\*", "zone_name": "academorix\.online"/,
  );
  assert.match(wrangler, /"vars": \{ "ACADEMORIX_APP_ENV": "staging" \}/);
  assert.equal(edge.responseHeaders("staging")["X-Robots-Tag"], "noindex, nofollow");
  assert.equal(edge.responseHeaders("production")["X-Robots-Tag"], undefined);
});
