// Academorix file contract:
// Purpose: tests for the commands that replaced development's root scripts (ACA-2999): each is registered, loads, and points at files that exist.
// Boundary: node:test; reads the command files and the registry only, runs nothing.
// Runtime: node (`pnpm academorix test check`).
// Governing contract: packages/academorix/cli/AGENTS.md
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { legacyScripts } from "../../src/config/legacy-scripts.config.mjs";
import { commands } from "../../src/core/commands/index.mjs";
import { findRepoRoot } from "../../src/core/functions/repo-root.function.mjs";

const root = findRepoRoot(import.meta.dirname);

/** the old root script -> the command that replaced it (ACA-2999) */
const MOVED = {
  "recorder:test": ["test", "recorder"],
  "migrations:order": ["check", "migration-order"],
  "migrations:sweep": ["check", "migration-sweep"],
  "migrations:guard": ["check", "migration-guard"],
  gen: ["gen", "api"],
  "gen:check": ["gen", "api"],
  "ai:red-team": ["test", "ai-red-team"],
  "api:mcp-manifest": ["gen", "mcp-manifest"],
  "api:mcp-manifest:check": ["gen", "mcp-manifest"],
  "ai:tool-table": ["gen", "ai-tool-table"],
  "ai:tool-table:check": ["gen", "ai-tool-table"],
  "breach:clock": ["deploy", "breach-clock"],
  "stripe:test-set": ["deploy", "stripe-test-set"],
  "store:disclosures": ["mobile", "store-disclosures"],
  "deps:scan": ["check", "dependency-scan"],
  "peripherals:imports:check": ["check", "peripherals-imports"],
  "product:map": ["structure", "product-map"],
  "product:map:check": ["structure", "product-map"],
  "locales:baseline": ["check", "locale-baseline"],
  "locales:baseline:write": ["check", "locale-baseline"],
  "docs:lint": ["check", "docs-lint"],
  "docs:check": ["check", "docs-check"],
  "url-credentials:check": ["check", "url-credentials"],
  "sensitive-credentials:check": ["check", "sensitive-credentials"],
};

test("every moved root script is a registered command and keeps its old name in the legacy table", () => {
  for (const [script, [group, name]] of Object.entries(MOVED)) {
    assert.ok(
      commands.some((c) => c.group === group && c.name === name),
      `${script} -> ${group} ${name} is registered`,
    );
    assert.deepEqual(legacyScripts[script]?.split(" ").slice(0, 2), [group, name], script);
  }
});

test("every moved command loads, and every repo path its steps name exists", async () => {
  const seen = new Set();
  for (const [group, name] of Object.values(MOVED)) {
    if (seen.has(`${group} ${name}`)) continue;
    seen.add(`${group} ${name}`);
    const entry = commands.find((c) => c.group === group && c.name === name);
    const { default: def } = await entry.load();
    assert.equal(def.group, group);
    assert.equal(def.name, name);
    const file = join(
      root,
      "packages/academorix/cli/src/core/commands",
      group,
      `${name}.command.mjs`,
    );
    const text = readFileSync(file, "utf8");
    for (const [, path] of text.matchAll(/@repo\/([\w./-]+)/g))
      assert.ok(existsSync(join(root, path)), `${group} ${name} names ${path}`);
  }
});

test("test recorder runs the venue recorder's tests and then its typecheck, in that order", () => {
  const text = readFileSync(
    join(root, "packages/academorix/cli/src/core/commands/test/recorder.command.mjs"),
    "utf8",
  );
  assert.match(text, /node --test workers\/venue-recorder\/__tests__\/\*\.test\.ts && /);
  assert.match(text, /tsc -p workers\/venue-recorder/);
  assert.ok(existsSync(join(root, "workers/venue-recorder/__tests__")));
});

test("check locale-baseline is the i18n check in ratchet mode, and --write only lowers it", () => {
  const text = readFileSync(
    join(root, "packages/academorix/cli/src/core/commands/check/locale-baseline.command.mjs"),
    "utf8",
  );
  assert.match(text, /i18n\/scripts\/check\.mjs",\s*"--ratchet"\s*\]/);
  assert.match(text, /"--write":[\s\S]*"--ratchet",\s*"--write"/);
});
