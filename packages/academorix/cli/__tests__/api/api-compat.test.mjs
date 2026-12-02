// node --test packages/academorix/cli/__tests__/api/api-compat.test.mjs  (pnpm academorix test api)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareApi,
  compareCatalogueRows,
  comparePublic,
  escalatePublic,
  PUBLIC_OPENAPI,
  publicOperations,
  CONVERSION_FILLABLE_FIELDS,
  CONVERSION_FREE_FIELDS,
  riskFilled,
  riskUnknown,
} from "../../src/core/scripts/api/api-compat.script.mjs";

const str = { type: "string" };
const num = { type: "number" };
const field = (name, over = {}) => ({
  name,
  wireName: name,
  in: "body",
  required: true,
  schema: str,
  ...over,
});
const endpoint = (over = {}) => ({
  service: "things",
  endpoint: "create",
  kind: "typed",
  methods: ["POST"],
  path: "/things",
  auth: true,
  expose: true,
  fields: [field("name"), field("note", { required: false })],
  response: {
    type: "object",
    name: "Thing",
    properties: {
      id: str,
      status: { type: "string", enum: ["draft", "live"] },
      owner: { type: "object", properties: { id: str, name: str }, required: ["id", "name"] },
      tags: { type: "array", items: str },
    },
    required: ["id", "status", "owner"],
  },
  source: "services/things/api.ts:10",
  ...over,
});
const inv = (...endpoints) => ({ endpoints });
const clone = (x) => JSON.parse(JSON.stringify(x));
const rules = (base, head, opts = {}) =>
  compareApi({ base, head, ...opts })
    .map((f) => `${f.severity} ${f.rule}`)
    .sort();
/** The rules found after `change` is applied to a copy of the base endpoint. */
const after = (change, opts) => {
  const e = clone(endpoint());
  change(e);
  return rules(inv(endpoint()), inv(e), opts);
};

test("an unchanged API has zero findings", () => {
  assert.deepEqual(rules(inv(endpoint()), inv(endpoint())), []);
});

test("additions are not findings: a new endpoint, an optional request field, a response field", () => {
  assert.deepEqual(
    rules(inv(endpoint()), inv(endpoint(), endpoint({ endpoint: "other", path: "/other" }))),
    [],
  );
  assert.deepEqual(
    after((e) => e.fields.push(field("extra", { required: false }))),
    [],
  );
  assert.deepEqual(
    after((e) => (e.response.properties.createdAt = str)),
    [],
  );
});

test("a line-number change alone is not a finding", () => {
  assert.deepEqual(
    after((e) => (e.source = "services/things/api.ts:99")),
    [],
  );
});

test("endpoint removed, unexposed, renamed", () => {
  assert.deepEqual(rules(inv(endpoint()), inv()), ["error endpoint-removed"]);
  assert.deepEqual(
    after((e) => (e.expose = false)),
    ["error endpoint-removed"],
  );
  assert.deepEqual(
    after((e) => (e.endpoint = "createThing")),
    ["warn endpoint-renamed"],
  );
});

test("method, path, kind and auth changes", () => {
  assert.deepEqual(
    after((e) => (e.methods = ["PUT"])),
    ["error method-changed"],
  );
  assert.deepEqual(
    after((e) => (e.path = "/v2/things")),
    ["error path-changed"],
  );
  assert.deepEqual(
    after((e) => {
      e.kind = "raw";
      e.response = null;
    }),
    ["error kind-changed"],
  );
  assert.deepEqual(
    after((e) => (e.auth = false)),
    ["warn auth-changed"],
  );
  const pub = endpoint({ auth: false });
  assert.deepEqual(rules(inv(pub), inv(endpoint())), ["error auth-changed"]);
});

test("request: new required field, optional made required, removed, retyped, moved", () => {
  assert.deepEqual(
    after((e) => e.fields.push(field("must"))),
    ["error request-field-required"],
  );
  assert.deepEqual(
    after((e) => (e.fields[1].required = true)),
    ["error request-field-required"],
  );
  assert.deepEqual(
    after((e) => e.fields.pop()),
    ["warn request-field-removed"],
  );
  assert.deepEqual(
    after((e) => (e.fields[0].schema = num)),
    ["error request-field-retyped"],
  );
  assert.deepEqual(
    after((e) => (e.fields[0].in = "query")),
    ["error request-field-moved"],
  );
});

test("request: nested required field and narrowed enum", () => {
  const base = endpoint({
    fields: [
      field("filter", {
        schema: {
          type: "object",
          properties: { kind: { type: "string", enum: ["a", "b"] }, q: str },
          required: ["kind"],
        },
      }),
    ],
  });
  const narrowed = clone(base);
  narrowed.fields[0].schema.properties.kind.enum = ["a"];
  assert.deepEqual(rules(inv(base), inv(narrowed)), ["error request-enum-narrowed"]);
  const required = clone(base);
  required.fields[0].schema.required.push("q");
  assert.deepEqual(rules(inv(base), inv(required)), ["error request-field-required"]);
  const widened = clone(base);
  widened.fields[0].schema.properties.kind.enum.push("c");
  assert.deepEqual(rules(inv(base), inv(widened)), []);
});

test("response: removed, retyped, made optional, made nullable, enum widened", () => {
  assert.deepEqual(
    after((e) => delete e.response.properties.id),
    ["error response-field-removed"],
  );
  assert.deepEqual(
    after((e) => (e.response.properties.id = num)),
    ["error response-field-retyped"],
  );
  assert.deepEqual(
    after((e) => (e.response.required = ["id", "owner"])),
    ["error response-field-optional"],
  );
  assert.deepEqual(
    after((e) => (e.response.properties.id = { ...str, nullable: true })),
    ["error response-field-optional"],
  );
  assert.deepEqual(
    after((e) => e.response.properties.status.enum.push("archived")),
    ["warn response-enum-widened"],
  );
  // A narrowed response enum breaks nobody.
  assert.deepEqual(
    after((e) => e.response.properties.status.enum.pop()),
    [],
  );
});

test("response: differences are found inside objects and arrays, with the place in the message", () => {
  assert.deepEqual(
    after((e) => delete e.response.properties.owner.properties.name),
    ["error response-field-removed"],
  );
  const e = clone(endpoint());
  e.response.properties.tags.items = num;
  const [f] = compareApi({ base: inv(endpoint()), head: inv(e) });
  assert.equal(f.rule, "response-field-retyped");
  assert.match(f.message, /response\.tags\[\] was string and is number/);
  assert.equal(f.path, "services/things/api.ts");
  assert.equal(f.blocking, false);
});

test("`any` on one side is a warning, not an error", () => {
  assert.deepEqual(
    after((e) => (e.response.properties.id = { type: "any" })),
    ["warn response-field-retyped"],
  );
});

test("endpoints that are not exposed are compared only with --all", () => {
  const internal = endpoint({ expose: false, auth: false });
  assert.deepEqual(rules(inv(internal), inv()), []);
  assert.deepEqual(rules(inv(internal), inv(), { all: true }), ["error endpoint-removed"]);
});

test("a changed permission is reported from the catalogues", () => {
  const cat = (permission) => ({
    actions: [
      {
        key: "things.create",
        endpoint: { expose: true },
        permission,
        source: "services/things/api.ts",
      },
    ],
  });
  const f = compareApi({
    base: inv(endpoint()),
    head: inv(endpoint()),
    baseCatalogue: cat(["things.manage"]),
    headCatalogue: cat(["things.admin"]),
  });
  assert.deepEqual(
    f.map((x) => x.rule),
    ["permission-changed"],
  );
  assert.match(f[0].message, /was things\.manage and is things\.admin/);
});

// V2: a service conversion keeps every catalogue row except where its code lives.
const row = (key, service, over = {}) => ({
  key,
  service,
  endpoint: { expose: true },
  permission: ["things.manage"],
  permissionSource: "helper",
  risk: "L1",
  sensitive: false,
  resource: "things",
  invalidates: ["things"],
  source: `services/${service}/api.ts`,
  ...over,
});
const catalogue = (...actions) => ({ actions });

test("a conversion that only moves code and states the permission in the declaration passes", () => {
  assert.deepEqual(CONVERSION_FREE_FIELDS, ["source", "permissionSource"]);
  const f = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things")),
    headCatalogue: catalogue(
      row("things.create", "things", {
        source: "services/things/actions/create.action.ts",
        permissionSource: "declaration",
      }),
    ),
  });
  assert.deepEqual(f, []);
});

test("a conversion that changes a row, or drops one, fails and names the fields", () => {
  const f = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things"), row("things.list", "things")),
    headCatalogue: catalogue(
      row("things.create", "things", { sensitive: true, invalidates: ["things", "other"] }),
    ),
  });
  assert.deepEqual(
    f.map((x) => [x.rule, x.severity]),
    [
      ["catalogue-row-changed", "error"],
      ["catalogue-row-removed", "error"],
    ],
  );
  assert.match(f[0].message, /things\.create: a conversion changed invalidates, sensitive\./);
  assert.match(f[1].message, /things\.list: the catalogue row is gone\./);
});

test("--service limits the rows compared to that service", () => {
  const f = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things"), row("other.create", "other")),
    headCatalogue: catalogue(
      row("things.create", "things"),
      row("other.create", "other", { risk: "L3" }),
    ),
    service: "things",
  });
  assert.deepEqual(f, []);
});

test("a conversion may fill an unknown risk, never change a stated one", () => {
  assert.deepEqual(CONVERSION_FILLABLE_FIELDS, ["risk", "riskSource"]);
  const filled = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things", { risk: null })),
    headCatalogue: catalogue(row("things.create", "things", { risk: "L1" })),
  });
  assert.deepEqual(filled, []);
  const changed = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things", { risk: "L1" })),
    headCatalogue: catalogue(row("things.create", "things", { risk: "L3" })),
  });
  assert.match(changed[0].message, /things\.create: a conversion changed risk\./);
  const emptied = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things", { risk: "L1" })),
    headCatalogue: catalogue(row("things.create", "things", { risk: null })),
  });
  assert.match(emptied[0].message, /changed risk/);
});

// ACA-2720: every row has a risk; an unknown one is L4 with riskSource "unknown".
test("a conversion may fill a risk that is unknown as L4, never make a stated one unknown", () => {
  const unknown = { risk: "L4", riskSource: "unknown" };
  const filled = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things", unknown)),
    headCatalogue: catalogue(
      row("things.create", "things", { risk: "L1", riskSource: "declared" }),
    ),
  });
  assert.deepEqual(filled, []);
  // unknown in both: null before ACA-2720, L4 unknown after it, is not a change
  const both = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things", { risk: null })),
    headCatalogue: catalogue(row("things.create", "things", unknown)),
  });
  assert.deepEqual(both, []);
  const lost = compareCatalogueRows({
    baseCatalogue: catalogue(
      row("things.create", "things", { risk: "L4", riskSource: "declared" }),
    ),
    headCatalogue: catalogue(row("things.create", "things", unknown)),
  });
  assert.match(lost[0].message, /things\.create: a conversion changed riskSource\./);
  const lowered = compareCatalogueRows({
    baseCatalogue: catalogue(
      row("things.create", "things", { risk: "L2", riskSource: "permission" }),
    ),
    headCatalogue: catalogue(
      row("things.create", "things", { risk: "L1", riskSource: "declared" }),
    ),
  });
  assert.match(lowered[0].message, /a conversion changed risk, riskSource\./);
});

test("a conversion may restate the table's level in meta.risk (permission -> declared)", () => {
  const f = compareCatalogueRows({
    baseCatalogue: catalogue(
      row("things.create", "things", { risk: "L2", riskSource: "permission" }),
    ),
    headCatalogue: catalogue(
      row("things.create", "things", { risk: "L2", riskSource: "declared" }),
    ),
  });
  assert.deepEqual(f, []);
  // a base catalogue from before riskSource existed compares cleanly with one that has it
  const old = compareCatalogueRows({
    baseCatalogue: catalogue(row("things.create", "things", { risk: "L1" })),
    headCatalogue: catalogue(
      row("things.create", "things", { risk: "L1", riskSource: "permission" }),
    ),
  });
  assert.deepEqual(old, []);
});

test("riskUnknown and riskFilled", () => {
  assert.equal(riskUnknown({ risk: null }), true);
  assert.equal(riskUnknown({ risk: "L4", riskSource: "unknown" }), true);
  assert.equal(riskUnknown({ risk: "L4", riskSource: "permission" }), false);
  assert.equal(riskFilled("sensitive", { risk: null }, { risk: "L1" }), false);
  assert.equal(riskFilled("risk", { risk: null }, { risk: "L1", riskSource: "declared" }), true);
  assert.equal(
    riskFilled(
      "risk",
      { risk: "L1", riskSource: "permission" },
      { risk: "L2", riskSource: "permission" },
    ),
    false,
  );
});

// ---- the public API (ACA-2743) -------------------------------------------------------------

const publicDoc = (ops) => ({
  openapi: "3.1.0",
  paths: Object.fromEntries(
    ops.map(([id, method, path, security = [{ academyApiKey: [] }]]) => [
      path,
      { [method]: { operationId: id, security } },
    ]),
  ),
});
const publicRules = (base, head) =>
  comparePublic({ base, head })
    .map((f) => `${f.severity} ${f.rule}`)
    .sort();

test("public API: an unchanged or grown document has zero findings", () => {
  const base = publicDoc([["things.thing", "get", "/things/{id}"]]);
  assert.deepEqual(publicRules(base, clone(base)), []);
  const grown = publicDoc([
    ["things.thing", "get", "/things/{id}"],
    ["things.list", "get", "/things"],
  ]);
  assert.deepEqual(publicRules(base, grown), []);
});

test("public API: a published operation removed, moved or re-secured is an error", () => {
  const base = publicDoc([["things.thing", "get", "/things/{id}"]]);
  assert.deepEqual(publicRules(base, publicDoc([])), ["error public-operation-removed"]);
  assert.deepEqual(publicRules(base, null), ["error public-operation-removed"]);
  assert.deepEqual(publicRules(base, publicDoc([["things.thing", "get", "/thing/{id}"]])), [
    "error public-operation-moved",
  ]);
  assert.deepEqual(publicRules(base, publicDoc([["things.thing", "post", "/things/{id}"]])), [
    "error public-operation-moved",
  ]);
  assert.deepEqual(
    publicRules(base, publicDoc([["things.thing", "get", "/things/{id}", [{ other: [] }]]])),
    ["error public-security-changed"],
  );
  assert.equal(publicOperations(base).get("things.thing").method, "GET");
});

test("public API: a warning about a published endpoint becomes an error, others stay as they are", () => {
  const base = publicDoc([["things.create", "post", "/things"]]);
  const e = clone(endpoint());
  e.fields = e.fields.filter((f) => f.name !== "note"); // request-field-removed: a warning
  const findings = compareApi({ base: inv(endpoint()), head: inv(e) });
  assert.deepEqual(
    findings.map((f) => f.severity),
    ["warn"],
  );
  assert.deepEqual(
    escalatePublic(findings, base).map((f) => `${f.severity} ${f.rule}`),
    ["error request-field-removed"],
  );
  assert.deepEqual(
    escalatePublic(findings, publicDoc([["things.other", "get", "/other"]])).map((f) => f.severity),
    ["warn"],
  );
  assert.equal(
    PUBLIC_OPENAPI,
    "apps/academorix/docs/src/content/api/openapi.public.generated.json",
  );
  assert.ok(
    !PUBLIC_OPENAPI.includes("/src/internal/"),
    "the public document stays out of src/internal",
  );
});
