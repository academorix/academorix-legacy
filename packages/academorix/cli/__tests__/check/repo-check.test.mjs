// node --test packages/academorix/cli/__tests__/check/repo-check.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHECKS,
  findingsOfCommand,
  runChecks,
} from "../../src/core/scripts/check/repo-check.script.mjs";

test("check ids are unique and each check is a module or a command", () => {
  const ids = CHECKS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [...ids].sort());
  for (const c of CHECKS) assert.ok(Boolean(c.module) !== Boolean(c.command), c.id);
});

test("an existing script that exits 0 has no findings", () => {
  assert.deepEqual(findingsOfCommand("x", { status: 0, stdout: "all good\n", stderr: "" }), []);
});

test("a failing script becomes one finding per line, with the place when a line names one", () => {
  const f = findingsOfCommand("x", {
    status: 1,
    stdout: "services/a/events.ts:12 topic has no version\n\nsecond problem\n",
    stderr: "",
  });
  assert.equal(f.length, 2);
  assert.deepEqual([f[0].path, f[0].line], ["services/a/events.ts", 12]);
  assert.equal(f[1].path, null);
  assert.ok(f.every((x) => x.check === "x" && x.severity === "error" && x.blocking === false));
});

test("a long failure is capped and says so; a silent failure still reports", () => {
  const stdout = Array.from({ length: 60 }, (_, i) => `problem ${i}`).join("\n");
  const f = findingsOfCommand("x", { status: 1, stdout, stderr: "" }, { cap: 5 });
  assert.equal(f.length, 6);
  assert.equal(f.at(-1).rule, "truncated");
  assert.equal(
    findingsOfCommand("x", { status: 3, stdout: "", stderr: "" })[0].message,
    "exit code 3",
  );
});

test("a check that cannot run is a finding, and the other checks still run", async () => {
  const spawn = (cmd) => (cmd === "boom" ? { error: new Error("not found") } : { status: 0 });
  const f = await runChecks(
    [
      { id: "a", command: ["boom"] },
      { id: "b", command: ["fine"] },
      { id: "c", module: "./does-not-exist.mjs" },
    ],
    { spawn },
  );
  assert.deepEqual(
    f.map((x) => `${x.check} ${x.rule}`),
    ["a could-not-run", "c could-not-run"],
  );
});
