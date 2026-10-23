#!/usr/bin/env node
/*
 * Row 3.17, the remaining domains (safety, medical and documents; notifications; money; marketing
 * reports; reports and analytics; settings): every load error offers a retry, every empty list or
 * table is the shared EmptyState (what · why), and no chart series is hard-coded English.
 *   node --test scripts/domain-states.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("../src/components/dashboard/", import.meta.url).pathname;
const domains = [
  "safety",
  "care",
  "notifications",
  "commerce",
  "finance-ops",
  "marketing",
  "reports",
  "analytics",
  "settings",
];
// Inline form hints ("add a line to see the quote"), not empty lists.
const formHints = new Set(["commerce/order-create.tsx", "commerce/payment-plans-view.tsx"]);

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return walk(p);
    return p.endsWith(".tsx") && !p.endsWith(".test.tsx") ? [p] : [];
  });
const files = domains.flatMap((d) => walk(join(root, d))).map((p) => p.slice(root.length));
const read = (f) => readFileSync(join(root, f), "utf8");

test("the guard sees every domain", () => {
  for (const d of domains) {
    assert.ok(
      files.some((f) => f.startsWith(`${d}/`)),
      `${d}: no files found`,
    );
  }
});

test("load errors offer a retry", () => {
  for (const f of files) {
    for (const m of read(f).matchAll(/<(?:ErrorNote|ErrorState)\b[\s\S]*?\/>/g)) {
      assert.match(m[0], /onRetry=/, `${f}: error without onRetry`);
    }
  }
});

test("empty lists use EmptyState with a why line", () => {
  for (const f of files) {
    const src = read(f);
    if (!formHints.has(f)) {
      assert.doesNotMatch(
        src,
        /<(?:p|li)\b[^>]*>\s*\{t\("[^"]*\.(?:empty\w*)"\)\}\s*<\/(?:p|li)>/,
        `${f}: bare empty line; use EmptyState`,
      );
    }
    for (const m of src.matchAll(/<EmptyState\b[\s\S]*?\/>/g)) {
      assert.match(m[0], /\bwhy=/, `${f}: EmptyState without a why line`);
    }
    // A table's empty slot is the same EmptyState, so it carries the why line too.
    for (const m of src.matchAll(/\bempty=\{\{[\s\S]*?\}\}/g)) {
      assert.match(m[0], /\bdescription:/, `${f}: table empty state without a description`);
    }
  }
});

test("chart series are translated", () => {
  for (const f of files) {
    // A chart series name shows in tooltips and the legend, so it goes through t().
    assert.doesNotMatch(read(f), /\bname="[A-Z]/, `${f}: hard-coded chart series name`);
  }
});

test("every new why key exists in en, ar and ru", () => {
  const loc = (l) =>
    JSON.parse(
      readFileSync(
        new URL(`../../../packages/figentra/i18n/locales/${l}.json`, import.meta.url),
        "utf8",
      ),
    );
  const [en, ar, ru] = ["en", "ar", "ru"].map(loc);
  for (const f of files) {
    for (const m of read(f).matchAll(/\bt\("([\w.]+Why)"\)/g)) {
      for (const [name, cat] of Object.entries({ en, ar, ru })) {
        assert.ok(cat[m[1]], `${f}: ${m[1]} missing in ${name}`);
      }
    }
  }
});
