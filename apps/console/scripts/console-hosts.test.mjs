#!/usr/bin/env node
/*
 * Backlog 3D.5 / 3.14: workspace hosts come from the build env (apex), never a hard-coded host.
 *   node --test scripts/*.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isConsoleApex,
  isWorkspaceSlug,
  normaliseConsoleEnv,
  resolveConsoleApex,
  workspaceFromHost,
  workspaceFromUrl,
} from "../src/lib/console-hosts.ts";

test("apex: per-environment default, override wins, a malformed override throws", () => {
  assert.equal(resolveConsoleApex("production"), "console.academorix.com");
  assert.equal(resolveConsoleApex("prod"), "console.academorix.com");
  assert.equal(resolveConsoleApex("staging"), "staging.console.academorix.com");
  assert.equal(resolveConsoleApex("stage"), "staging.console.academorix.com");
  assert.equal(resolveConsoleApex(undefined), "console.academorix.com");
  assert.equal(
    resolveConsoleApex("production", " Console.Academorix.App "),
    "console.academorix.app",
  );
  for (const bad of [
    "https://x.example.com",
    "x.example.com/",
    "*.example.com",
    "localhost",
    "x.example.com:3000",
  ])
    assert.throws(() => resolveConsoleApex("production", bad), /VITE_CONSOLE_APEX/, bad);
  assert.equal(normaliseConsoleEnv("nonsense"), "development");
  assert.ok(isConsoleApex("console.example.com"));
});

test("a workspace is one label in front of the apex", () => {
  const apex = "staging.console.academorix.com";
  assert.equal(workspaceFromHost("elite.staging.console.academorix.com", apex), "elite");
  assert.equal(workspaceFromHost("ELITE.staging.console.academorix.com:443", apex), "elite");
  assert.equal(workspaceFromHost("a.b.staging.console.academorix.com", apex), null);
  assert.equal(workspaceFromHost("staging.console.academorix.com", apex), null);
  assert.equal(
    workspaceFromHost("elite.console.academorix.com", apex),
    null,
    "production host on a staging build",
  );
  assert.equal(
    workspaceFromHost("www.staging.console.academorix.com", apex),
    null,
    "reserved label",
  );
  assert.ok(isWorkspaceSlug("elite-fc"));
  assert.ok(!isWorkspaceSlug("api"));
  assert.ok(!isWorkspaceSlug("-x"));
});

test("a deep link names a workspace only through an https console host", () => {
  const apex = "console.academorix.com";
  assert.equal(
    workspaceFromUrl("https://elite.console.academorix.com/athletes/ath_1", apex),
    "elite",
  );
  assert.equal(workspaceFromUrl("http://elite.console.academorix.com/", apex), null);
  assert.equal(workspaceFromUrl("academorix://elite.console.academorix.com/", apex), null);
  assert.equal(workspaceFromUrl("https://elite.evil.example.com/", apex), null);
  assert.equal(workspaceFromUrl("https://evil.com/?h=elite.console.academorix.com", apex), null);
  assert.equal(workspaceFromUrl("not a url", apex), null);
});
