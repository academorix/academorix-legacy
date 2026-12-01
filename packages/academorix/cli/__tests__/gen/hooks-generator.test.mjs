// node --test packages/academorix/cli/__tests__/gen/hooks-generator.test.mjs  (pnpm hooks:test)
//
// The Refine map output of the hooks generator (ACA-184): which operations it accepts, and what it
// refuses before writing a file.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildModel,
  buildRefineMap,
  emitHooks,
  parseEncoreClient,
  parseType,
} from "../../src/core/scripts/gen/hooks-generator.script.mjs";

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

// --- gate: "opts" (ACA-183): the `opts: { enabled?: boolean } = {}` the hand-written hooks took ---

const readClient = {
  services: {
    things: {
      methods: {
        status: {
          method: "GET",
          path: "/things/status",
          pathParams: [],
          params: [],
          paramsArg: null,
          paramsType: null,
          returns: "Status",
          stream: null,
        },
        thing: {
          method: "GET",
          path: "/things/:id",
          pathParams: ["id"],
          params: ["id"],
          paramsArg: null,
          paramsType: null,
          returns: "Thing",
          stream: null,
        },
      },
      types: { Status: "{ ok: boolean }", Thing: "{ id: string }" },
    },
  },
};
const readRegistry = {
  "things.status": { method: "GET", path: "/things/status", resource: "things" },
  "things.thing": { method: "GET", path: "/things/:id", resource: "things" },
};
const emit = (hooks) => {
  const config = {
    domains: {
      things: {
        resources: ["things"],
        endpoints: {
          "things.status": { hooks: [{ name: "useStatus", gate: hooks.status }] },
          "things.thing": { hooks: [{ name: "useThing", nullable: true, gate: hooks.thing }] },
        },
      },
    },
  };
  const model = buildModel({ registry: readRegistry, client: readClient, config });
  const paths = {
    outDir: "/out",
    configDir: "/out",
    client: "/out/client.ts",
    clientModule: "/out/client.ts",
    clientType: "AcademorixClient",
    hooks: "/out/hooks.ts",
    rules: "/out/rules.ts",
    registryLabel: "registry",
    clientLabel: "client",
    configLabel: "config",
  };
  return emitHooks(model.domains[0], paths).text;
};

test('gate "opts" is a trailing opts object and idles the read while opts.enabled is false', () => {
  const text = emit({ status: "opts", thing: "opts" });
  assert.match(text, /export const useStatus = \(opts: \{ enabled\?: boolean \} = \{\}\) =>/);
  assert.match(text, /\{ enabled: opts\.enabled \?\? true \}/);
  assert.match(
    text,
    /export const useThing = \(id: In<"thing"> \| null \| undefined, opts: \{ enabled\?: boolean \} = \{\}\)/,
  );
  assert.match(text, /enabled: id != null && \(opts\.enabled \?\? true\)/);
});

test("gate true stays a trailing enabled = true", () => {
  const text = emit({ status: true, thing: true });
  assert.match(text, /export const useStatus = \(enabled = true\) =>/);
  assert.match(text, /\{ enabled \}/);
  assert.doesNotMatch(text, /opts/);
});

// --- callbacks (ACA-183): a write whose hook takes the screen's own typed `onSuccess` ---

const writeClient = {
  services: {
    things: {
      methods: {
        saveThing: {
          method: "PUT",
          path: "/things",
          pathParams: [],
          params: ["idempotencyKey", "name"],
          paramsArg: "input",
          paramsType: "{ idempotencyKey: string; name: string }",
          returns: "Thing",
          stream: null,
        },
        removeThing: {
          method: "DELETE",
          path: "/things/remove",
          pathParams: [],
          params: ["idempotencyKey", "id"],
          paramsArg: "input",
          paramsType: "{ idempotencyKey: string; id: string }",
          returns: "Thing",
          stream: null,
        },
        dropThing: {
          method: "DELETE",
          path: "/things",
          pathParams: [],
          params: ["idempotencyKey"],
          paramsArg: "input",
          paramsType: "{ idempotencyKey: string }",
          returns: "Thing",
          stream: null,
        },
      },
      types: { Thing: "{ id: string }" },
    },
  },
};
const writeRegistry = {
  "things.saveThing": {
    method: "PUT",
    path: "/things",
    resource: "things",
    invalidates: ["things"],
    idempotent: true,
  },
  "things.dropThing": {
    method: "DELETE",
    path: "/things",
    resource: "things",
    invalidates: ["things"],
    idempotent: true,
  },
  "things.removeThing": {
    method: "DELETE",
    path: "/things/remove",
    resource: "things",
    invalidates: ["things"],
    idempotent: true,
  },
};
const emitWrites = (callbacks, remove = {}) => {
  const config = {
    domains: {
      things: {
        resources: ["things"],
        endpoints: {
          "things.saveThing": { hooks: [{ name: "useSaveThingMutation", callbacks }] },
          "things.dropThing": { hooks: [{ name: "useDropThingMutation" }] },
          "things.removeThing": { hooks: [{ name: "useRemoveThingMutation", ...remove }] },
        },
      },
    },
  };
  const model = buildModel({ registry: writeRegistry, client: writeClient, config });
  const paths = {
    outDir: "/out",
    configDir: "/out",
    client: "/out/client.ts",
    clientModule: "/out/client.ts",
    clientType: "AcademorixClient",
    hooks: "/out/hooks.ts",
    rules: "/out/rules.ts",
    registryLabel: "registry",
    clientLabel: "client",
    configLabel: "config",
  };
  return emitHooks(model.domains[0], paths).text;
};

test("callbacks types the options with the answer and the input, and only for that hook", () => {
  const text = emitWrites(true);
  assert.match(
    text,
    /export const useSaveThingMutation = <C = unknown>\(options\?: EndpointMutationOptions<Out<"saveThing">, WriteVariables<In<"saveThing">>, C>\) =>/,
  );
  assert.match(
    text,
    /export const useDropThingMutation = \(options\?: EndpointMutationOptions\) =>/,
  );
  assert.match(text, /type WriteVariables/);
  assert.match(text, /Takes the screen's own `onSuccess`/);
});

test("without callbacks no hook imports WriteVariables", () => {
  assert.doesNotMatch(emitWrites(false), /WriteVariables/);
});

test("a write with one field can take it bare, and says so in its types", () => {
  const text = emitWrites(false, { arg: { kind: "scalar", name: "id" }, callbacks: true });
  assert.match(
    text,
    /export const useRemoveThingMutation = <C = unknown>\(options\?: EndpointMutationOptions<Out<"removeThing">, In<"removeThing">\["id"\], C>\) =>/,
  );
  assert.match(text, /options, \(id: In<"removeThing">\["id"\]\) => \(\{ id \}\)\);/);
});

test("defaults make wire fields optional and fill them in", () => {
  const text = emitWrites(false, { defaults: { id: null } });
  assert.match(
    text,
    /options, \(input: WithDefaults<In<"removeThing">, "id">\) => \(\{ \.\.\.input, id: input\.id \?\? null \}\)\);/,
  );
  assert.match(text, /type WithDefaults/);
});

test("a default for a field the write does not have is refused", () => {
  assert.throws(() => emitWrites(false, { defaults: { nope: 1 } }), /not a field/);
});

test("a bare argument is refused on a write with more than one field", () => {
  assert.throws(() => emitWrites(false, { arg: { kind: "scalar", name: "name" } }), /one field/);
});

test("retryWhen retries while the rule holds on the error, and imports the rule", () => {
  const config = {
    domains: {
      things: {
        resources: ["things"],
        endpoints: {
          "things.status": {
            hooks: [
              {
                name: "useStatus",
                retryWhen: { module: "src/errors.ts", name: "isRetryable", times: 2 },
              },
            ],
          },
          "things.thing": { hooks: [{ name: "useThing" }] },
        },
      },
    },
  };
  const model = buildModel({ registry: readRegistry, client: readClient, config });
  const text = emitHooks(model.domains[0], {
    outDir: "/out",
    configDir: "/out",
    client: "/out/client.ts",
    clientModule: "/out/client.ts",
    clientType: "AcademorixClient",
    hooks: "/out/hooks.ts",
    rules: "/out/rules.ts",
    registryLabel: "registry",
    clientLabel: "client",
    configLabel: "config",
  }).text;
  assert.match(text, /retry: \(count, error\) => count < 2 && isRetryable\(error\)/);
  assert.match(text, /import \{ isRetryable \} from "\.\.\/src\/errors";/);
});

test("retry and retryWhen together are refused", () => {
  const config = {
    domains: {
      things: {
        resources: ["things"],
        endpoints: {
          "things.status": {
            hooks: [
              {
                name: "useStatus",
                retry: false,
                retryWhen: { module: "src/errors.ts", name: "isRetryable", times: 2 },
              },
            ],
          },
          "things.thing": { hooks: [{ name: "useThing" }] },
        },
      },
    },
  };
  assert.throws(
    () => buildModel({ registry: readRegistry, client: readClient, config }),
    /two answers to one question/,
  );
});

test("extra lets a caller pass its own refetchInterval to a read", () => {
  const config = {
    domains: {
      things: {
        resources: ["things"],
        endpoints: {
          "things.status": { hooks: [{ name: "useStatus", gate: true, extra: true }] },
          "things.thing": { hooks: [{ name: "useThing", nullable: true, extra: true }] },
        },
      },
    },
  };
  const model = buildModel({ registry: readRegistry, client: readClient, config });
  const text = emitHooks(model.domains[0], {
    outDir: "/out",
    configDir: "/out",
    client: "/out/client.ts",
    clientModule: "/out/client.ts",
    clientType: "AcademorixClient",
    hooks: "/out/hooks.ts",
    rules: "/out/rules.ts",
    registryLabel: "registry",
    clientLabel: "client",
    configLabel: "config",
  }).text;
  assert.match(
    text,
    /export const useStatus = \(enabled = true, extra: Pick<EndpointQueryOptions<Out<"status">>, "refetchInterval"> = \{\}\) =>/,
  );
  assert.match(text, /\{ enabled, \.\.\.extra \}/);
  assert.match(text, /type EndpointQueryOptions/);
});

test("callbacks is refused on a read", () => {
  const config = {
    domains: {
      things: {
        resources: ["things"],
        endpoints: {
          "things.status": { hooks: [{ name: "useStatus", callbacks: true }] },
          "things.thing": { hooks: [{ name: "useThing" }] },
        },
      },
    },
  };
  assert.throws(
    () => buildModel({ registry: readRegistry, client: readClient, config }),
    /"callbacks" is for writes/,
  );
});

// --- a union alias whose members close on the alias's own indent (ACA-183: EmailBlock) ---

test("a union of object types keeps every member, however the braces are indented", () => {
  const src = [
    "export namespace marketing {",
    "    /** A block. */",
    "    export type EmailBlock = {",
    '        t: "heading"',
    "        text: string",
    "    } | {",
    '        t: "divider"',
    "    }",
    "",
    "    export interface Other {",
    "        id: string",
    "    }",
    "",
    "    export class ServiceClient {",
    "    }",
    "}",
    "",
  ].join("\n");
  const { services } = parseEncoreClient(src);
  const alias = parseType(services.marketing.types.EmailBlock);
  assert.equal(alias.k, "union");
  assert.equal(alias.of.length, 2);
  assert.ok(services.marketing.types.Other.includes("id: string"));
});
