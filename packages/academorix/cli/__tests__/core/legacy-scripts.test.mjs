import assert from "node:assert/strict";
import { test } from "node:test";
import { commands } from "../../src/core/commands/index.mjs";
import { legacyScripts } from "../../src/config/legacy-scripts.config.mjs";
import { expandLegacy } from "../../src/core/functions/legacy-scripts.function.mjs";
import { createRegistry } from "../../src/core/functions/registry.function.mjs";
import { main } from "../../src/core/functions/run.function.mjs";
import { captureIo, tempRepo } from "../../src/testing/index.mjs";

test("an old script name expands to the words of its command, flags included", () => {
  assert.deepEqual(expandLegacy("gen:client"), ["gen", "client"]);
  assert.deepEqual(expandLegacy("gen:client:check"), ["gen", "client", "--check"]);
  assert.deepEqual(expandLegacy("api:inventory"), ["api", "inventory"]);
  assert.deepEqual(expandLegacy("catalog:fix"), ["check", "catalog", "--fix"]);
  assert.deepEqual(expandLegacy("verify:fast"), ["verify", "--fast"]);
  assert.deepEqual(expandLegacy("units:check:test"), ["test", "units"]);
  assert.deepEqual(expandLegacy("gen:check"), ["gen", "api", "--check"]);
  assert.deepEqual(expandLegacy("migrations:order"), ["check", "migration-order"]);
});

test("a name that is not an old script (a command, a kept script) is left alone", () => {
  for (const name of ["dev", "build", "verify", "agents", "meta:nope", ""])
    assert.equal(expandLegacy(name), null, name);
});

test("every old script name maps to a command the registry knows", () => {
  const registry = createRegistry(commands);
  for (const [script, target] of Object.entries(legacyScripts)) {
    const [group, second] = target.split(" ");
    const named = second && !second.startsWith("--") ? second : "default";
    assert.ok(
      registry.find(group, named) ?? registry.find(group, "default"),
      `${script} -> ${target}`,
    );
  }
});

test("the runner runs `academorix gen:client --check` as `gen client --check` and says so", async () => {
  const seen = [];
  const registry = createRegistry([
    {
      group: "gen",
      name: "client",
      summary: "s",
      load: async () => ({
        default: {
          group: "gen",
          name: "client",
          summary: "s",
          passthrough: true,
          run: (ctx) => void seen.push(ctx.rawArgs),
        },
      }),
    },
  ]);
  const cap = captureIo();
  assert.equal(
    await main(["gen:client:check", "--filter", "x"], {
      io: cap.io,
      registry,
      repoRoot: tempRepo(),
    }),
    0,
  );
  assert.deepEqual(seen, [["--check", "--filter", "x"]]);
  assert.deepEqual(cap.err, [
    'academorix: "gen:client:check" is now "academorix gen client --check"',
  ]);
});

test("a group's default command runs without a name: `academorix verify --fast`", async () => {
  const seen = [];
  const registry = createRegistry([
    {
      group: "verify",
      name: "default",
      summary: "s",
      load: async () => ({
        default: {
          group: "verify",
          name: "default",
          summary: "s",
          passthrough: true,
          run: (ctx) => void seen.push(ctx.rawArgs),
        },
      }),
    },
  ]);
  assert.equal(
    await main(["verify", "--fast"], { io: captureIo().io, registry, repoRoot: tempRepo() }),
    0,
  );
  assert.deepEqual(seen, [["--fast"]]);
});

test("an old script name that is also a group is the group: `academorix check runway` is not `verify --static`", async () => {
  const seen = [];
  const registry = createRegistry([
    {
      group: "check",
      name: "runway",
      summary: "s",
      load: async () => ({
        default: {
          group: "check",
          name: "runway",
          summary: "s",
          passthrough: true,
          run: (ctx) => void seen.push(ctx.rawArgs),
        },
      }),
    },
  ]);
  const cap = captureIo();
  assert.equal(
    await main(["check", "runway", "-x"], { io: cap.io, registry, repoRoot: tempRepo() }),
    0,
  );
  assert.deepEqual(seen, [["-x"]]);
  assert.deepEqual(cap.err, []);
});
