// node --test tools/scripts/gen-service.test.mjs
//
// The generator on two fixture services (their expected output is under
// lib/gen-service/fixtures/expected; UPDATE_FIXTURES=1 rewrites it), the three `--check`
// findings, one negative fixture per refusal G1 to G12 (the base declaration with one thing
// broken), and the surface proof. Everything runs in a temporary directory; nothing writes into
// the repository.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkFolder,
  findDeclarations,
  generate,
  header,
  headerHash,
  surface,
  writeFiles,
} from "./gen-service.mjs";
import { loadTypeScript } from "./lib/handler-facts.mjs";
import {
  canonicalJson,
  declarationHash,
  parseDeclaration,
} from "./lib/gen-service/declaration.mjs";
import { renderSurface, surfaceOf } from "./lib/gen-service/surface.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const fixtures = join(here, "lib/gen-service/fixtures");
const ts = loadTypeScript(root);
const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

function tempRoot() {
  const d = mkdtempSync(join(tmpdir(), "gen-service-"));
  temps.push(d);
  return d;
}
function put(dir, rel, text) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}
const read = (p) => readFileSync(p, "utf8");
function goodRoot() {
  const r = tempRoot();
  cpSync(join(fixtures, "good/services"), join(r, "services"), { recursive: true });
  return r;
}

// ---- the fixtures: expected output, stability, check ------------------------------------------

const GOOD = [
  ["academy/widgets", 11],
  ["platform/gadgets", 6],
];

describe("good fixtures", () => {
  for (const [id, count] of GOOD) {
    test(`${id} generates the expected files`, () => {
      const r = goodRoot();
      const g = generate({ root: r, id, ts });
      assert.deepEqual(g.findings, []);
      assert.equal(g.files.length, count);
      const dir = join(fixtures, "expected", id);
      if (process.env.UPDATE_FIXTURES) {
        mkdirSync(dir, { recursive: true });
        for (const f of g.files) writeFileSync(join(dir, f.name), f.text);
      }
      assert.deepEqual(readdirSync(dir).sort(), g.files.map((f) => f.name).sort());
      for (const f of g.files) assert.equal(f.text, read(join(dir, f.name)), f.name);
    });

    test(`${id}: a second run is byte-identical, every file carries the header`, () => {
      const r = goodRoot();
      const a = generate({ root: r, id, ts });
      const b = generate({ root: r, id, ts });
      assert.deepEqual(a.files, b.files);
      for (const f of a.files) {
        assert.equal(headerHash(f.text), a.hash, f.name);
        assert.ok(f.text.startsWith(header(a.hash)), f.name);
      }
    });

    test(`${id}: --check is clean after a write`, () => {
      const r = goodRoot();
      const g = generate({ root: r, id, ts });
      writeFiles({ root: r, id, generated: g });
      assert.deepEqual(checkFolder({ root: r, id, generated: g }), []);
    });
  }

  test("the generated text keeps the doc comments attached to their declaration", () => {
    const g = generate({ root: goodRoot(), id: "academy/widgets", ts });
    const api = g.files.find((f) => f.name === "api.ts").text;
    assert.match(api, /\/\*\* List the academy's widgets\. \*\/\nexport const listWidgets = api\(/);
    assert.match(
      api,
      /\/\*\*\n \* `PATCH \/widgets\/:id` — rename a widget\. A rename that changes nothing writes no audit\n \* line\.\n \*\/\nexport const renameWidget = api\(/,
    );
    const service = g.files.find((f) => f.name === "encore.service.ts").text;
    assert.match(service, / \*\/\nexport default new Service\("widgets"/);
  });

  test("a wrapper writes the steps in the declared order", () => {
    const g = generate({ root: goodRoot(), id: "academy/widgets", ts });
    const api = g.files.find((f) => f.name === "api.ts").text;
    const create = api.slice(api.indexOf("export const createWidget"));
    const order = [
      "guard(",
      "tenantCaller()",
      "requirePermission(a,",
      "prepareCreateWidget(req)",
      "idempotent(",
      "getOrm()",
      "withTenant(",
      "createWidgetHandler(",
      "recordAudit(",
      'action: "widget.created"',
      "return done.out",
    ].map((s) => create.indexOf(s));
    assert.ok(
      order.every((n) => n >= 0),
      `missing step: ${order}`,
    );
    assert.deepEqual(
      order,
      [...order].sort((x, y) => x - y),
    );
    // a query for any member checks no permission
    const list = api.slice(
      api.indexOf("export const listWidgets"),
      api.indexOf("export const widgetSummary"),
    );
    assert.ok(!list.includes("requirePermission"));
  });

  test("--all finds every declaration", () => {
    assert.deepEqual(findDeclarations(goodRoot()), ["academy/widgets", "platform/gadgets"]);
  });
});

describe("--check: three distinct findings", () => {
  const setup = () => {
    const r = goodRoot();
    const g = generate({ root: r, id: "academy/widgets", ts });
    writeFiles({ root: r, id: "academy/widgets", generated: g });
    return { r, g, dir: join(r, "services/academy/widgets") };
  };
  const rules = (r, g) =>
    checkFolder({ root: r, id: "academy/widgets", generated: g }).map(
      (f) => `${f.rule} ${f.path.split("/").pop()}`,
    );

  test("edited by hand: same hash, different text", () => {
    const { r, g, dir } = setup();
    writeFileSync(join(dir, "db.ts"), `${read(join(dir, "db.ts"))}// my change\n`);
    assert.deepEqual(rules(r, g), ["hand-edited db.ts"]);
  });

  test("edited by hand: a file with no header at all", () => {
    const { r, g, dir } = setup();
    writeFileSync(join(dir, "cache.ts"), "export const idempotencyStore = null;\n");
    assert.deepEqual(rules(r, g), ["hand-edited cache.ts"]);
  });

  test("stale: the declaration changed after the files were written", () => {
    const { r, dir } = setup();
    const decl = join(dir, "service.declaration.ts");
    writeFileSync(decl, read(decl).replace("hours: 24", "hours: 12"));
    const g2 = generate({ root: r, id: "academy/widgets", ts });
    assert.deepEqual(g2.findings, []);
    const found = checkFolder({ root: r, id: "academy/widgets", generated: g2 });
    // every file carries the hash, so every file is stale, not hand-edited
    assert.equal(found.length, g2.files.length);
    assert.ok(found.every((f) => f.rule === "stale"));
    assert.match(found[0].message, /declaration changed/);
  });

  test("missing: a generated file was deleted", () => {
    const { r, g, dir } = setup();
    rmSync(join(dir, "orm.ts"));
    assert.deepEqual(rules(r, g), ["missing orm.ts"]);
  });

  test("orphan: a generated file the declaration no longer produces", () => {
    const { r, dir } = setup();
    const decl = join(dir, "service.declaration.ts");
    // drop the cron job: cron.ts is still on disk, with a header
    writeFileSync(
      decl,
      read(decl)
        .replace(/ {4}crons: \[[\s\S]*?\n {4}\],\n/, "")
        .replace(
          'handWritten: {\n    endpoints: [{ export: "sweepArchived", file: "./hand" }],',
          'handWritten: {\n    endpoints: [{ export: "sweepArchived", file: "./hand" }],',
        ),
    );
    const g2 = generate({ root: r, id: "academy/widgets", ts });
    assert.deepEqual(g2.findings, []);
    const found = checkFolder({ root: r, id: "academy/widgets", generated: g2 });
    assert.ok(found.some((f) => f.rule === "orphan" && f.path.endsWith("cron.ts")));
  });
});

// ---- the negative fixtures: one refusal each ---------------------------------------------------

const base = read(join(fixtures, "negative/base.declaration.ts"));
const swap = (text, from, to) => {
  assert.ok(text.includes(from), `fixture text not found: ${from}`);
  return text.replace(from, to);
};

/** The base declaration, mutated, in a folder with the support files; returns the findings. */
function refuse(mutate, { extra = {}, unsplit = false } = {}) {
  const r = tempRoot();
  const dir = "services/academy/neg";
  for (const f of readdirSync(join(fixtures, "negative/support")))
    put(r, `${dir}/${f}`, read(join(fixtures, "negative/support", f)));
  put(r, `${dir}/service.declaration.ts`, mutate(base));
  for (const [name, text] of Object.entries(extra)) put(r, `${dir}/${name}`, text);
  const g = generate({ root: r, id: "academy/neg", ts, unsplit });
  return g;
}
function assertRefused(rule, mutate, opts, includes) {
  const g = refuse(mutate, opts);
  assert.deepEqual(g.files, [], "nothing is written when refused");
  const hit = g.findings.filter((f) => f.rule === rule);
  assert.ok(
    hit.length > 0,
    `expected ${rule}, got ${g.findings.map((f) => f.rule + ": " + f.message).join(" | ")}`,
  );
  assert.ok(hit.every((f) => f.severity === "error" && f.blocking));
  if (includes)
    assert.ok(
      hit.some((f) => f.message.includes(includes)),
      hit.map((f) => f.message).join(" | "),
    );
  return g;
}

describe("the base negative fixture is valid", () => {
  test("no findings, files generated", () => {
    const g = refuse((t) => t);
    assert.deepEqual(g.findings, []);
    assert.equal(g.files.length, 8);
  });
});

describe("refusals", () => {
  test("G1 an action without permission.key, idempotency.op or audit.action", () => {
    assertRefused(
      "G1",
      (t) => swap(t, `      permission: { key: "structure.edit", scope: null },\n`, ""),
      {},
      "permission.key",
    );
    assertRefused(
      "G1",
      (t) => swap(t, `      idempotency: { op: "createThing" },\n`, ""),
      {},
      "idempotent",
    );
    assertRefused(
      "G1",
      (t) => swap(t, `      audit: { action: "thing.created" },\n`, ""),
      {},
      "audit action",
    );
    assertRefused("G1", (t) => swap(t, `"Idem & ThingDraftWire"`, `"ThingDraftWire"`), {}, "Idem");
  });

  test("G2 a query on a write method, an action on GET, a GET with an idempotency key", () => {
    assertRefused(
      "G2",
      (t) =>
        swap(
          t,
          `{ method: "GET", path: "/neg/things"`,
          `{ method: "POST", path: "/neg/things"`,
        ).replace(
          `method: "POST", path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.edit"`,
          `method: "PUT", path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.edit"`,
        ),
      {},
      "query cannot be a POST",
    );
    assertRefused(
      "G2",
      (t) =>
        swap(t, `{ method: "POST", path: "/neg/things"`, `{ method: "GET", path: "/neg/other"`),
      {},
      "action cannot be a GET",
    );
    assertRefused(
      "G2",
      (t) => swap(t, `      request: null,`, `      request: "Idem & { id: string }",`),
      {},
      "idempotency key",
    );
  });

  test("G3 unknown middleware, unknown entity, impersonationGuard without its recorder, and the reverse", () => {
    assertRefused("G3", (t) => swap(t, `"principalGuard"`, `"fooGuard"`), {}, "unknown middleware");
    assertRefused(
      "G3",
      (t) => swap(t, `entities: ["ThingRow"]`, `entities: ["ThingRow", "NopeRow"]`),
      {},
      "unknown entity NopeRow",
    );
    assertRefused(
      "G3",
      (t) => swap(t, `"impersonationGuard(supportRecorder)"`, `"impersonationGuard"`),
      {},
      "impersonationGuard is written only as",
    );
    assertRefused(
      "G3",
      (t) => swap(t, `"impersonationGuard(supportRecorder)"`, `"humanOnly"`),
      { extra: { "support-recorder.ts": "export const supportRecorder = {};\n" } },
      "support-recorder.ts exists",
    );
  });

  test("G4 an http key other than method, path, expose, auth", () => {
    assertRefused(
      "G4",
      (t) =>
        swap(
          t,
          `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
          `path: "/neg/things", expose: true, auth: true, tags: ["x"] },\n      permission: { key: "structure.view"`,
        ),
      {},
      "http.tags",
    );
    assertRefused(
      "G4",
      (t) =>
        swap(
          t,
          `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
          `path: "/neg/things", expose: false, auth: true },\n      permission: { key: "structure.view"`,
        ),
      {},
      "expose: true",
    );
  });

  test("G5 duplicate name, duplicate method and path, path without a slash", () => {
    assertRefused(
      "G5",
      (t) => swap(t, `name: "createThing"`, `name: "listThings"`),
      {},
      "two endpoints are called listThings",
    );
    assertRefused(
      "G5",
      (t) =>
        swap(
          t,
          `{ method: "POST", path: "/neg/things"`,
          `{ method: "GET", path: "/neg/things"`,
        ).replace(`kind: "action"`, `kind: "query"`),
      {},
      "same method and path",
    );
    assertRefused(
      "G5",
      (t) =>
        swap(
          t,
          `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
          `path: "neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
        ),
      {},
      'start with "/"',
    );
  });

  test("G6 a request with tenantId, tenantID or scopePath", () => {
    for (const field of ["tenantId", "tenantID", "scopePath"])
      assertRefused(
        "G6",
        (t) =>
          swap(t, `"Idem & ThingDraftWire"`, `"Idem & { ${field}: string }"`).replace(
            `names: ["ThingDraftWire", "ThingWire"]`,
            `names: ["ThingWire"]`,
          ),
        {},
        field,
      );
  });

  test("G7 an api() export neither generated nor listed; a declared endpoint also written by hand", () => {
    const stray = `import { api } from "encore.dev/api";\nexport const stray = api({ expose: false, method: "GET", path: "/x" }, async () => ({}));\n`;
    assertRefused(
      "G7",
      (t) => t,
      { extra: { "stray.ts": stray } },
      "neither generated nor in handWritten",
    );
    const twice = `import { api } from "encore.dev/api";\nexport const listThings = api({ expose: true, auth: true, method: "GET", path: "/neg/things" }, async () => ({}));\n`;
    assertRefused("G7", (t) => t, { extra: { "things-api.ts": twice } }, "also written by hand");
    // --unsplit (handlers still in their old files) lifts only the second case
    assert.deepEqual(
      refuse((t) => t, { extra: { "things-api.ts": twice }, unsplit: true }).findings,
      [],
    );
    assert.ok(
      refuse((t) => t, { extra: { "stray.ts": stray }, unsplit: true }).findings.some(
        (f) => f.rule === "G7",
      ),
    );
  });

  test("G8 a non-literal in the declaration", () => {
    const cases = [
      [`hours: 24`, `hours: HOURS`, "Identifier"],
      [`name: "neg",`, `name: String("neg"),`, "CallExpression"],
      [
        `erasure: { mode: "standard", summary: \`neg's part of tenant erasure.\` }`,
        'erasure: { mode: "standard", summary: `neg\'s ${1} part` }',
        "TemplateExpression",
      ],
      [
        `handWritten: { endpoints: [{ export: "ping", file: "./hand" }] }`,
        `handWritten: { endpoints: [...EXTRA] }`,
        "spread",
      ],
      [`audit: { recorders: ["recordAudit"] }`, `audit: { recorders }`, "shorthand"],
      [`idempotency: { keyspace`, `idempotency: { ["key" + "space"]`, "computed key"],
    ];
    for (const [from, to, what] of cases) assertRefused("G8", (t) => swap(t, from, to), {}, what);
    const g = parseDeclaration(ts, "export const declaration = 5;\n", "x.ts");
    assert.equal(g.value, null);
    assert.equal(g.findings[0].rule, "G8");
  });

  test("G9 a handler, prepare or hand-written export that does not exist", () => {
    assertRefused(
      "G9",
      (t) => swap(t, `export: "createThingHandler"`, `export: "missingHandler"`),
      {},
      "does not export missingHandler",
    );
    assertRefused(
      "G9",
      (t) =>
        swap(
          t,
          `request: "Idem & ThingDraftWire",`,
          `prepare: { file: "./things", export: "prepareNope" },\n      request: "Idem & ThingDraftWire",`,
        ),
      {},
      "prepareNope",
    );
    assertRefused(
      "G9",
      (t) => swap(t, `export: "ping"`, `export: "pong"`),
      {},
      "no `export const pong = api(`",
    );
    assertRefused(
      "G9",
      (t) =>
        swap(
          t,
          `file: "./things", export: "listThingsHandler"`,
          `file: "./nowhere", export: "listThingsHandler"`,
        ),
      {},
      "./nowhere does not exist",
    );
    // --unsplit: the handler files are not written yet, so the handler check is skipped
    assert.deepEqual(
      refuse((t) => swap(t, `export: "createThingHandler"`, `export: "missingHandler"`), {
        unsplit: true,
      }).findings,
      [],
    );
  });

  test("G10 a type text naming an identifier that is neither imported nor global", () => {
    assertRefused(
      "G10",
      (t) =>
        swap(t, `response: "{ items: ThingWire[] }"`, `response: "{ items: Nope[] }"`).replace(
          `typeImports: [{ from: "./wire", names: ["ThingWire"] }]`,
          `typeImports: []`,
        ),
      {},
      "names Nope",
    );
    // a name used inside an indexed access is checked too
    assertRefused(
      "G10",
      (t) =>
        swap(t, `"Idem & ThingDraftWire"`, `"Idem & { n: Other[\\"x\\"] }"`).replace(
          `names: ["ThingDraftWire", "ThingWire"]`,
          `names: ["ThingWire"]`,
        ),
      {},
      "names Other",
    );
  });

  test("G11 standard erasure over an erasure.ts that is neither generated nor standard", () => {
    const custom = `import { handleTenantErasure } from "../../lib/tenant-erasure";\nexport async function onTenantErasure(m: never) { return handleTenantErasure(null as never, "neg", null as never, m, { retained: ["x"] }); }\nexport const _tenantErasure = null;\n`;
    assertRefused("G11", (t) => t, { extra: { "erasure.ts": custom } }, "not the standard shape");
    // the standard shape (hand-written copy of today's file) is accepted
    const standard = `import { handleTenantErasure } from "../../lib/tenant-erasure";\nexport async function onTenantErasure(m: never) { return handleTenantErasure(null as never, "neg", null as never, m); }\nexport const _tenantErasure = null;\n`;
    assert.deepEqual(refuse((t) => t, { extra: { "erasure.ts": standard } }).findings, []);
  });

  test("G12 a keyspace pattern, a migrations path, a Service option", () => {
    assertRefused(
      "G12",
      (t) =>
        swap(
          t,
          `idempotency: { keyspace: "idempotencyStore", hours: 24 }`,
          `idempotency: { keyspace: "idempotencyStore", hours: 24, pattern: "x/:tenant" }`,
        ),
      {},
      "keyspace pattern",
    );
    assertRefused(
      "G12",
      (t) => swap(t, `migrations: "./migrations"`, `migrations: "./db/migrations"`),
      {},
      "migrations must be",
    );
    assertRefused(
      "G12",
      (t) => swap(t, `  name: "neg",\n`, `  name: "neg",\n  options: { middlewares: [] },\n`),
      {},
      "Service option",
    );
  });

  test("shape: unused typeImports, unknown endpoint keys, a doc that closes the comment", () => {
    assertRefused(
      "shape",
      (t) => swap(t, `names: ["ThingWire"]`, `names: ["ThingWire", "Unused"]`),
      {},
      "Unused",
    );
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `      doc: "List the things.",`,
          `      doc: "List the things.",\n      sensitive: true,`,
        ),
      {},
      'unknown key "sensitive"',
    );
    assertRefused(
      "shape",
      (t) => swap(t, `doc: "Add a thing."`, `doc: "Add */ a thing."`),
      {},
      "no */",
    );
  });
});

// ---- the declaration reader -------------------------------------------------------------------

describe("declaration", () => {
  test("canonical JSON ignores key order; the hash tracks content", () => {
    assert.equal(
      canonicalJson({ b: 1, a: [2, { d: 3, c: null }] }),
      '{"a":[2,{"c":null,"d":3}],"b":1}',
    );
    assert.equal(declarationHash({ a: 1, b: 2 }), declarationHash({ b: 2, a: 1 }));
    assert.notEqual(declarationHash({ a: 1 }), declarationHash({ a: 2 }));
    assert.match(declarationHash({ a: 1 }), /^[0-9a-f]{16}$/);
  });

  test("a wrapper's kind is implied; a template without ${} is a literal", () => {
    const p = parseDeclaration(
      ts,
      "export const declaration = defineService({ endpoints: [defineQuery({ name: `x` })] });\n",
      "x.ts",
    );
    assert.deepEqual(p.findings, []);
    assert.deepEqual(p.value, { endpoints: [{ kind: "query", name: "x" }] });
  });

  test("a wrapper outside `endpoints` is a non-literal", () => {
    const p = parseDeclaration(
      ts,
      "export const declaration = defineService({ name: defineQuery({}) });\n",
      "x.ts",
    );
    assert.equal(p.findings[0].rule, "G8");
  });
});

// ---- the surface -------------------------------------------------------------------------------

describe("surface", () => {
  const files = (r, id) => {
    const dir = join(r, "services", id);
    return readdirSync(dir)
      .filter((n) => n.endsWith(".ts"))
      .map((name) => ({ name, text: read(join(dir, name)) }));
  };
  const generated = (id) => {
    const r = goodRoot();
    const g = generate({ root: r, id, ts });
    writeFiles({ root: r, id, generated: g });
    return { r, s: surfaceOf(ts, files(r, id)) };
  };

  test("lists every Encore-visible literal of a generated service", () => {
    const { s } = generated("academy/widgets");
    assert.deepEqual(s.services, [
      {
        name: "widgets",
        middlewares: [
          "principalGuard",
          "readOnlyAuthExposed",
          "readOnlyAuthInternal",
          "readOnlyGuard",
          "impersonationGuard(supportRecorder)",
        ],
        options: {},
      },
    ]);
    assert.deepEqual(s.databases, [{ name: "widgets", migrations: "./migrations", options: {} }]);
    assert.equal(s.keyspaces.length, 1);
    assert.equal(s.keyspaces[0].options.keyPattern, "widgets/idem/:tenant/:op/:key");
    assert.deepEqual(s.keyspaces[0].options.defaultExpiry, { expr: "expireInHours(24)" });
    assert.deepEqual(s.topics.map((t) => t.name).sort(), ["widget-archived", "widget-changed"]);
    assert.deepEqual(s.subscriptions.map((x) => x.name).sort(), [
      "widgets-on-change",
      "widgets-tenant-erasure",
    ]);
    assert.deepEqual(
      s.crons.map((c) => c.name),
      ["widgets-sweep"],
    );
    assert.deepEqual(s.secrets, ["WidgetProviderKey"]);
    assert.deepEqual(
      s.endpoints.map((e) => e.export),
      ["createWidget", "listWidgets", "renameWidget", "sweepArchived", "widgetSummary"],
    );
    const create = s.endpoints.find((e) => e.export === "createWidget");
    assert.equal(create.request, "Idem & WidgetDraftWire");
    assert.equal(create.doc, "`POST /widgets` — add a widget.");
    assert.deepEqual(create.options, {
      auth: true,
      expose: true,
      method: "POST",
      path: "/widgets",
    });
  });

  test("the two forms of `migrations` are equal; a changed pattern, order or option is not", () => {
    const one = (text) => renderSurface(surfaceOf(ts, [{ name: "x.ts", text }]));
    const object = one(
      `export const db = new SQLDatabase("a", { migrations: { path: "./migrations" } });`,
    );
    const string = one(`export const db = new SQLDatabase("a", { migrations: "./migrations" });`);
    assert.equal(object, string);
    assert.notEqual(
      object,
      one(`export const db = new SQLDatabase("b", { migrations: "./migrations" });`),
    );
    const ks = (p) =>
      one(
        `const k = new StructKeyspace<A, B>(cluster, { keyPattern: "${p}", defaultExpiry: expireInHours(24) });`,
      );
    assert.notEqual(ks("a/idem/:tenant/:op/:key"), ks("a/idem/:op/:tenant/:key"));
    const mw = (l) => one(`export default new Service("a", { middlewares: [${l}] });`);
    assert.notEqual(mw("one, two"), mw("two, one"));
    const ep = (opts) => one(`export const f = api({ ${opts} }, async (req: A): Promise<B> => 1);`);
    assert.equal(ep(`expose: true, method: "GET"`), ep(`method: "GET", expose: true`));
    assert.notEqual(ep(`expose: true, method: "GET"`), ep(`expose: false, method: "GET"`));
  });

  test("layout of a type does not matter, its content does; tests and the declaration are ignored", () => {
    const one = (text) => renderSurface(surfaceOf(ts, [{ name: "x.ts", text }]));
    const a = one(
      `export const f = api({ method: "GET" }, async (req: { a: string; b?: number }): Promise<C> => 1);`,
    );
    const b = one(
      `export const f = api({ method: "GET" }, async (req: {\n  a: string;\n  b?: number;\n}): Promise<C> => 1);`,
    );
    assert.equal(a, b);
    assert.notEqual(
      a,
      one(
        `export const f = api({ method: "GET" }, async (req: { a: string; b?: string }): Promise<C> => 1);`,
      ),
    );
    const s = surfaceOf(ts, [
      { name: "x.test.ts", text: `new Topic("t", {});` },
      { name: "service.declaration.ts", text: `new Topic("t", {});` },
    ]);
    assert.deepEqual(s.topics, []);
  });

  test("the surface of a folder at a git revision equals the surface of the same folder on disk", () => {
    const r = tempRoot();
    cpSync(join(fixtures, "good/services"), join(r, "services"), { recursive: true });
    const g = (...a) => {
      const x = spawnSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a],
        { cwd: r, encoding: "utf8" },
      );
      assert.equal(x.status, 0, x.stderr);
      return x.stdout.trim();
    };
    g("init", "-q");
    const id = "academy/widgets";
    const gen = generate({ root: r, id, ts });
    writeFiles({ root: r, id, generated: gen });
    g("add", "-A");
    g("commit", "-q", "-m", "x");
    const rev = g("rev-parse", "HEAD");
    const onDisk = surface({ root: r, id, ts });
    assert.equal(surface({ root: r, id, ref: rev, ts }), onDisk);
    assert.equal(surface({ root: r, id, ref: rev, dir: `services/${id}`, ts }), onDisk);
    // a working-tree change shows up on disk and not at the revision
    const f = join(r, "services", id, "cache.ts");
    writeFileSync(f, read(f).replace("widgets/idem", "widgets/idem2"));
    assert.notEqual(surface({ root: r, id, ts }), onDisk);
    assert.equal(surface({ root: r, id, ref: rev, ts }), onDisk);
    assert.match(onDisk, /\nsha256 [0-9a-f]{64}\n$/);
  });
});

// ---- the command line ----------------------------------------------------------------------------

describe("command line", () => {
  const cli = (r, ...args) =>
    spawnSync(process.execPath, [join(here, "gen-service.mjs"), "--root", r, ...args], {
      encoding: "utf8",
    });

  test("write, check, hand edit, check; --out copies the folder; --all", () => {
    const r = goodRoot();
    let x = cli(r, "academy/widgets");
    assert.equal(x.status, 0, x.stderr);
    assert.match(x.stdout, /wrote 11 files/);
    x = cli(r, "academy/widgets", "--check");
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /11 files up to date/);
    const db = join(r, "services/academy/widgets/db.ts");
    writeFileSync(db, `${read(db)}// edited\n`);
    x = cli(r, "academy/widgets", "--check");
    assert.equal(x.status, 1);
    assert.match(x.stdout, /hand-edited/);
    x = cli(r, "--all", "--check");
    assert.equal(x.status, 1);
    x = cli(r, "--all");
    assert.equal(x.status, 0, x.stderr);
    x = cli(r, "--all", "--check");
    assert.equal(x.status, 0, x.stdout);

    const fresh = goodRoot();
    const out = join(fresh, "out");
    x = cli(fresh, "platform/gadgets", "--out", out);
    assert.equal(x.status, 0, x.stderr);
    assert.ok(existsSync(join(out, "gadgets.ts")), "the folder was copied first");
    assert.ok(existsSync(join(out, "api.ts")));
    assert.ok(
      !existsSync(join(fresh, "services/platform/gadgets/api.ts")),
      "the source folder is untouched",
    );
  });

  test("a refusal exits 1 and writes nothing", () => {
    const r = goodRoot();
    const decl = join(r, "services/academy/widgets/service.declaration.ts");
    writeFileSync(decl, read(decl).replace(`"principalGuard"`, `"fooGuard"`));
    const x = cli(r, "academy/widgets");
    assert.equal(x.status, 1);
    assert.match(x.stdout, /G3/);
    assert.ok(!existsSync(join(r, "services/academy/widgets/api.ts")));
  });

  test("--surface prints the JSON and its sha256", () => {
    const r = goodRoot();
    const x = cli(r, "academy/widgets", "--surface");
    assert.equal(x.status, 0, x.stderr);
    assert.match(x.stdout, /"endpoints"/);
    assert.match(x.stdout, /\nsha256 [0-9a-f]{64}\n$/);
  });

  test("no argument is a usage error", () => {
    assert.equal(cli(goodRoot()).status, 2);
  });
});
