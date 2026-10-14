#!/usr/bin/env node
/*
 * Spec 049: workspace hint from the URL host / query.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { CONSOLE_APEX, workspaceFromLocation, isWorkspaceSlug } from "../src/lib/workspace-host.ts";

test("with no env the apex is console.academorix.com", () => {
  assert.equal(CONSOLE_APEX, "console.academorix.com");
});

test("workspaceFromLocation extracts a valid slug from the host", () => {
  assert.equal(workspaceFromLocation("elite.console.academorix.com", ""), "elite");
});

test("workspaceFromLocation works with a port", () => {
  assert.equal(workspaceFromLocation("elite.console.academorix.com:5173", ""), "elite");
});

test("workspaceFromLocation returns null for apex host", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", ""), null);
});

test("workspaceFromLocation returns null for reserved label", () => {
  assert.equal(workspaceFromLocation("www.console.academorix.com", ""), null);
});

test("workspaceFromLocation returns null for nested label", () => {
  assert.equal(workspaceFromLocation("a.b.console.academorix.com", ""), null);
});

test("workspaceFromLocation returns null for unrelated host", () => {
  assert.equal(workspaceFromLocation("evil.example.com", ""), null);
});

test("workspaceFromLocation extracts from ?workspace= query on apex", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", "?workspace=Elite"), "elite");
});

test("workspaceFromLocation returns null for reserved label in query", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", "?workspace=admin"), null);
});

test("workspaceFromLocation returns null for invalid slug in query", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", "?workspace=not valid"), null);
});
