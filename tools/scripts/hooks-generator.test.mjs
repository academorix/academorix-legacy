// node --test tools/scripts/hooks-generator.test.mjs  (pnpm hooks:test)
//
// The Refine map output of the hooks generator (ACA-184): which operations it accepts, and what it
// refuses before writing a file.
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildRefineMap } from "./hooks-generator.mjs";

const ep = (method, path, params) => ({ method, path, pathParams: [], params, paramsArg: null });
const client = {
  services: {
    people: {
      methods: {
        listThings: ep("GET", "/things", ["q"]),
        getThing: { ...ep("GET", "/things/:id", ["id"]), pathParams: ["id"] },
        createThing: ep("POST", "/things", ["idempotencyKey", "name"]),
        setThingStatus: {
          ...ep("PUT", "/things/:thingId/status", ["thingId", "idempotencyKey", "status"]),
          pathParams: ["thingId"],
        },
      },
      types: {},
    },
  },
};
const registry = {
  "people.listThings": { method: "GET", path: "/things", resource: "things" },
  "people.getThing": { method: "GET", path: "/things/:id", resource: "things" },
  "people.createThing": {
    method: "POST",
    path: "/things",
    resource: "things",
    invalidates: ["things"],
    idempotent: true,
  },
  "people.setThingStatus": {
    method: "PUT",
    path: "/things/:thingId/status",
    resource: "things",
    invalidates: ["things"],
    idempotent: true,
  },
};

const build = (resources) => buildRefineMap({ registry, client, refine: { resources } });

test("a plain resource maps each operation to its endpoint and client method", () => {
  const map = build({
    things: {
      getList: { endpoint: "people.listThings", call: "things", filters: ["q"], id: "thing.id" },
      getOne: { endpoint: "people.getThing", call: "thing", stampId: true },
      create: { endpoint: "people.createThing", call: "createThing" },
      update: { endpoint: "people.setThingStatus", call: "setThingStatus", idParam: "thingId" },
    },
  });
  assert.deepEqual(map.things.getList, {
    endpoint: "people.listThings",
    method: "GET",
    path: "/things",
    call: "things",
    filters: ["q"],
    id: "thing.id",
  });
  assert.equal(map.things.update.idParam, "thingId");
  assert.equal(map.things.getOne.stampId, true);
});

test("refuses what one endpoint call cannot serve", () => {
  const refuses = (resources, re) => assert.throws(() => build(resources), re);
  refuses({ things: { getList: { endpoint: "people.nope", call: "x" } } }, /not in the registry/);
  refuses({ things: { getList: { endpoint: "people.createThing", call: "x" } } }, /is a write/);
  refuses({ things: { create: { endpoint: "people.listThings", call: "x" } } }, /is a read/);
  refuses({ things: { getOne: { endpoint: "people.listThings", call: "x" } } }, /by its id/);
  refuses({ things: { getList: { endpoint: "people.getThing", call: "x" } } }, /no path parameter/);
  refuses(
    { things: { getList: { endpoint: "people.listThings", call: "x", filters: ["teamId"] } } },
    /not a parameter/,
  );
  refuses(
    { things: { update: { endpoint: "people.setThingStatus", call: "x" } } },
    /"idParam" names/,
  );
  refuses(
    { things: { destroy: { endpoint: "people.listThings", call: "x" } } },
    /not a Refine operation/,
  );
  refuses(
    { things: { getList: { endpoint: "people.listThings", call: "x", rowz: "a" } } },
    /unknown key/,
  );
});
