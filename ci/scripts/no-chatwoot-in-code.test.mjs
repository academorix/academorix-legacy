#!/usr/bin/env node
/*
 * Sentinel for ACA-2838 (CTO ruling 30 Nov 2026): the self-hosted Chatwoot support chat was
 * cancelled on 29 Nov 2026 and support runs on Zoho Desk, so no product code names it any more:
 * no widget, loader, setting, secret, endpoint field, registry row or catalogue entry.
 *
 * It reads every code file under the product's code roots (apps, packages, services, tests, tools)
 * and fails on any file that names Chatwoot, except the few listed in ALLOWED, each with the reason
 * it must keep the name (a migration that retires it, an applied migration that is never edited, or
 * a test that proves it is gone). Docs, ADRs, runbooks, changelogs and review sheets may keep the
 * name; so may the ops infrastructure under the deploy-path lock (infra/, ci/ ops tests, runway),
 * which waits for its own CTO ruling. Run: node --test ci/scripts/no-chatwoot-in-code.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");

/** Where product code lives. */
const ROOTS = ["apps", "packages", "services", "tests", "tools"];

/** Folders that hold installed, built or cached output, never source. */
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".turbo",
  ".expo",
  ".next",
  ".wrangler",
  ".astro",
  ".vercel",
  "coverage",
  "playwright-report",
  "test-results",
  "encore.gen",
  "target",
  "Pods",
]);

/** Code and config files (Markdown is documentation and may keep the name). */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|json|ya?ml|sh|sql|toml)$/;

/** The files that keep the name, and why. Every entry must still name it (no stale entries). */
const ALLOWED = new Map([
  [
    "services/platform/settings/migrations/4_retire_chatwoot.up.sql",
    "the settings migration that clears the retired values",
  ],
  ["services/platform/settings/retire-chatwoot.test.ts", "the test of that migration"],
  [
    "services/platform/website/migrations/2_seed_providers_and_promotion.up.sql",
    "an applied migration: never edited (migration 11 removes the row it seeded)",
  ],
  [
    "services/platform/website/migrations/11_drop_chatwoot.up.sql",
    "the website migration that removes the seeded provider row",
  ],
  ["services/platform/website/migrations.test.ts", "the test of website migration 11"],
  ["services/platform/website/website.test.ts", "proves the provider is gone from the catalogue"],
  ["packages/academorix/domain/src/processors.test.ts", "proves the registry row is gone"],
  [
    "packages/figentra/i18n/src/check/data-hosting-claims.test.ts",
    "proves the old privacy key and claim are gone from every catalogue",
  ],
  ["apps/console/scripts/chat-routes.test.mjs", "proves the console widget modules are gone"],
  [
    "apps/web/scripts/changelog.test.mjs",
    "the public changelog guard: it bans internal tool names, this one among them",
  ],
  [
    "tools/scripts/data/product-map.json",
    "the generated product-boundaries map: stale on the base, rewritten whole by its own lane (node tools/scripts/product-map.mjs)",
  ],
]);

/** Every code file under `dir`, repo-relative. */
function codeFiles(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : codeFiles(path);
    return entry.isFile() && CODE_FILE.test(entry.name) ? [relative(repo, path)] : [];
  });
}

const NAME = /chatwoot/i;

test("no product code names the retired Chatwoot support chat (ACA-2838)", () => {
  const files = ROOTS.flatMap((root) => codeFiles(join(repo, root)));
  assert.ok(files.length > 1000, `read ${files.length} code files: the walk found the tree`);
  const naming = files
    .filter((file) => NAME.test(readFileSync(join(repo, file), "utf8")))
    .map((file) => file.split("\\").join("/"));
  const unexpected = naming.filter((file) => !ALLOWED.has(file));
  assert.deepEqual(unexpected, [], "code that still names Chatwoot");
  const stale = [...ALLOWED.keys()].filter((file) => !naming.includes(file));
  assert.deepEqual(stale, [], "allow-list entries that no longer name it: drop them");
});

test("the deleted Chatwoot modules stay deleted", () => {
  const gone = [
    "services/platform/support/chatwoot.ts",
    "apps/console/src/lib/chatwoot.ts",
    "apps/console/src/lib/chatwoot-policy.ts",
    "apps/console/src/lib/support-chat.ts",
    "apps/console/scripts/chatwoot-policy.test.mjs",
    "apps/mobile/app/help/chat.tsx",
  ];
  const present = gone.filter((file) => {
    try {
      readFileSync(join(repo, file));
      return true;
    } catch {
      return false;
    }
  });
  assert.deepEqual(present, []);
});
