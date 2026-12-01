import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { planFile, runStructure } from "../../src/core/functions/structure-plan.function.mjs";
import { captureIo, tempRepo } from "../../src/testing/index.mjs";

function area(state) {
  return {
    area: "demo",
    // a plan lists every move, applied or not, so it stays stable across --apply
    buildPlan: () => ({ moves: state.all.slice() }),
    pending: (plan) => plan.moves.filter((m) => !state.done.includes(m)).length,
    apply: (plan) => {
      state.done.push(...plan.moves.filter((m) => !state.done.includes(m)));
    },
  };
}
const run = (root, state, options) => {
  const cap = captureIo();
  return runStructure({ repoRoot: root, args: [], options, io: cap.io }, area(state)).then(
    (code) => ({ code, cap }),
  );
};

test("--plan writes the map, --apply applies it, a second --apply is a no-op", async () => {
  const root = tempRepo();
  const state = { all: ["a", "b"], done: [] };
  assert.equal((await run(root, state, { plan: true })).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(planFile(root, "demo"), "utf8")), { moves: ["a", "b"] });
  assert.equal((await run(root, state, { apply: true })).code, 0);
  assert.deepEqual(state.done, ["a", "b"]);
  const again = await run(root, state, { apply: true });
  assert.equal(again.code, 0);
  assert.match(again.cap.out[0], /nothing to apply|plan/);
  assert.deepEqual(state.done, ["a", "b"]);
});

test("--apply without a map refuses; --replan builds it", async () => {
  const root = tempRepo();
  const state = { all: ["a"], done: [] };
  assert.equal((await run(root, state, { apply: true })).code, 1);
  assert.equal(existsSync(planFile(root, "demo")), false);
  assert.equal((await run(root, state, { apply: true, replan: true })).code, 0);
  assert.deepEqual(state.done, ["a"]);
});

test("--apply refuses when the tree moved on since the map", async () => {
  const root = tempRepo();
  const state = { all: ["a"], done: [] };
  await run(root, state, { plan: true });
  state.all = ["a", "c"];
  assert.equal((await run(root, state, { apply: true })).code, 1);
});

test("--check fails while moves are pending and passes after", async () => {
  const root = tempRepo();
  const state = { all: ["a"], done: [] };
  await run(root, state, { plan: true });
  assert.equal((await run(root, state, { check: true })).code, 1);
  await run(root, state, { apply: true });
  await run(root, state, { plan: true });
  assert.equal((await run(root, state, { check: true })).code, 0);
});

test("exactly one mode is required", async () => {
  assert.equal((await run(tempRepo(), { all: [], done: [] }, {})).code, 2);
});
