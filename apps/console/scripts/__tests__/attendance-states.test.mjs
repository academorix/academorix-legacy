#!/usr/bin/env node
/*
 * Row 3.17, attendance pass (registers, check-in + credentials, attendance analytics and the
 * athlete drill-down): every load error offers a retry, every empty list is the shared
 * EmptyState (what · why), and no chart series or status label is hard-coded English.
 *   node --test scripts/__tests__/attendance-states.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const files = [
  "attendance/check-in-view.tsx",
  "attendance/credentials-panel.tsx",
  "registers/registers-view.tsx",
  "reports/attendance-analytics-view.tsx",
];
const read = (f) =>
  readFileSync(new URL(`../../src/components/dashboard/${f}`, import.meta.url), "utf8");

test("attendance load errors offer a retry", () => {
  for (const f of files) {
    for (const m of read(f).matchAll(/<(?:ErrorNote|ErrorState)\b[\s\S]*?\/>/g)) {
      assert.match(m[0], /onRetry=/, `${f}: error without onRetry`);
    }
  }
});

test("attendance empty lists use EmptyState with a why line", () => {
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
  }
});

test("attendance charts and labels are translated", () => {
  for (const f of files) {
    const src = read(f);
    // A chart series name shows in tooltips and the legend, so it goes through t().
    assert.doesNotMatch(src, /\bname="[A-Z]/, `${f}: hard-coded chart series name`);
    assert.doesNotMatch(src, /\bname: "[A-Z]/, `${f}: hard-coded series label`);
    assert.doesNotMatch(src, /\} (?:sessions|marks)\b|in a row`/, `${f}: English count`);
  }
});

test("check-in KPI skeleton stops when the board fails", () => {
  assert.match(read("attendance/check-in-view.tsx"), /!board\.isError && \(\s*<KpiStripSkeleton/);
});
