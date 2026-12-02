// node --test packages/academorix/cli/__tests__/gen/gen-service.test.mjs
//
// The generator on two fixture services (their expected output is under
// fixtures/gen/gen-service/expected; UPDATE_FIXTURES=1 rewrites it), the three `--check`
// findings, one negative fixture per refusal G1 to G12 (the base declaration with one thing
// broken), and the surface proof. Everything runs in a temporary directory; nothing writes into
// the repository.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
  oxfmt,
  surface,
  writeFiles,
} from "../../src/core/scripts/gen/gen-service.script.mjs";
import {
  KEY_FIXES,
  convertService,
  keyFor,
} from "../../src/core/scripts/codemod/codemods/declaration-to-actions.script.mjs";
import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";
import {
  canonicalJson,
  declarationHash,
  hashModel,
  parseDeclaration,
} from "../../src/core/gen/functions/declaration.function.mjs";
import {
  camel,
  fromSpec,
  kebab,
  readEndpointFile,
  readService,
  readServiceFrom,
  toSpec,
} from "../../src/core/gen/functions/read-service.function.mjs";
import {
  layoutDir,
  lit as printLiteral,
  printEndpointFile,
  printServiceFile,
  proposeKey,
} from "../../src/core/gen/functions/write-format.function.mjs";
import { renderSurface, surfaceOf } from "../../src/core/gen/functions/surface.function.mjs";
import {
  mergeRegistry,
  registryKey,
  registryRows,
} from "../../src/core/gen/functions/registry-rows.function.mjs";
import { applyPreset } from "../../src/core/gen/functions/app.function.mjs";
import { places } from "../../src/core/gen/functions/layout.function.mjs";
import {
  checkTopics,
  parseTopics,
} from "../../src/core/scripts/event-catalogue/event-versions.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../../..");
const fixtures = join(here, "../fixtures/gen/gen-service");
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
/** Every .ts file below a folder, as `{ name (path inside the folder), text }`. */
const tsFiles = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".ts"))
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort()
    .map((name) => ({ name, text: read(join(dir, name)) }));
function goodRoot() {
  const r = tempRoot();
  cpSync(join(fixtures, "good/services"), join(r, "services"), { recursive: true });
  return r;
}

// ---- the fixtures: expected output, stability, check ------------------------------------------

const GOOD = [
  ["academy/widgets", 12],
  ["platform/gadgets", 7],
  ["platform/metas", 7],
  ["platform/rosters", 8],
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
        rmSync(dir, { recursive: true, force: true });
        for (const f of g.files) put(dir, f.path, f.text);
      }
      const onDisk = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name).slice(dir.length + 1));
      assert.deepEqual(onDisk.sort(), g.files.map((f) => f.path).sort());
      for (const f of g.files) assert.equal(f.text, read(join(dir, f.path)), f.path);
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
      writeFiles({ root: r, id, generated: g, adopt: true });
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

  test("the support recorder reports API-key requests to the key's request log (ACA-949)", () => {
    const g = generate({ root: goodRoot(), id: "academy/widgets", ts });
    const rec = g.files.find((f) => f.name === "support-recorder.ts").text;
    assert.match(rec, /\n  apiKey: \(r\) => support\.recordApiKeyRequest\(r\),\n\};\n$/);
    // The recorder passes the request summary only; it never names a key's value.
    assert.ok(!/secret|apiKeyValue|x-api-key/i.test(rec));
  });

  test("--all finds every declaration", () => {
    assert.deepEqual(findDeclarations(goodRoot()), [
      "academy/widgets",
      "platform/gadgets",
      "platform/metas",
      "platform/rosters",
    ]);
  });
});

describe("--check: three distinct findings", () => {
  const setup = () => {
    const r = goodRoot();
    const g = generate({ root: r, id: "academy/widgets", ts });
    writeFiles({ root: r, id: "academy/widgets", generated: g, adopt: true });
    return { r, g, dir: join(r, "services/academy/widgets") };
  };
  const rules = (r, g) =>
    checkFolder({ root: r, id: "academy/widgets", generated: g }).map(
      (f) => `${f.rule} ${f.path.split("/").pop()}`,
    );

  test("edited by hand: same hash, different text", () => {
    const { r, g, dir } = setup();
    const db = join(dir, "src/database/database.ts");
    writeFileSync(db, `${read(db)}// my change\n`);
    assert.deepEqual(rules(r, g), ["hand-edited database.ts"]);
  });

  test("edited by hand: a file with no header at all", () => {
    const { r, g, dir } = setup();
    writeFileSync(join(dir, "src/infra/cache.ts"), "export const idempotencyStore = null;\n");
    assert.deepEqual(rules(r, g), ["hand-edited cache.ts"]);
  });

  test("stale: the declaration changed after the files were written", () => {
    const { r, dir } = setup();
    const decl = join(dir, "src/service.declaration.ts");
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
    rmSync(join(dir, "src/database/orm.ts"));
    assert.deepEqual(rules(r, g), ["missing orm.ts"]);
  });

  test("orphan: a generated file the declaration no longer produces", () => {
    const { r, dir } = setup();
    const decl = join(dir, "src/service.declaration.ts");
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
/** Where the generator reads the entity classes from, and where it writes or reads a generated file of the layout. */
const ENTITIES = "src/database/entities/entities.ts";
/** The negative fixture's support files (entities, wire, hand-written code) in the layout of a service folder. */
function putSupport(r, dir) {
  for (const f of readdirSync(join(fixtures, "negative/support")))
    put(
      r,
      `${dir}/${f === "entities.ts" ? ENTITIES : `src/${f}`}`,
      read(join(fixtures, "negative/support", f)),
    );
}
const placeOf = (id, name) => {
  if (name === "entities.ts") return ENTITIES;
  const p = places(id);
  const by = {
    "erasure.ts": p.erasure,
    "cache.ts": p.cache,
    "db.ts": p.db,
    "orm.ts": p.orm,
    "api.ts": p.api,
    "audit-publish.ts": p.audit,
    "support-recorder.ts": p.supportRecorder,
  };
  return by[name] ?? `src/${name}`;
};
const swap = (text, from, to) => {
  assert.ok(text.includes(from), `fixture text not found: ${from}`);
  return text.replace(from, to);
};

/** The base declaration, mutated, in a folder with the support files; returns the findings. */
function refuse(mutate, { extra = {}, unsplit = false } = {}) {
  const r = tempRoot();
  const dir = "services/academy/neg";
  putSupport(r, dir);
  put(r, `${dir}/src/service.declaration.ts`, mutate(base));
  for (const [name, text] of Object.entries(extra))
    put(r, `${dir}/${placeOf("academy/neg", name)}`, text);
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
    assert.equal(g.files.length, 9);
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
      "support-recorder.function.ts exists",
    );
  });

  test("G4 an http key other than method, path, expose, auth, tags, sensitive; an exposed endpoint needs auth: true", () => {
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
          `path: "/neg/things", expose: true, auth: false },\n      permission: { key: "structure.view"`,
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
      "./src/nowhere does not exist",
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

// ---- the extensions the wallet and forms conversions need ---------------------------------------
//
// Each addition has a positive case (the text it writes) and the refusals around it. Anything the
// base declaration says outside these cases is untouched: the structure service still generates
// byte for byte (checked with `--check` in the pilot proof).

describe("extensions: doc null, member writes, op placeholders, named requests, scope hook, query prepare", () => {
  /** Generate the mutated base and answer the text of api.ts (the findings must be empty). */
  const apiOf = (mutate, opts) => {
    const g = refuse(mutate, opts);
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g.files.find((f) => f.name === "api.ts").text;
  };
  const slice = (api, name) => {
    const from = api.indexOf(`export const ${name} =`);
    assert.ok(from >= 0, `${name} not in api.ts`);
    const next = api.indexOf("\nexport const ", from + 1);
    return api.slice(from, next < 0 ? undefined : next);
  };
  const named = (type) => (t) =>
    swap(t, `"Idem & ThingDraftWire"`, `"${type}"`).replace(
      `names: ["ThingDraftWire", "ThingWire"]`,
      `names: ["${type}", "ThingWire"]`,
    );
  const op = (text) => (t) =>
    swap(t, `idempotency: { op: "createThing" }`, `idempotency: { op: ${JSON.stringify(text)} }`);

  test("doc: null writes the endpoint with no comment; an absent doc and a doc with */ are refused", () => {
    const api = apiOf((t) => swap(t, `doc: "List the things.",`, `doc: null,`));
    assert.match(api, /\n\nexport const listThings = api\(/);
    assert.ok(!/\/\*\*[^]*?\*\/\nexport const listThings/.test(api));
    assert.match(api, /\/\*\* Add a thing\. \*\/\nexport const createThing = api\(/);
    assertRefused("shape", (t) => swap(t, `      doc: "List the things.",\n`, ""), {}, "or null");
    assertRefused("shape", (t) => swap(t, `doc: "List the things."`, `doc: ""`), {}, "or null");
    assertRefused(
      "shape",
      (t) => swap(t, `doc: "Add a thing."`, `doc: "Add */ a thing."`),
      {},
      "no */",
    );
  });

  test('permission "member" on a write: no check before the replay, the rest of the order is kept', () => {
    const api = apiOf((t) =>
      swap(
        t,
        `      permission: { key: "structure.edit", scope: null },\n`,
        `      permission: "member",\n`,
      ),
    );
    const create = slice(api, "createThing");
    assert.ok(!create.includes("requirePermission"));
    assert.ok(create.indexOf("tenantCaller()") < create.indexOf("idempotent("));
    // the query keeps its check, so the import stays for it
    assert.match(slice(api, "listThings"), /requirePermission\(a, "structure.view", null\)/);
    // any other string is still refused
    assertRefused(
      "G1",
      (t) =>
        swap(t, `permission: { key: "structure.edit", scope: null },`, `permission: "anyone",`),
      {},
      'or "none"',
    );
  });

  test("idempotency.op: placeholders are written as a template literal, a plain op stays a string", () => {
    assert.match(apiOf(op("revoke:{req.name}")), /op: `revoke:\$\{req\.name\}`,/);
    assert.match(
      apiOf(op("make:{a.userID}:{a.tenantID}:{req.name}")),
      /op: `make:\$\{a\.userID\}:\$\{a\.tenantID\}:\$\{req\.name\}`,/,
    );
    assert.match(
      apiOf((t) => t),
      /op: "createThing",/,
    );
  });

  test("idempotency.op: any other brace, $, backtick or backslash is refused (it would be a wrong cache key)", () => {
    for (const bad of [
      "make:${req.name}",
      "make:{name}",
      "make:{a.token}",
      "make:{req.name",
      "make:}",
      "make:`x`",
      "make:\\x",
      "make:$name",
      "make:{req.a-b}",
    ])
      assertRefused("G1", op(bad), {}, "placeholders");
  });

  test("idempotency.op: {req.x} must be a field of the request, whichever way the request is written", () => {
    assertRefused("G1", op("make:{req.nope}"), {}, "not a field of the request");
    // Idem & a named interface: its fields count
    assert.match(apiOf(op("make:{req.name}")), /\$\{req\.name\}/);
    // a type literal
    const literal = (field) => (t) =>
      swap(
        op(`make:{req.${field}}`)(t),
        `"Idem & ThingDraftWire"`,
        `"Idem & { id: string }"`,
      ).replace(`names: ["ThingDraftWire", "ThingWire"]`, `names: ["ThingWire"]`);
    assert.match(apiOf(literal("id")), /\$\{req\.id\}/);
    assertRefused("G1", literal("name"), {}, "not a field of the request");
    // the key itself is a field through Idem
    assert.match(apiOf(op("make:{req.idempotencyKey}")), /\$\{req\.idempotencyKey\}/);
    // a request the generator cannot read is refused, not guessed
    assertRefused(
      "G1",
      (t) =>
        swap(
          op("make:{req.name}")(t),
          `"Idem & ThingDraftWire"`,
          `"Idem & Partial<ThingDraftWire>"`,
        ),
      {},
      "cannot be checked",
    );
  });

  test("named request: one imported interface that declares the Idempotency-Key header is accepted", () => {
    const api = apiOf(named("ThingKeyedWire"));
    assert.match(slice(api, "createThing"), /async \(req: ThingKeyedWire\): Promise<ThingWire>/);
    assert.match(api, /import type \{ ThingKeyedWire, ThingWire \} from "\.\.\/\.\.\/\.\.\/wire";/);
    // no Idem alias is written when nothing uses it
    assert.ok(!api.includes("type Idem"));
    assert.match(apiOf(named("ThingKeyedWire")), /export const listThings/);
  });

  test("named request: without the header, with it optional or mistyped, extended, not an interface, not exported", () => {
    assertRefused("G1", named("ThingDraftWire"), {}, "must declare idempotencyKey");
    assertRefused("G1", named("ThingStringKeyWire"), {}, "must declare idempotencyKey");
    assertRefused("G1", named("ThingMistypedKeyWire"), {}, "must declare idempotencyKey");
    assertRefused("G1", named("ThingChildWire"), {}, "extends another type");
    assertRefused("G1", named("ThingAliasWire"), {}, "must be an interface");
    assertRefused("G9", named("ThingHiddenWire"), {}, "does not export ThingHiddenWire");
    // a name that no file declares
    assertRefused("G1", named("Missing"), {}, "must be an interface");
    // the plain word is still not enough: the shape is the contract, not the name
    assertRefused(
      "G1",
      (t) => swap(t, `"Idem & ThingDraftWire"`, `"ThingDraftWire"`),
      {},
      "idempotencyKey",
    );
  });

  test("named request: tenantId, tenantID and scopePath are refused inside a named interface too (G6)", () => {
    assertRefused("G6", named("ThingTenantWire"), {}, "tenantId");
    // a query's named interface is read as well
    assertRefused(
      "G6",
      (t) =>
        swap(t, `      request: null,`, `      request: "ThingTenantWire",`).replace(
          `names: ["ThingWire"] }],\n      handler: { file: "./things", export: "listThingsHandler" }`,
          `names: ["ThingTenantWire", "ThingWire"] }],\n      handler: { file: "./things", export: "listThingsHandler" }`,
        ),
      {},
      "tenantId",
    );
  });

  test("named request: a query's interface may not carry the idempotency key; one that is not an interface is let through", () => {
    const query = (type) => (t) =>
      swap(t, `      request: null,`, `      request: "${type}",`).replace(
        `names: ["ThingWire"] }],\n      handler: { file: "./things", export: "listThingsHandler" }`,
        `names: ["${type}", "ThingWire"] }],\n      handler: { file: "./things", export: "listThingsHandler" }`,
      );
    assert.match(
      apiOf(query("ThingDraftWire")),
      /export const listThings = api\([^]*?async \(req: ThingDraftWire\)/,
    );
    assertRefused("G2", query("ThingKeyedWire"), {}, "no idempotency key");
    assert.match(apiOf(query("ThingAliasWire")), /req: ThingAliasWire/);
  });

  test("--unsplit: a named interface that still sits in an old file is found there", () => {
    const old = `import type { Header } from "encore.dev/api";\nexport interface ThingMovedWire {\n  name: string;\n  idempotencyKey: Header<"Idempotency-Key">;\n}\n`;
    const mutate = (t) =>
      swap(t, `"Idem & ThingDraftWire"`, `"ThingMovedWire"`).replace(
        `{ from: "./wire", names: ["ThingDraftWire", "ThingWire"] }`,
        `{ from: "./moved", names: ["ThingMovedWire"] }, { from: "./wire", names: ["ThingWire"] }`,
      );
    assertRefused(
      "G1",
      mutate,
      { extra: { "old.ts": old } },
      "must be an interface in ./src/moved",
    );
    assert.deepEqual(refuse(mutate, { extra: { "old.ts": old }, unsplit: true }).findings, []);
    // the old file must still declare the header
    assertRefused(
      "G1",
      mutate,
      { extra: { "old.ts": old.replace("idempotencyKey", "other") }, unsplit: true },
      "must declare idempotencyKey",
    );
  });

  const atRoot = `permission: { key: "structure.edit", scope: { from: { file: "./things", export: "thingRoot" } } },`;
  const scoped = (t) => swap(t, `permission: { key: "structure.edit", scope: null },`, atRoot);

  test("permission.scope: the helper runs first, its answer is the scope of the check, null stays null", () => {
    const api = apiOf(scoped);
    const create = slice(api, "createThing");
    const order = [
      "tenantCaller()",
      "const scope = thingRoot(a);",
      'requirePermission(a, "structure.edit", scope);',
      "idempotent(",
    ].map((x) => create.indexOf(x));
    assert.ok(
      order.every((n) => n >= 0),
      `missing step: ${order}`,
    );
    assert.deepEqual(
      order,
      [...order].sort((x, y) => x - y),
    );
    assert.match(api, /import \{[^}]*\bthingRoot\b[^}]*\} from "\.\.\/\.\.\/\.\.\/things";/);
    // the literal permission key stays in the call, for the catalogue
    assert.ok(create.includes('"structure.edit"'));
    // the other endpoint, scope null, is written as before
    assert.match(slice(api, "listThings"), /requirePermission\(a, "structure.view", null\)/);
    assert.ok(!slice(api, "listThings").includes("const scope"));
    // a query takes the hook too
    const q = apiOf((t) =>
      swap(
        t,
        `permission: { key: "structure.view", scope: null },`,
        `permission: { key: "structure.view", scope: { from: { file: "./things", export: "thingRoot" } } },`,
      ),
    );
    assert.match(
      slice(q, "listThings"),
      /const scope = thingRoot\(a\);\s+requirePermission\(a, "structure.view", scope\);/,
    );
  });

  test("permission.scope: refused shapes, a helper the catalogue would read as a guard, a name the wrapper uses, a missing export", () => {
    const withScope = (scope) => (t) =>
      swap(
        t,
        `permission: { key: "structure.edit", scope: null },`,
        `permission: { key: "structure.edit", scope: ${scope} },`,
      );
    assertRefused("shape", withScope(`{ from: { file: "./things" } }`), {}, "export must be");
    assertRefused(
      "shape",
      withScope(`{ from: { file: "./things", export: "thingRoot" }, extra: 1 }`),
      {},
      "permission.scope",
    );
    assertRefused("shape", withScope(`"root"`), {}, "permission.scope");
    assertRefused(
      "shape",
      withScope(`{ from: { file: "things", export: "thingRoot" } }`),
      {},
      "relative path",
    );
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `permission: { key: "structure.edit", scope: null },`,
          `permission: { key: "structure.edit" },`,
        ),
      {},
      "permission.scope",
    );
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `permission: { key: "structure.edit", scope: null },`,
          `permission: { key: "structure.edit", scope: null, also: 1 },`,
        ),
      {},
      'unknown key "also"',
    );
    for (const name of ["requireRoot", "assertRoot"])
      assertRefused(
        "shape",
        withScope(`{ from: { file: "./things", export: "${name}" } }`),
        {},
        "guards",
      );
    for (const name of ["a", "req", "scope", "prepared"])
      assertRefused(
        "shape",
        withScope(`{ from: { file: "./things", export: "${name}" } }`),
        {},
        "generated wrapper uses",
      );
    assertRefused(
      "G9",
      withScope(`{ from: { file: "./things", export: "nopeRoot" } }`),
      {},
      "does not export nopeRoot",
    );
    assert.deepEqual(
      refuse(withScope(`{ from: { file: "./things", export: "nopeRoot" } }`), { unsplit: true })
        .findings,
      [],
    );
  });

  const querySwap = (t) =>
    swap(
      t,
      `      request: null,`,
      `      prepare: { file: "./things", export: "prepareThingName" },\n      request: "{ name: string }",`,
    );

  test("query prepare: after the permission check, before the connection, its answer is the handler's third argument", () => {
    const api = apiOf(querySwap);
    const list = slice(api, "listThings");
    const order = [
      "tenantCaller()",
      "requirePermission(",
      "const prepared = prepareThingName(req);",
      "getOrm()",
      "withTenant(",
      "listThingsHandler({ a, em }, req, prepared)",
    ].map((x) => list.indexOf(x));
    assert.ok(
      order.every((n) => n >= 0),
      `missing step: ${order}`,
    );
    assert.deepEqual(
      order,
      [...order].sort((x, y) => x - y),
    );
    // a query without prepare is written as before
    assert.match(
      apiOf((t) => t),
      /listThingsHandler\(\{ a, em \}\)\)/,
    );
  });

  test("prepare: needs a request to read, an existing export, and no unknown key", () => {
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `      request: null,`,
          `      prepare: { file: "./things", export: "prepareThingName" },\n      request: null,`,
        ),
      {},
      "request is null",
    );
    assertRefused(
      "G9",
      (t) => querySwap(t).replace(`export: "prepareThingName"`, `export: "prepareNope"`),
      {},
      "prepareNope",
    );
    assertRefused(
      "shape",
      (t) =>
        querySwap(t).replace(
          `export: "prepareThingName" }`,
          `export: "prepareThingName", by: "x" }`,
        ),
      {},
      'unknown key "by"',
    );
    assert.deepEqual(
      refuse((t) => querySwap(t).replace(`export: "prepareThingName"`, `export: "prepareNope"`), {
        unsplit: true,
      }).findings,
      [],
    );
  });

  test("idempotency, audit and permission objects refuse a key the generator does not write", () => {
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `idempotency: { op: "createThing" },`,
          `idempotency: { op: "createThing", opBy: "name" },`,
        ),
      {},
      'unknown key "opBy"',
    );
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `audit: { action: "thing.created" },`,
          `audit: { action: "thing.created", extra: true },`,
        ),
      {},
      'unknown key "extra"',
    );
  });
});

// ---- the extensions the onboarding, verification, ocr and person-registry conversions need -------
//
// One block per addition: the text it writes, its place in the order of steps, and the refusals
// around it. Nothing here changes what the structure, wallet and forms declarations generate.

describe("extensions of the second wave: audit null, finish, gate, global access, anyGranted, prepare phase, optional or inline key, retry policy", () => {
  const apiOf = (mutate, opts) => {
    const g = refuse(mutate, opts);
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g.files.find((f) => f.name === "api.ts").text;
  };
  const slice = (api, name) => {
    const from = api.indexOf(`export const ${name} =`);
    assert.ok(from >= 0, `${name} not in api.ts`);
    const next = api.indexOf("\nexport const ", from + 1);
    return api.slice(from, next < 0 ? undefined : next);
  };
  const inOrder = (text, steps) => {
    const at = steps.map((x) => text.indexOf(x));
    assert.ok(
      at.every((n) => n >= 0),
      `missing step: ${steps.filter((_, i) => at[i] < 0).join(" | ")}`,
    );
    assert.deepEqual(
      at,
      [...at].sort((x, y) => x - y),
      `steps out of order: ${steps.join(" | ")}`,
    );
  };
  const auditNull = (t) =>
    swap(t, `      audit: { action: "thing.created" },\n`, `      audit: null,\n`);
  const withKey = (type) => (t) =>
    swap(t, `"Idem & ThingDraftWire"`, type).replace(
      `names: ["ThingDraftWire", "ThingWire"]`,
      `names: ["ThingWire"]`,
    );

  // ---- audit: null -------------------------------------------------------------------------

  test("audit null: no audit step, the handler's answer is returned, the recorder is still imported for the writes that audit", () => {
    const api = apiOf(auditNull);
    const create = slice(api, "createThing");
    assert.ok(!create.includes("done"));
    assert.ok(!create.includes("recordAudit"));
    assert.ok(!create.includes(".audit"));
    inOrder(create, [
      "tenantCaller()",
      "requirePermission(",
      "idempotent(",
      "getOrm()",
      "return withTenant(orm, a, (em) => createThingHandler({ a, em }, req));",
    ]);
    // the only write records nothing, so the recorder is not imported
    assert.ok(!api.includes("audit-publish"));
    assert.ok(!api.includes("recordAudit"));
  });

  test("audit null: audit.recorders is then optional; a service that still declares it still gets audit-publish.ts", () => {
    const noRecorders = (t) => swap(auditNull(t), `  audit: { recorders: ["recordAudit"] },\n`, "");
    const g = refuse(noRecorders);
    assert.deepEqual(g.findings, []);
    assert.ok(!g.files.some((f) => f.name === "audit-publish.ts"));
    // with the recorders declared (a hand-written endpoint may still audit), the file is written
    assert.ok(refuse(auditNull).files.some((f) => f.name === "audit-publish.ts"));
    // a write that DOES audit still needs the recorder
    assertRefused(
      "shape",
      (t) => swap(t, `  audit: { recorders: ["recordAudit"] },\n`, ""),
      {},
      "needs audit.recorders",
    );
  });

  test("audit null: written out, never defaulted; anything else than null or { action } is refused", () => {
    assertRefused(
      "G1",
      (t) => swap(t, `      audit: { action: "thing.created" },\n`, ""),
      {},
      "audit: null",
    );
    for (const bad of [`"thing.created"`, `{}`, `false`, `{ action: "" }`])
      assertRefused(
        "G1",
        (t) => swap(t, `audit: { action: "thing.created" },`, `audit: ${bad},`),
        {},
        "audit action",
      );
  });

  test("audit null on one write, an audit on another: only the second imports and calls the recorder", () => {
    const api = apiOf((t) =>
      swap(
        auditNull(t),
        `  endpoints: [`,
        `  endpoints: [
    {
      kind: "action",
      name: "renameThing",
      doc: null,
      http: { method: "PUT", path: "/neg/things/:id", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "renameThing:{req.id}" },
      audit: { action: "thing.renamed" },
      request: "Idem & { id: string }",
      response: "ThingWire",
      typeImports: [{ from: "./wire", names: ["ThingWire"] }],
      handler: { file: "./things", export: "createThingHandler" },
    },`,
      ),
    );
    assert.match(api, /import \{ recordAudit \} from "\.\.\/functions\/audit-publish\.function";/);
    assert.match(slice(api, "renameThing"), /action: "thing\.renamed"/);
    assert.ok(!slice(api, "createThing").includes("recordAudit"));
  });

  // ---- finish ------------------------------------------------------------------------------

  const finish = (t) =>
    swap(
      t,
      `      request: "Idem & ThingDraftWire",`,
      `      finish: { file: "./things", export: "finishThing" },\n      request: "Idem & ThingDraftWire",`,
    );

  test("finish: after the transaction and the audit step, inside the replay, its answer is the response", () => {
    const create = slice(apiOf(finish), "createThing");
    inOrder(create, [
      "idempotent(",
      "getOrm()",
      "withTenant(",
      "createThingHandler(",
      "recordAudit(",
      "return finishThing(done.out);",
    ]);
    // the import follows
    assert.match(
      apiOf(finish),
      /import \{[^}]*\bfinishThing\b[^}]*\} from "\.\.\/\.\.\/\.\.\/things";/,
    );
  });

  test("finish with audit null: the handler's answer goes straight to finish", () => {
    const create = slice(
      apiOf((t) => finish(auditNull(t))),
      "createThing",
    );
    inOrder(create, [
      "idempotent(",
      "withTenant(",
      "createThingHandler(",
      "return finishThing(out);",
    ]);
    assert.ok(!create.includes("done"));
    assert.ok(!create.includes("recordAudit"));
  });

  test("finish: an existing export, no unknown key", () => {
    assertRefused(
      "G9",
      (t) => finish(t).replace(`export: "finishThing"`, `export: "finishNope"`),
      {},
      "does not export finishNope",
    );
    assertRefused(
      "shape",
      (t) => finish(t).replace(`export: "finishThing" }`, `export: "finishThing", by: "x" }`),
      {},
      'unknown key "by"',
    );
    assert.deepEqual(
      refuse((t) => finish(t).replace(`export: "finishThing"`, `export: "finishNope"`), {
        unsplit: true,
      }).findings,
      [],
    );
  });

  // ---- gate --------------------------------------------------------------------------------

  const gate = (t) =>
    swap(
      t,
      `  idempotency: { keyspace`,
      `  gate: { file: "./things", export: "thingGate" },\n  idempotency: { keyspace`,
    );

  test("gate: the first statement of every wrapper, before the session is read, queries and writes", () => {
    const api = apiOf(gate);
    inOrder(slice(api, "listThings"), [
      "guard(",
      "thingGate();",
      "tenantCaller()",
      "requirePermission(",
    ]);
    inOrder(slice(api, "createThing"), [
      "guard(",
      "thingGate();",
      "tenantCaller()",
      "requirePermission(",
      "idempotent(",
    ]);
    assert.match(api, /import \{[^}]*\bthingGate\b[^}]*\} from "\.\.\/\.\.\/\.\.\/things";/);
    // without a gate the wrappers start at the session, as before
    assert.ok(!apiOf((t) => t).includes("thingGate"));
  });

  test("gate: an existing export (also unsplit), not a guard name, not a wrapper local, and some endpoint to call it", () => {
    assertRefused(
      "G9",
      (t) => gate(t).replace(`export: "thingGate"`, `export: "gateNope"`),
      {},
      "gate: ./src/things does not export gateNope",
    );
    assertRefused(
      "G9",
      (t) => gate(t).replace(`export: "thingGate"`, `export: "gateNope"`),
      { unsplit: true },
      "gateNope",
    );
    assertRefused("shape", (t) => gate(t).replace(`"thingGate"`, `"requireOpen"`), {}, "guards");
    assertRefused("shape", (t) => gate(t).replace(`"thingGate"`, `"assertOpen"`), {}, "guards");
    assertRefused("shape", (t) => gate(t).replace(`"thingGate"`, `"scope"`), {}, "wrapper uses");
    assertRefused(
      "shape",
      (t) => gate(t).replace(`file: "./things", export: "thingGate"`, `file: "./things"`),
      {},
      "export must be",
    );
    assertRefused(
      "shape",
      (t) =>
        gate(t).replace(
          `file: "./things", export: "thingGate"`,
          `file: "./things", export: "thingGate", by: 1`,
        ),
      {},
      'unknown key "by"',
    );
  });

  // ---- database.access: "global" -----------------------------------------------------------

  const global = (t) =>
    swap(
      t,
      `    entities: ["ThingRow"],\n`,
      `    entities: ["ThingRow"],\n    access: "global",\n`,
    );

  test('database.access "global": withGlobal(orm, ...) for queries and writes, never withTenant, no tenant argument', () => {
    const api = apiOf(global);
    assert.match(api, /import \{ withGlobal \} from "@academorix\/db";/);
    assert.ok(!api.includes("withTenant"));
    assert.match(
      slice(api, "listThings"),
      /return withGlobal\(orm, \(em\) => listThingsHandler\(\{ a, em \}\)\);/,
    );
    assert.match(
      slice(api, "createThing"),
      /await withGlobal\(orm, \(em\) =>\s+createThingHandler\(\{ a, em \}, req\)/,
    );
    // absent: withTenant, as before
    const plain = apiOf((t) => t);
    assert.match(plain, /import \{ withTenant \} from "@academorix\/db";/);
    assert.ok(!plain.includes("withGlobal"));
  });

  test('database.access: only "global" or absent', () => {
    for (const bad of [`"tenant"`, `"none"`, `true`])
      assertRefused(
        "shape",
        (t) =>
          swap(
            t,
            `    entities: ["ThingRow"],\n`,
            `    entities: ["ThingRow"],\n    access: ${bad},\n`,
          ),
        {},
        'database.access is "global" or absent',
      );
  });

  // ---- permission.scope: "anyGranted" ------------------------------------------------------

  const any = (t) =>
    swap(
      t,
      `permission: { key: "structure.edit", scope: null },`,
      `permission: { key: "structure.edit", scope: "anyGranted" },`,
    );

  test("anyGranted: the permission on any granted path, the service's own code, `can` and `coded` imported", () => {
    const api = apiOf(any);
    const create = slice(api, "createThing");
    assert.match(
      create,
      /if \(!a\.grantedPaths\.some\(\(p\) => can\(a, "structure\.edit", p\)\)\)\s+throw coded\.permissionDenied\(\s+"neg_missing_permission_structure_edit",\s+"missing permission structure\.edit",\s+\);/,
    );
    assert.ok(!create.includes("requirePermission"));
    inOrder(create, ["tenantCaller()", "grantedPaths.some(", "idempotent("]);
    assert.match(api, /import \{ can, requirePermission, tenantCaller \} from "#lib\/authz";/);
    assert.match(api, /import \{ coded, guard \} from "#lib\/errors";/);
    // the other endpoint keeps requirePermission, the literal key stays in the call for the catalogue
    assert.match(slice(api, "listThings"), /requirePermission\(a, "structure.view", null\)/);
    // a query takes it too; when no endpoint uses requirePermission, it is not imported
    const both = apiOf((t) =>
      swap(
        any(t),
        `permission: { key: "structure.view", scope: null },`,
        `permission: { key: "structure.view", scope: "anyGranted" },`,
      ),
    );
    assert.match(slice(both, "listThings"), /can\(a, "structure\.view", p\)/);
    assert.ok(!both.includes("requirePermission"));
    assert.match(both, /import \{ can, tenantCaller \} from/);
  });

  test("anyGranted: the code is <service>_missing_permission_<key>, dashes and dots as underscores", () => {
    const api = apiOf((t) => swap(any(t), `  name: "neg",`, `  name: "neg-reg",`));
    assert.match(api, /"neg_reg_missing_permission_structure_edit"/);
  });

  test("anyGranted: needs a permission key; another word is refused", () => {
    assertRefused(
      "G1",
      (t) =>
        swap(t, `permission: { key: "structure.edit", scope: null },`, `permission: "anyGranted",`),
      {},
      'or "none"',
    );
    assertRefused(
      "G1",
      (t) =>
        swap(
          t,
          `permission: { key: "structure.edit", scope: null },`,
          `permission: { scope: "anyGranted" },`,
        ),
      {},
      "permission.key",
    );
    assertRefused(
      "shape",
      (t) =>
        swap(
          t,
          `permission: { key: "structure.edit", scope: null },`,
          `permission: { key: "structure.edit", scope: "anywhere" },`,
        ),
      {},
      "permission.scope",
    );
  });

  // ---- prepare.phase ----------------------------------------------------------------------

  const early = (t) =>
    swap(
      any(t),
      `      request: "Idem & ThingDraftWire",`,
      `      prepare: { file: "./things", export: "prepareThingDraft", phase: "beforePermission" },\n      request: "Idem & ThingDraftWire",`,
    );

  test("prepare.phase beforePermission: the input check runs after the session and before the permission, then the replay", () => {
    const create = slice(apiOf(early), "createThing");
    inOrder(create, [
      "tenantCaller()",
      "const prepared = prepareThingDraft(req);",
      "grantedPaths.some(",
      "idempotent(",
      "createThingHandler({ a, em }, req, prepared)",
    ]);
    // the same with a plain permission and with a scope hook: the check still comes first
    const plain = slice(
      apiOf((t) =>
        swap(
          t,
          `      request: "Idem & ThingDraftWire",`,
          `      prepare: { file: "./things", export: "prepareThingDraft", phase: "beforePermission" },\n      request: "Idem & ThingDraftWire",`,
        ),
      ),
      "createThing",
    );
    inOrder(plain, ["tenantCaller()", "const prepared =", 'requirePermission(a, "structure.edit"']);
  });

  test("prepare without a phase stays after the permission; any other phase is refused", () => {
    const create = slice(
      apiOf((t) =>
        swap(
          t,
          `      request: "Idem & ThingDraftWire",`,
          `      prepare: { file: "./things", export: "prepareThingDraft" },\n      request: "Idem & ThingDraftWire",`,
        ),
      ),
      "createThing",
    );
    inOrder(create, ["tenantCaller()", "requirePermission(", "const prepared =", "idempotent("]);
    for (const bad of [`"afterPermission"`, `"first"`, `true`])
      assertRefused(
        "shape",
        (t) => early(t).replace(`phase: "beforePermission"`, `phase: ${bad}`),
        {},
        'prepare.phase is "beforePermission" or absent',
      );
    // a query takes the phase too
    const q = slice(
      apiOf((t) =>
        swap(
          t,
          `      request: null,`,
          `      prepare: { file: "./things", export: "prepareThingName", phase: "beforePermission" },\n      request: "{ name: string }",`,
        ),
      ),
      "listThings",
    );
    inOrder(q, ["tenantCaller()", "const prepared =", "requirePermission(", "getOrm()"]);
  });

  // ---- an optional or inline idempotency key -----------------------------------------------

  test("request key: a named interface may declare idempotencyKey as optional; the client and the catalogue keep the word", () => {
    const named = (t) =>
      swap(t, `"Idem & ThingDraftWire"`, `"ThingOptionalKeyWire"`).replace(
        `names: ["ThingDraftWire", "ThingWire"]`,
        `names: ["ThingOptionalKeyWire", "ThingWire"]`,
      );
    const api = apiOf(named);
    assert.match(
      slice(api, "createThing"),
      /async \(req: ThingOptionalKeyWire\): Promise<ThingWire>/,
    );
    assert.match(slice(api, "createThing"), /key: req\.idempotencyKey,/);
    // the mistyped one is still refused
    assertRefused(
      "G1",
      (t) =>
        swap(t, `"Idem & ThingDraftWire"`, `"ThingMistypedKeyWire"`).replace(
          `names: ["ThingDraftWire", "ThingWire"]`,
          `names: ["ThingMistypedKeyWire", "ThingWire"]`,
        ),
      {},
      "must declare idempotencyKey",
    );
  });

  test("request key: a type literal that declares it, optional or not, at its top level", () => {
    for (const lit of [
      `{ id: string; idempotencyKey: Header<"Idempotency-Key"> }`,
      `{ id: string; idempotencyKey?: Header<"Idempotency-Key"> }`,
      `{ id: string } & { idempotencyKey?: Header<"Idempotency-Key"> }`,
      `({ idempotencyKey: Header<"Idempotency-Key">; id: string })`,
    ]) {
      const api = apiOf(withKey(`"${lit.replace(/"/g, '\\"')}"`));
      assert.match(api, /import \{ api, type Header \} from "encore\.dev\/api";/, lit);
      assert.ok(!api.includes("type Idem"), lit);
    }
    // the op's {req.<field>} is still checked against it
    const op = (field) => (t) =>
      swap(
        withKey(`"{ id: string; idempotencyKey?: Header<\\"Idempotency-Key\\"> }"`)(t),
        `idempotency: { op: "createThing" }`,
        `idempotency: { op: "make:{req.${field}}" }`,
      );
    assert.match(apiOf(op("id")), /\$\{req\.id\}/);
    assertRefused("G1", op("name"), {}, "not a field of the request");
    assert.match(apiOf(op("idempotencyKey")), /\$\{req\.idempotencyKey\}/);
  });

  test("request key: a literal without the key, with it mistyped, or only nested is refused", () => {
    for (const lit of [
      `{ id: string }`,
      `{ id: string; idempotencyKey: string }`,
      `{ id: string; idempotencyKey?: Header<\\"X-Other\\"> }`,
      `{ id: string; inner: { idempotencyKey: Header<\\"Idempotency-Key\\"> } }`,
      `{ id: string; idempotencyKey: Header<\\"Idempotency-Key\\"> } | { id: number }`,
      `Partial<{ idempotencyKey: Header<\\"Idempotency-Key\\"> }>`,
    ])
      assertRefused("G1", withKey(`"${lit}"`), {}, "type literal that declares it");
    // one declaration right and one wrong is still a wrong key
    assertRefused(
      "G1",
      withKey(`"{ idempotencyKey: Header<\\"Idempotency-Key\\"> } & { idempotencyKey: string }"`),
      {},
      "type literal that declares it",
    );
    // a query still carries no key
    assertRefused(
      "G2",
      (t) =>
        swap(
          t,
          `      request: null,`,
          `      request: "{ idempotencyKey?: Header<\\"Idempotency-Key\\"> }",`,
        ),
      {},
      "no idempotency key",
    );
  });

  // ---- retryPolicy -------------------------------------------------------------------------

  test("retryPolicy: written after the other options of the subscription; checked", () => {
    const g = generate({ root: goodRoot(), id: "platform/rosters", ts });
    const subs = g.files.find((f) => f.name === "subscriptions.ts").text;
    assert.match(
      subs,
      /handler: onRosterNoted,\n {2}ackDeadline: "10m",\n {2}retryPolicy: \{ maxRetries: 0 \},\n\}\);/,
    );
    const edit = (rp) => {
      const r = goodRoot();
      const f = join(r, "services/platform/rosters/src/service.declaration.ts");
      writeFileSync(f, read(f).replace(`retryPolicy: { maxRetries: 0 }`, `retryPolicy: ${rp}`));
      return generate({ root: r, id: "platform/rosters", ts });
    };
    assert.match(
      edit("{ maxRetries: 3 }").files.find((x) => x.name === "subscriptions.ts").text,
      /retryPolicy: \{ maxRetries: 3 \}/,
    );
    for (const bad of [
      "{ maxRetries: -1 }",
      "{ maxRetries: 1.5 }",
      `{ maxRetries: "2" }`,
      "{}",
      "{ maxRetries: 1, minBackoff: 2 }",
      "3",
      "null",
    ]) {
      const x = edit(bad);
      assert.deepEqual(x.files, [], bad);
      assert.ok(
        x.findings.some((f) => f.rule === "shape" && f.message.includes("retryPolicy")),
        `${bad}: ${x.findings.map((f) => f.message).join(" | ")}`,
      );
    }
  });

  test("retryPolicy is a surface fact: the generated subscription carries it", () => {
    const r = goodRoot();
    const g = generate({ root: r, id: "platform/rosters", ts });
    writeFiles({ root: r, id: "platform/rosters", generated: g, adopt: true });
    const dir = join(r, "services/platform/rosters");
    const s = surfaceOf(ts, tsFiles(dir));
    const sub = s.subscriptions.find((x) => x.name === "rosters-on-noted");
    assert.deepEqual(sub.options.retryPolicy, { maxRetries: 0 });
    assert.equal(sub.options.ackDeadline, "10m");
  });

  // ---- the order of the third wave's shapes, on the fixture -------------------------------

  test("rosters: every wrapper of the fixture writes gate, session, input check, permission, replay, transaction, audit, finish in that order", () => {
    const api = generate({ root: goodRoot(), id: "platform/rosters", ts }).files.find(
      (f) => f.name === "api.ts",
    ).text;
    inOrder(slice(api, "rosterLinks"), [
      "rosterGate();",
      "tenantCaller()",
      "grantedPaths.some(",
      "getOrm()",
      "withGlobal(",
    ]);
    inOrder(slice(api, "registerRoster"), [
      "rosterGate();",
      "tenantCaller()",
      "prepareRegisterRoster(req)",
      "grantedPaths.some(",
      "idempotent(",
      "getOrm()",
      "withGlobal(",
      "registerRosterHandler(",
      "recordAudit(",
      "return done.out",
    ]);
    inOrder(slice(api, "noteRoster"), [
      "rosterGate();",
      "tenantCaller()",
      "prepareNoteRoster(req)",
      "idempotent(",
      "withGlobal(",
      "noteRosterHandler(",
      "return finishNoteRoster(out)",
    ]);
    assert.ok(!slice(api, "noteRoster").includes("grantedPaths"));
    assert.ok(!slice(api, "touchRoster").includes("recordAudit"));
  });
});

// ---- the declaration reader -------------------------------------------------------------------

// ---- the third wave: webhooks, wearables, attendance, documents and front-desk -------------------
//
// One test per addition: the text it writes, its place in the order of steps, and the refusals
// around it. Nothing here changes what the services converted before generate (--all --check).

describe("extensions of the third wave: tags, edge proof, erasure name, backoff, finish on a read, db false, permission.or, prepare caller, before, afterCommit", () => {
  const apiOf = (mutate, opts) => {
    const g = refuse(mutate, opts);
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g.files.find((f) => f.name === "api.ts").text;
  };
  const fileOf = (name, mutate, opts) => {
    const g = refuse(mutate, opts);
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g.files.find((f) => f.name === name).text;
  };
  const slice = (api, name) => {
    const from = api.indexOf(`export const ${name} =`);
    assert.ok(from >= 0, `${name} not in api.ts`);
    const next = api.indexOf("\nexport const ", from + 1);
    return api.slice(from, next < 0 ? undefined : next);
  };
  const inOrder = (text, steps) => {
    const at = steps.map((x) => text.indexOf(x));
    assert.ok(
      at.every((n) => n >= 0),
      `missing step: ${steps.filter((_, i) => at[i] < 0).join(" | ")}`,
    );
    assert.deepEqual(
      at,
      [...at].sort((x, y) => x - y),
      `steps out of order: ${steps.join(" | ")}`,
    );
  };
  const refusedShape = (mutate, includes, rule = "shape", opts = {}) =>
    assertRefused(rule, mutate, opts, includes);

  /** The list endpoint, with a request and a prepare (a query that has something to finish). */
  const listWith = (extra) => (t) =>
    swap(t, `      request: null,`, `${extra}      request: "{ name: string }",`);
  const FIN = `      finish: { file: "./things", export: "finishThing" },\n`;
  const FIN_FOR = (flags) =>
    `      finish: { file: "./things", export: "finishThingFor", ${flags} },\n`;
  const createAnd = (extra) => (t) =>
    swap(
      t,
      `      request: "Idem & ThingDraftWire",`,
      `${extra}      request: "Idem & ThingDraftWire",`,
    );

  // ---- finish on a read --------------------------------------------------------------------

  test("finish on a read: the transaction closes first, finish runs after it and outside it, no replay", () => {
    const list = slice(
      apiOf((t) => swap(t, `      request: null,`, `${FIN}      request: null,`)),
      "listThings",
    );
    inOrder(list, [
      "tenantCaller()",
      "requirePermission(",
      "const orm = await getOrm();",
      "const out = await withTenant(orm, a, (em) => listThingsHandler({ a, em }));",
      "return finishThing(out);",
    ]);
    assert.ok(!list.includes("idempotent"));
    assert.match(
      apiOf((t) => swap(t, `      request: null,`, `${FIN}      request: null,`)),
      /import \{[^}]*\bfinishThing\b[^}]*\} from "\.\.\/\.\.\/\.\.\/things";/,
    );
  });

  test("finish on a read: prepare first, then the connection, the transaction, finish with the caller and the request", () => {
    const list = slice(
      apiOf(
        listWith(
          `      prepare: { file: "./things", export: "prepareThingName" },\n${FIN_FOR("caller: true, request: true")}`,
        ),
      ),
      "listThings",
    );
    inOrder(list, [
      "requirePermission(",
      "const prepared = prepareThingName(req);",
      "getOrm()",
      "const out = await withTenant(orm, a, (em) => listThingsHandler({ a, em }, req, prepared));",
      "return finishThingFor(out, a, req);",
    ]);
    // each flag alone
    assert.match(
      slice(apiOf(listWith(FIN_FOR("caller: true"))), "listThings"),
      /return finishThingFor\(out, a\);/,
    );
    assert.match(
      slice(apiOf(listWith(FIN_FOR("request: true"))), "listThings"),
      /return finishThingFor\(out, req\);/,
    );
  });

  test("finish on a write: caller and request are added after the answer, with or without an audit line", () => {
    const withAudit = slice(apiOf(createAnd(FIN_FOR("caller: true"))), "createThing");
    inOrder(withAudit, ["recordAudit(", "return finishThingFor(done.out, a);"]);
    const both = slice(apiOf(createAnd(FIN_FOR("caller: true, request: true"))), "createThing");
    assert.match(both, /return finishThingFor\(done\.out, a, req\);/);
    const noAudit = slice(
      apiOf((t) =>
        createAnd(FIN_FOR("caller: true"))(
          swap(t, `      audit: { action: "thing.created" },\n`, `      audit: null,\n`),
        ),
      ),
      "createThing",
    );
    inOrder(noAudit, ["withTenant(", "return finishThingFor(out, a);"]);
  });

  test("finish: a flag is true or absent, request needs a request, an existing export, no unknown key", () => {
    refusedShape(
      (t) => swap(t, `      request: null,`, `${FIN_FOR("caller: false")}      request: null,`),
      "finish.caller is true or absent",
    );
    refusedShape(
      (t) => swap(t, `      request: null,`, `${FIN_FOR("request: true")}      request: null,`),
      "finish.request needs a request",
    );
    refusedShape(
      (t) =>
        swap(t, `      request: null,`, `${FIN}      request: null,`).replace(
          `export: "finishThing" }`,
          `export: "finishThing", by: "x" }`,
        ),
      'unknown key "by"',
    );
    assertRefused(
      "G9",
      (t) =>
        swap(t, `      request: null,`, `${FIN}      request: null,`).replace(
          `export: "finishThing"`,
          `export: "finishNope"`,
        ),
      {},
      "does not export finishNope",
    );
  });

  // ---- db: false ---------------------------------------------------------------------------

  const NO_DB = `      db: false,\n`;
  test("db false on a read: no connection and no transaction, the handler gets the caller only", () => {
    const list = slice(
      apiOf((t) => swap(t, `      request: null,`, `${NO_DB}      request: null,`)),
      "listThings",
    );
    inOrder(list, ["tenantCaller()", "requirePermission(", "return listThingsHandler({ a });"]);
    assert.ok(!list.includes("getOrm") && !list.includes("withTenant"));
    // the write beside it still opens its transaction
    assert.match(
      slice(
        apiOf((t) => swap(t, `      request: null,`, `${NO_DB}      request: null,`)),
        "createThing",
      ),
      /getOrm\(\)/,
    );
    // with a request and a prepare their order is kept
    const withReq = slice(
      apiOf(listWith(`${NO_DB}      prepare: { file: "./things", export: "prepareThingName" },\n`)),
      "listThings",
    );
    inOrder(withReq, [
      "requirePermission(",
      "const prepared = prepareThingName(req);",
      "return listThingsHandler({ a }, req, prepared);",
    ]);
  });

  test("db false: when no endpoint uses the database, api.ts imports neither getOrm nor withTenant", () => {
    const only = (t) =>
      swap(t, `      request: null,`, `${NO_DB}      request: null,`).replace(
        /\n {4}\{\n {6}kind: "action"[\s\S]*?\n {4}\},\n {2}\],/,
        "\n  ],",
      );
    const api = apiOf(only);
    assert.ok(!api.includes("getOrm") && !api.includes("withTenant") && !api.includes("./orm"));
    assert.match(api, /return listThingsHandler\(\{ a \}\);/);
  });

  test("db false: only false, on a read not with finish, on a write only with audit null", () => {
    refusedShape(
      (t) => swap(t, `      request: null,`, `      db: true,\n      request: null,`),
      "db is false, or absent",
    );
    refusedShape(createAnd(`      db: false,\n`), "audit must be null");
    refusedShape(
      (t) => swap(t, `      request: null,`, `${NO_DB}${FIN}      request: null,`),
      "no transaction to finish after",
    );
  });

  // a write that queues a job through another service and touches no row of its own
  const NO_DB_WRITE = (t) =>
    swap(t, `      audit: { action: "thing.created" },`, `      audit: null,\n      db: false,`);
  test("db false on a write: the replay opens no connection, the handler gets the caller only, nothing is audited", () => {
    const api = apiOf(NO_DB_WRITE);
    const create = slice(api, "createThing");
    inOrder(create, [
      "tenantCaller()",
      "requirePermission(",
      "idempotent(",
      "return createThingHandler({ a }, req);",
    ]);
    assert.ok(!create.includes("getOrm") && !create.includes("withTenant"));
    assert.ok(!create.includes("recordAudit"));
    // the read beside it still opens its transaction, and the write needs no recorder import
    assert.match(slice(api, "listThings"), /getOrm\(\)/);
    assert.ok(!api.includes("./audit-publish"));
    // with `before` the call comes first inside the replay, still no connection
    const withBefore = slice(
      apiOf((t) =>
        NO_DB_WRITE(
          swap(
            t,
            `      request: "Idem & ThingDraftWire",`,
            `      before: { file: "./things", export: "beforeThing" },\n      request: "Idem & ThingDraftWire",`,
          ),
        ),
      ),
      "createThing",
    );
    inOrder(withBefore, [
      "idempotent(",
      "const early = await beforeThing(a, req);",
      "return createThingHandler({ a }, req, early);",
    ]);
    assert.ok(!withBefore.includes("getOrm"));
    // with `finish` the handler's answer goes through it, still inside the replay
    inOrder(
      slice(
        apiOf((t) =>
          NO_DB_WRITE(
            swap(
              t,
              `      request: "Idem & ThingDraftWire",`,
              `${FIN}      request: "Idem & ThingDraftWire",`,
            ),
          ),
        ),
        "createThing",
      ),
      [
        "idempotent(",
        "const out = await createThingHandler({ a }, req);",
        "return finishThing(out);",
      ],
    );
  });

  test("db false on a write: afterCommit has no commit to follow and is refused", () => {
    refusedShape(
      (t) =>
        NO_DB_WRITE(
          swap(
            t,
            `      request: "Idem & ThingDraftWire",`,
            `      afterCommit: { file: "./things", export: "afterThingCommit" },\n      request: "Idem & ThingDraftWire",`,
          ),
        ),
      "no commit to run afterCommit after",
    );
  });

  // ---- postReason: a read that is a POST ---------------------------------------------------

  const POST_READ = (reason) => (t) =>
    swap(
      t,
      `      http: { method: "GET", path: "/neg/things", expose: true, auth: true },`,
      `      http: { method: "POST", path: "/neg/things/search", expose: true, auth: true },\n${reason}`,
    );
  test("postReason: a read that is a POST is written like any read: no replay, no key, no audit", () => {
    const list = slice(
      apiOf(POST_READ(`      postReason: "the filter is a body, and nothing changes",\n`)),
      "listThings",
    );
    assert.match(list, /method: "POST", path: "\/neg\/things\/search"/);
    inOrder(list, [
      "tenantCaller()",
      "requirePermission(",
      "const orm = await getOrm();",
      "return withTenant(orm, a, (em) => listThingsHandler({ a, em }));",
    ]);
    assert.ok(!list.includes("idempotent") && !list.includes("recordAudit"));
  });

  test("postReason: only a sentence, only on a POST, and a POST read without one is still refused", () => {
    refusedShape(POST_READ(`      postReason: "",\n`), "postReason is a non-empty sentence");
    refusedShape(POST_READ(``), "a query cannot be a POST", "G2");
    refusedShape(
      (t) =>
        swap(t, `      request: null,`, `      postReason: "no body here",\n      request: null,`),
      "postReason is for a read that is a POST",
      "G2",
    );
    refusedShape(
      (t) =>
        swap(
          t,
          `      http: { method: "GET", path: "/neg/things", expose: true, auth: true },`,
          `      http: { method: "PUT", path: "/neg/things/search", expose: true, auth: true },\n      postReason: "a PUT is a write",`,
        ),
      "postReason is for a read that is a POST",
      "G2",
    );
  });

  // ---- permission.or -----------------------------------------------------------------------

  const OR = (keys) => (t) =>
    swap(
      t,
      `permission: { key: "structure.view", scope: null },`,
      `permission: { key: "structure.view", scope: null, or: ${keys} },`,
    );
  test("permission.or: either key is enough, the refusal names the first key with the service's own code", () => {
    const api = apiOf(OR(`["structure.edit"]`));
    const list = slice(api, "listThings");
    assert.match(
      list,
      /if \(!can\(a, "structure\.view", null\) && !can\(a, "structure\.edit", null\)\)\s+throw coded\.permissionDenied\(\s+"neg_missing_permission_structure_view",\s+"missing permission structure\.view",\s+\);/,
    );
    assert.ok(!list.includes("requirePermission"));
    inOrder(list, ["tenantCaller()", "can(a,", "getOrm()"]);
    assert.match(api, /import \{ can, requirePermission, tenantCaller \} from/);
    assert.match(api, /import \{ coded, guard \} from/);
    // three keys
    assert.match(
      slice(apiOf(OR(`["structure.edit", "structure.manage"]`)), "listThings"),
      /!can\(a, "structure\.view", null\) &&\s+!can\(a, "structure\.edit", null\) &&\s+!can\(a, "structure\.manage", null\)/,
    );
  });

  test("permission.or: a non-empty list of other keys, once each, with scope null, on a read", () => {
    for (const bad of [`[]`, `"structure.edit"`, `["structure.view"]`, `["a.b", "a.b"]`, `[7]`])
      refusedShape(OR(bad), "permission.or is a non-empty list");
    refusedShape(
      (t) =>
        swap(
          t,
          `permission: { key: "structure.view", scope: null },`,
          `permission: { key: "structure.view", scope: "anyGranted", or: ["structure.edit"] },`,
        ),
      "permission.or goes with scope: null",
    );
    refusedShape(
      (t) =>
        swap(
          t,
          `permission: { key: "structure.edit", scope: null },`,
          `permission: { key: "structure.edit", scope: null, or: ["structure.view"] },`,
        ),
      "permission.or is for a read",
    );
  });

  // ---- prepare.caller and prepare.async ----------------------------------------------------

  test("prepare.caller + async: awaited with the caller first, after the permission, before the connection", () => {
    const list = slice(
      apiOf(
        listWith(
          `      prepare: { file: "./things", export: "prepareThingForCaller", caller: true, async: true },\n`,
        ),
      ),
      "listThings",
    );
    inOrder(list, [
      "requirePermission(",
      "const prepared = await prepareThingForCaller(a, req);",
      "getOrm()",
      "listThingsHandler({ a, em }, req, prepared)",
    ]);
  });

  test("prepare.caller: a read with no request may have one; sync is written without await; beforePermission still goes first", () => {
    const none = slice(
      apiOf((t) =>
        swap(
          t,
          `      request: null,`,
          `      prepare: { file: "./things", export: "prepareThingForCaller", caller: true, async: true },\n      request: null,`,
        ),
      ),
      "listThings",
    );
    inOrder(none, [
      "requirePermission(",
      "const prepared = await prepareThingForCaller(a);",
      "listThingsHandler({ a, em }, prepared)",
    ]);
    const sync = slice(
      apiOf(
        listWith(
          `      prepare: { file: "./things", export: "prepareThingForCaller", caller: true },\n`,
        ),
      ),
      "listThings",
    );
    assert.match(sync, /const prepared = prepareThingForCaller\(a, req\);/);
    assert.ok(!sync.includes("await prepareThingForCaller"));
    const first = slice(
      apiOf(
        createAnd(
          `      prepare: { file: "./things", export: "prepareThingForCaller", caller: true, async: true, phase: "beforePermission" },\n`,
        ),
      ),
      "createThing",
    );
    inOrder(first, [
      "tenantCaller()",
      "const prepared = await prepareThingForCaller(a, req);",
      "requirePermission(",
      "idempotent(",
    ]);
  });

  test("prepare.caller: true or absent; without it a request of null is still refused", () => {
    refusedShape(
      listWith(`      prepare: { file: "./things", export: "prepareThingName", caller: "yes" },\n`),
      "prepare.caller is true or absent",
    );
    refusedShape(
      listWith(`      prepare: { file: "./things", export: "prepareThingName", async: 1 },\n`),
      "prepare.async is true or absent",
    );
    refusedShape(
      (t) =>
        swap(
          t,
          `      request: null,`,
          `      prepare: { file: "./things", export: "prepareThingName", async: true },\n      request: null,`,
        ),
      "request is null",
    );
  });

  // ---- before and afterCommit --------------------------------------------------------------

  const BEFORE = `      before: { file: "./things", export: "beforeThing" },\n`;
  const AFTER = `      afterCommit: { file: "./things", export: "afterThingCommit" },\n`;

  test("before: inside the replay, first, ahead of the connection; its answer is the handler's last argument", () => {
    const create = slice(apiOf(createAnd(BEFORE)), "createThing");
    inOrder(create, [
      "requirePermission(",
      "idempotent(",
      "const early = await beforeThing(a, req);",
      "const orm = await getOrm();",
      "createThingHandler({ a, em }, req, early)",
      "recordAudit(",
    ]);
    const withPrepare = slice(
      apiOf(
        createAnd(`      prepare: { file: "./things", export: "prepareThingDraft" },\n${BEFORE}`),
      ),
      "createThing",
    );
    assert.match(withPrepare, /createThingHandler\(\{ a, em \}, req, prepared, early\)/);
    inOrder(withPrepare, ["const prepared =", "idempotent(", "const early = await beforeThing("]);
  });

  test("before: a write only, an existing export (also unsplit), not a name the wrapper uses", () => {
    refusedShape(
      (t) => swap(t, `      request: null,`, `${BEFORE}      request: null,`),
      'unknown key "before"',
    );
    assertRefused(
      "G9",
      createAnd(BEFORE.replace("beforeThing", "beforeNope")),
      {},
      "does not export beforeNope",
    );
    assert.deepEqual(
      refuse(createAnd(BEFORE.replace("beforeThing", "beforeNope")), { unsplit: true }).findings,
      [],
    );
    refusedShape(
      createAnd(BEFORE.replace("beforeThing", "early")),
      "a name the generated wrapper uses",
    );
    refusedShape(
      createAnd(`      before: { file: "./things", export: "beforeThing", by: 1 },\n`),
      'unknown key "by"',
    );
  });

  test("afterCommit: after the transaction and BEFORE the audit line, inside the replay", () => {
    const create = slice(apiOf(createAnd(AFTER)), "createThing");
    inOrder(create, [
      "idempotent(",
      "getOrm()",
      "const done = await withTenant(",
      "await afterThingCommit(a, req, done.out);",
      "if (done.audit)",
      "recordAudit(",
      "return done.out;",
    ]);
    // all the hooks of a write at once: the whole order
    const all = slice(
      apiOf(
        createAnd(
          `      prepare: { file: "./things", export: "prepareThingDraft" },\n${BEFORE}${AFTER}${FIN}`,
        ),
      ),
      "createThing",
    );
    inOrder(all, [
      "tenantCaller()",
      "requirePermission(",
      "const prepared = prepareThingDraft(req);",
      "idempotent(",
      "const early = await beforeThing(a, req);",
      "const orm = await getOrm();",
      "createThingHandler({ a, em }, req, prepared, early)",
      "await afterThingCommit(a, req, done.out);",
      "await recordAudit(",
      "return finishThing(done.out);",
    ]);
  });

  test("afterCommit: a write that audits only, an existing export (also unsplit), not a name the wrapper uses", () => {
    refusedShape(
      (t) => swap(t, `      request: null,`, `${AFTER}      request: null,`),
      'unknown key "afterCommit"',
    );
    refusedShape(
      (t) =>
        createAnd(AFTER)(
          swap(t, `      audit: { action: "thing.created" },\n`, `      audit: null,\n`),
        ),
      "afterCommit sits between the commit and the audit line",
    );
    assertRefused(
      "G9",
      createAnd(AFTER.replace("afterThingCommit", "afterNope")),
      {},
      "does not export afterNope",
    );
    assert.deepEqual(
      refuse(createAnd(AFTER.replace("afterThingCommit", "afterNope")), { unsplit: true }).findings,
      [],
    );
    refusedShape(
      createAnd(AFTER.replace("afterThingCommit", "done")),
      "a name the generated wrapper uses",
    );
  });

  // ---- http.tags ---------------------------------------------------------------------------

  const TAGS = (tags) => (t) =>
    swap(
      t,
      `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
      `path: "/neg/things", expose: true, auth: true, tags: ${tags} },\n      permission: { key: "structure.view"`,
    );
  test("http.tags: written after the path in the declared order, only the known words", () => {
    const api = apiOf(TAGS(`["safety-read"]`));
    // every exposed endpoint is sensitive (ACA-2952 trace leak lane 1): `sensitive: true` after tags
    assert.match(
      api.replace(/\s+/g, " "),
      /\{ expose: true, auth: true, method: "GET", path: "\/neg\/things", tags: \["safety-read"\], sensitive: true,? \}/,
    );
    // the formatter may break a long options object over lines: compare without the white space
    assert.match(
      apiOf(TAGS(`["financial", "safety-always"]`)).replace(/\s+/g, " "),
      /path: "\/neg\/things", tags: \["financial", "safety-always"\], sensitive: true,? \}/,
    );
    // the other endpoint is written as before
    assert.match(
      slice(api, "createThing").replace(/\s+/g, " "),
      /\{ expose: true, auth: true, method: "POST", path: "\/neg\/things", sensitive: true,? \}/,
    );
    for (const bad of [`[]`, `["x"]`, `["safety-read", "safety-read"]`, `"safety-read"`, `[7]`])
      assertRefused("G4", TAGS(bad), {}, "http.tags");
  });

  test("http.tags: a tag is a fact of the surface, so the generated options carry it", () => {
    const r = tempRoot();
    const dir = "services/academy/neg";
    putSupport(r, dir);
    put(r, `${dir}/src/service.declaration.ts`, TAGS(`["safety-always"]`)(base));
    const g = generate({ root: r, id: "academy/neg", ts, unsplit: true });
    assert.deepEqual(g.findings, []);
    const s = surfaceOf(
      ts,
      g.files.filter((f) => f.name === "api.ts"),
    );
    const list = s.endpoints.find((x) => x.export === "listThings");
    assert.deepEqual(list.options.tags, ["safety-always"]);
  });

  // ---- edgeProof ---------------------------------------------------------------------------

  // the service declares the secret by hand, in src/infra/secrets.ts with its other secrets (G25 refuses a service without it)
  const EDGE = (t) =>
    swap(t, `  idempotency: { keyspace`, `  edgeProof: true,\n  idempotency: { keyspace`);
  const SECRETS = `import { secret } from "encore.dev/config";\n\nexport const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");\n`;
  const withSecrets = { extra: { "infra/secrets.ts": SECRETS } };

  test("edgeProof: the file registers the proof with the secret of src/infra/secrets.ts, never a value", () => {
    const text = fileOf("encore.service.ts", EDGE, withSecrets);
    assert.match(text, /import \{ edgeWorkerSharedSecret \} from "\.\/src\/infra\/secrets";/);
    assert.match(text, /import \{ registerEdgeProof \} from "#lib\/rate-limit";/);
    assert.match(text, /import \{ readAppSecret \} from "#lib\/secrets";/);
    assert.match(
      text,
      /registerEdgeProof\(\(\) => readAppSecret\(edgeWorkerSharedSecret\)\);\n\n\/\*\*\n \* neg/,
    );
    // the generated file declares no secret: it names the one of src/infra/secrets.ts
    assert.equal([...text.matchAll(/\bsecret\(/g)].length, 0);
    // without it the file has none of this
    const plain = fileOf("encore.service.ts", (t) => t);
    assert.ok(!/secret|registerEdgeProof|readAppSecret/.test(plain));
  });

  test("edgeProof: without the secret in src/infra/secrets.ts the service is refused (G25)", () => {
    assertRefused("G25", EDGE, {}, "does not export `edgeWorkerSharedSecret");
    // a secret of another name, or one that is not `secret("EdgeWorkerSharedSecret")`, is not the one
    for (const wrong of [
      `export const edgeWorkerSharedSecret = secret("Other");\n`,
      `export const other = secret("EdgeWorkerSharedSecret");\n`,
      `const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");\n`,
    ])
      assertRefused(
        "G25",
        EDGE,
        { extra: { "infra/secrets.ts": `import { secret } from "encore.dev/config";\n${wrong}` } },
        "edgeWorkerSharedSecret",
      );
    assert.deepEqual(refuse(EDGE, withSecrets).findings, []);
  });

  test("edgeProof: shares the rate-limit import with retryAfterHeader; true or absent only", () => {
    const text = fileOf(
      "encore.service.ts",
      (t) =>
        swap(
          EDGE(t),
          `middlewares: ["principalGuard",`,
          `middlewares: ["principalGuard", "retryAfterHeader",`,
        ),
      withSecrets,
    );
    assert.match(text, /import \{ registerEdgeProof, retryAfterHeader \} from "#lib\/rate-limit";/);
    for (const bad of [`false`, `"yes"`, `1`, `{}`])
      refusedShape(
        (t) =>
          swap(t, `  idempotency: { keyspace`, `  edgeProof: ${bad},\n  idempotency: { keyspace`),
        "edgeProof is true or absent",
      );
  });

  // ---- erasure.name ------------------------------------------------------------------------

  test("erasure.name: the word reported to tenancy and the subscription's prefix; the service name otherwise", () => {
    const named = fileOf("erasure.ts", (t) =>
      swap(
        t,
        'erasure: { mode: "standard", summary: `neg\'s part of tenant erasure.` }',
        'erasure: { mode: "standard", name: "ne-g", summary: `neg\'s part of tenant erasure.` }',
      ),
    );
    assert.match(
      named,
      /handleTenantErasure\(\(m\) => tenantErasureHandled\.publish\(m\), "ne-g",/,
    );
    assert.match(named, /new Subscription\(tenantErasureRequested, "ne-g-tenant-erasure"/);
    const plain = fileOf("erasure.ts", (t) => t);
    assert.match(plain, /"neg", await getOrm\(\)/);
    assert.match(plain, /"neg-tenant-erasure"/);
  });

  test("erasure: an unknown key is refused (it used to be ignored); name goes with standard and is a lower-case word", () => {
    refusedShape(
      (t) =>
        swap(t, `erasure: { mode: "standard",`, `erasure: { mode: "standard", retained: ["x"],`),
      "erasure.retained cannot be declared",
    );
    refusedShape(
      (t) =>
        t.replace(/erasure: \{ mode: "standard".*\},\n/, `erasure: { mode: "hand", extra: 1 },\n`),
      "erasure.extra cannot be declared",
    );
    refusedShape(
      (t) =>
        t.replace(/erasure: \{ mode: "standard".*\},\n/, `erasure: { mode: "hand", name: "x" },\n`),
      "erasure.name is a lower-case word",
    );
    for (const bad of [`"Front"`, `""`, `"a b"`, `7`])
      refusedShape(
        (t) =>
          swap(t, `erasure: { mode: "standard",`, `erasure: { mode: "standard", name: ${bad},`),
        "erasure.name is a lower-case word",
      );
  });

  // ---- retryPolicy backoff -----------------------------------------------------------------

  test("retryPolicy: the backoffs are written first, in order, then the count; each optional, durations only", () => {
    const edit = (rp) => {
      const r = goodRoot();
      const f = join(r, "services/platform/rosters/src/service.declaration.ts");
      writeFileSync(f, read(f).replace(`retryPolicy: { maxRetries: 0 }`, `retryPolicy: ${rp}`));
      return generate({ root: r, id: "platform/rosters", ts });
    };
    const subs = (g) => g.files.find((x) => x.name === "subscriptions.ts").text;
    assert.match(
      subs(edit(`{ minBackoff: "30s", maxBackoff: "10m", maxRetries: 20 }`)),
      /retryPolicy: \{ minBackoff: "30s", maxBackoff: "10m", maxRetries: 20 \},/,
    );
    // key order in the declaration does not matter
    assert.match(
      subs(edit(`{ maxRetries: 5, maxBackoff: "1h", minBackoff: "500ms" }`)),
      /retryPolicy: \{ minBackoff: "500ms", maxBackoff: "1h", maxRetries: 5 \},/,
    );
    assert.match(
      subs(edit(`{ maxBackoff: "5m", maxRetries: 1 }`)),
      /retryPolicy: \{ maxBackoff: "5m", maxRetries: 1 \},/,
    );
    for (const bad of [
      `{ minBackoff: "30", maxRetries: 1 }`,
      `{ minBackoff: "0s", maxRetries: 1 }`,
      `{ maxBackoff: "1d", maxRetries: 1 }`,
      `{ maxBackoff: 30, maxRetries: 1 }`,
      `{ maxBackoff: "10 m", maxRetries: 1 }`,
      `{ minBackoff: "30s" }`,
      `{ maxBackoff: "10m", backoff: "x", maxRetries: 1 }`,
    ]) {
      const x = edit(bad);
      assert.deepEqual(x.files, [], bad);
      assert.ok(
        x.findings.some((f) => f.rule === "shape" && f.message.includes("retryPolicy")),
        `${bad}: ${x.findings.map((f) => f.message).join(" | ")}`,
      );
    }
  });

  test("retryPolicy: the backoffs are a surface fact", () => {
    const r = goodRoot();
    const f = join(r, "services/platform/rosters/src/service.declaration.ts");
    writeFileSync(
      f,
      read(f).replace(
        `retryPolicy: { maxRetries: 0 }`,
        `retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 20 }`,
      ),
    );
    const g = generate({ root: r, id: "platform/rosters", ts });
    writeFiles({ root: r, id: "platform/rosters", generated: g, adopt: true });
    const dir = join(r, "services/platform/rosters");
    const s = surfaceOf(ts, tsFiles(dir));
    const sub = s.subscriptions.find((x) => x.name === "rosters-on-noted");
    assert.deepEqual(sub.options.retryPolicy, {
      minBackoff: "30s",
      maxBackoff: "10m",
      maxRetries: 20,
    });
  });
});

describe("meta: app gate, input check and live notices written into the wrapper only when it asks", () => {
  const INPUTS = `export const thingInput = { parse: (req: unknown) => req };\nexport const otherInput = { parse: (req: unknown) => req };\n`;
  const withInputs = { "inputs.ts": INPUTS };
  const META_INPUT = `input: { file: "./inputs", export: "thingInput" }`;
  const apiOf = (mutate, opts = {}) => {
    const g = refuse(mutate, { extra: withInputs, ...opts });
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g;
  };
  const apiText = (mutate, opts) => apiOf(mutate, opts).files.find((f) => f.name === "api.ts").text;
  const slice = (api, name) => {
    const from = api.indexOf(`export const ${name} =`);
    assert.ok(from >= 0, `${name} not in api.ts`);
    const next = api.indexOf("\nexport const ", from + 1);
    return api.slice(from, next < 0 ? undefined : next);
  };
  const inOrder = (text, steps) => {
    const at = steps.map((x) => text.indexOf(x));
    assert.ok(
      at.every((n) => n >= 0),
      `missing step: ${steps.filter((_, i) => at[i] < 0).join(" | ")}`,
    );
    assert.deepEqual(
      at,
      [...at].sort((x, y) => x - y),
      `steps out of order: ${steps.join(" | ")}`,
    );
  };
  /** `meta` on the write (createThing) or on the read (listThings). */
  const onWrite = (meta) => (t) =>
    swap(
      t,
      `      request: "Idem & ThingDraftWire",`,
      `      meta: ${meta},\n      request: "Idem & ThingDraftWire",`,
    );
  const onRead = (meta) => (t) =>
    swap(t, `      request: null,`, `      meta: ${meta},\n      request: null,`);
  const onReadWithRequest = (meta) => (t) =>
    swap(t, `      request: null,`, `      meta: ${meta},\n      request: "{ name: string }",`);
  const PLAIN = apiText((t) => t);
  const IMPORT_CLIENTS = /from "~encore\/clients"/;

  test("none: no meta, or a meta that writes nothing, gives the same files and the same hash", () => {
    const plain = apiOf((t) => t);
    for (const meta of [
      `{ risk: "L2" }`,
      `{ risk: "L2", app: null, live: false, resource: "thing" }`,
      `{ risk: "L1", actors: ["user", "agent"], invalidates: ["thing"], sensitive: true, tool: { name: "add_thing", default: false } }`,
    ]) {
      const g = apiOf(onWrite(meta));
      assert.deepEqual(g.files, plain.files, meta);
      assert.equal(g.hash, plain.hash, meta);
    }
    assert.ok(!PLAIN.includes("assertApp") && !PLAIN.includes("validateInput"));
    assert.ok(!PLAIN.includes("announce") && !IMPORT_CLIENTS.test(PLAIN));
  });

  test("none: a read with only catalogue fields is unchanged too", () => {
    const plain = apiOf((t) => t);
    const g = apiOf(onRead(`{ risk: "L0", actors: ["user"], app: null, sensitive: false }`));
    assert.deepEqual(g.files, plain.files);
    assert.equal(g.hash, plain.hash);
  });

  test("app only: the gate after the permission check, with the service's own tenancy client", () => {
    const api = apiText(onWrite(`{ risk: "L2", app: "payroll" }`));
    const create = slice(api, "createThing");
    inOrder(create, [
      "tenantCaller()",
      "requirePermission(a,",
      `await assertApp("payroll", () => tenancy.academyPlan());`,
      "idempotent(",
      "recordAudit(",
    ]);
    assert.ok(!create.includes("validateInput") && !create.includes("announce"));
    assert.match(api, /import \{ tenancy \} from "~encore\/clients";/);
    assert.match(api, /import \{ assertApp \} from "#lib\/app-gate";/);
    assert.ok(!api.includes("validate-input") && !api.includes("realtime/changes"));
    // the other endpoint of the service is untouched
    assert.ok(!slice(api, "listThings").includes("assertApp"));
  });

  test("module only: the module gate first after the session, before the permission and the replay", () => {
    const g = apiOf(onWrite(`{ risk: "L2", module: "goals" }`));
    const api = g.files.find((f) => f.name === "api.ts").text;
    const create = slice(api, "createThing");
    inOrder(create, [
      "const a = tenantCaller();",
      `await gate.requireModule("goals", a.tenantID);`,
      "requirePermission(a,",
      "idempotent(",
      "recordAudit(",
    ]);
    assert.match(api, /import \{ gate \} from "\.\.\/functions\/gate\.function";/);
    assert.ok(!create.includes("assertApp") && !create.includes("validateInput"));
    // the other endpoint of the service is untouched, and the declaration hash moves
    assert.ok(!slice(api, "listThings").includes("requireModule"));
    assert.notEqual(g.hash, apiOf((x) => x).hash);
  });

  test("module on a read: the gate before the transaction", () => {
    const api = apiText(onRead(`{ risk: "L0", module: "studio" }`));
    inOrder(slice(api, "listThings"), [
      "const a = tenantCaller();",
      `await gate.requireModule("studio", a.tenantID);`,
      "withTenant(",
    ]);
    assert.ok(!slice(api, "createThing").includes("requireModule"));
  });

  /** A service gate of its own (`gate`, called before the session is read) named `name`. */
  const serviceGate = (name) => (t) =>
    swap(
      t,
      `  idempotency: { keyspace`,
      `  gate: { file: "./things", export: "${name}" },\n  idempotency: { keyspace`,
    );

  test("module with a service gate: the service gate, the session, the module gate, then the rest", () => {
    const api = apiText((t) =>
      onWrite(`{ risk: "L2", module: "globalIds" }`)(serviceGate("thingGate")(t)),
    );
    inOrder(slice(api, "createThing"), [
      "thingGate();",
      "const a = tenantCaller();",
      `await gate.requireModule("globalIds", a.tenantID);`,
      "requirePermission(a,",
      "idempotent(",
      "recordAudit(",
    ]);
    assert.match(api, /import \{ gate \} from "\.\.\/functions\/gate\.function";/);
    assert.match(api, /import \{[^}]*\bthingGate\b[^}]*\} from "\.\.\/\.\.\/\.\.\/things";/);
  });

  test("input only: validateInput after the permission check, before prepare and the replay", () => {
    const api = apiText((t) =>
      onWrite(`{ risk: "L2", ${META_INPUT} }`)(
        swap(
          t,
          `      request: "Idem & ThingDraftWire",`,
          `      prepare: { file: "./things", export: "prepareThingName" },\n      request: "Idem & ThingDraftWire",`,
        ),
      ),
    );
    const create = slice(api, "createThing");
    inOrder(create, [
      "requirePermission(a,",
      "validateInput(thingInput, req);",
      "const prepared = prepareThingName(req);",
      "idempotent(",
    ]);
    assert.match(api, /import \{ validateInput \} from "#lib\/kit\/validate-input";/);
    assert.match(api, /import \{ thingInput \} from "\.\.\/\.\.\/\.\.\/inputs";/);
    assert.ok(!api.includes("assertApp") && !IMPORT_CLIENTS.test(api) && !api.includes("announce"));
  });

  test("input and app on a write whose prepare runs before the permission: both still follow the permission", () => {
    const api = apiText((t) =>
      onWrite(`{ risk: "L2", app: "payroll", ${META_INPUT} }`)(
        swap(
          t,
          `      request: "Idem & ThingDraftWire",`,
          `      prepare: { file: "./things", export: "prepareThingName", phase: "beforePermission" },\n      request: "Idem & ThingDraftWire",`,
        ),
      ),
    );
    inOrder(slice(api, "createThing"), [
      "const prepared = prepareThingName(req);",
      "requirePermission(a,",
      "assertApp(",
      "validateInput(thingInput, req);",
      "idempotent(",
    ]);
  });

  test("a permission by member, by anyGranted or by `or` still comes first, and the gate follows it", () => {
    const anyGranted = apiText(onWrite(`{ risk: "L2", app: "payroll" }`));
    assert.ok(anyGranted.includes("assertApp"));
    const memberApi = apiText((t) =>
      onWrite(`{ risk: "L2", app: "payroll", ${META_INPUT} }`)(
        swap(
          t,
          `      permission: { key: "structure.edit", scope: null },\n`,
          `      permission: "member",\n`,
        ),
      ),
    );
    const create = slice(memberApi, "createThing");
    assert.ok(!create.includes("requirePermission"));
    inOrder(create, ["tenantCaller()", "assertApp(", "validateInput(", "idempotent("]);
    const any = apiText((t) =>
      onWrite(`{ risk: "L2", app: "payroll" }`)(
        swap(
          t,
          `      permission: { key: "structure.edit", scope: null },\n`,
          `      permission: { key: "structure.edit", scope: "anyGranted" },\n`,
        ),
      ),
    );
    inOrder(slice(any, "createThing"), ["a.grantedPaths.some(", "assertApp(", "idempotent("]);
  });

  test("live only: one notice per ActionResult.live entry, after the audit line, before finish", () => {
    const api = apiText((t) =>
      onWrite(`{ risk: "L1", resource: "thing", live: true }`)(
        swap(
          t,
          `      request: "Idem & ThingDraftWire",`,
          `      afterCommit: { file: "./things", export: "afterThingCommit" },\n      finish: { file: "./things", export: "finishThing" },\n      request: "Idem & ThingDraftWire",`,
        ),
      ),
    );
    const create = slice(api, "createThing");
    inOrder(create, [
      "idempotent(",
      "getOrm()",
      "withTenant(",
      "await afterThingCommit(a, req, done.out);",
      "recordAudit(",
      "for (const c of done.live ?? [])",
      "await announce(",
      "recordChanged.publish(recordChange(a.tenantID, c.scopePath,",
      `"thing", c.id, c.op`,
      "return finishThing(done.out);",
    ]);
    assert.match(api, /import \{ announce, recordChange \} from "#lib\/realtime\/changes";/);
    assert.match(
      api,
      /import \{ recordChanged \} from "(?:\.\.\/){6}platform\/live\/src\/infra\/topics";/,
    );
    assert.ok(!api.includes("assertApp") && !api.includes("validateInput"));
    assert.ok(!IMPORT_CLIENTS.test(api));
    assert.ok(!slice(api, "listThings").includes("announce"));
  });

  test("live: the notice sits inside the replay, so a retried write announces the stored answer's changes only once", () => {
    const create = slice(
      apiText(onWrite(`{ risk: "L1", resource: "thing", live: true }`)),
      "createThing",
    );
    const replay = create.indexOf("async () => {");
    assert.ok(replay > 0 && create.indexOf("announce(") > replay);
  });

  test("all three: the order is permission, app, input, prepare, replay, audit, live", () => {
    const api = apiText((t) =>
      onWrite(`{ risk: "L3", app: "payroll", ${META_INPUT}, resource: "thing", live: true }`)(
        swap(
          t,
          `      request: "Idem & ThingDraftWire",`,
          `      prepare: { file: "./things", export: "prepareThingName" },\n      request: "Idem & ThingDraftWire",`,
        ),
      ),
    );
    inOrder(slice(api, "createThing"), [
      "guard(",
      "tenantCaller()",
      "requirePermission(a,",
      `await assertApp("payroll", () => tenancy.academyPlan());`,
      "validateInput(thingInput, req);",
      "const prepared = prepareThingName(req);",
      "idempotent(",
      "getOrm()",
      "withTenant(",
      "recordAudit(",
      "for (const c of done.live ?? [])",
      "return done.out;",
    ]);
  });

  test("a read: app and input are written; live is not (it is refused, and resource alone writes nothing)", () => {
    const api = apiText(
      onReadWithRequest(`{ risk: "L0", app: "payroll", ${META_INPUT}, resource: "thing" }`),
    );
    const list = slice(api, "listThings");
    inOrder(list, [
      "requirePermission(",
      `await assertApp("payroll", () => tenancy.academyPlan());`,
      "validateInput(thingInput, req);",
      "getOrm()",
    ]);
    assert.ok(!list.includes("announce") && !api.includes("realtime/changes"));
  });

  test("a read with db: false gets the app gate before the handler", () => {
    const list = slice(
      apiText((t) =>
        onRead(`{ risk: "L0", app: "payroll" }`)(
          swap(t, `      request: null,`, `      db: false,\n      request: null,`),
        ),
      ),
      "listThings",
    );
    inOrder(list, ["requirePermission(", "assertApp(", "return listThingsHandler({ a })"]);
  });

  test("the hash follows meta exactly when meta changes the generated text", () => {
    const hash = (meta) => apiOf(onWrite(meta)).hash;
    const plain = apiOf((t) => t).hash;
    const app = hash(`{ risk: "L2", app: "payroll" }`);
    const live = hash(`{ risk: "L2", resource: "thing", live: true }`);
    const input = hash(`{ risk: "L2", ${META_INPUT} }`);
    const all = new Set([plain, app, live, input]);
    assert.equal(all.size, 4, "each block is a different hash");
    // a field the wrapper does not read does not move it
    assert.equal(hash(`{ risk: "L4", app: "payroll", sensitive: true }`), app);
    // the app, the input and the resource are written, so they move it
    assert.notEqual(hash(`{ risk: "L2", app: "white_label" }`), app);
    assert.notEqual(hash(`{ risk: "L2", resource: "other", live: true }`), live);
    assert.notEqual(
      hash(`{ risk: "L2", input: { file: "./inputs", export: "otherInput" } }`),
      input,
    );
  });

  test("the surface of a service without meta is unchanged, and the folder's own text is the only difference with meta", () => {
    const folder = (mutate) => {
      const r = tempRoot();
      const dir = "services/academy/neg";
      putSupport(r, dir);
      put(r, `${dir}/src/inputs.ts`, INPUTS);
      put(r, `${dir}/src/service.declaration.ts`, mutate(base));
      const g = generate({ root: r, id: "academy/neg", ts });
      assert.deepEqual(g.findings, []);
      writeFiles({ root: r, id: "academy/neg", generated: g, adopt: true });
      return surface({ root: r, id: "academy/neg", ts });
    };
    assert.equal(
      folder((t) => t),
      folder(onWrite(`{ risk: "L2" }`)),
    );
  });

  // ---- refusals --------------------------------------------------------------------------------

  const refusedMeta = (mutate, includes, rule = "shape", opts = {}) =>
    assertRefused(rule, mutate, { extra: withInputs, ...opts }, includes);

  test("meta.live without meta.resource, or on a write with audit: null, or not a boolean", () => {
    refusedMeta(onWrite(`{ risk: "L1", live: true }`), "meta.live needs meta.resource");
    refusedMeta(
      onWrite(`{ risk: "L1", live: true, resource: "" }`),
      "meta.live needs meta.resource",
    );
    refusedMeta(
      (t) =>
        onWrite(`{ risk: "L1", live: true, resource: "thing" }`)(
          swap(t, `      audit: { action: "thing.created" },\n`, `      audit: null,\n`),
        ),
      "audit: null",
    );
    refusedMeta(onWrite(`{ risk: "L1", live: "yes", resource: "thing" }`), "true or false");
    refusedMeta(onWrite(`{ risk: "L1", resource: 7 }`), "meta.resource is a non-empty string");
  });

  test("meta.live on a query, true or false", () => {
    refusedMeta(
      onRead(`{ risk: "L0", live: true, resource: "thing" }`),
      "meta.live is for a write",
    );
    refusedMeta(onRead(`{ risk: "L0", live: false }`), "meta.live is for a write");
  });

  test("meta.app that is not a string or null, or not an add-on id shape", () => {
    for (const app of [
      `7`,
      `true`,
      `["payroll"]`,
      `""`,
      `"Payroll"`,
      `"pay roll"`,
      `{ id: "payroll" }`,
    ])
      refusedMeta(onWrite(`{ risk: "L2", app: ${app} }`), "meta.app is an add-on id", "shape");
  });

  test("meta.module that is not a module key", () => {
    for (const key of [`7`, `true`, `null`, `""`, `"Goals"`, `"private_sessions"`, `["goals"]`])
      refusedMeta(
        onWrite(`{ risk: "L2", module: ${key} }`),
        "meta.module is a module key",
        "shape",
      );
  });

  test("meta.module in a service whose own gate is called gate (the imports would clash)", () => {
    refusedMeta(
      (t) => onWrite(`{ risk: "L2", module: "globalIds" }`)(serviceGate("gate")(t)),
      "the service's own gate is called gate",
      "shape",
    );
  });

  test("meta.app in tenancy itself (it would call its own client)", () => {
    refusedMeta(
      (t) => onWrite(`{ risk: "L2", app: "payroll" }`)(swap(t, `name: "neg"`, `name: "tenancy"`)),
      "tenancy cannot call its own client",
    );
  });

  test("meta.input that is not an ExportRef", () => {
    for (const bad of [
      `"./inputs"`,
      `{ file: "./inputs" }`,
      `{ export: "thingInput" }`,
      `{ file: "inputs", export: "thingInput" }`,
      `{ file: "./inputs", export: "thing-input" }`,
      `{ file: "./inputs", export: "thingInput", phase: "x" }`,
      `{ file: 3, export: "thingInput" }`,
      `null`,
    ]) {
      const g = refuse(onWrite(`{ risk: "L2", input: ${bad} }`), { extra: withInputs });
      assert.deepEqual(g.files, [], bad);
      assert.ok(
        g.findings.length > 0 && g.findings.every((f) => f.rule === "shape" && f.blocking),
        `${bad}: ${g.findings.map((f) => f.rule + ": " + f.message).join(" | ")}`,
      );
    }
  });

  test("meta.input whose file or export does not exist (also with --unsplit)", () => {
    refusedMeta(
      onWrite(`{ risk: "L2", input: { file: "./nope", export: "thingInput" } }`),
      "./src/nope does not exist",
      "G9",
    );
    refusedMeta(
      onWrite(`{ risk: "L2", input: { file: "./inputs", export: "missingInput" } }`),
      "does not export missingInput",
      "G9",
    );
    refusedMeta(
      onWrite(`{ risk: "L2", input: { file: "./nope", export: "thingInput" } }`),
      "./src/nope does not exist",
      "G9",
      { unsplit: true },
    );
  });

  test("meta.input on an endpoint with no request, or named like a name the wrapper writes", () => {
    refusedMeta(onRead(`{ risk: "L0", ${META_INPUT} }`), "request is null");
    for (const name of ["assertApp", "validateInput", "tenancy", "announce", "recordChanged", "a"])
      refusedMeta(
        onWrite(`{ risk: "L2", input: { file: "./inputs", export: ${JSON.stringify(name)} } }`),
        "a name the generated wrapper uses",
        "shape",
        { extra: { "inputs.ts": `export const ${name} = {};\n` } },
      );
  });

  test("unknown meta keys (only the keys of ActionMeta), and a meta that is not an object", () => {
    refusedMeta(onWrite(`{ risk: "L2", audit: true }`), `unknown key "audit" in meta`);
    refusedMeta(onWrite(`{ risk: "L2", Live: true }`), `unknown key "Live" in meta`);
    refusedMeta(onRead(`{ risk: "L0", cache: 60 }`), `unknown key "cache" in meta`);
    refusedMeta(onWrite(`"L2"`), "meta is an object");
    refusedMeta(onWrite(`[]`), "meta is an object");
  });

  test("meta must be literals: a variable, a call, a spread or a template with ${} is refused (G8)", () => {
    for (const meta of [
      `someMeta`,
      `{ risk: "L2", app: appName }`,
      `{ risk: "L2", ...shared }`,
      `{ risk: "L2", app: \`pay\${x}\` }`,
      `{ risk: riskOf("x") }`,
      `{ risk: "L2", live }`,
    ])
      refusedMeta(onWrite(meta), "only literals are allowed", "G8");
  });
});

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
    return tsFiles(dir);
  };
  const generated = (id) => {
    const r = goodRoot();
    const g = generate({ root: r, id, ts });
    writeFiles({ root: r, id, generated: g, adopt: true });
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
      sensitive: true,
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
      { name: "src/service.declaration.ts", text: `new Topic("t", {});` },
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
    writeFiles({ root: r, id, generated: gen, adopt: true });
    g("add", "-A");
    g("commit", "-q", "-m", "x");
    const rev = g("rev-parse", "HEAD");
    const onDisk = surface({ root: r, id, ts });
    assert.equal(surface({ root: r, id, ref: rev, ts }), onDisk);
    assert.equal(surface({ root: r, id, ref: rev, dir: `services/${id}`, ts }), onDisk);
    // a working-tree change shows up on disk and not at the revision
    const f = join(r, "services", id, "src/infra/cache.ts");
    writeFileSync(f, read(f).replace("widgets/idem", "widgets/idem2"));
    assert.notEqual(surface({ root: r, id, ts }), onDisk);
    assert.equal(surface({ root: r, id, ref: rev, ts }), onDisk);
    assert.match(onDisk, /\nsha256 [0-9a-f]{64}\n$/);
  });
});

// ---- the command line ----------------------------------------------------------------------------

describe("command line", () => {
  const cli = (r, ...args) =>
    spawnSync(
      process.execPath,
      [join(here, "../../src/core/scripts/gen/gen-service.script.mjs"), "--root", r, ...args],
      {
        encoding: "utf8",
      },
    );

  test("write, check, hand edit, check; --out copies the folder; --all", () => {
    const r = goodRoot();
    let x = cli(r, "academy/widgets");
    assert.equal(x.status, 0, x.stderr);
    assert.match(x.stdout, /wrote 12 files/);
    x = cli(r, "academy/widgets", "--check");
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /12 files up to date/);
    const db = join(r, "services/academy/widgets/src/database/database.ts");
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
    assert.ok(existsSync(join(out, "src/gadgets.ts")), "the folder was copied first");
    assert.ok(existsSync(join(out, "src/modules/gadgets/actions/api.action.ts")));
    assert.ok(
      !existsSync(
        join(fresh, "services/platform/gadgets/src/modules/gadgets/actions/api.action.ts"),
      ),
      "the source folder is untouched",
    );
  });

  test("a refusal exits 1 and writes nothing", () => {
    const r = goodRoot();
    const decl = join(r, "services/academy/widgets/src/service.declaration.ts");
    writeFileSync(decl, read(decl).replace(`"principalGuard"`, `"fooGuard"`));
    const x = cli(r, "academy/widgets");
    assert.equal(x.status, 1);
    assert.match(x.stdout, /G3/);
    assert.ok(
      !existsSync(join(r, "services/academy/widgets/src/modules/widgets/actions/api.action.ts")),
    );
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

// ---- the split format: one file per action and query (M1, cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md) ----

/** The good fixtures with each service's declaration replaced by its split form (good-split/). */
function splitRoot() {
  const r = goodRoot();
  cpSync(join(fixtures, "good-split/services"), join(r, "services"), { recursive: true });
  return r;
}
const GADGETS = "platform/gadgets";
const gadgetsRel = (rel) => `services/${GADGETS}/${rel}`;
const rename = "src/modules/gadgets/actions/rename-gadget.action.ts";
const rules = (g) => g.findings.map((f) => f.rule);
function assertSplitRefused(rule, mutate, includes, { id = GADGETS, legacy } = {}) {
  const r = splitRoot();
  mutate(r, join(r, "services", id));
  const g = generate({ root: r, id, ts, legacy });
  assert.deepEqual(g.files, [], "nothing is written when refused");
  const hit = g.findings.filter((f) => f.rule === rule);
  assert.ok(
    hit.length,
    `expected ${rule}, got ${g.findings.map((f) => `${f.rule}: ${f.message}`).join(" | ")}`,
  );
  assert.ok(hit.every((f) => f.severity === "error" && f.blocking));
  if (includes)
    assert.ok(
      hit.some((f) => f.message.includes(includes)),
      hit.map((f) => f.message).join(" | "),
    );
  return hit;
}
const edit = (dir, rel, fn) => writeFileSync(join(dir, rel), fn(read(join(dir, rel))));

describe("split format: the fixtures", () => {
  for (const [id, count] of GOOD) {
    test(`${id}: the split files generate the files the inline declaration does`, () => {
      const legacy = generate({ root: goodRoot(), id, ts });
      const g = generate({ root: splitRoot(), id, ts, legacy: false });
      assert.deepEqual(g.findings, []);
      assert.equal(g.files.length, count);
      assert.equal(g.hash, legacy.hash, "the declaration hash is the same");
      assert.equal(canonicalJson(g.declaration), canonicalJson(legacy.declaration));
      assert.deepEqual(g.files, legacy.files, "every generated file is byte-identical");
      const dir = join(fixtures, "expected", id);
      for (const f of g.files) assert.equal(f.text, read(join(dir, f.path)), f.path);
      assert.equal(g.extras.format, "split");
      assert.deepEqual(
        g.extras.order,
        legacy.declaration.endpoints.map((e) => e.name),
      );
    });

    test(`${id}: --check is clean after a write`, () => {
      const r = splitRoot();
      const g = generate({ root: r, id, ts });
      writeFiles({ root: r, id, generated: g, adopt: true });
      assert.deepEqual(checkFolder({ root: r, id, generated: g }), []);
    });
  }

  test("readService reads a folder on disk, either format, into the same model", () => {
    for (const [id] of GOOD) {
      const a = readService(join(goodRoot(), "services", id), { ts, dir: `services/${id}` });
      const b = readService(join(splitRoot(), "services", id), { ts, dir: `services/${id}` });
      assert.deepEqual(a.findings, []);
      assert.deepEqual(b.findings, []);
      assert.equal(a.extras.format, "inline");
      assert.equal(b.extras.format, "split");
      assert.equal(canonicalJson(a.value), canonicalJson(b.value), id);
    }
  });

  test("the keys and files of a split service are in extras, not in the model", () => {
    const g = generate({ root: splitRoot(), id: GADGETS, ts });
    assert.deepEqual(
      [...g.extras.keys],
      [
        ["listGadgets", "gadgets.list"],
        ["renameGadget", "rename_gadget.run"],
        ["removeGadget", "remove_gadget.run"],
      ],
    );
    assert.equal(
      g.extras.files.get("renameGadget"),
      "src/modules/gadgets/actions/rename-gadget.action.ts",
    );
    assert.ok(!canonicalJson(g.declaration).includes("gadgets.list"));
    assert.ok(!("order" in g.declaration) && !("key" in g.declaration.endpoints[0]));
  });

  test("the folder layout does not matter: root, actions/ + queries/, src/modules/<m>/", () => {
    for (const [id] of GOOD) {
      const hash = generate({ root: goodRoot(), id, ts }).hash;
      for (const layout of ["root", "folders", "modules"]) {
        const r = goodRoot();
        const c = convertService({ root: r, id, ts, layout, write: true });
        assert.equal(c.status, "converted", `${id} ${layout}: ${c.messages.join(" | ")}`);
        const g = generate({ root: r, id, ts, legacy: false });
        assert.deepEqual(g.findings, [], `${id} ${layout}`);
        assert.equal(g.hash, hash, `${id} ${layout}`);
        assert.deepEqual(
          g.extras.order,
          c.table.map((t) => t.name),
        );
      }
    }
  });

  test("a nested service folder is not part of its parent", () => {
    const r = splitRoot();
    const dir = join(r, "services", GADGETS);
    put(dir, "inner/src/service.declaration.ts", "export const nope = 1;\n");
    put(dir, "inner/src/actions/nope.action.ts", "export const nope = 1;\n");
    assert.deepEqual(generate({ root: r, id: GADGETS, ts }).findings, []);
  });

  test("a hand-written *.action.ts (api(), no define call) is skipped by discovery and listed in handWritten", () => {
    const r = splitRoot();
    const dir = join(r, "services", GADGETS);
    put(
      dir,
      "src/modules/gadgets/actions/hand-gadget.action.ts",
      `import { api } from "encore.dev/api";\nexport const handGadget = api({ expose: false, method: "GET", path: "/hand" }, async () => ({}));\n`,
    );
    const g = generate({ root: r, id: GADGETS, ts });
    assert.ok(
      g.findings.some((f) => f.rule === "G7"),
      "not listed: G7",
    );
    edit(dir, "src/service.declaration.ts", (t) =>
      t.replace(
        "handWritten: { endpoints: [] }",
        `handWritten: { endpoints: [{ export: "handGadget", file: "./modules/gadgets/actions/hand-gadget.action" }] }`,
      ),
    );
    assert.deepEqual(generate({ root: r, id: GADGETS, ts }).findings, []);
  });
});

describe("split format: the new refusals", () => {
  test("G13 a define call of the other kind, or in a file with neither suffix", () => {
    assertSplitRefused(
      "G13",
      (_r, d) => edit(d, rename, (t) => t.replaceAll("defineAction", "defineQuery")),
      "kind_suffix_mismatch",
    );
    const hit = assertSplitRefused(
      "G13",
      (_r, d) =>
        edit(d, "src/modules/gadgets/queries/list-gadgets.query.ts", (t) =>
          t.replaceAll("defineQuery", "defineAction"),
        ),
      "*.query.ts",
    );
    assert.equal(hit[0].path, gadgetsRel("src/modules/gadgets/queries/list-gadgets.query.ts"));
    assertSplitRefused(
      "G13",
      (_r, d) =>
        put(
          d,
          "helpers.ts",
          `import { defineAction } from "../../lib/kit/declaration";\nexport const x = defineAction({});\n`,
        ),
      "neither *.action.ts nor *.query.ts",
    );
  });

  test("G14 no define call, both define and api(), two define calls, not `export const`, another export", () => {
    assertSplitRefused(
      "G14",
      (_r, d) => put(d, "src/modules/gadgets/actions/ghost.action.ts", "export const ghost = 1;\n"),
      "neither a define call nor api()",
    );
    assertSplitRefused(
      "G14",
      (_r, d) =>
        put(
          d,
          "src/modules/gadgets/actions/both.action.ts",
          `import { api } from "encore.dev/api";\nimport { defineAction } from "../../../lib/kit/declaration";\nexport const both = defineAction({});\nexport const other = api({ expose: false, method: "GET", path: "/o" }, async () => ({}));\n`,
        ),
      "both a define call and api()",
    );
    assertSplitRefused(
      "G14",
      (_r, d) =>
        edit(d, rename, (t) => `${t}\nexport const second = defineAction({ key: "a.b" });\n`),
      "2 define calls",
    );
    assertSplitRefused(
      "G14",
      (_r, d) =>
        edit(d, rename, (t) => t.replace("export const renameGadget", "const renameGadget")),
      "export const <name>",
    );
    assertSplitRefused(
      "G14",
      (_r, d) => edit(d, rename, (t) => `${t}\nexport const extra = 1;\n`),
      "another export",
    );
    assertSplitRefused(
      "G14",
      (_r, d) => edit(d, rename, (t) => `${t}\nexport default renameGadget;\n`),
      "export default",
    );
  });

  test("G15 the export is not camelCase of the file stem", () => {
    const hit = assertSplitRefused(
      "G15",
      (_r, d) => {
        writeFileSync(
          join(d, "src/modules/gadgets/actions/rename-the-gadget.action.ts"),
          read(join(d, rename)),
        );
        rmSync(join(d, rename));
      },
      "kind_class_name",
    );
    assert.equal(
      hit[0].path,
      gadgetsRel("src/modules/gadgets/actions/rename-the-gadget.action.ts"),
    );
    assertSplitRefused(
      "G15",
      (_r, d) => {
        writeFileSync(
          join(d, "src/modules/gadgets/actions/Rename_Gadget.action.ts"),
          read(join(d, rename)),
        );
        rmSync(join(d, rename));
      },
      "Rename_Gadget",
    );
  });

  test("G16 order is not a permutation: missing, unknown, twice; absent order sorts by path", () => {
    const setOrder = (list) => (_r, d) =>
      edit(d, "src/service.declaration.ts", (t) =>
        t.replace(/order: \[[^\]]*\]/, `order: ${JSON.stringify(list)}`),
      );
    assertSplitRefused(
      "G16",
      setOrder(["listGadgets", "renameGadget"]),
      "missing from order: removeGadget",
    );
    assertSplitRefused(
      "G16",
      setOrder(["listGadgets", "renameGadget", "removeGadget", "ghost"]),
      "listed with no file: ghost",
    );
    assertSplitRefused(
      "G16",
      setOrder(["listGadgets", "renameGadget", "renameGadget", "removeGadget"]),
      "listed twice: renameGadget",
    );
    const r = splitRoot();
    edit(join(r, "services", GADGETS), "src/service.declaration.ts", (t) =>
      t.replace(/ {2}order: \[[^\]]*\],\n/, ""),
    );
    const g = generate({ root: r, id: GADGETS, ts });
    assert.deepEqual(g.findings, []);
    assert.deepEqual(
      g.declaration.endpoints.map((e) => e.name),
      ["removeGadget", "renameGadget", "listGadgets"],
      "code-unit order of the paths: actions/remove, actions/rename, queries/list",
    );
  });

  test("G17 a key that is missing, malformed or used twice", () => {
    assertSplitRefused(
      "G17",
      (_r, d) => edit(d, rename, (t) => t.replace(/ {2}key: "[^"]*",\n/, "")),
      "key must be",
    );
    for (const bad of ["Rename.Gadget", "rename", "a.b.c", "rename_.gadget", "1a.b"])
      assertSplitRefused(
        "G17",
        (_r, d) => edit(d, rename, (t) => t.replace(/key: "[^"]*"/, `key: "${bad}"`)),
        "key must be",
      );
    const hit = assertSplitRefused(
      "G17",
      (_r, d) => edit(d, rename, (t) => t.replace(/key: "[^"]*"/, 'key: "gadgets.list"')),
      "key_duplicate",
    );
    assert.ok(
      hit[0].path.startsWith(gadgetsRel("")) && hit[0].path.endsWith(".ts") && hit[0].line > 1,
    );
  });

  test("G18 an endpoints property together with a define file or with order", () => {
    assertSplitRefused(
      "G18",
      (_r, d) =>
        edit(d, "src/service.declaration.ts", (t) =>
          t.replace("  order:", "  endpoints: [],\n  order:"),
        ),
      "format_mixed",
    );
    // the inline fixture plus one split file
    const r = goodRoot();
    const d = join(r, "services", GADGETS);
    put(
      d,
      "src/modules/gadgets/actions/extra.action.ts",
      read(join(splitRoot(), "services", GADGETS, rename)).replaceAll("renameGadget", "extra"),
    );
    const g = generate({ root: r, id: GADGETS, ts });
    assert.ok(
      g.findings.some(
        (f) =>
          f.rule === "G18" && f.message.includes("src/modules/gadgets/actions/extra.action.ts"),
      ),
    );
    // the inline fixture plus an order list
    const r2 = goodRoot();
    edit(join(r2, "services", GADGETS), "src/service.declaration.ts", (t) =>
      t.replace("  endpoints: [", `  order: ["listGadgets"],\n  endpoints: [`),
    );
    assert.ok(
      generate({ root: r2, id: GADGETS, ts }).findings.some(
        (f) => f.rule === "G18" && f.message.includes("order"),
      ),
    );
  });

  test("G19 the inline format is refused once legacy is off; on, it generates as before", () => {
    const r = goodRoot();
    const off = generate({ root: r, id: GADGETS, ts, legacy: false });
    assert.deepEqual(off.files, []);
    assert.deepEqual(rules(off), ["G19"]);
    assert.match(off.findings[0].message, /endpoints_inline/);
    assert.match(off.findings[0].fix, /codemod declaration-to-actions platform\/gadgets/);
    assert.deepEqual(generate({ root: r, id: GADGETS, ts }).findings, []);
  });

  test("an unknown key, an old key, endpoint.expose: shape and G4, with the hint", () => {
    const hit = assertSplitRefused(
      "shape",
      (_r, d) => edit(d, rename, (t) => t.replace("  doc: null,", "  doc: null,\n  http: {},")),
      "(endpoint: { method, path })",
    );
    assert.equal(hit[0].path, gadgetsRel(rename));
    assertSplitRefused(
      "shape",
      (_r, d) => edit(d, rename, (t) => t.replace("  doc: null,", '  doc: null,\n  name: "x",')),
      "the export identifier is the name",
    );
    assertSplitRefused(
      "shape",
      (_r, d) =>
        edit(d, rename, (t) => t.replace("  doc: null,", "  doc: null,\n  request: null,")),
      "(input)",
    );
    assertSplitRefused(
      "shape",
      (_r, d) =>
        edit(d, "src/modules/gadgets/queries/list-gadgets.query.ts", (t) =>
          t.replace("  doc: null,", '  doc: null,\n  idempotency: { op: "x" },'),
        ),
      'unknown key "idempotency"',
    );
    assertSplitRefused(
      "G4",
      (_r, d) =>
        edit(d, rename, (t) =>
          t.replace('path: "/gadgets/:id/name"', 'path: "/gadgets/:id/name", expose: true'),
        ),
      "endpoint.expose",
    );
    assertSplitRefused(
      "G4",
      (_r, d) =>
        edit(d, rename, (t) =>
          t.replace('path: "/gadgets/:id/name"', 'path: "/gadgets/:id/name", bodyLimit: 1024'),
        ),
      "endpoint.bodyLimit",
    );
  });

  test("G5 two files export one name", () => {
    assertSplitRefused(
      "G5",
      (_r, d) =>
        put(
          d,
          "src/modules/gadgets/queries/rename-gadget.query.ts",
          read(join(d, "src/modules/gadgets/queries/list-gadgets.query.ts"))
            .replace("listGadgets", "renameGadget")
            .replace('"gadgets.list"', '"gadgets.rename"'),
        ),
      "two endpoints are called renameGadget",
    );
  });

  test("G8 a value that is not a literal, a reference that leaves the service folder", () => {
    const hit = assertSplitRefused(
      "G8",
      (_r, d) => edit(d, rename, (t) => t.replace("doc: null", "doc: someVariable")),
      "only literals",
    );
    assert.equal(hit[0].path, gadgetsRel(rename));
    assert.ok(hit[0].line > 1);
    assertSplitRefused(
      "G8",
      (_r, d) =>
        edit(d, rename, (t) =>
          t.replace(
            'file: "../../../gadgets", export: "renameGadgetHandler"',
            'file: "../../../../../x", export: "renameGadgetHandler"',
          ),
        ),
      "leaves the service folder",
    );
    assertSplitRefused(
      "G8",
      (_r, d) => edit(d, rename, (t) => t.replace("defineAction({", "defineAction(options, {")),
      "one object literal",
    );
  });

  test("a finding of the validator names the endpoint file and the line of the field (R2)", () => {
    const text = read(join(splitRoot(), "services", GADGETS, rename));
    const hit = assertSplitRefused(
      "G6",
      (_r, d) =>
        edit(d, rename, (t) =>
          t.replace('input: "RenameGadgetRequest"', 'input: "Idem & { tenantId: string }"'),
        ),
      "tenantId",
    );
    assert.equal(hit[0].path, gadgetsRel(rename));
    assert.equal(hit[0].line, text.split("\n").findIndex((l) => l.startsWith("  input:")) + 1);
    // a refusal of the service file still names the service file
    const h2 = assertSplitRefused(
      "G3",
      (_r, d) =>
        edit(d, "src/service.declaration.ts", (t) => t.replace('"principalGuard"', '"fooGuard"')),
      "unknown middleware",
    );
    assert.equal(h2[0].path, gadgetsRel("src/service.declaration.ts"));
    // a missing handler is reported in the endpoint file too
    const h3 = assertSplitRefused(
      "G9",
      (_r, d) => edit(d, rename, (t) => t.replace("renameGadgetHandler", "noSuchHandler")),
      "does not export noSuchHandler",
    );
    assert.equal(h3[0].path, gadgetsRel(rename));
  });

  test("a file's refs are relative to the file: the same endpoint printed in another folder reads back the same", () => {
    const r = splitRoot();
    const d = join(r, "services", GADGETS);
    const before = generate({ root: r, id: GADGETS, ts });
    const e = before.declaration.endpoints.find((x) => x.name === "renameGadget");
    const moved = printEndpointFile(e, {
      serviceId: GADGETS,
      dir: "src/actions",
      key: "rename_gadget.run",
    });
    assert.match(moved.text, /file: "\.\.\/gadgets"/, "one folder up to src/");
    rmSync(join(d, rename));
    put(d, `${moved.path}`, moved.text);
    const again = generate({ root: r, id: GADGETS, ts });
    assert.deepEqual(again.findings, []);
    assert.equal(again.hash, before.hash);
    assert.equal(again.extras.files.get("renameGadget"), moved.path);
  });
});

describe("split format: a key is added to the model only when the file writes it (R1)", () => {
  const handler = { file: "./foo", export: "fooHandler" };
  const query = () => ({
    kind: "query",
    name: "fooBar",
    doc: "Reads foo.",
    http: { method: "GET", path: "/foo", expose: true, auth: true },
    permission: "member",
    request: null,
    response: "{ a: string }",
    typeImports: [],
    handler,
  });
  const action = () => ({
    kind: "action",
    name: "fooBar",
    doc: null,
    http: { method: "POST", path: "/foo", expose: true, auth: true },
    permission: { key: "structure.edit", scope: null },
    idempotency: { op: "foo:{a.userID}" },
    audit: { action: "foo.created" },
    request: "Idem & { id: string }",
    response: "{ ok: boolean }",
    typeImports: [],
    handler,
  });
  const OPTIONAL = ["prepare", "before", "afterCommit", "finish", "db", "meta", "postReason"];
  const dirs = ["", "actions", "src/modules/foo/actions"];

  /** Print, read back, and require the same canonical JSON and the same keys. */
  function roundTrip(e, dir) {
    const p = printEndpointFile(e, { serviceId: "academy/foo", dir });
    const r = readEndpointFile(ts, p.text, p.path);
    assert.deepEqual(r.findings, [], p.text);
    assert.equal(canonicalJson(r.endpoint), canonicalJson(e), `${dir || "root"}: ${p.text}`);
    assert.deepEqual(Object.keys(r.endpoint).sort(), Object.keys(e).sort());
    for (const k of OPTIONAL) assert.equal(k in r.endpoint, k in e, `${k} stays as written`);
    return r;
  }
  const withField = (make, patch) => ({ ...make(), ...patch });

  for (const dir of dirs)
    test(`the base action and query round-trip (${dir || "service root"}), no optional key appears`, () => {
      for (const e of [query(), action()]) {
        const r = roundTrip(e, dir);
        for (const k of OPTIONAL) assert.ok(!(k in r.endpoint), k);
        assert.equal(r.endpoint.doc === undefined, false);
      }
    });

  const cases = [
    ["doc: null", query, { doc: null }],
    ["doc: a text", query, { doc: "line one\nline `two` with ${x}" }],
    [
      "http.tags",
      action,
      {
        http: {
          method: "POST",
          path: "/foo",
          expose: true,
          auth: true,
          tags: ["safety-always", "financial"],
        },
      },
    ],
    ["prepare", query, { prepare: { file: "./foo", export: "prepareFoo" } }],
    [
      "prepare with phase, caller, async",
      action,
      {
        prepare: {
          file: "./foo",
          export: "prepareFoo",
          phase: "beforePermission",
          caller: true,
          async: true,
        },
      },
    ],
    ["before", action, { before: { file: "./foo", export: "beforeFoo" } }],
    ["afterCommit", action, { afterCommit: { file: "./foo", export: "afterFoo" } }],
    ["finish", action, { finish: { file: "./foo", export: "finishFoo" } }],
    [
      "finish with caller and request",
      query,
      {
        finish: { file: "./foo", export: "finishFoo", caller: true, request: true },
        request: "{ id: string }",
      },
    ],
    ["db: false", query, { db: false }],
    ["db: false on a write", action, { db: false, audit: null }],
    [
      "postReason on a POST read",
      query,
      {
        http: { method: "POST", path: "/foo/search", expose: true, auth: true },
        postReason: "the filter is a body, and nothing changes",
        request: "{ id: string }",
      },
    ],
    [
      "http.sensitive",
      action,
      { http: { method: "POST", path: "/foo", expose: true, auth: true, sensitive: true } },
    ],
    [
      "http.tags and http.sensitive together",
      query,
      {
        http: {
          method: "GET",
          path: "/foo",
          expose: true,
          auth: true,
          tags: ["safety-read"],
          sensitive: true,
        },
      },
    ],
    [
      "idempotency.key body",
      action,
      {
        idempotency: { op: "foo:{req.id}", key: "body" },
        request: "{ id: string; idempotencyKey: string }",
      },
    ],
    [
      "permission.or",
      query,
      { permission: { key: "structure.view", scope: null, or: ["structure.edit"] } },
    ],
    [
      "permission.scope anyGranted",
      action,
      { permission: { key: "structure.edit", scope: "anyGranted" } },
    ],
    [
      "permission.scope.from",
      query,
      {
        permission: { key: "structure.view", scope: { from: { file: "./foo", export: "rootOf" } } },
      },
    ],
    ["audit: null", action, { audit: null }],
    [
      "typeImports",
      query,
      { response: "FooWire", typeImports: [{ from: "./wire", names: ["FooWire"] }] },
    ],
    [
      "typeImports that leave the folder",
      query,
      { response: "FooWire", typeImports: [{ from: "../../lib/shared", names: ["FooWire"] }] },
    ],
    [
      "typeImports from a package",
      query,
      { response: "FooWire", typeImports: [{ from: "@academorix/domain", names: ["FooWire"] }] },
    ],
    ["meta.app", query, { meta: { risk: "low", app: "wallet" } }],
    ["meta.app: null", query, { meta: { risk: "low", app: null } }],
    [
      "meta.input",
      action,
      { meta: { risk: "medium", input: { file: "./inputs", export: "fooInput" } } },
    ],
    ["meta.live with resource", action, { meta: { risk: "medium", live: true, resource: "foo" } }],
    [
      "meta.liveResource",
      action,
      { meta: { risk: "medium", live: true, resource: "foos", liveResource: "foo" } },
    ],
    [
      "meta with tool and actors",
      query,
      {
        meta: {
          risk: "low",
          actors: ["user", "agent"],
          sensitive: false,
          invalidates: ["foo"],
          tool: { name: "foo_list", default: false },
        },
      },
    ],
  ];
  for (const [label, make, patch] of cases)
    test(`optional field ${label}: present round-trips, absent stays absent, in every layout`, () => {
      for (const dir of dirs) roundTrip(withField(make, patch), dir);
      // the same endpoint without the field has no such key (the base round-trips above); and the field
      // changes the canonical JSON, so a lost field would change the hash
      assert.notEqual(canonicalJson(withField(make, patch)), canonicalJson(make()));
    });

  test("a missing doc, input, output, typeImports or handler is not invented: the validator refuses it", () => {
    for (const drop of ["doc", "request", "response", "typeImports", "handler", "permission"]) {
      const e = query();
      delete e[drop];
      const p = printEndpointFile(e, { serviceId: "academy/foo", dir: "" });
      const r = readEndpointFile(ts, p.text, p.path);
      assert.ok(!(drop in r.endpoint), `${drop} is not in the model`);
    }
  });

  test("the whole fixture services print and read back to their own hash", () => {
    for (const [id] of GOOD) {
      const legacy = generate({ root: goodRoot(), id, ts });
      const model = legacy.declaration;
      const files = new Map();
      for (const e of model.endpoints) {
        const p = printEndpointFile(e, { serviceId: id, dir: layoutDir(e.kind, "folders") });
        files.set(p.path, p.text);
      }
      files.set("src/service.declaration.ts", printServiceFile(model, { serviceId: id }));
      const back = readServiceFrom(ts, {
        dir: `services/${id}`,
        read: (rel) => files.get(rel),
        list: () => [...files.keys()].sort(),
        legacy: false,
      });
      assert.deepEqual(back.findings, []);
      assert.equal(canonicalJson(back.value), canonicalJson(model), id);
      assert.equal(declarationHash(hashModel(back.value)), legacy.hash, id);
    }
  });
});

describe("split format: names, keys and references", () => {
  test("kebab and camel round-trip a name; an acronym does not", () => {
    for (const n of ["createCustomAttribute", "adminStructure", "v2Foo", "a", "getPdf"])
      assert.equal(camel(kebab(n)), n);
    assert.notEqual(camel(kebab("getIDs")), "getIDs");
    assert.equal(kebab("listCustomAttributes"), "list-custom-attributes");
  });

  test("toSpec and fromSpec are inverse; a package specifier is left alone; leaving the folder is null", () => {
    for (const dir of ["", "actions", "src/modules/m/actions"])
      for (const ref of ["./tree", "./a/b", "./wire"])
        assert.equal(fromSpec(toSpec(ref, dir), dir), ref);
    assert.equal(toSpec("./custom-attributes", "actions"), "../custom-attributes");
    assert.equal(toSpec("./x", ""), "./x");
    assert.equal(fromSpec("@academorix/domain", "actions"), "@academorix/domain");
    assert.equal(fromSpec("../../x", "actions"), null);
    assert.equal(fromSpec("../../x", "actions", { allowLeave: true }), "../x");
  });

  test("proposeKey follows Appendix A, and the five corrections are applied by the codemod", () => {
    assert.equal(proposeKey("adminStructure", "query"), "admin_structure.get");
    assert.equal(proposeKey("createCustomAttribute", "action"), "custom_attribute.create");
    assert.equal(proposeKey("saveDraft", "action"), "draft.save");
    assert.equal(proposeKey("revokePass", "action"), "pass.revoke");
    assert.equal(proposeKey("editField", "action"), "field.edit");
    assert.equal(proposeKey("registerPerson", "action"), "person.register");
    assert.equal(proposeKey("sendTest", "action"), "send_test.run");
    assert.equal(proposeKey("catalog", "query"), "catalog.get");
    const q = (name) => ({ name, kind: "query" });
    assert.equal(
      keyFor("academorix/structure", q("listCustomAttributes")),
      "custom_attribute.list",
    );
    assert.equal(keyFor("platform/forms", q("listForms")), "form.list");
    assert.equal(keyFor("pay/wallet", q("listPasses")), "pass.list");
    assert.equal(keyFor("platform/verification", q("myCases")), "case.list_mine");
    assert.equal(
      keyFor("academorix/onboarding", { name: "finishOnboardingLater", kind: "action" }),
      "onboarding_run.finish_later",
    );
    assert.equal(keyFor("platform/forms", q("getDraft")), "draft.get");
    assert.equal(keyFor("platform/webhooks", q("listEndpoints")), "endpoint.list");
    assert.equal(keyFor("care/documents", q("signatureRequests")), "signature_request.list");
    assert.equal(keyFor("desk/front-desk", q("approvals")), "approval.list");
    assert.equal(Object.keys(KEY_FIXES).length, 17);
  });

  test("lit prints what the reader reads: strings with line breaks, backticks, ${ and control characters", () => {
    for (const s of [
      "a\nb",
      "tick ` here\nand ${x}",
      "back\\slash\nline",
      "tab\there\nnew",
      "cr\r\nlf",
      "plain",
      "quote \" and '",
    ]) {
      const sf = ts.createSourceFile(
        "x.ts",
        `export const v = ${printLiteral(s)};`,
        ts.ScriptTarget.Latest,
        true,
      );
      const init = sf.statements[0].declarationList.declarations[0].initializer;
      assert.equal(init.text, s);
    }
    assert.equal(printLiteral({ a: undefined, b: 1 }), "{ b: 1 }");
  });
});

describe("the codemod declaration-to-actions", () => {
  const widgets = "academy/widgets";

  test("a dry run proves and writes nothing; --write writes; a second run skips", () => {
    const r = goodRoot();
    const dry = convertService({ root: r, id: widgets, ts });
    assert.equal(dry.status, "ready", dry.messages.join("\n"));
    assert.ok(!existsSync(join(r, "services", widgets, "src/modules/widgets/actions")));
    assert.match(dry.hash, /^[0-9a-f]{16}$/);
    const done = convertService({ root: r, id: widgets, ts, write: true });
    assert.equal(done.status, "converted");
    assert.deepEqual(
      done.table.map((t) => t.file),
      [
        "src/modules/widgets/queries/list-widgets.query.ts",
        "src/modules/widgets/queries/widget-summary.query.ts",
        "src/modules/widgets/actions/create-widget.action.ts",
        "src/modules/widgets/actions/rename-widget.action.ts",
      ],
    );
    assert.ok(
      existsSync(
        join(r, "services", widgets, "src/modules/widgets/actions/create-widget.action.ts"),
      ),
    );
    const text = read(join(r, "services", widgets, "src/service.declaration.ts"));
    assert.ok(!/^ {2}endpoints: \[/m.test(text));
    assert.match(text, /order: \[/);
    assert.ok(
      !/defineQuery|defineAction/.test(text.split("export const")[0]),
      "the unused imports are gone",
    );
    assert.equal(convertService({ root: r, id: widgets, ts, write: true }).status, "skipped");
    // the files it wrote are the fixtures'
    for (const t of done.table)
      assert.equal(
        read(join(r, "services", widgets, t.file)),
        read(join(fixtures, "good-split/services", widgets, t.file)),
        t.file,
      );
    assert.equal(
      text,
      read(join(fixtures, "good-split/services", widgets, "src/service.declaration.ts")),
    );
  });

  test("the files it writes are formatted: oxfmt leaves them as they are", () => {
    const r = goodRoot();
    const done = convertService({ root: r, id: "platform/metas", ts, write: true });
    for (const f of done.files) {
      const text = read(join(r, "services/platform/metas", f));
      assert.equal(oxfmt(`services/platform/metas/${f}`, text), text, f);
    }
  });

  test("a service with endpoints: [] is converted to order: []", () => {
    const r = goodRoot();
    edit(join(r, "services", GADGETS), "src/service.declaration.ts", (t) =>
      t.replace(/ {2}endpoints: \[[\s\S]*?\n {2}\],\n/, "  endpoints: [],\n"),
    );
    const done = convertService({ root: r, id: GADGETS, ts, write: true });
    assert.equal(done.status, "converted", done.messages.join("\n"));
    assert.match(read(join(r, "services", GADGETS, "src/service.declaration.ts")), /order: \[\]/);
    assert.deepEqual(generate({ root: r, id: GADGETS, ts, legacy: false }).findings, []);
  });

  test("comments inside an endpoint go into its file; the header and a comment above endpoints stay", () => {
    const r = goodRoot();
    const d = join(r, "services", GADGETS);
    edit(d, "src/service.declaration.ts", (t) =>
      t
        .replace("  endpoints: [", "  // the endpoints of the gadget service\n  endpoints: [")
        .replace(
          '      doc: null,\n      http: { method: "PUT"',
          '      // above the doc? no: above http\n      doc: null,\n      http: { method: "PUT"',
        )
        .replace(
          '      permission: "member",',
          '      permission: "member", // the rule is in the handler',
        ),
    );
    const done = convertService({ root: r, id: GADGETS, ts, write: true });
    assert.equal(done.status, "converted", done.messages.join("\n"));
    const action = read(join(d, "src/modules/gadgets/actions/rename-gadget.action.ts"));
    assert.match(action, /\/\/ above the doc\? no: above http\n\s+doc: null,/);
    assert.match(action, /permission: "member", \/\/ the rule is in the handler/);
    assert.match(
      read(join(d, "src/service.declaration.ts")),
      /\/\/ the endpoints of the gadget service\n\s+order: \[/,
    );
    assert.equal(
      generate({ root: r, id: GADGETS, ts, legacy: false }).hash,
      generate({ root: goodRoot(), id: GADGETS, ts }).hash,
    );
  });

  test("comments above an element, after a property and after the last property are kept", () => {
    const r = goodRoot();
    const d = join(r, "services", GADGETS);
    edit(d, "src/service.declaration.ts", (t) => {
      let n = 0;
      return t
        .replace(
          / {4}\{\n {6}kind: "action",\n {6}name: "removeGadget",/,
          '    // a removed gadget stays in the audit\n    {\n      kind: "action",\n      name: "removeGadget",',
        )
        .replace(/(name: "removeGadget",[\s\S]*?handler: \{[^}]*\},)\n/, (m) =>
          n++ === 0 ? `${m}      // after the last property\n` : m,
        );
    });
    const done = convertService({ root: r, id: GADGETS, ts, write: true });
    assert.equal(done.status, "converted", done.messages.join("\n"));
    const text = read(join(d, "src/modules/gadgets/actions/remove-gadget.action.ts"));
    assert.match(text, /\/\/ a removed gadget stays in the audit\nexport const removeGadget/);
    assert.match(text, /\/\/ after the last property\n\}\);/);
  });

  test("a comment in a nested value has no place in the file: the service is refused, nothing written", () => {
    const r = goodRoot();
    const d = join(r, "services", GADGETS);
    edit(d, "src/service.declaration.ts", (t) =>
      t.replace(
        'typeImports: [{ from: "./wire", names: ["GadgetWire", "ListGadgetsRequest"] }]',
        'typeImports: [\n        // why\n        { from: "./wire", names: ["GadgetWire", "ListGadgetsRequest"] },\n      ]',
      ),
    );
    const c = convertService({ root: r, id: GADGETS, ts, write: true });
    assert.equal(c.status, "refused");
    assert.match(c.messages[0], /no counterpart/);
    assert.ok(
      !existsSync(join(d, "src/modules/gadgets/actions")) &&
        !existsSync(join(d, "src/modules/gadgets/queries")),
    );
    assert.ok(/^ {2}endpoints: \[/m.test(read(join(d, "src/service.declaration.ts"))));
  });

  test("a `//` inside a string is not a comment", () => {
    const r = goodRoot();
    const d = join(r, "services", GADGETS);
    edit(d, "src/service.declaration.ts", (t) =>
      t.replace(
        'doc: null,\n      http: { method: "PUT"',
        'doc: "see https://example.test/a // not a comment",\n      http: { method: "PUT"',
      ),
    );
    const c = convertService({ root: r, id: GADGETS, ts });
    assert.equal(c.status, "ready", c.messages.join("\n"));
  });

  test("a name that does not round-trip is refused, a wire name cannot change", () => {
    const r = goodRoot();
    edit(join(r, "services", GADGETS), "src/service.declaration.ts", (t) =>
      t.replace('name: "removeGadget"', 'name: "removeGIDs"'),
    );
    const c = convertService({ root: r, id: GADGETS, ts });
    assert.equal(c.status, "refused");
    assert.match(c.messages[0], /removeGIDs/);
  });

  test("an existing file is never overwritten", () => {
    const r = goodRoot();
    put(
      join(r, "services", GADGETS),
      "src/modules/gadgets/actions/rename-gadget.action.ts",
      "// mine\n",
    );
    const c = convertService({ root: r, id: GADGETS, ts, write: true });
    assert.equal(c.status, "refused");
    assert.match(c.messages[0], /already exists/);
    assert.equal(
      read(join(r, "services", GADGETS, "src/modules/gadgets/actions/rename-gadget.action.ts")),
      "// mine\n",
    );
  });

  test("a service that does not generate clean is refused", () => {
    const r = goodRoot();
    edit(join(r, "services", GADGETS), "src/service.declaration.ts", (t) =>
      t.replace('"principalGuard"', '"fooGuard"'),
    );
    const c = convertService({ root: r, id: GADGETS, ts, write: true });
    assert.equal(c.status, "refused");
    assert.match(c.messages.join("\n"), /generate clean/);
  });

  test("the proof refuses when the files read back differ: nothing is written", () => {
    const r = goodRoot();
    // a formatter that changes a doc text in the endpoint files only
    const evil = (p, t) =>
      /\.(action|query)\.ts$/.test(p)
        ? oxfmt(p, t.replace('key: "', 'doc: "changed",\n  key: "'))
        : oxfmt(p, t);
    const c = convertService({ root: r, id: GADGETS, ts, write: true, format: evil });
    assert.equal(c.status, "refused");
    assert.match(c.messages.join("\n"), /do not read back clean|proof failed/);
    assert.ok(!existsSync(join(r, "services", GADGETS, "src/modules/gadgets/actions")));
    const sneaky = (p, t) =>
      p.endsWith(".query.ts") ? oxfmt(p, t.replace("doc: null", 'doc: "x"')) : oxfmt(p, t);
    const c2 = convertService({ root: r, id: GADGETS, ts, write: true, format: sneaky });
    assert.equal(c2.status, "refused");
    assert.match(c2.messages.join("\n"), /proof failed/);
    assert.match(c2.messages.join("\n"), /declaration hash/);
    assert.ok(!existsSync(join(r, "services", GADGETS, "src/modules/gadgets/queries")));
  });

  describe("command line", () => {
    const codemod = join(
      here,
      "../../src/core/scripts/codemod/codemods/declaration-to-actions.script.mjs",
    );
    const cli = (r, ...args) =>
      spawnSync(process.execPath, [codemod, "--root", r, ...args], { encoding: "utf8" });

    test("--check fails while a service is inline, --dry-run and --check write nothing, --write converts, --check passes", () => {
      const r = goodRoot();
      let x = cli(r, "--all", "--check");
      assert.equal(x.status, 1, x.stdout);
      assert.match(x.stdout, /still inline/);
      x = cli(r, "--all", "--dry-run");
      assert.equal(x.status, 0, x.stdout + x.stderr);
      assert.match(x.stdout, /widgets\.list/);
      assert.ok(!existsSync(join(r, "services/academy/widgets/actions")));
      x = cli(r, "--all", "--write", "--layout", "root");
      assert.equal(x.status, 0, x.stdout + x.stderr);
      assert.ok(existsSync(join(r, "services/academy/widgets/create-widget.action.ts")));
      x = cli(r, "--all", "--check");
      assert.equal(x.status, 0, x.stdout);
      assert.match(x.stdout, /skipped/);
      const gen = spawnSync(
        process.execPath,
        [join(here, "../../src/core/scripts/gen/gen-service.script.mjs"), "--root", r, "--all"],
        { encoding: "utf8" },
      );
      assert.equal(gen.status, 0, gen.stdout + gen.stderr);
    });

    test("a refusal exits 1; a bad option is a usage error", () => {
      const r = goodRoot();
      edit(join(r, "services", GADGETS), "src/service.declaration.ts", (t) =>
        t.replace('"principalGuard"', '"fooGuard"'),
      );
      assert.equal(cli(r, GADGETS, "--dry-run").status, 1);
      assert.equal(cli(r).status, 2);
      assert.equal(cli(r, "--all", "--layout", "weird").status, 2);
      assert.equal(cli(r, "--all", "--write", "--check").status, 2);
    });
  });
});

describe("the generator reads the split format from the command line", () => {
  test("--all --check on a split tree; a split service with a mistake exits 1 naming the endpoint file", () => {
    const r = splitRoot();
    const cli = (...args) =>
      spawnSync(
        process.execPath,
        [join(here, "../../src/core/scripts/gen/gen-service.script.mjs"), "--root", r, ...args],
        {
          encoding: "utf8",
        },
      );
    let x = cli("--all");
    assert.equal(x.status, 0, x.stdout + x.stderr);
    x = cli("--all", "--check");
    assert.equal(x.status, 0, x.stdout + x.stderr);
    edit(join(r, "services", GADGETS), rename, (t) =>
      t.replace('key: "rename_gadget.run"', 'key: "Bad"'),
    );
    x = cli(GADGETS);
    assert.equal(x.status, 1);
    assert.match(x.stdout, /G17/);
    assert.match(x.stdout, /actions\/rename-gadget\.action\.ts/);
  });

  test("--surface of a split folder: the endpoint files add no Encore resource", () => {
    const a = surface({ root: goodRoot(), id: GADGETS, ts });
    const b = surface({ root: splitRoot(), id: GADGETS, ts });
    assert.equal(a, b);
  });
});

// ---- step G3: the fields batch 3 and platform-foundations asked for -----------------------------------
//
// meta.liveResource, http.sensitive, idempotency.key "body", plus (tested beside their own cases above)
// postReason and db: false on a write. Each has the text it writes, the refusals around it, and a proof
// that a declaration that does not use it is unchanged (same files, same hash).

describe("step G3: liveResource, sensitive, a body-field idempotency key", () => {
  const gen = (mutate, opts) => {
    const g = refuse(mutate, opts);
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g;
  };
  const apiOf = (mutate, opts) => gen(mutate, opts).files.find((f) => f.name === "api.ts").text;
  const slice = (api, name) => {
    const from = api.indexOf(`export const ${name} =`);
    assert.ok(from >= 0, `${name} not in api.ts`);
    const next = api.indexOf("\nexport const ", from + 1);
    return api.slice(from, next < 0 ? undefined : next);
  };
  const refusedShape = (mutate, includes, rule = "shape", opts = {}) =>
    assertRefused(rule, mutate, opts, includes);
  const flat = (text) => text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/, \}/g, " }");
  const REQ = `      request: "Idem & ThingDraftWire",`;
  const onWrite = (meta) => (t) => swap(t, REQ, `      meta: ${meta},\n${REQ}`);
  const LIVE = (extra) => `{ risk: "L2", live: true, resource: "things"${extra} }`;
  const PLAIN = gen((t) => t);

  // ---- meta.liveResource ---------------------------------------------------------------------

  test("liveResource: the notice names it, the hooks' resource stays the catalogue's", () => {
    const create = slice(apiOf(onWrite(LIVE(`, liveResource: "thing"`))), "createThing");
    assert.match(create, /recordChange\(a\.tenantID, c\.scopePath, "thing", c\.id, c\.op\)/);
    assert.ok(!create.includes('"things"'));
    // without it the notice names `resource`, as before
    assert.match(
      slice(apiOf(onWrite(LIVE(""))), "createThing"),
      /recordChange\(a\.tenantID, c\.scopePath, "things", c\.id, c\.op\)/,
    );
  });

  test("liveResource: the hash is the notice word's, so it equals a declaration whose resource is that word", () => {
    const withLive = gen(onWrite(LIVE(`, liveResource: "thing"`)));
    const same = gen(onWrite(`{ risk: "L2", live: true, resource: "thing" }`));
    assert.equal(withLive.hash, same.hash);
    assert.deepEqual(withLive.files, same.files);
    assert.notEqual(withLive.hash, gen(onWrite(LIVE(""))).hash);
    // a liveResource that only repeats the resource changes nothing
    assert.equal(gen(onWrite(LIVE(`, liveResource: "things"`))).hash, gen(onWrite(LIVE(""))).hash);
  });

  test("liveResource: a non-empty string, only with meta.live: true, and live still needs resource and audit", () => {
    refusedShape(onWrite(LIVE(`, liveResource: ""`)), "meta.liveResource is a non-empty string");
    refusedShape(onWrite(LIVE(`, liveResource: 3`)), "meta.liveResource is a non-empty string");
    refusedShape(
      onWrite(`{ risk: "L2", resource: "things", liveResource: "thing" }`),
      "needs meta.live: true",
    );
    refusedShape(
      onWrite(`{ risk: "L2", live: false, resource: "things", liveResource: "thing" }`),
      "needs meta.live: true",
    );
    // on a read: both refusals name the live word
    refusedShape(
      (t) =>
        swap(
          t,
          `      request: null,`,
          `      meta: { risk: "L0", resource: "things", liveResource: "thing" },\n      request: null,`,
        ),
      "needs meta.live: true",
    );
    // live without a resource is still refused: liveResource is a second word, not a replacement
    refusedShape(
      onWrite(`{ risk: "L2", live: true, liveResource: "thing" }`),
      "meta.live needs meta.resource",
    );
    refusedShape(
      (t) =>
        swap(
          onWrite(LIVE(`, liveResource: "thing"`))(t),
          `audit: { action: "thing.created" },`,
          `audit: null,`,
        ),
      "answers the response itself",
    );
  });

  // ---- http.sensitive ------------------------------------------------------------------------

  const SENSITIVE = (t) =>
    swap(
      t,
      `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.edit"`,
      `path: "/neg/things", expose: true, auth: true, sensitive: true },\n      permission: { key: "structure.edit"`,
    );

  test("sensitive: written after the path; every exposed endpoint has it, declared or not", () => {
    const api = apiOf(SENSITIVE);
    assert.match(
      flat(slice(api, "createThing")),
      /\{ expose: true, auth: true, method: "POST", path: "\/neg\/things", sensitive: true \}/,
    );
    // sensitive by default (ACA-2952 trace leak lane 1): the undeclared exposed endpoint has it too
    assert.match(
      flat(slice(api, "listThings")),
      /\{ expose: true, auth: true, method: "GET", path: "\/neg\/things", sensitive: true \}/,
    );
    // the files outside api.ts do not change, and the hash does
    const g = gen(SENSITIVE);
    assert.notEqual(g.hash, PLAIN.hash);
    assert.deepEqual(
      g.files.filter((f) => f.name !== "api.ts").map((f) => f.name),
      PLAIN.files.filter((f) => f.name !== "api.ts").map((f) => f.name),
    );
  });

  test("sensitive: after tags when both are declared, on a read too", () => {
    const api = apiOf((t) =>
      swap(
        t,
        `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
        `path: "/neg/things", expose: true, auth: true, tags: ["safety-read"], sensitive: true },\n      permission: { key: "structure.view"`,
      ),
    );
    assert.match(
      flat(slice(api, "listThings")),
      /method: "GET", path: "\/neg\/things", tags: \["safety-read"\], sensitive: true \}/,
    );
  });

  test("sensitive: the surface carries it as an option of the endpoint", () => {
    const api = gen(SENSITIVE).files.find((f) => f.name === "api.ts").text;
    const s = surfaceOf(ts, [{ name: "api.ts", text: api }]);
    const create = s.endpoints.find((e) => e.export === "createThing");
    assert.equal(create.options.sensitive, true);
    // sensitive by default (ACA-2952 trace leak lane 1): every exposed endpoint carries it
    assert.equal(s.endpoints.find((e) => e.export === "listThings").options.sensitive, true);
    assert.match(renderSurface(s), /"sensitive": true/);
    // and a surface without it is a different one (the proof would see a dropped option)
    const dropped = surfaceOf(ts, [
      {
        name: "api.ts",
        text: PLAIN.files.find((f) => f.name === "api.ts").text.replace(/,\s*sensitive: true/g, ""),
      },
    ]);
    assert.notEqual(renderSurface(s), renderSurface(dropped));
  });

  test("sensitive: only true; false, a string and other options are still refused", () => {
    for (const bad of [`sensitive: false`, `sensitive: "yes"`]) {
      assertRefused(
        "G4",
        (t) =>
          swap(
            t,
            `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.edit"`,
            `path: "/neg/things", expose: true, auth: true, ${bad} },\n      permission: { key: "structure.edit"`,
          ),
        {},
        "http.sensitive is true or absent",
      );
    }
    assertRefused(
      "G4",
      (t) =>
        swap(
          t,
          `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.edit"`,
          `path: "/neg/things", expose: true, auth: true, bodyLimit: 1024 },\n      permission: { key: "structure.edit"`,
        ),
      {},
      "http.bodyLimit",
    );
  });

  // ---- idempotency.key: "body" ---------------------------------------------------------------

  const BODY_OP = `idempotency: { op: "createThing", key: "body" }`;
  const bodyWith =
    (request, imports = `names: ["ThingWire"]`) =>
    (t) =>
      swap(
        swap(t, `idempotency: { op: "createThing" }`, BODY_OP).replace(
          `"Idem & ThingDraftWire"`,
          JSON.stringify(request),
        ),
        `names: ["ThingDraftWire", "ThingWire"]`,
        imports,
      );
  const namedBody = (type) => bodyWith(type, `names: ["${type}", "ThingWire"]`);

  test("body key, inline request: the wrapper reads req.idempotencyKey exactly as with the header", () => {
    const body = apiOf(bodyWith("{ name: string; idempotencyKey: string }"));
    const viaHeader = apiOf((t) =>
      swap(t, `"Idem & ThingDraftWire"`, `"Idem & { name: string }"`).replace(
        `names: ["ThingDraftWire", "ThingWire"]`,
        `names: ["ThingWire"]`,
      ),
    );
    const create = slice(body, "createThing");
    assert.match(create, /async \(req: \{ name: string; idempotencyKey: string \}\)/);
    // the same steps, with the same key expressions, as the header form
    const steps = (text) =>
      slice(text, "createThing").slice(slice(text, "createThing").indexOf("guard("));
    assert.equal(steps(body), steps(viaHeader));
    assert.match(create, /key: req\.idempotencyKey/);
    assert.match(create, /idempotencyKey: req\.idempotencyKey,/);
    // nothing of the header form is written: no alias, no Header import
    assert.ok(!body.includes("type Idem") && !body.includes("Header"));
    assert.ok(!body.includes("Idempotency-Key"));
  });

  test("body key: optional, named interface, beside a header-keyed write", () => {
    assert.match(
      slice(apiOf(bodyWith("{ name: string; idempotencyKey?: string }")), "createThing"),
      /idempotencyKey\?: string/,
    );
    const named = apiOf(namedBody("ThingStringKeyWire"));
    assert.match(slice(named, "createThing"), /async \(req: ThingStringKeyWire\)/);
    assert.match(
      named,
      /import type \{ ThingStringKeyWire, ThingWire \} from "\.\.\/\.\.\/\.\.\/wire";/,
    );
    assert.ok(!named.includes("Header"));
    // the op may name the key field, like any other request field
    assert.match(
      apiOf((t) =>
        bodyWith("{ name: string; idempotencyKey: string }")(t).replace(
          `op: "createThing"`,
          `op: "createThing:{req.name}"`,
        ),
      ),
      /op: `createThing:\$\{req\.name\}`/,
    );
  });

  test("body key: the hash differs from the header form's, and an unused key leaves the hash alone", () => {
    const body = gen(bodyWith("{ name: string; idempotencyKey: string }"));
    const viaHeader = gen((t) =>
      swap(t, `"Idem & ThingDraftWire"`, `"Idem & { name: string }"`).replace(
        `names: ["ThingDraftWire", "ThingWire"]`,
        `names: ["ThingWire"]`,
      ),
    );
    assert.notEqual(body.hash, viaHeader.hash);
    assert.equal(gen((t) => t).hash, PLAIN.hash);
    assert.ok(!JSON.stringify(PLAIN.declaration).includes('"key":"body"'));
  });

  test("body key: refused with Idem, with the header type, with another type, with no key, or on a bad value", () => {
    const mustCarry = 'with idempotency.key "body" the request must';
    // Idem is the header
    refusedShape((t) => swap(t, `idempotency: { op: "createThing" }`, BODY_OP), mustCarry, "G1");
    refusedShape(bodyWith("Idem & { name: string; idempotencyKey: string }"), mustCarry, "G1");
    // the header type on a body key
    refusedShape(
      bodyWith(`{ name: string; idempotencyKey: Header<"Idempotency-Key"> }`),
      mustCarry,
      "G1",
    );
    // another type, no key at all, a nested key that does not count
    refusedShape(bodyWith("{ name: string; idempotencyKey: number }"), mustCarry, "G1");
    refusedShape(bodyWith("{ name: string }"), mustCarry, "G1");
    refusedShape(bodyWith("{ name: string; nested: { idempotencyKey: string } }"), mustCarry, "G1");
    refusedShape(
      bodyWith("{ name: string; idempotencyKey: string; idempotencyKey2: string; "),
      "not a valid type",
    );
    // a named interface that declares the header form, or no key
    refusedShape(namedBody("ThingKeyedWire"), "must declare idempotencyKey: string", "G1");
    refusedShape(namedBody("ThingDraftWire"), "must declare idempotencyKey: string", "G1");
    // a value that is not "body"
    for (const bad of [`key: "header"`, `key: true`, `key: "BODY"`, `key: null`])
      refusedShape(
        (t) =>
          swap(
            t,
            `idempotency: { op: "createThing" }`,
            `idempotency: { op: "createThing", ${bad} }`,
          ),
        'idempotency.key is "body" or absent',
      );
  });

  test("body key: the default form still refuses a plain string key, and says how to declare it", () => {
    refusedShape(
      (t) => swap(t, `"Idem & ThingDraftWire"`, `"{ name: string; idempotencyKey: string }"`),
      'declared with idempotency.key: "body"',
      "G1",
    );
    refusedShape(
      named("ThingStringKeyWire"),
      'a plain body field is declared with idempotency.key: "body"',
      "G1",
    );
    // a read has no idempotency at all
    refusedShape(
      (t) =>
        swap(
          t,
          `      request: null,`,
          `      idempotency: { op: "x", key: "body" },\n      request: null,`,
        ),
      'unknown key "idempotency"',
    );
  });

  // a write that names {req.x} for a key that is a body field still has x checked against the request
  test("body key: {req.field} of the op is checked against the request as before", () => {
    refusedShape(
      (t) =>
        bodyWith("{ name: string; idempotencyKey: string }")(t).replace(
          `op: "createThing"`,
          `op: "createThing:{req.nope}"`,
        ),
      "not a field of the request",
      "G1",
    );
  });

  // ---- nothing else moves --------------------------------------------------------------------

  const named = (type) => (t) =>
    swap(t, `"Idem & ThingDraftWire"`, `"${type}"`).replace(
      `names: ["ThingDraftWire", "ThingWire"]`,
      `names: ["${type}", "ThingWire"]`,
    );

  test("postReason and a POST read: an idempotency key in the request is still refused, and a POST read has no replay", () => {
    const POST = (extra) => (t) =>
      swap(
        t,
        `      http: { method: "GET", path: "/neg/things", expose: true, auth: true },`,
        `      http: { method: "POST", path: "/neg/things/search", expose: true, auth: true },\n      postReason: "the filter is a body",\n${extra}`,
      );
    refusedShape(
      (t) => swap(POST(``)(t), `      request: null,`, `      request: "Idem & { id: string }",`),
      "a query carries no idempotency key",
      "G2",
    );
    // with a request, a prepare and a finish: same order as a GET read
    const list = slice(
      apiOf((t) =>
        swap(
          POST(
            `      prepare: { file: "./things", export: "prepareThingName" },\n${`      finish: { file: "./things", export: "finishThing" },\n`}`,
          )(t),
          `      request: null,`,
          `      request: "{ name: string }",`,
        ),
      ),
      "listThings",
    );
    const at = [
      "tenantCaller()",
      "requirePermission(",
      "const prepared = prepareThingName(req);",
      "const orm = await getOrm();",
      "const out = await withTenant(orm, a, (em) => listThingsHandler({ a, em }, req, prepared));",
      "return finishThing(out);",
    ].map((x) => list.indexOf(x));
    assert.ok(
      at.every((n) => n >= 0),
      String(at),
    );
    assert.deepEqual(
      at,
      [...at].sort((x, y) => x - y),
    );
    assert.ok(!list.includes("idempotent"));
  });

  // ---- G20: a hand-written cache.ts the generator would overwrite --------------------------------

  const KEYSPACES = `import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";
import { cluster } from "../../lib/cache-cluster";
export const idempotencyStore = new StructKeyspace<{ key: string }, { body: string }>(cluster, {
  keyPattern: "neg/idem/:key",
  defaultExpiry: expireInHours(24),
});
`;
  test("G20: a hand-written cache.ts that holds only idempotencyStore is replaced, as before", () => {
    const g = refuse((t) => t, { extra: { "cache.ts": KEYSPACES } });
    assert.deepEqual(g.findings, []);
    assert.ok(g.files.some((f) => f.name === "cache.ts"));
  });

  test("G20: another export or another keyspace in a hand-written cache.ts is refused, naming it", () => {
    const other = `${KEYSPACES}export const jobInputs = new StructKeyspace<{ id: string }, { csv: string }>(cluster, {
  keyPattern: "neg/job-input/:id",
  defaultExpiry: expireInHours(24),
});
`;
    const g = assertRefused("G20", (t) => t, { extra: { "cache.ts": other } }, "jobInputs");
    assert.match(g.findings.find((f) => f.rule === "G20").fix, /its own file/);
    // a keyspace that is not exported counts too
    assertRefused(
      "G20",
      (t) => t,
      { extra: { "cache.ts": other.replace("export const jobInputs", "const jobInputs") } },
      "2 keyspaces",
    );
    // another exported helper is enough
    assertRefused(
      "G20",
      (t) => t,
      { extra: { "cache.ts": `${KEYSPACES}export const TTL = 5;\n` } },
      "TTL",
    );
    // a generated cache.ts is judged by --check (stale or edited), not by this rule
    const gen0 = refuse((t) => t);
    const generated = gen0.files.find((f) => f.name === "cache.ts").text;
    assert.deepEqual(
      refuse((t) => t, { extra: { "cache.ts": `${generated}export const TTL = 5;\n` } }).findings,
      [],
    );
  });

  test("a declaration that uses none of the G3 fields is the declaration it was: same files, same hash", () => {
    const g = gen((t) => t);
    assert.equal(g.hash, PLAIN.hash);
    assert.deepEqual(g.files, PLAIN.files);
  });
});

describe("step G3: the new fields through the split layout", () => {
  // a service that uses every G3 field, read inline, printed as files, read back: the same model and hash
  const everything = (t) =>
    swap(
      swap(
        swap(
          t,
          `      http: { method: "GET", path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view", scope: null },`,
          `      http: { method: "POST", path: "/neg/things/search", expose: true, auth: true, sensitive: true },\n      permission: { key: "structure.view", scope: null },\n      postReason: "the filter is a body, and nothing changes",`,
        ),
        `      idempotency: { op: "createThing" },\n      audit: { action: "thing.created" },\n      request: "Idem & ThingDraftWire",`,
        `      idempotency: { op: "createThing", key: "body" },\n      audit: null,\n      db: false,\n      request: "{ name: string; idempotencyKey: string }",`,
      ),
      `names: ["ThingDraftWire", "ThingWire"]`,
      `names: ["ThingWire"]`,
    );

  // the same, with a write that audits and announces (liveResource needs a live write, db: false an audit-less one)
  const live = (t) =>
    swap(
      t,
      `      idempotency: { op: "createThing" },\n      audit: { action: "thing.created" },\n      request: "Idem & ThingDraftWire",`,
      `      idempotency: { op: "createThing", key: "body" },\n      audit: { action: "thing.created" },\n      meta: { risk: "L2", live: true, resource: "things", liveResource: "thing" },\n      request: "{ name: string; idempotencyKey: string }",`,
    ).replace(`names: ["ThingDraftWire", "ThingWire"]`, `names: ["ThingWire"]`);

  const WORDS = [
    ["postReason:", "sensitive: true", 'key: "body"', "db: false"],
    ["liveResource:", 'key: "body"'],
  ];
  [everything, live].forEach((variant, n) =>
    test(`print and read back (${n ? "a live write" : "a read POST and a job-queueing write"}): the same canonical JSON and the same declaration hash`, () => {
      const g = refuse(variant);
      assert.deepEqual(
        g.findings.map((f) => `${f.rule}: ${f.message}`),
        [],
      );
      const model = g.declaration;
      const id = "academy/neg";
      const files = new Map();
      for (const e of model.endpoints) {
        const p = printEndpointFile(e, { serviceId: id, dir: layoutDir(e.kind, "folders") });
        files.set(p.path, p.text);
      }
      files.set("src/service.declaration.ts", printServiceFile(model, { serviceId: id }));
      // every new field is written in the file, not dropped
      const all = [...files.values()].join("\n");
      for (const w of WORDS[n]) assert.ok(all.includes(w), w);
      const back = readServiceFrom(ts, {
        dir: `services/${id}`,
        read: (rel) => files.get(rel),
        list: () => [...files.keys()].sort(),
        legacy: false,
      });
      assert.deepEqual(back.findings, []);
      assert.equal(canonicalJson(back.value), canonicalJson(model));
      assert.equal(declarationHash(hashModel(back.value)), g.hash);
    }),
  );

  test("the printed files are formatted: oxfmt leaves them as they are", () => {
    for (const variant of [everything, live]) {
      const g = refuse(variant);
      for (const e of g.declaration.endpoints) {
        const p = printEndpointFile(e, {
          serviceId: "academy/neg",
          dir: layoutDir(e.kind, "folders"),
          format: oxfmt,
        });
        assert.equal(oxfmt(`services/academy/neg/${p.path}`, p.text), p.text, p.path);
      }
    }
  });

  test("a split file refuses the same wrong values the inline form does", () => {
    const readFile = (text) =>
      readEndpointFile(ts, text, "actions/x.action.ts").findings.map((f) => f.message);
    // db is a key of an action file now, a made-up key is still not
    const action = (extra) =>
      `import { defineAction } from "../../../lib/kit/declaration";\nexport const x = defineAction({\n  key: "x.run",\n  doc: null,\n  endpoint: { method: "POST", path: "/x" },\n${extra}  handler: { file: "../x", export: "xHandler" },\n});\n`;
    assert.deepEqual(readFile(action(`  db: false,\n`)), []);
    assert.ok(
      readFile(action(`  postReason: "x",\n`)).some((m) => m.includes('unknown key "postReason"')),
    );
    assert.deepEqual(
      readEndpointFile(
        ts,
        `import { defineQuery } from "../../../lib/kit/declaration";\nexport const x = defineQuery({\n  key: "x.get",\n  doc: null,\n  endpoint: { method: "POST", path: "/x", sensitive: true },\n  postReason: "a body",\n  handler: { file: "../x", export: "xHandler" },\n});\n`,
        "queries/x.query.ts",
      ).findings,
      [],
    );
  });
});

// ---- check-3 hardening: ids, refs, overwrite, read-only --check, two processes ------------------

describe("the command line refuses what could write outside a service or over hand-written files", () => {
  const cli = (r, ...args) =>
    spawnSync(
      process.execPath,
      [join(here, "../../src/core/scripts/gen/gen-service.script.mjs"), "--root", r, ...args],
      {
        encoding: "utf8",
      },
    );
  /** A hash of every file under a folder, names and bytes, in a fixed order. */
  function treeHash(dir) {
    const h = createHash("sha256");
    const walkDir = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : 1,
      )) {
        const p = join(d, e.name);
        if (e.isDirectory()) walkDir(p);
        else h.update(`${p.slice(dir.length)}\0${readFileSync(p)}\0`);
      }
    };
    walkDir(dir);
    return h.digest("hex");
  }

  test("a service id that is not <area>/<name> is refused before any path is built", () => {
    const r = goodRoot();
    const before = treeHash(r);
    for (const id of [
      "../../x",
      "/abs/x",
      "a/b/c",
      "Academy/Widgets",
      "academy",
      "academy/",
      "a b/c",
    ]) {
      for (const args of [[id], [id, "--check"], [id, "--surface"]]) {
        const x = cli(r, ...args);
        assert.equal(x.status, 2, `${args.join(" ")}: ${x.stdout}${x.stderr}`);
        assert.match(x.stderr, /is refused/, args.join(" "));
      }
    }
    assert.equal(treeHash(r), before, "nothing was written anywhere");
  });

  test("--ref that starts with a dash is refused", () => {
    const x = cli(goodRoot(), "academy/widgets", "--surface", "--ref", "--output=x");
    assert.equal(x.status, 2, x.stdout + x.stderr);
    const y = cli(goodRoot(), "academy/widgets", "--surface", "--ref", "-x");
    assert.equal(y.status, 2, y.stdout + y.stderr);
    assert.match(y.stderr, /does not start with a dash/);
  });

  test("writing over a hand-written file needs --adopt; a generated one never does", () => {
    const r = goodRoot();
    const db = join(r, "services/academy/widgets/src/database/database.ts");
    put(
      r,
      "services/academy/widgets/src/database/database.ts",
      "// hand-written\nexport const db = 1;\n",
    );
    let x = cli(r, "academy/widgets");
    assert.equal(x.status, 2, x.stdout + x.stderr);
    assert.match(x.stderr, /database\.ts is hand-written/);
    assert.match(x.stderr, /--adopt/);
    assert.equal(read(db), "// hand-written\nexport const db = 1;\n", "the file is unchanged");
    x = cli(r, "academy/widgets", "--adopt");
    assert.equal(x.status, 0, x.stderr);
    assert.match(
      read(db),
      /^\/\/ GENERATED by pnpm academorix gen service from src\/service\.declaration\.ts\./,
    );
    x = cli(r, "academy/widgets");
    assert.equal(x.status, 0, "a second write over generated files needs no flag: " + x.stderr);
  });

  test("a hand-written api.ts with an endpoint the declaration does not generate is refused, even with --adopt", () => {
    const r = goodRoot();
    const api = join(r, "services/academy/widgets/src/modules/widgets/actions/api.action.ts");
    const handWrittenApi = `import { api } from "encore.dev/api";\nexport const stray = api({ expose: false, method: "GET", path: "/stray" }, async () => ({}));\n`;
    put(r, "services/academy/widgets/src/modules/widgets/actions/api.action.ts", handWrittenApi);
    for (const args of [[], ["--adopt"]]) {
      const x = cli(r, "academy/widgets", ...args);
      assert.equal(x.status, 1, args.join(" ") + x.stdout + x.stderr);
      assert.match(
        x.stdout + x.stderr,
        /api\.action\.ts:\d+: api\(\) export stray is hand-written/,
      );
      assert.equal(read(api), handWrittenApi, "the file is unchanged");
    }
    // an api.ts whose endpoints are all declared is the pre-conversion state: --adopt writes it, a bare write refuses
    put(
      r,
      "services/academy/widgets/src/modules/widgets/actions/api.action.ts",
      "// hand-written, no endpoints left\nexport {};\n",
    );
    let x = cli(r, "academy/widgets");
    assert.equal(x.status, 2, x.stdout + x.stderr);
    assert.match(x.stderr, /api\.action\.ts is hand-written/);
    x = cli(r, "academy/widgets", "--adopt");
    assert.equal(x.status, 0, x.stdout + x.stderr);
  });

  test("--check changes no file, whatever it finds", () => {
    const r = goodRoot();
    assert.equal(cli(r, "academy/widgets").status, 0);
    const db = join(r, "services/academy/widgets/src/database/database.ts");
    writeFileSync(db, `${read(db)}// edited\n`);
    rmSync(join(r, "services/academy/widgets/src/infra/cache.ts"));
    const before = treeHash(join(r, "services"));
    const x = cli(r, "academy/widgets", "--check");
    assert.equal(x.status, 1, x.stdout + x.stderr);
    assert.match(x.stdout, /hand-edited/);
    assert.match(x.stdout, /missing/);
    assert.equal(treeHash(join(r, "services")), before, "--check wrote nothing");
  });

  test("two separate processes write byte-identical files", () => {
    const a = goodRoot();
    const b = goodRoot();
    assert.equal(cli(a, "--all").status, 0);
    assert.equal(cli(b, "--all").status, 0);
    assert.equal(treeHash(join(a, "services")), treeHash(join(b, "services")));
  });
});

describe("check-3 finding 3: the fields of generated topics, subscriptions and crons are typed", () => {
  const WIDGETS = "academy/widgets";
  const editWidgets = (from, to) => {
    const r = goodRoot();
    const f = join(r, `services/${WIDGETS}/src/service.declaration.ts`);
    const text = read(f);
    assert.ok(text.includes(from), `the fixture has ${from}`);
    writeFileSync(f, text.replace(from, to));
    return generate({ root: r, id: WIDGETS, ts });
  };
  const refused = (x, word) => {
    assert.deepEqual(x.files, [], word);
    assert.ok(
      x.findings.some((f) => f.message.includes(word)),
      `${word}: ${x.findings.map((f) => f.message).join(" | ")}`,
    );
  };

  test("ackDeadline is a duration; maxConcurrency a whole number of 1 or more", () => {
    for (const bad of [`"soon"`, `"10"`, "60", `""`])
      refused(editWidgets(`ackDeadline: "60s"`, `ackDeadline: ${bad}`), "ackDeadline");
    assert.deepEqual(editWidgets(`ackDeadline: "60s"`, `ackDeadline: "2m"`).findings, []);
    for (const bad of ["0", "-1", "1.5", `"4"`, "null"])
      refused(editWidgets("maxConcurrency: 4", `maxConcurrency: ${bad}`), "maxConcurrency");
    assert.deepEqual(editWidgets("maxConcurrency: 4", "maxConcurrency: 8").findings, []);
  });

  test("a topic's delivery is one of Encore's two guarantees", () => {
    const from = `export: "widgetArchived",`;
    for (const bad of [`"twice"`, `"AT-LEAST-ONCE"`, "1"])
      refused(editWidgets(from, `${from} delivery: ${bad},`), "delivery");
    for (const ok of ["at-least-once", "exactly-once"]) {
      const x = editWidgets(from, `${from} delivery: "${ok}",`);
      assert.deepEqual(x.findings, [], ok);
      assert.match(
        x.files.find((f) => f.name === "topics.ts").text,
        new RegExp(`deliveryGuarantee: "${ok}"`),
      );
    }
  });

  test("a cron's every is a duration; its schedule has exactly five fields", () => {
    for (const bad of [`"hourly"`, `"1"`, `"1 h"`])
      refused(editWidgets(`every: "1h"`, `every: ${bad}`), "every");
    for (const bad of [`"0 * * *"`, `"0 * * * * *"`, `""`])
      refused(editWidgets(`every: "1h"`, `schedule: ${bad}`), "schedule");
    assert.deepEqual(editWidgets(`every: "1h"`, `schedule: "0 * * * *"`).findings, []);
  });

  test("an export or a resource name used twice is refused", () => {
    refused(editWidgets(`export: "_sweep"`, `export: "widgetArchived"`), "already used");
    refused(editWidgets(`export: "_onWidgetChange"`, `export: "_sweep"`), "already used");
  });
});

// ---- task G: what the generator needs for NEW services ---------------------------------------------
// (a) a write with no key and no audit, (b) internal endpoints and cron targets (`expose: false`), (c) the
// tags `writes-as-caller` and `operator-system`, (d) generated topics written to a named file. Every field
// is optional and written into the model only when a declaration writes it, so a declaration without them
// hashes and generates exactly as before (the twelve converted services stay byte-identical: see the
// `--all --check` proof in the lane's hand-over, and the fixtures above).

describe("task G: new-service needs (keyless writes, internal endpoints, tags, topic files)", () => {
  const LIST_HTTP = `      http: { method: "GET", path: "/neg/things", expose: true, auth: true },`;
  const CREATE_KEYED = `      idempotency: { op: "createThing" },\n      audit: { action: "thing.created" },\n      request: "Idem & ThingDraftWire",`;
  const PUT_TOUCH = `{ method: "PUT", path: "/neg/things/touch", expose: true, auth: true }`;

  const gen = (mutate, opts) => {
    const g = refuse(mutate, opts);
    assert.deepEqual(
      g.findings.map((f) => `${f.rule}: ${f.message}`),
      [],
    );
    return g;
  };
  const file = (g, name) => g.files.find((f) => f.name === name)?.text;
  const apiOf = (mutate, opts) => file(gen(mutate, opts), "api.ts");
  const slice = (api, name) => {
    const from = api.indexOf(`export const ${name} =`);
    assert.ok(from >= 0, `${name} not in api.ts`);
    const next = api.indexOf("\nexport const ", from + 1);
    return api.slice(from, next < 0 ? undefined : next);
  };
  const flat = (text) =>
    text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/, \)/g, ")").replace(/, \}/g, " }");
  /** The words appear in this order in the text. */
  const inOrder = (text, words) => {
    const at = words.map((w) => text.indexOf(w));
    assert.ok(
      at.every((i) => i >= 0) && at.every((i, k) => k === 0 || i > at[k - 1]),
      `${words.join(" < ")} in ${text}`,
    );
  };
  const rejects = (mutate, includes, rule, opts = {}) =>
    assertRefused(rule, mutate, opts, includes);

  /** The base's write with no key and no audit (`extra` goes before the request). */
  const KEYLESS =
    (extra = "") =>
    (t) =>
      swap(
        t,
        CREATE_KEYED,
        `      idempotency: null,\n      audit: null,\n${extra}      request: "ThingDraftWire",`,
      );
  /** A second write added to the base, so the keyed `createThing` stays beside it. */
  const addTouch =
    (fields, http = PUT_TOUCH, perm = `{ key: "structure.edit", scope: null }`) =>
    (t) =>
      swap(
        t,
        `  ],\n  handWritten:`,
        `    {\n      kind: "action",\n      name: "touchThing",\n      doc: null,\n      http: ${http},\n      permission: ${perm},\n${fields}\n      response: "ThingWire",\n      typeImports: [{ from: "./wire", names: ["ThingWire"] }],\n      handler: { file: "./things", export: "createThingHandler" },\n    },\n  ],\n  handWritten:`,
      );
  const NO_KEY_NO_REQUEST = `      idempotency: null,\n      audit: null,\n      request: null,`;
  const PLAIN = gen((t) => t);

  /** Print every endpoint as a file, read the folder back: the same canonical JSON and hash. */
  function roundTrip(variant) {
    const g = gen(variant);
    const model = g.declaration;
    const id = "academy/neg";
    const files = new Map();
    for (const e of model.endpoints) {
      const p = printEndpointFile(e, { serviceId: id, dir: layoutDir(e.kind, "folders") });
      files.set(p.path, p.text);
    }
    files.set("src/service.declaration.ts", printServiceFile(model, { serviceId: id }));
    const back = readServiceFrom(ts, {
      dir: `services/${id}`,
      read: (rel) => files.get(rel),
      list: () => [...files.keys()].sort(),
      legacy: false,
    });
    assert.deepEqual(back.findings, []);
    assert.equal(canonicalJson(back.value), canonicalJson(model));
    assert.equal(declarationHash(hashModel(back.value)), g.hash);
    return { g, files, text: [...files.values()].join("\n"), back };
  }
  const endpointFile = (kind, body) =>
    `import { define${kind === "query" ? "Query" : "Action"} } from "../../../lib/kit/declaration";\nexport const x = define${kind === "query" ? "Query" : "Action"}({\n  key: "x.${kind === "query" ? "get" : "run"}",\n  doc: null,\n${body}  handler: { file: "../x", export: "xHandler" },\n});\n`;
  const readFile = (kind, body) =>
    readEndpointFile(ts, endpointFile(kind, body), `${kind}s/x.${kind}.ts`);

  // ---- (a) idempotency: null with audit: null -------------------------------------------------

  test("(a) a keyless write: guard, caller, permission, one tenant transaction; no replay, no audit", () => {
    const api = apiOf(KEYLESS());
    const create = flat(slice(api, "createThing"));
    inOrder(create, [
      "guard(async () =>",
      "const a = tenantCaller();",
      `requirePermission(a, "structure.edit", null);`,
      "const orm = await getOrm();",
      "return withTenant(orm, a, (em) => createThingHandler({ a, em }, req));",
    ]);
    assert.ok(!/idempot|recordAudit/.test(api), "no replay and no recorder anywhere in api.ts");
    // the request is the plain type, and nothing of the keyed form is left in the wrapper
    assert.match(create, /async \(req: ThingDraftWire\): Promise<ThingWire> =>/);
    assert.ok(!create.includes("Idem") && !create.includes("done"));
  });

  test("(a) beside a keyed write: that wrapper is unchanged, the keyless one has no replay", () => {
    const api = apiOf(addTouch(NO_KEY_NO_REQUEST));
    assert.equal(
      slice(api, "createThing"),
      slice(PLAIN.files.find((f) => f.name === "api.ts").text, "createThing"),
    );
    for (const w of ["idempotent", "idempotencyActor", "idempotencyStore", "recordAudit"])
      assert.match(
        api,
        new RegExp(`import[^;]*\\b${w}\\b`),
        `${w} is still imported by the keyed write`,
      );
    const touch = flat(slice(api, "touchThing"));
    // request: null: no parameter and no `req` argument
    assert.match(touch, /async \(\): Promise<ThingWire> =>/);
    inOrder(touch, [
      "const a = tenantCaller();",
      `requirePermission(a, "structure.edit", null);`,
      "const orm = await getOrm();",
      "return withTenant(orm, a, (em) => createThingHandler({ a, em }));",
    ]);
    assert.ok(!/idempotent\(|recordAudit\(|done/.test(touch));
  });

  test("(a) permission as declared (a member, a scope hook, anyGranted), prepare as declared, finish after the transaction", () => {
    const member = flat(
      slice(apiOf(addTouch(NO_KEY_NO_REQUEST, PUT_TOUCH, `"member"`)), "touchThing"),
    );
    assert.ok(!member.includes("requirePermission(a"), "a member's write has no permission line");
    const any = flat(
      slice(
        apiOf(
          addTouch(NO_KEY_NO_REQUEST, PUT_TOUCH, `{ key: "structure.edit", scope: "anyGranted" }`),
        ),
        "touchThing",
      ),
    );
    assert.match(any, /a\.grantedPaths\.some\(\(p\) => can\(a, "structure\.edit", p\)\)/);
    const scoped = flat(
      slice(
        apiOf(
          addTouch(
            NO_KEY_NO_REQUEST,
            PUT_TOUCH,
            `{ key: "structure.edit", scope: { from: { file: "./things", export: "thingRoot" } } }`,
          ),
        ),
        "touchThing",
      ),
    );
    inOrder(scoped, [
      "const scope = thingRoot(a);",
      `requirePermission(a, "structure.edit", scope);`,
    ]);
    // prepare (after the permission, before the connection) reaches the handler as `prepared`
    const prepared = flat(
      slice(
        apiOf(KEYLESS(`      prepare: { file: "./things", export: "prepareThingDraft" },\n`)),
        "createThing",
      ),
    );
    inOrder(prepared, [
      `requirePermission(a, "structure.edit", null);`,
      "const prepared = prepareThingDraft(req);",
      "const orm = await getOrm();",
      "createThingHandler({ a, em }, req, prepared)",
    ]);
    // prepare with phase beforePermission, as declared
    const early = flat(
      slice(
        apiOf(
          KEYLESS(
            `      prepare: { file: "./things", export: "prepareThingDraft", phase: "beforePermission" },\n`,
          ),
        ),
        "createThing",
      ),
    );
    inOrder(early, [
      "const prepared = prepareThingDraft(req);",
      `requirePermission(a, "structure.edit", null);`,
    ]);
    // finish runs after the transaction has closed
    const fin = flat(
      slice(
        apiOf(KEYLESS(`      finish: { file: "./things", export: "finishThing" },\n`)),
        "createThing",
      ),
    );
    inOrder(fin, [
      "const orm = await getOrm();",
      "const out = await withTenant(orm, a, (em) => createThingHandler({ a, em }, req));",
      "return finishThing(out);",
    ]);
  });

  test("(a) a null idempotency with an audit stays refused; one without audit is allowed only for an action", () => {
    rejects(
      (t) => swap(t, `      idempotency: { op: "createThing" },`, `      idempotency: null,`),
      "a write that records an audit line needs idempotency",
      "G1",
    );
    // the error names the way out
    const g = refuse((t) =>
      swap(t, `      idempotency: { op: "createThing" },`, `      idempotency: null,`),
    );
    assert.ok(g.findings.some((f) => /idempotency: null goes with audit: null/.test(f.message)));
    // absent is still refused (never defaulted), and now says what is allowed
    rejects(
      (t) => swap(t, `      idempotency: { op: "createThing" },\n`, ""),
      "idempotency: null together with audit: null",
      "G1",
    );
    // a query has no idempotency key at all, null included
    rejects(
      (t) =>
        swap(
          t,
          `      permission: { key: "structure.view", scope: null },`,
          `      permission: { key: "structure.view", scope: null },\n      idempotency: null,`,
        ),
      'unknown key "idempotency"',
      "shape",
    );
  });

  test("(a) a keyless write carries no key in its request, and has no db: false, before, afterCommit or live notice", () => {
    for (const bad of [
      `"Idem & ThingDraftWire"`,
      `"{ name: string; idempotencyKey: string }"`,
      `"{ name: string; idempotencyKey?: Header<\\"Idempotency-Key\\"> }"`,
    ])
      rejects(
        (t) => swap(KEYLESS()(t), `request: "ThingDraftWire"`, `request: ${bad}`),
        "carries no idempotency key",
        "G1",
      );
    // a named interface that declares the key: read from the folder
    rejects(
      (t) =>
        swap(
          swap(KEYLESS()(t), `request: "ThingDraftWire"`, `request: "ThingKeyedWire"`),
          `names: ["ThingDraftWire", "ThingWire"]`,
          `names: ["ThingKeyedWire", "ThingWire"]`,
        ),
      "declares idempotencyKey, and the write has idempotency: null",
      "G1",
    );
    // a named interface without a key is fine
    assert.deepEqual(refuse(KEYLESS()).findings, []);
    rejects(
      KEYLESS(`      db: false,\n`),
      "db: false is not supported with idempotency: null",
      "shape",
    );
    rejects(
      KEYLESS(`      before: { file: "./things", export: "beforeThing" },\n`),
      "before runs inside the replay, and idempotency: null has none",
      "shape",
    );
    rejects(
      KEYLESS(`      afterCommit: { file: "./things", export: "afterThingCommit" },\n`),
      "a write with audit: null has none",
      "shape",
    );
    rejects(
      KEYLESS(`      meta: { risk: "L2", live: true, resource: "things" },\n`),
      "answers the response itself",
      "shape",
    );
    // a keyless write with a request of null needs its prepare to take the caller
    rejects(
      addTouch(
        `      idempotency: null,\n      audit: null,\n      prepare: { file: "./things", export: "prepareThingDraft" },\n      request: null,`,
      ),
      "prepare reads the request, but request is null",
      "shape",
    );
    assert.deepEqual(
      refuse(
        addTouch(
          `      idempotency: null,\n      audit: null,\n      prepare: { file: "./things", export: "prepareThingForCaller", caller: true, async: true },\n      request: null,`,
        ),
      ).findings,
      [],
    );
  });

  test("(a) the service needs its idempotency keyspace only while some write has a key", () => {
    const noKeyspace = (t) =>
      swap(KEYLESS()(t), `  idempotency: { keyspace: "idempotencyStore", hours: 24 },\n`, "");
    const g = gen(noKeyspace);
    assert.ok(!g.files.some((f) => f.name === "cache.ts"), "no keyspace is written");
    assert.ok(!/cache/.test(file(g, "api.ts")), "and api.ts imports none");
    rejects(
      (t) => swap(t, `  idempotency: { keyspace: "idempotencyStore", hours: 24 },\n`, ""),
      "a write needs idempotency",
      "shape",
    );
    // a keyed write added back needs it again
    rejects(
      (t) =>
        addTouch(`      idempotency: { op: "touch" },\n      audit: null,\n      request: "Idem",`)(
          noKeyspace(t),
        ),
      "a write needs idempotency",
      "shape",
    );
  });

  test("(a) the hash changes with the field, and a declaration without it hashes as before", () => {
    const keyless = gen(KEYLESS());
    assert.notEqual(keyless.hash, PLAIN.hash);
    assert.equal(gen(KEYLESS()).hash, keyless.hash);
    // the model of a keyed write has no `null` where the field was never written
    assert.ok(PLAIN.declaration.endpoints.every((e) => e.idempotency !== null));
    assert.equal(canonicalJson(PLAIN.declaration).includes('"idempotency":null'), false);
    assert.equal(canonicalJson(keyless.declaration).includes('"idempotency":null'), true);
  });

  test("(a) split layout: idempotency: null and audit: null are written in the file and read back", () => {
    const rt = roundTrip(addTouch(NO_KEY_NO_REQUEST));
    assert.match(
      rt.files.get("actions/touch-thing.action.ts"),
      /idempotency: null,\s+audit: null,/,
    );
    const touch = rt.back.value.endpoints.find((e) => e.name === "touchThing");
    assert.equal(touch.idempotency, null);
    assert.equal(touch.audit, null);
    assert.equal(touch.request, null);
    // the other write keeps its key
    assert.deepEqual(rt.back.value.endpoints.find((e) => e.name === "createThing").idempotency, {
      op: "createThing",
    });
    // the printed file is what oxfmt leaves
    const e = rt.g.declaration.endpoints.find((x) => x.name === "touchThing");
    const p = printEndpointFile(e, { serviceId: "academy/neg", dir: "actions", format: oxfmt });
    assert.equal(oxfmt("services/academy/neg/actions/touch-thing.action.ts", p.text), p.text);
  });

  test("(a) split layout: a key is added to the model only when the file writes it", () => {
    const action = (fields) =>
      readFile(
        "action",
        `  endpoint: { method: "POST", path: "/x" },\n  permission: "member",\n${fields}  input: null,\n  output: "{ ok: boolean }",\n  typeImports: [],\n`,
      );
    const keyless = action(`  idempotency: null,\n  audit: null,\n`);
    assert.deepEqual(keyless.findings, []);
    assert.equal(keyless.endpoint.idempotency, null);
    assert.ok("idempotency" in keyless.endpoint && "audit" in keyless.endpoint);
    const keyed = action(`  idempotency: { op: "x" },\n  audit: null,\n`);
    assert.deepEqual(keyed.endpoint.idempotency, { op: "x" });
    const absent = action(`  audit: null,\n`);
    assert.ok(!("idempotency" in absent.endpoint), "an absent key stays absent, never null");
    assert.ok(!canonicalJson(absent.endpoint).includes('"idempotency"'));
  });

  // ---- (b) expose: false, with auth true, false or absent --------------------------------------

  const LIST_PERM = `      permission: { key: "structure.view", scope: null },`;
  /** An internal endpoint with no session (auth false or absent) has no caller: permission "none". */
  const HTTP = (http) => (t) => {
    const swapped = swap(t, LIST_HTTP, `      http: ${http},`);
    return /expose: false/.test(http) && !/auth: true/.test(http)
      ? swap(swapped, LIST_PERM, `      permission: "none",`)
      : swapped;
  };
  const optionsOf = (api, name) => flat(slice(api, name)).match(/= api\(\{ ([^}]*) \}/)?.[1];

  test("(b) expose: false is written exactly as declared, with auth true, false or absent", () => {
    for (const [http, written] of [
      [
        `{ method: "GET", path: "/neg/things", expose: false, auth: true }`,
        `expose: false, auth: true, method: "GET", path: "/neg/things"`,
      ],
      [
        `{ method: "GET", path: "/neg/things", expose: false, auth: false }`,
        `expose: false, auth: false, method: "GET", path: "/neg/things"`,
      ],
      [
        `{ method: "GET", path: "/neg/things", expose: false }`,
        `expose: false, method: "GET", path: "/neg/things"`,
      ],
    ]) {
      const api = apiOf(HTTP(http));
      assert.equal(optionsOf(api, "listThings"), written, http);
      // the other endpoint is untouched
      assert.equal(
        optionsOf(api, "createThing"),
        `expose: true, auth: true, method: "POST", path: "/neg/things", sensitive: true`,
      );
    }
  });

  test("(b) an internal write, with tags and sensitive, after the path as before", () => {
    const api = apiOf(
      addTouch(
        NO_KEY_NO_REQUEST,
        `{ method: "PUT", path: "/neg/things/touch", expose: false, auth: true, tags: ["writes-as-caller"], sensitive: true }`,
      ),
    );
    assert.equal(
      optionsOf(api, "touchThing"),
      `expose: false, auth: true, method: "PUT", path: "/neg/things/touch", tags: ["writes-as-caller"], sensitive: true`,
    );
    // an internal keyed write with an audit is still a keyed write
    const keyed = apiOf((t) =>
      swap(
        t,
        `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.edit"`,
        `path: "/neg/things", expose: false, auth: true },\n      permission: { key: "structure.edit"`,
      ),
    );
    assert.equal(
      optionsOf(keyed, "createThing"),
      `expose: false, auth: true, method: "POST", path: "/neg/things"`,
    );
    assert.match(flat(slice(keyed, "createThing")), /idempotent\(/);
  });

  test("(b) only literal booleans; expose: true still needs auth: true", () => {
    const refusedHttp = (http, includes = "an exposed endpoint is expose: true, auth: true") =>
      rejects(HTTP(http), includes, "G4");
    // exposed: auth must be true, expose must be a boolean
    refusedHttp(`{ method: "GET", path: "/neg/things", expose: true, auth: false }`);
    refusedHttp(`{ method: "GET", path: "/neg/things", expose: true }`);
    refusedHttp(`{ method: "GET", path: "/neg/things", auth: true }`);
    refusedHttp(`{ method: "GET", path: "/neg/things" }`);
    for (const bad of [`"false"`, `0`, `null`, `1`, `"no"`])
      refusedHttp(`{ method: "GET", path: "/neg/things", expose: ${bad}, auth: true }`);
    // internal: auth is true, false or absent
    for (const bad of [`"false"`, `0`, `null`, `1`, `"yes"`])
      refusedHttp(
        `{ method: "GET", path: "/neg/things", expose: false, auth: ${bad} }`,
        "http.auth is true, false or absent",
      );
    // not a literal at all
    const g = refuse(HTTP(`{ method: "GET", path: "/neg/things", expose: !true, auth: true }`));
    assert.deepEqual(g.files, []);
    assert.ok(g.findings.some((f) => f.rule === "G8"));
  });

  test("(b) the surface lists each internal endpoint's options as written", () => {
    for (const [http, expected] of [
      [
        `{ method: "GET", path: "/neg/things", expose: false, auth: true }`,
        { expose: false, auth: true, method: "GET", path: "/neg/things" },
      ],
      [
        `{ method: "GET", path: "/neg/things", expose: false, auth: false }`,
        { expose: false, auth: false, method: "GET", path: "/neg/things" },
      ],
      [
        `{ method: "GET", path: "/neg/things", expose: false }`,
        { expose: false, method: "GET", path: "/neg/things" },
      ],
    ]) {
      const s = surfaceOf(ts, [{ name: "api.ts", text: apiOf(HTTP(http)) }]);
      const e = s.endpoints.find((x) => x.export === "listThings");
      assert.deepEqual(e.options, expected, http);
      assert.ok(!s.endpoints.some((x) => x.export === "listThings" && x.options.expose === true));
    }
    // a change of exposure is a change of surface
    const exposed = renderSurface(surfaceOf(ts, [{ name: "api.ts", text: file(PLAIN, "api.ts") }]));
    const internal = renderSurface(
      surfaceOf(ts, [
        {
          name: "api.ts",
          text: apiOf(HTTP(`{ method: "GET", path: "/neg/things", expose: false }`)),
        },
      ]),
    );
    assert.notEqual(exposed, internal);
  });

  test("(b) the hash changes with the exposure; the files outside api.ts do not", () => {
    const internal = gen(HTTP(`{ method: "GET", path: "/neg/things", expose: false }`));
    const withAuth = gen(
      HTTP(`{ method: "GET", path: "/neg/things", expose: false, auth: false }`),
    );
    assert.notEqual(internal.hash, PLAIN.hash);
    assert.notEqual(internal.hash, withAuth.hash);
    const body = (g, n) => file(g, n).split("\n").slice(2).join("\n");
    for (const n of ["db.ts", "orm.ts", "cache.ts", "audit-publish.ts", "erasure.ts"])
      assert.equal(body(internal, n), body(PLAIN, n), n);
  });

  test("(b) split layout: expose: false (and auth) is written in the file and read back; auth is added only when written", () => {
    const rt = roundTrip(
      addTouch(
        NO_KEY_NO_REQUEST,
        `{ method: "PUT", path: "/neg/things/touch", expose: false, auth: false }`,
        `"none"`,
      ),
    );
    assert.match(
      rt.files.get("actions/touch-thing.action.ts"),
      /endpoint: \{[^}]*expose: false, auth: false/,
    );
    const touch = rt.back.value.endpoints.find((e) => e.name === "touchThing");
    assert.deepEqual(touch.http, {
      method: "PUT",
      path: "/neg/things/touch",
      expose: false,
      auth: false,
    });
    const noAuth = roundTrip(
      addTouch(
        NO_KEY_NO_REQUEST,
        `{ method: "PUT", path: "/neg/things/touch", expose: false }`,
        `"none"`,
      ),
    );
    assert.deepEqual(noAuth.back.value.endpoints.find((e) => e.name === "touchThing").http, {
      method: "PUT",
      path: "/neg/things/touch",
      expose: false,
    });
    assert.ok(
      !/auth/.test(noAuth.files.get("actions/touch-thing.action.ts")),
      "no auth is invented",
    );
    // an exposed endpoint's file writes neither, and the model still gets expose: true, auth: true
    const list = noAuth.files.get("queries/list-things.query.ts");
    assert.ok(!/expose|auth/.test(list));
    assert.deepEqual(noAuth.back.value.endpoints.find((e) => e.name === "listThings").http, {
      method: "GET",
      path: "/neg/things",
      expose: true,
      auth: true,
    });
    // both kinds
    const q = roundTrip(HTTP(`{ method: "GET", path: "/neg/things", expose: false, auth: true }`));
    assert.deepEqual(q.back.value.endpoints.find((e) => e.name === "listThings").http, {
      method: "GET",
      path: "/neg/things",
      expose: false,
      auth: true,
    });
  });

  test("(b) split layout: what a file may write under endpoint", () => {
    const q = (endpoint) =>
      readFile(
        "query",
        `  endpoint: ${endpoint},\n  permission: "member",\n  input: null,\n  output: "{ ok: boolean }",\n  typeImports: [],\n`,
      );
    const msgs = (r) => r.findings.map((f) => `${f.rule}: ${f.message}`);
    assert.deepEqual(q(`{ method: "GET", path: "/x", expose: false }`).endpoint.http, {
      method: "GET",
      path: "/x",
      expose: false,
    });
    assert.deepEqual(q(`{ method: "GET", path: "/x", expose: false, auth: true }`).endpoint.http, {
      method: "GET",
      path: "/x",
      expose: false,
      auth: true,
    });
    // `expose: true` is never written (it is the default), nor any other value
    for (const bad of [`true`, `"false"`, `0`, `null`])
      assert.ok(
        msgs(q(`{ method: "GET", path: "/x", expose: ${bad} }`)).some(
          (m) => m.startsWith("G4") && m.includes("endpoint.expose is written only as false"),
        ),
        bad,
      );
    // `auth` goes only with `expose: false`
    assert.ok(
      msgs(q(`{ method: "GET", path: "/x", auth: true }`)).some(
        (m) => m.startsWith("G4") && m.includes("endpoint.auth is written only with expose: false"),
      ),
    );
    // a non-boolean auth passes the file reader and is refused by the declaration check, as inline
    const r = q(`{ method: "GET", path: "/x", expose: false, auth: "yes" }`);
    assert.deepEqual(r.findings, []);
    assert.equal(r.endpoint.http.auth, "yes");
  });

  // ---- (c) the tags writes-as-caller and operator-system ----------------------------------------

  const TAGS = (tags) => (t) =>
    swap(
      t,
      `path: "/neg/things", expose: true, auth: true },\n      permission: { key: "structure.view"`,
      `path: "/neg/things", expose: true, auth: true, tags: ${tags} },\n      permission: { key: "structure.view"`,
    );

  test("(c) writes-as-caller and operator-system are accepted, written in the declared order", () => {
    for (const tags of [
      `["writes-as-caller"]`,
      `["operator-system"]`,
      `["operator-system", "writes-as-caller"]`,
      `["financial", "writes-as-caller", "safety-read"]`,
    ]) {
      const api = apiOf(TAGS(tags));
      assert.match(
        flat(slice(api, "listThings")),
        new RegExp(`tags: ${tags.replace(/[[\]]/g, "\\$&")}`),
        tags,
      );
      assert.ok(!slice(api, "createThing").includes("tags"), "the other endpoint carries none");
    }
    // on an internal write, the case the middleware exists for
    assert.match(
      flat(
        slice(
          apiOf(
            addTouch(
              NO_KEY_NO_REQUEST,
              `{ method: "PUT", path: "/neg/things/touch", expose: false, auth: true, tags: ["writes-as-caller"] }`,
            ),
          ),
          "touchThing",
        ),
      ),
      /expose: false, auth: true, method: "PUT", path: "\/neg\/things\/touch", tags: \["writes-as-caller"\]/,
    );
  });

  test("(c) a misspelt, repeated or other tag is still refused", () => {
    for (const bad of [
      `["writes_as_caller"]`,
      `["Writes-As-Caller"]`,
      `["operator_system"]`,
      `["operator"]`,
      `["writes-as-caller", "writes-as-caller"]`,
      `["operator-system", "operator-system"]`,
      `[]`,
      `"operator-system"`,
    ])
      rejects(TAGS(bad), "http.tags", "G4");
  });

  test("(c) the generator's tag words are the words the middlewares read", () => {
    const lib = (f) => read(join(root, "services/platform/service-kit", f));
    const words = (text) =>
      new Map(
        [...text.matchAll(/export const ([A-Z_]+) = "([a-z-]+)";/g)].map((m) => [m[1], m[2]]),
      );
    const exported = new Map([
      ...words(lib("read-only.ts")),
      ...words(lib("read-only-auth-rule.ts")),
      ...words(lib("support-access.ts")),
    ]);
    for (const name of [
      "SAFETY_ALWAYS",
      "SAFETY_READ",
      "FINANCIAL_TAG",
      "WRITES_AS_CALLER",
      "OPERATOR_SYSTEM_TAG",
    ])
      assert.ok(exported.has(name), `${name} is exported by services/platform/service-kit`);
    const tags = [
      ...new Set(
        [
          "SAFETY_ALWAYS",
          "SAFETY_READ",
          "FINANCIAL_TAG",
          "WRITES_AS_CALLER",
          "OPERATOR_SYSTEM_TAG",
        ].map((n) => exported.get(n)),
      ),
    ];
    for (const w of tags) {
      // accepted by the generator ...
      assert.deepEqual(refuse(TAGS(`["${w}"]`)).findings, [], w);
    }
    // ... and the internal-write middleware matches the same literal (Encore reads tags statically)
    assert.match(lib("read-only.ts"), /target: \{ tags: \["writes-as-caller"\] \}/);
  });

  // ---- (d) generated.topics[].file --------------------------------------------------------------

  const topic = (name, exp, fileName) =>
    `      { name: "${name}", export: "${exp}", payload: "ThingWire", version: 1, typeImports: [{ from: "./wire", names: ["ThingWire"] }]${fileName === undefined ? "" : `, file: ${JSON.stringify(fileName.replace(/^\.\//, "./infra/"))}`} },`;
  const TOPICS =
    (...list) =>
    (t) =>
      swap(
        t,
        `  handWritten:`,
        `  generated: {\n    topics: [\n${list.join("\n")}\n    ],\n  },\n  handWritten:`,
      );
  const names = (g) => g.files.map((f) => f.name);

  test("(d) a topic with no file is written to topics.ts, byte for byte as before", () => {
    const g = gen(TOPICS(topic("thing-changed", "thingChanged")));
    assert.ok(names(g).includes("topics.ts") && !names(g).includes("src/infra/events.ts"));
    assert.match(
      file(g, "topics.ts"),
      /export const thingChanged = new Topic<ThingWire>\("thing-changed", \{\n {2}deliveryGuarantee: "at-least-once",\n\}\);/,
    );
    // `./topics` named explicitly is the same file
    const same = gen(TOPICS(topic("thing-changed", "thingChanged", "./topics")));
    assert.deepEqual(names(same), names(g));
    const body = (x) => file(x, "topics.ts").split("\n").slice(2).join("\n");
    assert.equal(body(same), body(g));
  });

  test("(d) a named file holds the topic, is generated (header), and is the only topics file", () => {
    const g = gen(TOPICS(topic("thing-changed", "thingChanged", "./events")));
    assert.ok(names(g).includes("src/infra/events.ts") && !names(g).includes("topics.ts"));
    const events = file(g, "src/infra/events.ts");
    assert.ok(events.startsWith(header(g.hash)));
    assert.equal(headerHash(events), g.hash);
    assert.match(events, /import type \{ ThingWire \} from "\.\.\/wire";/);
    assert.match(events, /export const thingChanged = new Topic<ThingWire>\("thing-changed"/);
    assert.notEqual(g.hash, gen(TOPICS(topic("thing-changed", "thingChanged"))).hash);
    // the other generated files are in their usual order, the topics file where topics.ts was
    assert.deepEqual(names(g), [
      "encore.service.ts",
      "db.ts",
      "database.ts",
      "orm.ts",
      "cache.ts",
      "audit-publish.ts",
      "support-recorder.ts",
      "erasure.ts",
      "api.ts",
      "src/infra/events.ts",
    ]);
  });

  test("(d) topics that name one file share it; one with none stays in topics.ts", () => {
    const g = gen(
      TOPICS(
        topic("thing-changed", "thingChanged", "./events"),
        topic("thing-archived", "thingArchived"),
        topic("thing-moved", "thingMoved", "./events"),
        topic("thing-sold", "thingSold", "./sales-events"),
      ),
    );
    assert.deepEqual(names(g).slice(-3), [
      "topics.ts",
      "src/infra/events.ts",
      "src/infra/sales-events.ts",
    ]);
    const events = file(g, "src/infra/events.ts");
    assert.ok(
      events.includes("thingChanged") &&
        events.includes("thingMoved") &&
        !events.includes("thingArchived"),
    );
    assert.ok(
      file(g, "topics.ts").includes("thingArchived") &&
        !file(g, "topics.ts").includes("thingChanged"),
    );
    assert.ok(file(g, "src/infra/sales-events.ts").includes("thingSold"));
    // a second run is byte-identical
    assert.deepEqual(
      gen(
        TOPICS(
          topic("thing-changed", "thingChanged", "./events"),
          topic("thing-archived", "thingArchived"),
          topic("thing-moved", "thingMoved", "./events"),
          topic("thing-sold", "thingSold", "./sales-events"),
        ),
      ).files,
      g.files,
    );
  });

  test("(d) a file that is not `./<name>` is refused", () => {
    for (const bad of [
      `events`,
      `./events.ts`,
      `../events`,
      `./sub/events`,
      `/events`,
      `./`,
      `""`,
      `./1x`,
      `./a.b`,
      `./Ev ents`,
      `"./events\\n"`,
    ])
      rejects(
        TOPICS(topic("thing-changed", "thingChanged", bad.replace(/^"|"$/g, ""))),
        "file is",
        "shape",
      );
    for (const bad of [3, null, true])
      rejects(
        (t) =>
          TOPICS(
            `      { name: "thing-changed", export: "thingChanged", payload: "ThingWire", version: 1, typeImports: [{ from: "./wire", names: ["ThingWire"] }], file: ${bad} },`,
          )(t),
        "file is",
        "shape",
      );
  });

  test("(d) another generated file's name, a hand-written topic's file and a hand-written file are refused (G21)", () => {
    for (const other of ["database", "cache", "cron", "secrets", "buckets"])
      rejects(
        TOPICS(topic("thing-changed", "thingChanged", `./${other}`)),
        "name of another file of src/infra",
        "G21",
      );
    // `encore.service` has a dot, so it is refused as a shape
    rejects(TOPICS(topic("thing-changed", "thingChanged", "./encore.service")), "file is", "shape");
    // a hand-written file by that name, even one that holds only topics, is not overwritten
    const handWritten = `import { Topic } from "encore.dev/pubsub";\nexport const old = new Topic<{ id: string }>("old", { deliveryGuarantee: "at-least-once" });\n`;
    const g = rejects(
      TOPICS(topic("thing-changed", "thingChanged", "./events")),
      "exists and is hand-written",
      "G21",
      { extra: { "infra/events.ts": handWritten } },
    );
    assert.match(g.findings.find((f) => f.rule === "G21").fix, /delete it/);
    // the declaration's own resources.topics file is hand-written by definition
    rejects(
      (t) =>
        TOPICS(topic("thing-changed", "thingChanged", "./events"))(
          swap(
            t,
            `  handWritten:`,
            `  resources: { topics: [{ name: "old", export: "old", file: "./infra/events" }] },\n  handWritten:`,
          ),
        ),
      "holds a hand-written topic",
      "G21",
      { extra: { "infra/events.ts": handWritten } },
    );
  });

  test("(d) a generated file may be rewritten; --check finds the stale and orphan ones", () => {
    const mutate = TOPICS(topic("thing-changed", "thingChanged", "./events"));
    const r = tempRoot();
    const dir = "services/academy/neg";
    putSupport(r, dir);
    put(r, `${dir}/src/service.declaration.ts`, mutate(base));
    const g = generate({ root: r, id: "academy/neg", ts });
    assert.deepEqual(g.findings, []);
    writeFiles({ root: r, id: "academy/neg", generated: g, adopt: true });
    // the generated events.ts is not hand-written: a second generate has no G21, and --check is clean
    const g2 = generate({ root: r, id: "academy/neg", ts });
    assert.deepEqual(g2.findings, []);
    assert.deepEqual(checkFolder({ root: r, id: "academy/neg", generated: g2 }), []);
    // the topic goes back to topics.ts: events.ts is an orphan, topics.ts is missing
    put(
      r,
      `${dir}/src/service.declaration.ts`,
      TOPICS(topic("thing-changed", "thingChanged"))(base),
    );
    const g3 = generate({ root: r, id: "academy/neg", ts });
    const found = checkFolder({ root: r, id: "academy/neg", generated: g3 }).map(
      (f) => `${f.rule} ${f.path.split("/").pop()}`,
    );
    assert.ok(found.includes("orphan events.ts"), found.join(" | "));
    assert.ok(found.includes("missing topics.ts"), found.join(" | "));
    // a hand-written file is not an orphan: only a file with the header is
    put(r, `${dir}/src/other.ts`, "export const x = 1;\n");
    assert.ok(
      !checkFolder({ root: r, id: "academy/neg", generated: g3 }).some((f) =>
        f.path.endsWith("other.ts"),
      ),
    );
  });

  test("(d) a subscription of the same service may name a generated topic that is not written yet", () => {
    const sub = (topicFile) => (t) =>
      swap(
        TOPICS(topic("thing-changed", "thingChanged", "./events"))(t),
        `    topics: [`,
        `    subscriptions: [\n      { name: "thing-sub", export: "_onThing", topic: { file: "${topicFile}", export: "thingChanged" }, handler: { file: "./things", export: "createThingHandler" } },\n    ],\n    topics: [`,
      );
    const g = gen(sub("./infra/events"));
    assert.match(
      file(g, "subscriptions.ts"),
      /import \{ thingChanged \} from "\.\.\/\.\.\/\.\.\/infra\/events";/,
    );
    // a topic the declaration does not generate is still looked up in the folder
    rejects(sub("./infra/topics"), "does not exist", "G9");
    rejects(
      (t) =>
        swap(
          sub("./infra/events")(t),
          `export: "thingChanged" }, handler`,
          `export: "nope" }, handler`,
        ),
      "does not exist",
      "G9",
    );
  });

  test("(d) the field is written in the service file and read back: same model, same hash", () => {
    const g = gen(
      TOPICS(
        topic("thing-changed", "thingChanged", "./events"),
        topic("thing-archived", "thingArchived"),
      ),
    );
    const id = "academy/neg";
    const files = new Map([
      ["src/service.declaration.ts", printServiceFile(g.declaration, { serviceId: id })],
    ]);
    for (const e of g.declaration.endpoints) {
      const p = printEndpointFile(e, { serviceId: id, dir: layoutDir(e.kind, "folders") });
      files.set(p.path, p.text);
    }
    assert.match(files.get("src/service.declaration.ts"), /file: "\.\/infra\/events"/);
    const back = readServiceFrom(ts, {
      dir: `services/${id}`,
      read: (rel) => files.get(rel),
      list: () => [...files.keys()].sort(),
      legacy: false,
    });
    assert.deepEqual(back.findings, []);
    assert.equal(canonicalJson(back.value), canonicalJson(g.declaration));
    assert.equal(declarationHash(hashModel(back.value)), g.hash);
    // a topic that writes no file has no `file` key in the model
    assert.ok(!("file" in back.value.generated.topics[1]));
  });

  // ---- the codemod carries the new fields through the per-action layout -----------------------------

  test("the codemod proves a service that uses keyless writes and internal endpoints", () => {
    const r = goodRoot();
    const widgets = join(r, "services/academy/widgets/src/service.declaration.ts");
    writeFileSync(
      widgets,
      read(widgets).replace(
        `  ],\n  handWritten: {`,
        `    defineAction({\n      name: "touchWidget",\n      doc: null,\n      http: { method: "PUT", path: "/widgets/touch", expose: false, auth: true, tags: ["writes-as-caller"] },\n      permission: "member",\n      idempotency: null,\n      audit: null,\n      request: null,\n      response: "WidgetWire",\n      typeImports: [{ from: "./wire", names: ["WidgetWire"] }],\n      handler: { file: "./widgets", export: "createWidgetHandler" },\n    }),\n    defineQuery({\n      name: "widgetPing",\n      doc: null,\n      http: { method: "GET", path: "/widgets/ping", expose: false },\n      permission: "none",\n      request: null,\n      response: "WidgetWire",\n      typeImports: [{ from: "./wire", names: ["WidgetWire"] }],\n      handler: { file: "./widgets", export: "widgetSummaryHandler" },\n    }),\n  ],\n  handWritten: {`,
      ),
    );
    const done = convertService({ root: r, id: "academy/widgets", ts, write: true });
    assert.equal(done.status, "converted", done.messages.join("\n"));
    const touch = read(
      join(r, "services/academy/widgets/src/modules/widgets/actions/touch-widget.action.ts"),
    );
    assert.match(touch, /idempotency: null/);
    assert.match(touch, /expose: false,\s+auth: true/);
    assert.ok(
      !/auth/.test(
        read(join(r, "services/academy/widgets/src/modules/widgets/queries/widget-ping.query.ts")),
      ),
    );
    // read back as split, generated, and checked: the same files
    const back = generate({ root: r, id: "academy/widgets", ts, legacy: false });
    assert.deepEqual(back.findings, []);
  });

  // ---- permission "none": an endpoint with no caller (a cron target) -------------------------

  const INTERNAL = `{ method: "GET", path: "/neg/things", expose: false }`;
  const NONE_QUERY =
    (extra = (t) => t) =>
    (t) =>
      extra(HTTP(INTERNAL)(t));

  test("none: the wrapper has no session, no permission and no tenant; one global transaction", () => {
    const api = apiOf(NONE_QUERY());
    const body = flat(slice(api, "listThings"));
    assert.match(body, /= api\(\{ expose: false, method: "GET", path: "\/neg\/things" \}/);
    assert.ok(!/tenantCaller|requirePermission|withTenant/.test(body), body);
    assert.match(
      body,
      /const orm = await getOrm\(\); return withGlobal\(orm, \(em\) => listThingsHandler\(\{ em \}\)\);/,
    );
    assert.match(api, /import \{ withGlobal, withTenant \} from "@academorix\/db"/);
    // the other endpoints keep their caller, and withTenant stays imported for them
    assert.match(flat(slice(api, "createThing")), /tenantCaller\(\)/);
    assert.match(api, /withTenant/);
  });

  test("none: a write has no key and no audit; db: false opens no transaction", () => {
    const api = apiOf(
      addTouch(
        NO_KEY_NO_REQUEST,
        `{ method: "PUT", path: "/neg/things/touch", expose: false, auth: false }`,
        `"none"`,
      ),
    );
    const body = flat(slice(api, "touchThing"));
    assert.match(body, /return withGlobal\(orm, \(em\) => createThingHandler\(\{ em \}\)\);/);
    assert.ok(!/idempotent\(|recordAudit|tenantCaller/.test(body), body);
    // a read with no caller and `db: false` opens no transaction and no ORM at all
    const noDb = apiOf(
      NONE_QUERY((q) =>
        swap(
          q,
          `      doc: "List the things.",`,
          `      doc: "List the things.",\n      db: false,`,
        ),
      ),
    );
    assert.match(flat(slice(noDb, "listThings")), /return listThingsHandler\(\{\}\);/);
  });

  test("none: refused outside an internal endpoint, and with anything that needs a caller", () => {
    // exposed, or an internal endpoint that is signed in (auth: true)
    for (const http of [
      `{ method: "GET", path: "/neg/things", expose: true, auth: true }`,
      `{ method: "GET", path: "/neg/things", expose: false, auth: true }`,
    ])
      rejects(
        (t) =>
          swap(swap(t, LIST_HTTP, `      http: ${http},`), LIST_PERM, `      permission: "none",`),
        `permission "none" (no caller) is for an internal endpoint`,
        "G4",
      );
    // a write with a key or an audit line
    rejects(
      addTouch(
        `      idempotency: { op: "touchThing" },\n      audit: null,\n      request: "Idem & ThingDraftWire",`,
        `{ method: "PUT", path: "/neg/things/touch", expose: false }`,
        `"none"`,
      ),
      "idempotency: null and audit: null",
      "G1",
    );
    // prepare and meta need a caller
    rejects(
      NONE_QUERY((t) =>
        swap(
          t,
          `      handler: { file: "./things", export: "listThingsHandler" },`,
          `      prepare: { file: "./things", export: "listThingsHandler" },\n      handler: { file: "./things", export: "listThingsHandler" },`,
        ),
      ),
      "has no caller, so prepare is refused",
      "G4",
    );
  });

  test("none: meta (app), finish, before and afterCommit are each refused (they need a caller)", () => {
    const withKey = (key, value) =>
      NONE_QUERY((t) =>
        swap(
          t,
          `      handler: { file: "./things", export: "listThingsHandler" },`,
          `      ${key}: ${value},\n      handler: { file: "./things", export: "listThingsHandler" },`,
        ),
      );
    for (const [key, value] of [
      ["meta", `{ app: "things" }`],
      ["finish", `{ file: "./things", export: "listThingsHandler" }`],
      ["before", `{ file: "./things", export: "listThingsHandler" }`],
      ["afterCommit", `{ file: "./things", export: "listThingsHandler" }`],
    ])
      rejects(withKey(key, value), `has no caller, so ${key} is refused`, "G4");
  });

  test("an internal endpoint with no session needs permission none (the footgun is closed)", () => {
    rejects(
      (t) =>
        swap(t, LIST_HTTP, `      http: { method: "GET", path: "/neg/things", expose: false },`),
      `declare permission: "none", or auth: true`,
      "G4",
    );
    rejects(
      (t) =>
        swap(
          t,
          LIST_HTTP,
          `      http: { method: "GET", path: "/neg/things", expose: false, auth: false },`,
        ),
      `declare permission: "none", or auth: true`,
      "G4",
    );
  });

  test("none: split layout round trip writes and reads permission none", () => {
    const rt = roundTrip(NONE_QUERY());
    assert.match(rt.files.get("queries/list-things.query.ts"), /permission: "none",/);
    assert.equal(rt.back.value.endpoints.find((e) => e.name === "listThings").permission, "none");
  });
});

describe("review R1 warn 2: a generated topics file is a file of src/infra and never collides with another one by case", () => {
  const editTopicsFile = (to) => {
    const r = goodRoot();
    const f = join(r, "services/academy/widgets/src/service.declaration.ts");
    const text = read(f);
    const from = `export: "widgetArchived",`;
    assert.ok(text.includes(from));
    writeFileSync(f, text.replace(from, `${from} file: ${JSON.stringify(to)},`));
    return generate({ root: r, id: "academy/widgets", ts });
  };
  test("./infra/Database, ./infra/CRON and the other files of src/infra are refused (G21); an unrelated name goes through", () => {
    for (const bad of [
      "./infra/Database",
      "./infra/CRON",
      "./infra/Cache",
      "./infra/Secrets",
      "./infra/Buckets",
    ]) {
      const x = editTopicsFile(bad);
      assert.deepEqual(x.files, [], bad);
      assert.ok(
        x.findings.some((f) => f.rule === "G21"),
        `${bad}: ${x.findings.map((f) => f.message).join(" | ")}`,
      );
    }
    assert.deepEqual(editTopicsFile("./infra/widget-topics").findings, []);
  });

  test("a topics file outside src/infra is a shape error, whatever its name", () => {
    for (const elsewhere of ["./Api", "./actions", "./events", "./modules/widgets/events"]) {
      const x = editTopicsFile(elsewhere);
      assert.deepEqual(x.files, [], elsewhere);
      assert.ok(
        x.findings.some((f) => f.rule === "shape" && f.message.includes("a file of src/infra")),
        `${elsewhere}: ${x.findings.map((f) => f.message).join(" | ")}`,
      );
    }
  });
});

// ---- the endpoint registry emitted from the declarations (row 14.22 / FS-Q) --------------------------

describe("registry rows: services/endpoints.json is emitted from the declarations", () => {
  const model = {
    name: "things",
    endpoints: [
      {
        kind: "query",
        name: "listThings",
        http: { method: "GET", path: "/things", expose: true, auth: true },
        permission: { key: "structure.view", scope: null },
        meta: { resource: "things" },
      },
      {
        kind: "action",
        name: "renameThing",
        http: { method: "PUT", path: "/things/:id/name", expose: true, auth: true },
        permission: "member",
        idempotency: { op: "rename" },
        audit: { action: "thing.renamed" },
        meta: { resource: "things", invalidates: ["things", "audit"] },
      },
      {
        kind: "action",
        name: "removeThing",
        http: { method: "DELETE", path: "/things/:id", expose: true, auth: true, sensitive: true },
        permission: { key: "structure.edit", scope: null },
        idempotency: { op: "remove" },
        audit: { action: "thing.removed" },
        meta: { resource: "things" },
      },
      {
        kind: "query",
        name: "notRegistered",
        http: { method: "GET", path: "/things/hidden", expose: false },
        permission: "member",
        meta: { risk: "L0" },
      },
      {
        kind: "query",
        name: "noMeta",
        http: { method: "GET", path: "/things/none", expose: true, auth: true },
        permission: "member",
      },
    ],
  };

  test("only an endpoint that names its meta.resource is registered; the fields follow the committed file", () => {
    const rows = registryRows(model);
    assert.deepEqual(
      rows.map(([k]) => k),
      ["things.listThings", "things.renameThing", "things.removeThing"],
    );
    assert.equal(registryKey("things", "listThings"), "things.listThings");
    const by = Object.fromEntries(rows);
    assert.deepEqual(by["things.listThings"], {
      expose: true,
      auth: true,
      method: "GET",
      path: "/things",
      resource: "things",
      permission: "structure.view",
    });
    // The field order is the committed file's: wire facts, resource, invalidates, idempotent, permission, audit, specialCategory.
    assert.deepEqual(Object.keys(by["things.renameThing"]), [
      "expose",
      "auth",
      "method",
      "path",
      "resource",
      "invalidates",
      "idempotent",
      "audit",
    ]);
    assert.equal(by["things.renameThing"].idempotent, true);
    assert.equal(by["things.removeThing"].specialCategory, true);
    assert.equal(
      "sensitive" in by["things.removeThing"],
      false,
      "the registry key is specialCategory, never sensitive (ACA-3002)",
    );
    assert.equal(by["things.removeThing"].permission, "structure.edit");
  });

  test("an unexposed endpoint with no auth says auth false; a member permission writes no permission field", () => {
    const hidden = registryRows({
      name: "x",
      endpoints: [
        {
          kind: "query",
          name: "q",
          http: { method: "GET", path: "/x", expose: false },
          permission: "member",
          meta: { resource: "x" },
        },
      ],
    });
    assert.deepEqual(hidden[0][1], {
      expose: false,
      auth: false,
      method: "GET",
      path: "/x",
      resource: "x",
    });
  });

  test("merge: a declared service's rows replace its old ones in place; every other service is kept in order", () => {
    const existing = {
      "a.one": { n: 1 },
      "things.listThings": { n: 2 },
      "things.renameThing": { n: 3 },
      "b.two": { n: 4 },
    };
    const { rows, dropped } = mergeRegistry(
      existing,
      new Map([
        ["things", { rows: registryRows(model), endpoints: model.endpoints.map((e) => e.name) }],
      ]),
    );
    assert.deepEqual(Object.keys(rows), [
      "a.one",
      "things.listThings",
      "things.renameThing",
      "things.removeThing",
      "b.two",
    ]);
    assert.deepEqual(rows["a.one"], { n: 1 });
    assert.deepEqual(dropped, []);
    // A service that was never in the file is appended.
    const appended = mergeRegistry(
      existing,
      new Map([["fresh", { rows: [["fresh.q", { n: 9 }]], endpoints: ["q"] }]]),
    );
    assert.deepEqual(Object.keys(appended.rows), [...Object.keys(existing), "fresh.q"]);
    assert.deepEqual(appended.dropped, []);
  });

  test("merge: an old row of a DECLARED endpoint that is not emitted again is REPORTED, never silently lost", () => {
    const existing = {
      "a.one": { n: 1 },
      "things.old": { n: 2 },
      "things.listThings": { n: 3 },
      "things.older": { n: 4 },
    };
    const declared = (rows, endpoints) => new Map([["things", { rows, endpoints }]]);
    const names = [...model.endpoints.map((e) => e.name), "old", "older"];
    const { dropped } = mergeRegistry(existing, declared(registryRows(model), names));
    assert.deepEqual(dropped, ["things.old", "things.older"]);
    // A declared service that emits nothing (no meta.resource anywhere) would lose every old row of a declared endpoint.
    const none = mergeRegistry(existing, declared([], ["old", "listThings", "older"]));
    assert.deepEqual(none.dropped, ["things.old", "things.listThings", "things.older"]);
    assert.deepEqual(Object.keys(none.rows), ["a.one"]);
  });

  test("merge: the old row of a HAND-WRITTEN endpoint (not declared) is kept where it is, not dropped", () => {
    const existing = {
      "things.handWrittenOne": { n: 1 },
      "things.listThings": { n: 2 },
      "b.two": { n: 3 },
    };
    const { rows, dropped } = mergeRegistry(
      existing,
      new Map([
        ["things", { rows: registryRows(model), endpoints: model.endpoints.map((e) => e.name) }],
      ]),
    );
    assert.deepEqual(dropped, []);
    assert.deepEqual(Object.keys(rows), [
      "things.handWrittenOne",
      "things.listThings",
      "things.renameThing",
      "things.removeThing",
      "b.two",
    ]);
    assert.deepEqual(rows["things.handWrittenOne"], { n: 1 });
  });

  describe("--registry on the command line", () => {
    const cli = (r, ...args) =>
      spawnSync(
        process.execPath,
        [join(here, "../../src/core/scripts/gen/gen-service.script.mjs"), "--root", r, ...args],
        {
          encoding: "utf8",
        },
      );
    /** The gadgets fixture with `meta.resource` on two of its endpoints. */
    function gadgetsRoot() {
      const r = goodRoot();
      const decl = join(r, "services/platform/gadgets/src/service.declaration.ts");
      let text = read(decl);
      text = text.replace(
        `handler: { file: "./gadgets", export: "listGadgetsHandler" },`,
        `handler: { file: "./gadgets", export: "listGadgetsHandler" },\n      meta: { resource: "gadgets" },`,
      );
      text = text.replace(
        `handler: { file: "./gadgets", export: "renameGadgetHandler" },`,
        `handler: { file: "./gadgets", export: "renameGadgetHandler" },\n      meta: { resource: "gadgets", invalidates: ["gadgets"] },`,
      );
      writeFileSync(decl, text);
      return r;
    }

    test("write puts the declared rows into services/endpoints.json beside the hand-written ones; check follows", () => {
      const r = gadgetsRoot();
      put(
        r,
        "services/endpoints.json",
        `${JSON.stringify({ "hand.written": { expose: true, auth: true, method: "GET", path: "/h", resource: "h" } }, null, 2)}\n`,
      );
      let x = cli(r, "platform/gadgets", "--all", "--registry");
      assert.equal(x.status, 0, x.stdout + x.stderr);
      const file = JSON.parse(read(join(r, "services/endpoints.json")));
      assert.ok(file["hand.written"], "a hand-written row of another service is kept");
      assert.deepEqual(file["gadgets.listGadgets"], {
        expose: true,
        auth: true,
        method: "GET",
        path: "/gadgets",
        resource: "gadgets",
        permission: "structure.view",
      });
      assert.deepEqual(file["gadgets.renameGadget"].invalidates, ["gadgets"]);
      assert.equal(file["gadgets.removeGadget"], undefined, "no meta.resource, no row");
      x = cli(r, "--all", "--registry", "--check");
      assert.equal(x.status, 0, x.stdout + x.stderr);
      assert.match(x.stdout, /endpoints\.json is up to date/);
    });

    test("check fails on a hand-edited row of a declared service, and on a missing file", () => {
      const r = gadgetsRoot();
      let x = cli(r, "--all", "--registry", "--check");
      assert.equal(x.status, 1, "the registry was never written");
      assert.match(x.stdout, /missing/);
      cli(r, "--all", "--registry");
      const f = join(r, "services/endpoints.json");
      writeFileSync(f, read(f).replace('"/gadgets"', '"/gadgets-edited"'));
      x = cli(r, "--all", "--registry", "--check");
      assert.equal(x.status, 1);
      assert.match(x.stdout, /stale or edited by hand/);
    });

    test("a declared service that would lose committed rows is refused: nothing is written, the rows are named", () => {
      const r = gadgetsRoot();
      const file = join(r, "services/endpoints.json");
      const committed = `${JSON.stringify(
        {
          "gadgets.removeGadget": {
            expose: true,
            auth: true,
            method: "GET",
            path: "/old",
            resource: "gadgets",
          },
          "hand.written": { expose: true, auth: true, method: "GET", path: "/h", resource: "h" },
        },
        null,
        2,
      )}\n`;
      put(r, "services/endpoints.json", committed);
      let x = cli(r, "--all", "--registry");
      assert.equal(x.status, 1, x.stdout + x.stderr);
      assert.match(x.stdout, /would be dropped/);
      assert.match(x.stdout, /gadgets\.removeGadget/);
      assert.equal(read(file), committed, "the file is untouched");
      x = cli(r, "--all", "--registry", "--check");
      assert.equal(x.status, 1);
      assert.match(x.stdout, /would be dropped/);
    });

    test("without --registry the registry is never touched", () => {
      const r = gadgetsRoot();
      const x = cli(r, "--all");
      assert.equal(x.status, 0, x.stderr);
      assert.ok(!existsSync(join(r, "services/endpoints.json")));
    });
  });
});

describe("golden: the committed generated files of the repository", () => {
  test("every converted service is up to date: a changed generator or declaration without a regeneration fails here", () => {
    const x = spawnSync(
      process.execPath,
      [join(here, "../../src/core/scripts/gen/gen-service.script.mjs"), "--all", "--check"],
      {
        cwd: root,
        encoding: "utf8",
      },
    );
    assert.equal(
      x.status,
      0,
      `${x.stdout}${x.stderr}\nrun: node packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs --all`,
    );
  });
});

// ---- row 14.22 (ACA-201): presets, workflows: true, event versions ---------------------------------
// The four manifest additions of cbc6fc6270:docs/plans/define-app.md on the Academorix generator (ADR 0050, amendment of
// 26 Nov 2026): a service takes defaults from a preset of services/app.declaration.ts (G24, which also
// refuses the gateway and CORS: they stay in services/encore.app), `workflows: true` writes the engine's
// triggers (G23), and generated topics carry their event version (G22). The endpoint registry rows are the
// `--registry` tests above.

describe("row 14.22: presets, workflows: true and event versions", () => {
  const WIDGETS = "academy/widgets";
  const DECL = `services/${WIDGETS}/src/service.declaration.ts`;
  const EVENTS = `services/${WIDGETS}/src/events.ts`;
  const APP_FILE = "services/app.declaration.ts";
  /** The widgets fixture with `[file, from, to]` edits and extra files, generated. */
  const run = (edits = [], files = {}) => {
    const r = goodRoot();
    for (const [rel, from, to] of edits) {
      const f = join(r, rel);
      const src = read(f);
      assert.ok(src.includes(from), `${rel} has ${JSON.stringify(from)}`);
      writeFileSync(f, src.replace(from, to));
    }
    for (const [rel, content] of Object.entries(files)) put(r, rel, content);
    return { r, g: generate({ root: r, id: WIDGETS, ts }) };
  };
  const gen = (edits, files) => run(edits, files).g;
  const text = (g, name) => g.files.find((f) => f.name === name)?.text;
  const body = (g, name) => text(g, name).split("\n").slice(2).join("\n");
  const refusedWith = (g, rule, word) => {
    assert.deepEqual(g.files, [], `${rule} ${word}: no file is written`);
    assert.ok(
      g.findings.some((f) => f.rule === rule && f.message.includes(word)),
      `${rule} ${word}: ${g.findings.map((f) => `${f.rule} ${f.message}`).join(" | ")}`,
    );
  };

  // ---- G22 event versions ---------------------------------------------------------------------------

  const V1 = "        version: 1,\n";
  const addTopic = (fields) => [
    DECL,
    "    ],\n    subscriptions: [",
    `      { name: "widget-archived-v2", export: "widgetArchivedV2", payload: "WidgetArchivedV2", typeImports: [{ from: "./events", names: ["WidgetArchivedV2"] }]${fields} },\n    ],\n    subscriptions: [`,
  ];
  const V2_PAYLOAD = "export interface WidgetArchivedV2 {\n  version: 2;\n  widgetId: string;\n}\n";
  const V2_EVENTS = [
    EVENTS,
    "export const widgetChanged",
    `${V2_PAYLOAD}\nexport const widgetChanged`,
  ];

  test("G22 a generated topic declares its version, or is an internal job", () => {
    refusedWith(gen([[DECL, V1, ""]]), "G22", "every event carries a version");
    refusedWith(gen([[DECL, V1, "        version: 0,\n"]]), "G22", "whole number, 1 or more");
    refusedWith(
      gen([[DECL, V1, `${V1}        supersedes: "widget-old",\n`]]),
      "G22",
      "a v1 topic has no predecessor",
    );
    const job = gen([[DECL, V1, "        internalJob: true,\n"]]);
    assert.deepEqual(job.findings, []);
    assert.match(
      text(job, "topics.ts"),
      /\/\*\* @internal-job — only this service publishes and subscribes\. \*\/\nexport const widgetArchived = new Topic/,
    );
    refusedWith(
      gen([[DECL, V1, `        internalJob: true,\n        supersedes: "widget-old",\n`]]),
      "G22",
      "names no predecessor",
    );
    // a v1 topic is written exactly as before: no tag
    assert.match(text(gen(), "topics.ts"), /\n\nexport const widgetArchived = new Topic/);
  });

  test("G22 the payload carries the declared version, in a file of the service", () => {
    const payload = "export interface WidgetArchivedV1 {\n  version: 1;";
    refusedWith(
      gen([[EVENTS, payload, "export interface WidgetArchivedV1 {"]]),
      "G22",
      "has no literal `version: 1`",
    );
    refusedWith(
      gen([[EVENTS, payload, "export interface WidgetArchivedV1 {\n  version?: 1;"]]),
      "G22",
      "has no literal `version: 1`",
    );
    refusedWith(
      gen([[EVENTS, payload, "export interface WidgetArchivedV1 {\n  version: 3;"]]),
      "G22",
      "carries `version: 3`",
    );
    refusedWith(
      gen([
        [
          DECL,
          `typeImports: [{ from: "./events", names: ["WidgetArchivedV1"] }]`,
          `typeImports: [{ from: "@academorix/widget-events", names: ["WidgetArchivedV1"] }]`,
        ],
      ]),
      "G22",
      "declare it in a file of the service",
    );
  });

  test("G22 a v2 is a topic of its own that names its v1 (written as @supersedes)", () => {
    const g = gen([addTopic(`, version: 2, supersedes: "widget-archived"`), V2_EVENTS]);
    assert.deepEqual(g.findings, []);
    const topics = text(g, "topics.ts");
    assert.match(
      topics,
      /\/\*\* @supersedes widget-archived \*\/\nexport const widgetArchivedV2 = new Topic<WidgetArchivedV2>\("widget-archived-v2"/,
    );
    // the interim check (event-versions.mjs) reads the generated file the same way, payloads in ./events
    const events = `${read(join(fixtures, "good/services/academy/widgets/src/events.ts"))}\n${V2_PAYLOAD}`;
    assert.deepEqual(checkTopics(parseTopics(topics, () => events)), []);

    refusedWith(gen([addTopic(`, version: 2`), V2_EVENTS]), "G22", "names its predecessor");
    refusedWith(
      gen([addTopic(`, version: 2, supersedes: "widget-gone"`), V2_EVENTS]),
      "G22",
      "is not a generated topic of this declaration",
    );
    refusedWith(
      gen([
        addTopic(`, version: 2, supersedes: { name: "widget-archived", removed: true }`),
        V2_EVENTS,
      ]),
      "G22",
      "still declared but marked removed",
    );
    refusedWith(
      gen([addTopic(`, version: 3, supersedes: "widget-archived"`), V2_EVENTS]),
      "G22",
      "ends in -v2 but version is 3",
    );
    refusedWith(
      gen([
        addTopic(`, version: 2, supersedes: { name: "widget-archived", gone: true }`),
        V2_EVENTS,
      ]),
      "G22",
      "supersedes is the predecessor's topic name",
    );
    // a version 2 on a name without -v2 is refused
    refusedWith(
      gen([
        [DECL, `name: "widget-archived",`, `name: "widget-archived-again",`],
        [DECL, V1, "        version: 2,\n"],
      ]),
      "G22",
      "a new topic named `<name>-v2`",
    );
    // once v1 is gone: `removed`, written as the tag the standard's step 3 uses
    const gone = gen([
      addTopic(`, version: 2, supersedes: { name: "widget-gone", removed: true }`),
      V2_EVENTS,
    ]);
    assert.deepEqual(gone.findings, []);
    assert.match(text(gone, "topics.ts"), /\/\*\* @supersedes widget-gone removed \*\/\n/);
  });

  // ---- G23 workflows: true ----------------------------------------------------------------------------

  const ENGINE = {
    [`services/${WIDGETS}/src/modules/widgets/functions/workflows.function.ts`]:
      "export function workflows(): Promise<{ tickUntilIdle(): Promise<number> }> {\n  return Promise.resolve({ tickUntilIdle: async () => 0 });\n}\n",
  };
  const WF = (value = "true") => [DECL, "  generated: {", `  workflows: ${value},\n  generated: {`];

  test("G23 workflows: true writes the engine's two triggers into workflow-triggers.ts", () => {
    const plain = gen([], ENGINE);
    const g = gen([WF()], ENGINE);
    assert.deepEqual(g.findings, []);
    assert.deepEqual(
      g.files.map((f) => f.name),
      [...plain.files.map((f) => f.name), "workflow-triggers.ts"],
    );
    assert.notEqual(g.hash, plain.hash);
    const w = text(g, "workflow-triggers.ts");
    assert.ok(w.startsWith(header(g.hash)));
    assert.equal(headerHash(w), g.hash);
    assert.match(w, /import \{ workflows \} from "\.\.\/functions\/workflows\.function";/);
    assert.match(w, /export interface WorkflowTickV1 \{\n {2}version: 1;\n {2}at: string;\n\}/);
    assert.match(
      w,
      /\/\*\* @internal-job — only widgets publishes and subscribes\. \*\/\nexport const workflowTick = new Topic<WorkflowTickV1>\("widgets-workflow-tick", \{\n {2}deliveryGuarantee: "at-least-once",\n\}\);/,
    );
    assert.match(
      w,
      /export const _workflowTick = new Subscription\(workflowTick, "widgets-workflow-tick", \{/,
    );
    assert.match(
      w,
      /await \(await workflows\(\)\)\.tickUntilIdle\(\);\n {2}\},\n {2}maxConcurrency: 2,\n\}\);/,
    );
    assert.match(w, /export const runWorkflows = api\(/);
    assert.match(
      w,
      /\{ expose: false, method: "POST", path: "\/internal\/widgets\/workflows\/tick" \}/,
    );
    assert.match(w, /export const _workflows = new CronJob\("widgets-workflows", \{/);
    assert.match(w, /every: "1m",\n {2}endpoint: runWorkflows,\n\}\);/);
    // the interim event check accepts the tick topic as it stands (payload in the same file, internal job)
    assert.deepEqual(checkTopics(parseTopics(w)), []);
    // the same declaration twice: byte-identical
    assert.deepEqual(gen([WF()], ENGINE).files, g.files);
  });

  test("G23 the cron's title and period and the poke's concurrency can be set; nothing else", () => {
    const g = gen(
      [WF(`{ title: "Run the widget workflows", every: "5m", maxConcurrency: 4 }`)],
      ENGINE,
    );
    assert.deepEqual(g.findings, []);
    const w = text(g, "workflow-triggers.ts");
    assert.match(w, /title: "Run the widget workflows",\n {2}every: "5m",/);
    assert.match(w, /maxConcurrency: 4,/);
    refusedWith(gen([WF(`{ every: "soon" }`)], ENGINE), "shape", "workflows.every");
    refusedWith(gen([WF(`{ maxConcurrency: 0 }`)], ENGINE), "shape", "workflows.maxConcurrency");
    refusedWith(
      gen([WF(`{ schedule: "* * * * *" }`)], ENGINE),
      "shape",
      "workflows.schedule cannot be declared",
    );
    refusedWith(gen([WF("false")], ENGINE), "shape", "workflows is true");
  });

  test("G23 the engine must exist, and no other file or resource may hold a trigger", () => {
    refusedWith(
      gen([WF()]),
      "G9",
      "workflows: true engine: ./src/modules/widgets/functions/workflows.function does not exist",
    );
    refusedWith(
      gen([WF()], {
        [`services/${WIDGETS}/src/modules/widgets/functions/workflows.function.ts`]:
          "export const engine = 1;\n",
      }),
      "G9",
      "does not export workflows",
    );
    refusedWith(
      gen([WF(), [DECL, `export: "_sweep"`, `export: "_workflows"`]], ENGINE),
      "G23",
      "_workflows is written by workflows: true",
    );
    refusedWith(
      gen([WF(), [DECL, `name: "widgets-sweep"`, `name: "widgets-workflows"`]], ENGINE),
      "G23",
      "is the workflow trigger",
    );
    refusedWith(
      gen(
        [
          WF(),
          [
            EVENTS,
            "export const widgetChanged",
            "export const workflowTick = 1;\nexport const widgetChanged",
          ],
        ],
        ENGINE,
      ),
      "G23",
      "still declares workflowTick",
    );
    refusedWith(
      gen([WF()], {
        ...ENGINE,
        [`services/${WIDGETS}/src/old-jobs.ts`]: `export const tickName = "widgets-workflow-tick";\n`,
      }),
      "G23",
      "still names a workflow trigger",
    );
    refusedWith(
      gen([WF()], {
        ...ENGINE,
        [`services/${WIDGETS}/src/modules/widgets/listeners/workflow-triggers.listener.ts`]:
          "export const x = 1;\n",
      }),
      "G23",
      "is hand-written",
    );
  });

  test("G23 --check is clean after a write; dropping workflows leaves an orphan, not a G7", () => {
    const { r, g } = run([WF()], ENGINE);
    writeFiles({ root: r, id: WIDGETS, generated: g, adopt: true });
    const again = generate({ root: r, id: WIDGETS, ts });
    assert.deepEqual(again.findings, []);
    assert.deepEqual(checkFolder({ root: r, id: WIDGETS, generated: again }), []);
    const f = join(r, DECL);
    writeFileSync(f, read(f).replace("  workflows: true,\n", ""));
    const without = generate({ root: r, id: WIDGETS, ts });
    assert.deepEqual(without.findings, []);
    const found = checkFolder({ root: r, id: WIDGETS, generated: without });
    assert.ok(
      found.some((x) => x.rule === "orphan" && x.path.endsWith("/workflow-triggers.listener.ts")),
      JSON.stringify(found),
    );
  });

  // ---- G24 the app declaration and presets ------------------------------------------------------------

  const APP = (value) => ({
    [APP_FILE]: `import { defineApp } from "./lib/kit/declaration";\n\nexport const declaration = defineApp(${value});\n`,
  });
  const MIDDLEWARES_TEXT =
    '  middlewares: [\n    "principalGuard",\n    "readOnlyAuthExposed",\n    "readOnlyAuthInternal",\n    "readOnlyGuard",\n    "impersonationGuard(supportRecorder)",\n  ],\n';
  const MIDDLEWARES_LIST =
    '["principalGuard", "readOnlyAuthExposed", "readOnlyAuthInternal", "readOnlyGuard", "impersonationGuard(supportRecorder)"]';
  const IDEM_AUDIT =
    '  idempotency: { keyspace: "idempotencyStore", hours: 24 },\n  audit: { recorders: ["recordAudit", "recordSystemAudit"] },\n';
  const TAKE = [DECL, MIDDLEWARES_TEXT, '  preset: "standard",\n'];
  const STANDARD = `{ presets: { standard: { middlewares: ${MIDDLEWARES_LIST}, topics: { delivery: "exactly-once" }, subscriptions: { maxConcurrency: 8, retryPolicy: { maxRetries: 3 } } } } }`;

  test("G24 a preset fills what the declaration leaves out, its own values win, and it is hashed", () => {
    const plain = gen();
    const g = gen([TAKE], APP(STANDARD));
    assert.deepEqual(g.findings, []);
    assert.equal(body(g, "encore.service.ts"), body(plain, "encore.service.ts"));
    assert.match(text(g, "topics.ts"), /deliveryGuarantee: "exactly-once"/);
    const subs = text(g, "subscriptions.ts");
    assert.match(subs, /maxConcurrency: 4,/, "the subscription's own value wins");
    assert.match(subs, /retryPolicy: \{ maxRetries: 3 \}/);
    assert.notEqual(g.hash, plain.hash);
    assert.notEqual(
      gen([TAKE], APP(STANDARD.replace("maxRetries: 3", "maxRetries: 5"))).hash,
      g.hash,
    );
    // a topic's own delivery wins too
    const own = gen(
      [
        TAKE,
        [DECL, `export: "widgetArchived",`, `export: "widgetArchived", delivery: "at-least-once",`],
      ],
      APP(STANDARD),
    );
    assert.match(text(own, "topics.ts"), /deliveryGuarantee: "at-least-once"/);
  });

  test("G24 idempotency and audit come from a preset only to a service that writes with them", () => {
    const plain = gen();
    const g = gen(
      [TAKE, [DECL, IDEM_AUDIT, ""]],
      APP(
        `{ presets: { standard: { middlewares: ${MIDDLEWARES_LIST}, idempotency: { keyspace: "idempotencyStore", hours: 24 }, audit: { recorders: ["recordAudit", "recordSystemAudit"] } } } }`,
      ),
    );
    assert.deepEqual(g.findings, []);
    assert.deepEqual(
      g.files.map((f) => f.name),
      plain.files.map((f) => f.name),
    );
    for (const f of plain.files) assert.equal(body(g, f.name), body(plain, f.name), f.name);
    // a service with no write takes neither, so no cache.ts or audit-publish.ts appears for it
    const d = { name: "reads", preset: "standard", endpoints: [{ kind: "query", name: "q" }] };
    const app = {
      app: {
        presets: {
          standard: {
            middlewares: ["principalGuard"],
            idempotency: { keyspace: "idempotencyStore", hours: 24 },
            audit: { recorders: ["recordAudit"] },
          },
        },
      },
      locs: new Map([["presets.standard.middlewares", { file: APP_FILE, line: 4 }]]),
      findings: [],
      exists: true,
    };
    const locs = new Map();
    assert.deepEqual(applyPreset(d, locs, app, DECL), []);
    assert.deepEqual(d.middlewares, ["principalGuard"]);
    assert.equal(d.idempotency, undefined);
    assert.equal(d.audit, undefined);
    assert.deepEqual(locs.get("middlewares"), { file: APP_FILE, line: 4 });
  });

  test("G24 refusals: no app declaration, an unknown preset, the gateway or CORS, a key a preset cannot hold", () => {
    refusedWith(gen([TAKE]), "G24", "services/app.declaration.ts does not exist");
    refusedWith(
      gen([TAKE], APP("{ presets: { other: {} } }")),
      "G24",
      'preset "standard" is not declared',
    );
    for (const key of ["global_cors", "gateway"])
      refusedWith(
        gen(
          [TAKE],
          APP(`{ ${key}: {}, presets: { standard: { middlewares: ${MIDDLEWARES_LIST} } } }`),
        ),
        "G24",
        "stays in services/encore.app",
      );
    refusedWith(
      gen([TAKE], APP("{ presets: { standard: { database: {} } } }")),
      "G24",
      "cannot be preset",
    );
    refusedWith(gen([TAKE], APP("{ presets: { Standard: {} } }")), "shape", "lower kebab case");
    refusedWith(
      gen([TAKE], APP('{ presets: { standard: { middlewares: ["nope"] } } }')),
      "G3",
      "unknown middleware",
    );
    refusedWith(
      gen([TAKE], APP('{ presets: { standard: { topics: { delivery: "twice" } } } }')),
      "shape",
      "delivery",
    );
    refusedWith(
      gen([TAKE], { [APP_FILE]: "export const declaration = { presets: {} };\n" }),
      "G24",
      "defineApp",
    );
    refusedWith(
      gen([TAKE], APP("{ presets: { standard: { middlewares: MIDDLEWARES } } }")),
      "G8",
      "only literals",
    );
    // the preset gives no middlewares and the declaration has none: the usual refusal
    refusedWith(
      gen([TAKE], APP("{ presets: { standard: {} } }")),
      "shape",
      "middlewares must be a list",
    );
    // a service that names no preset never reads the app declaration
    assert.deepEqual(gen([], APP("{ gateway: {} }")).findings, []);
  });

  test("G24 --all checks the app declaration once, even when no service names a preset", () => {
    const r = goodRoot();
    for (const [rel, content] of Object.entries(APP("{ global_cors: {} }"))) put(r, rel, content);
    const res = spawnSync(
      process.execPath,
      [
        join(here, "../../src/core/scripts/gen/gen-service.script.mjs"),
        "--all",
        "--check",
        "--root",
        r,
        "--format",
        "json",
      ],
      { encoding: "utf8" },
    );
    assert.equal(res.status, 1, res.stderr);
    const out = `${res.stdout}${res.stderr}`;
    assert.equal(out.split("stays in services/encore.app").length - 1, 1, out);
  });
});
