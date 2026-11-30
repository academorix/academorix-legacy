#!/usr/bin/env node
/*
 * Sentinel for ACA-2838 (CTO ruling 30 Nov 2026): the self-hosted Chatwoot support chat was
 * cancelled on 29 Nov 2026 and support runs on Zoho Desk, so no product code names it any more:
 * no widget, loader, setting, secret, endpoint field, registry row or catalogue entry.
 *
 * It reads every code file under the product's code roots (apps, packages, services, tests, tools)
 * and fails on any file that names Chatwoot, except the few listed in ALLOWED, each with the reason
 * it must keep the name (a migration that retires it, an applied migration that is never edited, or
 * a test that proves it is gone).
 *
 * Widened for the infra removal (ACA-2838, CTO ruling (b), 30 Nov 2026): every text file under infra/,
 * .github/ and docs/runbooks/ is read too, Markdown included, because nothing was ever provisioned by
 * Terraform or CDK and the ops code, workflows and runbooks no longer carry the tool. One exemption,
 * exact: section 13.4 of docs/runbooks/gcp-infra.md, the owner's removal steps for the data-free
 * bootstrap leftovers of 27 Nov in academorix-staging, which must keep naming them until the owner has
 * run it. ADRs (an addendum records the withdrawal), history files, changelogs, review sheets and
 * .gitleaks.toml sit outside the scanned roots and may keep the name; so may the ci/ ops tests, whose
 * fixtures prove a withdrawn app is refused. Run: node --test ci/scripts/no-chatwoot-in-code.test.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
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

/** Ops infrastructure, workflows and runbooks (ACA-2838 infra removal, CTO ruling (b), 30 Nov 2026). */
const OPS_ROOTS = ["infra", ".github", "docs/runbooks"];

/** Generated or installed folders that never hold reviewed source under the ops roots. */
const OPS_SKIP_DIRS = new Set([...SKIP_DIRS, ".terraform", "cdk.out"]);

/** The one exempt section: the owner's leftover removal in gcp-infra.md, from its heading to the next. */
const EXEMPT_FILE = "docs/runbooks/gcp-infra.md";
const EXEMPT_HEADING =
  "### 13.4 Cleanup: what the first `--root gcp-ops --env staging` run left in `academorix-staging`";
const LEFTOVER_LINE = "The Chatwoot items here are data-free bootstrap leftovers from 27 Nov.";

/** Every text file under `dir` (a NUL byte marks a binary file), repo-relative. */
function textFiles(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return OPS_SKIP_DIRS.has(entry.name) ? [] : textFiles(path);
    if (!entry.isFile() || readFileSync(path).includes(0)) return [];
    return [relative(repo, path).split("\\").join("/")];
  });
}

/** gcp-infra.md without section 13.4 (exactly that section: its heading up to the next ### heading). */
function withoutExemptSection(text) {
  const start = text.indexOf(`\n${EXEMPT_HEADING}\n`);
  assert.ok(start >= 0, "gcp-infra.md section 13.4 is where the sentinel expects it");
  const end = text.indexOf("\n### ", start + 1);
  assert.ok(end > start, "gcp-infra.md section 13.4 ends at the next ### heading");
  return text.slice(0, start) + text.slice(end);
}

test("no ops infrastructure, workflow or runbook names Chatwoot, but gcp-infra.md section 13.4 (ACA-2838)", () => {
  const files = OPS_ROOTS.flatMap((root) => textFiles(join(repo, root)));
  assert.ok(files.length > 200, `read ${files.length} files under ${OPS_ROOTS.join(", ")}`);
  for (const root of OPS_ROOTS)
    assert.ok(
      files.some((file) => file.startsWith(`${root}/`)),
      `the walk read ${root}/`,
    );
  assert.ok(files.includes(EXEMPT_FILE), "the walk read gcp-infra.md");
  const naming = files.filter((file) => {
    const text = readFileSync(join(repo, file), "utf8");
    return NAME.test(file === EXEMPT_FILE ? withoutExemptSection(text) : text);
  });
  assert.deepEqual(naming, [], "ops files that still name Chatwoot");
});

test("gcp-infra.md section 13.4 keeps the owner's leftover removal steps, and says what they are", () => {
  const text = readFileSync(join(repo, EXEMPT_FILE), "utf8");
  const start = text.indexOf(`\n${EXEMPT_HEADING}\n`);
  const section = text.slice(start, text.indexOf("\n### ", start + 1));
  assert.ok(section.includes(LEFTOVER_LINE), "the one-line note on the leftovers");
  // the three data-free leftovers stay listed with their removal commands until the owner has run them
  for (const step of [
    "--member=serviceAccount:academorix-chatwoot@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.client",
    "--member=serviceAccount:academorix-chatwoot@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.instanceUser",
    "gcloud iam service-accounts delete academorix-chatwoot@academorix-staging.iam.gserviceaccount.com",
    "gcloud artifacts repositories delete academorix-chatwoot --location=europe-west1",
  ])
    assert.ok(section.includes(step), step);
  // the exemption is that section only: the rest of the file is held to the rule above
  assert.doesNotMatch(withoutExemptSection(text), NAME);
});

test("the deleted Chatwoot infrastructure stays deleted", () => {
  const gone = [
    "infra/figentra-ops/chatwoot",
    "ci/scripts/figentra-ops-chatwoot.test.mjs",
    "docs/runbooks/gcp-chatwoot.md",
  ];
  assert.deepEqual(
    gone.filter((path) => existsSync(join(repo, path))),
    [],
  );
});
