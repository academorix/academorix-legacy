// node --test tools/scripts/lib/declaration-facts.test.mjs
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  declaredIndex,
  kindOfFileName,
  readDeclarations,
  readDeclarationsFrom,
} from "./declaration-facts.mjs";
import { loadTypeScript } from "./handler-facts.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const ts = loadTypeScript(root);

// ---- the inline format: endpoints inside service.declaration.ts ------------------------------
const INLINE = `import { defineService } from "../../lib/kit/declaration";
export const declaration = defineService({
  name: "things",
  summary: "things",
  middlewares: [],
  endpoints: [
    {
      kind: "query",
      name: "listThings",
      doc: "List.",
      http: { method: "GET", path: "/things", expose: true, auth: true },
      permission: "member",
      request: null,
      response: "{ items: string[] }",
      typeImports: [],
      handler: { file: "./things", export: "listThingsHandler" },
    },
    {
      kind: "action",
      name: "createThing",
      doc: "Create.",
      http: { method: "POST", path: "/things", expose: true, auth: true },
      permission: { key: "things.manage", scope: null },
      idempotency: { op: "createThing" },
      audit: { action: "thing.created" },
      request: "Idem & { name: string }",
      response: "{ id: string }",
      typeImports: [],
      handler: { file: "./things", export: "createThingHandler" },
      meta: { risk: "L2", live: true, actors: ["user", "agent"] },
    },
    defineAction({
      name: "quietThing",
      http: { method: "PUT", path: "/things/quiet", expose: true, auth: true },
      permission: { key: "things.manage", scope: "anyGranted" },
      idempotency: { op: "quiet:{req.id}" },
      audit: null,
    }),
  ],
  handWritten: { endpoints: [] },
});
`;

// ---- the file format: one endpoint per file, `export const <name> = define*({...})` ----------
const ACTION_FILE = `import { defineAction } from "../../../lib/kit/declaration";

export const createThing = defineAction({
  key: "thing.create",
  doc: "Create.",
  endpoint: { method: "POST", path: "/things" },
  permission: { key: "things.manage", scope: null },
  idempotency: { op: "createThing" },
  audit: { action: "thing.created" },
  input: "Idem & { name: string }",
  output: "{ id: string }",
  typeImports: [],
  handler: { file: "../things", export: "createThingHandler" },
  meta: {
    risk: "L2",
    live: true,
    actors: ["user", "agent"],
    tool: { name: "things_create", default: false, description: "Add a thing." },
  },
});
`;
const QUERY_FILE = `import { defineQuery } from "../../../lib/kit/declaration";

export const listThings = defineQuery({
  key: "thing.list",
  doc: "List.",
  endpoint: { method: "GET", path: "/things" },
  permission: "member",
  input: null,
  output: "{ items: string[] }",
  typeImports: [],
  handler: { file: "../things", export: "listThingsHandler" },
});
`;
const SERVICE_ONLY = `import { defineService } from "../../lib/kit/declaration";
export const declaration = defineService({
  name: "things",
  summary: "things",
  middlewares: [],
  order: ["listThings", "createThing"],
  handWritten: { endpoints: [] },
});
`;

const one = (files, name = "things") =>
  readDeclarationsFrom({ ts, files }).services.find((s) => s.name === name);

test("the inline format is read: names, http, permission, idempotency, audit and meta", () => {
  const s = one({ "services/g/things/service.declaration.ts": INLINE });
  assert.equal(s.dir, "services/g/things");
  assert.deepEqual(s.problems, []);
  const byName = Object.fromEntries(s.endpoints.map((e) => [e.name, e]));
  assert.deepEqual(Object.keys(byName), ["listThings", "createThing", "quietThing"]);
  const list = byName.listThings;
  assert.equal(list.kind, "query");
  assert.equal(list.format, "inline");
  assert.deepEqual([list.method, list.path], ["GET", "/things"]);
  assert.deepEqual(list.permission, { member: true, keys: [], scope: null });
  const create = byName.createThing;
  assert.equal(create.kind, "action");
  assert.deepEqual(create.permission, { member: false, keys: ["things.manage"], scope: null });
  assert.equal(create.idempotency, "createThing");
  assert.equal(create.audit, "thing.created");
  assert.deepEqual(create.meta, { risk: "L2", live: true, actors: ["user", "agent"] });
  assert.equal(create.usable, true);
});

test("a defineAction call inside endpoints and `audit: null` are read", () => {
  const e = one({ "services/g/things/service.declaration.ts": INLINE }).endpoints.find(
    (x) => x.name === "quietThing",
  );
  assert.equal(e.kind, "action");
  assert.equal(e.audit, null);
  assert.equal(e.auditDeclared, true);
  assert.equal(e.idempotency, "quiet:{req.id}");
  assert.equal(e.permission.scope, "anyGranted");
});

test("the file format is read: the export is the name, `endpoint` is the HTTP shape", () => {
  const s = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.ts": ACTION_FILE,
    "services/g/things/queries/list-things.query.ts": QUERY_FILE,
  });
  assert.deepEqual(s.problems, []);
  assert.deepEqual(
    s.endpoints.map((e) => `${e.kind}:${e.name}:${e.format}`),
    ["action:createThing:file", "query:listThings:file"],
  );
  const create = s.endpoints[0];
  assert.deepEqual([create.method, create.path], ["POST", "/things"]);
  assert.equal(create.audit, "thing.created");
  assert.equal(create.meta.tool.name, "things_create");
  assert.equal(create.file, "services/g/things/actions/create-thing.action.ts");
});

test("both formats read to the same endpoint facts", () => {
  const inline = one({ "services/g/things/service.declaration.ts": INLINE }).endpoints;
  const files = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.ts": ACTION_FILE,
    "services/g/things/queries/list-things.query.ts": QUERY_FILE,
  }).endpoints;
  for (const name of ["createThing", "listThings"]) {
    const a = inline.find((e) => e.name === name);
    const b = files.find((e) => e.name === name);
    for (const field of ["kind", "method", "path", "doc", "permission", "idempotency", "audit"])
      assert.deepEqual(a[field], b[field], `${name}.${field}`);
  }
});

test("an endpoint file belongs to the nearest ancestor folder with a service.declaration.ts", () => {
  const result = readDeclarationsFrom({
    ts,
    files: {
      "services/g/things/service.declaration.ts": SERVICE_ONLY,
      "services/g/things/actions/create-thing.action.ts": ACTION_FILE,
      "services/g/things/sub/service.declaration.ts": SERVICE_ONLY.replace('"things"', '"inner"'),
      "services/g/things/sub/src/modules/m/queries/list-things.query.ts": QUERY_FILE,
      "services/g/orphan/queries/list-things.query.ts": QUERY_FILE,
    },
  });
  const names = Object.fromEntries(
    result.services.map((s) => [s.name, s.endpoints.map((e) => e.name)]),
  );
  assert.deepEqual(names, { things: ["createThing"], inner: ["listThings"] });
});

test("files that are not declarations are skipped: tests, api() files, wrong suffix, two calls", () => {
  const apiFile = `import { api } from "encore.dev/api";\nexport const raw = api({ expose: true, method: "GET", path: "/x" }, async () => ({}));\n`;
  const s = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.test.ts": ACTION_FILE,
    "services/g/things/actions/raw.action.ts": apiFile,
    "services/g/things/queries/wrong.query.ts": ACTION_FILE,
    "services/g/things/actions/two.action.ts": `${ACTION_FILE}\n${ACTION_FILE.replace("createThing", "other")}`,
    "services/g/things/actions/not-exported.action.ts": ACTION_FILE.replace(
      "export const",
      "const",
    ),
  });
  assert.deepEqual(s.endpoints, []);
  const text = s.problems.join("\n");
  assert.match(text, /wrong\.query\.ts: defineAction in a \*\.query\.ts file/);
  assert.match(text, /two\.action\.ts: 2 define\* calls/);
  assert.match(text, /not-exported\.action\.ts: the define\* call is not `export const/);
  assert.equal(kindOfFileName("a/b.action.test.ts"), null);
  assert.equal(kindOfFileName("a/b.query.ts"), "query");
});

test("a field that is not a literal is a problem and the endpoint is left out of the index", () => {
  const bad = ACTION_FILE.replace(
    'permission: { key: "things.manage", scope: null },',
    "permission: { key: PERMISSION, scope: null },",
  ).replace('risk: "L2",', 'risk: pick("L2"),');
  const s = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.ts": bad,
  });
  const e = s.endpoints[0];
  assert.equal(e.usable, false);
  assert.equal(e.permission, null);
  assert.ok(e.problems.some((p) => /permission/.test(p)));
  assert.ok(e.problems.some((p) => /meta\.risk is not a literal/.test(p)));
  assert.equal(
    declaredIndex({ services: [s] }).index.size,
    0,
    "an endpoint whose permission cannot be read is not used",
  );
});

test("a bad meta field is dropped and the rest of the endpoint stays usable", () => {
  const s = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.ts": ACTION_FILE.replace(
      "live: true,",
      "live: isLive(),",
    ),
  });
  const e = s.endpoints[0];
  assert.equal(e.usable, true);
  assert.equal("live" in e.meta, false);
  assert.equal(e.meta.risk, "L2");
  assert.ok(e.problems.some((p) => /meta\.live is not a literal/.test(p)));
});

test("a write with no `audit` field is not usable; `audit: null` is", () => {
  const noAudit = ACTION_FILE.replace('  audit: { action: "thing.created" },\n', "");
  const s = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.ts": noAudit,
  });
  assert.equal(s.endpoints[0].usable, false);
  assert.ok(s.endpoints[0].problems.some((p) => /audit is missing/.test(p)));
  const quiet = one({
    "services/g/things/service.declaration.ts": SERVICE_ONLY,
    "services/g/things/actions/create-thing.action.ts": noAudit.replace(
      "  input:",
      "  audit: null,\n  input:",
    ),
  });
  assert.equal(quiet.endpoints[0].usable, true);
});

test("inline and file endpoints in one service are reported as mixed; duplicates keep the first", () => {
  const s = one({
    "services/g/things/service.declaration.ts": INLINE,
    "services/g/things/actions/create-thing.action.ts": ACTION_FILE,
  });
  assert.ok(s.problems.some((p) => /mixed/.test(p)));
  const { index, duplicates } = declaredIndex({ services: [s] });
  assert.deepEqual(duplicates, ["things.createThing"]);
  assert.equal(index.get("things.createThing").format, "inline");
  assert.equal(index.get("things.createThing").service, "things");
});

test("a service folder with no declaration file contributes nothing", () => {
  assert.deepEqual(readDeclarationsFrom({ ts, files: {} }).services, []);
});

test("the real repository: every converted service is read without a problem", () => {
  const { services } = readDeclarations(root, ts);
  assert.ok(services.length >= 7, "the seven converted services are found");
  for (const s of services) {
    assert.deepEqual(s.problems, [], `${s.dir} problems`);
    for (const e of s.endpoints) {
      assert.deepEqual(e.problems, [], `${s.name}.${e.name} problems`);
      assert.equal(e.usable, true, `${s.name}.${e.name} usable`);
      assert.ok(e.method && e.path?.startsWith("/"), `${s.name}.${e.name} has its HTTP shape`);
    }
  }
  const names = services.map((s) => s.name);
  for (const n of [
    "structure",
    "wallet",
    "forms",
    "onboarding",
    "verification",
    "ocr",
    "person-registry",
  ])
    assert.ok(names.includes(n), `${n} is declared`);
});
