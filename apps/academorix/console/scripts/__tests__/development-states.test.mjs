#!/usr/bin/env node
/*
 * Row 3.17, development and player cards pass (overview, skills, goals, performance, pathways
 * + scouting, awards, and the player card): every load error offers a retry, every empty list
 * is the shared EmptyState (what · why), and no chart series is hard-coded English.
 *   node --test scripts/__tests__/development-states.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const files = [
  "development/awards-view.tsx",
  "development/goal-settings-panel.tsx",
  "development/goals-kit.tsx",
  "development/goals-view.tsx",
  "development/overview-view.tsx",
  "development/pathways-view.tsx",
  "development/performance-view.tsx",
  "development/skills-view.tsx",
  "player-card/athlete-card-panel.tsx",
  "player-card/attribute-radar.tsx",
  "player-card/player-card-preview.tsx",
];
const read = (f) =>
  readFileSync(new URL(`../../src/components/dashboard/${f}`, import.meta.url), "utf8");

test("development load errors offer a retry", () => {
  for (const f of files) {
    for (const m of read(f).matchAll(/<(?:ErrorNote|ErrorState)\b[\s\S]*?\/>/g)) {
      assert.match(m[0], /onRetry=/, `${f}: error without onRetry`);
    }
  }
});

test("development empty lists use EmptyState with a why line", () => {
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(
      src,
      /<(?:p|li)\b[^>]*>\s*\{t\("[^"]*\.(?:empty\w*)"\)\}\s*<\/(?:p|li)>/,
      `${f}: bare empty line; use EmptyState`,
    );
    for (const m of src.matchAll(/<EmptyState\b[\s\S]*?\/>/g)) {
      assert.match(m[0], /\bwhy=/, `${f}: EmptyState without a why line`);
    }
    // A table's empty slot is the same EmptyState, so it carries the why line too.
    for (const m of src.matchAll(/\bempty=\{\{[\s\S]*?\}\}/g)) {
      assert.match(m[0], /\bdescription:/, `${f}: table empty state without a description`);
    }
  }
});

test("development charts are translated", () => {
  for (const f of files) {
    const src = read(f);
    // A chart series name shows in tooltips and the legend, so it goes through t().
    assert.doesNotMatch(src, /\bname="[A-Z]/, `${f}: hard-coded chart series name`);
    assert.doesNotMatch(src, /<caption\b[^>]*>[^<]*\}\s+[a-z]/, `${f}: English caption`);
  }
});
