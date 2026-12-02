#!/usr/bin/env node
/*
 * Notice layout at phone width (375px): the text column keeps a minimum width and the actions wrap
 * below it, so a "Get started" tip never reads one word per line. A `flex-1` text column (basis 0)
 * beside the actions in one wrapping row never wraps: the text shrinks to nothing instead.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const src = readFileSync(
  new URL("../../../../../packages/platform/web-ui/src/core/feedback/notice.tsx", import.meta.url),
  "utf8",
);

/** The class list of the element carrying `data-slot="<slot>"`. */
function classesOf(slot) {
  const m = src.match(new RegExp(`<div className="([^"]*)" data-slot="${slot}"`));
  assert.ok(m, `notice.tsx has a ${slot} element`);
  return m[1].split(/\s+/);
}

describe("notice layout", () => {
  it("the text column asks for a minimum width before it gives way", () => {
    const body = classesOf("notice-body");
    assert.ok(
      body.some((c) => /^basis-(?:\d+|\[)/.test(c)),
      "notice-body has a basis-* floor",
    );
    assert.ok(body.includes("grow"), "notice-body grows to fill its line");
    assert.ok(!body.includes("flex-1"), "flex-1 (basis 0) would let the actions squeeze it to 0");
  });

  it("text and actions share one wrapping row, so the actions drop below on a phone", () => {
    const row = src.match(
      /<div className="([^"]*)">\s*<div className="[^"]*" data-slot="notice-body"/,
    );
    assert.ok(row, "notice-body sits in its own row");
    const cls = row[1].split(/\s+/);
    for (const c of ["flex", "flex-wrap", "min-w-0", "flex-1"]) assert.ok(cls.includes(c), c);
    classesOf("notice-actions");
  });

  it("uses no physical left / right spacing (RTL)", () => {
    assert.doesNotMatch(src, /\b(?:ml|mr|pl|pr|left|right)-(?:\d|\[|auto)/);
  });
});
