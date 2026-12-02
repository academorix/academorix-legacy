// Academorix file contract:
// Purpose: proves full-checks.sh's test steps run what development's ran: `academorix test check` / `test hooks` / `test merge` stand for development's `repo:check:test`, `hooks:test` and `merge:tools:test` (e01c3d8018), and each runs every one of their files at its Window B path (ACA-2958 wb2 gate-files re-read).
// Boundary: reads the CLI's test folder and full-checks.sh; runs no test.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (CI tools); packages/academorix/cli/src/core/scripts/ci/full-checks.sh
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEVELOPMENT_CHECK_TESTS } from "../../src/core/commands/test/check.command.mjs";
import { DEVELOPMENT_HOOKS_TESTS } from "../../src/core/commands/test/hooks.command.mjs";
import { DEVELOPMENT_MERGE_TESTS } from "../../src/core/commands/test/merge.command.mjs";
import { findTests } from "../../src/core/functions/run-steps.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

/** Development's test files of each step, by file name (e01c3d8018). */
const DEVELOPMENT = {
  check: [
    "action-catalogue.test.mjs",
    "addon-facts.test.mjs",
    "addon-manifest.test.mjs",
    "agents-sync.test.mjs",
    "ai-tool-table.test.mjs",
    "api-compat.test.mjs",
    "apps-rule.test.mjs",
    "breach-clock.test.mjs",
    "cast-baseline.test.mjs",
    "declaration-facts.test.mjs",
    "encore-client-split.test.mjs",
    "encore-databases.test.mjs",
    "event-catalogue.test.mjs",
    "field-classes.test.mjs",
    "findings.test.mjs",
    "flag-expiry.test.mjs",
    "id-types.test.mjs",
    "locale-coverage-baseline.test.mjs",
    "mcp-manifest.test.mjs",
    "measure.test.mjs",
    "messaging-facts.test.mjs",
    "module-gates.test.mjs",
    "move-engine.test.mjs",
    "move-proof.test.mjs",
    "move-tool.test.mjs",
    "org-guard-facts.test.mjs",
    "product-map.test.mjs",
    "product-window.test.mjs",
    "regen-landing.test.mjs",
    "repo-check.test.mjs",
    "repo-layout-check.test.mjs",
    "role-gate-guard.test.mjs",
    "sites-routes.test.mjs",
    "store-disclosures.test.mjs",
    "stripe-test-set.test.mjs",
    "write-permissions.test.mjs",
  ],
  hooks: [
    "gen.test.mjs",
    "git-hooks.test.mjs",
    "hooks-config.test.mjs",
    "hooks-fail-closed.test.mjs",
    "hooks-generator.test.mjs",
    "hooks-wrapper.test.mjs",
    "scan-train-commits.test.mjs",
  ],
  merge: ["catalogize.test.mjs", "json-merge.test.mjs", "regen-after-merge.test.mjs"],
};
/** A development test Window B rewrote under another name. */
const RENAMED = {
  "agents-sync.test.mjs": "packages/academorix/cli/__tests__/core/agents/roles.test.mjs",
};
const EXTRA = {
  check: DEVELOPMENT_CHECK_TESTS,
  hooks: DEVELOPMENT_HOOKS_TESTS,
  merge: DEVELOPMENT_MERGE_TESTS,
};

for (const group of Object.keys(DEVELOPMENT)) {
  test(`academorix test ${group} runs every test of development's step`, () => {
    for (const p of EXTRA[group]) assert.ok(existsSync(join(root, p)), p);
    const runs = new Set(
      [...findTests(root, group), ...EXTRA[group].map((p) => join(root, p))].map((p) =>
        basename(p),
      ),
    );
    const missing = DEVELOPMENT[group].filter(
      (n) => !runs.has(n) && !(RENAMED[n] && runs.has(basename(RENAMED[n]))),
    );
    assert.deepEqual(missing, [], `development's ${group} tests the step no longer runs`);
  });
}

test("full-checks.sh still runs those three commands for development's steps", () => {
  const sh = readFileSync(
    join(root, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh"),
    "utf8",
  );
  for (const line of [
    'run "repo:check:test" pnpm academorix test check',
    'run "hooks:test" pnpm academorix test hooks',
    'run "merge:tools:test" pnpm academorix test merge',
  ])
    assert.ok(sh.includes(line), line);
});
