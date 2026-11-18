import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { availableSteps, pnpmArgs, regenerate, STEPS } from "./regen-after-merge.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("the steps cover the generators named in the goal 1 order, in dependency order", () => {
  const ids = STEPS.map((s) => s.id);
  for (const id of [
    "settings",
    "encore-client",
    "contract-client",
    "api-inventory",
    "oversight-spec",
  ])
    assert.ok(ids.includes(id), id);
  const before = (a, b) => assert.ok(ids.indexOf(a) < ids.indexOf(b), `${a} before ${b}`);
  before("settings", "encore-client");
  before("encore-client", "contract-client");
  before("contract-client", "hooks");
  before("api-inventory", "api-catalogue");
  before("api-catalogue", "addon-facts");
});

test("a step runs only when its generator and its check exist on the branch", () => {
  const dir = mkdtempSync(join(tmpdir(), "regen-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        scripts: { "settings:gen": "x", "settings:gen:check": "x", "gen:client": "x" },
      }),
    );
    mkdirSync(join(dir, "packages/academorix/oversight-api"), { recursive: true });
    writeFileSync(
      join(dir, "packages/academorix/oversight-api/package.json"),
      JSON.stringify({ scripts: { "gen:spec": "x", "gen:spec:check": "x" } }),
    );
    assert.deepEqual(
      availableSteps(dir).map((s) => s.id),
      ["settings", "oversight-spec"],
      "gen:client without its check is skipped",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("this repository has every step's scripts", () => {
  assert.deepEqual(
    availableSteps(root).map((s) => s.id),
    STEPS.filter((s) => s.id !== "contract-parts").map((s) => s.id),
  );
});

test("pnpm arguments: root scripts, workspace scripts and a check with an extra argument", () => {
  assert.deepEqual(pnpmArgs(null, "settings:gen"), ["run", "--silent", "settings:gen"]);
  assert.deepEqual(pnpmArgs("@academorix/oversight-api", "gen:spec:check"), [
    "--filter",
    "@academorix/oversight-api",
    "run",
    "--silent",
    "gen:spec:check",
  ]);
  assert.deepEqual(pnpmArgs(null, ["api:inventory", "--check"]), [
    "run",
    "--silent",
    "api:inventory",
    "--check",
  ]);
});

test("every generator runs before any check; a failing check or generator is reported", () => {
  const steps = [
    { id: "one", pkg: null, gen: "g1", check: "c1" },
    { id: "two", pkg: null, gen: "g2", check: "c2" },
  ];
  const calls = [];
  const r = regenerate(steps, {
    run: (args) => {
      calls.push(args.at(-1));
      return args.at(-1) === "c2" || args.at(-1) === "g1" ? 1 : 0;
    },
  });
  assert.deepEqual(calls, ["g1", "g2", "c1", "c2"]);
  assert.deepEqual(r, { failedGen: ["one"], failedCheck: ["two"] });
  const checksOnly = [];
  regenerate(steps, { checkOnly: true, run: (args) => (checksOnly.push(args.at(-1)), 0) });
  assert.deepEqual(checksOnly, ["c1", "c2"]);
});
