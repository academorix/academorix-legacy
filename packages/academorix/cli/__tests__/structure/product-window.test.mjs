import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CO_AUTHOR,
  commitMessage,
  findPnpm,
  orderUnits,
} from "../../src/core/structure/functions/product-window.function.mjs";

const mv = (unit, to, state = "todo", files = 3) => ({ unit, to, state, files, conflicts: [] });

test("units come in the window order, done ones are skipped, unnamed ones go last by path", () => {
  const moves = [
    mv("services/b/zeta", "services/p/zeta"),
    mv("services/a/one", "services/p/one"),
    mv("services/a/two", "services/p/two", "done"),
    mv("services/a/three", "services/p/three"),
    mv("services/a/alpha", "services/p/alpha"),
  ];
  const order = ["services/a/three", "services/a/one", "services/a/two"];
  assert.deepEqual(
    orderUnits(moves, order).map((m) => m.unit),
    ["services/a/three", "services/a/one", "services/a/alpha", "services/b/zeta"],
  );
});

test("a partial unit still has work and keeps its place", () => {
  const moves = [mv("a", "x/a", "partial"), mv("b", "x/b")];
  assert.deepEqual(
    orderUnits(moves, ["b", "a"]).map((m) => m.unit),
    ["b", "a"],
  );
});

test("the commit message is one short subject, names both paths and ends with the co-author line", () => {
  const msg = commitMessage(mv("services/comms/site-sync", "services/sites/site-sync", "todo", 9));
  const [subject] = msg.split("\n");
  assert.equal(subject, "refactor(product-move): site-sync moves to services/sites/site-sync");
  assert.ok(subject.length <= 100);
  assert.ok(msg.includes("services/comms/site-sync to services/sites/site-sync (9 files)"));
  assert.ok(msg.trimEnd().endsWith(CO_AUTHOR));
  assert.ok(
    commitMessage(mv("services/a/x", `services/${"p".repeat(120)}/x`)).split("\n")[0].length <= 100,
  );
});

test("pnpm is found on PATH first, then through mise, else null", () => {
  const exists = (p) => p === "/opt/bin/pnpm";
  assert.equal(findPnpm({ env: { PATH: "/usr/bin:/opt/bin" }, exists }), "/opt/bin/pnpm");
  assert.equal(
    findPnpm({ env: { PATH: "/usr/bin" }, exists, miseWhich: () => "/m/pnpm" }),
    "/m/pnpm",
  );
  assert.equal(findPnpm({ env: { PATH: "/usr/bin" }, exists }), null);
});
