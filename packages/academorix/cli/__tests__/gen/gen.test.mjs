// node --test packages/academorix/cli/__tests__/gen/gen.test.mjs  (pnpm hooks:test)
//
// The API generation pipeline (ACA-181): stage order, write stops at the first failure, check keeps
// going and names every drifted stage, and the root scripts point at it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { runStages, stageArgs, STAGES } from "../../src/core/scripts/deploy/gen.mjs";

const recorder = (failing = []) => {
  const calls = [];
  return {
    calls,
    run: (args) => {
      calls.push(args.at(-1));
      return failing.includes(args.at(-1)) ? 1 : 0;
    },
  };
};

test("the stages run client, then contract, then hooks + Refine", () => {
  assert.deepEqual(
    STAGES.map((s) => s.id),
    ["client", "contract", "hooks"],
  );
  for (const s of STAGES) assert.equal(s.check, `${s.gen}:check`, s.id);
  assert.deepEqual(stageArgs(STAGES[1], "gen:contract"), [
    "--filter",
    "@academorix/api",
    "run",
    "--silent",
    "gen:contract",
  ]);
});

test("gen writes in order and stops at the first failed stage", () => {
  const r = recorder(["gen:contract"]);
  assert.deepEqual(runStages(STAGES, { run: r.run }), ["contract"]);
  assert.deepEqual(r.calls, ["gen:client", "gen:contract"]);
});

test("gen:check runs every stage and names each one that drifted", () => {
  const r = recorder(["gen:client:check", "gen:hooks:check"]);
  assert.deepEqual(runStages(STAGES, { check: true, run: r.run }), ["client", "hooks"]);
  assert.deepEqual(r.calls, ["gen:client:check", "gen:contract:check", "gen:hooks:check"]);
  assert.deepEqual(runStages(STAGES, { check: true, run: recorder().run }), []);
});

test("the pipeline is the `gen api` command, no root script runs it, and pre-commit does not run it (encore gen client is slow)", () => {
  const pkg = JSON.parse(
    readFileSync(new URL("../../../../../package.json", import.meta.url), "utf8"),
  );
  assert.equal(
    pkg.scripts.gen,
    undefined,
    "ACA-2999: a repository task is a command, not a root script",
  );
  // the one alias left is for full-checks.sh, a gate file (config/root-scripts.config.mjs)
  assert.equal(pkg.scripts["gen:check"], "pnpm academorix gen api --check");
  const command = readFileSync(
    new URL("../../src/core/commands/gen/api.command.mjs", import.meta.url),
    "utf8",
  );
  assert.match(command, /deploy\/gen\.mjs/);
  const lefthook = readFileSync(new URL("../../../../../lefthook.yml", import.meta.url), "utf8");
  assert.doesNotMatch(lefthook, /gen:check|gen\.mjs/);
});
