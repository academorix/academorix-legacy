import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { rootScripts } from "../../../src/config/tools-map.config.mjs";
import {
  buildToolsPlan,
  groupOf,
  kindOf,
  parseBody,
  targetOf,
} from "../../../src/core/structure/tools-plan.function.mjs";
import { findRepoRoot } from "../../../src/core/repo-root.function.mjs";

const CLI = "packages/academorix/cli";

test("kinds: tests, fixtures, libs, scripts, data, docs", () => {
  assert.equal(kindOf("tools/scripts/api-inventory.test.mjs"), "test");
  assert.equal(kindOf("tools/scripts/__tests__/move-unit.test.mjs"), "test");
  assert.equal(kindOf("tools/ci/migration-safety-fixtures/block.up.sql"), "fixture");
  assert.equal(kindOf("tools/scripts/lib/findings.mjs"), "lib");
  assert.equal(kindOf("tools/runway/src/rules.mjs"), "lib");
  assert.equal(kindOf("tools/scripts/api-inventory.mjs"), "script");
  assert.equal(kindOf("tools/scripts/tours-seed-gen.ts"), "script");
  assert.equal(kindOf("tools/ci/lint-budget.json"), "data");
  assert.equal(kindOf("tools/ci/README.md"), "doc");
});

test("targets: scripts, libs and tests land where the layout says", () => {
  assert.equal(
    targetOf("tools/scripts/api-inventory.mjs", "api", "script"),
    `${CLI}/src/scripts/api/api-inventory.script.mjs`,
  );
  assert.equal(
    targetOf("tools/scripts/lib/findings.mjs", "check", "lib"),
    `${CLI}/src/core/check/findings.function.mjs`,
  );
  assert.equal(
    targetOf("tools/scripts/api-inventory.test.mjs", "api", "test"),
    `${CLI}/__tests__/api/api-inventory.test.mjs`,
  );
  assert.equal(
    targetOf("tools/box/academorix-deploy", "box", "script"),
    `${CLI}/src/scripts/box/academorix-deploy`,
  );
  assert.equal(
    targetOf("tools/ci/pressables-baseline.json", "check", "data"),
    ".generated/pressables-baseline.json",
  );
  assert.equal(
    targetOf("tools/typescript-config/vite-app.json", "typescript-config", "data"),
    "packages/academorix/typescript-config/vite-app.json",
  );
});

test("groups: a path outside every rule has no group, never a guess", () => {
  assert.equal(groupOf("tools/scripts/api-compat.mjs"), "api");
  assert.equal(groupOf("tools/scripts/something-new.mjs"), null);
});

test("a body splits into argv steps; || true is tolerated; shell features are flagged", () => {
  assert.deepEqual(
    parseBody("changeset version && node tools/ci/x.mjs --ratchet").steps.map((s) => s.argv[0]),
    ["changeset", "node"],
  );
  const tolerant = parseBody("node tools/scripts/git-hooks.mjs install || true");
  assert.deepEqual(tolerant.steps, [
    { argv: ["node", "tools/scripts/git-hooks.mjs", "install"], tolerateFailure: true },
  ]);
  assert.equal(parseBody("maestro --device ${D:-x} test apps").shell, true);
  assert.equal(parseBody("turbo run gen:client --filter=@academorix/backend").shell, undefined);
});

test("every command name in the root script table is lowercase kebab-case", () => {
  for (const rule of Object.values(rootScripts)) {
    if (rule === "keep" || rule.startsWith("keep: ")) continue;
    const [group, name] = rule.split(" ");
    assert.match(group, /^[a-z][a-z0-9-]*$/);
    if (name && !name.startsWith("--")) assert.match(name, /^[a-z][a-z0-9-]*$/);
  }
});

test("on the real tree every root script and every tool file is decided and no two files share a target", () => {
  const root = findRepoRoot(import.meta.dirname);
  // once the tools are moved, tools/ holds only the temporary shims and the committed plan is the record
  const fresh = buildToolsPlan(root);
  const plan =
    fresh.summary.toolFiles < 50
      ? JSON.parse(readFileSync(join(root, ".generated/structure/tools.json"), "utf8"))
      : fresh;
  assert.deepEqual(plan.undecided, { rootScripts: [], files: [] });
  const targets = Object.values(plan.files).map((f) => f.to);
  assert.equal(new Set(targets).size, targets.length);
  assert.ok(plan.summary.toolFiles > 500);
  const names = [...plan.commands, ...plan.extraCommands].map((c) => c.command);
  assert.equal(new Set(names).size, names.length, "no two commands share a name");
  assert.deepEqual(Object.keys(plan.rootPackageScriptsAfter).sort(), [
    "academorix",
    "build",
    "dev",
    "format",
    "lint",
    "prepare",
    "test",
    "typecheck",
    "verify",
  ]);
});
