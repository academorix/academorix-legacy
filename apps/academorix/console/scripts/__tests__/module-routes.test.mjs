#!/usr/bin/env node
/*
 * Module flags gate routes by path prefix (src/functions/modules.function.ts). A prefix that no longer matches a
 * real route silently stops its flag from gating anything (commerce/communication/pickup did, until
 * 2026-10-14). Every prefix must lead to at least one sidebar link.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
const prefixes = [
  ...read("functions/modules.function.ts").matchAll(/\["(\/[^"]*)",\s*"[A-Za-z]+"\]/g),
].map((m) => m[1]);
const hrefs = [...read("components/dashboard/nav.ts").matchAll(/href: `\$\{D\}(\/[^`?#]*)/g)].map(
  (m) => m[1],
);

test("modules.ts and nav.ts were parsed", () => {
  assert.ok(prefixes.length > 30, `prefixes: ${prefixes.length}`);
  assert.ok(hrefs.length > 30, `hrefs: ${hrefs.length}`);
});

// Settings pages come from the settings registry, not the sidebar.
for (const prefix of prefixes.filter((p) => !p.startsWith("/settings/")))
  test(`module prefix ${prefix} matches a sidebar link`, () =>
    assert.ok(
      hrefs.some((h) => h === prefix || h.startsWith(`${prefix}/`)),
      `no sidebar link under ${prefix}`,
    ));
