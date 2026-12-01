// node --test packages/academorix/cli/__tests__/api/declaration-facts.test.mjs
//
// declaration-facts.mjs is an adapter over encore-gen's readService (packages/academorix/cli/src/core/gen/
// read-service.mjs). These tests cover the adapter: the endpoint shape the catalogue uses, the
// usable / problems rules, what a refused service looks like, and that it agrees with readService.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  declaredIndex,
  readDeclarations,
  readDeclarationsFrom,
} from "../../src/core/api/functions/declaration-facts.function.mjs";
import { readService } from "../../src/core/gen/functions/read-service.function.mjs";
import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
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
const orderOf = (names) => `order: ${JSON.stringify(names)},`;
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
const D = "services/g/things/";
const service = (names) => SERVICE_ONLY.replace(/order: \[[^\]]*\],/, orderOf(names));
const BOTH = {
  [`${D}src/service.declaration.ts`]: SERVICE_ONLY,
  [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE,
  [`${D}src/queries/list-things.query.ts`]: QUERY_FILE,
};

test("the inline format is read: names, http, permission, idempotency, audit and meta", () => {
  const s = one({ [`${D}src/service.declaration.ts`]: INLINE });
  assert.equal(s.dir, "services/g/things");
  assert.deepEqual(s.problems, []);
  assert.deepEqual(s.refusals, []);
  const byName = Object.fromEntries(s.endpoints.map((e) => [e.name, e]));
  assert.deepEqual(Object.keys(byName), ["listThings", "createThing", "quietThing"]);
  const list = byName.listThings;
  assert.equal(list.kind, "query");
  assert.equal(list.format, "inline");
  assert.equal(list.file, `${D}src/service.declaration.ts`);
  assert.ok(Number.isInteger(list.line) && list.line > 0);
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
  const e = one({ [`${D}src/service.declaration.ts`]: INLINE }).endpoints.find(
    (x) => x.name === "quietThing",
  );
  assert.equal(e.kind, "action");
  assert.equal(e.audit, null);
  assert.equal(e.auditDeclared, true);
  assert.equal(e.idempotency, "quiet:{req.id}");
  assert.equal(e.permission.scope, "anyGranted");
});

test("the file format is read: the export is the name, `endpoint` is the HTTP shape", () => {
  const s = one(BOTH);
  assert.deepEqual(s.problems, []);
  assert.deepEqual(
    s.endpoints.map((e) => `${e.kind}:${e.name}:${e.format}`),
    ["query:listThings:file", "action:createThing:file"],
    "the order of the service file's `order` list",
  );
  const create = s.endpoints.find((e) => e.name === "createThing");
  assert.deepEqual([create.method, create.path], ["POST", "/things"]);
  assert.equal(create.audit, "thing.created");
  assert.equal(create.meta.tool.name, "things_create");
  assert.equal(create.file, `${D}src/actions/create-thing.action.ts`);
  assert.ok(Number.isInteger(create.line) && create.line > 0);
});

test("both formats read to the same endpoint facts", () => {
  const inline = one({ [`${D}src/service.declaration.ts`]: INLINE }).endpoints;
  const files = one(BOTH).endpoints;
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
      [`${D}src/service.declaration.ts`]: service(["createThing"]),
      [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE,
      [`${D}sub/src/service.declaration.ts`]: service(["listThings"]).replace(
        '"things"',
        '"inner"',
      ),
      [`${D}sub/src/modules/m/queries/list-things.query.ts`]: QUERY_FILE,
      "services/g/orphan/queries/list-things.query.ts": QUERY_FILE,
    },
  });
  const names = Object.fromEntries(
    result.services.map((s) => [s.name, s.endpoints.map((e) => e.name)]),
  );
  assert.deepEqual(names, { things: ["createThing"], inner: ["listThings"] });
});

test("files that are not declarations are skipped: tests and api() files", () => {
  const apiFile = `import { api } from "encore.dev/api";\nexport const raw = api({ expose: true, method: "GET", path: "/x" }, async () => ({}));\n`;
  const s = one({
    [`${D}src/service.declaration.ts`]: service(["createThing"]),
    [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE,
    [`${D}src/actions/create-thing.action.test.ts`]: ACTION_FILE,
    [`${D}src/actions/raw.action.ts`]: apiFile,
  });
  assert.deepEqual(s.problems, []);
  assert.deepEqual(
    s.endpoints.map((e) => e.name),
    ["createThing"],
  );
});

test("a service encore-gen refuses is read as nothing, and each refusal keeps its file and line", () => {
  const cases = [
    {
      why: "a define call whose kind does not match the file suffix (G13)",
      files: { [`${D}src/queries/wrong.query.ts`]: ACTION_FILE },
      order: [],
      rule: "G13",
      file: `${D}src/queries/wrong.query.ts`,
    },
    {
      why: "two define calls in one file (G14)",
      files: {
        [`${D}src/actions/two.action.ts`]: `${ACTION_FILE}\n${ACTION_FILE.replace("createThing", "other")}`,
      },
      order: [],
      rule: "G14",
      file: `${D}src/actions/two.action.ts`,
    },
    {
      why: "a define call that is not `export const <name> = ...` (G14)",
      files: {
        [`${D}src/actions/not-exported.action.ts`]: ACTION_FILE.replace("export const", "const"),
      },
      order: [],
      rule: "G14",
      file: `${D}src/actions/not-exported.action.ts`,
    },
    {
      why: "a field that is not a literal (G8)",
      files: {
        [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE.replace(
          'permission: { key: "things.manage", scope: null },',
          "permission: { key: PERMISSION, scope: null },",
        ),
      },
      order: ["createThing"],
      rule: "G8",
      file: `${D}src/actions/create-thing.action.ts`,
    },
    {
      why: "a non-literal inside meta (G8): the good fields are not kept either",
      files: {
        [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE.replace(
          "live: true,",
          "live: isLive(),",
        ),
      },
      order: ["createThing"],
      rule: "G8",
      file: `${D}src/actions/create-thing.action.ts`,
    },
  ];
  for (const c of cases) {
    const result = readDeclarationsFrom({
      ts,
      files: { [`${D}src/service.declaration.ts`]: service(c.order), ...c.files },
    });
    const s = result.services[0];
    assert.deepEqual(s.endpoints, [], c.why);
    assert.equal(s.refusals.length, 1, c.why);
    assert.equal(s.refusals[0].rule, c.rule, c.why);
    assert.equal(s.refusals[0].path, c.file, c.why);
    assert.ok(Number.isInteger(s.refusals[0].line) && s.refusals[0].line > 0, c.why);
    assert.equal(s.problems.length, 1, c.why);
    assert.match(s.problems[0], new RegExp(`\\(${c.rule}\\)$`), c.why);
    assert.equal(declaredIndex(result).index.size, 0, `${c.why}: nothing is used`);
  }
});

test("an `order` list that does not match the endpoint files is refused (G16)", () => {
  const s = one({
    [`${D}src/service.declaration.ts`]: service(["createThing", "listThings"]),
    [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE,
  });
  assert.deepEqual(s.endpoints, []);
  assert.equal(s.refusals[0].rule, "G16");
  assert.equal(s.refusals[0].path, `${D}src/service.declaration.ts`);
});

test("a read endpoint with no `permission` is not usable and says so", () => {
  const s = one({
    [`${D}src/service.declaration.ts`]: service(["createThing"]),
    [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE.replace(
      '  permission: { key: "things.manage", scope: null },\n',
      "",
    ),
  });
  const e = s.endpoints[0];
  assert.deepEqual(s.refusals, []);
  assert.equal(e.usable, false);
  assert.equal(e.permission, null);
  assert.ok(e.problems.some((p) => /permission is missing/.test(p)));
  assert.equal(declaredIndex({ services: [s] }).index.size, 0);
});

test("a write with no `audit` field is not usable; `audit: null` is", () => {
  const noAudit = ACTION_FILE.replace('  audit: { action: "thing.created" },\n', "");
  const files = (text) => ({
    [`${D}src/service.declaration.ts`]: service(["createThing"]),
    [`${D}src/actions/create-thing.action.ts`]: text,
  });
  const s = one(files(noAudit));
  assert.equal(s.endpoints[0].usable, false);
  assert.ok(s.endpoints[0].problems.some((p) => /audit is missing/.test(p)));
  const quiet = one(files(noAudit.replace("  input:", "  audit: null,\n  input:")));
  assert.equal(quiet.endpoints[0].usable, true);
  assert.equal(quiet.endpoints[0].auditDeclared, true);
});

test("inline endpoints with endpoint files in one service are refused as mixed (G18)", () => {
  const files = {
    [`${D}src/service.declaration.ts`]: INLINE,
    [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE,
  };
  const s = one(files);
  assert.deepEqual(s.endpoints, []);
  assert.equal(s.refusals[0].rule, "G18");
  assert.match(s.problems[0], /format_mixed/);
});

test("a key declared in two services is indexed once per service name; duplicates keep the first", () => {
  const one_ = one(BOTH);
  const two = { ...one_, endpoints: one_.endpoints.filter((e) => e.name === "createThing") };
  const { index, duplicates } = declaredIndex({ services: [one_, two] });
  assert.deepEqual(duplicates, ["things.createThing"]);
  assert.equal(index.get("things.createThing").format, "file");
  assert.equal(index.get("things.createThing").service, "things");
  assert.equal(index.get("things.createThing").dir, "services/g/things");
  assert.equal(index.size, 2);
});

test("a service folder with no declaration file contributes nothing", () => {
  assert.deepEqual(readDeclarationsFrom({ ts, files: {} }).services, []);
  assert.deepEqual(
    readDeclarationsFrom({ ts, files: { [`${D}src/actions/create-thing.action.ts`]: ACTION_FILE } })
      .services,
    [],
  );
});

test("the real repository: every declared service is read without a problem", () => {
  // Every service declared on THIS branch (V3 converts them one per piece; none on the base yet, so
  // no fixed count or name list: those held on the lane branch only). A declared service on disk
  // that the reader misses is caught by comparing with the folders that have the declaration file.
  const { services } = readDeclarations(root, ts);
  const onDisk = listDeclaredDirs(root);
  assert.deepEqual(services.map((s) => s.dir).sort(), onDisk, "every declared folder is read");
  for (const s of services) {
    assert.deepEqual(s.problems, [], `${s.dir} problems`);
    assert.deepEqual(s.refusals, [], `${s.dir} refusals`);
    for (const e of s.endpoints) {
      assert.deepEqual(e.problems, [], `${s.name}.${e.name} problems`);
      assert.equal(e.usable, true, `${s.name}.${e.name} usable`);
      assert.ok(e.method && e.path?.startsWith("/"), `${s.name}.${e.name} has its HTTP shape`);
    }
  }
});

/** `services/<group>/<name>` folders that hold a service.declaration.ts, sorted. */
function listDeclaredDirs(repo) {
  const out = [];
  for (const group of readdirSync(join(repo, "services"), { withFileTypes: true }))
    if (group.isDirectory())
      for (const svc of readdirSync(join(repo, "services", group.name), { withFileTypes: true }))
        if (
          svc.isDirectory() &&
          existsSync(join(repo, "services", group.name, svc.name, "src/service.declaration.ts"))
        )
          out.push(`services/${group.name}/${svc.name}`);
  return out.sort();
}

test("the adapter agrees with readService on every real service", () => {
  for (const s of readDeclarations(root, ts).services) {
    const direct = readService(resolve(root, s.dir), { ts, dir: s.dir });
    assert.ok(direct.value, `${s.dir} is read by readService`);
    assert.deepEqual(
      s.endpoints.map((e) => [e.kind, e.name, e.method, e.path]),
      direct.value.endpoints.map((e) => [e.kind, e.name, e.http.method, e.http.path]),
      `${s.dir} endpoints, in readService's order`,
    );
  }
});
