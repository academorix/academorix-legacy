#!/usr/bin/env node
/*
 * Row 3.17, teams, sessions and scheduling pass: every load error in the schedule offers a retry,
 * and an empty list is the shared EmptyState (what · why), never a bare muted line.
 *   node --test scripts/__tests__/schedule-states.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../../src/components/dashboard/schedule/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
const read = (f) => readFileSync(new URL(f, dir), "utf8");

test("schedule ErrorNotes offer a retry", () => {
  assert.ok(files.length > 0);
  for (const f of files) {
    for (const m of read(f).matchAll(/<ErrorNote\b[\s\S]*?\/>/gs)) {
      assert.match(m[0], /onRetry=/, `${f}: ErrorNote without onRetry`);
    }
  }
});

test("schedule empty lists use EmptyState with a why line", () => {
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(
      src,
      /<(?:p|li)\b[^>]*>\s*\{t\("[^"]*\.(?:empty\w*)"\)\}\s*<\/(?:p|li)>/,
      `${f}: bare empty line; use EmptyState`,
    );
    for (const m of src.matchAll(/<EmptyState\b[\s\S]*?\/>/gs)) {
      assert.match(m[0], /\bwhy=/, `${f}: EmptyState without a why line`);
    }
  }
});
