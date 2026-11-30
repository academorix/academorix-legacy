import assert from "node:assert/strict";
import { test } from "node:test";
import { createRegistry } from "../../src/core/functions/registry.function.mjs";
import { defineCommand } from "../../src/core/functions/define-command.function.mjs";
import { main } from "../../src/core/functions/run.function.mjs";
import { captureIo, tempRepo } from "../../src/testing/index.mjs";

const echo = defineCommand({
  group: "demo",
  name: "echo",
  summary: "prints its arguments",
  options: { loud: { type: "boolean", summary: "shout" } },
  run: ({ args, options, io }) => {
    io.out(`${options.loud ? "LOUD " : ""}${args.join(",")}`);
    return args.includes("fail") ? 3 : 0;
  },
});
const registry = createRegistry([
  { group: "demo", name: "echo", summary: echo.summary, load: async () => ({ default: echo }) },
]);
const env = (cap) => ({ io: cap.io, registry, repoRoot: tempRepo() });

test("runs a command with options and positionals", async () => {
  const cap = captureIo();
  assert.equal(await main(["demo", "echo", "--loud", "a", "b"], env(cap)), 0);
  assert.deepEqual(cap.out, ["LOUD a,b"]);
});

test("returns the command's exit code", async () => {
  const cap = captureIo();
  assert.equal(await main(["demo", "echo", "fail"], env(cap)), 3);
});

test("an unknown option exits 2, an unknown command exits 1", async () => {
  assert.equal(await main(["demo", "echo", "--nope"], env(captureIo())), 2);
  const cap = captureIo();
  assert.equal(await main(["demo", "missing"], env(cap)), 1);
  assert.match(cap.err[0], /unknown command: demo missing/);
});

test("help lists groups; --help describes one command", async () => {
  const cap = captureIo();
  assert.equal(await main(["help"], env(cap)), 0);
  assert.ok(cap.out.some((l) => l.includes("echo")));
  const one = captureIo();
  assert.equal(await main(["demo", "echo", "--help"], env(one)), 0);
  assert.ok(one.out.some((l) => l.includes("--loud")));
});
