#!/usr/bin/env node
/*
 * Row 3.17, athletes and families pass: an empty section in the athlete or guardian drawer is the
 * shared EmptyState (what · why), never a bare muted paragraph.
 *   node --test scripts/__tests__/athletes-states.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../../src/components/dashboard/athletes/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
const BARE_EMPTY =
  /<p\b[^>]*>\s*\{t\("[^"]*\.(?:empty|noneYet|noCard|notPlacedInTeam)"\)\}\s*<\/p>/;

test("athlete drawer sections use EmptyState for empty lists", () => {
  assert.ok(files.length > 0);
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(src, BARE_EMPTY, `${f}: bare empty paragraph; use EmptyState`);
  }
});
