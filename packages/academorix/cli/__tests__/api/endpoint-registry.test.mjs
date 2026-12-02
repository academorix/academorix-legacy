// node packages/academorix/cli/__tests__/api/endpoint-registry.test.mjs  (pnpm academorix test api)
import assert from "node:assert/strict";
import {
  checkEndpointRegistry,
  isWrite,
} from "../../src/core/scripts/api/endpoint-registry.script.mjs";

assert.equal(isWrite({ method: "GET" }), false);
assert.equal(isWrite({ method: "put" }), true);
assert.equal(isWrite({}), true); // no method: treated as a write, so it is checked rather than skipped

const clean = {
  "athletes.list": { method: "GET", resource: "athletes" },
  "rosters.list": { method: "GET", resource: "rosters" },
  "athletes.archive": { method: "PUT", resource: "athletes", invalidates: ["athletes", "rosters"] },
};
assert.deepEqual(checkEndpointRegistry(clean), []);
assert.deepEqual(checkEndpointRegistry({}), []);

// reads need no invalidation
assert.deepEqual(
  checkEndpointRegistry({ "athletes.get": { method: "GET", resource: "athletes" } }),
  [],
);

assert.deepEqual(
  checkEndpointRegistry({ "athletes.create": { method: "POST", invalidates: ["athletes"] } }),
  [
    "athletes.create: write endpoint must belong to exactly one resource (got undefined)",
    'athletes.create: invalidates unknown resource "athletes"',
  ],
);
assert.deepEqual(
  checkEndpointRegistry({
    "athletes.create": {
      method: "POST",
      resource: ["athletes", "rosters"],
      invalidates: ["athletes"],
    },
    "athletes.list": { method: "GET", resource: "athletes" },
  }),
  [
    'athletes.create: write endpoint must belong to exactly one resource (got ["athletes","rosters"])',
  ],
);
assert.deepEqual(
  checkEndpointRegistry({
    "athletes.create": { method: "POST", resource: "athletes", invalidates: [] },
  }),
  ["athletes.create: write endpoint must declare at least one invalidation"],
);
assert.deepEqual(
  checkEndpointRegistry({ "athletes.create": { method: "POST", resource: "athletes" } }),
  ["athletes.create: write endpoint must declare at least one invalidation"],
);
assert.deepEqual(
  checkEndpointRegistry({
    "athletes.create": { method: "POST", resource: "athletes", invalidates: ["athelets"] },
  }),
  ['athletes.create: invalidates unknown resource "athelets"'],
);
console.log("endpoint-registry: ok");
