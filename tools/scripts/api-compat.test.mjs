// node --test tools/scripts/api-compat.test.mjs  (pnpm api:compat:test)
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareApi } from "./api-compat.mjs";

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
