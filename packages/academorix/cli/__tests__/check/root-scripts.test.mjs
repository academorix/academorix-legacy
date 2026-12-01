// Academorix file contract:
// Purpose: tests for the root-scripts guard (ACA-2999): `academorix check root-scripts` and the table it reads.
// Boundary: node:test; pure calls, a command run on throwaway repos, and one read of this repository's own package.json.
// Runtime: node (`pnpm academorix test check`).
// Governing contract: packages/academorix/cli/AGENTS.md
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { allowedRootScripts, pendingRootScripts } from "../../src/config/root-scripts.config.mjs";
import { legacyScripts } from "../../src/config/legacy-scripts.config.mjs";
import command from "../../src/core/commands/check/root-scripts.command.mjs";
import { commands } from "../../src/core/commands/index.mjs";
import { createRegistry } from "../../src/core/functions/registry.function.mjs";
import { findRepoRoot } from "../../src/core/functions/repo-root.function.mjs";
import { rootScriptFindings } from "../../src/core/functions/root-scripts.function.mjs";
import { captureIo, tempRepo } from "../../src/testing/index.mjs";

const allowed = ["academorix", "verify"];
const pending = { "gen:check": { command: "gen api --check", calledBy: ["gate.sh"] } };
const files = { "gate.sh": "run x pnpm gen:check\n" };
const read = (f) => files[f] ?? null;

test("an allowed entry point and a gate alias that is still called pass", () => {
  const scripts = {
    academorix: "node x",
    verify: "pnpm academorix verify",
    "gen:check": "pnpm academorix gen api --check",
  };
  assert.deepEqual(rootScriptFindings({ scripts, allowed, pending, read }), []);
});

test("a new root script is refused and the finding says how to make it a command", () => {
  const found = rootScriptFindings({
    scripts: { "my:task": "node x.mjs" },
    allowed,
    pending: {},
    read,
  });
  assert.equal(found.length, 1);
  assert.match(found[0], /"my:task" is not allowed/);
  assert.match(found[0], /pnpm academorix <group> <name>/);
});

test("a gate alias must be exactly its command, still be called by its gate file, and still exist in package.json", () => {
  const body = rootScriptFindings({
    scripts: { "gen:check": "node gen.mjs --check" },
    allowed,
    pending,
    read,
  });
  assert.match(body.join("\n"), /must be exactly `pnpm academorix gen api --check`/);
  const uncalled = rootScriptFindings({
    scripts: { "gen:check": "pnpm academorix gen api --check" },
    allowed,
    pending,
    read: () => "run x pnpm academorix gen api --check\n",
  });
  assert.match(uncalled.join("\n"), /no longer called by gate\.sh/);
  const missingFile = rootScriptFindings({
    scripts: { "gen:check": "pnpm academorix gen api --check" },
    allowed,
    pending,
    read: () => null,
  });
  assert.match(missingFile.join("\n"), /no longer called/);
  const stale = rootScriptFindings({ scripts: {}, allowed, pending, read });
  assert.match(stale.join("\n"), /lists "gen:check", which package.json does not have/);
});

test("a name that only starts like the called one does not count as a call", () => {
  const found = rootScriptFindings({
    scripts: { "gen:check": "pnpm academorix gen api --check" },
    allowed,
    pending,
    read: () => "pnpm gen:check-more\n",
  });
  assert.match(found.join("\n"), /no longer called/);
});

test("the command exits 1 and prints the findings", () => {
  const dirty = tempRepo({ "package.json": JSON.stringify({ scripts: { "x:y": "node z" } }) });
  const cap = captureIo();
  assert.equal(command.run({ repoRoot: dirty, io: cap.io, rawArgs: [], args: [], options: {} }), 1);
  assert.match(cap.err.join("\n"), /"x:y" is not allowed/);
});

test("this repository's root package.json is clean, and every gate alias is a command the registry knows", () => {
  const root = findRepoRoot(import.meta.dirname);
  const cap = captureIo();
  assert.equal(
    command.run({ repoRoot: root, io: cap.io, rawArgs: [], args: [], options: {} }),
    0,
    cap.err.join("\n"),
  );
  const registry = createRegistry(commands);
  for (const [name, row] of Object.entries(pendingRootScripts)) {
    const [group, second] = row.command.split(" ");
    assert.ok(registry.find(group, second), `${name} -> ${row.command}`);
    assert.ok(legacyScripts[name], `${name} keeps its legacy name`);
  }
  for (const name of allowedRootScripts)
    assert.ok(!Object.hasOwn(pendingRootScripts, name), `${name} is allowed, not pending`);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.ok(
    Object.keys(pkg.scripts).length <=
      allowedRootScripts.length + Object.keys(pendingRootScripts).length,
  );
});
