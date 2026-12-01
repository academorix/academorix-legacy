import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inventoryDigest,
  movedServices,
  sortedDigest,
} from "../../src/core/scripts/structure/codemods/prove-move.script.mjs";

const inv = (source, extra = {}) =>
  JSON.stringify({
    total: 1,
    endpoints: [
      { service: "a", endpoint: "x", path: "/a/x", source, fields: [{ name: "f" }], ...extra },
    ],
  });

test("the inventory digest ignores only where an endpoint is declared", () => {
  assert.equal(
    inventoryDigest(inv("services/a/api.ts:10")),
    inventoryDigest(inv("services/b/a/api.ts:99")),
  );
  assert.notEqual(
    inventoryDigest(inv("services/a/api.ts:10")),
    inventoryDigest(inv("services/a/api.ts:10", { path: "/a/y" })),
  );
  assert.notEqual(
    inventoryDigest(inv("services/a/api.ts:10")),
    inventoryDigest(inv("services/a/api.ts:10", { auth: true })),
  );
});

test("the services a plan moves are the service folders it lands, not packages", () => {
  const plan = {
    moves: [
      { from: "services/comms/site-sync", to: "services/sites/site-sync" },
      { from: "packages/academorix/venue", to: "packages/venue/venue" },
      { from: "services/comms/community/x", to: "services/community/community/x" },
    ],
  };
  assert.deepEqual(movedServices(plan), ["site-sync"]);
});

test("the client digest ignores the order of lines and nothing else", () => {
  const a = "x\ny\nz\n";
  assert.equal(sortedDigest(a), sortedDigest("z\nx\ny\n"));
  assert.notEqual(sortedDigest(a), sortedDigest("x\ny\nw\n"));
  assert.notEqual(sortedDigest(a), sortedDigest("x\ny\n"));
});
