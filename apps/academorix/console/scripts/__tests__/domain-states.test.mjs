#!/usr/bin/env node
/*
 * Row 3.17, the remaining domains (safety, medical and documents; messaging and notifications;
 * money; marketing reports; reports and analytics; settings; Studio; auth and onboarding): every
 * load error offers a retry, every empty list or table is the shared EmptyState (what · why), and
 * no chart series is hard-coded English.
 *   node --test scripts/__tests__/domain-states.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("../../src/", import.meta.url).pathname;
const domains = [
  "components/dashboard/safety",
  "components/dashboard/care",
  "components/dashboard/notifications",
  "components/dashboard/commerce",
  "components/dashboard/finance-ops",
  "components/dashboard/marketing",
  "components/dashboard/reports",
  "components/dashboard/analytics",
  "components/dashboard/settings",
  // ACA-312: flows and workflow runs.
  "components/dashboard/flows",
  "components/dashboard/workflows",
  // ACA-312: Studio, auth and onboarding.
  "components/studio",
  "components/dashboard/studio",
  "components/auth",
  "components/signup",
  "components/onboarding",
  "components/dashboard/onboarding",
  "routes",
];
// Inline hints, not empty lists: form hints ("add a line to see the quote"), the plan
// builder's drop zone, and Studio AI's "nothing to change" answer.
const formHints = new Set([
  "components/dashboard/commerce/order-create.tsx",
  "components/dashboard/commerce/payment-plans-view.tsx",
  "components/studio/plan-builder.tsx",
  "components/studio/studio-ai.tsx",
]);
// Not charts: the sign-in slides draw a sample avatar (`<Initials name="M" />`).
const noCharts = new Set(["components/auth/slides.tsx"]);

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return walk(p);
    return p.endsWith(".tsx") && !p.endsWith(".test.tsx") ? [p] : [];
  });
const files = domains.flatMap((d) => walk(join(root, d))).map((p) => p.slice(root.length));
const read = (f) => readFileSync(join(root, f), "utf8");
// Self-closing JSX elements named `name`, whole: a `/>` inside a `{…}` prop (an icon, a link)
// does not end the element, so props after it are still seen.
const elements = (src, name) => {
  const out = [];
  const re = new RegExp(`<(?:${name})\\b`, "g");
  for (const m of src.matchAll(re)) {
    let depth = 0;
    for (let i = m.index + m[0].length; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (depth === 0 && c === ">") {
        out.push(src.slice(m.index, i + 1));
        break;
      }
    }
  }
  return out;
};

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
    for (const el of elements(read(f), "ErrorNote|ErrorState")) {
      assert.match(el, /onRetry=/, `${f}: error without onRetry`);
    }
  }
});

test("empty lists use EmptyState with a why line", () => {
  for (const f of files) {
    const src = read(f);
    if (!formHints.has(f)) {
      assert.doesNotMatch(
        src,
        /<(?:p|li)\b[^>]*>\s*\{tr?\("[^"]*\.(?:empty\w*)"\)\}\s*<\/(?:p|li)>/,
        `${f}: bare empty line; use EmptyState`,
      );
    }
    for (const el of elements(src, "EmptyState")) {
      assert.match(el, /\bwhy=/, `${f}: EmptyState without a why line`);
    }
    // A table's empty slot is the same EmptyState, so it carries the why line too.
    for (const m of src.matchAll(/\bempty=\{\{[\s\S]*?\}\}/g)) {
      assert.match(m[0], /\bdescription:/, `${f}: table empty state without a description`);
    }
  }
});

test("chart series are translated", () => {
  for (const f of files.filter((x) => !noCharts.has(x))) {
    // A chart series name shows in tooltips and the legend, so it goes through t().
    assert.doesNotMatch(read(f), /\bname="[A-Z]/, `${f}: hard-coded chart series name`);
  }
});

test("every new why key exists in en, ar and ru", () => {
  const loc = (l) =>
    JSON.parse(
      readFileSync(
        new URL(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`, import.meta.url),
        "utf8",
      ),
    );
  const [en, ar, ru] = ["en", "ar", "ru"].map(loc);
  for (const f of files) {
    for (const m of read(f).matchAll(/\btr?\("([\w.]+Why)"\)/g)) {
      for (const [name, cat] of Object.entries({ en, ar, ru })) {
        assert.ok(cat[m[1]], `${f}: ${m[1]} missing in ${name}`);
      }
    }
  }
});
